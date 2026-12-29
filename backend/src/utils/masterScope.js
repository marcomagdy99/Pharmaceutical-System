'use strict';
const { computeLeaveBalance } = require('./leaveBalance');

const SCOPED_ARRAY_KEYS = Object.freeze([
  'expenses',
  'services',
  'leaves',
  'visits',
  'notifications',
  'workflowNotifications',
  'accountLocationRequests',
  'gpsRequests',
  'rescheduleRequests',
  'announcements'
]);

// Top-level keys the client actually uses. Anything else is not served to
// non-admins: an unknown key must fail closed, not leak by default.
const KNOWN_MASTER_KEYS = new Set([
  'users','doctors','hospitals','pharmacies','areas','productLines','lines',
  'distributors','specialties','publicHolidays','companySettings','targets',
  'salesBudgets','salesTargets','monthlyTargets','bulkWeights','pharmacyOverrides',
  'territoryHistory','importBatches','announcements','quizzes','quizScores',
  'expenses','services','leaves','visits','notifications','workflowNotifications',
  'accountLocationRequests','gpsRequests','rescheduleRequests','activities',
  'dailyActivities','dmAccompaniments','sales','distributorSales','products',
  'requestExpenses','requestServices','_activitiesByUser','systemDate'
]);

function normalizeRoleLocal(role) {
  const r = String(role || '').toLowerCase().trim();
  if (r === 'dm' || r === 'district manager') return 'district_manager';
  if (r === 'lm' || r === 'line manager') return 'line_manager';
  if (r === 'bu' || r === 'business unit') return 'business_unit';
  if (r === 'gm' || r === 'general manager') return 'general_manager';
  if (r === 'pm' || r === 'product manager') return 'product_manager';
  if (r === 'rep' || r === 'medical rep') return 'medical_rep';
  if (r === 'administrator') return 'admin';
  return r;
}

function sanitizeUserSecrets(u) {
  if (!u || typeof u !== 'object') return u;
  const {
    password,
    passwordHash,
    password_hash,
    resetToken,
    reset_token,
    resetTokenExpiresAt,
    ...safe
  } = u;
  return safe;
}

function scopeUserDirectoryEntry(u, actorId, actorRole, subSet) {
  const safe = sanitizeUserSecrets(u);
  if (!safe || typeof safe !== 'object') return safe;
  if (actorRole === 'admin' || actorRole === 'hr') {
    return safe;
  }
  const uid = safe.id != null ? String(safe.id) : '';
  if (uid && (uid === actorId || subSet.has(uid))) {
    return safe;
  }
  const { phone, email, leaveBalance, leave_balance, dailyTarget, daily_target, ...publicDir } = safe;
  return publicDir;
}

function isMasterItemVisibleToActor(collKey, item, actor, actorRole, subSet, actorLineSet) {
  if (!item || typeof item !== 'object') return false;
  if (actorRole === 'admin') return true;
  const actorId = String((actor && actor.id) || '');
  if (!actorId) return false;

  if (collKey === 'notifications' || collKey === 'workflowNotifications') {
    const uid = item.userId != null ? String(item.userId) : '';
    return !uid || uid === 'all' || uid === actorId;
  }

  if (collKey === 'announcements') {
    if (actorRole === 'hr') return true;
    const authorId = String(item.authorId || item.createdBy || '');
    if (authorId && authorId === actorId) return true;
    if (String(item.status || '').toLowerCase() === 'draft') return false;
    const target = String(item.target || item.audience || 'all').toLowerCase();
    if (target === 'hr_admin' || target === 'admin_only') return false;
    if (item.lineId && !actorLineSet.has(String(item.lineId))) return false;
    if (Array.isArray(item.lineIds) && item.lineIds.length > 0 && !item.lineIds.some((lid) => actorLineSet.has(String(lid)))) return false;
    return true;
  }

  const ownerId = String(item.requesterId || item.userId || item.repId || '');
  const nextApproverId = String(item.nextApproverId || '');
  const isOwner = Boolean(ownerId && ownerId === actorId);
  const isNextApprover = Boolean(nextApproverId && nextApproverId === actorId);
  const inSubtree = Boolean(ownerId && subSet.has(ownerId));
  const lineMatch = Boolean(item.lineId && actorLineSet.has(String(item.lineId)));

  if (collKey === 'expenses') {
    if (actorRole === 'hr' || actorRole === 'finance' || actorRole === 'finance_manager') return true;
    if (isOwner || isNextApprover) return true;
    if (actorRole === 'product_manager') return lineMatch || inSubtree;
    if (actorRole === 'medical_rep') return false;
    return inSubtree;
  }

  if (collKey === 'leaves') {
    if (actorRole === 'hr') return true;
    if (isOwner || isNextApprover) return true;
    if (actorRole === 'product_manager') return lineMatch || inSubtree;
    if (actorRole === 'medical_rep') return false;
    return inSubtree;
  }

  if (collKey === 'services') {
    if (actorRole === 'hr') return true;
    if (isOwner || isNextApprover) return true;
    const shares = item.isShared && Array.isArray(item.shares) ? item.shares : [];
    const sharedLineMatch = shares.some((sh) => sh && sh.lineId && actorLineSet.has(String(sh.lineId)));
    if (actorRole === 'product_manager') {
      return lineMatch || sharedLineMatch || inSubtree;
    }
    if (actorRole === 'medical_rep') {
      return shares.some((sh) => sh && String(sh.repId || '') === actorId);
    }
    if (inSubtree) return true;
    if (shares.some((sh) => sh && (
      (sh.repId && subSet.has(String(sh.repId))) ||
      String(sh.dmId || '') === actorId ||
      String(sh.lmId || '') === actorId
    ))) {
      return true;
    }
    if (actorRole === 'business_unit' && (lineMatch || sharedLineMatch)) return true;
    return false;
  }

  if (collKey === 'visits') {
    if (actorRole === 'hr') return true;
    const companionIds = [];
    if (item.doubleWithUserId) companionIds.push(String(item.doubleWithUserId));
    if (Array.isArray(item.doubleWithUserIds)) {
      item.doubleWithUserIds.forEach((id) => { if (id) companionIds.push(String(id)); });
    }
    if (isOwner || companionIds.includes(actorId)) return true;
    if (actorRole === 'medical_rep') return false;
    if (inSubtree || companionIds.some((id) => subSet.has(id))) return true;
    if (actorRole === 'product_manager' && lineMatch) return true;
    return false;
  }

  if (collKey === 'accountLocationRequests' || collKey === 'gpsRequests' || collKey === 'rescheduleRequests') {
    if (actorRole === 'hr') return false;
    if (isOwner || isNextApprover) return true;
    if (actorRole === 'medical_rep') return false;
    return inSubtree;
  }

  return true;
}

