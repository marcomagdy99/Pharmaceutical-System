'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Phase 1 Step 3: SalesApi Client Helper Tests ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/sales-api.js'), 'utf8');
const calls = [];

const sandbox = {
  Object, Array, String, Number, Boolean, Error, JSON, Promise,
  encodeURIComponent,
  PHARMA_API_BASE: 'https://api.example.test',
  localStorage: { getItem: (k) => (k === 'pharma_jwt' ? 'tok_test' : null) },
  sessionStorage: { getItem: () => null },
  fetch: async (url, opts = {}) => {
    calls.push({ url, opts });
    if (url.includes('/api/sales/batch')) {
      return {
        ok: true, status: 200,
        json: async () => ({ ok: true, batchId: 'batch_0001', inserted: 2, skipped: 0 })
      };
    }
    if (url.includes('/api/reports/sales-aggregates')) {
      return {
        ok: true, status: 200,
        json: async () => ({ groupBy: 'month', totalRows: 5, totalQuantity: 10, totalValue: 500, rows: [] })
      };
    }
    if (url.includes('/api/sales')) {
      if (url.includes('cursor=c2')) {
        return {
          ok: true, status: 200,
          json: async () => ({ rows: [{ id: 's3' }], nextCursor: null, totalRows: 3 })
        };
      }
      return {
        ok: true, status: 200,
        json: async () => ({ rows: [{ id: 's1' }, { id: 's2' }], nextCursor: 'c2', totalRows: 3 })
      };
    }
    return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) };
  }
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox);

(async () => {
  // 1. Default flag is false
  assert.strictEqual(sandbox.SalesApi.isEnabled(), false);
  sandbox.PHARMA_SALES_API = true;
  assert.strictEqual(sandbox.SalesApi.isEnabled(), true);

  // 2. fetchAllPages follows cursor cleanly
  const all = await sandbox.SalesApi.fetchAllPages({ month: '2026-12', limit: 2 });
  assert.deepStrictEqual(Array.from(all.rows.map((r) => r.id)), ['s1', 's2', 's3']);
  assert.strictEqual(all.totalRows, 3);
  assert.strictEqual(all.truncated, false);
  assert.ok(calls[0].opts.headers.Authorization === 'Bearer tok_test');

  // 3. postBatch sends JSON body with batchId + rows
  const bRes = await sandbox.SalesApi.postBatch('batch_0001', [{ id: 'x1' }, { id: 'x2' }]);
  assert.strictEqual(bRes.inserted, 2);

  // 4. fetchAggregates passes groupBy & months
  const aRes = await sandbox.SalesApi.fetchAggregates({ groupBy: 'month', months: ['2026-11', '2026-12'] });
  assert.strictEqual(aRes.totalValue, 500);
  assert.ok(calls[calls.length - 1].url.includes('months=2026-11%2C2026-12'));

  console.log('test_sales_api_client.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
