'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Review M5: the login form sends the password exactly as typed ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/login.js'), 'utf8');

const fields = { email: 'rep@example.test', password: ' Passw0rd1 ' };
const sent = [];
const element = (id) => {
  if (!(id in fields)) return null;
  return {
    get value() { return fields[id]; },
    set value(v) { fields[id] = v; },
    checked: true,
    classList: { add() {}, remove() {} },
    addEventListener() {},
    setAttribute() {},
    focus() {}
  };
};

const sandbox = {
  console: { log() {}, warn() {}, error() {}, info() {} },
  document: {
    getElementById: element,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    createElement: () => element('email'),
    body: { classList: { add() {}, remove() {} } },
    documentElement: { classList: { add() {}, remove() {} }, setAttribute() {} }
  },
  navigator: { onLine: true, userAgent: 'node' },
  location: { href: 'https://app.example.test/login.html', pathname: '/login.html', replace() {}, reload() {} },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  fetch: async (url, opts = {}) => {
    sent.push({ url: String(url), body: opts.body ? JSON.parse(opts.body) : null });
    return { ok: true, status: 200, json: async () => ({ token: 'jwt', user: { id: 'u1', role: 'medical_rep' } }) };
  },
  setTimeout: (fn) => { if (typeof fn === 'function') fn(); return 0; },
  clearTimeout() {},
  setInterval: () => 0,
  clearInterval() {},
  addEventListener() {},
  dispatchEvent() {},
  CustomEvent: function (t, o) { this.type = t; this.detail = o && o.detail; },
  showToast() {},
  alert() {},
  USE_SUPABASE_BACKEND: true,
  PHARMA_API_BASE: 'https://api.example.test',
  Promise,
  URLSearchParams
};
sandbox.window = sandbox;
sandbox.window.translations = {};
sandbox.window.AuthService = null;
sandbox.window.MASTER_DATA = { users: [] };

const context = vm.createContext(sandbox);
vm.runInContext(src, context, { filename: 'js/login.js' });

(async () => {
  await context.handleLogin();
  const loginCall = sent.find((c) => c.url.endsWith('/api/auth/login'));
  assert.ok(loginCall, 'the login request must be sent');
  assert.strictEqual(loginCall.body.email, 'rep@example.test', 'the email is still trimmed and lowercased');
  assert.strictEqual(loginCall.body.password, ' Passw0rd1 ', 'the password must not be trimmed');
  console.log('PASS: the password is sent as typed, the email is still normalised');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
