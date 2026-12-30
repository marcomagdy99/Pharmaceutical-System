'use strict';

// Marco's Visits decisions (2026-12-30), enforced server-side on every visit
// write path. Client checks mirror these for a clear message, but this is
// the boundary: a direct API call gets the same answer as the UI.

function normRole(role) {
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

const MANAGER_ROLES = ['district_manager', 'line_manager', 'business_unit'];
const PLAN_STATUSES = ['planned', 'pending_approval', 'pending', 'approved'];

function str(v) { return v === undefined || v === null ? '' : String(v); }
function lower(v) { return str(v).toLowerCase().trim(); }

// Accept both client camelCase and DB snake_case shapes.
function field(v, camel, snake) {
  if (!v || typeof v !== 'object') return undefined;
  return v[camel] !== undefined ? v[camel] : v[snake];
}

function companionIds(v) {
  const ids = [];
  const one = field(v, 'doubleWithUserId', 'double_with_user_id');
  if (one) ids.push(str(one));
  const many = field(v, 'doubleWithUserIds', 'double_with_user_ids');
  if (Array.isArray(many)) many.forEach((id) => { if (id) ids.push(str(id)); });
  return Array.from(new Set(ids));
}

function isJointVisit(v) {
  return lower(field(v, 'visitType', 'visit_type')) === 'double' || companionIds(v).length > 0;
}

function isPharmacyVisit(v) {
  const doctorId = field(v, 'doctorId', 'doctor_id');
  return lower(field(v, 'targetType', 'target_type')) === 'pharmacy' ||
    lower(v && v.period) === 'pharmacy' ||
    Boolean(doctorId && str(doctorId).startsWith('pharm'));
}

function visitStatus(v) { return lower(v && v.status) || 'planned'; }

function hasProducts(v) {
  const lists = [v && v.products, field(v, 'productIds', 'product_ids')];
  return lists.some((list) => Array.isArray(list) && list.some((p) => {
    if (p && typeof p === 'object') return Boolean(p.id || p.name);
    return str(p).trim() !== '';
  }));
}

function hasComment(v) { return str(v && v.comment).trim() !== ''; }

// Core fields of a completed visit. A re-sync carrying the same core is an
// idempotent retry; any core change is an edit, and completed visits do
// not get edited (Marco: delete is admin-only, edit is locked).
function coreSnapshot(v) {
  const date = field(v, 'date', 'visit_date');
  const time = field(v, 'time', 'visit_time');
  const normList = (list) => (Array.isArray(list) ? list.map((p) => (p && typeof p === 'object' ? str(p.id || p.name) : str(p))).sort() : []);
  return JSON.stringify({
    repId: str(field(v, 'repId', 'rep_id')),
    doctorId: str(field(v, 'doctorId', 'doctor_id')),
    targetType: lower(field(v, 'targetType', 'target_type')) || 'doctor',
    lineId: str(field(v, 'lineId', 'line_id')),
    areaId: str(field(v, 'areaId', 'area_id')),
    date: date ? str(date).slice(0, 10) : '',
    time: time ? str(time).slice(0, 5) : '',
    period: lower(v && v.period),
    visitType: lower(field(v, 'visitType', 'visit_type')) || 'single',
    status: visitStatus(v),
    products: normList(v && v.products),
    productIds: normList(field(v, 'productIds', 'product_ids')),
    comment: str(v && v.comment).trim(),
    companions: companionIds(v).sort(),
    planId: str(field(v, 'planId', 'plan_id')),
    source: lower(v && v.source)
  });
}

function completedCoreChanged(existing, incoming) {
  if (!existing || visitStatus(existing) !== 'completed') return false;
  return coreSnapshot(existing) !== coreSnapshot(incoming);
}

function isApprovedPlan(v) {
  if (!v) return false;
  const status = visitStatus(v);
  if (status === 'approved') return true;
  // Approved plans sit at status "planned" with approvedBy stamped.
  return status === 'planned' && Boolean(field(v, 'approvedBy', 'approved_by'));
}

// Rescheduling an approved plan (date or period moves while it stays a
// plan) needs a fresh approval. Completing it is execution, not a
// reschedule, so a completed incoming status never triggers this.
function rescheduleNeedsFreshApproval(existing, incoming) {
  if (!isApprovedPlan(existing)) return false;
  if (!PLAN_STATUSES.includes(visitStatus(incoming))) return false;
  const oldDate = str(field(existing, 'date', 'visit_date')).slice(0, 10);
  const newDate = str(field(incoming, 'date', 'visit_date')).slice(0, 10);
  if (newDate && oldDate && newDate !== oldDate) return true;
  return lower(existing.period) !== lower(incoming.period);
}

/**
 * Territory: the target must be in the visit owner's list. A rep's list is
 * his own doctors plus the doctors of the areas he holds; a manager's list
 * is his team's, including vacant areas his team manages. Anything else —
 * another rep's doctor, an unknown target — is refused, never flagged.
 */
function targetInOwnerTerritory({ payload, ownerId, subordinateIds, target }) {
  if (!target || !ownerId) return false;
  const users = payload && Array.isArray(payload.users) ? payload.users.filter(Boolean) : [];
  const areas = payload && Array.isArray(payload.areas) ? payload.areas.filter(Boolean) : [];
  const subtree = new Set([str(ownerId), ...Array.from(subordinateIds || [], str)]);
  // Payload hierarchy uses managerId and dmId; expand so a DM whose reps
  // point at the LM still owns his team.
  const childrenByParent = new Map();
  for (const u of users) {
    if (!u || u.id == null) continue;
    for (const parentId of [u.managerId, u.dmId]) {
      if (!parentId) continue;
      const key = str(parentId);
      if (!childrenByParent.has(key)) childrenByParent.set(key, []);
      childrenByParent.get(key).push(str(u.id));
    }
  }
  const queue = Array.from(subtree);
  const seen = new Set(queue);
  while (queue.length > 0) {
    const current = queue.shift();
    for (const childId of childrenByParent.get(current) || []) {
      if (seen.has(childId)) continue;
      seen.add(childId);
      subtree.add(childId);
      queue.push(childId);
    }
  }

  const targetRepId = str(target.repId || target.rep_id);
  if (targetRepId && subtree.has(targetRepId)) return true;

  const owner = users.find((u) => str(u.id) === str(ownerId)) || {};
  const ownerAreaIds = new Set();
  [owner.areaId, owner.area_id].forEach((id) => { if (id) ownerAreaIds.add(str(id)); });
  [owner.areaIds, owner.area_ids].forEach((list) => {
    if (Array.isArray(list)) list.forEach((id) => { if (id) ownerAreaIds.add(str(id)); });
  });

  const areaOwners = (area) => [area.repId, area.dmId, area.lmId, area.buId, area.managerId, area.districtManagerId]
    .map(str).filter(Boolean);
  const allowedAreaIds = new Set(ownerAreaIds);
  const allowedAreaNames = [];
  for (const area of areas) {
    if (!area || area.id == null) continue;
    // An area is in the owner's territory when someone in his subtree
    // holds or manages it. A vacant area managed by his team counts;
    // a vacant area of another team does not.
    if (ownerAreaIds.has(str(area.id)) || areaOwners(area).some((id) => subtree.has(id))) {
      allowedAreaIds.add(str(area.id));
      [area.name, area.nameEn, area.nameAr].forEach((name) => {
        const clean = lower(name);
        if (clean) allowedAreaNames.push({ name: clean, lineId: area.lineId ? str(area.lineId) : '' });
      });
    }
  }

  const targetAreaId = str(target.areaId || target.area_id);
  if (targetAreaId && allowedAreaIds.has(targetAreaId)) return true;

  // Legacy target linked by area name only.
  if (!targetAreaId && !targetRepId && target.area) {
    const name = lower(target.area);
    const lineId = str(target.lineId || target.line_id);
    return allowedAreaNames.some((entry) => entry.name === name &&
      (!lineId || !entry.lineId || lineId === entry.lineId));
  }
  return false;
}

/**
 * One gate for both write paths.
 *   visit        incoming client-shaped visit
 *   actorId/actorRole, ownerId/ownerRole
 *   existing     stored row (snake_case) or null for a new visit
 *   territoryOk  true/false when checked, null when not applicable
 *                (admin, or target unchanged on an existing visit)
 * Returns { ok } or { ok:false, statusCode, error }.
 */
function validateVisitDecisions({ visit, actorId, actorRole, ownerId, ownerRole, existing, territoryOk }) {
  const v = visit || {};
  const actor = normRole(actorRole);
  const owner = normRole(ownerRole);
  const status = visitStatus(v);
  const existingStatus = existing ? visitStatus(existing) : null;
  const isAdmin = actor === 'admin';
  const fail = (statusCode, error) => ({ ok: false, statusCode, error });

  // Completed is locked: no edit for anyone, admin included. An identical
  // re-sync is a retry, not an edit, and passes untouched.
  if (existingStatus === 'completed') {
    if (completedCoreChanged(existing, v)) {
      return fail(403, 'Completed visits are locked and cannot be edited. Only an admin can delete a completed visit.');
    }
    return { ok: true, idempotentCompleted: true };
  }

  // PM never records a visit — in his own name or anyone else's. He can be
  // named as the companion on a rep's Joint Visit.
  if (actor === 'product_manager') {
    return fail(403, 'Product Managers cannot log or plan visits. A rep records the Joint Visit and names the PM as companion.');
  }
  if (owner === 'product_manager' && isJointVisit(v)) {
    return fail(403, 'A Joint Visit cannot be recorded in a Product Manager\'s name.');
  }

  // Pharmacy visits are Actual only; there is no pharmacy planning.
  if (isPharmacyVisit(v) && PLAN_STATUSES.includes(status)) {
    return fail(422, 'Pharmacy visits are Actual only and cannot be planned.');
  }

  const actorIsOwner = str(actorId) === str(ownerId);
  const actorIsCompanion = existing ? companionIds(existing).includes(str(actorId)) : false;
  const completing = status === 'completed';

  // A manager's Actual Visit is recorded in the manager's own name. The
  // one exception is completing a Joint Visit he is the partner on, which
  // stays the owner's visit. Planning for the team (Bulk Planner) is fine.
  if (completing && !actorIsOwner && !isAdmin) {
    if (!(existing && actorIsCompanion)) {
      return fail(403, 'An Actual Visit is recorded in its owner\'s name. A manager logs his own visit, or completes a Joint Visit he is the partner on.');
    }
  }

  // Actual Visit: Products and Comment are both mandatory.
  if (completing) {
    if (!hasProducts(v)) {
      return fail(422, 'Products are required to log an Actual Visit.');
    }
    if (!hasComment(v)) {
      return fail(422, 'Comment is required to log an Actual Visit.');
    }
  }

  // Outside the owner's territory is impossible, not flagged. Admin is
  // the exception; HR never writes visits at all.
  if (territoryOk === false && !isAdmin) {
    return fail(403, 'This target is not in the visit owner\'s territory list, so the visit cannot be recorded.');
  }

  return { ok: true };
}

module.exports = {
  normRole,
  MANAGER_ROLES,
  PLAN_STATUSES,
  companionIds,
  isJointVisit,
  isPharmacyVisit,
  visitStatus,
  hasProducts,
  hasComment,
  completedCoreChanged,
  isApprovedPlan,
  rescheduleNeedsFreshApproval,
  targetInOwnerTerritory,
  validateVisitDecisions
};
