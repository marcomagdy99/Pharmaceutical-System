'use strict';
const assert = require('assert');
const { canReadChannel, canPostChannel } = require('../backend/src/utils/chatAccess');

console.log('=== Fix 8: Chat Channel Membership Tests ===');

const repLine1 = { id: 'u_rep1', role: 'medical_rep', managerId: 'u_dm7' };
const repLine1Ctx = { subordinateIds: [], lineIds: ['line1'] };

// Rep on line 1 reading & posting to group_line_2 -> denied
assert.strictEqual(canReadChannel('group_line_line2', repLine1, repLine1Ctx), false);
assert.strictEqual(canPostChannel('group_line_line2', repLine1, repLine1Ctx), false);

// Rep on line 1 reading & posting to group_line_1 -> allowed
assert.strictEqual(canReadChannel('group_line_line1', repLine1, repLine1Ctx), true);
assert.strictEqual(canPostChannel('group_line_line1', repLine1, repLine1Ctx), true);

// Reading group_announcements -> allowed; rep posting there -> denied; admin posting -> allowed
assert.strictEqual(canReadChannel('group_announcements', repLine1, repLine1Ctx), true);
assert.strictEqual(canPostChannel('group_announcements', repLine1, repLine1Ctx), false);
assert.strictEqual(canPostChannel('group_announcements', { id: 'u_adm', role: 'admin' }, {}), true);

// DM of team 7 reading group_district_u_dm7 -> allowed; another DM -> denied
const dm7 = { id: 'u_dm7', role: 'district_manager' };
const dm8 = { id: 'u_dm8', role: 'district_manager' };
assert.strictEqual(canReadChannel('group_district_u_dm7', dm7, { subordinateIds: ['u_rep1'], lineIds: ['line1'] }), true);
assert.strictEqual(canReadChannel('group_district_u_dm7', dm8, { subordinateIds: ['u_rep9'], lineIds: ['line2'] }), false);
assert.strictEqual(canReadChannel('group_district_u_dm7', repLine1, repLine1Ctx), true, 'Subordinate of DM7 allowed');

// LM on DM7's line reading group_district_u_dm7 -> allowed
const lmLine1 = { id: 'u_lm1', role: 'line_manager' };
assert.strictEqual(
  canReadChannel('group_district_u_dm7', lmLine1, {
    subordinateIds: ['u_dm7', 'u_rep1'],
    lineIds: ['line1'],
    dmLineMap: { u_dm7: ['line1'] }
  }),
  true
);

// direct_a_b for participant vs third user
assert.strictEqual(canReadChannel('direct_u_rep1_u_dm7', repLine1, repLine1Ctx), true);
assert.strictEqual(canReadChannel('direct_u_dm7_u_dm8', repLine1, repLine1Ctx), false);
assert.strictEqual(canPostChannel('direct_u_dm7_u_dm8', repLine1, repLine1Ctx), false);

// Unknown group_x -> denied for rep, allowed for admin
assert.strictEqual(canReadChannel('group_x', repLine1, repLine1Ctx), false);
assert.strictEqual(canPostChannel('group_x', repLine1, repLine1Ctx), false);
assert.strictEqual(canReadChannel('group_x', { id: 'u_adm', role: 'admin' }, {}), true);

console.log('test_chat_access.js PASSED');
