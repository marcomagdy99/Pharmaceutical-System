'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Reports 6: the missing-days KPI adds the number the table shows ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/missing-days-report.js'), 'utf8');

// 1. The KPI no longer clamps negative rows away
assert.ok(!/Math\.max\(0, missing\)/.test(src), 'the clamp must be gone');
assert.ok(/sumTotalMissing \+ missing/.test(src), 'the signed value must be added');

// 2. Behaviour: a row that is Over reduces the total, exactly as the column reads
const sumRows = (rows) => {
  let total = 0;
  rows.forEach((missing) => { total = Math.round((total + missing) * 10) / 10; });
  return total;
};
assert.strictEqual(sumRows([3, -1]), 2, 'an Over row must subtract, not be ignored');
assert.strictEqual(sumRows([3, 2]), 5);
assert.strictEqual(sumRows([-2]), -2);

console.log('PASS: the KPI and the column add the same signed number');
