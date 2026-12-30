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
const { countLeaveWorkingDays, computeLeaveBalance, leaveDaysInYear } = require('./leaveBalance');
const { resolveTransition, assertRequestedStatus, chainFor, applyVacancyRule } = require('./workflowStatuses');
const { resolveStoredChain, resolveInitialWorkflowState, validateApprovalChainConfig } = require('./policyEngine');
const { mapLeafRow, mapExpenseRow, mapServiceRow } = require('./seedMappers');
const { VALID_ROLES, JSONB_FIELDS, diffUserAuthRows } = require('./userAuthSync');
const { canAdministerUser } = require('./userAdmin');
const { resolveActorLineIds } = require('./actorLines');
const { visitUpsertOutcome } = require('./visitWrite');
const { validateVisitDecisions, targetInOwnerTerritory, rescheduleNeedsFreshApproval, companionIds } = require('./visitDecisions');
const { diffEntity } = require('./masterReconcile');
const { isExpiredPlannedVisit } = require('./visitExpiry');
const { resolveHierarchy, approverIdForStatus, buildApprovalNotification, upsertNotification } = require('./approverResolve');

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
    dmId: existingUser.dmId,
    dm_id: existingUser.dm_id,
    hireDate: existingUser.hireDate,
    name: existingUser.name,
    phone: existingUser.phone,
    nameAr: existingUser.nameAr,
    mustChangePassword: existingUser.mustChangePassword,
    passwordHash: existingUser.passwordHash,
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
  let sanitized = sanitizeMasterPayloadForRead(payload);
  if (sanitized && Array.isArray(sanitized.visits)) {
    const cs = sanitized.companySettings || {};
    const expiryRaw = cs.plannedVisitExpiryDays !== undefined ? cs.plannedVisitExpiryDays : cs.plannedExpiryDays;
    sanitized = {
      ...sanitized,
      visits: sanitized.visits.filter((v) => !isExpiredPlannedVisit(v, expiryRaw))
    };
  }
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
  if (wfKey === 'leaves') {
    // A duplicated id would be stored twice and deducted from the balance twice
    const seenIds = new Set();
    for (let i = incomingList.length - 1; i >= 0; i--) {
      const it = incomingList[i];
      if (!it || it.id == null) continue;
      const key = String(it.id);
      if (seenIds.has(key)) incomingList.splice(i, 1);
      else seenIds.add(key);
    }
  }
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
        // The leaves screen promises the owner can cancel an approved leave
        // that has not started yet and get the days back; honour that here.
        const todayCairo = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
        const isFutureApprovedLeave = wfKey === 'leaves' && prevSt === 'approved'
          && String(prev.startDate || '').slice(0, 10) > todayCairo;
        if (!isFutureApprovedLeave && prevSt && prevSt !== 'draft' && prevSt !== 'pending' && !prevSt.startsWith('pending_')) {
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
        // One owner, named the same in every id field: a split requesterId/userId
        // let a manager approve a leave whose balance was charged to himself.
        const ownerIds = [item.requesterId, item.userId, item.repId]
          .filter((v) => v != null && String(v).trim() !== '').map(String);
        if (!newOwnerId || ownerIds.some((id) => id !== newOwnerId)) {
          return { blocked: true, error: 'Invalid leave owner.' };
        }
        const ownerRecord = existingUsers.find((u) => u && String(u.id) === newOwnerId);
        if (!ownerRecord && newOwnerId !== String(actor.id)) {
          return { blocked: true, error: 'Leave owner does not exist.' };
        }
        item.userId = newOwnerId;
        item.requesterId = newOwnerId;
        delete item.repId;
        delete item.nextApproverId;
        if (ownerRecord) {
          item.userName = ownerRecord.name || item.userName;
          item.userRole = ownerRecord.role || item.userRole;
          item.lineId = ownerRecord.lineId || (Array.isArray(ownerRecord.lineIds) ? ownerRecord.lineIds[0] : undefined);
        }
        const sDate = String(item.startDate || '').slice(0, 10);
        let eDate = String(item.endDate || sDate).slice(0, 10);
        if (!isRealCalendarDate(sDate) || !isRealCalendarDate(eDate) || eDate < sDate) {
          return { blocked: true, error: 'Invalid leave dates.' };
        }
        if ((Date.parse(eDate) - Date.parse(sDate)) / 86400000 > 366) {
          return { blocked: true, error: 'Leave span exceeds 366 days.' };
        }
        const cal = {
          companySettings: policies || {},
          publicHolidays: Array.isArray(publicHolidays) ? publicHolidays : []
        };
        // The real form sends dayDuration:"half" and no isHalfDay; accept both
        // spellings and store both, so every reader agrees it is a half day.
        const isHalf = item.isHalfDay === true || String(item.dayDuration || '').toLowerCase() === 'half';
        if (isHalf) {
          eDate = sDate;
          item.endDate = sDate;
          item.isHalfDay = true;
          item.dayDuration = 'half';
          if (!['am', 'pm'].includes(String(item.halfDaySide || '').toLowerCase())) item.halfDaySide = 'pm';
          else item.halfDaySide = String(item.halfDaySide).toLowerCase();
        } else {
          item.isHalfDay = false;
          item.dayDuration = 'full';
          item.halfDaySide = null;
        }
        item.days = isHalf
          ? (countLeaveWorkingDays(sDate, sDate, cal) > 0 ? 0.5 : 0)
          : countLeaveWorkingDays(sDate, eDate, cal);
        if (!(item.days > 0)) {
          return { blocked: true, error: 'Leave contains no deductible working days.' };
        }
        const rawType = String(item.type || 'annual').trim();
        const leaveType = rawType.toLowerCase();
        const knownTypes = ['annual', 'casual', 'emergency', 'sick', 'compensatory', 'funeral', 'military', 'unpaid', 'maternitypaternity'];
        if (!knownTypes.includes(leaveType)) {
          return { blocked: true, error: `Unknown leave type "${rawType}".` };
        }
        item.type = leaveType === 'maternitypaternity' ? 'maternityPaternity' : leaveType;
        // Marco, 2026-12-30: Sick leave needs its certificate attached.
        if (leaveType === 'sick' && !String(item.attachmentUrl || '').trim()) {
          return { blocked: true, error: 'Sick leave requires an attachment (medical certificate).' };
        }
        // Marco, 2026-12-30: Annual at least 2 days ahead; Sick/Emergency
        // (Casual) retroactive up to 7 days. HR/Admin registering on behalf
        // stay exempt, as the form has always promised.
        if (actorRole !== 'admin' && actorRole !== 'hr') {
          const todayCairo = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
          const diffDays = Math.round((Date.parse(sDate) - Date.parse(todayCairo)) / 86400000);
          if (leaveType === 'annual' && diffDays < 2) {
            return { blocked: true, error: 'Annual leave must be requested at least 2 days in advance.' };
          }
          if (['sick', 'emergency', 'casual'].includes(leaveType) && diffDays < -7) {
            return { blocked: true, error: 'Sick/Emergency leave can be backdated at most 7 days.' };
          }
          if (!['annual', 'sick', 'emergency', 'casual'].includes(leaveType) && diffDays < -7) {
            return { blocked: true, error: 'Leave cannot be backdated more than 7 days. Please contact HR.' };
          }
        }
        if ((leaveType === 'casual' || leaveType === 'emergency') && item.days > 2) {
          return { blocked: true, error: 'Casual leave cannot exceed 2 consecutive days per request.' };
        }
        // Policy (Marco, 2026-12-25): overlapping leaves are refused outright,
        // and a leave beyond the remaining balance is refused — HR tops the
        // balance up first if an exception is intended.
        const overlap = existingArr.concat(acceptedNewLeaves).find((lv) => {
          if (!lv || String(lv.userId || lv.requesterId || '') !== newOwnerId) return false;
          const st = String(lv.status || '').toLowerCase();
          if (['rejected', 'cancelled', 'canceled', 'draft'].includes(st)) return false;
          const lvHalf = lv.isHalfDay === true || String(lv.dayDuration || '').toLowerCase() === 'half';
          if (lvHalf && isHalf && lv.halfDaySide && item.halfDaySide
            && String(lv.halfDaySide).toLowerCase() !== item.halfDaySide) return false;
          const ls = String(lv.startDate || '').slice(0, 10);
          const le = String(lv.endDate || ls).slice(0, 10);
          return ls && le && sDate <= le && ls <= eDate;
        });
        if (overlap) {
          return { blocked: true, error: 'Leave overlaps an existing leave for this user.' };
        }
        const trackedTypes = ['annual', 'casual', 'emergency', 'sick'];
        if (trackedTypes.includes(leaveType)) {
          // Same defaults the form shows, so a user HR never topped up is
          // still capped instead of unlimited.
          const stored = ownerRecord && ownerRecord.leaveBalance && typeof ownerRecord.leaveBalance === 'object'
            ? ownerRecord.leaveBalance : {};
          const entitlements = { annual: 21, emergency: 6, sick: 7, ...stored };
          const reserved = existingArr.concat(acceptedNewLeaves).filter((lv) => {
            if (!lv || String(lv.userId || lv.requesterId || '') !== newOwnerId) return false;
            const st = String(lv.status || '').toLowerCase();
            return st === 'approved' || st.startsWith('pending');
          }).map((lv) => ({ ...lv, status: 'approved' }));
          // Charge each calendar year for its own days, so a leave crossing
          // New Year is checked against both years' balances.
          const years = [];
          for (let y = Number(sDate.slice(0, 4)); y <= Number(eDate.slice(0, 4)); y++) years.push(y);
          for (const yearNum of years) {
            const portion = leaveDaysInYear({ ...item, days: item.days }, String(yearNum), cal);
            const daysThisYear = portion === null ? item.days : portion;
            if (!(daysThisYear > 0)) continue;
            const remaining = computeLeaveBalance(entitlements, reserved, String(yearNum), cal);
            let bucket = leaveType;
            if (!(bucket in remaining)) {
              if ((leaveType === 'casual' || leaveType === 'emergency') && 'emergency' in remaining) bucket = 'emergency';
              else if ((leaveType === 'casual' || leaveType === 'emergency') && 'casual' in remaining) bucket = 'casual';
            }
            if (bucket === 'annual' && policies && policies.allowLeaveRollover !== false) {
              const graceMonths = Number(policies.leaveRolloverGraceMonths) || 3;
              const expiry = graceMonths === 1 ? `${yearNum}-01-31` : graceMonths === 6 ? `${yearNum}-06-30` : graceMonths === 12 ? `${yearNum}-12-31` : `${yearNum}-03-31`;
              const portionStart = sDate > `${yearNum}-01-01` ? sDate : `${yearNum}-01-01`;
              if (portionStart <= expiry) {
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
            if (bucket in remaining && daysThisYear > remaining[bucket]) {
              return { blocked: true, error: `Leave exceeds remaining ${bucket} balance (${remaining[bucket]} days).` };
            }
          }
        }
        const directory = activeUsers.length > 0 ? activeUsers : existingUsers;
        const ownerUser = directory.find((u) => u && String(u.id) === newOwnerId);
        const requesterRole = String((ownerUser && ownerUser.role) || (ownerRecord && ownerRecord.role) || (newOwnerId === String(actor.id) ? actor.role : 'medical_rep'));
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
    if (wfKey === 'leaves' && actorRole !== 'admin') {
      // A leave's content is frozen at creation: changing type/dates/days on an
      // approved leave handed the balance back with no cancel and no approval.
      for (const k of ['userId', 'requesterId', 'repId', 'userName', 'userRole', 'type',
        'startDate', 'endDate', 'days', 'dayDuration', 'isHalfDay', 'halfDaySide', 'reason',
        'attachmentName', 'attachmentUrl', 'lineId', 'nextApproverId', 'approvedBy',
        'autoApproval', 'adminFallback', 'createdAt']) {
        // An offline certificate uploads after creation: filling an empty
        // attachmentUrl once is allowed, replacing a stored one is not.
        if (k === 'attachmentUrl' && !String(prev[k] || '').trim()
          && /^https:\/\//i.test(String(item[k] || '').trim())) continue;
        if (k in prev) item[k] = prev[k];
        else delete item[k];
      }
      // The approvals map is the frozen chain: only the step being decided may
      // change, and it is stamped with the real actor, never a forged approver.
      const prevApp = prev.approvals && typeof prev.approvals === 'object' ? prev.approvals : {};
      const nextApp = item.approvals && typeof item.approvals === 'object' ? item.approvals : {};
      const effectivePrev = deriveEffectiveLeavePrevStatus(prev, prevStatus);
      let currentStep = effectivePrev.startsWith('pending_') ? effectivePrev.replace(/^pending_/, '') : null;
      if (!currentStep) {
        currentStep = ['dm', 'lm', 'bu', 'pm', 'hr', 'admin']
          .find((k) => prevApp[k] && String(prevApp[k].status || '').toLowerCase() === 'pending') || null;
      }
      for (const k of Object.keys(nextApp)) {
        if (k === currentStep) continue;
        const prevSt = String((prevApp[k] && prevApp[k].status) || '').toLowerCase();
        const nextSt = String((nextApp[k] && nextApp[k].status) || '').toLowerCase();
        if (nextSt !== prevSt && ['approved', 'rejected'].includes(nextSt)) {
          return { blocked: true, error: `Invalid transition: cannot decide step "${k}" while deciding "${currentStep || 'none'}".` };
        }
      }
      const cleanApp = {};
      for (const [k, v] of Object.entries(prevApp)) {
        cleanApp[k] = v && typeof v === 'object' ? { ...v } : v;
      }
      if (currentStep && prevApp[currentStep] && nextApp[currentStep]
        && String(nextApp[currentStep].status || '').toLowerCase() !== String(prevApp[currentStep].status || '').toLowerCase()) {
        const actorRecord = existingUsers.find((u) => u && String(u.id) === String(actor.id));
        cleanApp[currentStep] = {
          ...prevApp[currentStep],
          status: String(nextApp[currentStep].status || '').toLowerCase(),
          approverId: actor.id,
          approverName: (actorRecord && actorRecord.name) || actor.name || actor.email || String(actor.id),
          updatedAt: new Date().toISOString()
        };
        if (nextApp[currentStep].rejectionReason != null) {
          cleanApp[currentStep].rejectionReason = nextApp[currentStep].rejectionReason;
        }
      }
      item.approvals = cleanApp;
      if (nextStatus === 'rejected') {
        const actorRecord = existingUsers.find((u) => u && String(u.id) === String(actor.id));
        item.rejectedById = actor.id;
        item.rejectedBy = (actorRecord && actorRecord.name) || actor.name || actor.email || String(actor.id);
        item.rejectedAt = new Date().toISOString();
      } else {
        for (const k of ['rejectionReason', 'rejectedBy', 'rejectedById', 'rejectedAt']) {
          if (k in prev) item[k] = prev[k];
          else delete item[k];
        }
      }
    }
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
          chain: serviceChain,
          disbursementEnabled: !(policies && policies.approvalWorkflows && policies.approvalWorkflows.expenses
            && policies.approvalWorkflows.expenses.requireDisbursement === false)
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
      } else if (wfKey === 'leaves' && resolved && resolved.ok) {
        // The frozen chain decides the next status, not the browser's guess
        // from live Settings (which may have changed since creation).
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


/**
 * Marco, 2026-12-30: leave notifications are written by the server, like
 * Expenses/Services. Client-written leave notifications in the incoming
 * payload are dropped (they were forgeable), and the real ones are derived
 * from the leave transitions this save actually made, with deterministic
 * ids so a retried save cannot duplicate them.
 */
function applyLeaveServerNotifications(next, base, actor, baseUsers, activeUsers) {
  if (!next || !Array.isArray(next.leaves)) return;
  const baseLeaves = Array.isArray(base && base.leaves) ? base.leaves : [];
  const baseById = new Map(baseLeaves.filter((l) => l && l.id != null).map((l) => [String(l.id), l]));
  const baseNotifIds = new Set((Array.isArray(base && base.notifications) ? base.notifications : [])
    .filter((n) => n && n.id != null).map((n) => String(n.id)));
  const isLeaveNotif = (n) => n && String(n.type || '').toLowerCase().startsWith('leave');
  next.notifications = (Array.isArray(next.notifications) ? next.notifications : [])
    .filter((n) => !(isLeaveNotif(n) && !(n.id != null && baseNotifIds.has(String(n.id)))));

  const byId = new Map();
  for (const u of Array.isArray(baseUsers) ? baseUsers : []) {
    if (u && u.id != null) byId.set(String(u.id), { ...u });
  }
  for (const u of Array.isArray(activeUsers) ? activeUsers : []) {
    if (!u || u.id == null) continue;
    const prev = byId.get(String(u.id)) || {};
    byId.set(String(u.id), { ...prev, id: u.id, role: u.role || prev.role, status: u.status || prev.status });
  }
  const users = Array.from(byId.values());
  const isActive = (u) => String((u && u.status) || 'Active').toLowerCase() === 'active';
  const actorRecord = byId.get(String(actor.id));
  const actorName = (actorRecord && actorRecord.name) || actor.name || actor.email || String(actor.id);
  const areas = Array.isArray(base && base.areas) ? base.areas : [];

  const approverIdsFor = (leave, status) => {
    const ownerId = String(leave.userId || leave.requesterId || '');
    const st = String(status || '').toLowerCase();
    if (!st.startsWith('pending_')) return [];
    const tier = st.replace(/^pending_/, '');
    const tierRole = { dm: 'district_manager', lm: 'line_manager', bu: 'business_unit', pm: 'product_manager', hr: 'hr', admin: 'admin' }[tier];
    if (!tierRole) return [];
    if (tier === 'hr' || tier === 'admin') {
      return users.filter((u) => normalizeRole(u.role) === tierRole && isActive(u) && String(u.id) !== ownerId)
        .map((u) => String(u.id));
    }
    const owner = byId.get(ownerId);
    const hierarchy = resolveHierarchy(users, areas, {
      lineId: leave.lineId || (owner && (owner.lineId || (Array.isArray(owner.lineIds) ? owner.lineIds[0] : null))) || null,
      areaId: (owner && owner.areaId) || null,
      requesterId: ownerId
    });
    const resolved = approverIdForStatus(st, hierarchy, users, ownerId);
    if (resolved) return [String(resolved)];
    return users.filter((u) => normalizeRole(u.role) === tierRole && isActive(u) && String(u.id) !== ownerId)
      .map((u) => String(u.id));
  };

  const notify = (leave, recipientId, statusKey, type, title, message, badgeClass) => {
    if (!recipientId) return;
    upsertNotification(next, buildApprovalNotification({
      kind: 'leave',
      id: leave.id,
      status: statusKey,
      approverId: recipientId,
      type,
      title,
      message,
      actorName,
      icon: '🏖️',
      link: 'leaves.html'
    }));
    const created = next.notifications.find((n) => n && String(n.id) === `notif_req_leave_${leave.id}_${statusKey}_${recipientId}`);
    if (created && badgeClass) created.badgeClass = badgeClass;
  };

  for (const leave of next.leaves) {
    if (!leave || leave.id == null) continue;
    const prev = baseById.get(String(leave.id));
    const status = String(leave.status || '').toLowerCase();
    const ownerId = String(leave.userId || leave.requesterId || '');
    const label = `${leave.userName || 'Employee'} (${leave.days} day(s) ${leave.type || 'leave'}, ${leave.startDate || ''})`;
    if (!prev) {
      if (status.startsWith('pending_')) {
        for (const rid of approverIdsFor(leave, status)) {
          notify(leave, rid, status, 'leave_request', 'New Leave Request for Review',
            `${label} was submitted and awaits your review.`, 'bg-warning');
        }
      } else if (status === 'approved' && ownerId) {
        notify(leave, ownerId, 'approved', 'leave_approval', 'Leave Approved',
          `Your leave request (${leave.type || 'leave'}, ${leave.startDate || ''}) was approved.`, 'bg-success');
      }
      continue;
    }
    const prevStatus = String(prev.status || '').toLowerCase();
    if (prevStatus === status) continue;
    if (status === 'approved' && ownerId) {
      notify(leave, ownerId, 'approved', 'leave_approval', 'Leave Approved',
        `Your leave request (${leave.type || 'leave'}, ${leave.startDate || ''}) was approved by ${actorName}.`, 'bg-success');
    } else if (status === 'rejected' && ownerId) {
      const note = leave.rejectionReason ? ` Note: ${leave.rejectionReason}` : '';
      notify(leave, ownerId, 'rejected', 'leave_rejection', 'Leave Request Rejected',
        `Your leave request (${leave.type || 'leave'}, ${leave.startDate || ''}) was rejected by ${actorName}.${note}`, 'bg-danger');
    } else if (status === 'cancelled') {
      for (const rid of approverIdsFor(prev, prevStatus)) {
        notify(leave, rid, 'cancelled', 'leave_request', 'Leave Request Cancelled',
          `${label} was cancelled.`, 'bg-secondary');
      }
    } else if (status.startsWith('pending_')) {
      if (ownerId && ownerId !== String(actor.id)) {
        notify(leave, ownerId, status, 'leave_approval', 'Leave Forwarded',
          `${actorName} approved your leave request and forwarded it to the next approver.`, 'bg-info');
      }
      for (const rid of approverIdsFor(leave, status)) {
        notify(leave, rid, status, 'leave_request', 'Leave Pending Your Approval',
          `${label} was approved by ${actorName} and awaits your review.`, 'bg-warning');
      }
    }
  }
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
  // Sales rows live in their own ledger/endpoints, never in master_data:
  // a planted sales/distributorSales array is stripped for every role so it
  // can neither be stored here nor read back as if it were the ledger.
  delete next.sales;
  delete next.distributorSales;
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

  applyLeaveServerNotifications(next, base, actor, baseUsers, activeUsers);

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
    for (const k of ['distributors', 'products', 'areas', 'importBatches', 'pharmacyOverrides', 'bulkWeights']) {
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
            // Merge over the stored balance and keep only sane day counts, so a
            // top-up cannot drop other buckets or plant a negative/huge value.
            const clean = { ...(prev.leaveBalance && typeof prev.leaveBalance === 'object' ? prev.leaveBalance : {}) };
            for (const [k, v] of Object.entries(incoming.leaveBalance)) {
              const n = Number(v);
              if (Number.isFinite(n) && n >= 0 && n <= 366) clean[k] = Math.round(n * 100) / 100;
            }
            return { ...prev, leaveBalance: clean };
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

  // Marco, 2026-12-30: a distributor with sales cannot be deleted, by
  // anyone. The stored record is restored and the refusal is named, so a
  // stale client cannot wipe a distributor out from under its ledger.
  if (Array.isArray(base.distributors) && Array.isArray(next.distributors)) {
    const nextDistIds = new Set(next.distributors.filter((d) => d && d.id != null).map((d) => String(d.id)));
    const removedDists = base.distributors.filter((d) => d && d.id != null && !nextDistIds.has(String(d.id)));
    if (removedDists.length) {
      const LEGACY_DIST_MAP = { dist1: 'dist_1790626000001', dist2: 'dist_1790626000002', dist3: 'dist_1790626000003' };
      const reverseLegacy = Object.fromEntries(Object.entries(LEGACY_DIST_MAP).map(([k, v]) => [v, k]));
      const idsToCheck = [...new Set(removedDists.flatMap((d) => {
        const id = String(d.id);
        return [id, LEGACY_DIST_MAP[id], reverseLegacy[id]].filter(Boolean);
      }))];
      let distIdsWithSales = null;
      try {
        const salesRes = await execQuery(
          `SELECT DISTINCT distributor_id FROM distributor_sales_records WHERE distributor_id = ANY($1::text[])`,
          [idsToCheck]
        );
        distIdsWithSales = new Set((salesRes.rows || []).map((r) => String(r.distributor_id)));
      } catch (e) {
        // No sales table yet means no sales ever; any other failure
        // blocks the delete rather than risking the ledger.
        if (e && e.code === '42P01') distIdsWithSales = new Set();
        else console.error('[State] could not check distributor sales before delete:', e && e.message);
      }
      for (const dist of removedDists) {
        const id = String(dist.id);
        const hasSales = distIdsWithSales === null
          || [id, LEGACY_DIST_MAP[id], reverseLegacy[id]].some((x) => x && distIdsWithSales.has(x));
        if (!hasSales) continue;
        next.distributors = [...next.distributors, dist];
        catalogRejected.push({ collection: 'distributors', id, action: 'delete', reason: 'has_sales' });
      }
    }
  }

  return { ok: true, payload: next, catalogRejected };
}


module.exports = { sanitizeMasterPayloadForRead, preserveUserIdentityFields, sanitizeXssStringsDeep, getActorLineSet, scopeMasterPayloadForRead, hasVacantDmForUser, enforceWorkflowGuards, enforceMasterWriteGuards, applyLeaveServerNotifications };
