'use strict';
const assert = require('assert');
const { assertReplaceAllowed } = require('../backend/src/utils/salesPayload');

console.log('=== Fix 5 (H2): Empty Sales Replace Guard Tests ===');

// 1. Empty replace without allowEmpty -> blocked (409, EMPTY_REPLACE_BLOCKED)
const emptyNoFlag = assertReplaceAllowed([], { mode: 'replace', allowEmpty: false, role: 'admin' });
assert.strictEqual(emptyNoFlag.ok, false);
assert.strictEqual(emptyNoFlag.status, 409);
assert.strictEqual(emptyNoFlag.code, 'EMPTY_REPLACE_BLOCKED');

// 2. Empty replace with allowEmpty: true as non-admin -> blocked
const emptyNonAdmin = assertReplaceAllowed([], { mode: 'replace', allowEmpty: true, role: 'line_manager' });
assert.strictEqual(emptyNonAdmin.ok, false);
assert.strictEqual(emptyNonAdmin.status, 409);

// 3. Empty replace with allowEmpty: true as admin -> allowed
const emptyAdminAllowed = assertReplaceAllowed([], { mode: 'replace', allowEmpty: true, role: 'admin' });
assert.strictEqual(emptyAdminAllowed.ok, true);

// 4. Non-empty replace -> allowed
const nonEmpty = assertReplaceAllowed([{ id: 's1', month: '2026-12', value: 100 }], { mode: 'replace', allowEmpty: false, role: 'admin' });
assert.strictEqual(nonEmpty.ok, true);

console.log('test_sales_empty_replace.js PASSED');
