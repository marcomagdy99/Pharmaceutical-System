const express = require('express');
const { pool, query, writeAuditLog } = require('../config/db');
const { requireAuth, requireRoles, normalizeRole, getSubordinateIds } = require('../middleware/auth');
const { getCompanyPolicies, validateVisitAgainstPolicies, resolvePlanApprovalState } = require('../utils/policyEngine');
const { ensureVisitColumns } = require('../utils/schemaEnsure');
const { getSalesMeta, saveSalesRows, getFilteredSalesRows, getFilteredSalesRowsPage, clampSalesReadLimit } = require('../utils/salesStore');
const { assertSalesPayload, assertReplaceAllowed, authorizeSalesWriteMode, filterSalesRowsForActor } = require('../utils/salesPayload');
const { mergeBudgetWrites } = require('../utils/budgetGuards');
const { assertCompleteMasterPayload, checkPrecondition } = require('../utils/masterPayload');
const { didShareDecisionChange, restoreLockedMoneyFields } = require('../utils/moneyLock');
const { scopeMasterPayload, mergeScopedMasterPayload } = require('../utils/masterScope');
const { guardCatalogWrites } = require('../utils/masterCatalog');
const { isRealCalendarDate } = require('../utils/visitDate');
const { canReadChannel, canPostChannel, listGroupChannels, parseDirectChannel, isChannelOwner, isDoctorInSenderScope } = require('../utils/chatAccess');
const { assertStepAllowed, deriveEffectiveLeavePrevStatus } = require('../utils/workflowSteps');
const { resolveLeaveInitialState, resolveLeaveTransition, activeRoleSet } = require('../utils/leaveChain');
const { countLeaveWorkingDays, computeLeaveBalance } = require('../utils/leaveBalance');
const { resolveTransition, assertRequestedStatus, chainFor, applyVacancyRule } = require('../utils/workflowStatuses');
const { resolveStoredChain, resolveInitialWorkflowState, validateApprovalChainConfig } = require('../utils/policyEngine');
const { mapLeafRow, mapExpenseRow, mapServiceRow } = require('../utils/seedMappers');
const { VALID_ROLES, JSONB_FIELDS, diffUserAuthRows } = require('../utils/userAuthSync');
const { canAdministerUser } = require('../utils/userAdmin');
const { resolveActorLineIds } = require('../utils/actorLines');
const { visitUpsertOutcome } = require('../utils/visitWrite');
const { validateVisitDecisions, targetInOwnerTerritory, rescheduleNeedsFreshApproval, companionIds } = require('../utils/visitDecisions');
const { diffEntity } = require('../utils/masterReconcile');

const router = express.Router();

function sanitizeMasterPayloadForRead(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  if (!Array.isArray(payload.users)) return payload;
  return {
    ...payload,
    users: payload.users.map((u) => {
      if (!u || typeof u !== 'object') return u;
      const { password, passwordHash, password_hash, resetToken, reset_token, resetTokenExpiresAt, ...safe } = u;
      return safe;
    })
  };
}

function preserveUserIdentityFields(existingUser, incomingUser) {
  return {
    ...incomingUser,
    id: existingUser.id,
    email: existingUser.email,
    employeeCode: existingUser.employeeCode || existingUser.code,
    code: existingUser.code || existingUser.employeeCode,
    role: existingUser.role,
    title: existingUser.title,
    titleCode: existingUser.titleCode,
    level: existingUser.level,
    status: existingUser.status,
    managerId: existingUser.managerId,
    lineId: existingUser.lineId,
    lineIds: existingUser.lineIds,
    areaId: existingUser.areaId,
    areaIds: existingUser.areaIds,
    productIds: existingUser.productIds,
    leaveBalance: existingUser.leaveBalance,
    dailyTarget: existingUser.dailyTarget
  };
}

