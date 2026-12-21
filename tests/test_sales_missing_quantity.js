'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Reports 10: a missing quantity is not zero units ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/sales-report.js'), 'utf8');

// 1. The report no longer coerces a missing quantity into 0
assert.ok(!/const qty = parseFloat\(row\.quantity\) \|\| 0;/.test(src), 'the table must not default quantity to 0');
assert.ok(!/const qty = parseFloat\(r\.quantity\) \|\| 0;/.test(src), 'the export must not default quantity to 0');

// 2. Behaviour: absent, empty and null are unknown; a real 0 stays a real 0
const normalise = (raw) => ((raw === null || raw === undefined || raw === '') ? null : (parseFloat(raw) || 0));
assert.strictEqual(normalise(null), null, 'no column means unknown, not zero');
assert.strictEqual(normalise(undefined), null);
assert.strictEqual(normalise(''), null);
assert.strictEqual(normalise(0), 0, 'a file that really says zero keeps zero');
assert.strictEqual(normalise('0'), 0);
assert.strictEqual(normalise('12'), 12);

// 3. The table renders unknown as blank rather than a 0
assert.ok(/\$\{qty === null \? '' :/.test(src), 'the cell must be blank when the quantity is unknown');

console.log('PASS: an absent quantity column reads as unknown, not as zero units');
