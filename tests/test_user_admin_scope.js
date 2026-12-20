'use strict';
const assert = require('assert');
const path = require('path');
const { HR_MANAGED_ROLES, canAdministerUser } = require('../backend/src/utils/userAdmin');

console.log('=== Fix 3 (C3): HR User Administration Scope Tests ===');

assert.strictEqual(HR_MANAGED_ROLES.has('medical_rep'), true);
assert.strictEqual(HR_MANAGED_ROLES.has('district_manager'), true);

// Pure matrix
assert.strictEqual(canAdministerUser('hr', 'medical_rep'), true);
assert.strictEqual(canAdministerUser('hr', 'district_manager'), true);
assert.strictEqual(canAdministerUser('hr', 'line_manager'), false);
assert.strictEqual(canAdministerUser('hr', 'business_unit'), false);
assert.strictEqual(canAdministerUser('hr', 'product_manager'), false);
assert.strictEqual(canAdministerUser('hr', 'general_manager'), false);
assert.strictEqual(canAdministerUser('hr', 'admin'), false);
assert.strictEqual(canAdministerUser('hr', 'hr'), false);

for (const r of ['medical_rep', 'district_manager', 'line_manager', 'business_unit', 'product_manager', 'general_manager', 'hr', 'admin']) {
  assert.strictEqual(canAdministerUser('admin', r), true, `admin must be able to administer ${r}`);
}
assert.strictEqual(canAdministerUser('business_unit', 'medical_rep'), false);

// Route-level assertion: HR trying PUT /:id/password on a line_manager returns 403 and issues no UPDATE
const dbPath = path.resolve(__dirname, '../backend/src/config/db.js');
const authPath = path.resolve(__dirname, '../backend/src/middleware/auth.js');
const queries = [];

require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    query: async (sql, params) => {
      queries.push({ sql, params });
      if (/SELECT id, email, name, role FROM users/i.test(sql)) {
        return { rows: [{ id: 'u_lm1', email: 'lm1@test.com', name: 'LM One', role: 'line_manager' }] };
      }
      return { rows: [] };
    },
    writeAuditLog: async () => {}
  }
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

delete require.cache[path.resolve(__dirname, '../backend/src/routes/users.js')];
const usersRouter = require('../backend/src/routes/users.js');
const pwdLayer = usersRouter.stack.find((l) => l.route && l.route.path === '/:id/password' && l.route.methods.put);
assert.ok(pwdLayer, 'PUT /:id/password route must exist');
const handler = pwdLayer.route.stack[pwdLayer.route.stack.length - 1].handle;

(async () => {
  let statusCode = 200;
  let body = null;
  const res = {
    status(c) { statusCode = c; return this; },
    json(b) { body = b; return this; }
  };
  await handler(
    {
      params: { id: 'u_lm1' },
      user: { id: 'u_hr1', email: 'hr@test.com', role: 'hr' },
      body: { password: 'NewPassword123' },
      ip: '127.0.0.1'
    },
    res
  );

  assert.strictEqual(statusCode, 403, `Expected 403, got ${statusCode}: ${JSON.stringify(body)}`);
  const updates = queries.filter((q) => /UPDATE users/i.test(q.sql));
  assert.strictEqual(updates.length, 0, 'Refused HR password change must not execute UPDATE users');
  console.log('test_user_admin_scope.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
