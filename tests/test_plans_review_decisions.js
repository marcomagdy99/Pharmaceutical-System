'use strict';
// Marco 2026-12-30 Plans Review decisions.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.resolve(__dirname, '..', f), 'utf8');
const { validatePlanTransition } = require('../backend/src/utils/visitDecisions');

const pol = (plans) => ({ approvalWorkflows: { plans } });
const dmOnly = pol({ requireDm: true, requireLm: false, requireBu: false });
const full = pol({ requireDm: true, requireLm: true, requireBu: true });
const pending = { id: 'v1', rep_id: 'rep1', doctor_id: 'd1', visit_date: '2020-01-05', period: 'pm', status: 'pending_approval', plan_stage: 'dm', plan_approvals: {}, approved_by: null };
const incoming = (over) => ({ id: 'v1', repId: 'rep1', doctorId: 'd1', date: '2020-01-05', period: 'pm', status: 'planned', ...over });
const as = (actorId, actorRole, over = {}) => ({
  actorId, actorRole, actorName: actorId, ownerId: 'rep1', ownerRole: 'medical_rep',
  policies: dmOnly, actorSubordinateIds: ['rep1'], ownerManagerId: 'dm1', ownerDmId: null, dmActive: true, ...over
});

// Frozen chain: created under full chain, Settings later DM-only -> still LM next.
const born = validatePlanTransition({ visit: incoming({ status: 'planned' }), existing: null, ...as('rep1', 'medical_rep', { policies: full }) });
assert.deepStrictEqual(born.overrides.planChain, ['dm', 'lm', 'bu'], 'snapshot stamped at creation');
const frozen = { ...pending, plan_chain: born.overrides.planChain };
const step = validatePlanTransition({ visit: incoming(), existing: frozen, ...as('dm1', 'district_manager', { policies: dmOnly }) });
assert.deepStrictEqual([step.overrides.status, step.overrides.planStage], ['pending_approval', 'lm'], 'settings change does not shorten frozen chain');
assert.deepStrictEqual(step.overrides.planChain, ['dm', 'lm', 'bu']);
// And the reverse: created DM-only, Settings later full -> DM approval is final.
const bornDm = validatePlanTransition({ visit: incoming({ status: 'planned' }), existing: null, ...as('rep1', 'medical_rep') });
const fin = validatePlanTransition({ visit: incoming(), existing: { ...pending, plan_chain: bornDm.overrides.planChain }, ...as('dm1', 'district_manager', { policies: full }) });
assert.deepStrictEqual([fin.overrides.status, fin.overrides.planStage], ['planned', null], 'settings change does not lengthen frozen chain');
// Legacy plan without snapshot freezes on current Settings at next transition.
assert.deepStrictEqual(step.overrides.planChain, ['dm', 'lm', 'bu']);
const legacy = validatePlanTransition({ visit: incoming(), existing: pending, ...as('dm1', 'district_manager', { policies: full }) });
assert.deepStrictEqual(legacy.overrides.planChain, ['dm', 'lm', 'bu'], 'legacy freezes now');
// Forged client planChain on creation is ignored.
const forged = validatePlanTransition({ visit: incoming({ status: 'planned', planChain: [] }), existing: null, ...as('rep1', 'medical_rep', { policies: full }) });
assert.deepStrictEqual(forged.overrides.planChain, ['dm', 'lm', 'bu']);

// Admin-created approved immediately with empty frozen chain.
const adm = validatePlanTransition({ visit: incoming({ status: 'pending_approval' }), existing: null, ...as('admin1', 'admin', { policies: full }) });
assert.deepStrictEqual([adm.overrides.status, adm.overrides.planChain], ['planned', []]);
// Manager creates for own rep, then approves it himself: accepted.
const mgrBorn = validatePlanTransition({ visit: incoming({ status: 'planned' }), existing: null, ...as('dm1', 'district_manager') });
assert.strictEqual(mgrBorn.overrides.planStage, 'dm');
assert.strictEqual(validatePlanTransition({ visit: incoming(), existing: { ...pending, plan_chain: mgrBorn.overrides.planChain }, ...as('dm1', 'district_manager') }).ok, true);
// Past Pending stays approvable (pending date is in 2020 above).
assert.strictEqual(fin.ok, true);
// Rejection reason optional; rejected plan cannot come back (new plan instead).
const rej = validatePlanTransition({ visit: incoming({ status: 'rejected' }), existing: frozen, ...as('dm1', 'district_manager') });
assert.strictEqual(rej.overrides.rejectionReason, null, 'reason optional');
assert.strictEqual(validatePlanTransition({ visit: incoming(), existing: { ...frozen, status: 'rejected', plan_stage: null }, ...as('rep1', 'medical_rep') }).ok, false);

// Frontend wiring
const pr = read('js/plans-review.js');
assert.ok(pr.includes('getVisiblePendingPlanVisits'), 'approve all visible only');
assert.ok(pr.includes('confirmApproveAllCount(visible.length)'), 'approve all count confirmation');
assert.ok(pr.includes('Accompany is for the District Manager (DM) only'), 'accompany DM only');
assert.ok(pr.includes('visit.planChain.includes'), 'advance uses frozen chain');
assert.ok(!pr.includes('Please review the schedule and adjust visit dates'), 'no forced rejection reason');
const nav = read('js/core-nav.js');
assert.ok(/plans-review.*roles: \["district_manager", "line_manager", "business_unit", "general_manager"\]/.test(nav), 'admin tab not shown');
assert.ok(read('js/visits.js').includes('planChain: modalSource === "plan"'), 'single creation stamps chain');
assert.ok(read('js/visits-bulk-planner.js').includes('planChain: planStateFor(itemRepId).planChain'), 'bulk creation stamps chain');
assert.ok(read('js/reschedule.js').includes('Array.isArray(visit.planChain)'), 'reschedule keeps frozen chain');
assert.ok(read('backend/src/utils/schemaEnsure.js').includes('plan_chain JSONB'), 'db column ensured');
assert.ok(read('backend/src/routes/state.js').includes('plan_chain = EXCLUDED.plan_chain'), 'state upsert persists chain');
assert.ok(read('backend/src/routes/visits.js').includes('plan_chain'), 'visits insert persists chain');
console.log('plans review decisions ok');
