'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Fix A2: Transport Error Does Not Latch Dirty Flag ===');

const syncSrc = fs.readFileSync(path.resolve(__dirname, '../js/firebase-sync.js'), 'utf8');

function createHarness(fetchImpl) {
  const storage = {
    pharma_jwt: 'fake_jwt_token',
    pharma_master_updated_at_iso: '2026-12-20T10:00:00.000Z'
  };
  const banners = [];
  const chipStates = [];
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
    location: { pathname: '/activities.html', href: 'https://app.example.test/activities.html' },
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
      getElementById(id) {
        if (id === 'syncStatusBadge' || id === 'syncStatusText' || id === 'cloudSyncStatus') {
          return {
            _text: '',
            className: '',
            style: {},
            set textContent(v) { this._text = String(v); chipStates.push(this._text); },
            get textContent() { return this._text; },
            set innerHTML(v) { chipStates.push(String(v)); },
            setAttribute() {},
            classList: { add() {}, remove() {}, toggle() {} }
          };
        }
        return null;
      },
      querySelectorAll() { return []; },
      createElement() { return { style: {}, appendChild() {}, setAttribute() {} }; },
      addEventListener() {},
      dispatchEvent() {}
    },
    CustomEvent: function (t, o) { this.type = t; this.detail = o && o.detail; },
    MASTER_DATA: { users: [{ id: 'u1' }], expenses: [], services: [], leaves: [] },
    fetch: fetchImpl
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(syncSrc, sandbox);
  return { sandbox, banners, chipStates };
}

(async () => {
  // Case 1: fetch throws -> no dirty latch, transport error set, banner shown, later non-immediate push fires
  let putCalls = 0;
  let shouldThrow = true;
  const h1 = createHarness(async (url, opts = {}) => {
    if ((opts.method || 'GET').toUpperCase() === 'PUT' && url.includes('/api/state/master')) {
      putCalls++;
      if (shouldThrow) throw new Error('Network down');
      return { ok: true, status: 200, json: async () => ({ ok: true, updatedAt: '2026-12-20T10:15:00.000Z' }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  });

  await h1.sandbox.pushLocalToCloud(true);
  assert.strictEqual(Boolean(h1.sandbox.__masterPushDirty), false, 'Transport error must not latch __masterPushDirty');
  assert.ok(h1.sandbox.__masterPushTransportError, '__masterPushTransportError must be set');
  assert.strictEqual(h1.banners.length, 1, 'Transport error must show save failure banner once');

  shouldThrow = false;
  h1.sandbox.pushLocalToCloud(false);
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(putCalls, 2, 'Later non-immediate push must still fire after transport error');
  assert.strictEqual(h1.sandbox.__masterPushTransportError, null, 'Transport error must clear on success');

  // Case 2: HTTP 403 latches __masterPushDirty and blocks non-immediate push, manual retry fires
  let putCalls2 = 0;
  let status2 = 403;
  const h2 = createHarness(async (url, opts = {}) => {
    if ((opts.method || 'GET').toUpperCase() === 'PUT' && url.includes('/api/state/master')) {
      putCalls2++;
      if (status2 === 403) {
        return { ok: false, status: 403, json: async () => ({ error: 'Forbidden' }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, updatedAt: '2026-12-20T10:20:00.000Z' }) };
    }
    return { ok: true, status: 200, json: async () => ({ payload: { users: [{ id: 'u1' }] }, updatedAt: '2026-12-20T10:20:00.000Z' }) };
  });

  await h2.sandbox.pushLocalToCloud(true);
  assert.strictEqual(h2.sandbox.__masterPushDirty, true, '403 must latch __masterPushDirty');
  h2.sandbox.pushLocalToCloud(false);
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(putCalls2, 1, 'Non-immediate push must stay blocked while dirty');

  // Case 3: poll succeeds while __masterPushDirty is true -> chip is not set to synced
  h2.chipStates.length = 0;
  await h2.sandbox.syncFromCloudNow(false);
  assert.ok(
    !h2.chipStates.some((t) => /live|synced/i.test(t)),
    `Poll must not claim synced while __masterPushDirty is true (saw: ${JSON.stringify(h2.chipStates)})`
  );

  // Manual retry succeeds
  status2 = 200;
  await h2.sandbox.pushLocalToCloud(true);
  assert.strictEqual(putCalls2, 2, 'Manual retry must fire PUT');
  assert.strictEqual(h2.sandbox.__masterPushDirty, false, 'Successful retry clears __masterPushDirty');

  console.log('test_transport_error_no_latch.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
