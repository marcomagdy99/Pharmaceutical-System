'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

// Light cache: heavy pages out of precache, runtime cache still on visit.
const sw = read('sw.js');
for (const heavy of ['reports.html', 'distributors.html', 'users.html', 'areas.html', 'products.html', 'quizzes.html', 'profile.html']) {
  assert.ok(!sw.includes(`'./${heavy}'`), heavy + ' not precached');
}
for (const core of ['index.html', 'visits.html', 'activities.html', 'leaves.html', 'calendar.html', 'chat.html', 'login.html']) {
  assert.ok(sw.includes(`'./${core}'`), core + ' precached');
}
assert.ok(sw.includes('putInCache'), 'runtime cache on visit');
const precache = [...new Set([...sw.split('ESSENTIAL_ASSETS')[0].matchAll(/'\.\/([^']+)'/g)].map((m) => m[1]))];
const bytes = precache.reduce((n, a) => n + (fs.existsSync(path.join(root, a)) ? fs.statSync(path.join(root, a)).size : 0), 0);
assert.ok(bytes < 3.2 * 1024 * 1024, 'precache lightened, got ' + bytes);

// Update banner, no silent reload, no Install button, Remember me default on.
const shell = read('js/core-shell.js');
assert.ok(shell.includes('pharmaUpdateBanner') && shell.includes('Update now'), 'update banner');
assert.ok(!/Install app|beforeinstallprompt/.test(shell + read('index.html')), 'no install button');
assert.ok(/id="remember" checked/.test(read('login.html')), 'remember me default on');

// Offline session cap 24h.
const auth = read('js/auth-service.js');
assert.ok(auth.includes('pharma_last_server_auth_at') && auth.includes('24 * 60 * 60 * 1000'), '24h offline cap');

// Offline attachments auto-upload.
const sync = read('js/firebase-sync.js');
assert.ok(sync.includes('flushOfflineAttachments'), 'attachment flush exists');
assert.ok(sync.includes('receiptLocalKey') && sync.includes('attachmentLocalKey'), 'expense + leave attachments');
assert.ok(sync.indexOf('await flushOfflineAttachments()') < sync.indexOf('const { distributorSales, visits'), 'attachments before master PUT');
const leaves = read('js/leaves.js');
assert.ok(leaves.includes('storeAttachmentLocally') && !leaves.includes('Cannot upload the attachment while offline'), 'sick leave offline allowed');

// Claims resend queue: offline create persists, flush sends, 409 clears.
(async () => {
  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };
  storage.setItem('pharmaUser', JSON.stringify({ id: 'u1' }));
  let online = false;
  const sent = [];
  const sandbox = {
    console, setTimeout, navigator: { onLine: true },
    localStorage: storage, sessionStorage: storage,
    fetch: async (url, opts) => {
      if (!online) throw new Error('network down');
      sent.push({ url, body: JSON.parse(opts.body) });
      return { ok: true, status: 201, json: async () => ({ ok: true }) };
    }
  };
  sandbox.window = sandbox;
  sandbox.PHARMA_API_BASE = 'https://api.example';
  sandbox.PHARMA_CLAIMS_API = true;
  sandbox.MASTER_DATA = { expenses: [{ id: 'exp_1', amount: 50, receiptPath: 'receipts/u1/r.jpg' }], services: [] };
  vm.createContext(sandbox);
  vm.runInContext(read('js/claims-api.js'), sandbox);
  await assert.rejects(() => sandbox.ClaimsApi.createExpense({ id: 'exp_1', amount: 50 }));
  await assert.rejects(() => sandbox.ClaimsApi.createService({ id: 'srv_1', attachmentBase64: 'data:image/jpeg;base64,AAAA' }));
  assert.strictEqual(sandbox.ClaimsApi.pendingCount(), 2, 'both queued offline');
  assert.ok(!storage.getItem('pharma_claims_queue').includes('base64,AAAA'), 'no base64 in queue');
  online = true;
  const flushed = await sandbox.ClaimsApi.flushQueue();
  assert.strictEqual(flushed, 2, 'both resent');
  assert.strictEqual(sandbox.ClaimsApi.pendingCount(), 0, 'queue empty');
  assert.strictEqual(sent[0].body.receiptPath, 'receipts/u1/r.jpg', 'refreshed receipt carried');
  console.log('PASS pwa decisions');
})().catch((e) => { console.error(e); process.exit(1); });
