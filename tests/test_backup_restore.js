'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Fix 20 (M10): Backup Restore Preserves Absent Tables ===');

const profileSrc = fs.readFileSync(path.resolve(__dirname, '../js/profile.js'), 'utf8');

const toasts = [];
const confirmPrompts = [];
let nextFileText = '';
const storage = {
  pharmaUser: JSON.stringify({ id: 'u_admin', role: 'admin', name: 'Admin' }),
  pharmaLang: 'en'
};

class MockFileReader {
  readAsText() {
    if (typeof this.onload === 'function') {
      this._done = this.onload({ target: { result: nextFileText } });
    }
  }
}

const sandbox = {
  console: { log() {}, warn() {}, error() {} },
  Date,
  Math,
  JSON,
  Array,
  Object,
  String,
  Number,
  Boolean,
  Set,
  Map,
  Promise,
  Error,
  FileReader: MockFileReader,
  setTimeout: () => 0,
  clearTimeout: () => {},
  pharmaConfirm: async (msg) => { confirmPrompts.push(String(msg)); return true; },
  showToast: (msg, type) => { toasts.push({ msg: String(msg), type }); },
  checkAuth: () => ({ id: 'u_admin', role: 'admin', name: 'Admin' }),
  currentUser: { id: 'u_admin', role: 'admin', name: 'Admin' },
  saveDataToStorage: () => {},
  saveSalesDataToStorage: () => {},
  pushLocalToCloud: async () => {},
  pushSalesToCloud: async () => {},
  location: { reload() {}, pathname: '/profile.html' },
  localStorage: {
    get length() { return Object.keys(storage).length; },
    key(i) { return Object.keys(storage)[i] || null; },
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
    readyState: 'loading',
    addEventListener() {},
    getElementById() { return null; },
    querySelectorAll() { return []; },
    createElement() { return { click() {}, style: {} }; },
    body: { appendChild() {}, removeChild() {} }
  },
  Blob: class Blob {},
  URL: { createObjectURL() { return 'blob:test'; }, revokeObjectURL() {} },
  MASTER_DATA: {
    users: [{ id: 'u_admin', role: 'admin' }],
    doctors: [{ id: 'd_old' }],
    expenses: [{ id: 'exp_keep_me', amount: 500 }],
    services: [{ id: 'srv_keep_me', cost: 200 }],
    distributorSales: [{ id: 'ds_keep_me', month: '2026-12', value: 100 }]
  }
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(profileSrc, sandbox);

async function main() {
  const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
assert.strictEqual(typeof sandbox.handleDatabaseRestore, 'function', 'handleDatabaseRestore must be defined');

// 1. Partial backup missing `expenses` (has 4 valid tables) keeps existing `expenses`
nextFileText = JSON.stringify({
  masterData: {
    users: [{ id: 'u_admin', role: 'admin' }, { id: 'u_new', role: 'medical_rep' }],
    doctors: [{ id: 'd_new' }],
    pharmacies: [{ id: 'p_new' }],
    areas: [{ id: 'a_new' }]
  }
});
await sandbox.handleDatabaseRestore({ target: { files: [{ name: 'backup.json' }], value: 'backup.json' } });
  await flush();

assert.strictEqual(sandbox.MASTER_DATA.users.length, 2, 'Present table users must be replaced');
assert.strictEqual(sandbox.MASTER_DATA.doctors[0].id, 'd_new', 'Present table doctors must be replaced');
assert.strictEqual(sandbox.MASTER_DATA.expenses.length, 1, 'Absent table expenses must be preserved');
assert.strictEqual(sandbox.MASTER_DATA.expenses[0].id, 'exp_keep_me', 'Existing expense must remain intact');
assert.strictEqual(sandbox.MASTER_DATA.services[0].id, 'srv_keep_me', 'Existing service must remain intact');
assert.ok(
  confirmPrompts.some((p) => p.includes('users (2)') && p.includes('doctors (1)')),
  'Confirm prompt must list replaced tables with row counts'
);

// 2. Incomplete backup with only 2 array tables is refused
toasts.length = 0;
nextFileText = JSON.stringify({
  masterData: {
    users: [{ id: 'u_bad' }],
    doctors: [{ id: 'd_bad' }]
  }
});
await sandbox.handleDatabaseRestore({ target: { files: [{ name: 'tiny.json' }], value: 'tiny.json' } });
  await flush();

assert.strictEqual(sandbox.MASTER_DATA.users.length, 2, 'Refused 2-table backup must not overwrite users');
assert.ok(
  toasts.some((t) => t.type === 'error' && t.msg.toLowerCase().includes('incomplete')),
  'Refused 2-table backup must show an error toast mentioning incomplete backup'
);

console.log('test_backup_restore.js PASSED');
}
main().catch((e) => { console.error(e); process.exit(1); });
