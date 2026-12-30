'use strict';
const assert = require('assert');

console.log('=== Phase 3 Step 1: Users PATCH /me & PATCH /:id Route Tests ===');

const dbPath = require.resolve('../backend/src/config/db');
const authMwPath = require.resolve('../backend/src/middleware/auth');
const usersRoutePath = require.resolve('../backend/src/routes/users');

const dbUsers = {
  u_rep1: { id: 'u_rep1', name: 'Rep One', phone: '0100', role: 'medical_rep', status: 'Active', manager_id: 'u_dm1' },
  u_lm1: { id: 'u_lm1', name: 'LM One', phone: '0200', role: 'line_manager', status: 'Active', manager_id: 'u_bu1' }
};
let lastUpdateSql = '';
let lastUpdateParams = [];

delete require.cache[usersRoutePath];
require.cache[authMwPath] = {
  id: authMwPath,
  filename: authMwPath,
  loaded: true,
  exports: {
    requireAuth: (req, _res, next) => next(),
    requireRoles: () => (_req, _res, next) => next(),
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
      if (s.includes('FROM users WHERE id =')) {
        const u = dbUsers[params[0]];
        return { rows: u ? [u] : [] };
      }
      if (s.startsWith('UPDATE users SET')) {
        lastUpdateSql = s;
        lastUpdateParams = params;
        const id = params[params.length - 1];
        return { rows: [{ ...dbUsers[id], name: 'Updated' }] };
      }
      if (s.includes("key = 'master_data'")) {
        return { rows: [{ payload: { users: Object.values(dbUsers) } }] };
      }
      return { rows: [] };
    },
    writeAuditLog: async () => {}
  }
};

const usersRouter = require('../backend/src/routes/users');

function getHandler(method, routePath) {
  const layer = usersRouter.stack.find((l) => l.route && l.route.path === routePath && l.route.methods[method]);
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
  const patchMe = getHandler('patch', '/me');
  const patchId = getHandler('patch', '/:id');

  // Verify /me route is registered BEFORE /:id
  const meIdx = usersRouter.stack.findIndex((l) => l.route && l.route.path === '/me' && l.route.methods.patch);
  const idIdx = usersRouter.stack.findIndex((l) => l.route && l.route.path === '/:id' && l.route.methods.patch);
  assert.ok(meIdx >= 0 && meIdx < idIdx, 'PATCH /me must be registered before PATCH /:id');

  // 1. Name/Phone are Admin-only (Marco, 2026-12-30): a rep changing them is
  // refused; lang/photo self-edit still works and role/status are ignored.
  const meBlocked = await call(patchMe, {
    user: { id: 'u_rep1', role: 'medical_rep', email: 'rep@t.com' },
    body: { name: 'New Rep', phone: '0111' }
  });
  assert.strictEqual(meBlocked.status, 403, 'rep cannot change own name/phone');
  const meRes = await call(patchMe, {
    user: { id: 'u_rep1', role: 'medical_rep', email: 'rep@t.com' },
    body: { name: 'Rep One', phone: '0100', lang: 'ar', role: 'admin', status: 'Suspended' }
  });
  assert.strictEqual(meRes.status, 200, 'unchanged name/phone mirror plus lang is fine');
  assert.strictEqual(lastUpdateSql.includes('role ='), false, 'PATCH /me must never update role');
  assert.strictEqual(lastUpdateSql.includes('status ='), false, 'PATCH /me must never update status');
  assert.ok(!lastUpdateSql.includes('name =') && !lastUpdateSql.includes('phone ='), 'unchanged name/phone not rewritten');
  assert.ok(lastUpdateSql.includes('lang ='));

  // 2. HR blocked from changing status on line_manager (403)
  const hrLmBlock = await call(patchId, {
    user: { id: 'u_hr', role: 'hr' },
    params: { id: 'u_lm1' },
    body: { status: 'Inactive' }
  });
  assert.strictEqual(hrLmBlock.status, 403);

  // 3. HR cannot edit users at all (admin-only user management)
  const hrLmName = await call(patchId, {
    user: { id: 'u_hr', role: 'hr', email: 'hr@t.com' },
    params: { id: 'u_lm1' },
    body: { name: 'LM Renamed' }
  });
  assert.strictEqual(hrLmName.status, 403);

  // 4. HR cannot deactivate medical_rep either
  const hrRepStatus = await call(patchId, {
    user: { id: 'u_hr', role: 'hr', email: 'hr@t.com' },
    params: { id: 'u_rep1' },
    body: { status: 'Inactive' }
  });
  assert.strictEqual(hrRepStatus.status, 403);

  // 5. Rep cannot edit another user (403)
  const repOther = await call(patchId, {
    user: { id: 'u_rep1', role: 'medical_rep' },
    params: { id: 'u_lm1' },
    body: { name: 'Hacked' }
  });
  assert.strictEqual(repOther.status, 403);

  // 6. Admin can update role
  const admRole = await call(patchId, {
    user: { id: 'u_adm', role: 'admin', email: 'adm@t.com' },
    params: { id: 'u_rep1' },
    body: { role: 'district_manager' }
  });
  assert.strictEqual(admRole.status, 200);
  assert.ok(lastUpdateSql.includes('role ='));

  console.log('test_phase3_users_routes.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
