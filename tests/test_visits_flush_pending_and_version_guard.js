/**
 * Visits flush: only what is still unsynced goes up, and the server refuses an
 * older copy of a row that has moved on since.
 *
 * Defect 1 (client): store.visits.flush() posted every row in the local list back
 * to POST /api/state/visits, an upsert. A device that had been offline for a while
 * re-sent rows the server already had, and any edit made elsewhere in the meantime
 * was overwritten by the stale copy.
 *
 * Defect 2 (server): the upsert had no version guard at all, so the last writer
 * always won - even when that writer was an old copy.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const repoRoot = path.resolve(__dirname, '..');
const storeSource = fs.readFileSync(path.join(repoRoot, 'js/store.js'), 'utf8');
const { loadStateRoute, callRoute } = require('./support/masterRouteStub');

function makeStore() {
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
    location: { href: 'https://app.example.test/visits.html', pathname: '/visits.html', replace() {} },
    localStorage: {
      getItem: (k) => (storage[k] !== undefined ? storage[k] : null),
      setItem: (k, v) => { storage[k] = String(v); },
      removeItem: (k) => { delete storage[k]; }
    },
    sessionStorage: { getItem: (k) => (k === 'pharma_jwt' ? 'fake_jwt' : null), setItem() {}, removeItem() {} },
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ data: [] }) }),
    setTimeout: (fn) => { if (typeof fn === 'function') fn(); return 0; },
    clearTimeout() {},
    setInterval: () => 0,
    clearInterval() {},
    addEventListener() {},
    dispatchEvent() {},
    CustomEvent: function () {},
    alert() {},
    URL,
    URLSearchParams,
    Promise,
    Date,
    JSON,
    USE_SUPABASE_BACKEND: true,
    PHARMA_API_BASE: 'https://api.example.test',
    MASTER_DATA: { visits: [] }
  };
  sandbox.window = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(storeSource, context, { filename: 'js/store.js' });
  return { store: context.store, sandbox };
}

(async () => {
  // -------------------------------------------------------------------------
  // 1. One unsynced row among three synced ones: exactly one row is uploaded.
  // -------------------------------------------------------------------------
  const client = makeStore();
  const syncedRows = [
    { id: 'v-synced-1', repId: 'rep-1', date: '2026-12-18', syncedToCloud: true },
    { id: 'v-synced-2', repId: 'rep-1', date: '2026-12-19', syncedToCloud: true },
    { id: 'v-synced-3', repId: 'rep-1', date: '2026-12-20', syncedToCloud: true }
  ];
  const unsynced = { id: 'v-pending-1', repId: 'rep-1', date: '2026-12-22', syncedToCloud: false };
  client.sandbox.MASTER_DATA.visits = [...syncedRows, unsynced];

  const uploaded = [];
  client.sandbox.syncVisitToCloud = async (action, visit) => { uploaded.push(visit.id); return true; };

  const result = await client.store.visits.flush();
  assert.strictEqual(uploaded.length, 1, `flush must upload only the unsynced row, uploaded: ${uploaded.join(',')}`);
  assert.strictEqual(uploaded[0], 'v-pending-1');
  assert.strictEqual(result.flushed, 1);
  assert.strictEqual(result.remaining, 0);

  // A second flush has nothing left to send.
  uploaded.length = 0;
  const second = await client.store.visits.flush();
  assert.strictEqual(uploaded.length, 0, 'a row that already synced must not be posted again');
  assert.strictEqual(second.flushed, 0);

  // A row whose upload fails stays queued and is the only thing retried.
  const stuck = makeStore();
  stuck.sandbox.MASTER_DATA.visits = [
    { id: 'v-synced-9', repId: 'rep-1', date: '2026-12-01', syncedToCloud: true },
    { id: 'v-stuck', repId: 'rep-1', date: '2026-12-02', syncedToCloud: false }
  ];
  const retried = [];
  stuck.sandbox.syncVisitToCloud = async (action, visit) => { retried.push(visit.id); return false; };
  const stuckResult = await stuck.store.visits.flush();
  assert.strictEqual(JSON.stringify(retried), JSON.stringify(['v-stuck']));
  assert.strictEqual(stuckResult.remaining, 1);
  assert.strictEqual(stuck.sandbox.MASTER_DATA.visits.length, 1, 'only the failed row stays queued');
  assert.strictEqual(stuck.sandbox.MASTER_DATA.visits[0].id, 'v-stuck');
  console.log('ok 1 - flush uploads only the rows that have not synced yet');

  // -------------------------------------------------------------------------
  // 2. Server guard: an older copy does not overwrite a newer one.
  // -------------------------------------------------------------------------
  // The column keeps microseconds; the API hands out milliseconds.
  const storedMicros = (iso) => {
    const m = /\.(\d+)/.exec(iso);
    const micros = m ? Number((m[1] + '000000').slice(0, 6)) : 0;
    return Math.floor(Date.parse(iso.replace(/\.\d+/, '')) / 1000) * 1000000 + micros;
  };
  const storedMs = (iso) => {
    const m = /\.(\d+)/.exec(iso);
    const ms = m ? Number((m[1] + '000').slice(0, 3)) : 0;
    return Math.floor(Date.parse(iso.replace(/\.\d+/, '')) / 1000) * 1000 + ms;
  };
  const TODAY = new Date().toISOString().slice(0, 10);
  const NEWER = `${TODAY}T09:00:00.000Z`;
  const OLDER = `${TODAY}T08:00:00.000Z`;
  const state = { repId: 'rep-1', updatedAt: NEWER, doctorName: 'Dr. Newer' };
  const queries = [];

  const route = loadStateRoute({
    query: async (sql, params) => {
      queries.push({ sql, params });
      if (/^\s*SELECT \* FROM visits/i.test(sql)) {
        return { rows: [{ id: 'v-1', rep_id: state.repId, updated_at: state.updatedAt, doctor_name: state.doctorName }], rowCount: 1 };
      }
      if (/SELECT lat, lng FROM doctors/i.test(sql)) {
        return { rows: [{ lat: 30.01, lng: 31.2 }], rowCount: 1 };
      }
      if (/^\s*INSERT INTO visits/i.test(sql)) {
        // Model the guard the SQL expresses. The stored stamp keeps microseconds and the
        // API hands out milliseconds, so the comparison only works when the SQL truncates.
        const base = params[params.length - 1];
        const isNew = !/ON CONFLICT/i.test(sql);
        const truncates = /date_trunc\('milliseconds', visits\.updated_at\)/.test(sql);
        const stored = truncates ? storedMs(state.updatedAt) : storedMicros(state.updatedAt);
        if (isNew) {
          state.updatedAt = NEWER;
          return { rows: [{ updated_at: NEWER }], rowCount: 1 };
        }
        if (base == null || stored <= Date.parse(base)) {
          state.updatedAt = NEWER;
          state.doctorName = params[4];
          return { rows: [{ updated_at: NEWER }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    }
  });

  const rep = { id: 'rep-1', role: 'medical_rep', email: 'rep@example.test' };

  // An older copy arriving after the newer one: refused, nothing overwritten.
  const stale = await callRoute(route.router, 'post', '/visits', {
    user: rep,
    body: { id: 'v-1', doctorId: 'doc-1', doctorName: 'Dr. Older Copy', date: TODAY, status: 'completed', deviceLat: 30.01, deviceLng: 31.2, updated_at: OLDER }
  });
  assert.strictEqual(stale.statusCode, 409, `a refused copy is a conflict, not a success: ${JSON.stringify(stale.body)}`);
  assert.strictEqual(stale.body.code, 'VISIT_STALE', 'the client can act on the code');
  assert.strictEqual(stale.body.conflictUpdatedAt, NEWER, 'the winner is named for display only');
  assert.ok(stale.body.data && stale.body.data.updated_at, 'the winning row comes back so the client can show it');
  assert.strictEqual(state.doctorName, 'Dr. Newer', 'the older copy must not overwrite the newer row');
  assert.strictEqual(state.updatedAt, NEWER, 'the row keeps its newer server timestamp');

  const insertCall = queries.find((q) => /^\s*INSERT INTO visits/i.test(q.sql));
  assert.ok(insertCall, 'the route must issue the upsert');
  assert.ok(
    /date_trunc\('milliseconds', visits\.updated_at\) <= COALESCE\(\$\d+::timestamptz/.test(insertCall.sql),
    'the guard must compare at the millisecond precision the API hands out'
  );
  assert.ok(/RETURNING updated_at/.test(insertCall.sql), 'the upsert must return the server stamp it wrote');

  // A copy that is up to date goes through and comes back with the new stamp.
  const fresh = await callRoute(route.router, 'post', '/visits', {
    user: rep,
    body: { id: 'v-1', doctorId: 'doc-1', doctorName: 'Dr. Fresh Edit', date: TODAY, status: 'completed', deviceLat: 30.01, deviceLng: 31.2, updated_at: NEWER }
  });
  assert.strictEqual(fresh.statusCode, 200, JSON.stringify(fresh.body));
  assert.ok(!fresh.body.stale, 'a current copy is written, not skipped');
  assert.ok(fresh.body.updatedAt, 'the response carries the server stamp for the next write');
  assert.strictEqual(state.doctorName, 'Dr. Fresh Edit');

  // The stamp the API hands out is millisecond precision while the column keeps
  // microseconds. A copy the client just read back must not look older than the row.
  state.updatedAt = `${TODAY}T09:00:00.123456Z`;
  const justRead = await callRoute(route.router, 'post', '/visits', {
    user: rep,
    body: { id: 'v-1', doctorId: 'doc-1', doctorName: 'Dr. Same Millisecond', date: TODAY, status: 'completed', deviceLat: 30.01, deviceLng: 31.2, serverUpdatedAt: `${TODAY}T09:00:00.123Z` }
  });
  assert.strictEqual(justRead.statusCode, 200, JSON.stringify(justRead.body));
  assert.ok(!justRead.body.stale, 'a copy carrying the millisecond stamp the API returned must be written, not refused');
  assert.strictEqual(state.doctorName, 'Dr. Same Millisecond');

  // A manager writing outside their reporting line is still refused as before.
  const otherRep = await callRoute(route.router, 'post', '/visits', {
    user: { id: 'mgr-1', role: 'line_manager', email: 'mgr@example.test' },
    body: { id: 'v-2', repId: 'rep-9', doctorId: 'doc-1', doctorName: 'Dr. Someone Else', date: TODAY, status: 'completed', deviceLat: 30.01, deviceLng: 31.2 }
  });
  assert.strictEqual(otherRep.statusCode, 403, 'a manager cannot write for a rep outside their hierarchy');
  console.log('ok 2 - the server refuses an older copy and keeps the newer row');

  console.log('\nAll visits flush tests passed.');
})().catch((err) => {
  console.error('FAIL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
