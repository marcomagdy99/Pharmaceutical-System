/**
 * Visits store: a cold start shows the cached visits immediately, and a finished
 * server refresh tells the open screens about it.
 *
 * Two defects covered:
 *   - the localStorage cache (pharma_visits_cache) was only read inside the failure
 *     path, so the first render of every cold start was empty until the network
 *     answered (or never, if it failed);
 *   - refresh() called window.notifyVisitsViews, which is defined nowhere, so the
 *     screens were never told the server set had arrived.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const repoRoot = path.resolve(__dirname, '..');
const storeSource = fs.readFileSync(path.join(repoRoot, 'js/store.js'), 'utf8');

const CACHED_VISITS = [
  { id: 'v-cached-1', rep_id: 'rep-1', doctor_name: 'Dr. Cached A', visit_date: '2026-12-21', visit_time: '09:30' },
  { id: 'v-cached-2', rep_id: 'rep-1', doctor_name: 'Dr. Cached B', visit_date: '2026-12-20', visit_time: '11:00' }
];

function buildSandbox(options) {
  const opts = options || {};
  const storage = new Map();
  if (opts.warmCache) storage.set('pharma_visits_cache', JSON.stringify(CACHED_VISITS));
  const session = new Map();
  session.set('pharma_jwt', 'test-token');

  const dispatched = [];

  class CustomEventStub {
    constructor(type, init) {
      this.type = type;
      this.detail = init && init.detail;
    }
  }

  const documentStub = {
    documentElement: { dir: 'ltr', lang: 'en', setAttribute() {}, getAttribute() { return null; } },
    body: { appendChild() {}, removeChild() {} },
    head: { appendChild() {} },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent(evt) { dispatched.push(evt); return true; },
    createElement() {
      return {
        style: {},
        dataset: {},
        classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
        addEventListener() {},
        removeEventListener() {},
        appendChild() {},
        remove() {}
      };
    },
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };

  const localStorageStub = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => { storage.set(k, String(v)); },
    removeItem: (k) => { storage.delete(k); },
    clear: () => storage.clear()
  };
  const sessionStorageStub = {
    getItem: (k) => (session.has(k) ? session.get(k) : null),
    setItem: (k, v) => { session.set(k, String(v)); },
    removeItem: (k) => { session.delete(k); },
    clear: () => session.clear()
  };

  const sandbox = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Promise,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Error,
    RegExp,
    Map,
    Set,
    CustomEvent: CustomEventStub,
    Event: CustomEventStub,
    document: documentStub,
    localStorage: localStorageStub,
    sessionStorage: sessionStorageStub,
    navigator: { language: 'en', onLine: true },
    location: { href: 'http://localhost/visits.html', pathname: '/visits.html', search: '' },
    fetch: opts.fetch,
    USE_SUPABASE_BACKEND: true,
    PHARMA_API_BASE: 'https://api.test',
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true; }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  return { sandbox, dispatched, storage };
}

function loadStore(opts) {
  const env = buildSandbox(opts);
  vm.runInNewContext(storeSource, env.sandbox, { filename: 'js/store.js' });
  if (!env.sandbox.store || !env.sandbox.store.visits) {
    throw new Error('store.js did not expose window.store.visits');
  }
  return { ...env, store: env.sandbox.store };
}

function visitEvents(dispatched) {
  return dispatched.filter((e) => e && e.type === 'pharma:store:changed' && e.detail && e.detail.entity === 'visits');
}

function assertNoPhantomNotify() {
  assert.ok(
    !/notifyVisitsViews/.test(storeSource),
    'store.js still calls window.notifyVisitsViews, which nothing defines'
  );
}

// ---------------------------------------------------------------------------
// 1. Cold start with a warm cache: getAll() answers from the cache at once,
//    while the server request is still in flight.
// ---------------------------------------------------------------------------
(async function coldStartWithWarmCache() {
  assertNoPhantomNotify();

  let fetchCalled = false;
  const { store, sandbox } = loadStore({
    warmCache: true,
    fetch: () => {
      fetchCalled = true;
      return new Promise(() => {}); // never settles: the network has not answered yet
    }
  });

  assert.strictEqual(store.visits.isLoaded(), false, 'cold store must not claim to be loaded');
  const visits = store.visits.getAll();
  assert.strictEqual(visits.length, 2, 'getAll() must return the 2 cached visits on a cold start');
  const ids = visits.map((v) => v.id).sort();
  assert.strictEqual(JSON.stringify(ids), JSON.stringify(['v-cached-1', 'v-cached-2']));
  const first = visits.find((v) => v.id === 'v-cached-1');
  assert.strictEqual(first.doctorName, 'Dr. Cached A', 'cached rows must be mapped like server rows');
  assert.strictEqual(first.repId, 'rep-1');
  assert.strictEqual(first.date, '2026-12-21');
  assert.ok(fetchCalled, 'the cold start must still ask the server for the real set');
  assert.strictEqual(store.visits.isLoaded(), false, 'a cache read is not a server load');
  void sandbox;
  console.log('ok 1 - cold start returns cached visits before the server answers');
})()
  .then(async function refreshDispatches() {
    // -----------------------------------------------------------------------
    // 2. A completed refresh dispatches pharma:store:changed for visits.
    // -----------------------------------------------------------------------
    const serverRows = [
      { id: 'v-server-1', rep_id: 'rep-1', doctor_name: 'Dr. Server A', visit_date: '2026-12-22', visit_time: '10:00' }
    ];
    const { store, dispatched } = loadStore({
      warmCache: true,
      fetch: () => Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ data: serverRows })
      })
    });

    assert.strictEqual(visitEvents(dispatched).length, 0, 'nothing to announce before the refresh finishes');

    const result = await store.visits.refresh();
    assert.strictEqual(result.ok, true, 'refresh must succeed against the stub server');
    assert.strictEqual(result.count, 1);

    const events = visitEvents(dispatched);
    assert.strictEqual(events.length, 1, 'a finished refresh must dispatch exactly one visits event');
    assert.strictEqual(events[0].detail.action, 'refresh');
    assert.ok(Array.isArray(events[0].detail.payload), 'the event carries the fresh set');

    const after = store.visits.getAll();
    assert.strictEqual(after.length, 1, 'the server set replaces the cached one');
    assert.strictEqual(after[0].id, 'v-server-1');
    assert.strictEqual(after[0].doctorName, 'Dr. Server A');
    console.log('ok 2 - a completed refresh dispatches pharma:store:changed with entity=visits');
  })
  .then(async function offlineKeepsCache() {
    // -----------------------------------------------------------------------
    // 3. A failed refresh keeps the cached visits and does not announce a set
    //    it never received.
    // -----------------------------------------------------------------------
    const { store, dispatched } = loadStore({
      warmCache: true,
      fetch: () => Promise.reject(new Error('network down'))
    });

    const result = await store.visits.refresh();
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.reason, 'offline');
    assert.strictEqual(result.cached, 2, 'the failed refresh reports the cached set it kept');
    assert.strictEqual(store.visits.getAll().length, 2, 'cached visits survive an offline refresh');
    assert.strictEqual(store.visits.isOffline(), true);
    assert.strictEqual(visitEvents(dispatched).length, 0, 'an offline refresh announces nothing');
    console.log('ok 3 - a failed refresh keeps the cached visits and stays quiet');
  })
  .then(() => {
    console.log('\nAll store visits cold-start tests passed.');
  })
  .catch((err) => {
    console.error('FAIL:', err && err.message ? err.message : err);
    process.exit(1);
  });
