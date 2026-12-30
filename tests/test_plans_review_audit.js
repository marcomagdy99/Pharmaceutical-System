'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.resolve(__dirname, '..', f), 'utf8');
const { validatePlanTransition } = require('../backend/src/utils/visitDecisions');

const pol = (plans) => ({ approvalWorkflows: { plans } });
const dmOnly = pol({ requireDm: true, requireLm: false, requireBu: false });
const full = pol({ requireDm: true, requireLm: true, requireBu: true });
const pending = { id: 'v1', rep_id: 'rep1', doctor_id: 'd1', visit_date: '2027-01-05', period: 'pm', status: 'pending_approval', plan_stage: 'dm', plan_approvals: {}, approved_by: null };
const incoming = (over) => ({ id: 'v1', repId: 'rep1', doctorId: 'd1', date: '2027-01-05', period: 'pm', status: 'planned', ...over });
const as = (actorId, actorRole, over = {}) => ({
  actorId, actorRole, actorName: actorId, ownerId: 'rep1', ownerRole: 'medical_rep',
  policies: dmOnly, actorSubordinateIds: ['rep1'], ownerManagerId: 'dm1', ownerDmId: null, dmActive: true, ...over
});

// Self-approval refused; direct DM approves final (DM-only chain)
assert.strictEqual(validatePlanTransition({ visit: incoming({ approvedBy: 'rep1' }), existing: pending, ...as('rep1', 'medical_rep') }).ok, false);
const dmOk = validatePlanTransition({ visit: incoming(), existing: pending, ...as('dm1', 'district_manager') });
assert.strictEqual(dmOk.ok, true);
assert.deepStrictEqual([dmOk.overrides.status, dmOk.overrides.approvedBy], ['planned', 'dm1']);
// Other DM / LM while DM active / GM cannot decide DM stage
assert.strictEqual(validatePlanTransition({ visit: incoming(), existing: pending, ...as('dm2', 'district_manager') }).ok, false);
assert.strictEqual(validatePlanTransition({ visit: incoming(), existing: pending, ...as('lm1', 'line_manager') }).ok, false);
assert.strictEqual(validatePlanTransition({ visit: incoming(), existing: pending, ...as('gm1', 'general_manager') }).ok, false);
// Vacant DM: LM acts, consumes DM step only in full chain
const acting = validatePlanTransition({ visit: incoming(), existing: pending, ...as('lm1', 'line_manager', { policies: full, dmActive: false }) });
assert.strictEqual(acting.ok, true);
assert.deepStrictEqual([acting.overrides.status, acting.overrides.planStage], ['pending_approval', 'lm']);
// Full chain DM -> LM -> BU -> planned, wrong stage refused
const step1 = validatePlanTransition({ visit: incoming(), existing: pending, ...as('dm1', 'district_manager', { policies: full }) });
assert.strictEqual(step1.overrides.planStage, 'lm');
const atLm = { ...pending, plan_stage: 'lm', plan_approvals: step1.overrides.planApprovals };
assert.strictEqual(validatePlanTransition({ visit: incoming(), existing: atLm, ...as('bu1', 'business_unit', { policies: full }) }).ok, false, 'BU cannot skip LM');
const step2 = validatePlanTransition({ visit: incoming(), existing: atLm, ...as('lm1', 'line_manager', { policies: full }) });
assert.strictEqual(step2.overrides.planStage, 'bu');
// Creation born approved / forged fields cleared into chain
const born = validatePlanTransition({ visit: incoming({ status: 'approved', approvedBy: 'x', planApprovals: { dm: { by: 'x' } } }), existing: null, ...as('rep1', 'medical_rep') });
assert.deepStrictEqual([born.overrides.status, born.overrides.planStage, born.overrides.approvedBy], ['pending_approval', 'dm', null]);
// Empty chain waits on admin; only admin decides
const empty = validatePlanTransition({ visit: incoming({ status: 'planned' }), existing: null, ...as('rep1', 'medical_rep', { policies: pol({ requireDm: false }) }) });
assert.strictEqual(empty.overrides.planStage, 'admin');
assert.strictEqual(validatePlanTransition({ visit: incoming(), existing: { ...pending, plan_stage: 'admin' }, ...as('dm1', 'district_manager') }).ok, false);
assert.strictEqual(validatePlanTransition({ visit: incoming(), existing: { ...pending, plan_stage: 'admin' }, ...as('admin1', 'admin') }).ok, true);
// Manager-owned plan smart-skip: DM owner -> LM stage
const dmPlan = validatePlanTransition({ visit: incoming({ repId: 'dm1', status: 'planned' }), existing: null, ...as('dm1', 'district_manager', { ownerId: 'dm1', ownerRole: 'district_manager', policies: full }) });
assert.strictEqual(dmPlan.overrides.planStage, 'lm');
// Reject clears stage/approvedBy, stamps reason; rejected cannot resurrect
const rej = validatePlanTransition({ visit: incoming({ status: 'rejected', rejectionReason: 'Move it' }), existing: pending, ...as('dm1', 'district_manager') });
assert.deepStrictEqual([rej.overrides.status, rej.overrides.planStage, rej.overrides.rejectionReason], ['rejected', null, 'Move it']);
assert.strictEqual(validatePlanTransition({ visit: incoming(), existing: { ...pending, status: 'rejected', plan_stage: null }, ...as('rep1', 'medical_rep') }).ok, false);
// Complete while pending allowed for owner and companion; companion cannot approve
assert.strictEqual(validatePlanTransition({ visit: incoming({ status: 'completed' }), existing: pending, ...as('rep1', 'medical_rep') }).ok, true);
const joint = { ...pending, double_with_user_ids: ['pm1'] };
assert.strictEqual(validatePlanTransition({ visit: incoming(), existing: joint, ...as('pm1', 'product_manager', { actorSubordinateIds: [] }) }).ok, false);
// Approved plan reschedule/retarget -> fresh approval; approved cannot be rejected
const approved = { ...pending, status: 'planned', plan_stage: null, approved_by: 'dm1' };
const moved = validatePlanTransition({ visit: incoming({ date: '2027-01-06' }), existing: approved, ...as('rep1', 'medical_rep') });
assert.deepStrictEqual([moved.overrides.status, moved.overrides.planStage, moved.overrides.approvedBy], ['pending_approval', 'dm', null]);
assert.strictEqual(validatePlanTransition({ visit: incoming({ status: 'rejected' }), existing: approved, ...as('dm1', 'district_manager') }).ok, false);
// Owner edit while pending preserves stage (no forged advance)
assert.strictEqual(validatePlanTransition({ visit: incoming({ status: 'pending_approval', planStage: 'bu' }), existing: pending, ...as('rep1', 'medical_rep') }).ok, false, 'forged stage advance refused');
const edit = validatePlanTransition({ visit: incoming({ status: 'pending_approval', planStage: 'dm', approvedBy: 'x', comment: 'hi' }), existing: pending, ...as('rep1', 'medical_rep') });
assert.deepStrictEqual([edit.overrides.status, edit.overrides.planStage, edit.overrides.approvedBy], ['pending_approval', 'dm', null]);

// Frontend wiring
const pr = read('js/plans-review.js');
assert.ok(pr.includes('isPlanOwner'), 'manager-owned plans in scope');
assert.ok(pr.includes('doubleWithUserIds = [currentUser.id]'), 'accompany replaces companions');
assert.ok(pr.includes('notifyPlanApprover'), 'next approver notified');
const nav = read('js/core-nav.js');
assert.ok(!nav.includes('v.approvals.dm'), 'badge no legacy approvals');
assert.ok(nav.includes('stageOf'), 'badge stage-aware');
assert.ok(read('js/core-helpers.js').includes('window.notifyPlanApprover'), 'approver notify helper');
assert.ok(read('backend/src/routes/state.js').includes('validatePlanTransition'), 'state route guard');
assert.ok(read('backend/src/routes/visits.js').includes('validatePlanTransition'), 'visits route guard');
console.log('plans review audit ok');