function sanitizeXssStringsDeep(val, keyName = '') {
  if (val == null) return val;
  if (typeof val === 'string') {
    if (keyName === 'receiptPath') {
      const trimmed = val.trim();
      if (
        !trimmed ||
        /^(https?:)?\/\//i.test(trimmed) ||
        /^[a-z]+:/i.test(trimmed) ||
        trimmed.startsWith('..') ||
        trimmed.split('/').some((seg) => seg === '..' || seg === '.')
      ) {
        return '';
      }
      return trimmed;
    }
    if (keyName === 'receiptUrl' || keyName === 'attachmentData' || keyName === 'image' || keyName === 'avatar') {
      if (/^\s*javascript:/i.test(val) || /^\s*data:text\/html/i.test(val)) return '';
      return val;
    }
    return val
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<\/?script\b[^>]*>/gi, '')
      .replace(/<(iframe|object|embed|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
      .replace(/<\/?(iframe|object|embed|svg)\b[^>]*>/gi, '')
      .replace(/\bon[a-z]+\s*=\s*(['"])[\s\S]*?\1/gi, '')
      .replace(/\bon[a-z]+\s*=[^\s>]+/gi, '')
      .replace(/javascript\s*:/gi, '')
      .replace(/data\s*:\s*text\/html/gi, '');
  }
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeXssStringsDeep(item, keyName));
  }
  if (typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = sanitizeXssStringsDeep(v, k);
    }
    return out;
  }
  return val;
}

function getActorLineSet(actor, payload) {
  return resolveActorLineIds(actor, payload);
}

function scopeMasterPayloadForRead(payload, actor, subSet, actorLineSet) {
  const sanitized = sanitizeMasterPayloadForRead(payload);
  if (!sanitized || typeof sanitized !== 'object' || !actor) return sanitized;
  return scopeMasterPayload(sanitized, actor, actor.role, {
    subordinateIds: subSet,
    lineIds: actorLineSet
  });
}

function hasVacantDmForUser(userId, existingUsers) {
  if (!userId || !Array.isArray(existingUsers) || existingUsers.length === 0) return false;
  const uid = String(userId);
  const owner = existingUsers.find((u) => u && String(u.id) === uid);
  if (!owner) return false;
  // The DM chair is filled only by an active DM named via dmId, or via managerId
  // when that manager actually is a DM. No DM named at all is vacant too, which
  // is what the client already treats as "LM acts".
  const candidates = [];
  if (owner.dmId) candidates.push(String(owner.dmId));
  if (owner.managerId) {
    const mgr = existingUsers.find((u) => u && String(u.id) === String(owner.managerId));
    if (mgr && normalizeRole(mgr.role) === 'district_manager') candidates.push(String(owner.managerId));
    else if (!mgr) candidates.push(String(owner.managerId));
  }
  if (candidates.length === 0) return true;
  return candidates.every((id) => {
    const dm = existingUsers.find((u) => u && String(u.id) === id);
    return !dm || String(dm.status || 'Active').toLowerCase() === 'inactive';
  });
}

function enforceWorkflowGuards(wfKey, incomingList, existingList, actor, subSet, actorLineSet, existingUsers = [], policies = null, activeUsers = [], publicHolidays = []) {
  if (!Array.isArray(incomingList)) return { blocked: false };
  const actorRole = normalizeRole(actor.role);
  const existingArr = Array.isArray(existingList) ? existingList : [];
  const existingMap = new Map(
    existingArr.filter((item) => item && item.id != null).map((item) => [String(item.id), item])
  );
  const incomingIds = new Set(incomingList.filter((i) => i && i.id != null).map((i) => String(i.id)));

  // Non-admins cannot delete other users' workflow records or their own decided records via snapshot overwrite
  if (actorRole !== 'admin') {
    for (const prev of existingArr) {
      if (!prev || prev.id == null) continue;
      if (!incomingIds.has(String(prev.id))) {
        const prevOwner = String(prev.requesterId || prev.userId || prev.repId || '');
        if (prevOwner !== String(actor.id)) {
          return { blocked: true, error: `Access Denied: Cannot delete other users' records from ${wfKey}.` };
        }
        const prevSt = String(prev.status || '').toLowerCase();
        if (prevSt && prevSt !== 'draft' && prevSt !== 'pending' && !prevSt.startsWith('pending_')) {
          return { blocked: true, error: `Access Denied: Cannot delete ${wfKey} record with status "${prevSt}".` };
        }
      }
    }
  }

  const acceptedNewLeaves = [];
  for (const item of incomingList) {
    if (!item || typeof item !== 'object') continue;
    if (item.id == null || String(item.id).trim() === '') {
      const legacy = existingArr.some((prev) => prev && (prev.id == null || String(prev.id).trim() === '')
        && JSON.stringify(prev) === JSON.stringify(item));
      if (!legacy) {
        return { blocked: true, error: `Access Denied: ${wfKey} record without an id.` };
      }
      continue;
    }
    const prev = existingMap.get(String(item.id));
    if (!prev) {
      const newOwnerId = String(item.requesterId || item.userId || item.repId || '');
      const newStatus = String(item.status || '').toLowerCase();
      if (actorRole !== 'admin' && newOwnerId && newOwnerId !== String(actor.id) && !subSet.has(newOwnerId)) {
        return { blocked: true, error: `Access Denied: Cannot submit ${wfKey} item on behalf of another user outside your hierarchy.` };
      }
      // F: a leave's first status is the server's to write, not the browser's. The requester's
      // own role decides the chain, and the self-approval bypass covers HR, admin and GM.
      if (wfKey === 'leaves') {
        const sDate = String(item.startDate || '').slice(0, 10);
        const eDate = String(item.endDate || sDate).slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(sDate) || !/^\d{4}-\d{2}-\d{2}$/.test(eDate) || eDate < sDate) {
          return { blocked: true, error: 'Invalid leave dates.' };
        }
        const cal = {
          companySettings: policies || {},
          publicHolidays: Array.isArray(publicHolidays) ? publicHolidays : []
        };
        item.days = item.isHalfDay ? 0.5 : countLeaveWorkingDays(sDate, eDate, cal);
        // Policy (Marco, 2026-12-25): overlapping leaves are refused outright,
        // and a leave beyond the remaining balance is refused — HR tops the
        // balance up first if an exception is intended.
        const overlap = existingArr.concat(acceptedNewLeaves).find((lv) => {
          if (!lv || String(lv.userId || lv.requesterId || '') !== newOwnerId) return false;
          const st = String(lv.status || '').toLowerCase();
          if (['rejected', 'cancelled', 'canceled', 'draft'].includes(st)) return false;
          if (lv.isHalfDay && item.isHalfDay && lv.halfDaySide && item.halfDaySide && lv.halfDaySide !== item.halfDaySide) return false;
          const ls = String(lv.startDate || '').slice(0, 10);
          const le = String(lv.endDate || ls).slice(0, 10);
          return ls && le && sDate <= le && ls <= eDate;
        });
        if (overlap) {
          return { blocked: true, error: 'Leave overlaps an existing leave for this user.' };
        }
        const leaveType = String(item.type || 'annual').toLowerCase();
        if (leaveType !== 'unpaid') {
          const ownerRecord = existingUsers.find((u) => u && String(u.id) === newOwnerId);
          const entitlements = ownerRecord && ownerRecord.leaveBalance && typeof ownerRecord.leaveBalance === 'object'
            ? ownerRecord.leaveBalance : null;
          if (entitlements && Object.keys(entitlements).length > 0) {
            const reserved = existingArr.concat(acceptedNewLeaves).filter((lv) => {
              if (!lv || String(lv.userId || lv.requesterId || '') !== newOwnerId) return false;
              const st = String(lv.status || '').toLowerCase();
              return st === 'approved' || st.startsWith('pending');
            }).map((lv) => ({ ...lv, status: 'approved' }));
            const remaining = computeLeaveBalance(entitlements, reserved, sDate.slice(0, 4), cal);
            let bucket = leaveType;
            if (!(bucket in remaining)) {
              if ((leaveType === 'casual' || leaveType === 'emergency') && 'emergency' in remaining) bucket = 'emergency';
              else if ((leaveType === 'casual' || leaveType === 'emergency') && 'casual' in remaining) bucket = 'casual';
            }
            if (bucket === 'annual' && policies && policies.allowLeaveRollover !== false) {
              const yearNum = Number(sDate.slice(0, 4));
              const graceMonths = Number(policies.leaveRolloverGraceMonths) || 3;
              const expiry = graceMonths === 1 ? `${yearNum}-01-31` : graceMonths === 6 ? `${yearNum}-06-30` : graceMonths === 12 ? `${yearNum}-12-31` : `${yearNum}-03-31`;
              if (sDate <= expiry) {
                const prevReserved = existingArr.filter((lv) => lv && String(lv.userId || lv.requesterId || '') === newOwnerId
                  && String(lv.status || '').toLowerCase() === 'approved'
                  && String(lv.type || 'annual').toLowerCase() === 'annual'
                  && String(lv.startDate || '').slice(0, 4) === String(yearNum - 1));
                const prevRemaining = computeLeaveBalance(entitlements, prevReserved, String(yearNum - 1), cal);
                const capRaw = policies.leaveRolloverMaxDays !== undefined ? Number(policies.leaveRolloverMaxDays) : 5;
                const carried = Math.max(0, Math.min(Number(prevRemaining.annual) || 0, capRaw > 0 ? capRaw : Number(prevRemaining.annual) || 0));
                remaining.annual = Math.round(((remaining.annual || 0) + carried) * 100) / 100;
              }
            }
            if (bucket in remaining && item.days > remaining[bucket]) {
              return { blocked: true, error: `Leave exceeds remaining ${bucket} balance (${remaining[bucket]} days).` };
            }
          }
        }
        const directory = activeUsers.length > 0 ? activeUsers : existingUsers;
        const ownerUser = directory.find((u) => u && String(u.id) === newOwnerId);
        const requesterRole = String((ownerUser && ownerUser.role) || (newOwnerId === String(actor.id) ? actor.role : 'medical_rep'));
        const initial = resolveLeaveInitialState({
          requesterRole,
          policies,
          users: directory,
          now: new Date()
        });
        item.status = initial.status;
        item.approvals = initial.approvals;
        if (initial.autoApproval) item.autoApproval = initial.autoApproval;
        else delete item.autoApproval;
        if (initial.adminFallback) item.adminFallback = true;
        else delete item.adminFallback;
        acceptedNewLeaves.push(item);
        continue;
      }
      if (actorRole === 'admin') continue;
      if (['approved', 'accepted', 'disbursed'].includes(newStatus)) {
        const allowBuSelfApprove = wfKey === 'services' && actorRole === 'business_unit';
        if (!allowBuSelfApprove) {
          return { blocked: true, error: `Security Policy Violation: Cannot create pre-approved ${wfKey} record.` };
        }
      }
      if (['gpsRequests', 'accountLocationRequests', 'rescheduleRequests'].includes(wfKey)) {
        if (item.newLat !== undefined || item.newLng !== undefined) {
          const pinLat = Number(item.newLat); const pinLng = Number(item.newLng);
          if (!Number.isFinite(pinLat) || !Number.isFinite(pinLng) ||
              Math.abs(pinLat) > 90 || Math.abs(pinLng) > 180 || (pinLat === 0 && pinLng === 0)) {
            return { blocked: true, error: 'Invalid pin coordinates.' };
          }
        }
        const ownerUser = (activeUsers.length > 0 ? activeUsers : existingUsers).find((u) => u && String(u.id) === newOwnerId);
        const requesterRole = String((ownerUser && ownerUser.role) || actorRole);
        const initWf = resolveInitialWorkflowState(wfKey, requesterRole, 0, policies);
        if (initWf && initWf.initialStatus && newStatus !== 'approved') {
          item.status = initWf.initialStatus;
          item.approvals = initWf.approvals || {};
        } else if (newStatus === 'approved' && actorRole !== 'admin') {
          // Auto-approval (e.g. within radius) is a client claim the server
          // cannot verify here; park it on the first configured step.
          item.status = (initWf && initWf.initialStatus) || 'pending_dm';
          item.approvals = (initWf && initWf.approvals) || {};
        }
        continue;
      }
      if (wfKey === 'expenses' || wfKey === 'services') {
        const srvDeptCreate = wfKey === 'services' ? String(item.department || '').trim().toLowerCase() : '';
        const policyKeyCreate = wfKey === 'services' ? (srvDeptCreate === 'marketing' ? 'marketingServices' : 'commercialServices') : wfKey;
        const ownerUser = (activeUsers.length > 0 ? activeUsers : existingUsers).find((u) => u && String(u.id) === newOwnerId);
        const requesterRole = String((ownerUser && ownerUser.role) || (newOwnerId === String(actor.id) ? actor.role : actorRole));
        const initWf = resolveInitialWorkflowState(policyKeyCreate, requesterRole, item.amount || item.cost || 0, policies);
        if (initWf && initWf.initialStatus && !(wfKey === 'services' && actorRole === 'business_unit' && newStatus === 'approved')) {
          let finalStatus = initWf.initialStatus;
          let finalApprovals = initWf.approvals && typeof initWf.approvals === 'object' ? initWf.approvals : {};
          let finalFallback = Boolean(initWf.adminFallback);
          if (activeUsers.length > 0 && Array.isArray(initWf.chain) && initWf.chain.length > 0) {
            const vac = applyVacancyRule(wfKey, initWf.chain.map((s) => `pending_${s}`), activeRoleSet(activeUsers));
            finalStatus = vac.initialStatus;
            finalFallback = Boolean(vac.adminFallback);
            finalApprovals = {};
            for (const st of vac.chain) finalApprovals[st.replace(/^pending_/, '')] = { status: 'pending' };
          }
          if (actorRole === 'medical_rep' && newStatus.startsWith('pending_') && newStatus !== finalStatus && newStatus !== 'pending_shared') {
            // Settings may legitimately start a rep at LM/BU/HR/Admin when
            // earlier steps are switched off; only a step the configured
            // chain does not start at is a skip. A vacant DM chair is the
            // one client-side skip the server also honours at decision time.
            const vacantDmSkip = finalStatus === 'pending_dm' && newStatus === 'pending_lm' && hasVacantDmForUser(newOwnerId, existingUsers);
            if (!vacantDmSkip) {
              return { blocked: true, error: `Security Policy Violation: Cannot create ${wfKey} record at skipped step "${newStatus}".` };
            }
          }
          item.status = finalStatus;
          item.approvals = finalApprovals;
          if (finalFallback) item.adminFallback = true;
          else delete item.adminFallback;
        }
      }
      continue;
    }

    const reqOwnerId = String(prev.requesterId || prev.userId || prev.repId || '');
    const prevStatus = String(prev.status || '').toLowerCase();
    const nextStatus = String(item.status || '').toLowerCase();
    // Request fields are frozen once created: an approver (or the requester)
    // cannot quietly move the pin or retarget the request mid-approval.
    if (actorRole !== 'admin') {
      for (const k of ['newLat', 'newLng', 'targetId', 'accountId']) {
        if (k in prev) item[k] = prev[k];
      }
    }
    const shareChanged = didShareDecisionChange(prev, item);
    const statusOrApprovalsChanged =
      prevStatus !== nextStatus ||
      shareChanged ||
      JSON.stringify(prev.approvals || {}) !== JSON.stringify(item.approvals || {});

    if (actorRole === 'admin') {
      for (const k of ['amount', 'cost', 'days']) {
        if (k in prev && k in item && item[k] !== prev[k]) {
          console.info(`[State] Admin corrected ${wfKey}.${k} on ${prev.id}: ${prev[k]} -> ${item[k]}`);
        }
      }
    } else {
      restoreLockedMoneyFields(prev, item, actorRole, actor.id);
    }

    if (!statusOrApprovalsChanged) {
      continue;
    }

    // 1. Zero Self-Approval across all roles (including Admin)
    // Exception: LM who initiated an intra-line shared service may approve a subordinate DM's share at pending_lm (never own share)
    if (reqOwnerId && reqOwnerId === String(actor.id)) {
      const becameSelfApproved =
        !['approved', 'disbursed'].includes(prevStatus) &&
        ['approved', 'disbursed'].includes(nextStatus);
      if (becameSelfApproved) {
        const isLmSubShareCompletion =
          wfKey === 'services' &&
          actorRole === 'line_manager' &&
          prev.isShared &&
          Array.isArray(prev.shares) &&
          Array.isArray(item.shares) &&
          prev.shares.every((psh, idx) => {
            const nsh = item.shares[idx];
            if (!psh || !nsh) return false;
            const changed = String(psh.status || '').toLowerCase() !== String(nsh.status || '').toLowerCase();
            if (!changed) return true;
            return String(psh.status || '').toLowerCase() === 'pending_lm' &&
              String(psh.repId || '') !== String(actor.id) &&
              Boolean(psh.dmId && String(psh.dmId) !== String(actor.id));
          });
        if (!isLmSubShareCompletion) {
          return { blocked: true, error: 'Security Policy Violation: Self-approval or self-disbursement is prohibited.' };
        }
      }
    }

    if (actorRole === 'admin') continue;

    // Owner Cancel: any role may cancel their own still-pending request
    // (expenses/services), including a shared service whose pending shares
    // close with it. Approved/rejected shares and the approvals map must
    // not change under cover of a cancellation.
    if ((wfKey === 'expenses' || wfKey === 'services') && reqOwnerId && reqOwnerId === String(actor.id) &&
        (nextStatus === 'cancelled' || nextStatus === 'canceled')) {
      if (!(prevStatus === 'pending' || prevStatus.startsWith('pending_'))) {
        return { blocked: true, error: `Access Denied: Cannot cancel ${wfKey} record with status "${prevStatus}".` };
      }
      if (JSON.stringify(prev.approvals || {}) !== JSON.stringify(item.approvals || {})) {
        return { blocked: true, error: 'Access Denied: Cancellation cannot change approval steps.' };
      }
      if (wfKey === 'services' && Array.isArray(prev.shares) && Array.isArray(item.shares)) {
        for (let idx = 0; idx < prev.shares.length; idx++) {
          const psh = prev.shares[idx];
          const nsh = item.shares[idx];
          if (!psh || !nsh) continue;
          const pshStatus = String(psh.status || '').toLowerCase();
          const nshStatus = String(nsh.status || '').toLowerCase();
          if (pshStatus === nshStatus) continue;
          const wasPending = pshStatus === 'pending' || pshStatus.startsWith('pending_');
          if (!wasPending || (nshStatus !== 'cancelled' && nshStatus !== 'canceled')) {
            return { blocked: true, error: 'Access Denied: Cancellation can only close pending shares.' };
          }
        }
      }
      item.status = 'cancelled';
      continue;
    }

    // 2. Requesters (medical reps, and the GM for their own requests) cannot modify
    // approval states/transitions of existing items, except cancelling their own pending one.
    if (actorRole === 'medical_rep' || actorRole === 'general_manager') {
      const effectivePrev = wfKey === 'leaves' ? deriveEffectiveLeavePrevStatus(prev, prevStatus) : prevStatus;
      const isOwnCancel = reqOwnerId === String(actor.id) && (nextStatus === 'cancelled' || nextStatus === 'canceled') && effectivePrev.startsWith('pending');
      if (!isOwnCancel) {
        const label = actorRole === 'general_manager' ? 'General Manager' : 'Medical Reps';
        return { blocked: true, error: `Access Denied: ${label} cannot modify workflow decisions on ${wfKey}.` };
      }
    } else if (actorRole === 'hr') {
      // 3. HR scope: leaves and expenses only (cannot alter services or GPS approvals)
      if (wfKey !== 'leaves' && wfKey !== 'expenses') {
        return { blocked: true, error: `Access Denied: HR cannot modify ${wfKey} workflow decisions.` };
      }
    } else if (actorRole === 'product_manager') {
      // 4. Product Manager scope: marketing services on their assigned product line(s)
      if (wfKey !== 'services' || String(prev.department || item.department || '').toLowerCase() !== 'marketing') {
        return { blocked: true, error: `Access Denied: Product Manager is restricted to marketing services only.` };
      }
      const srvLines = [prev.lineId || item.lineId, ...(Array.isArray(prev.shares) ? prev.shares.map((s) => s && s.lineId) : [])].filter(Boolean).map(String);
      if (!srvLines.some((lid) => actorLineSet.has(lid))) {
        return { blocked: true, error: 'Access Denied: Marketing service does not belong to your assigned product line.' };
      }
    } else {
      // 5. Field Managers (DM / LM / BU): must belong to reporting subtree (or BU/LM line match for services)
      const inSubtree = Boolean(reqOwnerId && subSet.has(reqOwnerId));
      let lineMatch = false;
      if (wfKey === 'services' && ['business_unit', 'line_manager'].includes(actorRole)) {
        const srvLines = [prev.lineId || item.lineId, ...(Array.isArray(prev.shares) ? prev.shares.map((s) => s && s.lineId) : [])].filter(Boolean).map(String);
        lineMatch = srvLines.some((lid) => actorLineSet.has(lid));
      }
      if (!inSubtree && !lineMatch) {
        return { blocked: true, error: `Access Denied: ${wfKey} item belongs outside your reporting hierarchy.` };
      }
    }

    // 6. Tier-to-step check: actor role must match the pending step being decided
    if (wfKey === 'services' && prev.isShared && Array.isArray(prev.shares) && Array.isArray(item.shares) && shareChanged) {
      if (['approved', 'disbursed', 'accepted'].includes(nextStatus)
        && !item.shares.every((sh) => sh && String(sh.status || '').toLowerCase() === 'approved')) {
        return { blocked: true, error: 'Security Policy Violation: shared service cannot be approved before all shares are approved.' };
      }
      for (let idx = 0; idx < prev.shares.length; idx++) {
        const psh = prev.shares[idx];
        const nsh = item.shares[idx];
        if (!psh || !nsh) continue;
        const pshStatus = String(psh.status || '').toLowerCase();
        const nshStatus = String(nsh.status || '').toLowerCase();
        if (pshStatus === nshStatus) continue;
        if (String(psh.repId || '') === String(actor.id) && ['approved', 'accepted'].includes(nshStatus)) {
          return { blocked: true, error: 'Security Policy Violation: Self-approval of a share assigned to you is prohibited.' };
        }
        const shareOwnerId = String(psh.repId || reqOwnerId || '');
        const shareHasVacantDm = Boolean(prev.vacantDm) || hasVacantDmForUser(shareOwnerId, existingUsers);
        const shareDept = String(prev.department || item.department || '').trim().toLowerCase();
        const sharePolicyKey = shareDept === 'marketing' ? 'marketingServices' : 'commercialServices';
        const shareStored = resolveStoredChain(sharePolicyKey, prev, policies);
        const shareChain = Array.isArray(shareStored.chain) && shareStored.chain.length > 0
          ? shareStored.chain
          : chainFor(sharePolicyKey);
        const stepCheck = assertStepAllowed('services', pshStatus, nshStatus, actorRole, actor, {
          ownerId: shareOwnerId,
          hasVacantDm: shareHasVacantDm,
          chain: shareChain
        });
        if (!stepCheck.allowed) {
          return { blocked: true, error: stepCheck.error };
        }
      }
    } else {
      const hasVacantDm = Boolean(prev.vacantDm) || hasVacantDmForUser(reqOwnerId, existingUsers);
      // A vacant district manager means the record is effectively already past their step,
      // which is the same rule the chain applies when it is created.
      let effectivePrev = wfKey === 'leaves'
        ? deriveEffectiveLeavePrevStatus(prev, prevStatus)
        : prevStatus;
      if (hasVacantDm && effectivePrev === 'pending_dm') effectivePrev = 'pending_lm';
      // G: an old row that stored no chain but sat at "pending" with an empty approvals map
      // was raised when nobody had to approve it. It belongs to the admin, and must not
      // acquire a chain that did not exist when it was created.
      const srvDept = wfKey === 'services' ? String(prev.department || item.department || '').trim().toLowerCase() : '';
      if (wfKey === 'services' && !srvDept) {
        console.warn(`[State] service ${prev.id || item.id || 'unknown'} has empty department; using commercial chain`);
      }
      let dynamicChain = undefined;
      if (wfKey !== 'leaves') {
        const policyKey = wfKey === 'services' ? (srvDept === 'marketing' ? 'marketingServices' : 'commercialServices') : wfKey;
        const storedChain = resolveStoredChain(policyKey, prev, policies);
        if (storedChain.source === 'admin_only') {
          effectivePrev = 'pending_admin';
        } else if (Array.isArray(storedChain.chain) && storedChain.chain.length > 0) {
          const candidate = storedChain.chain.map((step) => `pending_${step}`);
          const stepKey = effectivePrev === 'pending' ? candidate[0] : effectivePrev;
          if (candidate.includes(stepKey)) dynamicChain = candidate;
        }
        // Vacant DM: the LM acts at the DM step (as the client allows), then the
        // configured chain continues without DM. With DM as the only step, the
        // LM's approval is final instead of bouncing to a BU step nobody enabled.
        if (hasVacantDm && prevStatus === 'pending_dm' &&
            ['gpsRequests', 'accountLocationRequests', 'rescheduleRequests'].includes(wfKey)) {
          const cfgChain = resolveInitialWorkflowState(wfKey, 'medical_rep', 0, policies).chain || [];
          const rest = cfgChain.filter((s) => s !== 'dm').map((s) => `pending_${s}`);
          dynamicChain = ['pending_lm', ...rest.filter((s) => s !== 'pending_lm')];
          effectivePrev = 'pending_lm';
        }
      }
      const intent = nextStatus === 'rejected'
        ? 'reject'
        : (nextStatus === 'cancelled' || nextStatus === 'canceled')
          ? 'cancel'
          : nextStatus === 'disbursed'
            ? 'disburse'
            : 'approve';
      // F: a leave follows the chain it was created with, so a step that was skipped for
      // want of a role stays skipped. Expenses and services follow companySettings / stored
      // chain when present, falling back to the default chain of their type.
      const serviceChain = dynamicChain || (wfKey === 'services'
        ? (srvDept === 'marketing' ? chainFor('marketingServices') : chainFor('services'))
        : chainFor(wfKey));
      const resolved = wfKey === 'leaves'
        ? resolveLeaveTransition({ leave: { ...prev, status: effectivePrev }, requested: nextStatus, actorRole, actorId: actor.id })
        : resolveTransition({
          wfKey,
          currentStatus: effectivePrev,
          role: actorRole,
          intent,
          actorId: actor.id,
          ownerId: reqOwnerId,
          chain: serviceChain
        });
      // The real leaves screen (js/leaves.js) leaves status unchanged (e.g. 'pending' or
      // 'pending_dm') during intermediate DM/LM/BU steps and writes item.approvals[step].
      const isLegacyLeaveStep = wfKey === 'leaves'
        && prevStatus.startsWith('pending')
        && nextStatus === prevStatus
        && intent === 'approve'
        && resolved && resolved.ok
        && String(resolved.nextStatus || '').startsWith('pending_');
      if (isLegacyLeaveStep) {
        const currentStep = effectivePrev.replace(/^pending_/, '');
        const prevApp = prev.approvals && typeof prev.approvals === 'object' ? prev.approvals : {};
        const nextApp = item.approvals && typeof item.approvals === 'object' ? item.approvals : {};
        for (const stepKey of Object.keys(nextApp)) {
          if (stepKey === currentStep) continue;
          const prevSt = String((prevApp[stepKey] && prevApp[stepKey].status) || '').toLowerCase();
          const nextSt = String((nextApp[stepKey] && nextApp[stepKey].status) || '').toLowerCase();
          if (nextSt === 'approved' && prevSt !== 'approved') {
            return { blocked: true, error: `Invalid transition: cannot approve step "${stepKey}" while deciding "${currentStep}".` };
          }
        }
        item.status = resolved.nextStatus;
      } else {
        const decided = assertRequestedStatus(resolved, nextStatus);
        if (!decided.ok) {
          return { blocked: true, error: decided.error };
        }
        // The status written is the server's answer, which the check above has confirmed is
        // the one the caller asked for.
        item.status = decided.nextStatus;
      }
    }
  }
  return { blocked: false };
}

