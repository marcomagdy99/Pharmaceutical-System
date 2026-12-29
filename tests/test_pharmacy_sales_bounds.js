'use strict';
const assert = require('assert');

console.log('=== Fix B1: /pharmacy-sales SQL Bounds & Predicate Pushdown Tests ===');

const dbPath = require.resolve('../backend/src/config/db');
const authMwPath = require.resolve('../backend/src/middleware/auth');
const reportsPath = require.resolve('../backend/src/routes/reports');

let lastSalesSql = '';
let lastSalesParams = [];
let mockSalesRows = [];

delete require.cache[reportsPath];
require.cache[authMwPath] = {
  id: authMwPath,
  filename: authMwPath,
  loaded: true,
  exports: {
    requireAuth: (req, _res, next) => { req.user = { id: 'u_adm', role: 'admin' }; next(); },
    normalizeRole: (r) => String(r || '').toLowerCase(),
    getSubordinateIds: async () => []
  }
};
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    query: async (sql, params) => {
      const s = String(sql);
      if (s.includes('FROM distributor_sales_records')) {
        lastSalesSql = s;
        lastSalesParams = params || [];
        return { rows: mockSalesRows };
      }
      if (s.includes("key = 'master_data'")) {
        return { rows: [{ payload: { users: [], areas: [], productLines: [] } }] };
      }
      return { rows: [] };
    },
    pool: { connect: async () => ({ query: async () => ({ rows: [] }), release() {} }) }
  }
};

const reportsRouter = require('../backend/src/routes/reports');
const layer = reportsRouter.stack.find((l) => l.route && l.route.path === '/pharmacy-sales' && l.route.methods.post);
assert.ok(layer, 'POST /pharmacy-sales route must exist');
const handler = layer.route.stack[layer.route.stack.length - 1].handle;

function runHandler(body) {
  return new Promise((resolve) => {
    const req = { user: { id: 'u_adm', role: 'admin' }, body };
    const res = {
      statusCode: 200,
      status(c) { this.statusCode = c; return this; },
      json(b) { resolve({ status: this.statusCode, body: b }); }
    };
    handler(req, res);
  });
}

(async () => {
  // 1. Real line, area, and plain rep push 3 ANY predicates + LIMIT 50000
  mockSalesRows = [];
  const r1 = await runHandler({
    monthKeys: ['2026-12'],
    selectedLine: 'line_1',
    selectedArea: 'area_1',
    selectedRep: 'u_rep1'
  });
  assert.strictEqual(r1.status, 200);
  assert.ok(lastSalesSql.includes('line_id = ANY('), 'SQL must push line_id = ANY');
  assert.ok(lastSalesSql.includes('area_id = ANY('), 'SQL must push area_id = ANY');
  assert.strictEqual(lastSalesSql.includes('rep_id = ANY('), false, 'no rep_id prefilter: DM/LM team rows carry rep ids, team filter is post-SQL');
  assert.ok(/LIMIT\s+50000/i.test(lastSalesSql), 'SQL must enforce LIMIT 50000');
  assert.strictEqual(r1.body.truncated, undefined);

  // 2. vacant: rep does not push rep_id predicate
  await runHandler({
    monthKeys: ['2026-12'],
    selectedRep: 'vacant:area_9'
  });
  assert.strictEqual(lastSalesSql.includes('rep_id = ANY('), false, 'vacant: rep must not emit rep_id predicate');

  // 3. 50000 rows -> truncated: true; 49999 rows -> not truncated
  mockSalesRows = Array.from({ length: 50000 }, (_, i) => ({
    id: `s_${i}`, sales_month: '2026-12', product_id: 'p1', product: 'P1', quantity: 1, value: 1
  }));
  const r50k = await runHandler({ monthKeys: ['2026-12'] });
  assert.strictEqual(r50k.body.truncated, true);

  mockSalesRows = mockSalesRows.slice(0, 49999);
  const r49k = await runHandler({ monthKeys: ['2026-12'] });
  assert.strictEqual(Boolean(r49k.body.truncated), false);

  console.log('test_pharmacy_sales_bounds.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
