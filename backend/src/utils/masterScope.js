'use strict';
const { computeLeaveBalance } = require('./leaveBalance');
const { scopeQuizCollections, scoreKey } = require('./quizAccess');
const { resolvePmProductIds } = require('./actorLines');

const DIRECTORY_KEYS = Object.freeze(['doctors', 'hospitals', 'pharmacies']);

const SCOPED_ARRAY_KEYS = Object.freeze([
  'expenses',
  'services',
  'requestExpenses',
  'requestServices',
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

function isMasterItemVisibleToActor(collKey, item, actor, actorRole, subSet, actorLineSet, effectiveLineSet) {
  if (collKey === 'requestExpenses') collKey = 'expenses';
  if (collKey === 'requestServices') collKey = 'services';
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
    const authorId = String(item.createdBy || item.authorId || '');
    if (authorId && authorId === actorId) return true;
    // Real records carry a published boolean (announcements.js save path);
    // anything not explicitly published is a draft and stays with its
    // author/Admin/HR, matching the client visibility rule.
    if (item.published !== true) return false;
    const target = String(item.target || item.audience || 'all').toLowerCase();
    const audienceOk = (() => {
      if (target === 'all' || target === 'line_team') return true;
      if (target === 'hr' || target === 'hr_admin' || target === 'admin_only') return false;
      if (actorRole === 'general_manager') return true;
      if (target === 'dm_lm_bu') return ['district_manager', 'line_manager', 'business_unit'].includes(actorRole);
      if (target === 'lm_bu') return ['line_manager', 'business_unit'].includes(actorRole);
      if (target === 'bu') return actorRole === 'business_unit';
      if (target === 'rep' || target === 'sales') return actorRole === 'medical_rep';
      return target === actorRole;
    })();
    if (!audienceOk) return false;
    const lines = effectiveLineSet || actorLineSet;
    const targetLineId = item.targetLineId || item.lineId;
    if (targetLineId && !lines.has(String(targetLineId))) return false;
    if (Array.isArray(item.lineIds) && item.lineIds.length > 0 && !item.lineIds.some((lid) => lines.has(String(lid)))) return false;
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
    // Marco, 2026-12-30: a PM does not see their line's leaves at all.
    if (actorRole === 'product_manager') return false;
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


function activityReadableUserIds(payload, actor, actorRole, subSet, lineSet) {
  const actorId = actor && actor.id != null ? String(actor.id) : '';
  const readable = new Set(subSet || []);
  if (actorId) readable.add(actorId);
  const users = payload && Array.isArray(payload.users) ? payload.users : [];
  if (actorId && users.length > 0) {
    // Payload hierarchy uses both managerId and dmId (a rep's managerId may
    // point at the LM while dmId names the DM); DB subordinate ids alone
    // would hide that DM's reps' Daily Activities.
    const childrenByParent = new Map();
    for (const u of users) {
      if (!u || u.id == null) continue;
      for (const parentId of [u.managerId, u.dmId]) {
        if (!parentId) continue;
        const key = String(parentId);
        if (!childrenByParent.has(key)) childrenByParent.set(key, []);
        childrenByParent.get(key).push(String(u.id));
      }
    }
    const queue = [actorId];
    const seen = new Set(queue);
    while (queue.length > 0) {
      const current = queue.shift();
      for (const childId of childrenByParent.get(current) || []) {
        if (seen.has(childId)) continue;
        seen.add(childId);
        readable.add(childId);
        queue.push(childId);
      }
    }
    if (actorRole === 'product_manager' && lineSet && lineSet.size > 0) {
      for (const u of users) {
        if (!u || u.id == null) continue;
        const uLines = Array.isArray(u.lineIds) && u.lineIds.length > 0 ? u.lineIds : (u.lineId ? [u.lineId] : []);
        if (uLines.some((lid) => lineSet.has(String(lid)))) readable.add(String(u.id));
      }
    }
  }
  return readable;
}


// ---------------------------------------------------------------------------
// Directory (Doctors/Hospitals/Pharmacies) read scoping, Batch D.
//
// The client already scopes every Directory consumer by role; until now the
// payload still carried the whole company Directory to every rep. The server
// rule below is a superset of the client rules (Reports Directory lists,
// Coverage, Visits pickers incl. authorized vacant areas, Accounts Costing,
// Dashboard, Plans/GPS target resolution, Chat doctor cards) so nothing the
// UI legitimately shows disappears, while out-of-scope records never leave
// the server. Admin/HR keep the full Directory (HR Accounts Costing is a
// full view, Marco 2026-12-29). Records referenced by a record the actor can
// already see (a visible visit/request/service/activity) stay included even
// when the target itself sits outside the actor's territory, so names and
// GPS coordinates never break. Unknown/unowned records fail closed.
// ---------------------------------------------------------------------------

function dirId(value) {
  return value === undefined || value === null || String(value) === '' ? '' : String(value);
}

function recordLineIds(record) {
  const ids = [];
  if (!record || typeof record !== 'object') return ids;
  if (record.lineId) ids.push(String(record.lineId));
  if (record.line_id) ids.push(String(record.line_id));
  if (Array.isArray(record.lineIds)) record.lineIds.forEach((id) => { if (id) ids.push(String(id)); });
  if (Array.isArray(record.line_ids)) record.line_ids.forEach((id) => { if (id) ids.push(String(id)); });
  return ids;
}

function recordAreaIds(user) {
  const ids = [];
  if (!user || typeof user !== 'object') return ids;
  if (user.areaId) ids.push(String(user.areaId));
  if (user.area_id) ids.push(String(user.area_id));
  if (Array.isArray(user.areaIds)) user.areaIds.forEach((id) => { if (id) ids.push(String(id)); });
  if (Array.isArray(user.area_ids)) user.area_ids.forEach((id) => { if (id) ids.push(String(id)); });
  return ids;
}

function expandPayloadSubtree(users, actorId, initialSet) {
  const subSet = new Set(initialSet || []);
  if (actorId) subSet.add(actorId);
  const childrenByParent = new Map();
  for (const u of users) {
    if (!u || u.id == null) continue;
    for (const parentId of [u.managerId, u.dmId]) {
      if (!parentId) continue;
      const key = String(parentId);
      if (!childrenByParent.has(key)) childrenByParent.set(key, []);
      childrenByParent.get(key).push(String(u.id));
    }
  }
  const queue = Array.from(subSet);
  const seen = new Set(queue);
  while (queue.length > 0) {
    const current = queue.shift();
    for (const childId of childrenByParent.get(current) || []) {
      if (seen.has(childId)) continue;
      seen.add(childId);
      subSet.add(childId);
      queue.push(childId);
    }
  }
  return subSet;
}

function buildDirectoryContext(payload, actor, actorRole, subSet, lineSet) {
  const actorId = actor && actor.id != null ? String(actor.id) : '';
  const users = Array.isArray(payload.users) ? payload.users.filter(Boolean) : [];
  const areas = Array.isArray(payload.areas) ? payload.areas.filter(Boolean) : [];
  const productLines = Array.isArray(payload.productLines) ? payload.productLines.filter(Boolean) : [];
  const userById = new Map(users.filter((u) => u.id != null).map((u) => [String(u.id), u]));
  const areaById = new Map(areas.filter((a) => a.id != null).map((a) => [String(a.id), a]));
  const actorRecord = userById.get(actorId) || actor || {};

  const managerRoles = new Set(['district_manager', 'line_manager', 'business_unit', 'general_manager']);
  const expandedSubSet = managerRoles.has(actorRole)
    ? expandPayloadSubtree(users, actorId, subSet)
    : new Set([actorId].filter(Boolean));

  // Effective lines mirror client getUserLines: assigned lines, lines the
  // actor manages, BU/GM lines derived from subordinates, then area and
  // manager fallbacks for reps with no explicit line.
  const effectiveLineIds = new Set(Array.from(lineSet || [], String));
  recordLineIds(actor).forEach((id) => effectiveLineIds.add(id));
  recordLineIds(actorRecord).forEach((id) => effectiveLineIds.add(id));
  productLines.forEach((line) => {
    if (line.id && String(line.lineManagerId || '') === actorId) effectiveLineIds.add(String(line.id));
  });
  areas.forEach((area) => {
    if (!area.lineId) return;
    const owners = [area.repId, area.dmId, area.lmId, area.buId, area.managerId, area.districtManagerId];
    if (owners.some((id) => dirId(id) === actorId)) effectiveLineIds.add(String(area.lineId));
  });
  if (actorRole === 'business_unit' || actorRole === 'general_manager') {
    productLines.forEach((line) => {
      if (line.id && expandedSubSet.has(String(line.lineManagerId || ''))) effectiveLineIds.add(String(line.id));
    });
    expandedSubSet.forEach((uid) => {
      const sub = userById.get(uid);
      if (sub) recordLineIds(sub).forEach((id) => effectiveLineIds.add(id));
    });
  }
  if (effectiveLineIds.size === 0) {
    const actorAreaIds = new Set(recordAreaIds(actorRecord));
    areas.forEach((area) => {
      if (area.lineId && (String(area.repId || '') === actorId || actorAreaIds.has(String(area.id)))) {
        effectiveLineIds.add(String(area.lineId));
      }
    });
  }
  if (effectiveLineIds.size === 0 && actorRole === 'medical_rep') {
    const mgr = userById.get(String(actorRecord.dmId || actorRecord.managerId || ''));
    if (mgr) recordLineIds(mgr).slice(0, 1).forEach((id) => effectiveLineIds.add(id));
  }

  // Area manager resolution mirrors client getAreaManagerId, precomputed so
  // vacant-area authorization stays O(areas + directory), not O(areas x all).
  const dmAreaOwner = new Map();
  users.forEach((u) => {
    if (normalizeRoleLocal(u.role) !== 'district_manager') return;
    recordAreaIds(u).forEach((areaId) => { if (!dmAreaOwner.has(areaId)) dmAreaOwner.set(areaId, String(u.id)); });
  });
  const doctorRepByArea = new Map();
  const doctorRepByNameLine = new Map();
  (Array.isArray(payload.doctors) ? payload.doctors : []).forEach((doc) => {
    if (!doc || !doc.repId) return;
    if (doc.areaId && !doctorRepByArea.has(String(doc.areaId))) doctorRepByArea.set(String(doc.areaId), String(doc.repId));
    const name = String(doc.area || '').toLowerCase().trim();
    if (name) {
      const key = `${name}\u0000${doc.lineId || ''}`;
      if (!doctorRepByNameLine.has(key)) doctorRepByNameLine.set(key, String(doc.repId));
      const anyKey = `${name}\u0000`;
      if (!doctorRepByNameLine.has(anyKey)) doctorRepByNameLine.set(anyKey, String(doc.repId));
    }
  });
  const salesDmByArea = new Map();
  const salesDmByNameLine = new Map();
  const salesRows = Array.isArray(payload.sales) ? payload.sales
    : (Array.isArray(payload.distributorSales) ? payload.distributorSales : []);
  salesRows.forEach((row) => {
    if (!row || !row.dmId) return;
    if (row.areaId && !salesDmByArea.has(String(row.areaId))) salesDmByArea.set(String(row.areaId), String(row.dmId));
    const name = String(row.area || '').toLowerCase().trim();
    if (name) {
      const key = `${name}\u0000${row.lineId || ''}`;
      if (!salesDmByNameLine.has(key)) salesDmByNameLine.set(key, String(row.dmId));
      const anyKey = `${name}\u0000`;
      if (!salesDmByNameLine.has(anyKey)) salesDmByNameLine.set(anyKey, String(row.dmId));
    }
  });

  const areaManagerId = (area) => {
    if (!area) return null;
    if (area.dmId) return String(area.dmId);
    if (area.districtManagerId) return String(area.districtManagerId);
    if (area.managerId) return String(area.managerId);
    if (area.id && dmAreaOwner.has(String(area.id))) return dmAreaOwner.get(String(area.id));
    if (area.repId) {
      const rep = userById.get(String(area.repId));
      if (rep && (rep.dmId || rep.managerId)) return String(rep.dmId || rep.managerId);
    }
    const areaName = String(area.name || '').toLowerCase().trim();
    const docRepId = (area.id && doctorRepByArea.get(String(area.id)))
      || doctorRepByNameLine.get(`${areaName}\u0000${area.lineId || ''}`)
      || doctorRepByNameLine.get(`${areaName}\u0000`);
    if (docRepId) {
      const docRep = userById.get(docRepId);
      if (docRep && (docRep.dmId || docRep.managerId)) return String(docRep.dmId || docRep.managerId);
    }
    const saleDmId = (area.id && salesDmByArea.get(String(area.id)))
      || salesDmByNameLine.get(`${areaName}\u0000${area.lineId || ''}`)
      || salesDmByNameLine.get(`${areaName}\u0000`);
    if (saleDmId) return saleDmId;
    if (area.lineId) {
      const dmsInLine = users.filter((u) => normalizeRoleLocal(u.role) === 'district_manager'
        && recordLineIds(u).includes(String(area.lineId)));
      const lmsInLine = users.filter((u) => normalizeRoleLocal(u.role) === 'line_manager'
        && recordLineIds(u).includes(String(area.lineId)));
      if (dmsInLine.length === 1 && lmsInLine.length <= 1) return String(dmsInLine[0].id);
    }
    return null;
  };

  const lineLmCount = new Map();
  users.forEach((u) => {
    if (normalizeRoleLocal(u.role) !== 'line_manager') return;
    recordLineIds(u).forEach((lid) => lineLmCount.set(lid, (lineLmCount.get(lid) || 0) + 1));
  });

  const isVacantAreaAuthorized = (area) => {
    if (!area || !actorId) return false;
    if (actorRole === 'admin' || actorRole === 'hr') return true;
    if (!area.lineId || !effectiveLineIds.has(String(area.lineId))) return false;
    if (actorRole === 'product_manager') return true;
    const mgrId = areaManagerId(area);
    if (actorRole === 'general_manager') {
      return Boolean((area.buId && expandedSubSet.has(String(area.buId)))
        || (mgrId && expandedSubSet.has(mgrId)));
    }
    if (actorRole === 'business_unit') {
      return Boolean(String(area.buId || '') === actorId
        || (mgrId && expandedSubSet.has(mgrId))
        || effectiveLineIds.has(String(area.lineId)));
    }
    if (actorRole === 'line_manager') {
      if (String(area.managerId || '') === actorId || String(area.lmId || '') === actorId) return true;
      if (mgrId && expandedSubSet.has(mgrId)) return true;
      if (!mgrId && effectiveLineIds.has(String(area.lineId))) {
        return (lineLmCount.get(String(area.lineId)) || 0) <= 1;
      }
      return false;
    }
    if (actorRole === 'district_manager') {
      if (String(area.dmId || '') === actorId || String(area.districtManagerId || '') === actorId) return true;
      if (area.id && dmAreaOwner.get(String(area.id)) === actorId) return true;
      return mgrId === actorId;
    }
    return false;
  };

  const allowedAreaIds = new Set();
  const addArea = (area) => { if (area && area.id != null) allowedAreaIds.add(String(area.id)); };
  recordAreaIds(actorRecord).forEach((id) => allowedAreaIds.add(id));
  areas.forEach((area) => {
    const owners = [area.repId, area.dmId, area.lmId, area.buId, area.managerId, area.districtManagerId]
      .map(dirId).filter(Boolean);
    if (owners.some((id) => expandedSubSet.has(id))) addArea(area);
    if (!area.repId && isVacantAreaAuthorized(area)) addArea(area);
    if (actorRole === 'product_manager' && area.lineId && effectiveLineIds.has(String(area.lineId))) addArea(area);
    if (actorRole === 'business_unit' && area.lineId && effectiveLineIds.has(String(area.lineId))) addArea(area);
    if (actorRole === 'line_manager' && area.lineId && effectiveLineIds.has(String(area.lineId))
      && (lineLmCount.get(String(area.lineId)) || 0) <= 1) addArea(area);
  });
  // Historical territories stay readable for Accounts Costing date ranges.
  (Array.isArray(payload.territoryHistory) ? payload.territoryHistory : []).forEach((hist) => {
    if (hist && hist.areaId && expandedSubSet.has(String(hist.repId || ''))) {
      allowedAreaIds.add(String(hist.areaId));
    }
  });

  const allowedAreaNames = [];
  allowedAreaIds.forEach((areaId) => {
    const area = areaById.get(areaId);
    if (!area) return;
    [area.name, area.nameEn, area.nameAr].forEach((name) => {
      const clean = String(name || '').toLowerCase().trim();
      if (clean) allowedAreaNames.push({ name: clean, lineId: area.lineId ? String(area.lineId) : '' });
    });
  });

  return {
    actorId,
    actorRole,
    users,
    areas,
    userById,
    areaById,
    expandedSubSet,
    effectiveLineIds,
    allowedAreaIds,
    allowedAreaNames,
    lineLmCount,
    areaManagerId,
    isVacantAreaAuthorized
  };
}

function collectReferencedDirectoryIds(scoped) {
  const ids = new Set();
  const add = (value) => { const id = dirId(value); if (id) ids.add(id); };
  const addFromRecord = (record) => {
    if (!record || typeof record !== 'object') return;
    ['doctorId', 'targetId', 'hospitalId', 'pharmacyId', 'accountId'].forEach((key) => add(record[key]));
    if (Array.isArray(record.doctors)) {
      record.doctors.forEach((entry) => {
        if (entry && typeof entry === 'object') add(entry.id || entry.doctorId || entry.targetId);
        else add(entry);
      });
    }
    if (Array.isArray(record.shares)) record.shares.forEach(addFromRecord);
  };
  ['visits', 'expenses', 'services', 'requestExpenses', 'requestServices',
    'accountLocationRequests', 'gpsRequests', 'rescheduleRequests'].forEach((key) => {
    (Array.isArray(scoped[key]) ? scoped[key] : []).forEach(addFromRecord);
  });
  const activitiesByUser = scoped._activitiesByUser;
  if (activitiesByUser && typeof activitiesByUser === 'object' && !Array.isArray(activitiesByUser)) {
    Object.values(activitiesByUser).forEach((acts) => {
      if (Array.isArray(acts)) acts.forEach(addFromRecord);
      else if (acts && typeof acts === 'object') {
        Object.values(acts).forEach((period) => {
          if (Array.isArray(period)) period.forEach(addFromRecord);
          else addFromRecord(period);
        });
      }
    });
  }
  return ids;
}

function isDirectoryRecordVisible(record, dirCtx, referencedIds) {
  if (!record || typeof record !== 'object') return false;
  const { actorRole, expandedSubSet, effectiveLineIds, allowedAreaIds, allowedAreaNames } = dirCtx;
  if (actorRole === 'admin' || actorRole === 'hr') return true;
  if (record.id != null && referencedIds && referencedIds.has(String(record.id))) return true;
  if (!dirCtx.actorId) return false;

  const ownerIds = [record.repId, record.userId, record.dmId, record.lmId,
    record.managerId, record.buId, record.districtManagerId].map(dirId).filter(Boolean);
  if (ownerIds.some((id) => expandedSubSet.has(id))) return true;

  const area = record.areaId ? dirCtx.areaById.get(String(record.areaId)) : null;
  if (record.areaId && allowedAreaIds.has(String(record.areaId))) return true;
  if (area) {
    const areaOwners = [area.repId, area.dmId, area.lmId, area.buId, area.managerId, area.districtManagerId]
      .map(dirId).filter(Boolean);
    if (areaOwners.some((id) => expandedSubSet.has(id))) return true;
    if (!area.repId && dirCtx.isVacantAreaAuthorized(area)) return true;
  }

  const itemLineIds = recordLineIds(record);
  if (area && area.lineId && !itemLineIds.includes(String(area.lineId))) itemLineIds.push(String(area.lineId));
  const lineMatch = itemLineIds.some((lid) => effectiveLineIds.has(lid));
  if (lineMatch && ['product_manager', 'business_unit', 'general_manager'].includes(actorRole)) return true;
  if (lineMatch && actorRole === 'line_manager'
    && itemLineIds.some((lid) => effectiveLineIds.has(lid) && (dirCtx.lineLmCount.get(lid) || 0) <= 1)) return true;
  if (actorRole === 'product_manager' && ownerIds.length > 0) {
    const ownerInLine = ownerIds.some((id) => {
      const owner = dirCtx.userById.get(id);
      return owner && recordLineIds(owner).some((lid) => effectiveLineIds.has(lid));
    });
    if (ownerInLine) return true;
  }

  // Legacy records linked by area name only (no areaId/repId).
  if (!record.areaId && !record.repId && record.area) {
    const name = String(record.area).toLowerCase().trim();
    const itemLine = itemLineIds[0] || '';
    return allowedAreaNames.some((entry) => entry.name === name
      && (!itemLine || !entry.lineId || itemLine === entry.lineId));
  }
  return false;
}

function scopeDirectoryCollections(scoped, payload, actor, actorRole, subSet, lineSet) {
  if (actorRole === 'admin' || actorRole === 'hr') return;
  const dirCtx = buildDirectoryContext(payload, actor, actorRole, subSet, lineSet);
  const referencedIds = collectReferencedDirectoryIds(scoped);
  for (const key of DIRECTORY_KEYS) {
    if (Array.isArray(scoped[key])) {
      scoped[key] = scoped[key].filter((record) => isDirectoryRecordVisible(record, dirCtx, referencedIds));
    }
  }
}

// A scoped client sends back only the Directory records it received. Restoring
// the stored collection silently keeps hidden records intact and produces no
// catalogRejected noise; an actual edit/new/delete attempt is left untouched
// so the catalog guard still refuses and reports it (Directory is admin-only).
function mergeDirectoryCollections(base, next, actor, actorRole, subSet, lineSet) {
  if (actorRole === 'admin') return;
  const dirCtx = buildDirectoryContext(base, actor, actorRole, subSet, lineSet);
  // Referenced exception on merge uses only records visible to the actor.
  const visibleBase = { ...base };
  for (const key of SCOPED_ARRAY_KEYS) {
    if (Array.isArray(base[key])) {
      visibleBase[key] = base[key].filter((item) =>
        isMasterItemVisibleToActor(key, item, actor, actorRole, subSet, lineSet, dirCtx.effectiveLineIds));
    }
  }
  if (base._activitiesByUser && typeof base._activitiesByUser === 'object' && actorRole !== 'hr') {
    const readableIds = activityReadableUserIds(base, actor, actorRole, subSet, lineSet);
    visibleBase._activitiesByUser = {};
    for (const [uid, acts] of Object.entries(base._activitiesByUser)) {
      if (readableIds.has(String(uid))) visibleBase._activitiesByUser[uid] = acts;
    }
  }
  const referencedIds = collectReferencedDirectoryIds(visibleBase);

  for (const key of DIRECTORY_KEYS) {
    if (!Array.isArray(base[key]) || !Array.isArray(next[key])) continue;
    const baseById = new Map(base[key].filter((r) => r && r.id != null).map((r) => [String(r.id), r]));
    const incomingById = new Map();
    let hasAttempt = false;
    for (const record of next[key]) {
      if (!record || record.id == null) { hasAttempt = true; continue; }
      const id = String(record.id);
      incomingById.set(id, record);
      const prev = baseById.get(id);
      if (!prev || JSON.stringify(record) !== JSON.stringify(prev)) hasAttempt = true;
    }
    if (!hasAttempt) {
      for (const prev of base[key]) {
        if (!prev || prev.id == null) continue;
        if (isDirectoryRecordVisible(prev, dirCtx, referencedIds) && !incomingById.has(String(prev.id))) {
          hasAttempt = true;
          break;
        }
      }
    }
    if (!hasAttempt) next[key] = base[key];
  }
}

// ---------------------------------------------------------------------------
// Targets read scoping. A target belongs to a rep and/or an area (vacant areas
// carry repId null). Admin sees all; HR none (no sales/targets need, and the
// sales-summary endpoint already refuses HR); a rep sees own repId / own
// areas; DM/LM/BU/GM see subtree repIds plus vacant targets in their
// lines/areas; PM sees own-line targets (effective line from the product).
// Unknown roles fail closed.
// ---------------------------------------------------------------------------
function buildTargetContext(payload, actor, actorRole, subSet, lineSet) {
  const dirCtx = buildDirectoryContext(payload || {}, actor, actorRole, subSet, lineSet);
  const productLineById = new Map();
  (Array.isArray(payload && payload.productLines) ? payload.productLines : []).forEach((line) => {
    (Array.isArray(line && line.products) ? line.products : []).forEach((prod) => {
      if (prod && prod.id != null) productLineById.set(String(prod.id), String(line.id));
    });
  });
  const pmProductIds = actorRole === 'product_manager'
    ? resolvePmProductIds(actor, payload, dirCtx.effectiveLineIds)
    : null;
  return { ...dirCtx, productLineById, pmProductIds };
}

function targetEffectiveLineId(target, tctx) {
  if (!target || typeof target !== 'object') return '';
  if (target.productId && tctx.productLineById.has(String(target.productId))) {
    return tctx.productLineById.get(String(target.productId));
  }
  if (target.lineId) return String(target.lineId);
  const area = target.areaId ? tctx.areaById.get(String(target.areaId)) : null;
  return area && area.lineId ? String(area.lineId) : '';
}

function isTargetVisibleToActor(target, tctx) {
  if (!target || typeof target !== 'object' || !tctx) return false;
  const { actorId, actorRole, expandedSubSet, effectiveLineIds, allowedAreaIds } = tctx;
  if (actorRole === 'admin') return true;
  if (!actorId || actorRole === 'hr') return false;
  const area = target.areaId ? tctx.areaById.get(String(target.areaId)) : null;
  const repId = target.repId ? String(target.repId) : (area && area.repId ? String(area.repId) : '');
  const lineId = targetEffectiveLineId(target, tctx);

  if (actorRole === 'medical_rep') {
    if (repId && repId === actorId) return true;
    return Boolean(target.areaId && allowedAreaIds.has(String(target.areaId)));
  }
  if (actorRole === 'product_manager') {
    if (!lineId || !effectiveLineIds.has(lineId)) return false;
    return !tctx.pmProductIds || tctx.pmProductIds.has(String(target.productId || ''));
  }
  if (['district_manager', 'line_manager', 'business_unit', 'general_manager'].includes(actorRole)) {
    if (repId && expandedSubSet.has(repId)) return true;
    if (!repId && area) {
      // Vacant targets stay inside the manager's own lines as well as areas.
      const areaLineId = lineId || (area.lineId ? String(area.lineId) : '');
      if (areaLineId && effectiveLineIds.size > 0 && !effectiveLineIds.has(areaLineId)) return false;
      const owners = [area.dmId, area.lmId, area.buId, area.managerId, area.districtManagerId]
        .map(dirId).filter(Boolean);
      if (owners.some((id) => expandedSubSet.has(id))) return true;
      if (allowedAreaIds.has(String(area.id))) return true;
      return tctx.isVacantAreaAuthorized(area);
    }
    return false;
  }
  return false;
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

  const dirCtxForScope = buildDirectoryContext(payload, actor, actorRole, subSet, lineSet);
  for (const key of SCOPED_ARRAY_KEYS) {
    if (Array.isArray(scoped[key])) {
      scoped[key] = scoped[key].filter((item) =>
        isMasterItemVisibleToActor(key, item, actor, actorRole, subSet, lineSet, dirCtxForScope.effectiveLineIds)
      );
    }
  }

  if (Array.isArray(scoped.targets)) {
    const tctx = buildTargetContext(payload, actor, actorRole, subSet, lineSet);
    scoped.targets = scoped.targets.filter((target) => isTargetVisibleToActor(target, tctx));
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
  // Quizzes/scores are scoped by role (quizAccess.js): rep own scores, PM own
  // lines, managers subtree, HR none. Answer material still never leaves the
  // server for ordinary roles.
  if ('quizzes' in scoped || 'quizScores' in scoped) {
    const quizView = scopeQuizCollections(payload, actor, actorRole, {
      subordinateIds: subSet,
      lineIds: lineSet
    });
    if ('quizzes' in scoped) scoped.quizzes = quizView.quizzes;
    if ('quizScores' in scoped) scoped.quizScores = quizView.quizScores;
  }
  if (Array.isArray(scoped.quizzes) && actorRole !== 'product_manager') {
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
    const OPERATIONAL_SETTING_KEYS = OPERATIONAL_SETTING_KEYS_SET;
    const filteredSettings = {};
    for (const [k, v] of Object.entries(scoped.companySettings)) {
      if (OPERATIONAL_SETTING_KEYS.has(k)) filteredSettings[k] = v;
    }
    scoped.companySettings = filteredSettings;
  }

  if (scoped._activitiesByUser && typeof scoped._activitiesByUser === 'object' && !Array.isArray(scoped._activitiesByUser)) {
    if (actorRole !== 'hr') {
      const readableIds = activityReadableUserIds(payload, actor, actorRole, subSet, lineSet);
      const filteredActs = {};
      for (const [uid, acts] of Object.entries(scoped._activitiesByUser)) {
        if (readableIds.has(String(uid))) {
          filteredActs[uid] = acts;
        }
      }
      scoped._activitiesByUser = filteredActs;
    }
  }

  // Distributors are admin-only (Marco); other roles only need id+name for
  // sales filters. Column mapping/sample headers and the import/mapping
  // collections never leave the server for non-admins, and planted sales
  // arrays are not served from master at all.
  if (Array.isArray(scoped.distributors)) {
    scoped.distributors = scoped.distributors
      .filter((d) => d && typeof d === 'object')
      .map((d) => ({ id: d.id, name: d.name }));
  }
  delete scoped.importBatches;
  delete scoped.pharmacyOverrides;
  delete scoped.bulkWeights;
  delete scoped.sales;
  delete scoped.distributorSales;

  // Directory last: the referenced-target exception reads the already-scoped
  // visits/requests/activities above.
  scopeDirectoryCollections(scoped, payload, actor, actorRole, subSet, lineSet);

  return scoped;
}

// A scoped client sends back only the quizzes/scores it received, so stored
// records it cannot see are restored silently -- their absence is not a
// delete. A visible record's absence, and any record the client did send, is
// left for the catalog guard to judge (PM delete vs refused tampering).
function mergeQuizCollections(base, next, actor, actorRole, ctx = {}) {
  if (!Array.isArray(base.quizzes) && !Array.isArray(base.quizScores)) return;
  const view = scopeQuizCollections(base, actor, actorRole, ctx);
  const visibleQuizIds = new Set(view.quizzes.map((q) => String(q.id)));
  const visibleScoreKeys = new Set(view.quizScores.map((s) => scoreKey(s)));
  const restoreHidden = (key, isVisible, keyOf) => {
    if (!Array.isArray(base[key])) return;
    if (!Array.isArray(next[key])) { next[key] = base[key]; return; }
    const incomingKeys = new Set(next[key].map(keyOf).filter(Boolean));
    const hiddenMissing = base[key].filter((rec) => rec && !isVisible(rec) && !incomingKeys.has(keyOf(rec)));
    if (hiddenMissing.length > 0) next[key] = [...next[key], ...hiddenMissing];
  };
  restoreHidden('quizzes', (q) => q.id != null && visibleQuizIds.has(String(q.id)), (q) => (q && q.id != null ? String(q.id) : ''));
  restoreHidden('quizScores', (s) => visibleScoreKeys.has(scoreKey(s)), scoreKey);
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

  const dirCtxForMerge = buildDirectoryContext(safeBase, actor, actorRole, subSet, lineSet);
  for (const key of SCOPED_ARRAY_KEYS) {
    if (!Array.isArray(safeBase[key]) || !Array.isArray(next[key])) continue;
    const hiddenExisting = [];
    const hiddenIdSet = new Set();
    for (const prev of safeBase[key]) {
      if (!isMasterItemVisibleToActor(key, prev, actor, actorRole, subSet, lineSet, dirCtxForMerge.effectiveLineIds)) {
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

  if ((safeBase._activitiesByUser && typeof safeBase._activitiesByUser === 'object' && !Array.isArray(safeBase._activitiesByUser)) ||
      (next._activitiesByUser && typeof next._activitiesByUser === 'object' && !Array.isArray(next._activitiesByUser))) {
    const incActs = (next._activitiesByUser && typeof next._activitiesByUser === 'object' && !Array.isArray(next._activitiesByUser))
      ? next._activitiesByUser
      : {};
    const mergedActs = { ...((safeBase._activitiesByUser && typeof safeBase._activitiesByUser === 'object' && !Array.isArray(safeBase._activitiesByUser)) ? safeBase._activitiesByUser : {}) };
    for (const [uid, val] of Object.entries(incActs)) {
      // Daily Activities are written by their owner only (admin excepted
      // above): managers and HR may read the team, never log for them.
      if (String(uid) === actorId) {
        mergedActs[uid] = val;
      }
    }
    next._activitiesByUser = mergedActs;
  }

  // Targets: a scoped client sends back only the targets it received, so
  // hidden stored targets are restored silently (their absence is not a
  // delete). When nothing visible changed, restore the stored array exactly
  // so non-writers (rep/PM/HR) produce no catalogRejected noise; a real
  // visible change is left for the catalog guard to judge.
  if (Array.isArray(safeBase.targets) && Array.isArray(next.targets)) {
    const tctx = buildTargetContext(safeBase, actor, actorRole, subSet, lineSet);
    const baseById = new Map(safeBase.targets.filter((t) => t && t.id != null).map((t) => [String(t.id), t]));
    const incomingIds = new Set();
    let hasAttempt = false;
    for (const rec of next.targets) {
      if (!rec || rec.id == null) { hasAttempt = true; continue; }
      const id = String(rec.id);
      incomingIds.add(id);
      const prev = baseById.get(id);
      if (!prev) { hasAttempt = true; continue; }
      if (isTargetVisibleToActor(prev, tctx) && JSON.stringify(rec) !== JSON.stringify(prev)) hasAttempt = true;
    }
    if (!hasAttempt) {
      for (const prev of safeBase.targets) {
        if (prev && prev.id != null && isTargetVisibleToActor(prev, tctx) && !incomingIds.has(String(prev.id))) {
          hasAttempt = true;
          break;
        }
      }
    }
    if (!hasAttempt) {
      next.targets = safeBase.targets;
    } else {
      const hiddenMissing = safeBase.targets.filter(
        (prev) => prev && prev.id != null && !isTargetVisibleToActor(prev, tctx) && !incomingIds.has(String(prev.id))
      );
      if (hiddenMissing.length > 0) next.targets = [...next.targets, ...hiddenMissing];
    }
  }

  mergeQuizCollections(safeBase, next, actor, actorRole, {
    subordinateIds: subSet,
    lineIds: lineSet
  });

  mergeDirectoryCollections(safeBase, next, actor, actorRole, subSet, lineSet);

  return next;
}

const OPERATIONAL_SETTING_KEYS_SET = new Set([
  'approvalWorkflows','branding','publicHolidays','requireGpsValidation','enforceGpsVerification',
  'gpsMaxDistanceMeters','isThursdayWeekend','secondaryWeekendMode','secondaryWeekendDay',
  'allowLeaveRollover','leaveRolloverMaxDays','leaveRolloverGraceMonths',
  'defaultDailyVisitsTarget','minPmVisitsPerDay','visitBacklogLimitDays',
  'plannedVisitExpiryDays','enforceVisitTimeConflict','missingDaysTargetDeduction'
]);

function scopeCompanySettings(settings, actorRole) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return settings;
  if (actorRole === 'admin' || actorRole === 'hr') return settings;
  const filtered = {};
  for (const [k, v] of Object.entries(settings)) {
    if (OPERATIONAL_SETTING_KEYS_SET.has(k)) filtered[k] = v;
  }
  return filtered;
}

module.exports = {
  scopeCompanySettings,
  DIRECTORY_KEYS,
  SCOPED_ARRAY_KEYS,
  isMasterItemVisibleToActor,
  buildTargetContext,
  isTargetVisibleToActor,
  scopeMasterPayload,
  mergeScopedMasterPayload
};
