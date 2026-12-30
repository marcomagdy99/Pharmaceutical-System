'use strict';
const assert = require('assert');
const { authorizeSalesWriteMode, filterSalesRowsForActor } = require('../backend/src/utils/salesPayload');

const rows = [
  { id: 'ds_1', month: '2026-12', value: 100, repId: 'rep_l1', lineId: 'line_1' },
  { id: 'ds_2', month: '2026-12', value: 200, repId: 'rep_l2', lineId: 'line_2' },
  { id: 'ds_3', month: '2026-12', value: 300, repId: 'rep_l1', lineId: 'line_2' }
];

// 1. Line manager keeps subtree rep on their line, drops other line's rep and cross-line row
const lmRes = filterSalesRowsForActor(
  rows,
  { id: 'lm_1', role: 'line_manager' },
  'line_manager',
  ['dm_1', 'rep_l1'],
  ['line_1']
);
assert.deepStrictEqual(lmRes.kept.map((r) => r.id), ['ds_1']);
assert.deepStrictEqual(lmRes.dropped.map((r) => r.id), ['ds_2', 'ds_3']);

// 2. Product manager keeps only rows matching their assigned lines
const pmRes = filterSalesRowsForActor(
  rows,
  { id: 'pm_1', role: 'product_manager' },
  'product_manager',
  [],
  ['line_1']
);
assert.deepStrictEqual(pmRes.kept.map((r) => r.id), ['ds_1']);
assert.deepStrictEqual(pmRes.dropped.map((r) => r.id), ['ds_2', 'ds_3']);

// 3. Admin keeps everything
const admRes = filterSalesRowsForActor(rows, { id: 'adm_1', role: 'admin' }, 'admin', [], []);
assert.strictEqual(admRes.kept.length, 3);
assert.strictEqual(admRes.dropped.length, 0);

// 4. Mode guard: 'upsert' by line_manager is rejected with 403, allowed for admin
const lmUpsert = authorizeSalesWriteMode('upsert', 'line_manager');
assert.strictEqual(lmUpsert.allowed, false);
assert.strictEqual(lmUpsert.status, 403);

const admUpsert = authorizeSalesWriteMode('upsert', 'admin');
assert.strictEqual(admUpsert.allowed, true);

console.log('PASS: test_sales_append_scope');

// 5. Distributors audit: append is admin-only like every sales write
['business_unit', 'line_manager', 'product_manager', 'district_manager', 'medical_rep', 'hr'].forEach((role) => {
  const res = authorizeSalesWriteMode('append', role);
  assert.strictEqual(res.allowed, false, role + ' append must be closed');
  assert.strictEqual(res.status, 403);
});
assert.strictEqual(authorizeSalesWriteMode('append', 'admin').allowed, true);
console.log('PASS: sales append admin-only');