async function enforceMasterWriteGuards(incomingPayload, existingPayload, actor, txClient) {
  const execQuery = txClient && typeof txClient.query === 'function' ? txClient.query.bind(txClient) : query;
  const actorRole = normalizeRole(actor.role);

  // D: a GM may submit their own expense, service request or leave, and cancel one of
  // their own while it is still open. They are scoped exactly like a medical rep, so the
  // rest of this guard (visits, settings, catalogs, users, other people's records) keeps
  // them view-only. Until this, the blanket refusal here meant a GM's request could not
  // reach the chain at all.
  const isRequesterOnly = actorRole === 'medical_rep' || actorRole === 'general_manager';

  const base = existingPayload && typeof existingPayload === 'object' ? existingPayload : {};
  const sanitizedIncoming = sanitizeXssStringsDeep({ ...incomingPayload });
  const subSet = new Set([String(actor.id)]);
  if (actorRole !== 'admin' && !isRequesterOnly) {
    const subs = await getSubordinateIds(actor.id, txClient);
    subs.forEach((id) => subSet.add(String(id)));
  }
  const actorLineSet = getActorLineSet(actor, base);
  const next = mergeScopedMasterPayload(base, sanitizedIncoming, actor, actorRole, {
    subordinateIds: subSet,
    lineIds: actorLineSet
  });
  const baseUsers = Array.isArray(base.users) ? base.users : [];

  // A vacancy is a fact about the user table, not about whatever the payload carried: a
  // client that sends no users array would otherwise make every role look vacant.
  let settingsForChain = base.companySettings || null;
  try {
    const cfgRes = await execQuery(`SELECT settings FROM company_settings WHERE id = 'default' LIMIT 1`);
    if (cfgRes.rows.length > 0 && cfgRes.rows[0].settings) settingsForChain = cfgRes.rows[0].settings;
  } catch (e) {
    console.error('[State] could not read company settings for the approval chain:', e && e.message);
  }

  let activeUsers = [];
  try {
    const activeRes = await execQuery(`SELECT id, role, status FROM users WHERE deleted_at IS NULL AND status = 'Active'`);
    activeUsers = Array.isArray(activeRes.rows) ? activeRes.rows : [];
  } catch (e) {
    console.error('[State] could not read active users for the approval chain:', e && e.message);
  }

  const baseHolidays = Array.isArray(base.publicHolidays) ? base.publicHolidays : [];
  for (const wfKey of ['leaves', 'expenses', 'services', 'gpsRequests', 'accountLocationRequests', 'rescheduleRequests']) {
    if (wfKey in next) {
      const checked = enforceWorkflowGuards(wfKey, next[wfKey], base[wfKey], actor, subSet, actorLineSet, baseUsers, settingsForChain, activeUsers, baseHolidays);
      if (checked && checked.blocked) {
        return { statusCode: 403, error: checked.error };
      }
    }
  }

  // Protect and sanitize salesBudgets for every role (including admin overlay + amount validation)
  const budgetRejected = [];
  next.salesBudgets = mergeBudgetWrites(
    base.salesBudgets,
    next.salesBudgets,
    actor,
    actorRole,
    actorLineSet,
    subSet,
    budgetRejected
  );

  // Catalogs (doctors, accounts, announcements...) are written by privileged roles
  // only: every client sends the whole payload, so an unguarded array in the body
  // let a rep rewrite or wipe records they could merely read. Whatever the guard
  // refuses is carried back to the caller instead of vanishing behind a 200.
  const catalogGuard = guardCatalogWrites(next, base, actor, actorRole, { subordinateIds: subSet, lineIds: actorLineSet });
  const catalogRejected = [...(Array.isArray(catalogGuard && catalogGuard.rejected) ? catalogGuard.rejected : []), ...budgetRejected];

  // Directory writes are admin-only, so an approved Location Request's
  // coordinates are applied here, server-side, on the transition to approved
  // (the workflow guard above already validated the approver and the chain).
  // The client still applies them locally for instant feedback; its copy of
  // the directory record is restored by the catalog guard and this wins.
  if (Array.isArray(next.accountLocationRequests)) {
    const baseLocById = new Map((Array.isArray(base.accountLocationRequests) ? base.accountLocationRequests : [])
      .filter((r) => r && r.id != null).map((r) => [String(r.id), r]));
    const dirKeyByType = { doctor: 'doctors', hospital: 'hospitals', pharmacy: 'pharmacies' };
    for (const req of next.accountLocationRequests) {
      if (!req || String(req.status || '').toLowerCase() !== 'approved') continue;
      const prev = req.id != null ? baseLocById.get(String(req.id)) : null;
      if (prev && String(prev.status || '').toLowerCase() === 'approved') continue;
      const lat = Number(req.newLat); const lng = Number(req.newLng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180 || (lat === 0 && lng === 0)) continue;
      const dirKey = dirKeyByType[String(req.targetType || req.accountType || 'doctor').toLowerCase()];
      const targetId = req.targetId || req.accountId;
      if (!dirKey || targetId == null || !Array.isArray(next[dirKey])) continue;
      const recIdx = next[dirKey].findIndex((r) => r && String(r.id) === String(targetId));
      if (recIdx < 0) continue;
      const rec = { ...next[dirKey][recIdx], lat, lng };
      if (req.newAddress) {
        rec.address = req.newAddress;
        if (dirKey === 'doctors') rec.clinicAddress = req.newAddress;
      }
      next[dirKey] = next[dirKey].slice();
      next[dirKey][recIdx] = rec;
    }
  }

  // Visits are written only through the visit endpoints, which run the GPS and
  // grace-period policy and set the server clock. A visits array in a non-admin
  // master body would let a rep mark their own visits verified.
  if (actorRole !== 'admin') {
    if (Array.isArray(base.visits)) next.visits = base.visits;
    else delete next.visits;
  } else if (!Array.isArray(next.visits) && Array.isArray(base.visits)) {
    next.visits = base.visits;
  }

  if (actorRole !== 'admin') {
    // Absent in base means not seeded yet: only admin may seed these, so a
    // non-admin payload cannot plant them on an empty master.
    for (const k of ['companySettings', 'productLines', 'salesTargets', 'monthlyTargets']) {
      if (base[k] !== undefined) next[k] = base[k];
      else delete next[k];
    }

    // Areas, products and distributors are admin-only catalogs (Marco,
    // 2026-12-26): every non-admin save restores the stored copy.
    // publicHolidays stays HR-editable for leave management.
    for (const k of ['distributors', 'products', 'areas']) {
      if (base[k] !== undefined) next[k] = base[k];
      else delete next[k];
    }

    if (actorRole !== 'hr') {
      if (base.publicHolidays !== undefined) next.publicHolidays = base.publicHolidays;
      else delete next.publicHolidays;
    }

    const existingUsers = Array.isArray(base.users) ? base.users : [];
    const existingUserMap = new Map(existingUsers.filter((u) => u && u.id).map((u) => [String(u.id), u]));

    if (actorRole === 'hr') {
      // Marco, 2026-12-28: HR must not edit users. The stored record wins
      // for every field except leaveBalance, which HR manages for leave
      // exceptions. New users HR sends are dropped, not created.
      if (existingUsers.length === 0) {
        next.users = [];
      } else if (Array.isArray(next.users)) {
        const incomingById = new Map(
          next.users.filter((u) => u && u.id).map((u) => [String(u.id), u])
        );
        next.users = existingUsers.map((prev) => {
          if (!prev || !prev.id) return prev;
          const incoming = incomingById.get(String(prev.id));
          if (!incoming || normalizeRole(prev.role) === 'admin') return prev;
          if (incoming.leaveBalance && typeof incoming.leaveBalance === 'object') {
            return { ...prev, leaveBalance: incoming.leaveBalance };
          }
          return prev;
        });
      } else {
        next.users = existingUsers;
      }
    } else if (existingUsers.length > 0 && Array.isArray(next.users)) {
      next.users = existingUsers.map((existingU) => {
        if (!existingU || !existingU.id) return existingU;
        if (String(existingU.id) !== String(actor.id)) {
          return existingU;
        }
        const matchedIncoming = next.users.find((u) => u && String(u.id) === String(existingU.id));
        if (!matchedIncoming) return existingU;
        const { password, ...safeIncoming } = preserveUserIdentityFields(existingU, matchedIncoming);
        return safeIncoming;
      });
    } else {
      // Includes the empty-master case: non-admins never seed the user list.
      next.users = existingUsers;
    }
  } else if (Array.isArray(next.users)) {
    next.users = next.users.map((u) => {
      if (!u || typeof u !== 'object') return u;
      const { password, ...cleanU } = u;
      return cleanU;
    });
  }

  return { ok: true, payload: next, catalogRejected };
}

