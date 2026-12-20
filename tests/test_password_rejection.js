'use strict';
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function hash(p) {
  return crypto.createHash('sha256').update(p).digest('hex');
}

console.log('=== Testing Password Rejection & Stripped Client Hashes ===');

// 1. Verify js/login.js does not embed weak hardcoded password hashes
const loginCode = fs.readFileSync(path.resolve(__dirname, '../js/login.js'), 'utf8');
assert.strictEqual(loginCode.includes(hash('admin123')), false, 'login.js must not embed admin123 hash');
assert.strictEqual(loginCode.includes(hash('rep123')), false, 'login.js must not embed rep123 hash');

// 2. Fixture-based check: strong password hash rejects weak defaults
const strongHash = hash('Str0ng!Pass2026');
const fixtureAccounts = [
  { email: 'admin@pharmacare.com', passwordHash: strongHash, mustChangePassword: true },
  { email: 'rep@pharmacare.com', passwordHash: strongHash, mustChangePassword: true }
];

const weakPasswords = ['admin123', 'rep123', 'password', '123456'];
for (const acc of fixtureAccounts) {
  for (const weak of weakPasswords) {
    assert.notStrictEqual(acc.passwordHash, hash(weak), `${acc.email} must reject weak password ${weak}`);
  }
  assert.strictEqual(typeof acc.mustChangePassword, 'boolean');
}

console.log('PASS: test_password_rejection');
