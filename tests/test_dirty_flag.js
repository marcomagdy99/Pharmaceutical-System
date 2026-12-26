'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Fix 22 (M12): Master Push Dirty Flag Tests ===');

const syncSrc = fs.readFileSync(path.resolve(__dirname, '../js/firebase-sync.js'), 'utf8');

const storage = {
  pharma_jwt: 'fake_jwt_token',
  pharma_master_updated_at_iso: '2026-12-20T10:00:00.000Z'
};
let putCalls = 0;
let nextStatus = 403;

const sandbox = {
  console: { log() {}, warn() {}, error() {}, info() {} },
  Date,
  Math,
  JSON,
  Set,
  Map,
  Array,
  Object,
  String,
  Number,
  Boolean,
  Promise,
  Error,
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
  showSaveFailureBanner: () => {},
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
    createElement() { return { style: {}, appendChild() {}, setAttribute() {} }; },
    addEventListener() {},
    dispatchEvent() {}
  },
  CustomEvent: function (t, o) { this.type = t; this.detail = o && o.detail; },
  MASTER_DATA: { users: [{ id: 'u1' }], expenses: [], services: [], leaves: [] },
  fetch: async (url, opts = {}) => {
    const method = (opts.method || 'GET').toUpperCase();
    if (method === 'PUT' && url.includes('/api/state/master')) {
      putCalls++;
      if (nextStatus === 403) {
        return {
          ok: false,
          status: 403,
          json: async () => ({ error: 'Forbidden by test' })
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, updatedAt: '2026-12-20T10:10:00.000Z' })
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  }
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(syncSrc, sandbox);

(async () => {
  // 1. Rejected push sets __masterPushDirty = true
  nextStatus = 403;
  await sandbox.pushLocalToCloud(true);
  assert.strictEqual(putCalls, 1);
  assert.strictEqual(sandbox.__masterPushDirty, true, '__masterPushDirty must be true after 403');

  // 2. Non-immediate auto push is skipped while dirty
  await sandbox.pushLocalToCloud(false);
  assert.strictEqual(putCalls, 1, 'Non-immediate push must not re-fire PUT while dirty');
  assert.strictEqual(sandbox.__masterPushDirty, true, '__masterPushDirty must remain true');

  // 3. Explicit immediate retry succeeds and clears __masterPushDirty = false
  nextStatus = 200;
  await sandbox.pushLocalToCloud(true);
  assert.strictEqual(putCalls, 2, 'Immediate retry must fire PUT');
  assert.strictEqual(sandbox.__masterPushDirty, false, '__masterPushDirty must clear on 200');

  console.log('test_dirty_flag.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
