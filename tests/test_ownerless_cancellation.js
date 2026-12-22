'use strict';
const assert = require('assert');
// L5 is behind APPROVAL_CHAIN_STRICT, which ships off: this test covers the rule as it
// will apply when the approval-workflow PR turns the flag on.
process.env.APPROVAL_CHAIN_STRICT = 'true';

const { assertStepAllowed } = require('../backend/src/utils/workflowSteps');

console.log('=== Review L5: a record with no known owner cannot be cancelled by anyone ===');

assert.strictEqual(assertStepAllowed('services', 'pending', 'cancelled', 'district_manager', { id: 'u_dm1' }, { ownerId: '' }).allowed, false);
assert.strictEqual(assertStepAllowed('services', 'pending', 'cancelled', 'line_manager', { id: 'u_lm1' }, { ownerId: '' }).allowed, false);
assert.strictEqual(assertStepAllowed('services', 'pending', 'cancelled', 'medical_rep', { id: 'u_rep1' }, { ownerId: 'u_rep1' }).allowed, true);
assert.strictEqual(assertStepAllowed('services', 'pending', 'cancelled', 'medical_rep', { id: 'u_rep2' }, { ownerId: 'u_rep1' }).allowed, false);
assert.strictEqual(assertStepAllowed('services', 'approved', 'cancelled', 'medical_rep', { id: 'u_rep1' }, { ownerId: 'u_rep1' }).allowed, false);

console.log('PASS: cancellation requires a known owner');
