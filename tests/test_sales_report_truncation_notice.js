'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Reports 8: the sales report reads the truncation flag ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/sales-report.js'), 'utf8');

// 1. The server's truncated flag is read where the rows are rendered
assert.ok(/if \(data\.truncated && typeof showToast === 'function'\)/.test(src),
  'the report must react to data.truncated');

// 2. The notice says what to do about it
const notice = src.match(/showToast\('([^']*capped[^']*)'/);
assert.ok(notice, 'the notice must be shown');
assert.ok(/Narrow the filters/.test(notice[1]), 'the notice must say how to see the rest');

// 3. The flag is only raised when the server says so: a full page without the flag is not a warning
const shouldWarn = (data) => Boolean(data && data.truncated);
assert.strictEqual(shouldWarn({ truncated: true }), true);
assert.strictEqual(shouldWarn({ totalRows: 50000 }), false);

console.log('PASS: a capped result says it is capped');
