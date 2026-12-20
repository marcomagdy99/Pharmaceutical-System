'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { summarizeVisitWrite, visitUpsertOutcome } = require('../backend/src/utils/visitWrite');

console.log('=== Fix 16: Visit Duplicate Summary & Reset Token Ordering Tests ===');

// 1. summarizeVisitWrite on fresh insert -> 201 { data: row }
const row = { id: 'v_101', rep_id: 'u_rep1', status: 'completed' };
assert.deepStrictEqual(summarizeVisitWrite(row, null), {
  status: 201,
  body: { data: row }
});

// 2. summarizeVisitWrite on duplicate conflict -> 200 { data: existingRow, duplicate: true }
assert.deepStrictEqual(summarizeVisitWrite(null, row), {
  status: 200,
  body: { data: row, duplicate: true }
});

// 3. Source-order check in backend/src/routes/users.js:
// INSERT INTO password_reset_tokens must appear BEFORE api.resend.com fetch
const usersRouteSrc = fs.readFileSync(
  path.resolve(__dirname, '../backend/src/routes/users.js'),
  'utf8'
);
const insertIdx = usersRouteSrc.indexOf('INSERT INTO password_reset_tokens');
const resendIdx = usersRouteSrc.indexOf('api.resend.com');
assert.ok(insertIdx !== -1, 'INSERT INTO password_reset_tokens must exist in users.js');
assert.ok(resendIdx !== -1, 'api.resend.com fetch must exist in users.js');
assert.ok(
  insertIdx < resendIdx,
  `Expected INSERT INTO password_reset_tokens (${insertIdx}) before api.resend.com (${resendIdx})`
);

// 4. Verify medical_rep GET /visits includes joint visits (OR double_with_user_id = $1)
const visitsRouteSrc = fs.readFileSync(
  path.resolve(__dirname, '../backend/src/routes/visits.js'),
  'utf8'
);
assert.ok(
  visitsRouteSrc.includes('WHERE rep_id = $1 OR double_with_user_id = $1'),
  'medical_rep GET /visits must include OR double_with_user_id = $1'
);

// 5. Fix 11 (M1): visitUpsertOutcome returns 409 when non-admin upsert matched 0 rows
const mismatch = visitUpsertOutcome(0);
assert.strictEqual(mismatch.ok, false);
assert.strictEqual(mismatch.status, 409);
assert.strictEqual(mismatch.body.code, 'VISIT_REP_MISMATCH');
assert.strictEqual(visitUpsertOutcome(1).ok, true);

console.log('test_visit_write.js PASSED');