let schemaEnsured = false;
async function ensureAppStateTable() {
  if (schemaEnsured) return;
  await query(`
    CREATE TABLE IF NOT EXISTS app_state (
      key TEXT PRIMARY KEY,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT
    )
  `);
  await query(`ALTER TABLE app_state ENABLE ROW LEVEL SECURITY`).catch(() => {});
  schemaEnsured = true;
}

async function buildInitialMasterFromTables() {
  const [usersRes, linesRes, terrRes, docsRes, visitsRes, leavesRes, expRes, svcRes, cfgRes] = await Promise.all([
    query(`SELECT id, name, name_ar, email, employee_code, role, title, manager_id, line_id, line_ids, area_id, area_ids, product_ids, phone, hire_date, status, must_change_password, leave_balance FROM users WHERE deleted_at IS NULL ORDER BY name`),
    query(`SELECT id, name, name_ar, status, call_frequency, products, line_manager_id FROM product_lines ORDER BY name`),
    query(`SELECT id, name, code, line_id, rep_id, dm_id, bu_id, bricks FROM territories ORDER BY name`),
    query(`SELECT id, name, specialty, class, clinic_address, area_id, line_id, rep_id, lat, lng FROM doctors WHERE deleted_at IS NULL ORDER BY name`),
    query(`SELECT id, rep_id, doctor_id, target_type, doctor_name, line_id, area_id, visit_date, visit_time, period, visit_type, status, gps_status, products, product_ids, comment, plan_id, source, double_with_user_id, double_with_user_ids, plan_stage, plan_approvals, approved_by, giveaway_samples, is_offline, reschedule_history FROM visits ORDER BY visit_date DESC LIMIT 500`).catch(() => query(`SELECT id, rep_id, doctor_id, target_type, doctor_name, line_id, area_id, visit_date, visit_time, period, visit_type, status, gps_status, products, product_ids, comment, plan_id, source FROM visits ORDER BY visit_date DESC LIMIT 500`)),
    query(`SELECT * FROM leaves ORDER BY created_at DESC LIMIT 200`),
    query(`SELECT * FROM expenses ORDER BY created_at DESC LIMIT 200`),
    query(
      `SELECT s.*, COALESCE(json_agg(ss.*) FILTER (WHERE ss.id IS NOT NULL), '[]'::json) AS shares
       FROM services s
       LEFT JOIN service_shares ss ON ss.service_id = s.id
       GROUP BY s.id
       ORDER BY s.created_at DESC
       LIMIT 200`
    ).catch(() => query(`SELECT * FROM services ORDER BY created_at DESC LIMIT 200`)),
    query(`SELECT id, settings FROM company_settings WHERE id = 'default' LIMIT 1`)
  ]);

  // The snapshot becomes the truth on first read, so say which collections were cut off
  const seedLimits = { visits: 500, leaves: 200, expenses: 200, services: 200 };
  const seedTruncated = Object.keys(seedLimits).filter((key) => {
    const rows = { visits: visitsRes, leaves: leavesRes, expenses: expRes, services: svcRes }[key].rows;
    return Array.isArray(rows) && rows.length >= seedLimits[key];
  });

  return {
    _seedTruncated: seedTruncated,
    users: usersRes.rows.map((u) => ({
      id: u.id,
      name: u.name,
      nameAr: u.name_ar || u.name,
      email: u.email,
      employeeCode: u.employee_code,
      role: u.role,
      title: u.title,
      managerId: u.manager_id,
      lineId: u.line_id,
      lineIds: Array.isArray(u.line_ids) ? u.line_ids : [],
      areaId: u.area_id,
      areaIds: Array.isArray(u.area_ids) ? u.area_ids : [],
      productIds: Array.isArray(u.product_ids) ? u.product_ids : [],
      phone: u.phone,
      hireDate: u.hire_date,
      status: u.status || 'Active',
      mustChangePassword: Boolean(u.must_change_password),
      leaveBalance: u.leave_balance || {}
    })),
    productLines: linesRes.rows.map((pl) => ({
      id: pl.id,
      name: pl.name,
      nameAr: pl.name_ar || pl.name,
      status: pl.status || 'Active',
      callFrequency: pl.call_frequency || {},
      products: Array.isArray(pl.products) ? pl.products : [],
      lineManagerId: pl.line_manager_id
    })),
    areas: terrRes.rows.map((t) => ({
      id: t.id,
      name: t.name,
      code: t.code,
      lineId: t.line_id,
      repId: t.rep_id,
      dmId: t.dm_id,
      buId: t.bu_id,
      bricks: Array.isArray(t.bricks) ? t.bricks : []
    })),
    doctors: docsRes.rows.map((d) => ({
      id: d.id,
      name: d.name,
      specialty: d.specialty,
      class: d.class || 'B',
      clinicAddress: d.clinic_address,
      areaId: d.area_id,
      lineId: d.line_id,
      repId: d.rep_id,
      lat: d.lat,
      lng: d.lng
    })),
    visits: visitsRes.rows.map((v) => ({
      id: v.id,
      repId: v.rep_id,
      doctorId: v.doctor_id,
      targetType: v.target_type || 'doctor',
      doctorName: v.doctor_name,
      lineId: v.line_id,
      areaId: v.area_id,
      date: v.visit_date ? String(v.visit_date).slice(0, 10) : null,
      time: v.visit_time,
      period: v.period,
      visitType: v.visit_type || 'single',
      status: v.status || 'planned',
      gpsStatus: v.gps_status || 'unverified',
      products: Array.isArray(v.products) ? v.products : [],
      productIds: Array.isArray(v.product_ids) ? v.product_ids : [],
      comment: v.comment,
      planId: v.plan_id || null,
      source: v.source || null,
      doubleWithUserId: v.double_with_user_id || null,
      doubleWithUserIds: Array.isArray(v.double_with_user_ids) ? v.double_with_user_ids : [],
      planStage: v.plan_stage || null,
      planApprovals: v.plan_approvals || {},
      approvedBy: v.approved_by || null,
      giveawaySamples: v.giveaway_samples ?? [],
      isOffline: Boolean(v.is_offline),
      rescheduleHistory: Array.isArray(v.reschedule_history) ? v.reschedule_history : [],
      // The server stamp travels with the row: a client that has it can send it back as
      // the base for its next save, and a row seeded from this payload is not mistaken
      // for a copy with no version (which always won).
      updatedAt: v.updated_at || null,
      createdAt: v.created_at || null
    })),
    leaves: leavesRes.rows.map(mapLeafRow),
    expenses: expRes.rows.map(mapExpenseRow),
    services: svcRes.rows.map(mapServiceRow),
    companySettings: cfgRes.rows[0]?.settings || {}
  };
}

router.get('/master', requireAuth, async (req, res) => {
  try {
    await ensureAppStateTable();
    const sinceRaw = req.query && req.query.since ? Number(req.query.since) : 0;
    if (sinceRaw > 0) {
      const metaCheck = await query(`SELECT updated_at FROM app_state WHERE key = 'master_data' LIMIT 1`);
      if (metaCheck.rows.length > 0) {
        const updatedAt = metaCheck.rows[0].updated_at;
        const updatedMs = updatedAt ? new Date(updatedAt).getTime() : 0;
        if (updatedMs > 0 && updatedMs <= sinceRaw) {
          return res.json({ unchanged: true, updatedAt });
        }
      }
    }
    const existing = await query(`SELECT payload, updated_at, updated_by FROM app_state WHERE key = 'master_data' LIMIT 1`);
    const actorRole = normalizeRole(req.user.role);
    const subSet = new Set([String(req.user.id)]);
    if (actorRole !== 'admin' && actorRole !== 'medical_rep') {
      const subs = await getSubordinateIds(req.user.id);
      subs.forEach((id) => subSet.add(String(id)));
    }
    if (existing.rows.length > 0) {
      const row = existing.rows[0];
      const actorLineSet = getActorLineSet(req.user, row.payload);
      return res.json({
        payload: scopeMasterPayloadForRead(row.payload, req.user, subSet, actorLineSet),
        updatedAt: row.updated_at,
        updatedBy: row.updated_by
      });
    }

    const seeded = await buildInitialMasterFromTables();
    const ins = await query(
      `INSERT INTO app_state (key, payload, updated_by)
       VALUES ('master_data', $1::jsonb, 'system-seed')
       ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload
       RETURNING payload, updated_at, updated_by`,
      [JSON.stringify(seeded)]
    );
    const seededLineSet = getActorLineSet(req.user, ins.rows[0].payload);
    return res.json({
      payload: scopeMasterPayloadForRead(ins.rows[0].payload, req.user, subSet, seededLineSet),
      updatedAt: ins.rows[0].updated_at,
      updatedBy: ins.rows[0].updated_by
    });
  } catch (err) {
    console.error('[State] GET /master error:', err);
    return res.status(500).json({ error: 'Failed to load master state.' });
  }
});


