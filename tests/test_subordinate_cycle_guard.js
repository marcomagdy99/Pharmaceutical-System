'use strict';
const assert = require('assert');
const { loadRoute } = require('./support/masterRouteStub');

console.log('=== Review L3: the subordinate walk cannot loop forever ===');

(async () => {
  const route = loadRoute('expenses', { query: async () => ({ rows: [{ id: 'u_rep1' }], rowCount: 1 }) });
  const { getSubordinateIds } = require('../backend/src/middleware/auth');
  const ids = await getSubordinateIds('u_dm1');
  assert.deepStrictEqual(ids, ['u_rep1']);

  const call = route.queryCalls.find((c) => /WITH RECURSIVE/i.test(c.sql));
  assert.ok(call, 'the subordinate query must have run');
  assert.ok(/UNION\b(?!\s+ALL)/.test(call.sql), 'UNION ALL cannot terminate a manager_id cycle');
  assert.ok(!/UNION ALL/i.test(call.sql), 'UNION ALL must be gone');
  console.log('PASS: the recursive walk de-duplicates, so a cycle terminates');
})().catch((err) => { console.error(err); process.exit(1); });
