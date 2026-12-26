'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const AuthService = require('../js/auth-service');

console.log('=== Fix 18: Server Session Role Authority & Bundle Salt Removal Tests ===');

// 1. Server response with role: 'medical_rep' overrides cached session with role: 'admin'
const cachedTampered = {
  id: 'u_rep1',
  name: 'Rep One',
  email: 'rep1@test.com',
  role: 'admin',
  lineId: 'L99',
  lineIds: ['L99'],
  areaId: 'A99',
  areaIds: ['A99'],
  productIds: ['P99'],
  status: 'Active'
};

const serverMeResponse = {
  user: {
    id: 'u_rep1',
    name: 'Rep One',
    email: 'rep1@test.com',
    role: 'medical_rep',
    manager_id: 'u_dm1',
    line_id: 'L1',
    line_ids: ['L1'],
    area_id: 'A1',
    area_ids: ['A1'],
    product_ids: ['P1', 'P2'],
    status: 'Active'
  }
};

const merged = AuthService.mergeServerSession(cachedTampered, serverMeResponse);
assert.strictEqual(merged.role, 'medical_rep', 'Server role must override tampered cached admin role');
assert.strictEqual(merged.managerId, 'u_dm1');
assert.strictEqual(merged.lineId, 'L1');
assert.deepStrictEqual(merged.lineIds, ['L1']);
assert.strictEqual(merged.areaId, 'A1');
assert.deepStrictEqual(merged.areaIds, ['A1']);
assert.deepStrictEqual(merged.productIds, ['P1', 'P2']);
assert.strictEqual(merged.status, 'Active');

// 2. Verify top-of-file security boundary comment and removal of SESSION_SIGNATURE_SALT from client bundle
const authServiceSrc = fs.readFileSync(path.resolve(__dirname, '../js/auth-service.js'), 'utf8');
const appSrc = fs.readFileSync(path.resolve(__dirname, '../js/core-time.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-default-data.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-persistence.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-helpers.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-engines.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-nav.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-shell.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/app.js'), 'utf8');

assert.ok(
  authServiceSrc.startsWith('// Role checks here are UX. The security boundary is backend/src/routes/state.js.'),
  'js/auth-service.js must start with the UX vs server security boundary comment'
);
assert.strictEqual(authServiceSrc.includes('SESSION_SIGNATURE_SALT'), false, 'SESSION_SIGNATURE_SALT must be removed from auth-service.js');
assert.strictEqual(appSrc.includes('SESSION_SIGNATURE_SALT'), false, 'SESSION_SIGNATURE_SALT must be removed from app.js');

console.log('test_session_role.js PASSED');
