'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Review H2b: visits are read from the server, not from the blob ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/store.js'), 'utf8');

function makeStore({ pages, fail = false } = {}) {
  const requests = [];
  const storage = {};
  const sandbox = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    document: {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
      createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, addEventListener() {} }),
      body: { classList: { add() {}, remove() {}, toggle() {} }, appendChild() {} },
      head: { appendChild() {} }
    },
    navigator: { onLine: true },
    location: { href: 'https://app.example.test/dashboard.html', pathname: '/dashboard.html', replace() {} },
    localStorage: {
      getItem: (k) => (storage[k] !== undefined ? storage[k] : null),
      setItem: (k, v) => { storage[k] = String(v); },
      removeItem: (k) => { delete storage[k]; }
    },
    sessionStorage: {
      getItem: (k) => (k === 'pharma_jwt' ? 'fake_jwt' : null),
      setItem() {},
      removeItem() {}
    },
    fetch: async (url) => {
      requests.push(String(url));
      if (fail) return { ok: false, status: 503, json: async () => ({ error: 'down' }) };
      const offset = Number(new URL(String(url)).searchParams.get('offset') || 0);
      const page = pages[offset / 500] || [];
      return { ok: true, status: 200, json: async () => ({ data: page }) };
    },
    setTimeout: (fn) => { if (typeof fn === 'function') fn(); return 0; },
    clearTimeout() {},
    setInterval: () => 0,
    clearInterval() {},
    addEventListener() {},
    dispatchEvent() {},
    CustomEvent: function () {},
    alert() {},
    showToast() {},
    URL,
    URLSearchParams,
    Promise,
    USE_SUPABASE_BACKEND: true,
    PHARMA_API_BASE: 'https://api.example.test',
    MASTER_DATA: { visits: [] }
  };
  sandbox.window = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(src, context, { filename: 'js/store.js' });
  return { store: context.store, sandbox, requests, storage };
}

function row(id, repId, date) {
  return {
    id, rep_id: repId, doctor_id: 'd1', doctor_name: 'Dr One', visit_date: date,
    status: 'completed', gps_status: 'verified'
  };
}

(async () => {
  // 1. Two full pages are paged through, then a short one stops the loop
  const first = Array.from({ length: 500 }, (_, i) => row(`v${i}`, 'u_rep1', '2026-12-20'));
  const second = [row('v500', 'u_rep1', '2026-12-21')];
  const loaded = makeStore({ pages: [first, second] });
  const result = await loaded.store.visits.refresh();
  assert.strictEqual(result.ok, true, JSON.stringify(result));
  assert.strictEqual(loaded.requests.length, 2, 'it must page until a short page');
  assert.ok(loaded.requests[0].includes('limit=500') && loaded.requests[0].includes('offset=0'));
  assert.ok(loaded.requests[1].includes('offset=500'));
  assert.strictEqual(loaded.store.visits.getAll().length, 501);
  assert.strictEqual(loaded.store.visits.getAll()[0].id, 'v500', 'newest first');
  assert.strictEqual(loaded.store.visits.getAll()[0].repId, 'u_rep1', 'rows are mapped to camelCase');

  // 2. The blob is not the source: a blob-only visit does not appear unless it is queued locally
  assert.strictEqual(loaded.sandbox.MASTER_DATA.visits.length, 0);

  // 3. A failed refresh keeps what was already loaded and reports offline
  const offline = makeStore({ fail: true });
  offline.store.visits._cache = [{ id: 'cached', repId: 'u_rep1', date: '2026-12-19' }];
  const failed = await offline.store.visits.refresh();
  assert.strictEqual(failed.ok, false);
  assert.strictEqual(offline.store.visits.isOffline(), true);
  assert.strictEqual(offline.store.visits.getAll().length, 1, 'the last known set stays on screen');

  // 4. getScoped filters by rep and date range
  const scoped = makeStore({ pages: [[
    row('a', 'u_rep1', '2026-12-01'),
    row('b', 'u_rep2', '2026-12-02'),
    row('c', 'u_rep1', '2026-12-20')
  ]] });
  await scoped.store.visits.refresh();
  const mine = scoped.store.visits.getScoped({ repId: 'u_rep1', from: '2026-12-10', to: '2026-12-31' });
  assert.strictEqual(JSON.stringify(mine.map((v) => v.id)), JSON.stringify(['c']));

  // 5. A queued visit shows immediately and flushes when the network returns
  const queued = makeStore({ pages: [[]] });
  await queued.store.visits.refresh();
  const pending = { id: 'v_local', repId: 'u_rep1', date: '2026-12-22' };
  queued.sandbox.MASTER_DATA.visits = [pending];
  assert.ok(queued.store.visits.getAll().some((v) => v.id === 'v_local'), 'an unsent visit is still visible');
  let synced = 0;
  queued.sandbox.syncVisitToCloud = async () => { synced++; return true; };
  const flushed = await queued.store.visits.flush();
  assert.strictEqual(synced, 1);
  assert.strictEqual(flushed.flushed, 1);
  assert.strictEqual(queued.sandbox.MASTER_DATA.visits.length, 0, 'a flushed visit leaves the queue');

  // 6. A queued visit whose sync fails stays queued
  const stuck = makeStore({ pages: [[]] });
  await stuck.store.visits.refresh();
  stuck.sandbox.MASTER_DATA.visits = [{ id: 'v_stuck', repId: 'u_rep1', date: '2026-12-22' }];
  stuck.sandbox.syncVisitToCloud = async () => false;
  const stuckResult = await stuck.store.visits.flush();
  assert.strictEqual(stuckResult.remaining, 1);
  assert.strictEqual(stuck.sandbox.MASTER_DATA.visits.length, 1, 'a failed flush keeps the visit');

  console.log('PASS: visits load from the server, scope by rep and date, and survive offline');
})().catch((err) => { console.error(err); process.exit(1); });
