'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Phase 3 & 4: EntityApi Client Helper Tests ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/entity-api.js'), 'utf8');
const calls = [];
let conflictNext = false;

const sandbox = {
  Object, Array, String, Number, Boolean, Error, JSON, Promise, encodeURIComponent,
  PHARMA_API_BASE: 'https://api.example.test',
  localStorage: { getItem: (k) => (k === 'pharma_jwt' ? 'tok_ent' : null) },
  sessionStorage: { getItem: () => null },
  fetch: async (url, opts = {}) => {
    calls.push({ url, opts });
    if (conflictNext) {
      conflictNext = false;
      return { ok: false, status: 409, json: async () => ({ error: 'Conflict', code: 'VERSION_CONFLICT' }) };
    }
    if (url.includes('/api/users/me')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, user: { id: 'u1', name: 'New' } }) };
    }
    if (url.includes('/api/settings')) {
      return { ok: true, status: 200, json: async () => ({ settings: { a: 1 }, version: 2 }) };
    }
    if (url.includes('/api/reference/doctors')) {
      return { ok: true, status: 200, json: async () => ({ entity: 'doctors', totalRows: 45, rows: [] }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  }
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox);

(async () => {
  assert.strictEqual(sandbox.EntityApi.isEnabled(), false);
  sandbox.PHARMA_ENTITY_API = true;
  assert.strictEqual(sandbox.EntityApi.isEnabled(), true);

  const me = await sandbox.EntityApi.updateMe({ name: 'New' });
  assert.strictEqual(me.user.name, 'New');
  assert.strictEqual(calls[0].opts.headers.Authorization, 'Bearer tok_ent');

  const s = await sandbox.EntityApi.getSettings();
  assert.strictEqual(s.version, 2);

  conflictNext = true;
  let err = null;
  try {
    await sandbox.EntityApi.saveSettings({ a: 2 }, 1);
  } catch (e) {
    err = e;
  }
  assert.ok(err && err.status === 409 && err.code === 'VERSION_CONFLICT');

  const docs = await sandbox.EntityApi.getReference('doctors', { limit: 10 });
  assert.strictEqual(docs.totalRows, 45);
  assert.ok(calls[calls.length - 1].url.includes('/api/reference/doctors?limit=10'));

  console.log('test_entity_api_client.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
