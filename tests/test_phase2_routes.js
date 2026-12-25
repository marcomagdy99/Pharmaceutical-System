'use strict';
const assert = require('assert');

console.log('=== Phase 2 Step 3: Expenses & Services Decision Routes Tests ===');

const dbPath = require.resolve('../backend/src/config/db');
const authMwPath = require.resolve('../backend/src/middleware/auth');
const expRoutePath = require.resolve('../backend/src/routes/expenses');
const svcRoutePath = require.resolve('../backend/src/routes/services');

let mockExpRow = {
  id: 'exp_1', requester_id: 'u_rep1', line_id: 'l1', amount: 250,
  category: 'fuel', expense_date: '2026-12-01', status: 'pending_dm'
};
let mockShareRow = {
  id: 'sh_1', service_id: 'srv_1', line_id: 'l1', rep_id: 'u_rep1',
  share_percent: 50, share_amount: 500, status: 'pending_lm', approved_by: []
};

function makeClient() {
  return {
    query: async (sql, params = []) => {
      const s = String(sql);
      if (/BEGIN|COMMIT|ROLLBACK/i.test(s)) return { rows: [] };
      if (s.includes('SELECT * FROM expenses WHERE id')) return { rows: [mockExpRow] };
      if (s.includes('UPDATE expenses SET status')) {
        mockExpRow = { ...mockExpRow, status: params[0], rejection_reason: params[1] };
        return { rows: [mockExpRow] };
      }
      if (s.includes('SELECT * FROM service_shares WHERE service_id')) return { rows: [mockShareRow] };
      if (s.includes('UPDATE service_shares SET status')) {
        mockShareRow = { ...mockShareRow, status: params[0], approved_by: JSON.parse(params[1]) };
        return { rows: [mockShareRow] };
      }
      if (s.includes('FROM services s')) return { rows: [] };
      if (s.includes("key = 'master_data'")) return { rows: [{ payload: { expenses: [], services: [] } }] };
      return { rows: [] };
    },
    release() {}
  };
}

delete require.cache[expRoutePath];
delete require.cache[svcRoutePath];
require.cache[authMwPath] = {
  id: authMwPath,
  filename: authMwPath,
  loaded: true,
  exports: {
    requireAuth: (req, _res, next) => next(),
    normalizeRole: (r) => String(r || '').toLowerCase(),
    getSubordinateIds: async (mgrId) => (mgrId === 'u_dm1' || mgrId === 'u_lm1' ? ['u_rep1'] : [])
  }
};
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    query: async () => ({ rows: [] }),
    pool: { connect: async () => makeClient() }
  }
};

const expensesRouter = require('../backend/src/routes/expenses');
const servicesRouter = require('../backend/src/routes/services');

function getHandler(router, method, routePath) {
  const layer = router.stack.find((l) => l.route && l.route.path === routePath && l.route.methods[method]);
  assert.ok(layer, `${method.toUpperCase()} ${routePath} must exist`);
  return layer.route.stack[layer.route.stack.length - 1].handle;
}

function call(handler, req) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(c) { this.statusCode = c; return this; },
      json(b) { resolve({ status: this.statusCode, body: b }); }
    };
    handler(req, res);
  });
}

(async () => {
  const expDecision = getHandler(expensesRouter, 'post', '/:id/decision');
  const shDecision = getHandler(servicesRouter, 'post', '/:id/shares/:shareId/decision');

  // 1. Stale expectedStatus returns 409 STATUS_CONFLICT
  const conflict = await call(expDecision, {
    user: { id: 'u_dm1', role: 'district_manager' },
    params: { id: 'exp_1' },
    body: { decision: 'pending_lm', expectedStatus: 'pending_lm' }
  });
  assert.strictEqual(conflict.status, 409);
  assert.strictEqual(conflict.body.code, 'STATUS_CONFLICT');

  // 2. Wrong role (LM trying to decide pending_dm) returns 403
  const wrongRole = await call(expDecision, {
    user: { id: 'u_lm1', role: 'line_manager' },
    params: { id: 'exp_1' },
    body: { decision: 'approved', expectedStatus: 'pending_dm' }
  });
  assert.strictEqual(wrongRole.status, 403);

  // 3. Matching DM decision succeeds and advances status
  const okExp = await call(expDecision, {
    user: { id: 'u_dm1', role: 'district_manager', email: 'dm@t.com' },
    params: { id: 'exp_1' },
    body: { decision: 'pending_lm', expectedStatus: 'pending_dm' }
  });
  assert.strictEqual(okExp.status, 200);
  assert.strictEqual(okExp.body.expense.status, 'pending_lm');

  // 4. Share self-approval blocked (rep_id === actor.id)
  const selfSh = await call(shDecision, {
    user: { id: 'u_rep1', role: 'line_manager' },
    params: { id: 'srv_1', shareId: 'sh_1' },
    body: { decision: 'approved', expectedStatus: 'pending_lm' }
  });
  assert.strictEqual(selfSh.status, 403);

  // 5. LM trying to skip BU (pending_lm -> approved) on a share is refused (409)
  const skipSh = await call(shDecision, {
    user: { id: 'u_lm1', role: 'line_manager', email: 'lm@t.com' },
    params: { id: 'srv_1', shareId: 'sh_1' },
    body: { decision: 'approved', expectedStatus: 'pending_lm' }
  });
  assert.strictEqual(skipSh.status, 409);

  // 6. Valid LM share decision advances to pending_bu
  const okSh = await call(shDecision, {
    user: { id: 'u_lm1', role: 'line_manager', email: 'lm@t.com' },
    params: { id: 'srv_1', shareId: 'sh_1' },
    body: { decision: 'pending_bu', expectedStatus: 'pending_lm' }
  });
  assert.strictEqual(okSh.status, 200);
  assert.strictEqual(okSh.body.share.status, 'pending_bu');

  // 7. Out-of-hierarchy DM is refused (403)
  mockExpRow.status = 'pending_dm';
  const outsideDm = await call(expDecision, {
    user: { id: 'u_dm_other', role: 'district_manager', email: 'other@t.com' },
    params: { id: 'exp_1' },
    body: { decision: 'pending_lm', expectedStatus: 'pending_dm' }
  });
  assert.strictEqual(outsideDm.status, 403);

  console.log('test_phase2_routes.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