// Summarize a master write for the audit log: per-collection added/removed
// counts only, never record contents, so the log stays small no matter how
// large the payload is. Returns null when nothing changed.
function summarizeMasterDiff(existingPayload, payload) {
  const before = existingPayload && typeof existingPayload === 'object' ? existingPayload : {};
  const after = payload && typeof payload === 'object' ? payload : {};
  const changes = {};
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const key of keys) {
    const a = before[key];
    const b = after[key];
    if (Array.isArray(a) || Array.isArray(b)) {
      const idsOf = (arr) => new Set((Array.isArray(arr) ? arr : []).filter((r) => r && r.id != null).map((r) => String(r.id)));
      const aIds = idsOf(a);
      const bIds = idsOf(b);
      let added = 0;
      let removed = 0;
      for (const id of bIds) if (!aIds.has(id)) added++;
      for (const id of aIds) if (!bIds.has(id)) removed++;
      const lenDelta = (Array.isArray(b) ? b.length : 0) - (Array.isArray(a) ? a.length : 0);
      if (added || removed || lenDelta) changes[key] = { added, removed };
    } else if (JSON.stringify(a) !== JSON.stringify(b)) {
      changes[key] = { changed: true };
    }
  }
  return Object.keys(changes).length ? changes : null;
}

router.put('/master', requireAuth, async (req, res) => {
  try {
    await ensureAppStateTable();
    const rawPayload = req.body && typeof req.body === 'object' ? (req.body.payload || req.body) : null;
    if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
      return res.status(400).json({ error: 'Invalid master_data payload.' });
    }
    const completeness = assertCompleteMasterPayload(rawPayload);
    if (!completeness.ok) {
      return res.status(400).json({
        error: 'Incomplete master payload',
        missing: completeness.missing
      });
    }

    const baseUpdatedAt = req.body && typeof req.body === 'object' ? req.body.baseUpdatedAt : undefined;
    const actorRole = normalizeRole(req.user.role);

    const client = await pool.connect();
    let payload = null;
    let savedUpdatedAt = null;
    let catalogRejected = [];
    let serverLeaves = [];
    let auditChanges = null;
    try {
      await client.query('BEGIN');

      // The settings version and the master write commit together or not at all.
      // This used to run after the commit with .catch(() => {}): a bump that failed
      // left the master row saved and the version untouched, which is exactly the
      // stale-settings hole M7 closed. It runs first so the lock order matches
      // PUT /api/settings (company_settings, then app_state) and the two cannot
      // deadlock against each other.
      if (actorRole === 'admin' && rawPayload && rawPayload.companySettings && typeof rawPayload.companySettings === 'object') {
        const wf = rawPayload.companySettings.approvalWorkflows;
        if (wf && typeof wf === 'object') {
          for (const k of ['expenses', 'commercialServices', 'marketingServices', 'leaves']) {
            const cfg = wf[k];
            if (cfg && typeof cfg === 'object') {
              const wfErr = validateApprovalChainConfig(k, cfg);
              if (wfErr) {
                await client.query('ROLLBACK');
                return res.status(400).json({ error: wfErr });
              }
            }
          }
        }
        await client.query(
          `INSERT INTO company_settings (id, settings, version, updated_at)
           VALUES ('default', $1::jsonb, 1, NOW())
           ON CONFLICT (id) DO UPDATE SET
             settings = EXCLUDED.settings,
             version = COALESCE(company_settings.version, 1) + 1,
             updated_at = NOW()`,
          [JSON.stringify(rawPayload.companySettings)]
        );
      }

      const curRes = await client.query(`SELECT payload, updated_at FROM app_state WHERE key = 'master_data' FOR UPDATE`);
      const existingRow = curRes.rows[0] || null;
      const pre = checkPrecondition(existingRow ? existingRow.updated_at : null, baseUpdatedAt, actorRole);
      if (!pre.ok) {
        await client.query('ROLLBACK');
        const errBody = { error: pre.error };
        if (pre.updatedAt) errBody.updatedAt = pre.updatedAt;
        return res.status(pre.status || 409).json(errBody);
      }
      if (pre.forcedByAdmin) {
        console.info(`[State] Admin force-write on master_data without baseUpdatedAt by ${req.user.email || req.user.id}`);
      }

      const existingPayload = existingRow ? existingRow.payload : null;
      const guardResult = await enforceMasterWriteGuards(rawPayload, existingPayload, req.user, client);
      if (!guardResult.ok) {
        await client.query('ROLLBACK');
        return res.status(guardResult.statusCode || 403).json({ error: guardResult.error });
      }
      payload = guardResult.payload;
      auditChanges = summarizeMasterDiff(existingPayload, payload);
      catalogRejected = Array.isArray(guardResult.catalogRejected) ? guardResult.catalogRejected : [];
      const prevLeavesById = new Map(
        (existingPayload && Array.isArray(existingPayload.leaves) ? existingPayload.leaves : [])
          .filter((l) => l && l.id != null)
          .map((l) => [String(l.id), l])
      );
      serverLeaves = (payload && Array.isArray(payload.leaves) ? payload.leaves : [])
        .filter((l) => {
          if (!l || l.id == null) return false;
          const prevL = prevLeavesById.get(String(l.id));
          if (!prevL) return true;
          return String(prevL.status || '') !== String(l.status || '');
        });

      const userAuthDiffs = diffUserAuthRows(
        existingPayload && Array.isArray(existingPayload.users) ? existingPayload.users : [],
        payload && Array.isArray(payload.users) ? payload.users : [],
        actorRole,
        req.user.id
      );
      for (const diff of userAuthDiffs) {
        if (diff.fields.role !== undefined && !VALID_ROLES.has(diff.fields.role)) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: `Invalid user role "${diff.fields.role}" for user ${diff.id}.` });
        }
      }

      const updatedBy = req.user.email || req.user.id || 'system';
      const up = await client.query(
        `INSERT INTO app_state (key, payload, updated_at, updated_by)
         VALUES ('master_data', $1::jsonb, NOW(), $2)
         ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW(), updated_by = EXCLUDED.updated_by
         RETURNING updated_at`,
        [JSON.stringify(payload), updatedBy]
      );
      savedUpdatedAt = up.rows[0].updated_at;

      if (userAuthDiffs.length > 0) {
        for (const diff of userAuthDiffs) {
          const cols = Object.keys(diff.fields);
          if (cols.length === 0) continue;
          const setClauses = [];
          const params = [];
          cols.forEach((col) => {
            const isJsonb = JSONB_FIELDS.has(col);
            params.push(isJsonb ? JSON.stringify(diff.fields[col]) : diff.fields[col]);
            setClauses.push(`${col} = $${params.length}${isJsonb ? '::jsonb' : ''}`);
          });
          params.push(diff.id);
          await client.query(
            `UPDATE users SET ${setClauses.join(', ')}, updated_at = NOW() WHERE id = $${params.length} AND deleted_at IS NULL`,
            params
          );
        }
        console.info(`[State] users table synced: ${userAuthDiffs.length} rows (${userAuthDiffs.map((d) => d.id).join(', ')})`);
      }

      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK').catch(() => {});
      throw txErr;
    } finally {
      client.release();
    }

    if (auditChanges) {
      await writeAuditLog({
        actorId: req.user.id,
        actorEmail: req.user.email,
        actorRole,
        action: 'MASTER_WRITE',
        targetType: 'master_data',
        targetId: null,
        metadata: { changes: auditChanges, impersonatedBy: req.user.impersonatedBy || null },
        ipAddress: req.ip
      });
    }

    const responseBody = { ok: true, updatedAt: savedUpdatedAt };
    if (serverLeaves.length > 0) {
      responseBody.serverLeaves = serverLeaves;
    }
    if (Array.isArray(catalogRejected) && catalogRejected.length > 0) {
      // The save went through for everything the actor may write; these changes were
      // refused. Naming them is the difference between a silent revert and a user
      // who knows their edit did not stick.
      responseBody.catalogRejected = catalogRejected;
    }
    return res.json(responseBody);
  } catch (err) {
    console.error('[State] PUT /master error:', err);
    return res.status(500).json({ error: 'Failed to save master state.' });
  }
});

router.get('/distributor-sales', requireAuth, requireRoles(['admin', 'business_unit', 'line_manager', 'product_manager', 'district_manager']), async (req, res) => {
  try {
    const sinceRaw = req.query && req.query.since ? Number(req.query.since) : 0;
    const meta = await getSalesMeta();
    if (sinceRaw > 0 && meta.updatedMs > 0 && meta.updatedMs <= sinceRaw) {
      return res.json({ unchanged: true, updatedAt: meta.updatedAt });
    }
    const filters = {};
    const role = normalizeRole(req.user.role);
    if (role !== 'admin') {
      if (role === 'product_manager') {
        const curMaster = await query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
        filters.lineIds = Array.from(resolveActorLineIds(req.user, curMaster.rows[0]?.payload || null));
      } else {
        const subIds = await getSubordinateIds(req.user.id);
        filters.teamIds = Array.from(new Set([String(req.user.id), ...subIds.map(String)]));
      }
    }
    const monthFilter = req.query && req.query.month ? String(req.query.month).trim() : '';
    if (monthFilter) {
      filters.month = monthFilter;
    }
    const offset = Math.max(0, parseInt(req.query?.offset, 10) || 0);
    const appliedLimit = clampSalesReadLimit(req.query?.limit);
    filters.limit = appliedLimit;
    filters.offset = offset;
    const { rows: payload, truncated } = await getFilteredSalesRowsPage(filters);
    const responseBody = {
      payload,
      updatedAt: meta.updatedAt
    };
    if (truncated) {
      responseBody.truncated = true;
    }
    return res.json(responseBody);
  } catch (err) {
    console.error('[State] GET /distributor-sales error:', err);
    return res.status(500).json({ error: 'Failed to load distributor sales.' });
  }
});

router.put('/distributor-sales', requireAuth, requireRoles(['admin', 'business_unit', 'line_manager', 'product_manager']), async (req, res) => {
  try {
    const rawMode = req.body && typeof req.body.mode === 'string' ? req.body.mode.trim().toLowerCase() : 'replace';
    if (!['replace', 'append', 'upsert'].includes(rawMode)) {
      return res.status(400).json({ error: 'Invalid sales write mode.' });
    }
    const actorRole = normalizeRole(req.user.role);
    const modeAuth = authorizeSalesWriteMode(rawMode, actorRole);
    if (!modeAuth.allowed) {
      return res.status(modeAuth.status || 403).json({ error: modeAuth.error });
    }
    const mode = modeAuth.mode;
    const isFinal = req.body && req.body.isFinal === false ? false : true;
    const rawBatchId = req.body && req.body.batchId != null ? String(req.body.batchId).trim() : '';
    if (rawBatchId && !/^[A-Za-z0-9_-]{8,64}$/.test(rawBatchId)) {
      return res.status(400).json({ error: 'Invalid batchId format.' });
    }
    if (mode === 'replace' && !isFinal && !rawBatchId) {
      return res.status(400).json({ error: 'batchId is required for non-final replace chunks.' });
    }
    const payload = req.body && 'payload' in req.body ? req.body.payload : req.body;
    if (!Array.isArray(payload)) {
      return res.status(400).json({ error: 'distributor-sales payload must be an array.' });
    }
    const validation = assertSalesPayload(payload);
    if (!validation.ok) {
      return res.status(400).json({ error: 'Sales payload rejected', reason: validation.reason });
    }
    if (mode === 'replace') {
      const replaceCheck = assertReplaceAllowed(payload, {
        mode,
        allowEmpty: Boolean(req.body && req.body.allowEmpty === true),
        role: actorRole
      });
      if (!replaceCheck.ok) {
        return res.status(replaceCheck.status || 409).json({
          error: replaceCheck.reason,
          code: replaceCheck.code || 'EMPTY_REPLACE_BLOCKED'
        });
      }
    }

    const updatedBy = req.user.email || req.user.id || 'system';
    if (mode === 'append') {
      let subIds = [];
      let lineIds = [];
      if (actorRole !== 'admin') {
        subIds = await getSubordinateIds(req.user.id);
        const curMaster = await query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
        lineIds = Array.from(getActorLineSet(req.user, curMaster.rows[0]?.payload || null));
      }
      const { kept, dropped } = filterSalesRowsForActor(payload, req.user, actorRole, subIds, lineIds);
      const saved = await saveSalesRows(kept, 'append', updatedBy, { isFinal });
      return res.json({
        ok: true,
        updatedAt: saved.updatedAt,
        rowCount: saved.rowCount,
        inserted: saved.inserted || 0,
        skipped: saved.skipped || 0,
        outOfScope: dropped.length
      });
    }

    const saved = await saveSalesRows(payload, mode, updatedBy, {
      isFinal,
      batchId: rawBatchId || undefined
    });
    if (saved.staged) {
      return res.json({ ok: true, staged: true });
    }
    return res.json({ ok: true, updatedAt: saved.updatedAt, rowCount: saved.rowCount });
  } catch (err) {
    console.error('[State] PUT /distributor-sales error:', err);
    return res.status(500).json({ error: 'Failed to save distributor sales.' });
  }
});

