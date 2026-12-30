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

// ---------------------------------------------------------------------------
// Plan approval transitions (Plans Review). The chain comes from admin
// Settings (approvalWorkflows.plans); this guard is the server boundary for
// who may move a plan between stages. Client-supplied approvedBy /
// planApprovals / planStage are never trusted: the server rewrites them.
// ---------------------------------------------------------------------------
function planChainFor(ownerRole, policies) {
  const cfg = ((policies && policies.approvalWorkflows) || {}).plans || {};
  const need = (long, short) => (cfg[long] !== undefined ? cfg[long] : cfg[short]);
  let chain = [];
  if (need('requireDM', 'requireDm') !== false) chain.push('dm');
  if (need('requireLM', 'requireLm') === true) chain.push('lm');
  if (need('requireBU', 'requireBu') === true) chain.push('bu');
  const owner = normRole(ownerRole || 'medical_rep');
  if (owner === 'district_manager') chain = chain.filter((x) => x !== 'dm');
  else if (owner === 'line_manager') chain = chain.filter((x) => x !== 'dm' && x !== 'lm');
  else if (owner === 'business_unit') chain = [];
  return { chain, cfg };
}

function validatePlanTransition({ visit, existing, actorId, actorRole, actorName, ownerId, ownerRole, policies, actorSubordinateIds, ownerManagerId, ownerDmId, dmActive }) {
  const v = visit || {};
  const actor = normRole(actorRole);
  const status = visitStatus(v);
  const fail = (error) => ({ ok: false, statusCode: 403, error });
  // Marco 2026-12-30: the chain is frozen at plan creation. A stored
  // planChain snapshot wins over current Settings; legacy plans without
  // one freeze on the Settings chain in force at their next transition.
  const storedChain = existing ? field(existing, 'planChain', 'plan_chain') : null;
  const snapshot = Array.isArray(storedChain)
    ? storedChain.map(lower).filter((s) => ['dm', 'lm', 'bu'].includes(s))
    : null;
  const { chain: settingsChain } = planChainFor(ownerRole, policies);
  const chain = snapshot || settingsChain;
  const firstStage = chain[0] || 'admin';
  const subs = new Set(Array.from(actorSubordinateIds || [], str));
  const actorIsOwner = str(actorId) === str(ownerId);
  const nowIso = new Date().toISOString();

  if (actor === 'admin') {
    // Admin decides any stage; still normalize the record shape.
    if (!existing && PLAN_STATUSES.includes(status)) {
      // Admin-created plan: approved immediately, empty frozen chain.
      return { ok: true, overrides: { status: 'planned', planStage: null, planChain: [], approvedBy: str(actorId), planApprovals: {} } };
    }
    if (existing && status === 'rejected') {
      return { ok: true, overrides: { status, planStage: null, planChain: chain, approvedBy: null, rejectedBy: str(actorId), rejectionReason: str(v.rejectionReason).trim() || null } };
    }
    return { ok: true, overrides: existing ? { planChain: chain } : {} };
  }
  if (['general_manager', 'hr', 'product_manager'].includes(actor)) {
    return fail('This role cannot approve, reject, or change visit plans.');
  }

  // Creation: any plan-shaped status enters the Settings chain; forged
  // approval fields are cleared. Actual/missed creation is untouched.
  if (!existing) {
    if (PLAN_STATUSES.includes(status)) {
      return { ok: true, overrides: { status: 'pending_approval', planStage: firstStage, planChain: chain, approvedBy: null, planApprovals: {}, rejectedBy: null, rejectionReason: null } };
    }
    if (status === 'rejected' || status === 'cancelled') {
      return fail('A visit cannot be created already rejected or cancelled.');
    }
    return { ok: true, overrides: { planStage: null, planChain: null, approvedBy: null, planApprovals: {} } };
  }

  const exStatus = visitStatus(existing);
  const exStage = lower(field(existing, 'planStage', 'plan_stage')) || (exStatus === 'pending_approval' || exStatus === 'pending' ? firstStage : null);
  const exApprovals = (() => { const a = field(existing, 'planApprovals', 'plan_approvals'); return a && typeof a === 'object' && !Array.isArray(a) ? a : {}; })();
  const exApprovedBy = field(existing, 'approvedBy', 'approved_by') || null;
  const preserve = { status: exStatus, planStage: exStage, planChain: chain, approvedBy: exApprovedBy, planApprovals: exApprovals };
  const actorIsCompanion = companionIds(existing).includes(str(actorId));

  // Terminal rows do not come back.
  if (['rejected', 'cancelled', 'missed'].includes(exStatus)) {
    if (status === exStatus) return { ok: true, overrides: preserve };
    return fail('A ' + exStatus + ' visit cannot be changed back. Create a new plan instead.');
  }

  const isStageApprover = () => {
    if (actorIsOwner) return false;
    if (exStage === 'dm') {
      if (actor === 'district_manager') return str(ownerManagerId) === str(actorId) || str(ownerDmId) === str(actorId);
      const vacant = dmActive === false || (!ownerManagerId && !ownerDmId);
      if (!vacant || !subs.has(str(ownerId))) return false;
      if (actor === 'line_manager') return true;
      if (actor === 'business_unit') return !chain.includes('lm');
      return false;
    }
    if (exStage === 'lm') return actor === 'line_manager' && subs.has(str(ownerId));
    if (exStage === 'bu') return actor === 'business_unit' && subs.has(str(ownerId));
    return false; // admin stage: admin only (handled above)
  };

  if (exStatus === 'pending_approval' || exStatus === 'pending') {
    // Completing while Pending Approval is allowed (Marco); companion too.
    if (status === 'completed') {
      return { ok: true, overrides: { status, planStage: null, planChain: chain, approvedBy: exApprovedBy, planApprovals: exApprovals } };
    }
    if (status === 'missed' && (actorIsOwner || subs.has(str(ownerId)))) {
      return { ok: true, overrides: { status, planStage: null, planChain: chain, approvedBy: null, planApprovals: exApprovals } };
    }
    const deciding = ['planned', 'approved', 'rejected'].includes(status) ||
      (status === 'pending_approval' && lower(v.planStage) && lower(v.planStage) !== exStage);
    if (deciding) {
      if (!isStageApprover()) {
        return fail('Only the ' + String(exStage || 'admin').toUpperCase() + ' approver for this plan can approve or reject it at this stage.');
      }
      if (status === 'rejected') {
        return { ok: true, overrides: { status, planStage: null, planChain: chain, approvedBy: null, planApprovals: exApprovals, rejectedBy: str(actorId), rejectionReason: str(v.rejectionReason).trim() || null } };
      }
      const order = ['dm', 'lm', 'bu'];
      const next = order.slice(order.indexOf(exStage) + 1).find((s) => chain.includes(s)) || null;
      const approvals = { ...exApprovals, [exStage]: { by: str(actorId), name: actorName || null, role: actor, at: nowIso } };
      if (next) {
        return { ok: true, overrides: { status: 'pending_approval', planStage: next, planChain: chain, approvedBy: str(actorId), planApprovals: approvals } };
      }
      return { ok: true, overrides: { status: 'planned', planStage: null, planChain: chain, approvedBy: str(actorId), planApprovals: approvals } };
    }
    if (status === 'cancelled') return fail('Only an admin can cancel a visit plan.');
    if (actorIsCompanion && !actorIsOwner && !subs.has(str(ownerId))) {
      // Companion may complete (above); other changes are the owner's.
      if (completedCoreChanged({ ...existing, status: 'completed' }, { ...v, status: 'completed' })) {
        return fail('A Joint Visit partner can complete the visit, but cannot change the plan.');
      }
      return { ok: true, overrides: preserve };
    }
    // Owner/manager content edit while pending: approval state is preserved;
    // changing date/period/doctor after an intermediate approval restarts it.
    const contentMoved = str(field(existing, 'date', 'visit_date')).slice(0, 10) !== str(v.date).slice(0, 10) ||
      lower(existing.period) !== lower(v.period) ||
      str(field(existing, 'doctorId', 'doctor_id')) !== str(v.doctorId);
    if (contentMoved && Object.keys(exApprovals).length > 0) {
      return { ok: true, overrides: { status: 'pending_approval', planStage: firstStage, planChain: chain, approvedBy: null, planApprovals: {} } };
    }
    return { ok: true, overrides: { ...preserve, status: 'pending_approval' } };
  }

  if (exStatus === 'planned' || exStatus === 'approved') {
    if (status === 'completed') {
      return { ok: true, overrides: { status, planStage: null, planChain: chain, approvedBy: exApprovedBy, planApprovals: exApprovals } };
    }
    if (status === 'missed' && (actorIsOwner || subs.has(str(ownerId)) || actorIsCompanion)) {
      return { ok: true, overrides: { status, planStage: null, planChain: chain, approvedBy: exApprovedBy, planApprovals: exApprovals } };
    }
    if (['rejected', 'cancelled'].includes(status)) {
      return fail('An approved plan cannot be ' + status + ' here. Only an admin can delete it.');
    }
    // Reschedule / retarget of an approved plan needs fresh approval.
    const moved = str(field(existing, 'date', 'visit_date')).slice(0, 10) !== str(v.date).slice(0, 10) ||
      lower(existing.period) !== lower(v.period) ||
      str(field(existing, 'doctorId', 'doctor_id')) !== str(v.doctorId);
    if (moved && isApprovedPlan(existing)) {
      return { ok: true, overrides: { status: 'pending_approval', planStage: firstStage, planChain: chain, approvedBy: null, planApprovals: {} } };
    }
    if (actorIsCompanion && !actorIsOwner && !subs.has(str(ownerId)) &&
        completedCoreChanged({ ...existing, status: 'completed' }, { ...v, status: 'completed' })) {
      return fail('A Joint Visit partner can complete the visit, but cannot change the plan.');
    }
    return { ok: true, overrides: { status: 'planned', planStage: null, planChain: chain, approvedBy: exApprovedBy, planApprovals: exApprovals } };
  }

  return { ok: true, overrides: preserve };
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
  validateVisitDecisions,
  planChainFor,
  validatePlanTransition
};
