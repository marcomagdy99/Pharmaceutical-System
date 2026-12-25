'use strict';
const assert = require('assert');
const { assertStepAllowed, deriveEffectiveLeavePrevStatus } = require('../backend/src/utils/workflowSteps');

console.log('=== Fix 9: Workflow Approval Step Guard Tests ===');

// 1. LM approving pending_dm -> blocked
const lmOnPendingDm = assertStepAllowed('expenses', 'pending_dm', 'approved', 'line_manager', { id: 'u_lm' }, { ownerId: 'u_rep' });
assert.strictEqual(lmOnPendingDm.allowed, false);
assert.strictEqual(lmOnPendingDm.status, 403);
assert.ok(lmOnPendingDm.error.includes('line_manager cannot decide pending_dm on expenses'));

// 2. DM clearing pending_bu -> blocked
const dmOnPendingBu = assertStepAllowed('services', 'pending_bu', 'approved', 'district_manager', { id: 'u_dm' }, { ownerId: 'u_rep' });
assert.strictEqual(dmOnPendingBu.allowed, false);

// 3. DM approving pending_dm -> allowed
const dmOnPendingDm = assertStepAllowed('expenses', 'pending_dm', 'pending_lm', 'district_manager', { id: 'u_dm' }, { ownerId: 'u_rep' });
assert.strictEqual(dmOnPendingDm.allowed, true);
const dmDirectApprove = assertStepAllowed('expenses', 'pending_dm', 'approved', 'district_manager', { id: 'u_dm' }, { ownerId: 'u_rep' });
assert.strictEqual(dmDirectApprove.allowed, true);

// 4. HR approving pending_hr on an expense -> allowed; HR approving pending_dm -> blocked
assert.strictEqual(
  assertStepAllowed('expenses', 'pending_hr', 'approved', 'hr', { id: 'u_hr' }, { ownerId: 'u_rep' }).allowed,
  true
);
assert.strictEqual(
  assertStepAllowed('expenses', 'pending_dm', 'approved', 'hr', { id: 'u_hr' }, { ownerId: 'u_rep' }).allowed,
  false
);

// 5. Rep cancelling their own pending_dm -> allowed; non-owner cancelling -> blocked
assert.strictEqual(
  assertStepAllowed('expenses', 'pending_dm', 'cancelled', 'medical_rep', { id: 'u_rep' }, { ownerId: 'u_rep' }).allowed,
  true
);
assert.strictEqual(
  assertStepAllowed('expenses', 'pending_dm', 'cancelled', 'medical_rep', { id: 'u_other' }, { ownerId: 'u_rep' }).allowed,
  false
);

// 6. LM disbursing -> blocked; HR disbursing approved -> allowed; HR self-disbursing -> blocked
assert.strictEqual(
  assertStepAllowed('expenses', 'approved', 'disbursed', 'line_manager', { id: 'u_lm' }, { ownerId: 'u_rep' }).allowed,
  false
);
assert.strictEqual(
  assertStepAllowed('expenses', 'approved', 'disbursed', 'hr', { id: 'u_hr' }, { ownerId: 'u_rep' }).allowed,
  true
);
assert.strictEqual(
  assertStepAllowed('expenses', 'approved', 'disbursed', 'hr', { id: 'u_hr' }, { ownerId: 'u_hr' }).allowed,
  false
);

// 7. Leaves object-based approvals derivation (status: 'pending' with approvals.dm.status === 'pending')
const pendingDmLeave = {
  status: 'pending',
  approvals: { dm: { status: 'pending' }, lm: { status: 'pending' }, hr: { status: 'pending' } }
};
assert.strictEqual(
  assertStepAllowed('leaves', 'pending', 'rejected', 'line_manager', { id: 'u_lm' }, { ownerId: 'u_rep', prevItem: pendingDmLeave }).allowed,
  false,
  'LM cannot reject leave while DM stage is still pending'
);
assert.strictEqual(
  assertStepAllowed('leaves', 'pending', 'pending', 'district_manager', { id: 'u_dm' }, { ownerId: 'u_rep', prevItem: pendingDmLeave }).allowed,
  true,
  'DM can advance leave at DM stage'
);

// 8. Fix 26 (L4): deriveEffectiveLeavePrevStatus derives exact stage for rep cancel guard
assert.strictEqual(deriveEffectiveLeavePrevStatus(pendingDmLeave, 'pending'), 'pending_dm');
assert.strictEqual(
  deriveEffectiveLeavePrevStatus({
    status: 'pending',
    approvals: { dm: { status: 'approved' }, lm: { status: 'pending' }, hr: { status: 'pending' } }
  }, 'pending'),
  'pending_lm'
);
assert.strictEqual(
  deriveEffectiveLeavePrevStatus({
    status: 'approved',
    approvals: { dm: { status: 'approved' }, lm: { status: 'approved' }, hr: { status: 'approved' } }
  }, 'approved'),
  'approved'
);

// 9. With a stored chain, a step may only move to the immediate next step:
// DM cannot jump pending_dm -> approved skipping LM/BU.
const svcChain = ['dm', 'lm', 'bu'];
assert.strictEqual(
  assertStepAllowed('services', 'pending_dm', 'approved', 'district_manager', { id: 'u_dm' }, { ownerId: 'u_rep', chain: svcChain }).allowed,
  false,
  'DM skipping chain to approved blocked'
);
assert.strictEqual(
  assertStepAllowed('services', 'pending_dm', 'pending_lm', 'district_manager', { id: 'u_dm' }, { ownerId: 'u_rep', chain: svcChain }).allowed,
  true,
  'DM advancing to next step allowed'
);
assert.strictEqual(
  assertStepAllowed('services', 'pending_bu', 'approved', 'business_unit', { id: 'u_bu' }, { ownerId: 'u_rep', chain: svcChain }).allowed,
  true,
  'Last step may approve'
);
assert.strictEqual(
  assertStepAllowed('services', 'pending_lm', 'rejected', 'line_manager', { id: 'u_lm' }, { ownerId: 'u_rep', chain: svcChain }).allowed,
  true,
  'Rejection allowed at any step'
);

console.log('test_workflow_steps.js PASSED');