function buildContextSets(actor, ctx = {}) {
  const actorId = actor && actor.id != null ? String(actor.id) : '';
  const subSet = new Set(Array.from(ctx.subordinateIds || [], String));
  if (actorId) subSet.add(actorId);
  const lineSet = new Set(Array.from(ctx.lineIds || [], String));
  return { actorId, subSet, lineSet };
}

function scopeMasterPayload(payload, actor, role, ctx = {}) {
  if (!payload || typeof payload !== 'object') return payload;
  const actorRole = normalizeRoleLocal(role || (actor && actor.role));
  const { actorId, subSet, lineSet } = buildContextSets(actor, ctx);

  const scoped = { ...payload };
  const allLeaves = Array.isArray(payload.leaves) ? payload.leaves : [];
  const currentYear = new Date().getUTCFullYear();
  // The same calendar the client counts against, so both sides charge a leave to the
  // same year for the same days
  const leaveCalendar = {
    companySettings: (payload.companySettings && typeof payload.companySettings === 'object') ? payload.companySettings : {},
    publicHolidays: Array.isArray(payload.publicHolidays) ? payload.publicHolidays : []
  };
  if (Array.isArray(scoped.users)) {
    scoped.users = scoped.users.map((u) => {
      const entry = scopeUserDirectoryEntry(u, actorId, actorRole, subSet);
      if (entry && typeof entry === 'object' && entry.leaveBalance && typeof entry.leaveBalance === 'object') {
        const uid = entry.id != null ? String(entry.id) : '';
        const userLeaves = allLeaves.filter(
          (lv) => lv && String(lv.userId || lv.user_id || '') === uid && String(lv.status || '').toLowerCase() === 'approved'
        );
        return {
          ...entry,
          remainingLeaveBalance: computeLeaveBalance(entry.leaveBalance, userLeaves, currentYear, leaveCalendar)
        };
      }
      return entry;
    });
  }

  if (actorRole === 'admin') {
    return scoped;
  }

  for (const key of Object.keys(scoped)) {
    if (!KNOWN_MASTER_KEYS.has(key)) delete scoped[key];
  }

  for (const key of SCOPED_ARRAY_KEYS) {
    if (Array.isArray(scoped[key])) {
      scoped[key] = scoped[key].filter((item) =>
        isMasterItemVisibleToActor(key, item, actor, actorRole, subSet, lineSet)
      );
    }
  }

  // Commercially sensitive keys are scoped too, not just the record arrays:
  // budgets only for the actor's lines, targets admin/hr only, and quiz
  // answer material never leaves the server for ordinary roles.
  if (scoped.salesBudgets && typeof scoped.salesBudgets === 'object' && !Array.isArray(scoped.salesBudgets)) {
    if (actorRole !== 'hr' && actorRole !== 'finance' && actorRole !== 'finance_manager') {
      const scopedBudgets = {};
      for (const [lid, lineObj] of Object.entries(scoped.salesBudgets)) {
        if (lineSet.has(String(lid))) scopedBudgets[lid] = lineObj;
      }
      scoped.salesBudgets = scopedBudgets;
    }
  }
  if (actorRole !== 'hr') {
    delete scoped.salesTargets;
    delete scoped.monthlyTargets;
  }
  if (Array.isArray(scoped.quizzes) && actorRole !== 'hr' && actorRole !== 'product_manager') {
    const stripAnswers = (val) => {
      if (Array.isArray(val)) return val.map(stripAnswers);
      if (val && typeof val === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(val)) {
          if (/answer|correct/i.test(k)) continue;
          out[k] = stripAnswers(v);
        }
        return out;
      }
      return val;
    };
    scoped.quizzes = stripAnswers(scoped.quizzes);
  }

  // companySettings goes out whole to every role today. Strip the parts only
  // admin/HR screens use: approval workflow definitions (the server derives
  // chains itself) and any future unknown admin keys stay visible only to
  // admin/hr; operational keys the client reads stay for everyone.
  if (scoped.companySettings && typeof scoped.companySettings === 'object' && actorRole !== 'hr') {
    const OPERATIONAL_SETTING_KEYS = new Set([
      'approvalWorkflows','branding','publicHolidays','requireGpsValidation','enforceGpsVerification',
      'gpsMaxDistanceMeters','isThursdayWeekend','secondaryWeekendMode','secondaryWeekendDay',
      'allowLeaveRollover','leaveRolloverMaxDays','leaveRolloverGraceMonths',
      'defaultDailyVisitsTarget','minPmVisitsPerDay','visitBacklogLimitDays',
      'plannedVisitExpiryDays','enforceVisitTimeConflict'
    ]);
    const filteredSettings = {};
    for (const [k, v] of Object.entries(scoped.companySettings)) {
      if (OPERATIONAL_SETTING_KEYS.has(k)) filteredSettings[k] = v;
    }
    scoped.companySettings = filteredSettings;
  }

  if (scoped._activitiesByUser && typeof scoped._activitiesByUser === 'object' && !Array.isArray(scoped._activitiesByUser)) {
    if (actorRole !== 'hr') {
      const filteredActs = {};
      for (const [uid, acts] of Object.entries(scoped._activitiesByUser)) {
        if (String(uid) === actorId || subSet.has(String(uid))) {
          filteredActs[uid] = acts;
        }
      }
      scoped._activitiesByUser = filteredActs;
    }
  }

  return scoped;
}

