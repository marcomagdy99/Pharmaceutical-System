'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Phase 2 Step 4: ClaimsApi Frontend Helper Tests ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/claims-api.js'), 'utf8');
const calls = [];
let conflictNext = false;

const sandbox = {
  Object, Array, String, Number, Boolean, Error, JSON, Promise, encodeURIComponent,
  PHARMA_API_BASE: 'https://api.example.test',
  localStorage: { getItem: (k) => (k === 'pharma_jwt' ? 'tok_p2' : null) },
  sessionStorage: { getItem: () => null },
  fetch: async (url, opts = {}) => {
    calls.push({ url, opts });
    if (conflictNext) {
      conflictNext = false;
      return { ok: false, status: 409, json: async () => ({ error: 'Status conflict', code: 'STATUS_CONFLICT' }) };
    }
    if (url.includes('/api/expenses/e1/decision')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, expense: { id: 'e1', status: 'pending_lm' } }) };
    }
    if (url.includes('/api/services/s1/shares/sh1/decision')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, share: { id: 'sh1', status: 'approved' } }) };
    }
    if (url.includes('/api/expenses')) {
      return { ok: true, status: 200, json: async () => ({ rows: [{ id: 'e1' }] }) };
    }
    return { ok: true, status: 200, json: async () => ({ rows: [] }) };
  }
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox);

(async () => {
  // 1. Flag defaults to false
  assert.strictEqual(sandbox.ClaimsApi.isEnabled(), false);
  sandbox.PHARMA_CLAIMS_API = true;
  assert.strictEqual(sandbox.ClaimsApi.isEnabled(), true);

  // 2. Lists expenses with bearer auth
  const list = await sandbox.ClaimsApi.listExpenses({ status: 'pending_dm', limit: 20 });
  assert.strictEqual(list.rows.length, 1);
  assert.strictEqual(calls[0].opts.headers.Authorization, 'Bearer tok_p2');
  assert.ok(calls[0].url.includes('status=pending_dm'));

  // 3. Decision sends expectedStatus and surfaces 409 STATUS_CONFLICT code
  const ok = await sandbox.ClaimsApi.decideExpense('e1', 'pending_lm', 'pending_dm', 'ok');
  assert.strictEqual(ok.expense.status, 'pending_lm');

  conflictNext = true;
  let caught = null;
  try {
    await sandbox.ClaimsApi.decideExpense('e1', 'approved', 'pending_dm');
  } catch (e) {
    caught = e;
  }
  assert.ok(caught && caught.status === 409 && caught.code === 'STATUS_CONFLICT');

  // 4. Share decision hits exact share endpoint
  const shOk = await sandbox.ClaimsApi.decideServiceShare('s1', 'sh1', 'approved', 'pending_lm');
  assert.strictEqual(shOk.share.status, 'approved');

  console.log('test_claims_api_client.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