/**
 * Resolves the visit's target. Three outcomes matter and they are not the same:
 *   { resolved: false }                the id is missing or names nothing we know
 *   { resolved: true, lat: null, ... } the target exists but carries no coordinates
 *   { resolved: true, lat, lng }       the target exists and can be geofenced
 * Folding the first into the second is what let a visit naming a doctor that does
 * not exist skip GPS validation.
 */
async function lookupServerTargetPoint(targetId, targetType, needTerritory = false) {
  if (!targetId) return { resolved: false, lat: null, lng: null };
  const id = String(targetId);
  const type = String(targetType || 'doctor').toLowerCase();
  const tableOrder =
    type === 'pharmacy'
      ? ['pharmacies', 'doctors', 'hospitals']
      : type === 'hospital'
        ? ['hospitals', 'doctors', 'pharmacies']
        : ['doctors', 'pharmacies', 'hospitals'];

  let exists = false;
  let record = null;
  let payload = null;
  for (const tbl of tableOrder) {
    try {
      const r = await query(`SELECT lat, lng, rep_id, area_id, line_id FROM ${tbl} WHERE id = $1 LIMIT 1`, [id]);
      const row = r.rows && r.rows[0];
      if (!row) continue;
      exists = true;
      if (!record) record = { id, repId: row.rep_id || null, areaId: row.area_id || null, lineId: row.line_id || null };
      if (row.lat != null && row.lng != null) {
        record = { ...record, lat: Number(row.lat), lng: Number(row.lng) };
        break;
      }
    } catch (_) {}
  }

  // The master payload is large; only pull it when the territory gate
  // needs the Directory record, or when the DB tables did not resolve.
  if (!needTerritory && exists && record && record.lat != null && record.lng != null) {
    return { resolved: true, lat: record.lat, lng: record.lng, record, payload: null };
  }
  try {
    const mRes = await query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
    const master = mRes.rows && mRes.rows[0] && mRes.rows[0].payload;
    if (master && typeof master === 'object') {
      payload = master;
      for (const coll of tableOrder) {
        const list = Array.isArray(master[coll]) ? master[coll] : [];
        const match = list.find((item) => item && String(item.id) === id);
        if (!match) continue;
        exists = true;
        // The master Directory record carries the territory fields the
        // visit gate needs; DB tables are the fallback.
        record = match;
        break;
      }
    }
  } catch (_) {}

  const lat = record && record.lat != null ? Number(record.lat) : null;
  const lng = record && record.lng != null ? Number(record.lng) : null;
  return { resolved: exists, lat, lng, record, payload };
}

router.post('/visits', requireAuth, requireRoles(['admin', 'business_unit', 'line_manager', 'product_manager', 'district_manager', 'medical_rep']), async (req, res) => {
  try {
    const v = req.body || {};
    if (!v.id) {
      return res.status(400).json({ error: 'Visit id is required.' });
    }
    const actorRole = normalizeRole(req.user.role);
    const repId = actorRole === 'medical_rep' ? req.user.id : (v.repId || req.user.id);
    const allowedVisitStatus = ['planned', 'completed', 'missed', 'pending_approval', 'approved', 'rejected', 'cancelled'];
    if (v.status && !allowedVisitStatus.includes(String(v.status).toLowerCase())) {
      return res.status(400).json({ error: `status must be one of: ${allowedVisitStatus.join(', ')}.` });
    }
    // A day that does not exist used to reach Postgres and come back as a 500.
    if (v.date && !isRealCalendarDate(v.date)) {
      return res.status(400).json({ error: 'date must be a real calendar day in YYYY-MM-DD form.' });
    }
    await ensureVisitColumns().catch(() => {});
    const existingRes = await query(`SELECT * FROM visits WHERE id = $1 LIMIT 1`, [String(v.id)]).catch(() => ({ rows: [] }));
    const existingVisit = existingRes.rows[0] || null;
    // The Joint Visit partner may complete the owner's visit even when the
    // owner is not in his reporting hierarchy.
    const actorIsCompanion = existingVisit && companionIds(existingVisit).includes(String(req.user.id));
    if (repId !== req.user.id && actorRole !== 'admin' && !actorIsCompanion) {
      const subIds = await getSubordinateIds(req.user.id);
      if (!subIds.includes(repId)) {
        return res.status(403).json({ error: 'Access Denied: Cannot record visit outside your reporting hierarchy.' });
      }
    }
    let ownerRole = repId === req.user.id ? req.user.role : 'medical_rep';
    if (repId !== req.user.id) {
      const ownerRes = await query(`SELECT role FROM users WHERE id = $1 LIMIT 1`, [repId]).catch(() => ({ rows: [] }));
      if (ownerRes.rows[0]) ownerRole = ownerRes.rows[0].role;
    }
    // Territory is judged when a target is first recorded or changed.
    // Completing/rescheduling an existing visit keeps its target even if
    // the doctor was reassigned after planning.
    const targetChanged = !existingVisit || String(existingVisit.doctor_id || '') !== String(v.doctorId || '');
    const needTerritory = actorRole !== 'admin' && targetChanged;
    const [policies, targetPoint] = await Promise.all([
      getCompanyPolicies(),
      lookupServerTargetPoint(v.doctorId, v.targetType, needTerritory)
    ]);
    let territoryOk = null;
    if (needTerritory) {
      const ownerSubIds = normalizeRole(ownerRole) === 'medical_rep'
        ? []
        : await getSubordinateIds(repId).catch(() => []);
      territoryOk = Boolean(v.doctorId) && targetInOwnerTerritory({
        payload: targetPoint.payload,
        ownerId: repId,
        subordinateIds: ownerSubIds,
        target: targetPoint.record
      });
    }
    const decisionCheck = validateVisitDecisions({
      visit: v,
      actorId: req.user.id,
      actorRole: req.user.role,
      ownerId: repId,
      ownerRole,
      existing: existingVisit,
      territoryOk
    });
    if (!decisionCheck.ok) {
      return res.status(decisionCheck.statusCode || 403).json({ error: decisionCheck.error });
    }
    const policyCheck = decisionCheck.idempotentCompleted
      ? { ok: true, gpsStatus: existingVisit.gps_status || 'none', deviceLat: existingVisit.device_lat ?? null, deviceLng: existingVisit.device_lng ?? null, targetLat: existingVisit.target_lat ?? null, targetLng: existingVisit.target_lng ?? null, distanceMeters: existingVisit.distance_meters ?? null }
      : validateVisitAgainstPolicies(v, req.user.role, policies, targetPoint);
    if (!policyCheck.ok) {
      return res.status(policyCheck.statusCode || 422).json({ error: policyCheck.error });
    }
    // A new plan's approval state is the server's, from admin Settings: an empty
    // chain (or the owner's own step smart-skipped) waits on the admin, and a
    // client claiming "planned" cannot skip approval. Existing rows keep theirs,
    // except a rescheduled approved plan, which needs a fresh approval.
    const isPlanVisit = v.source === 'plan' || v.source === 'planned' || Boolean(v.planId);
    if (actorRole !== 'admin' && rescheduleNeedsFreshApproval(existingVisit, v)) {
      const planState = resolvePlanApprovalState(ownerRole, policies, req.user.role);
      v.status = planState.status;
      v.planStage = planState.planStage;
      v.approvedBy = null;
      v.planApprovals = {};
    } else if (isPlanVisit && ['planned', 'pending_approval'].includes(String(v.status || 'planned').toLowerCase()) && !existingVisit) {
      const planState = resolvePlanApprovalState(ownerRole, policies, req.user.role);
      v.status = planState.status;
      v.planStage = planState.planStage;
    }
    // The copy the caller started from: the server timestamp it last saw for this row.
    // The server compares against the stored one, so an older copy cannot win.
    // The comparison is made at millisecond precision because that is the precision the
    // API hands out (JSON dates carry milliseconds, the column carries microseconds);
    // without it every copy a client read back would look older than the row it read.
    const rawBaseUpdatedAt = v.serverUpdatedAt || v.updated_at || null;
    const baseUpdatedAt = rawBaseUpdatedAt && !Number.isNaN(Date.parse(String(rawBaseUpdatedAt)))
      ? String(rawBaseUpdatedAt)
      : null;
    const upsertSql = actorRole === 'admin'
      ? `INSERT INTO visits (id, rep_id, doctor_id, target_type, doctor_name, line_id, area_id, visit_date, visit_time, period, visit_type, status, gps_status, device_lat, device_lng, target_lat, target_lng, distance_meters, products, product_ids, comment, plan_id, source, double_with_user_id, double_with_user_ids, plan_stage, plan_approvals, approved_by, giveaway_samples, is_offline, reschedule_history, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::date, CURRENT_DATE), $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19::jsonb, $20::jsonb, $21, $22, $23, $24, $25::jsonb, $26, $27::jsonb, $28, $29::jsonb, $30, $31::jsonb, NOW())
         ON CONFLICT (id) DO UPDATE SET
           doctor_id = EXCLUDED.doctor_id,
           target_type = EXCLUDED.target_type,
           doctor_name = EXCLUDED.doctor_name,
           line_id = EXCLUDED.line_id,
           area_id = EXCLUDED.area_id,
           visit_date = EXCLUDED.visit_date,
           visit_time = EXCLUDED.visit_time,
           period = EXCLUDED.period,
           visit_type = EXCLUDED.visit_type,
           status = EXCLUDED.status,
           gps_status = EXCLUDED.gps_status,
           device_lat = EXCLUDED.device_lat,
           device_lng = EXCLUDED.device_lng,
           target_lat = EXCLUDED.target_lat,
           target_lng = EXCLUDED.target_lng,
           distance_meters = EXCLUDED.distance_meters,
           products = EXCLUDED.products,
           product_ids = EXCLUDED.product_ids,
           comment = EXCLUDED.comment,
           plan_id = EXCLUDED.plan_id,
           source = EXCLUDED.source,
           double_with_user_id = EXCLUDED.double_with_user_id,
           double_with_user_ids = EXCLUDED.double_with_user_ids,
           plan_stage = EXCLUDED.plan_stage,
           plan_approvals = EXCLUDED.plan_approvals,
           approved_by = EXCLUDED.approved_by,
           giveaway_samples = EXCLUDED.giveaway_samples,
           is_offline = EXCLUDED.is_offline,
           reschedule_history = EXCLUDED.reschedule_history,
           updated_at = NOW()
         WHERE date_trunc('milliseconds', visits.updated_at) <= COALESCE($32::timestamptz, 'infinity'::timestamptz)
         RETURNING updated_at`
      : `INSERT INTO visits (id, rep_id, doctor_id, target_type, doctor_name, line_id, area_id, visit_date, visit_time, period, visit_type, status, gps_status, device_lat, device_lng, target_lat, target_lng, distance_meters, products, product_ids, comment, plan_id, source, double_with_user_id, double_with_user_ids, plan_stage, plan_approvals, approved_by, giveaway_samples, is_offline, reschedule_history, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::date, CURRENT_DATE), $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19::jsonb, $20::jsonb, $21, $22, $23, $24, $25::jsonb, $26, $27::jsonb, $28, $29::jsonb, $30, $31::jsonb, NOW())
         ON CONFLICT (id) DO UPDATE SET
           doctor_id = EXCLUDED.doctor_id,
           target_type = EXCLUDED.target_type,
           doctor_name = EXCLUDED.doctor_name,
           line_id = EXCLUDED.line_id,
           area_id = EXCLUDED.area_id,
           visit_date = EXCLUDED.visit_date,
           visit_time = EXCLUDED.visit_time,
           period = EXCLUDED.period,
           visit_type = EXCLUDED.visit_type,
           status = EXCLUDED.status,
           gps_status = EXCLUDED.gps_status,
           device_lat = EXCLUDED.device_lat,
           device_lng = EXCLUDED.device_lng,
           target_lat = EXCLUDED.target_lat,
           target_lng = EXCLUDED.target_lng,
           distance_meters = EXCLUDED.distance_meters,
           products = EXCLUDED.products,
           product_ids = EXCLUDED.product_ids,
           comment = EXCLUDED.comment,
           plan_id = EXCLUDED.plan_id,
           source = EXCLUDED.source,
           double_with_user_id = EXCLUDED.double_with_user_id,
           double_with_user_ids = EXCLUDED.double_with_user_ids,
           plan_stage = EXCLUDED.plan_stage,
           plan_approvals = EXCLUDED.plan_approvals,
           approved_by = EXCLUDED.approved_by,
           giveaway_samples = EXCLUDED.giveaway_samples,
           is_offline = EXCLUDED.is_offline,
           reschedule_history = EXCLUDED.reschedule_history,
           updated_at = NOW()
         WHERE visits.rep_id = EXCLUDED.rep_id
           AND date_trunc('milliseconds', visits.updated_at) <= COALESCE($32::timestamptz, 'infinity'::timestamptz)
         RETURNING updated_at`;
    const upsertRes = await query(upsertSql, [
        String(v.id),
        repId,
        v.doctorId || null,
        v.targetType || 'doctor',
        v.doctorName || null,
        v.lineId || null,
        v.areaId || null,
        v.date || null,
        v.time || null,
        v.period || null,
        v.visitType || 'single',
        v.status || 'planned',
        policyCheck.gpsStatus,
        policyCheck.deviceLat,
        policyCheck.deviceLng,
        policyCheck.targetLat,
        policyCheck.targetLng,
        policyCheck.distanceMeters,
        JSON.stringify(v.products || []),
        JSON.stringify(v.productIds || []),
        v.comment || null,
        v.planId || null,
        v.source || null,
        v.doubleWithUserId || (Array.isArray(v.doubleWithUserIds) && v.doubleWithUserIds[0]) || null,
        JSON.stringify(Array.isArray(v.doubleWithUserIds) ? v.doubleWithUserIds : (v.doubleWithUserId ? [v.doubleWithUserId] : [])),
        v.planStage || null,
        JSON.stringify(v.planApprovals && typeof v.planApprovals === 'object' ? v.planApprovals : {}),
        v.approvedBy || null,
        JSON.stringify(v.giveawaySamples ?? []),
        Boolean(v.isOffline),
        JSON.stringify(Array.isArray(v.rescheduleHistory) ? v.rescheduleHistory : []),
        baseUpdatedAt
      ]
    );
    const written = upsertRes && Array.isArray(upsertRes.rows) ? upsertRes.rows[0] : null;
    if (!written) {
      // Nothing was written: the row belongs to someone else, or a newer copy is
      // already saved and the guard refused the overwrite.
      const existingRes = await query(`SELECT * FROM visits WHERE id = $1 LIMIT 1`, [String(v.id)]);
      const existing = existingRes && Array.isArray(existingRes.rows) ? existingRes.rows[0] : null;
      if (existing && actorRole !== 'admin' && String(existing.rep_id) !== String(repId)) {
        const outcome = visitUpsertOutcome(0);
        return res.status(outcome.status).json(outcome.body);
      }
      if (existing && baseUpdatedAt) {
        // The caller's copy is older than what is stored. This is a conflict, not a
        // success: answering 200 let the client treat the write as done and drop its
        // copy, and handing back a usable base let it win one round trip later.
        // conflictUpdatedAt is informational, so the caller can show which version
        // won; it is deliberately not the name the caller sends its base under.
        return res.status(409).json({
          error: 'A newer copy of this visit is already saved. Reload and try again.',
          code: 'VISIT_STALE',
          conflictUpdatedAt: existing.updated_at,
          data: existing
        });
      }
      return res.status(409).json({ error: 'Visit was not saved; reload and try again.', code: 'VISIT_NOT_SAVED' });
    }
    return res.json({ ok: true, id: String(v.id), updatedAt: written.updated_at });
  } catch (err) {
    console.error('[State] POST /visits error:', err);
    return res.status(500).json({ error: 'Failed to save visit.' });
  }
});

