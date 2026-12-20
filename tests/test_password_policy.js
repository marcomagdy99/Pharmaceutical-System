'use strict';
const assert = require('assert');
const { isStrongPassword } = require('../backend/src/utils/userInvite');

console.log('=== Fix 16 (M6): Unified Strong Password Policy Tests ===');

assert.strictEqual(isStrongPassword('Abc12345'), true);
assert.strictEqual(isStrongPassword('p@ssword9'), true);
assert.strictEqual(isStrongPassword('Ab1234'), false, '6-char password must be rejected');
assert.strictEqual(isStrongPassword('abcdefghij'), false, 'letters-only password must be rejected');
assert.strictEqual(isStrongPassword('1234567890'), false, 'digits-only password must be rejected');
assert.strictEqual(isStrongPassword(''), false);
assert.strictEqual(isStrongPassword(null), false);
assert.strictEqual(isStrongPassword('A1' + 'x'.repeat(75)), false, '>72 bytes must be rejected');

console.log('test_password_policy.js PASSED');
