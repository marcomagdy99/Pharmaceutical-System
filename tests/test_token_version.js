'use strict';
const assert = require('assert');
const jwt = require('../backend/node_modules/jsonwebtoken');

console.log('=== Fix 17 (M7): Token Version Revocation Tests ===');

const SECRET = 'test-secret-for-token-version-check';
process.env.JWT_SECRET = SECRET;
const dbPath = require.resolve('../backend/src/config/db');
const authMwPath = require.resolve('../backend/src/middleware/auth');

let mockDbRow = {
  id: 'u_rep1',
  username: 'rep1',
  name: 'Rep One',
  email: 'rep1@test.com',
  role: 'medical_rep',
  status: 'active',
  line_id: 'l1',
  line_ids: ['l1'],
  area_id: 'a1',
  area_ids: ['a1'],
  manager_id: 'u_dm1',
  product_ids: [],
  token_version: 0
};

// Stub db before requiring auth middleware
delete require.cache[authMwPath];
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    query: async (sql) => (/ALTER TABLE/i.test(sql) ? { rows: [] } : { rows: mockDbRow ? [mockDbRow] : [] })
  }
};

const { requireAuth } = require('../backend/src/middleware/auth');

function makeRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; }
  };
  return res;
}

(async () => {
  const tokenV0 = jwt.sign({ sub: 'u_rep1', role: 'medical_rep', tv: 0 }, SECRET);

  // 1. Matching token_version (0 === 0) passes
  mockDbRow.token_version = 0;
  let nextCalled = false;
  const req1 = { headers: { authorization: `Bearer ${tokenV0}` } };
  const res1 = makeRes();
  await requireAuth(req1, res1, () => { nextCalled = true; });
  assert.strictEqual(nextCalled, true, 'Matching tv must call next()');
  assert.strictEqual(req1.user.id, 'u_rep1');

  // 2. Bumped token_version in DB (1 !== 0) rejects with 401
  mockDbRow.token_version = 1;
  nextCalled = false;
  const req2 = { headers: { authorization: `Bearer ${tokenV0}` } };
  const res2 = makeRes();
  await requireAuth(req2, res2, () => { nextCalled = true; });
  assert.strictEqual(nextCalled, false, 'Mismatched tv must not call next()');
  assert.strictEqual(res2.statusCode, 401, 'Mismatched tv must return 401');

  // 3. Token missing tv claim rejects with 401
  const tokenNoTv = jwt.sign({ sub: 'u_rep1', role: 'medical_rep' }, SECRET);
  mockDbRow.token_version = 0;
  nextCalled = false;
  const req3 = { headers: { authorization: `Bearer ${tokenNoTv}` } };
  const res3 = makeRes();
  await requireAuth(req3, res3, () => { nextCalled = true; });
  assert.strictEqual(nextCalled, false, 'Token missing tv claim must not call next()');
  assert.strictEqual(res3.statusCode, 401, 'Token missing tv claim must return 401');

  console.log('test_token_version.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
