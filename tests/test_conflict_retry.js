'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Fix 6 (H1): Master 409 Conflict Single Retry Tests ===');

const syncSrc = fs.readFileSync(path.resolve(__dirname, '../js/firebase-sync.js'), 'utf8');

const storage = {
  pharma_jwt: 'fake_jwt_token',
  pharma_master_updated_at_iso: '2026-12-20T10:00:00.000Z'
};
const putCalls = [];
let putAttempt = 0;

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
  DEMO_DATA: { users: [{ id: 'u1' }], expenses: [], services: [], leaves: [] },
  fetch: async (url, opts = {}) => {
    const method = (opts.method || 'GET').toUpperCase();
    if (method === 'GET' && url.includes('/api/state/master')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ payload: { users: [{ id: 'u1' }] }, updatedAt: '2026-12-20T10:05:00.000Z' })
      };
    }
    if (method === 'PUT' && url.includes('/api/state/master')) {
      putAttempt++;
      const parsedBody = JSON.parse(opts.body);
      putCalls.push(parsedBody);
      if (putAttempt === 1) {
        return {
          ok: false,
          status: 409,
          json: async () => ({ error: 'Conflict', updatedAt: '2026-12-20T10:05:00.000Z' })
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, updatedAt: '2026-12-20T10:06:00.000Z' })
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  }
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(syncSrc, sandbox);

(async () => {
  await sandbox.pushLocalToCloud(true);
  assert.strictEqual(putCalls.length, 2, `Expected exactly 2 PUTs, got ${putCalls.length}`);
  assert.strictEqual(putCalls[0].baseUpdatedAt, '2026-12-20T10:00:00.000Z');
  assert.strictEqual(putCalls[1].baseUpdatedAt, '2026-12-20T10:05:00.000Z', 'Second PUT must carry refreshed baseUpdatedAt');
  assert.strictEqual(sandbox.__masterConflictLatched, false, 'masterConflictLatched must be false after successful retry');
  console.log('test_conflict_retry.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
