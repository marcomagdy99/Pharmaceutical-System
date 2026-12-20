'use strict';
const assert = require('assert');
const { salesWritePlan } = require('../backend/src/utils/salesStore');

const p1 = salesWritePlan('replace', { isFinal: false, batchId: 'b_12345678', rowCount: 1500 });
assert.strictEqual(p1.useStaging, true);
assert.strictEqual(p1.swap, false);

const p2 = salesWritePlan('replace', { isFinal: true, batchId: 'b_12345678', rowCount: 400 });
assert.strictEqual(p2.useStaging, true);
assert.strictEqual(p2.swap, true);

const p3 = salesWritePlan('append', { isFinal: true, batchId: 'b_12345678', rowCount: 200 });
assert.strictEqual(p3.useStaging, false);
assert.strictEqual(p3.swap, false);

const p4 = salesWritePlan('replace', { isFinal: true, batchId: 'b_empty001', rowCount: 0 });
assert.strictEqual(p4.useStaging, false);
assert.strictEqual(p4.swap, true);

console.log('PASS: test_sales_write_plan');
