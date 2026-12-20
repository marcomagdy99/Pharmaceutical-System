'use strict';
const assert = require('assert');
const { validateReceiptSignRequest } = require('../backend/src/utils/receiptPath');

console.log('=== Fix 12: Receipt Path Validation & Authorization Tests ===');

// 1. Valid path owned by caller -> allowed
const ownOk = validateReceiptSignRequest('receipts/u123/179000_abc.jpg', { id: 'u123', role: 'medical_rep' }, []);
assert.strictEqual(ownOk.ok, true);
assert.strictEqual(ownOk.ownerId, 'u123');

// 2. Valid path owned by subordinate -> allowed for manager
const subOk = validateReceiptSignRequest('receipts/u123/179000_abc.pdf', { id: 'u_dm1', role: 'district_manager' }, ['u123', 'u124']);
assert.strictEqual(subOk.ok, true);

// 3. Valid path -> allowed for admin and hr
assert.strictEqual(validateReceiptSignRequest('receipts/u123/abc.png', { id: 'u_adm', role: 'admin' }, []).ok, true);
assert.strictEqual(validateReceiptSignRequest('receipts/u123/abc.webp', { id: 'u_hr', role: 'hr' }, []).ok, true);

// 4. Rejects absolute URLs, protocol-relative URLs, path traversal, and missing owner
assert.strictEqual(validateReceiptSignRequest('https://x/y', { id: 'u_adm', role: 'admin' }, []).ok, false);
assert.strictEqual(validateReceiptSignRequest('//evil.example/receipts/u123/a.jpg', { id: 'u_adm', role: 'admin' }, []).ok, false);
assert.strictEqual(validateReceiptSignRequest('receipts/../x', { id: 'u_adm', role: 'admin' }, []).ok, false);
assert.strictEqual(validateReceiptSignRequest('receipts/u123/../secret.jpg', { id: 'u_adm', role: 'admin' }, []).ok, false);
assert.strictEqual(validateReceiptSignRequest('receipts/', { id: 'u_adm', role: 'admin' }, []).ok, false);
assert.strictEqual(validateReceiptSignRequest('other_bucket/u123/abc.jpg', { id: 'u_adm', role: 'admin' }, []).ok, false);

// 5. Rejects path whose owner is neither caller nor in caller's subtree (403)
const otherDenied = validateReceiptSignRequest('receipts/u999/abc.jpg', { id: 'u_dm1', role: 'district_manager' }, ['u123']);
assert.strictEqual(otherDenied.ok, false);
assert.strictEqual(otherDenied.status, 403);

// 6. Fix 27 (L5): Accepts owner ids containing `.` and `:` while still blocking `.` / `..` segments
const dottedOk = validateReceiptSignRequest('receipts/auth0:user.123/179000_doc.pdf', { id: 'auth0:user.123', role: 'medical_rep' }, []);
assert.strictEqual(dottedOk.ok, true);
assert.strictEqual(dottedOk.ownerId, 'auth0:user.123');
assert.strictEqual(validateReceiptSignRequest('receipts/./a.jpg', { id: '.', role: 'admin' }, []).ok, false);
assert.strictEqual(validateReceiptSignRequest('receipts/../a.jpg', { id: '..', role: 'admin' }, []).ok, false);

console.log('test_receipt_path.js PASSED');
