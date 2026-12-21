'use strict';
const assert = require('assert');

console.log('=== Phase 1 Step 1: Cursor Sales Read & Idempotent Batch Tests ===');

// In-memory mock rows spanning a month boundary (2026-11 -> 2026-12)
const dataset = [
  { id: 's_1', sales_month: '2026-11', line_id: 'l1', rep_id: 'u_rep1', distributor_id: 'd1', value: 10 },
  { id: 's_2', sales_month: '2026-11', line_id: 'l1', rep_id: 'u_rep1', distributor_id: 'd1', value: 20 },
  { id: 's_3', sales_month: '2026-12', line_id: 'l1', rep_id: 'u_rep2', distributor_id: 'd2', value: 30 },
  { id: 's_4', sales_month: '2026-12', line_id: 'l2', rep_id: 'u_rep3', distributor_id: 'd2', value: 40 },
  { id: 's_5', sales_month: '2026-12', line_id: 'l2', rep_id: 'u_rep3', distributor_id: 'd2', value: 50 }
];
const seenIds = new Set(dataset.map((r) => r.id));

const dbPath = require.resolve('../backend/src/config/db');
const storePath = require.resolve('../backend/src/utils/salesStore');
const authMwPath = require.resolve('../backend/src/middleware/auth');
const salesRoutePath = require.resolve('../backend/src/routes/sales');

delete require.cache[storePath];
delete require.cache[salesRoutePath];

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
      if (s.includes('SELECT COUNT(*)')) {
        return { rows: [{ cnt: dataset.length }] };
      }
      if (s.includes('FROM distributor_sales_records') && s.includes('ORDER BY sales_month, id')) {
        let filtered = dataset.slice().sort((a, b) => a.sales_month.localeCompare(b.sales_month) || a.id.localeCompare(b.id));
        if (s.includes('(sales_month, id) >')) {
          const curMonth = params[params.length - 3];
          const curId = params[params.length - 2];
          filtered = filtered.filter((r) => (r.sales_month > curMonth) || (r.sales_month === curMonth && r.id > curId));
        }
        const limit = params[params.length - 1];
        return { rows: filtered.slice(0, limit) };
      }
      if (s.includes('INSERT INTO distributor_sales_records')) {
        let inserted = 0;
        const rowIdIdx = [];
        // Each inserted row uses 23 params; id is param 0 of each group
        for (let i = 0; i < params.length; i += 23) {
          const id = params[i];
          if (!seenIds.has(id)) {
            seenIds.add(id);
            rowIdIdx.push({ id });
            inserted++;
          }
        }
        return { rows: rowIdIdx, rowCount: inserted };
      }
      if (s.includes("INSERT INTO app_state")) {
        return { rows: [{ updated_at: '2026-12-21T14:00:00.000Z' }] };
      }
      if (s.includes("key = 'master_data'")) {
        return { rows: [{ payload: { users: [] } }] };
      }
      return { rows: [] };
    },
    pool: { connect: async () => ({ query: async () => ({ rows: [] }), release() {} }) }
  }
};

const { encodeSalesCursor, decodeSalesCursor, getSalesPage } = require('../backend/src/utils/salesStore');
const salesRouter = require('../backend/src/routes/sales');

function runRoute(method, routePath, req) {
  const layer = salesRouter.stack.find((l) => l.route && l.route.path === routePath && l.route.methods[method]);
  assert.ok(layer, `Route ${method.toUpperCase()} ${routePath} must exist`);
  const handler = layer.route.stack[layer.route.stack.length - 1].handle;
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
  // 1. Cursor round-trip & invalid input
  const cur = encodeSalesCursor('2026-11', 's_2');
  assert.deepStrictEqual(decodeSalesCursor(cur), { month: '2026-11', id: 's_2' });
  assert.strictEqual(decodeSalesCursor('not-valid-cursor!!!'), null);

  // 2. Cursor paging across month boundary returns every row exactly once
  const collected = [];
  let cursor = null;
  let pages = 0;
  do {
    const p = await getSalesPage({ limit: 2, cursor });
    assert.strictEqual(p.totalRows, 5);
    for (const row of p.rows) collected.push(row.id);
    cursor = p.nextCursor;
    pages++;
  } while (cursor && pages < 10);

  assert.deepStrictEqual(collected, ['s_1', 's_2', 's_3', 's_4', 's_5']);
  assert.strictEqual(pages, 3);

  // 3. HR gets 403 on GET /api/sales
  const hrRes = await runRoute('get', '/', { user: { id: 'u_hr', role: 'hr' }, query: {} });
  assert.strictEqual(hrRes.status, 403);

  // 4. POST /api/sales/batch is idempotent on replay
  const batchReq = {
    user: { id: 'u_adm', role: 'admin', email: 'admin@test.com' },
    body: {
      batchId: 'batch_00001',
      rows: [
        { id: 's_new_1', month: '2026-12', value: 100 },
        { id: 's_1', month: '2026-11', value: 999 }
      ]
    }
  };
  const first = await runRoute('post', '/batch', batchReq);
  assert.strictEqual(first.status, 200);
  assert.strictEqual(first.body.inserted, 1);
  assert.strictEqual(first.body.skipped, 1);

  const replay = await runRoute('post', '/batch', batchReq);
  assert.strictEqual(replay.status, 200);
  assert.strictEqual(replay.body.inserted, 0);
  assert.strictEqual(replay.body.skipped, 2);

  console.log('test_sales_cursor_page.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
