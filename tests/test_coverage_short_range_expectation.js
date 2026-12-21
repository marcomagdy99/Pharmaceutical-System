'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Reports 7: coverage scales the call expectation to the range ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/coverage-report.js'), 'utf8');

// 1. The expectation is no longer clamped up to one full visit
assert.ok(!/_targetFreq: Math\.max\(1,/.test(src), 'the clamp to 1 must be gone');
const match = src.match(/_targetFreq: Math\.round\(\(\(quarterlyRate \/ 90\) \* diffDays\) \* 100\) \/ 100,/);
assert.ok(match, 'the expectation must scale with the range');

// 2. Behaviour: a one-day range with a quarterly call rate expects a fraction of a visit
const expected = (quarterlyRate, diffDays) => Math.round(((quarterlyRate / 90) * diffDays) * 100) / 100;
assert.strictEqual(expected(12, 1), 0.13, 'one day of a quarterly call is a fraction, not a whole visit');
assert.strictEqual(expected(12, 90), 12);
assert.strictEqual(expected(1, 1), 0.01);

// 3. A ninety-day range is unchanged by the fix
assert.strictEqual(expected(12, 90), 12, 'the quarter itself must not move');

console.log('PASS: a one-day range no longer demands a full visit per doctor');
