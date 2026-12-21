'use strict';
const assert = require('assert');

console.log('=== Phase 1 Step 6: DELETE /api/sales/batch/:batchId Tests ===');

let lastDeletedBatch = null;
const dbPath = require.resolve('../backend/src/config/db');
const authMwPath = require.resolve('../backend/src/middleware/auth');
const salesRoutePath = require.resolve('../backend/src/routes/sales');

delete require.cache[salesRoutePath];
require.cache[authMwPath] = {
  id: authMwPath,
  filename: authMwPath,
  loaded: true,
  exports: {
    requireAuth: (req, _res, next) => next(),
    requireRoles: (allowed) => (req, res, next) => {
      const r = String((req.user && req.user.role) || '').toLowerCase();
      if (!allowed.includes(r)) return res.status(403).json({ error: 'Forbidden' });
      next();
    },
    normalizeRole: (r) => String(r || '').toLowerCase(),
    getSubordinateIds: async () => []
  }
};
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    query: async (sql, params = []) => {
      const s = String(sql);
      if (s.includes('DELETE FROM distributor_sales_records WHERE batch_id')) {
        lastDeletedBatch = params[0];
        return { rows: [], rowCount: 42 };
      }
      if (s.includes('SELECT COUNT(*)')) return { rows: [{ cnt: 53302 }] };
      if (s.includes('INSERT INTO app_state')) return { rows: [{ updated_at: '2026-12-21T14:30:00.000Z' }] };
      return { rows: [] };
    },
    pool: { connect: async () => ({ query: async () => ({ rows: [] }), release() {} }) }
  }
};

const salesRouter = require('../backend/src/routes/sales');
const layer = salesRouter.stack.find((l) => l.route && l.route.path === '/batch/:batchId' && l.route.methods.delete);
assert.ok(layer, 'DELETE /batch/:batchId route must exist');
const stack = layer.route.stack.map((s) => s.handle);

function runChain(req) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(c) { this.statusCode = c; return this; },
      json(b) { resolve({ status: this.statusCode, body: b }); }
    };
    let i = 0;
    const next = () => {
      const fn = stack[i++];
      if (fn) fn(req, res, next);
    };
    next();
  });
}

(async () => {
  // 1. Non-admin gets 403
  const lmRes = await runChain({ user: { id: 'u_lm', role: 'line_manager' }, params: { batchId: 'batch_12345' } });
  assert.strictEqual(lmRes.status, 403);

  // 2. Invalid batchId gets 400
  const badRes = await runChain({ user: { id: 'u_adm', role: 'admin' }, params: { batchId: 'bad!' } });
  assert.strictEqual(badRes.status, 400);

  // 3. Valid admin delete clears batch and updates meta count
  const okRes = await runChain({ user: { id: 'u_adm', role: 'admin', email: 'a@t.com' }, params: { batchId: 'batch_12345' } });
  assert.strictEqual(okRes.status, 200);
  assert.strictEqual(lastDeletedBatch, 'batch_12345');
  assert.strictEqual(okRes.body.deleted, 42);
  assert.strictEqual(okRes.body.rowCount, 53302);

  console.log('test_sales_delete_batch.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
