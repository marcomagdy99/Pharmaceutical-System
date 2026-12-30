const { pool, query, writeAuditLog } = require('../config/db');
const { requireAuth, requireRoles, normalizeRole, getSubordinateIds } = require('../middleware/auth');
const { getCompanyPolicies, validateVisitAgainstPolicies, resolvePlanApprovalState } = require('./policyEngine');
const { ensureVisitColumns } = require('./schemaEnsure');
const { getSalesMeta, saveSalesRows, getFilteredSalesRows, getFilteredSalesRowsPage, clampSalesReadLimit } = require('./salesStore');
const { assertSalesPayload, assertReplaceAllowed, authorizeSalesWriteMode, filterSalesRowsForActor } = require('./salesPayload');
const { mergeBudgetWrites } = require('./budgetGuards');
const { assertCompleteMasterPayload, checkPrecondition } = require('./masterPayload');
const { didShareDecisionChange, restoreLockedMoneyFields } = require('./moneyLock');
const { scopeMasterPayload, mergeScopedMasterPayload } = require('./masterScope');
const { guardCatalogWrites } = require('./masterCatalog');
const { isRealCalendarDate } = require('./visitDate');
const { canReadChannel, canPostChannel, listGroupChannels, parseDirectChannel, isChannelOwner, isDoctorInSenderScope } = require('./chatAccess');
const { assertStepAllowed, deriveEffectiveLeavePrevStatus } = require('./workflowSteps');
const { resolveLeaveInitialState, resolveLeaveTransition, activeRoleSet } = require('./leaveChain');
const { countLeaveWorkingDays, computeLeaveBalance } = require('./leaveBalance');
const { resolveTransition, assertRequestedStatus, chainFor, applyVacancyRule } = require('./workflowStatuses');
const { resolveStoredChain, resolveInitialWorkflowState, validateApprovalChainConfig } = require('./policyEngine');
const { mapLeafRow, mapExpenseRow, mapServiceRow } = require('./seedMappers');
const { VALID_ROLES, JSONB_FIELDS, diffUserAuthRows } = require('./userAuthSync');
const { canAdministerUser } = require('./userAdmin');
const { resolveActorLineIds } = require('./actorLines');
const { visitUpsertOutcome } = require('./visitWrite');
const { validateVisitDecisions, targetInOwnerTerritory, rescheduleNeedsFreshApproval, companionIds } = require('./visitDecisions');
const { diffEntity } = require('./masterReconcile');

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


module.exports = { sanitizeMasterPayloadForRead, preserveUserIdentityFields, sanitizeXssStringsDeep, getActorLineSet, scopeMasterPayloadForRead, hasVacantDmForUser, enforceWorkflowGuards, enforceMasterWriteGuards };
