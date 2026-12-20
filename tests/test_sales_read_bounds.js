'use strict';
const assert = require('assert');
const path = require('path');
const { clampSalesReadLimit } = require('../backend/src/utils/salesStore');

console.log('=== Fix 9 (H5): Bounded Sales Reads & Month Cap Tests ===');

assert.strictEqual(clampSalesReadLimit(undefined), 20000);
assert.strictEqual(clampSalesReadLimit(null), 20000);
assert.strictEqual(clampSalesReadLimit(0), 20000);
assert.strictEqual(clampSalesReadLimit(-10), 20000);
assert.strictEqual(clampSalesReadLimit(90000), 50000);
assert.strictEqual(clampSalesReadLimit(500), 500);

// Verify POST /pharmacy-sales rejects > 24 monthKeys with 400
const dbPath = path.resolve(__dirname, '../backend/src/config/db.js');
const authPath = path.resolve(__dirname, '../backend/src/middleware/auth.js');
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: { query: async () => ({ rows: [] }), writeAuditLog: async () => {} }
};
require.cache[authPath] = {
  id: authPath,
  filename: authPath,
  loaded: true,
  exports: {
    requireAuth: (_req, _res, next) => next(),
    requireRoles: () => (_req, _res, next) => next(),
    normalizeRole: (r) => String(r || '').toLowerCase(),
    getSubordinateIds: async () => []
  }
};
delete require.cache[path.resolve(__dirname, '../backend/src/routes/reports.js')];
const reportsRouter = require('../backend/src/routes/reports.js');
const pharmLayer = reportsRouter.stack.find((l) => l.route && l.route.path === '/pharmacy-sales' && l.route.methods.post);
assert.ok(pharmLayer, 'POST /pharmacy-sales route must exist');
const handler = pharmLayer.route.stack[pharmLayer.route.stack.length - 1].handle;

(async () => {
  const twentyFiveMonths = Array.from({ length: 25 }, (_, i) => `2025-${String((i % 12) + 1).padStart(2, '0')}`);
  let status = 200;
  let body = null;
  await handler(
    { user: { id: 'u_admin', role: 'admin' }, body: { monthKeys: twentyFiveMonths } },
    { status(c) { status = c; return this; }, json(b) { body = b; return this; } }
  );
  assert.strictEqual(status, 400, `Expected 400 for 25 monthKeys, got ${status}: ${JSON.stringify(body)}`);
  console.log('test_sales_read_bounds.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
