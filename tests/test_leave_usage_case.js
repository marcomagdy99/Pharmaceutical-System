'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Fix 25 (L3): Case-Insensitive Approved Leave Usage Counting ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/leaves-core.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/leaves-hr.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/leaves.js'), 'utf8');

// Must not have strict case-sensitive `l.userId === user.id && l.status === "approved"`
assert.strictEqual(
  src.includes('l.userId === user.id && l.status === "approved"'),
  false,
  'leaves.js must not use case-sensitive l.status === "approved" when tallying leave usage'
);
assert.strictEqual(
  src.includes('l.userId === user.id && String(l.status || "").toLowerCase() === "approved"'),
  true,
  'leaves.js must normalize l.status with .toLowerCase() === "approved"'
);

// Verify the expression counts "approved", "Approved", and "APPROVED" identically
const sampleLeaves = [
  { userId: 'u1', status: 'approved', type: 'annual', days: 2 },
  { userId: 'u1', status: 'Approved', type: 'annual', days: 3 },
  { userId: 'u1', status: 'APPROVED', type: 'sick', days: 1 },
  { userId: 'u1', status: 'pending', type: 'annual', days: 5 }
];
let annual = 0;
let sick = 0;
sampleLeaves.forEach((l) => {
  if (l.userId === 'u1' && String(l.status || '').toLowerCase() === 'approved') {
    if (l.type === 'annual') annual += l.days;
    if (l.type === 'sick') sick += l.days;
  }
});
assert.strictEqual(annual, 5);
assert.strictEqual(sick, 1);

console.log('test_leave_usage_case.js PASSED');
