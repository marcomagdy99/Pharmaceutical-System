/**
 * A refused write must stay refused.
 *
 * The stale guard used to answer 200 and hand back the winning row's timestamp; the
 * client stored it as its own base, and because the guard compares at millisecond
 * precision the retry passed. So a write the server refused won one round trip later,
 * and flush() counted the 200 as a success and dropped the row - the rep's edit
 * disappeared with no message.
 *
 * The contract now: the server answers 409 VISIT_STALE, the client records a conflict
 * instead of adopting the winner's stamp, and the queue resolves the row as refused
 * (unsynced, reported, user told) rather than resending or silently dropping it.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const repoRoot = path.resolve(__dirname, '..');
const { loadStateRoute, callRoute } = require('./support/masterRouteStub');

// ---------------------------------------------------------------------------
// The real syncVisitToCloud, lifted out of firebase-sync.js with its closure
// dependencies supplied, so the conflict branch is exercised as it ships.
// ---------------------------------------------------------------------------
function loadSyncVisitToCloud(apiFetchImpl) {
  const src = fs.readFileSync(path.join(repoRoot, 'js/firebase-sync.js'), 'utf8');
  const start = src.indexOf('async function syncVisitToCloud(');
  const end = src.indexOf('let isVisitsListening', start);
  assert.ok(start > 0 && end > start, 'syncVisitToCloud must be findable in firebase-sync.js');
  const body = src.slice(start, end);
  const factory = new Function(
    'useApiBackend', 'hasFirebaseAuthUser', 'apiFetch', 'db', 'initFirestore', 'console',
    `${body}\nreturn syncVisitToCloud;`
  );
  return factory(() => true, () => true, apiFetchImpl, null, () => null, { log() {}, warn() {}, error() {}, info() {} });
}

function makeStore() {
  const storage = {};
  const toasts = [];
  const sandbox = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    document: {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
      createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, addEventListener() {} }),
      body: { classList: { add() {}, remove() {}, toggle() {} }, appendChild() {} },
      head: { appendChild() {} },
      dispatchEvent() {}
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
    URL,
    URLSearchParams,
    Promise,
    Date,
    JSON,
    showToast: (msg, type) => toasts.push({ msg, type }),
    USE_SUPABASE_BACKEND: true,
    PHARMA_API_BASE: 'https://api.example.test',
    MASTER_DATA: { visits: [] }
  };
  sandbox.window = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(repoRoot, 'js/store.js'), 'utf8'), context, { filename: 'js/store.js' });
  return { store: context.store, sandbox, toasts, storage };
}

(async () => {
  // -------------------------------------------------------------------------
  // 1. The server refuses an older copy with a conflict, not a success.
  // -------------------------------------------------------------------------
  {
    const NEWER = '2026-12-22T09:00:00.000Z';
    const state = { repId: 'rep-1', updatedAt: NEWER, doctorName: 'Dr. Newer' };
    const { router } = loadStateRoute({
      query: async (sql) => {
        if (/^\s*SELECT \* FROM visits/i.test(sql)) {
          return { rows: [{ id: 'v-1', rep_id: state.repId, updated_at: state.updatedAt, doctor_name: state.doctorName }], rowCount: 1 };
        }
        if (/SELECT lat, lng FROM doctors/i.test(sql)) return { rows: [{ lat: 30.01, lng: 31.2 }], rowCount: 1 };
        if (/^\s*INSERT INTO visits/i.test(sql)) return { rows: [], rowCount: 0 };
        return { rows: [], rowCount: 0 };
      }
    });
    const res = await callRoute(router, 'post', '/visits', {
      user: { id: 'rep-1', role: 'medical_rep', email: 'rep@example.test' },
      body: {
        id: 'v-1', doctorId: 'doc-1', doctorName: 'Dr. Older', date: new Date().toISOString().slice(0, 10),
        status: 'completed', deviceLat: 30.01, deviceLng: 31.2,
        serverUpdatedAt: '2026-12-22T08:00:00.000Z'
      }
    });
    assert.strictEqual(res.statusCode, 409, JSON.stringify(res.body));
    assert.strictEqual(res.body.code, 'VISIT_STALE');
    assert.strictEqual(res.body.conflictUpdatedAt, NEWER);
    assert.ok(res.body.data && res.body.data.updated_at, 'the winning row comes back for display');
  }
  console.log('ok 1 - a refused copy is answered 409 VISIT_STALE');

  // -------------------------------------------------------------------------
  // 2. The client records the conflict and never adopts the winner's stamp.
  // -------------------------------------------------------------------------
  {
    const calls = [];
    const syncVisitToCloud = loadSyncVisitToCloud(async (pathname, options) => {
      calls.push({ pathname, body: options && options.body });
      return {
        ok: false,
        status: 409,
        json: async () => ({ code: 'VISIT_STALE', conflictUpdatedAt: '2026-12-22T09:00:00.000Z', data: { id: 'v-1', updated_at: '2026-12-22T09:00:00.000Z' } })
      };
    });
    const visit = { id: 'v-1', doctorId: 'doc-1', doctorName: 'Dr. Older', updated_at: '2026-12-22T08:00:00.000Z', syncedToCloud: false };
    const ok = await syncVisitToCloud('create', visit);
    assert.strictEqual(ok, false, 'a refused copy is not a success');
    assert.ok(visit.syncConflict, 'the conflict is recorded');
    assert.strictEqual(visit.syncConflict.conflictUpdatedAt, '2026-12-22T09:00:00.000Z');
    assert.strictEqual(visit.updated_at, '2026-12-22T08:00:00.000Z', 'the base is NOT replaced by the winner stamp');
    assert.ok(!visit.syncedToCloud, 'a refused copy is never marked synced');
  }
  console.log('ok 2 - the client records a conflict instead of adopting the winner stamp');

  // -------------------------------------------------------------------------
  // 3. flush() resolves a refused row: not synced, not resent, reported.
  // -------------------------------------------------------------------------
  {
    const { store, sandbox, toasts } = makeStore();
    const conflicted = { id: 'v_conflict', repId: 'rep-1', date: '2026-12-22', doctorName: 'Dr. Local Edit', syncedToCloud: false };
    sandbox.MASTER_DATA.visits = [conflicted];
    let posts = 0;
    sandbox.syncVisitToCloud = async (action, visit) => {
      posts++;
      visit.syncConflict = { at: Date.now(), conflictUpdatedAt: '2026-12-22T09:00:00.000Z' };
      return false;
    };
    let refreshed = 0;
    const realRefresh = store.visits.refresh.bind(store.visits);
    store.visits.refresh = async () => { refreshed++; return { ok: true, count: 0 }; };

    const result = await store.visits.flush();
    assert.strictEqual(posts, 1, 'it is posted once');
    assert.strictEqual(result.flushed, 0, 'a refusal is not a flush');
    assert.strictEqual(result.refused.length, 1, 'the refusal is reported');
    assert.strictEqual(result.ok, false, 'the flush did not fully succeed');
    assert.ok(!conflicted.syncedToCloud, 'the row is never marked synced');
    assert.strictEqual(sandbox.MASTER_DATA.visits.length, 0, 'the row leaves the queue once the conflict is known');
    assert.strictEqual(refreshed, 1, 'the server copy is pulled in');
    assert.strictEqual(toasts.length, 1, 'the user is told');
    assert.ok(/could not be saved/i.test(toasts[0].msg), toasts[0].msg);

    // A second flush does not resend it.
    posts = 0;
    const again = await store.visits.flush();
    assert.strictEqual(posts, 0, 'a conflicted row is not retried');
    assert.strictEqual(again.flushed, 0);
    void realRefresh;
  }
  console.log('ok 3 - a refused row is not marked synced, not resent, and the user is told');

  // -------------------------------------------------------------------------
  // 4. A legacy row that carries a server stamp is not re-posted on reconnect,
  //    and add() marks a new row pending until the server takes it.
  // -------------------------------------------------------------------------
  {
    const { store, sandbox } = makeStore();
    sandbox.MASTER_DATA.visits = [
      { id: 'v_legacy', repId: 'rep-1', date: '2026-12-01', updated_at: '2026-12-01T08:00:00.000Z' },
      { id: 'v_offline', repId: 'rep-1', date: '2026-12-02' }
    ];
    const posted = [];
    sandbox.syncVisitToCloud = async (action, visit) => { posted.push(visit.id); return true; };
    await store.visits.flush();
    assert.strictEqual(JSON.stringify(posted), JSON.stringify(['v_offline']), `only the unsynced row goes up, got ${posted.join(',')}`);

    const fresh = store.visits.add({ id: 'v_new', repId: 'rep-1', date: '2026-12-22' });
    assert.strictEqual(fresh.syncedToCloud, false, 'a new row is pending until the server confirms it');
    await new Promise((r) => setTimeout(r, 0));
    assert.strictEqual(fresh.syncedToCloud, true, 'and marked synced when it does');
  }
  console.log('ok 4 - the legacy list is not re-posted, and add() tracks the upload');

  console.log('\nAll stale-write contract tests passed.');
})().catch((err) => {
  console.error('FAIL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
