'use strict';
const assert = require('assert');
const path = require('path');
const { diffUserAuthRows } = require('../backend/src/utils/userAuthSync');

console.log('=== Fix 1 (C1): Users Table Authority Sync Tests ===');

const baseUsers = [
  { id: 'u1', name: 'Rep One', role: 'medical_rep', managerId: 'dm1', lineId: 'L1', lineIds: ['L1'], areaId: 'A1', areaIds: ['A1'], productIds: [], status: 'Active', phone: '0101', leaveBalance: { annual: 21 } },
  { id: 'u2', name: 'DM One', role: 'district_manager', managerId: 'lm1', lineId: 'L1', lineIds: ['L1'], areaId: null, areaIds: [], productIds: [], status: 'Active', phone: '0102', leaveBalance: { annual: 21 } }
];

// 1. Admin changes role and manager_id -> one row with both fields
const adminNext = [
  { ...baseUsers[0], role: 'district_manager', managerId: 'lm1' },
  { ...baseUsers[1] }
];
const adminDiffs = diffUserAuthRows(baseUsers, adminNext, 'admin');
assert.strictEqual(adminDiffs.length, 1);
assert.strictEqual(adminDiffs[0].id, 'u1');
assert.strictEqual(adminDiffs[0].fields.role, 'district_manager');
assert.strictEqual(adminDiffs[0].fields.manager_id, 'lm1');

// 2. HR changes role -> no row; HR changes manager_id -> produces row without role
const hrRoleOnly = [{ ...baseUsers[0], role: 'business_unit' }, { ...baseUsers[1] }];
assert.deepStrictEqual(diffUserAuthRows(baseUsers, hrRoleOnly, 'hr'), []);

const hrMgrChange = [{ ...baseUsers[0], role: 'business_unit', managerId: 'dm2' }, { ...baseUsers[1] }];
const hrDiffs = diffUserAuthRows(baseUsers, hrMgrChange, 'hr');
assert.strictEqual(hrDiffs.length, 1);
assert.strictEqual(hrDiffs[0].fields.manager_id, 'dm2');
assert.strictEqual(hrDiffs[0].fields.role, undefined, 'HR must not sync role changes');

// 3. Rep change -> []
assert.deepStrictEqual(diffUserAuthRows(baseUsers, adminNext, 'medical_rep'), []);

// 4. Unchanged users -> []
assert.deepStrictEqual(diffUserAuthRows(baseUsers, baseUsers.map((u) => ({ ...u })), 'admin'), []);

// 5. Route-level PUT /master with stubbed pool issues UPDATE users with new manager_id
const dbPath = path.resolve(__dirname, '../backend/src/config/db.js');
const authPath = path.resolve(__dirname, '../backend/src/middleware/auth.js');
const executedQueries = [];

const existingMaster = {
  users: baseUsers,
  areas: [],
  productLines: [],
  products: [],
  distributors: [],
  doctors: [],
  pharmacies: [],
  hospitals: [],
  salesTargets: [],
  monthlyTargets: [],
  expenses: [],
  services: [],
  leaves: [],
  notifications: [],
  companySettings: {},
  salesBudgets: {}
};

require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    query: async (sql, params) => {
      executedQueries.push({ sql, params });
      return { rows: [] };
    },
    writeAuditLog: async () => {},
    pool: {
      connect: async () => ({
        query: async (sql, params) => {
          executedQueries.push({ sql, params });
          if (/SELECT payload, updated_at FROM app_state/i.test(sql)) {
            return { rows: [{ payload: existingMaster, updated_at: '2026-12-20T10:00:00.000Z' }] };
          }
          if (/INSERT INTO app_state/i.test(sql)) {
            return { rows: [{ updated_at: '2026-12-20T10:05:00.000Z' }] };
          }
          return { rows: [], rowCount: 1 };
        },
        release: () => {}
      })
    }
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

delete require.cache[path.resolve(__dirname, '../backend/src/routes/state.js')];
const stateRouter = require('../backend/src/routes/state.js');
const putMasterLayer = stateRouter.stack.find((l) => l.route && l.route.path === '/master' && l.route.methods.put);
assert.ok(putMasterLayer, 'PUT /master route must exist');
const handler = putMasterLayer.route.stack[putMasterLayer.route.stack.length - 1].handle;

(async () => {
  const nextMaster = {
    ...existingMaster,
    users: [
      { ...baseUsers[0], managerId: 'dm_new_99' },
      { ...baseUsers[1] }
    ]
  };
  let statusCode = 200;
  let resBody = null;
  const res = {
    status(c) { statusCode = c; return this; },
    json(b) { resBody = b; return this; }
  };
  await handler(
    {
      user: { id: 'u_admin', email: 'admin@test.com', role: 'admin' },
      body: { payload: nextMaster, baseUpdatedAt: '2026-12-20T10:00:00.000Z' }
    },
    res
  );

  assert.strictEqual(statusCode, 200, `Expected 200, got ${statusCode}: ${JSON.stringify(resBody)}`);
  const userUpdates = executedQueries.filter((q) => /UPDATE users SET/i.test(q.sql));
  assert.strictEqual(userUpdates.length, 1, 'Expected exactly one UPDATE users query');
  assert.ok(userUpdates[0].sql.includes('manager_id = $1'), 'UPDATE must set manager_id');
  assert.ok(userUpdates[0].params.includes('dm_new_99'), 'UPDATE params must include new manager_id');
  assert.ok(userUpdates[0].params.includes('u1'), 'UPDATE params must include user id u1');
  console.log('test_user_auth_sync.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
