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

// 5. Valid single row & array of valid rows pass (including negative returns and numeric strings)
assert.strictEqual(isSyntheticSalesRow({ id: 'dsale_179000_1', month: '2026-12', value: 250 }), false);
assert.deepStrictEqual(assertSalesPayload([]), { ok: true });
assert.deepStrictEqual(
  assertSalesPayload([
    { id: 'dsale_179000_1', month: '2026-12', value: 250.5 },
    { id: 'dsale_179000_2', month: '2026-01', value: '-40' }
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
