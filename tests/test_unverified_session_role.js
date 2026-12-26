'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Review L11: an unverified session carries no role ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/core-time.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-default-data.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-persistence.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-helpers.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-engines.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-nav.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-shell.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/app.js'), 'utf8');

function loadApp(sessionJson, users) {
  const store = {};
  const sandbox = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    document: {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
      createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {}, appendChild() {}, onload: null, onerror: null }),
      head: { appendChild() {} },
      querySelector: () => null,
      body: { classList: { add() {}, remove() {}, toggle() {} }, appendChild() {} },
      documentElement: { classList: { add() {}, remove() {} }, setAttribute() {} },
      readyState: 'loading'
    },
    navigator: { onLine: true, userAgent: 'node' },
    location: { href: 'https://app.example.test/dashboard.html', pathname: '/dashboard.html', replace() {}, reload() {} },
    localStorage: {
      getItem: (k) => (k === 'pharmaUser' ? sessionJson : (store[k] !== undefined ? store[k] : null)),
      setItem: (k, v) => { store[k] = v; },
      removeItem: (k) => { delete store[k]; }
    },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }),
    setTimeout: (fn) => { if (typeof fn === 'function') fn(); return 0; },
    clearTimeout() {},
    setInterval: () => 0,
    clearInterval() {},
    addEventListener() {},
    dispatchEvent() {},
    CustomEvent: function (t, o) { this.type = t; this.detail = o && o.detail; },
    alert() {},
    showToast() {},
    Promise,
    URL,
    URLSearchParams,
    USE_SUPABASE_BACKEND: true,
    PHARMA_API_BASE: 'https://api.example.test',
    MASTER_DATA: { users: users }
  };
  sandbox.window = sandbox;
  sandbox.window.AuthService = null;

  const context = vm.createContext(sandbox);
  vm.runInContext(src, context, { filename: 'js/app.js' });
  // The directory is what decides the role; pin it for the case under test.
  context.getRegisteredUsers = () => users;
  return context;
}

// 1. Directory not loaded yet: the claimed admin role is dropped
const pending = loadApp(JSON.stringify({ id: 'u_1', name: 'X', role: 'admin', title: 'Admin' }), []);
const unverified = pending.checkAuth();
assert.ok(unverified, 'the session is still returned so the app can render');
assert.strictEqual(unverified._unverified, true);
assert.strictEqual(unverified.role, '', 'an unverified session must not carry a role');

// 2. Once the directory is loaded, a real admin keeps the role
const verified = loadApp(JSON.stringify({ id: 'u_1', name: 'X', role: 'admin', title: 'Admin' }), [{ id: 'u_1', name: 'X', role: 'admin' }]);
const confirmed = verified.checkAuth();
assert.ok(confirmed);
assert.notStrictEqual(confirmed.role, '', 'a confirmed session keeps its role');
assert.ok(!confirmed._unverified);

console.log('PASS: an unverified session is least-privileged, a confirmed one is unchanged');