// Visit records are locked: plans cannot be deleted by their owner and
// completed visits cannot be edited. Deleting any visit is admin-only.
router.delete('/visits/:id', requireAuth, requireRoles(['admin']), async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    if (!id) return res.status(400).json({ error: 'Visit id required.' });
    const role = normalizeRole(req.user.role);
    await query(`DELETE FROM visits WHERE id = $1`, [id]);
    // A deleted visit changes coverage and missed-call reports retroactively, so it leaves a trace
    await writeAuditLog({
      actorId: req.user.id,
      actorEmail: req.user.email,
      actorRole: role,
      action: 'VISIT_DELETED',
      targetType: 'visit',
      targetId: id,
      metadata: {},
      ipAddress: req.ip
    });
    return res.json({ ok: true, id });
  } catch (err) {
    console.error('[State] DELETE /visits/:id error:', err);
    return res.status(500).json({ error: 'Failed to delete visit.' });
  }
});

let chatTableEnsured = false;
async function ensureChatTable() {
  if (chatTableEnsured) return;
  await query(`
    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      sender_id TEXT NOT NULL,
      sender_name TEXT NOT NULL DEFAULT '',
      sender_role TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL DEFAULT '',
      timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      status TEXT NOT NULL DEFAULT 'sent',
      read_by JSONB NOT NULL DEFAULT '[]'::jsonb,
      shared_card JSONB
    )
  `);
  await query(`ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`);
  await query(`
    CREATE TABLE IF NOT EXISTS chat_memberships (
      user_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, conversation_id)
    )
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS chat_channel_names (
      conversation_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await Promise.all([
    query(`CREATE INDEX IF NOT EXISTS idx_chat_conv_ts ON chat_messages(conversation_id, timestamp)`),
    query(`CREATE INDEX IF NOT EXISTS idx_chat_ts ON chat_messages(timestamp)`)
  ]);
  chatTableEnsured = true;
}

function mapChatRow(r) {
  return {
    id: r.id,
    conversationId: r.conversation_id,
    senderId: r.sender_id,
    senderName: r.sender_name || 'Employee',
    senderRole: r.sender_role || 'rep',
    text: r.text || '',
    timestamp: r.timestamp ? new Date(r.timestamp).toISOString() : new Date().toISOString(),
    status: r.status || 'sent',
    readBy: Array.isArray(r.read_by) ? r.read_by : [],
    sharedCard: r.shared_card || null
  };
}

async function buildChatAccessContext(user) {
  const masterRes = await query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`).catch(() => ({ rows: [] }));
  const payload = masterRes.rows[0]?.payload || {};
  return {
    payload,
    users: Array.isArray(payload.users) ? payload.users : [],
    lines: Array.isArray(payload.productLines) ? payload.productLines : [],
    areas: Array.isArray(payload.areas) ? payload.areas : []
  };
}

// Seed a joined_at row for every current group member and drop rows for
// people who left, so a new/transferred member never sees history from
// before they joined and a returner starts fresh. Runs on chat requests;
// the pair set is small (users x their groups).
async function syncChatMemberships(chatCtx, actor) {
  // Never wipe joined_at rows on an empty/partial master payload.
  if (!chatCtx.users.length || !chatCtx.lines.length) return [];
  const channels = listGroupChannels(chatCtx, actor);
  const userIds = [];
  const convIds = [];
  channels.forEach((c) => c.memberIds.forEach((uid) => { userIds.push(uid); convIds.push(c.id); }));
  if (userIds.length > 0) {
    await query(
      `INSERT INTO chat_memberships (user_id, conversation_id)
       SELECT * FROM unnest($1::text[], $2::text[])
       ON CONFLICT (user_id, conversation_id) DO NOTHING`,
      [userIds, convIds]
    );
    await query(
      `DELETE FROM chat_memberships
       WHERE (user_id, conversation_id) NOT IN (SELECT * FROM unnest($1::text[], $2::text[]))`,
      [userIds, convIds]
    );
  } else {
    await query(`DELETE FROM chat_memberships`);
  }
  return channels;
}

async function chatChannelMeta(userId, channelIds) {
  const [namesRes, joinedRes] = await Promise.all([
    channelIds.length
      ? query(`SELECT conversation_id, name FROM chat_channel_names WHERE conversation_id = ANY($1::text[])`, [channelIds])
      : Promise.resolve({ rows: [] }),
    query(`SELECT conversation_id, joined_at FROM chat_memberships WHERE user_id = $1`, [userId])
  ]);
  const channelNames = {};
  namesRes.rows.forEach((r) => { channelNames[r.conversation_id] = r.name; });
  const joinedAt = {};
  joinedRes.rows.forEach((r) => { joinedAt[r.conversation_id] = new Date(r.joined_at).toISOString(); });
  return { channelNames, joinedAt };
}

router.get('/chat', requireAuth, async (req, res) => {
  try {
    await ensureChatTable();
    const userId = String(req.user.id || '');
    const chatCtx = await buildChatAccessContext(req.user);
    const groupChannels = await syncChatMemberships(chatCtx, req.user);
    const myGroupIds = groupChannels.filter((c) => c.memberIds.includes(userId)).map((c) => c.id);

    // Older-history page for one channel (scroll up).
    const olderConv = String((req.query && req.query.conversationId) || '').trim();
    const beforeRaw = req.query && req.query.before ? Date.parse(req.query.before) : NaN;
    if (olderConv && !isNaN(beforeRaw)) {
      if (!canReadChannel(olderConv, req.user, chatCtx)) {
        return res.status(403).json({ error: 'Access Denied: not a member of this channel' });
      }
      const rowsRes = await query(
        `SELECT cm.id, cm.conversation_id, cm.sender_id, cm.sender_name, cm.sender_role, cm.text, cm.timestamp, cm.status, cm.read_by, cm.shared_card
         FROM chat_messages cm
         LEFT JOIN chat_memberships m ON m.conversation_id = cm.conversation_id AND m.user_id = $3
         WHERE cm.conversation_id = $1 AND cm.timestamp < $2
           AND cm.timestamp >= COALESCE(m.joined_at, '-infinity'::timestamptz)
         ORDER BY cm.timestamp DESC
         LIMIT 100`,
        [olderConv, new Date(beforeRaw).toISOString(), userId]
      );
      return res.json({
        payload: rowsRes.rows.reverse().map(mapChatRow),
        hasMore: rowsRes.rows.length >= 100
      });
    }

    const directRes = await query(
      `SELECT DISTINCT conversation_id FROM chat_messages WHERE conversation_id LIKE 'direct2.%'`
    );
    const myDirectIds = directRes.rows
      .map((r) => String(r.conversation_id || ''))
      .filter((cid) => {
        const parts = parseDirectChannel(cid);
        return parts && parts.includes(userId) && canReadChannel(cid, req.user, chatCtx);
      });
    const channelIds = [...myGroupIds, ...myDirectIds];
    const meta = await chatChannelMeta(userId, channelIds);

    const sinceRaw = req.query && req.query.since ? Number(req.query.since) : 0;
    const metaRes = await query(`
      SELECT EXTRACT(EPOCH FROM GREATEST(
        COALESCE((SELECT MAX(updated_at) FROM chat_messages), '-infinity'::timestamptz),
        COALESCE((SELECT MAX(updated_at) FROM chat_channel_names), '-infinity'::timestamptz)
      )) * 1000 AS max_ms`);
    const maxMs = Math.floor(Number(metaRes.rows[0]?.max_ms || 0));
    if (sinceRaw > 0 && maxMs > 0 && maxMs <= sinceRaw) {
      return res.json({ unchanged: true, updatedAt: new Date(maxMs).toISOString(), channelIds, ...meta });
    }
    if (channelIds.length === 0) {
      return res.json({ payload: [], updatedAt: new Date().toISOString(), channelIds, ...meta });
    }
    // Newest 200 per channel, newest 2000 overall, nothing from before joined_at.
    const rowsRes = await query(
      `SELECT id, conversation_id, sender_id, sender_name, sender_role, text, timestamp, status, read_by, shared_card
       FROM (
         SELECT cm.id, cm.conversation_id, cm.sender_id, cm.sender_name, cm.sender_role, cm.text, cm.timestamp, cm.status, cm.read_by, cm.shared_card,
                ROW_NUMBER() OVER (PARTITION BY cm.conversation_id ORDER BY cm.timestamp DESC) AS rn
         FROM chat_messages cm
         LEFT JOIN chat_memberships m ON m.conversation_id = cm.conversation_id AND m.user_id = $2
         WHERE cm.conversation_id = ANY($1::text[])
           AND cm.timestamp >= COALESCE(m.joined_at, '-infinity'::timestamptz)
       ) recent
       WHERE rn <= 200
       ORDER BY timestamp DESC
       LIMIT 2000`,
      [channelIds, userId]
    );
    return res.json({
      payload: rowsRes.rows.reverse().map(mapChatRow),
      updatedAt: maxMs > 0 ? new Date(maxMs).toISOString() : new Date().toISOString(),
      channelIds,
      ...meta
    });
  } catch (err) {
    console.error('[State] GET /chat error:', err);
    return res.status(500).json({ error: 'Failed to load chat messages.' });
  }
});