function mergeScopedMasterPayload(base, incoming, actor, role, ctx = {}) {
  if (!incoming || typeof incoming !== 'object') return incoming;
  const safeBase = base && typeof base === 'object' ? base : {};
  const actorRole = normalizeRoleLocal(role || (actor && actor.role));
  if (actorRole === 'admin') {
    return { ...incoming };
  }

  const { actorId, subSet, lineSet } = buildContextSets(actor, ctx);
  const next = { ...incoming };

  // A non-admin write must never delete a whole collection by omitting its
  // key: anything stored that the payload does not carry is preserved as-is.
  // Only an admin snapshot may intentionally drop a top-level key.
  for (const key of Object.keys(safeBase)) {
    if (!(key in next)) next[key] = safeBase[key];
  }

  for (const key of SCOPED_ARRAY_KEYS) {
    if (!Array.isArray(safeBase[key]) || !Array.isArray(next[key])) continue;
    const hiddenExisting = [];
    const hiddenIdSet = new Set();
    for (const prev of safeBase[key]) {
      if (!isMasterItemVisibleToActor(key, prev, actor, actorRole, subSet, lineSet)) {
        hiddenExisting.push(prev);
        if (prev && prev.id != null) hiddenIdSet.add(String(prev.id));
      }
    }
    if (hiddenExisting.length === 0) continue;
    const filteredIncoming = next[key].filter((item) => !(item && item.id != null && hiddenIdSet.has(String(item.id))));
    next[key] = [...filteredIncoming, ...hiddenExisting];
  }

  if (actorRole !== 'hr' && Array.isArray(safeBase.users) && Array.isArray(next.users)) {
    const baseUserMap = new Map(
      safeBase.users.filter((u) => u && u.id != null).map((u) => [String(u.id), u])
    );
    next.users = next.users.map((u) => {
      if (!u || typeof u !== 'object' || u.id == null) return u;
      const uid = String(u.id);
      if (uid === actorId || subSet.has(uid)) return u;
      const prevU = baseUserMap.get(uid);
      if (!prevU) return u;
      const restored = { ...u };
      for (const field of ['phone', 'email', 'leaveBalance', 'leave_balance', 'dailyTarget', 'daily_target']) {
        if (restored[field] === undefined && prevU[field] !== undefined) {
          restored[field] = prevU[field];
        }
      }
      return restored;
    });
  }

  if (safeBase._activitiesByUser && typeof safeBase._activitiesByUser === 'object' && !Array.isArray(safeBase._activitiesByUser)) {
    const incActs = (next._activitiesByUser && typeof next._activitiesByUser === 'object' && !Array.isArray(next._activitiesByUser))
      ? next._activitiesByUser
      : {};
    const mergedActs = { ...safeBase._activitiesByUser };
    for (const [uid, val] of Object.entries(incActs)) {
      if (actorRole === 'hr' || String(uid) === actorId || subSet.has(String(uid))) {
        mergedActs[uid] = val;
      }
    }
    next._activitiesByUser = mergedActs;
  }

  return next;
}

module.exports = {
  SCOPED_ARRAY_KEYS,
  isMasterItemVisibleToActor,
  scopeMasterPayload,
  mergeScopedMasterPayload
};
