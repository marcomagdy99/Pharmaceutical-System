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

console.log('PASS: test_sales_payload_guard');