// shortcut: in-memory per-instance rate limit; move to DB/Redis if chat
// abuse ever needs a hard cross-instance cap.
const chatSendLog = new Map();
function chatRateLimited(userId) {
  const now = Date.now();
  const log = (chatSendLog.get(userId) || []).filter((t) => now - t < 60000);
  if (log.length >= 20) { chatSendLog.set(userId, log); return true; }
  log.push(now);
  chatSendLog.set(userId, log);
  return false;
}

function sanitizeSharedCard(raw, payload, actor, chatCtx) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (JSON.stringify(raw).length > 2000) return undefined;
  const card = {
    type: 'doctor',
    id: String(raw.id || '').slice(0, 200),
    title: String(raw.title || '').slice(0, 200),
    subtitle: String(raw.subtitle || '').slice(0, 300)
  };
  if (!card.id || !card.title) return undefined;
  const doctors = payload && Array.isArray(payload.doctors) ? payload.doctors : [];
  const doctor = doctors.find((d) => d && String(d.id) === card.id);
  if (!doctor) return undefined;
  if (!isDoctorInSenderScope(doctor, actor, chatCtx)) return 'out_of_scope';
  return sanitizeXssStringsDeep(card);
}

router.post('/chat', requireAuth, async (req, res) => {
  try {
    await ensureChatTable();
    const b = req.body || {};
    const conversationId = String(b.conversationId || '').trim();
    const rawText = String(b.text || '').trim().slice(0, 4000);
    const text = sanitizeXssStringsDeep(rawText).trim();
    if (!conversationId || !text) {
      return res.status(400).json({ error: 'conversationId and text are required.' });
    }
    if (chatRateLimited(String(req.user.id))) {
      return res.status(429).json({ error: 'Too many messages. Wait a minute and try again.' });
    }
    const chatCtx = await buildChatAccessContext(req.user);
    if (!canPostChannel(conversationId, req.user, chatCtx)) {
      return res.status(403).json({ error: 'Access Denied: not a member of this channel' });
    }
    const sharedCard = b.sharedCard ? sanitizeSharedCard(b.sharedCard, chatCtx.payload, req.user, chatCtx) : null;
    if (sharedCard === 'out_of_scope') {
      return res.status(403).json({ error: 'Access Denied: this doctor is outside your scope.' });
    }
    if (sharedCard === undefined) {
      return res.status(400).json({ error: 'Invalid shared card.' });
    }
    await syncChatMemberships(chatCtx, req.user);
    const id = String(b.id || `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`).slice(0, 200);
    const senderId = String(req.user.id);
    const senderName = String(req.user.name || req.user.email || 'Employee');
    const senderRole = String(req.user.role || 'rep');
    const readBy = [senderId];

    const insertRes = await query(
      `INSERT INTO chat_messages (id, conversation_id, sender_id, sender_name, sender_role, text, timestamp, updated_at, status, read_by, shared_card)
       VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW(), 'sent', $7::jsonb, $8::jsonb)
       ON CONFLICT (id) DO NOTHING
       RETURNING id`,
      [id, conversationId, senderId, senderName, senderRole, text, JSON.stringify(readBy), sharedCard ? JSON.stringify(sharedCard) : null]
    );
    if (insertRes.rows.length === 0) {
      const existing = await query(`SELECT sender_id, conversation_id FROM chat_messages WHERE id = $1`, [id]);
      const row = existing.rows[0];
      if (row && String(row.sender_id) === senderId && row.conversation_id === conversationId) {
        return res.json({ ok: true, id, duplicate: true });
      }
      return res.status(409).json({ error: 'Message id already used.' });
    }
    return res.json({ ok: true, id });
  } catch (err) {
    console.error('[State] POST /chat error:', err);
    return res.status(500).json({ error: 'Failed to send chat message.' });
  }
});

router.post('/chat/read', requireAuth, async (req, res) => {
  try {
    await ensureChatTable();
    const conversationId = String((req.body && req.body.conversationId) || '').trim();
    if (!conversationId) return res.status(400).json({ error: 'conversationId is required.' });
    const chatCtx = await buildChatAccessContext(req.user);
    if (!canReadChannel(conversationId, req.user, chatCtx)) {
      return res.status(403).json({ error: 'Access Denied: not a member of this channel' });
    }
    const userId = String(req.user.id);
    const isDirect = conversationId.startsWith('direct2.');

    await query(
      `UPDATE chat_messages
       SET read_by = read_by || jsonb_build_array($2),
           status = CASE WHEN $3 THEN 'read' ELSE status END,
           updated_at = NOW()
       WHERE conversation_id = $1 AND sender_id <> $2 AND NOT (read_by ? $2)`,
      [conversationId, userId, isDirect]
    );
    return res.json({ ok: true });
  } catch (err) {
    console.error('[State] POST /chat/read error:', err);
    return res.status(500).json({ error: 'Failed to mark chat messages as read.' });
  }
});

router.post('/chat/rename', requireAuth, async (req, res) => {
  try {
    await ensureChatTable();
    const conversationId = String((req.body && req.body.conversationId) || '').trim();
    const name = sanitizeXssStringsDeep(String((req.body && req.body.name) || '').trim().slice(0, 80)).trim();
    if (!conversationId || !name) {
      return res.status(400).json({ error: 'conversationId and name are required.' });
    }
    const chatCtx = await buildChatAccessContext(req.user);
    if (!isChannelOwner(conversationId, req.user, chatCtx)) {
      return res.status(403).json({ error: 'Access Denied: only a group owner can rename this group' });
    }
    await query(
      `INSERT INTO chat_channel_names (conversation_id, name, updated_by, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (conversation_id) DO UPDATE SET name = EXCLUDED.name, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [conversationId, name, String(req.user.id)]
    );
    return res.json({ ok: true, conversationId, name });
  } catch (err) {
    console.error('[State] POST /chat/rename error:', err);
    return res.status(500).json({ error: 'Failed to rename group.' });
  }
});

router.get('/audit', requireAuth, requireRoles(['admin']), async (_req, res) => {
  try {
    await ensureAppStateTable();
    const masterRes = await query(`SELECT payload, updated_at FROM app_state WHERE key = 'master_data' LIMIT 1`);
    const blob = (masterRes.rows[0] && masterRes.rows[0].payload) || {};
    const masterUpdatedAt = (masterRes.rows[0] && masterRes.rows[0].updated_at) || null;

    async function safeQuery(sql) {
      try {
        const r = await query(sql);
        return { rows: r.rows || [], error: null };
      } catch (err) {
        return { rows: [], error: err && err.message ? err.message : 'Query failed' };
      }
    }

    const [
      usersQ,
      linesQ,
      terrQ,
      docsQ,
      hospQ,
      pharmQ,
      leavesQ,
      expQ,
      svcQ,
      salesCntQ,
      salesMetaQ
    ] = await Promise.all([
      safeQuery(`SELECT id, name, email, role, status, manager_id, line_id FROM users WHERE deleted_at IS NULL`),
      safeQuery(`SELECT id, name, status, line_manager_id FROM product_lines`),
      safeQuery(`SELECT id, name, code, line_id, rep_id, dm_id, bu_id FROM territories`),
      safeQuery(`SELECT id, name, area_id, line_id, rep_id, lat, lng FROM doctors WHERE deleted_at IS NULL`),
      safeQuery(`SELECT id, name, area_id, line_id, rep_id, lat, lng FROM hospitals WHERE deleted_at IS NULL`),
      safeQuery(`SELECT id, name, area_id, line_id, rep_id, lat, lng FROM pharmacies WHERE deleted_at IS NULL`),
      safeQuery(`SELECT * FROM leaves`),
      safeQuery(`SELECT * FROM expenses`),
      safeQuery(`SELECT * FROM services`),
      safeQuery(`SELECT COUNT(*)::int AS cnt FROM distributor_sales_records`),
      safeQuery(`SELECT payload, updated_at FROM app_state WHERE key = 'distributor_sales_meta' LIMIT 1`)
    ]);

    const entities = {
      users: usersQ.error ? { error: usersQ.error } : diffEntity(
        blob.users,
        usersQ.rows.map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
          status: u.status,
          managerId: u.manager_id,
          lineId: u.line_id
        })),
        ['name', 'email', 'role', 'status', 'managerId', 'lineId']
      ),
      productLines: linesQ.error ? { error: linesQ.error } : diffEntity(
        blob.productLines,
        linesQ.rows.map((p) => ({
          id: p.id,
          name: p.name,
          status: p.status,
          lineManagerId: p.line_manager_id
        })),
        ['name', 'status', 'lineManagerId']
      ),
      areas: terrQ.error ? { error: terrQ.error } : diffEntity(
        blob.areas,
        terrQ.rows.map((t) => ({
          id: t.id,
          name: t.name,
          code: t.code,
          lineId: t.line_id,
          repId: t.rep_id,
          dmId: t.dm_id,
          buId: t.bu_id
        })),
        ['name', 'code', 'lineId', 'repId', 'dmId', 'buId']
      ),
      doctors: docsQ.error ? { error: docsQ.error } : diffEntity(
        blob.doctors,
        docsQ.rows.map((d) => ({
          id: d.id,
          name: d.name,
          areaId: d.area_id,
          lineId: d.line_id,
          repId: d.rep_id,
          lat: d.lat,
          lng: d.lng
        })),
        ['name', 'areaId', 'lineId', 'repId', 'lat', 'lng']
      ),
      hospitals: hospQ.error ? { error: hospQ.error } : diffEntity(
        blob.hospitals,
        hospQ.rows.map((h) => ({
          id: h.id,
          name: h.name,
          areaId: h.area_id,
          lineId: h.line_id,
          repId: h.rep_id,
          lat: h.lat,
          lng: h.lng
        })),
        ['name', 'areaId', 'lineId', 'repId', 'lat', 'lng']
      ),
      pharmacies: pharmQ.error ? { error: pharmQ.error } : diffEntity(
        blob.pharmacies,
        pharmQ.rows.map((p) => ({
          id: p.id,
          name: p.name,
          areaId: p.area_id,
          lineId: p.line_id,
          repId: p.rep_id,
          lat: p.lat,
          lng: p.lng
        })),
        ['name', 'areaId', 'lineId', 'repId', 'lat', 'lng']
      ),
      leaves: leavesQ.error ? { error: leavesQ.error } : diffEntity(
        blob.leaves,
        leavesQ.rows.map(mapLeafRow),
        ['userId', 'status', 'startDate', 'endDate']
      ),
      expenses: expQ.error ? { error: expQ.error } : diffEntity(
        blob.expenses,
        expQ.rows.map(mapExpenseRow),
        ['requesterId', 'status', 'amount']
      ),
      services: svcQ.error ? { error: svcQ.error } : diffEntity(
        blob.services,
        svcQ.rows.map(mapServiceRow),
        ['requesterId', 'status', 'cost']
      )
    };

    const metaRow = salesMetaQ.rows[0] || null;
    const metaCount = metaRow && metaRow.payload && typeof metaRow.payload.rowCount === 'number'
      ? metaRow.payload.rowCount
      : null;
    const tableSalesCount = salesCntQ.error ? null : (salesCntQ.rows[0] ? salesCntQ.rows[0].cnt : 0);

    return res.json({
      checkedAt: new Date().toISOString(),
      masterUpdatedAt,
      entities,
      distributorSales: {
        tableRowCount: tableSalesCount,
        metaRowCount: metaCount,
        metaUpdatedAt: metaRow ? metaRow.updated_at : null,
        error: salesCntQ.error || salesMetaQ.error || null
      }
    });
  } catch (err) {
    console.error('[State] GET /audit error:', err);
    return res.status(500).json({ error: 'Failed to run state audit.' });
  }
});

router._testHelpers = {
  scopeMasterPayloadForRead,
  enforceMasterWriteGuards,
  getActorLineSet,
  mapLeafRow,
  mapExpenseRow,
  mapServiceRow
};

module.exports = router;
