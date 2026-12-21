'use strict';
const assert = require('assert');
const { assertStepAllowed, STEP_ROLE_MAP } = require('../backend/src/utils/workflowSteps');
const { restoreLockedMoneyFields } = require('../backend/src/utils/moneyLock');

console.log('=== Phase 2 Step 1: Expense & Service Transition Matrix Tests ===');

const ALL_ROLES = [
  'medical_rep',
  'district_manager',
  'line_manager',
  'business_unit',
  'product_manager',
  'hr',
  'admin'
];

// 1. Exhaustive tier-to-step matrix for expenses and services
for (const wfKey of ['expenses', 'services']) {
  const wfMap = STEP_ROLE_MAP[wfKey];
  assert.ok(wfMap, `STEP_ROLE_MAP.${wfKey} must exist`);
  for (const [prevStatus, allowedRoles] of Object.entries(wfMap)) {
    for (const role of ALL_ROLES) {
      const actor = { id: `u_${role}`, role };
      const res = assertStepAllowed(wfKey, prevStatus, 'approved', role, actor, {
        ownerId: 'u_owner_different',
        hasVacantDm: false
      });
      const expectedAllowed = role === 'admin' || allowedRoles.includes(role);
      assert.strictEqual(
        res.allowed,
        expectedAllowed,
        `${wfKey} ${prevStatus}->approved as ${role}: expected ${expectedAllowed}, got ${res.allowed} (${res.error || ''})`
      );
      if (!expectedAllowed) {
        assert.strictEqual(res.status, 403, `Denied transition must carry status 403`);
      }
    }
  }
}

// 2. Self-approval is always blocked for non-admin even when role matches the pending step
assert.strictEqual(
  assertStepAllowed('expenses', 'pending_dm', 'approved', 'district_manager', { id: 'u_dm' }, { ownerId: 'u_dm' }).allowed,
  false
);
assert.strictEqual(
  assertStepAllowed('services', 'pending_pm', 'approved', 'product_manager', { id: 'u_pm' }, { ownerId: 'u_pm' }).allowed,
  false
);

// 3. Disbursement is restricted to HR (non-owner) or admin from approved
assert.strictEqual(
  assertStepAllowed('expenses', 'approved', 'disbursed', 'hr', { id: 'u_hr' }, { ownerId: 'u_rep' }).allowed,
  true
);
assert.strictEqual(
  assertStepAllowed('expenses', 'approved', 'disbursed', 'business_unit', { id: 'u_bu' }, { ownerId: 'u_rep' }).allowed,
  false
);

// 4. Owner can cancel own pending item, cannot cancel another user's pending item
assert.strictEqual(
  assertStepAllowed('services', 'pending_dm', 'cancelled', 'medical_rep', { id: 'u_rep' }, { ownerId: 'u_rep' }).allowed,
  true
);
assert.strictEqual(
  assertStepAllowed('services', 'pending_dm', 'cancelled', 'medical_rep', { id: 'u_other' }, { ownerId: 'u_rep' }).allowed,
  false
);

// 5. Money fields are frozen once a claim leaves its initial pending stage (after first decision)
const prevExp = { id: 'e1', requesterId: 'u_rep', status: 'pending_lm', amount: 250, approvals: { dm: { status: 'approved' } } };
const nextExp = { id: 'e1', requesterId: 'u_rep', status: 'pending_lm', amount: 9999, approvals: { dm: { status: 'approved' } } };
assert.strictEqual(restoreLockedMoneyFields(prevExp, nextExp, 'medical_rep', 'u_rep'), true);
assert.strictEqual(nextExp.amount, 250, 'Locked expense amount must be restored');

const prevSrv = { id: 's1', requesterId: 'u_rep', status: 'pending_bu', cost: 1200, approvals: { lm: { status: 'approved' } } };
const nextSrv = { id: 's1', requesterId: 'u_rep', status: 'pending_bu', cost: 50000, approvals: { lm: { status: 'approved' } } };
assert.strictEqual(restoreLockedMoneyFields(prevSrv, nextSrv, 'medical_rep', 'u_rep'), true);
assert.strictEqual(nextSrv.cost, 1200, 'Locked service cost must be restored');

console.log('test_expense_service_transition_matrix.js PASSED');
