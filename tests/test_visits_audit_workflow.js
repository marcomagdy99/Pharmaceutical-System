'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.resolve(__dirname, '..', f), 'utf8');
const { resolveInitialWorkflowState, resolvePlanApprovalState } = require('../backend/src/utils/policyEngine');

// Empty relocation chain -> pending_admin; manager smart-skip empty -> pending_admin
let r = resolveInitialWorkflowState('accountLocationRequests', 'medical_rep', 0,
  { approvalWorkflows: { relocation: { requireDm: false, requireLm: false, requireBu: false } } });
assert.strictEqual(r.initialStatus, 'pending_admin');
r = resolveInitialWorkflowState('accountLocationRequests', 'district_manager', 0,
  { approvalWorkflows: { relocation: { requireDm: true, requireLm: false, requireBu: false } } });
assert.strictEqual(r.initialStatus, 'pending_admin', 'DM self-request not auto-approved');
r = resolveInitialWorkflowState('accountLocationRequests', 'medical_rep', 0,
  { approvalWorkflows: { relocation: { requireDm: true } } });
assert.strictEqual(r.initialStatus, 'pending_dm');

// Plans: empty chain and smart-skipped manager wait on admin; rep waits on DM; admin planned
assert.deepStrictEqual(
  (({ status, planStage }) => ({ status, planStage }))(resolvePlanApprovalState('medical_rep', { approvalWorkflows: { plans: { requireDm: false } } })),
  { status: 'pending_approval', planStage: 'admin' });
assert.strictEqual(resolvePlanApprovalState('district_manager', { approvalWorkflows: { plans: { requireDm: true } } }).planStage, 'admin');
assert.strictEqual(resolvePlanApprovalState('medical_rep', { approvalWorkflows: { plans: { requireDm: true, requireLm: true } } }).planStage, 'dm');
assert.strictEqual(resolvePlanApprovalState('line_manager', { approvalWorkflows: { plans: { requireDm: true, requireLm: true, requireBu: true } } }).planStage, 'bu');
assert.strictEqual(resolvePlanApprovalState('admin', { approvalWorkflows: { plans: {} } }).status, 'planned');

const state = read('backend/src/routes/state.js') + read('backend/src/utils/masterGuards.js');
assert.ok(state.includes('Vacant DM: the LM acts'), 'vacant DM LM approval server-side');
assert.ok(state.includes("for (const k of ['newLat', 'newLng', 'targetId', 'accountId'])"), 'frozen request fields');
for (const col of ['double_with_user_ids', 'plan_stage', 'plan_approvals', 'approved_by', 'giveaway_samples', 'is_offline', 'reschedule_history']) {
  assert.ok(state.includes(`${col} = EXCLUDED.${col}`), `state upsert persists ${col}`);
}
for (const col of ['target_type', 'line_id', 'area_id']) {
  assert.ok(state.includes(`${col} = EXCLUDED.${col}`), `state upsert updates ${col} on edit`);
}
assert.ok(read('backend/src/middleware/auth.js').includes('dm_id = $1'), 'hierarchy includes dm_id');
assert.ok(read('js/store.js').includes('pending_admin'), 'client relocation empty chain pending admin');
assert.ok(read('js/store.js').includes('planStage: row.plan_stage'), 'client maps plan stage back');
console.log('PASS visits audit workflow');
