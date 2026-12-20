const assert = require('assert');
const Module = require('module');
const path = require('path');

process.env.JWT_SECRET = 'test_secret_at_least_32_bytes_long_12345';
const jwt = require(path.resolve(__dirname, '../backend/node_modules/jsonwebtoken'));

let mockQueryImpl = async () => ({ rows: [] });
let mockClientQueryImpl = async () => ({ rows: [] });

const dbPath = path.resolve(__dirname, '../backend/src/config/db.js');
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    query: (...args) => mockQueryImpl(...args),
    writeAuditLog: async () => {},
    pool: {
      connect: async () => ({
        query: (...args) => mockClientQueryImpl(...args),
        release: () => {}
      })
    }
  }
};

const { requireAuth, requireRoles } = require(path.resolve(__dirname, '../backend/src/middleware/auth.js'));
const { validateVisitAgainstPolicies } = require(path.resolve(__dirname, '../backend/src/utils/policyEngine.js'));

function makeRes() {
  const res = { statusCode: 200, body: null };
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (b) => { res.body = b; return res; };
  return res;
}

(async () => {
  console.log('=== Backend Security & Policy Regression Tests ===');

  // 1. requireAuth enforces must_change_password on non-password endpoints
  const tok = jwt.sign({ sub: 'u1', role: 'medical_rep', tv: 0 }, process.env.JWT_SECRET, { algorithm: 'HS256' });
  mockQueryImpl = async () => ({
    rows: [{ id: 'u1', email: 'rep@test.com', role: 'Medical Rep', status: 'Active', must_change_password: true, token_version: 0 }]
  });

  const reqBlocked = { headers: { authorization: `Bearer ${tok}` }, originalUrl: '/api/visits' };
  const resBlocked = makeRes();
  let nextCalled = false;
  await requireAuth(reqBlocked, resBlocked, () => { nextCalled = true; });
  assert.strictEqual(nextCalled, false, 'must_change_password user must be blocked from /api/visits');
  assert.strictEqual(resBlocked.statusCode, 403);
  assert.strictEqual(resBlocked.body.mustChangePassword, true);

  // Allowed to reach /api/auth/password to complete forced reset
  const reqAllowed = { headers: { authorization: `Bearer ${tok}` }, originalUrl: '/api/auth/password' };
  const resAllowed = makeRes();
  await requireAuth(reqAllowed, resAllowed, () => { nextCalled = true; });
  assert.strictEqual(nextCalled, true, 'must_change_password user must be allowed to change password');

  // 2. requireRoles({}, empty options) still blocks general_manager writes
  const gmGuard = requireRoles(['admin', 'general_manager'], {});
  const gmRes = makeRes();
  let gmNext = false;
  gmGuard({ user: { id: 'gm1', role: 'GM' }, method: 'POST' }, gmRes, () => { gmNext = true; });
  assert.strictEqual(gmNext, false, 'GM write must be blocked even when options is {}');
  assert.strictEqual(gmRes.statusCode, 403);

  // 3. policyEngine rejects future completed visits & normalizes role aliases
  const futureDate = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  const futureRes = validateVisitAgainstPolicies({ status: 'completed', date: futureDate }, 'Rep', { pastVisitGraceDays: 2, gpsMaxDistanceMeters: 200 });
  assert.strictEqual(futureRes.ok, false, 'Completed visit >1 day in future must be rejected');

  console.log('ALL BACKEND SECURITY REGRESSION TESTS PASSED!');
})();
