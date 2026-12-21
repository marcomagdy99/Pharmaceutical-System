'use strict';
const assert = require('assert');

console.log('=== Phase 1 Step 2: Server-Side Sales Aggregates Tests ===');

const dbPath = require.resolve('../backend/src/config/db');
const authMwPath = require.resolve('../backend/src/middleware/auth');
const reportsPath = require.resolve('../backend/src/routes/reports');

let lastSql = '';
let lastParams = [];
let mockRows = [];

delete require.cache[reportsPath];
require.cache[authMwPath] = {
  id: authMwPath,
  filename: authMwPath,
  loaded: true,
  exports: {
    requireAuth: (req, _res, next) => next(),
    normalizeRole: (r) => String(r || '').toLowerCase(),
    getSubordinateIds: async () => ['u_rep1']
  }
};
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    query: async (sql, params = []) => {
      const s = String(sql);
      if (s.includes('GROUP BY 1, 2')) {
        lastSql = s;
        lastParams = params;
        return { rows: mockRows };
      }
      if (s.includes("key = 'master_data'")) {
        return { rows: [{ payload: { users: [], productLines: [{ id: 'l1', lineManagerId: 'u_lm' }] } }] };
      }
      return { rows: [] };
    },
    pool: { connect: async () => ({ query: async () => ({ rows: [] }), release() {} }) }
  }
};

const reportsRouter = require('../backend/src/routes/reports');
const layer = reportsRouter.stack.find((l) => l.route && l.route.path === '/sales-aggregates' && l.route.methods.get);
assert.ok(layer, 'GET /sales-aggregates route must exist');
const handler = layer.route.stack[layer.route.stack.length - 1].handle;

function run(req) {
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
  // 1. HR gets 403
  const hrRes = await run({ user: { id: 'u_hr', role: 'hr' }, query: {} });
  assert.strictEqual(hrRes.status, 403);

  // 2. Invalid groupBy gets 400
  const badGroup = await run({ user: { id: 'u_adm', role: 'admin' }, query: { groupBy: 'drop_table' } });
  assert.strictEqual(badGroup.status, 400);

  // 3. >24 months gets 400
  const manyMonths = Array.from({ length: 25 }, (_, i) => `2025-${String((i % 12) + 1).padStart(2, '0')}`).join(',');
  const tooMany = await run({ user: { id: 'u_adm', role: 'admin' }, query: { months: manyMonths } });
  assert.strictEqual(tooMany.status, 400);

  // 4. Admin product aggregate returns shaped totals
  mockRows = [
    { group_key: 'p1', group_label: 'Prod A', row_count: 3, total_quantity: 15, total_value: 300 },
    { group_key: 'p2', group_label: 'Prod B', row_count: 2, total_quantity: 5, total_value: 200 }
  ];
  const agg = await run({ user: { id: 'u_adm', role: 'admin' }, query: { groupBy: 'product', months: '2026-11,2026-12' } });
  assert.strictEqual(agg.status, 200);
  assert.strictEqual(agg.body.groupBy, 'product');
  assert.strictEqual(agg.body.totalRows, 5);
  assert.strictEqual(agg.body.totalQuantity, 20);
  assert.strictEqual(agg.body.totalValue, 500);
  assert.strictEqual(agg.body.rows.length, 2);
  assert.ok(lastSql.includes('GROUP BY 1, 2'));

  // 5. Line manager gets line_id = ANY(...) scoped in SQL
  const lmRes = await run({ user: { id: 'u_lm', role: 'line_manager', line_id: 'l1' }, query: { groupBy: 'month' } });
  assert.strictEqual(lmRes.status, 200);
  assert.ok(lastSql.includes('line_id = ANY('), 'LM aggregate query must scope by line_id = ANY(...)');
  assert.ok(lastParams.some((p) => Array.isArray(p) && p.includes('l1')));

  console.log('test_sales_aggregates.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
