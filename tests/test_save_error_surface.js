'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Fix 8 (H6): Surface Save Rejection Error Tests ===');

const syncSrc = fs.readFileSync(path.resolve(__dirname, '../js/firebase-sync.js'), 'utf8');
const storage = {
  pharma_jwt: 'fake_jwt_token',
  pharma_master_updated_at_iso: '2026-12-20T10:00:00.000Z'
};
const bannerMessages = [];
const serverErrorText = 'Access Denied: line_manager cannot decide pending_dm on expenses.';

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
  MASTER_DATA: { users: [{ id: 'u1' }], expenses: [{ id: 'e1' }] },
  showSaveFailureBanner: (msg) => { bannerMessages.push(msg); },
  fetch: async (_url, opts = {}) => {
    if ((opts.method || 'GET').toUpperCase() === 'PUT') {
      return {
        ok: false,
        status: 403,
        json: async () => ({ error: serverErrorText })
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
  assert.strictEqual(bannerMessages.length, 1, 'showSaveFailureBanner must be called once on 403');
  assert.strictEqual(bannerMessages[0], serverErrorText, 'Banner must receive exact server error string');
  assert.strictEqual(sandbox.__saveFailed.status, 403);
  assert.strictEqual(sandbox.__saveFailed.message, serverErrorText);
  console.log('test_save_error_surface.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
