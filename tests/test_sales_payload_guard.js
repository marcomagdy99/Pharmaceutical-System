'use strict';
const assert = require('assert');
const { isSyntheticSalesRow, assertSalesPayload } = require('../backend/src/utils/salesPayload');

// 1. Synthetic sum_N rows rejected with reason naming the id
assert.strictEqual(isSyntheticSalesRow({ id: 'sum_0', month: '2026-12', value: 100 }), true);
const rSum = assertSalesPayload([{ id: 'sum_0', month: '2026-12', value: 100 }]);
assert.strictEqual(rSum.ok, false);
assert.ok(rSum.reason && rSum.reason.includes('sum_0'), 'Reason must name sum_0');

// 2. Row with no id rejected
assert.strictEqual(isSyntheticSalesRow({ month: '2026-12', value: 100 }), true);
const rNoId = assertSalesPayload([{ month: '2026-12', value: 100 }]);
assert.strictEqual(rNoId.ok, false);

// 3. Invalid month "2026-13" rejected
const rBadMonth = assertSalesPayload([{ id: 'dsale_1', month: '2026-13', value: 100 }]);
assert.strictEqual(rBadMonth.ok, false);

// 4. Non-finite value "abc" rejected
const rBadVal = assertSalesPayload([{ id: 'dsale_1', month: '2026-12', value: 'abc' }]);
assert.strictEqual(rBadVal.ok, false);

// 5. Valid rows pass; numeric strings are rejected, never coerced
assert.strictEqual(isSyntheticSalesRow({ id: 'dsale_179000_1', month: '2026-12', value: 250 }), false);
assert.deepStrictEqual(assertSalesPayload([]), { ok: true });
assert.deepStrictEqual(
  assertSalesPayload([
    { id: 'dsale_179000_1', month: '2026-12', value: 250.5 },
    { id: 'dsale_179000_2', month: '2026-01', value: -40, quantity: null }
  ]),
  { ok: true }
);

// 6. Fix 21 (M11): Row with only `date: '2026-12-05'` (no `month`) passes
assert.deepStrictEqual(
  assertSalesPayload([{ id: 'dsale_179000_3', date: '2026-12-05', value: 120 }]),
  { ok: true }
);

// 7. Fix 21 (M11): Row with invalid month includes its 0-based row index in reason
const rIndexed = assertSalesPayload([
  { id: 'dsale_ok', month: '2026-12', value: 10 },
  { id: 'dsale_bad', month: '2026-13', value: 20 }
]);
assert.strictEqual(rIndexed.ok, false);
assert.ok(rIndexed.reason && rIndexed.reason.includes('Row 1'), `Expected Row 1 in reason, got: ${rIndexed.reason}`);

console.log('PASS: test_sales_payload_guard');

// 8. Distributors audit: strict server validation, reject not coerce
const badRows = [
  { id: 'x1', month: '2026-12', value: '100' },
  { id: 'x2', month: '2026-12', value: 100, quantity: '5' },
  { id: 'x3', month: '2026-12', value: 100, quantity: Infinity },
  { id: 'x4', month: '2026-12', value: 100, salesType: 'tender' },
  { id: 'x5', month: '2026-12', value: 100, splitPercent: 101 },
  { id: 'x6', month: '2026-12', value: 100, bulkWeight: -1 },
  { id: 'x7', month: '2026-02', date: '2026-02-30', value: 100 },
  { id: 'x8', month: '2026-12', date: '2026-11-05', value: 100 },
  { id: 'x9', month: '1999-12', value: 100 },
  { id: 'x10', month: '2026-12', value: 100000000000000 },
  { id: 'x11', month: '2026-12', value: 10.123 },
];
badRows.forEach((r) => assert.strictEqual(assertSalesPayload([r]).ok, false, JSON.stringify(r)));
assert.deepStrictEqual(
  assertSalesPayload([{ id: 'ok1', month: '2026-12', date: '2026-12-05', value: -40.5, quantity: null, salesType: 'bulk', bulkWeight: 25, splitPercent: 50 }]),
  { ok: true });
console.log('PASS: strict sales payload validation');
