'use strict';
const assert = require('assert');
const { assertStepAllowed } = require('../backend/src/utils/workflowSteps');

console.log('=== Review L4: an admin cannot approve their own request ===');

const admin = { id: 'u_admin' };

assert.strictEqual(assertStepAllowed('expenses', 'pending_dm', 'approved', 'admin', admin, { ownerId: 'u_rep1' }).allowed, true);

const own = assertStepAllowed('expenses', 'pending_dm', 'approved', 'admin', admin, { ownerId: 'u_admin' });
assert.strictEqual(own.allowed, false);
assert.strictEqual(own.status, 403);

assert.strictEqual(assertStepAllowed('leaves', 'pending_hr', 'approved', 'admin', admin, { ownerId: 'u_admin' }).allowed, false);
assert.strictEqual(assertStepAllowed('expenses', 'pending_dm', 'approved', 'district_manager', { id: 'u_dm1' }, { ownerId: 'u_dm1' }).allowed, false);

console.log('PASS: self-approval is blocked for admins too');
