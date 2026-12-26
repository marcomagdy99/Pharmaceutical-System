'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Fix A4: Sales Pagination Loop & Truncation Banner Tests ===');

// Case 3 (Backend): safeLimit + 1 logic in getFilteredSalesRowsPage
const dbPath = require.resolve('../backend/src/config/db');
const storePath = require.resolve('../backend/src/utils/salesStore');
let mockDbRows = [];
delete require.cache[storePath];
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    query: async (sql) => {
      if (/SELECT id, batch_id/i.test(sql)) return { rows: mockDbRows };
      return { rows: [] };
    },
    pool: { connect: async () => ({ query: async () => ({ rows: [] }), release() {} }) }
  }
};
const { getFilteredSalesRowsPage } = require('../backend/src/utils/salesStore');

function makeClientHarness(fetchImpl) {
  const syncSrc = fs.readFileSync(path.resolve(__dirname, '../js/firebase-sync.js'), 'utf8');
  const storage = { pharma_jwt: 'fake_jwt_token' };
  const banners = [];
  const sandbox = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    Date, Math, JSON, Set, Map, Array, Object, String, Number, Boolean, Promise, Error,
    setTimeout: (fn) => { fn(); return 0; },
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    USE_SUPABASE_BACKEND: true,
    PHARMA_API_BASE: 'https://api.example.test',
    navigator: { onLine: true },
    location: { pathname: '/distributors.html', href: 'https://app.example.test/distributors.html' },
    showSaveFailureBanner: (msg) => { banners.push(String(msg)); },
    localStorage: {
      getItem(k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; }
    },
    sessionStorage: {
      getItem(k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; }
    },
    document: {
      readyState: 'complete',
      getElementById() { return null; },
      querySelectorAll() { return []; },
      createElement() { return { style: {}, appendChild() {}, setAttribute() {} }; },
      addEventListener() {},
      dispatchEvent() {}
    },
    CustomEvent: function (t, o) { this.type = t; this.detail = o && o.detail; },
    MASTER_DATA: { users: [{ id: 'u1' }], distributorSales: [] },
    fetch: fetchImpl
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(syncSrc, sandbox);
  return { sandbox, banners };
}

function makeRows(prefix, count) {
  return Array.from({ length: count }, (_, i) => ({ id: `${prefix}_${i}`, month: '2026-12', value: 10 }));
}

(async () => {
  // Backend: safeLimit + 1 -> truncated: true, exactly safeLimit -> truncated: false
  mockDbRows = Array.from({ length: 101 }, (_, i) => ({ id: `r_${i}`, sales_month: '2026-12', value: 1 }));
  const pOver = await getFilteredSalesRowsPage({ limit: 100, offset: 0 });
  assert.strictEqual(pOver.truncated, true);
  assert.strictEqual(pOver.rows.length, 100);

  mockDbRows = Array.from({ length: 100 }, (_, i) => ({ id: `r_${i}`, sales_month: '2026-12', value: 1 }));
  const pExact = await getFilteredSalesRowsPage({ limit: 100, offset: 0 });
  assert.strictEqual(pExact.truncated, false);
  assert.strictEqual(pExact.rows.length, 100);

  // Client Case 1: 20,000 truncated + 5,000 final -> 25,000 total, __salesTruncated false
  const salesOffsets = [];
  const h1 = makeClientHarness(async (url) => {
    if (url.includes('/api/state/master')) {
      return { ok: true, status: 200, json: async () => ({ payload: { users: [{ id: 'u1' }] }, updatedAt: '2026-12-21T10:00:00.000Z' }) };
    }
    if (url.includes('/api/state/distributor-sales')) {
      const m = url.match(/offset=(\d+)/);
      const off = m ? Number(m[1]) : 0;
      salesOffsets.push(off);
      if (off === 0) {
        return { ok: true, status: 200, json: async () => ({ payload: makeRows('p1', 20000), truncated: true, updatedAt: '2026-12-21T10:00:00.000Z' }) };
      }
      return { ok: true, status: 200, json: async () => ({ payload: makeRows('p2', 5000), truncated: false, updatedAt: '2026-12-21T10:00:00.000Z' }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  });

  await h1.sandbox.syncFromCloudNow(false);
  assert.deepStrictEqual(salesOffsets, [0, 20000], 'Client must request offsets 0 and 20000');
  assert.strictEqual(h1.sandbox.MASTER_DATA.distributorSales.length, 25000);
  assert.strictEqual(h1.sandbox.__salesTruncated, false);

  // Client Case 2: Every page truncated past 50,000 -> stops, __salesTruncated true, banner shown, push refused
  let putCalled = false;
  const h2 = makeClientHarness(async (url, opts = {}) => {
    if ((opts.method || 'GET').toUpperCase() === 'PUT') {
      putCalled = true;
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
    if (url.includes('/api/state/master')) {
      return { ok: true, status: 200, json: async () => ({ payload: { users: [{ id: 'u1' }] }, updatedAt: '2026-12-21T10:00:00.000Z' }) };
    }
    if (url.includes('/api/state/distributor-sales')) {
      const m = url.match(/offset=(\d+)/);
      const off = m ? Number(m[1]) : 0;
      return { ok: true, status: 200, json: async () => ({ payload: makeRows(`p_${off}`, 20000), truncated: true, updatedAt: '2026-12-21T10:00:00.000Z' }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  });

  await h2.sandbox.syncFromCloudNow(false);
  assert.strictEqual(h2.sandbox.__salesTruncated, true);
  assert.strictEqual(h2.sandbox.MASTER_DATA.distributorSales.length, 50000);
  assert.strictEqual(h2.banners.length, 1, 'Truncation banner must be shown once on load');

  await h2.sandbox.pushSalesToCloud(true);
  assert.strictEqual(putCalled, false, 'Truncated sales ledger must not be pushed');

  console.log('test_sales_truncation_loop.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
