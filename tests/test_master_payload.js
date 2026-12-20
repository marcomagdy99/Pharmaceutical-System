'use strict';
const assert = require('assert');
const { PROTECTED_KEYS, assertCompleteMasterPayload, checkPrecondition } = require('../backend/src/utils/masterPayload');

function makeCompletePayload() {
  const p = {};
  for (const k of PROTECTED_KEYS) p[k] = [];
  return p;
}

// 1. Complete payload passes; dropping visits or distributorSales is not a failure
const full = makeCompletePayload();
assert.deepStrictEqual(assertCompleteMasterPayload(full), { ok: true, missing: [] });

// 2. Dropping a protected key fails and names it
const noExpenses = makeCompletePayload();
delete noExpenses.expenses;
const resNoExp = assertCompleteMasterPayload(noExpenses);
assert.strictEqual(resNoExp.ok, false);
assert.deepStrictEqual(resNoExp.missing, ['expenses']);

// 3. Precondition checks
const ts = '2026-12-20T10:00:00.250Z';
assert.strictEqual(checkPrecondition(ts, ts, 'medical_rep').ok, true);
assert.strictEqual(checkPrecondition(ts, '2026-12-20T10:00:00Z', 'medical_rep').ok, true);

const stale = checkPrecondition(ts, '2026-12-20T09:59:55.000Z', 'medical_rep');
assert.strictEqual(stale.ok, false);
assert.strictEqual(stale.status, 409);
assert.strictEqual(stale.updatedAt, ts);

const missingNonAdmin = checkPrecondition(ts, undefined, 'line_manager');
assert.strictEqual(missingNonAdmin.ok, false);
assert.strictEqual(missingNonAdmin.status, 428);

const missingAdmin = checkPrecondition(ts, undefined, 'admin');
assert.strictEqual(missingAdmin.ok, true);

console.log('PASS: test_master_payload');
