'use strict';
const assert = require('assert');
const { diffUserAuthRows } = require('../backend/src/utils/userAuthSync');

console.log('=== Fix A1: HR Master Write Scope Guard Tests ===');

const base = [
  { id: 'u_lm', role: 'line_manager', status: 'Active', managerId: 'u_bu', name: 'LM One', phone: '111' },
  { id: 'u_rep', role: 'medical_rep', status: 'Active', managerId: 'u_dm', name: 'Rep One', phone: '222' },
  { id: 'u_gm', role: 'general_manager', status: 'Active', managerId: null, name: 'GM One', phone: '333' }
];

// 1. HR changing status and manager_id on a line_manager -> NO diff
const nextLm = [
  { ...base[0], status: 'Inactive', managerId: 'u_other' },
  base[1],
  base[2]
];
assert.deepStrictEqual(diffUserAuthRows(base, nextLm, 'hr'), [], 'HR must not sync status or manager_id on line_manager');

// 2. HR trying to demote line_manager to medical_rep in payload to edit status -> base role blocks it
const nextLmTrick = [
  { ...base[0], role: 'medical_rep', status: 'Inactive', managerId: 'u_other' },
  base[1],
  base[2]
];
assert.deepStrictEqual(diffUserAuthRows(base, nextLmTrick, 'hr'), [], 'Base role must block crafted HR role downgrade trick');

// 3. HR changing status on a medical_rep -> ALLOWED
const nextRep = [
  base[0],
  { ...base[1], status: 'Inactive' },
  base[2]
];
const repDiff = diffUserAuthRows(base, nextRep, 'hr');
assert.strictEqual(repDiff.length, 1);
assert.strictEqual(repDiff[0].id, 'u_rep');
assert.strictEqual(repDiff[0].fields.status, 'Inactive');

// 4. HR changing name and status on a general_manager -> diff limited to name/phone only
const nextGm = [
  base[0],
  base[1],
  { ...base[2], name: 'GM Updated', status: 'Inactive', phone: '999' }
];
const gmDiff = diffUserAuthRows(base, nextGm, 'hr');
assert.strictEqual(gmDiff.length, 1);
assert.strictEqual(gmDiff[0].id, 'u_gm');
assert.deepStrictEqual(gmDiff[0].fields, { name: 'GM Updated', phone: '999' });

// 5. Admin still gets every field for every target
const adminDiff = diffUserAuthRows(base, nextLm, 'admin');
assert.strictEqual(adminDiff.length, 1);
assert.strictEqual(adminDiff[0].id, 'u_lm');
assert.strictEqual(adminDiff[0].fields.status, 'Inactive');
assert.strictEqual(adminDiff[0].fields.manager_id, 'u_other');

console.log('test_hr_master_scope.js PASSED');
