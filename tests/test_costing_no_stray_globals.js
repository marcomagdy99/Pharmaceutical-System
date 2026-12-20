'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Fix 4 (C4): Accounts Costing Report No Stray accountRows Globals Tests ===');

const src = fs.readFileSync(
  path.resolve(__dirname, '../js/accounts-costing-report.js'),
  'utf8'
);
const lines = src.split(/\r?\n/);
const declIdx = lines.findIndex((l) => /\blet\s+accountRows\s*=/.test(l));
assert.ok(declIdx > 0, 'let accountRows declaration must exist in accounts-costing-report.js');

for (let i = 0; i < declIdx; i++) {
  assert.strictEqual(
    /\baccountRows\b/.test(lines[i]),
    false,
    `Stray reference to accountRows found on line ${i + 1} before declaration on line ${declIdx + 1}: ${lines[i].trim()}`
  );
}

console.log('test_costing_no_stray_globals.js PASSED');
