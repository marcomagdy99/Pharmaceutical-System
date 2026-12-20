'use strict';
const assert = require('assert');
const { resolveActorLineIds } = require('../backend/src/utils/actorLines');

console.log('=== Fix 12 (M2): Unified resolveActorLineIds Tests ===');

const payload = {
  productLines: [
    { id: 'L1', name: 'Cardio', lineManagerId: 'u_pm1' },
    { id: 'L2', name: 'Neuro', lineManagerId: 'u_other' }
  ],
  areas: [
    { id: 'A1', lineId: 'L3', dmId: 'u_dm1', repId: 'u_rep1' }
  ]
};

// PM linked only via productLines.lineManagerId gets L1
const pmUser = { id: 'u_pm1', role: 'product_manager', line_id: null, line_ids: [] };
const pmLines = resolveActorLineIds(pmUser, payload);
assert.deepStrictEqual(Array.from(pmLines), ['L1']);

// DM linked via areas.dmId + line_ids gets union
const dmUser = { id: 'u_dm1', role: 'district_manager', line_ids: ['L2'] };
const dmLines = resolveActorLineIds(dmUser, payload);
assert.deepStrictEqual(Array.from(dmLines).sort(), ['L2', 'L3']);

console.log('test_actor_lines.js PASSED');
