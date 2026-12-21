'use strict';
const assert = require('assert');
const { diffUserAuthRows } = require('../backend/src/utils/userAuthSync');

console.log('=== Fix C1: Self-Edit Name & Phone Identity Sync Tests ===');

const base = [
  { id: 'u_rep1', role: 'medical_rep', status: 'Active', managerId: 'u_dm1', name: 'Old Name', phone: '0100' },
  { id: 'u_rep2', role: 'medical_rep', status: 'Active', managerId: 'u_dm1', name: 'Other Rep', phone: '0200' }
];

// 1. Rep editing own name -> diff contains only name
const ownNameDiff = diffUserAuthRows(
  base,
  [{ ...base[0], name: 'New Name' }, base[1]],
  'medical_rep',
  'u_rep1'
);
assert.deepStrictEqual(ownNameDiff, [{ id: 'u_rep1', fields: { name: 'New Name' } }]);

// 2. Rep editing own role/status/managerId -> no diff
const ownPrivDiff = diffUserAuthRows(
  base,
  [{ ...base[0], role: 'admin', status: 'Inactive', managerId: null }, base[1]],
  'medical_rep',
  'u_rep1'
);
assert.deepStrictEqual(ownPrivDiff, []);

// 3. Rep editing another user's name -> no diff
const otherDiff = diffUserAuthRows(
  base,
  [base[0], { ...base[1], name: 'Hacked' }],
  'medical_rep',
  'u_rep1'
);
assert.deepStrictEqual(otherDiff, []);

// 4. Admin still gets full field set
const adminDiff = diffUserAuthRows(
  base,
  [{ ...base[0], name: 'Admin Edited', role: 'district_manager' }, base[1]],
  'admin',
  'u_admin'
);
assert.deepStrictEqual(adminDiff, [{ id: 'u_rep1', fields: { role: 'district_manager', name: 'Admin Edited' } }]);

console.log('test_user_auth_self_edit.js PASSED');
