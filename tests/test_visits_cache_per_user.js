/**
 * The visits cache belongs to one user, and it does not survive a logout.
 *
 * It used to be a single localStorage key (pharma_visits_cache), so an admin who
 * signed out on a shared device and a rep who signed in next saw the admin's visits
 * until the network answered.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const repoRoot = path.resolve(__dirname, '..');

function makeStore({ storage = {}, currentUser = null, jwt = 'fake_jwt' } = {}) {
  const store = storage;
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
      getItem: (k) => (store[k] !== undefined ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
      key: (i) => Object.keys(store)[i] !== undefined ? Object.keys(store)[i] : null,
      get length() { return Object.keys(store).length; }
    },
    sessionStorage: { getItem: (k) => (k === 'pharma_jwt' ? jwt : null), setItem() {}, removeItem() {} },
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
    USE_SUPABASE_BACKEND: true,
    PHARMA_API_BASE: 'https://api.example.test',
    MASTER_DATA: { visits: [] }
  };
  if (currentUser) sandbox.currentUser = currentUser;
  sandbox.window = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(repoRoot, 'js/store.js'), 'utf8'), context, { filename: 'js/store.js' });
  return { store: context.store, sandbox, storage: store };
}

const ROW = (id) => ({ id, rep_id: 'rep-1', doctor_name: 'Dr Cached', visit_date: '2026-12-20', visit_time: '09:00' });

(async () => {
  // 1. The cache is written under the signed-in user's key.
  {
    const { store, storage } = makeStore({ currentUser: { id: 'u_admin' } });
    store.visits._cache = [store.visits._mapRow(ROW('v-admin-1'))];
    store.visits._writeCache();
    assert.ok(storage['pharma_visits_cache:u_admin'], 'written under the admin key');
    assert.ok(!storage['pharma_visits_cache'], 'the shared key is not used any more');
  }
  console.log('ok 1 - the cache is keyed by the signed-in user');

  // 2. A different user on the same device does not see it.
  {
    const storage = {};
    const admin = makeStore({ storage, currentUser: { id: 'u_admin' } });
    admin.store.visits._cache = [admin.store.visits._mapRow(ROW('v-admin-1'))];
    admin.store.visits._writeCache();

    const rep = makeStore({ storage, currentUser: { id: 'u_rep' } });
    const seen = rep.store.visits.getAll();
    assert.strictEqual(seen.length, 0, `the rep must not see the admin's cached visits, saw ${JSON.stringify(seen.map((v) => v.id))}`);
    assert.strictEqual(rep.store.visits._readCache().length, 0);
  }
  console.log('ok 2 - another user on the same device sees nothing of it');

  // 3. A legacy shared key from an older build is not read for a signed-in user.
  {
    const storage = { pharma_visits_cache: JSON.stringify([ROW('v-legacy')]) };
    const { store } = makeStore({ storage, currentUser: { id: 'u_rep' } });
    assert.strictEqual(store.visits.getAll().length, 0, 'a shared-key cache is not served to a signed-in user');
  }
  console.log('ok 3 - the old shared key is not served to a signed-in user');

  // 4. Logout drops every cached set, whichever user wrote it.
  {
    const storage = {
      'pharma_visits_cache:u_admin': JSON.stringify([ROW('v-admin-1')]),
      'pharma_visits_cache:u_rep': JSON.stringify([ROW('v-rep-1')]),
      pharma_visits_cache: JSON.stringify([ROW('v-legacy')]),
      pharma_master_data: '{}'
    };
    const { store } = makeStore({ storage, currentUser: { id: 'u_admin' } });
    store.visits._cache = [store.visits._mapRow(ROW('v-admin-1'))];
    store.visits.clearCache();
    assert.strictEqual(store.visits._cache.length, 0, 'memory is cleared');
    assert.strictEqual(store.visits.isLoaded(), false, 'the store no longer claims to be loaded');
    const left = Object.keys(storage).filter((k) => k.indexOf('pharma_visits_cache') === 0);
    assert.deepStrictEqual(left, [], `no visit cache key survives logout, left: ${left.join(',')}`);
    assert.ok(storage.pharma_master_data, 'unrelated keys are untouched');
  }
  console.log('ok 4 - logout drops every cached visit set');

  // 5. auth-service.logout calls it.
  {
    const src = fs.readFileSync(path.join(repoRoot, 'js/auth-service.js'), 'utf8');
    assert.ok(/store\.visits\.clearCache/.test(src), 'logout must clear the visits cache');
    assert.ok(/pharma_visits_cache/.test(src), 'and has a fallback for when the store is not loaded');
  }
  console.log('ok 5 - logout clears the visits cache');

  console.log('\nAll visits cache scoping tests passed.');
})().catch((err) => {
  console.error('FAIL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
