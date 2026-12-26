'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Review H4: a duplicate user is not written to the directory ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/users.js'), 'utf8');

function makeContext(fetchImpl) {
  const toasts = [];
  const saved = [];
  const fields = {
    userId: '',
    uName: 'New Person',
    uEmail: 'taken@example.test',
    uCode: 'EMP-9',
    uRole: 'Rep',
    uManager: '',
    uPhone: '01000000000',
    uHireDate: '2026-01-01',
    uPassword: 'Passw0rd1',
    uDailyTarget: '8'
  };
  const element = (id) => ({
    get value() { return fields[id] !== undefined ? fields[id] : ''; },
    set value(v) { fields[id] = v; },
    checked: false,
    setAttribute() {},
    addEventListener() {},
    classList: { add() {}, remove() {}, toggle() {} }
  });
  const sandbox = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    document: {
      getElementById: (id) => (id in fields ? element(id) : (id === 'uManager' ? element(id) : null)),
      querySelectorAll: () => [],
      addEventListener() {},
      createElement: () => element('tmp'),
      body: { classList: { add() {}, remove() {} } }
    },
    navigator: { onLine: true },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: {
      getItem: (k) => (k === 'pharma_jwt' ? 'fake_jwt' : null),
      setItem() {},
      removeItem() {}
    },
    fetch: fetchImpl,
    setTimeout: (fn) => { if (typeof fn === 'function') fn(); return 0; },
    clearTimeout() {},
    setInterval: () => 0,
    clearInterval() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    CustomEvent: function (t, o) { this.type = t; this.detail = o && o.detail; },
    showToast: (msg, type) => { toasts.push({ msg, type }); },
    USE_SUPABASE_BACKEND: true,
    PHARMA_API_BASE: 'https://api.example.test',
    normalizeRole: (r) => {
      const map = {
        Admin: 'admin', GM: 'general_manager', BU: 'business_unit', LM: 'line_manager',
        DM: 'district_manager', Rep: 'medical_rep', PM: 'product_manager', HR: 'hr'
      };
      return map[r] || String(r || '').toLowerCase();
    },
    hasAnyRole: (roles, u) => roles.includes(String(u && u.role || '').toLowerCase()),
    hashPassword: async () => 'hashed',
    genId: () => 'u_generated'
  };
  sandbox.window = sandbox;
  sandbox.window.store = {
    users: {
      getAll: () => [],
      getById: () => null,
      save: (u) => { saved.push(u); },
      syncAreasFromStore() {}
    },
    areas: { getAll: () => [], getById: () => null, save() {}, unassignRep() {} },
    productLines: { getAll: () => [] },
    companySettings: { get: () => ({}) }
  };
  sandbox.window.checkAuth = () => ({ id: 'u_admin', role: 'admin', name: 'Admin' });
  sandbox.window.MASTER_DATA = { users: [] };
  sandbox.window.getSystemDate = () => new Date('2026-12-21T10:00:00Z');
  sandbox.window.getSystemTodayStr = () => '2026-12-21';
  const context = vm.createContext(sandbox);
  vm.runInContext(src, context, { filename: 'js/users.js' });
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../js/users-areas.js'), 'utf8'), context, { filename: 'js/users-areas.js' });
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../js/users-render.js'), 'utf8'), context, { filename: 'js/users-render.js' });
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../js/users-form.js'), 'utf8'), context, { filename: 'js/users-form.js' });
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../js/users-actions.js'), 'utf8'), context, { filename: 'js/users-actions.js' });
  return { sandbox, toasts, saved };
}

(async () => {
  // 1. POST /api/users answers 409 -> the save stops, nothing is added locally
  const conflict = makeContext(async (url, opts = {}) => {
    if (String(url).endsWith('/api/users') && (opts.method || 'GET') === 'POST') {
      return { ok: false, status: 409, json: async () => ({ error: 'Email or employee code already exists.' }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  });
  await conflict.sandbox.window.userMgmt._saveUserInner();
  assert.strictEqual(conflict.saved.length, 0, 'a 409 must not write a user record into the directory');
  assert.ok(
    conflict.toasts.some((t) => t.type === 'error' && /already exists/i.test(t.msg)),
    `expected an error toast, got ${JSON.stringify(conflict.toasts)}`
  );

  // 2. A successful create still saves
  const created = makeContext(async (url, opts = {}) => {
    if (String(url).endsWith('/api/users') && (opts.method || 'GET') === 'POST') {
      return { ok: true, status: 201, json: async () => ({ data: { id: 'u_new' } }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  });
  await created.sandbox.window.userMgmt._saveUserInner();
  assert.strictEqual(created.saved.length, 1, 'a successful create must still save the user');
  assert.strictEqual(created.saved[0].id, 'u_new');

  console.log('PASS: 409 stops user creation; a real create still saves');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
