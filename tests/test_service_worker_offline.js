'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Review L7: the service worker fails closed ===');

const src = fs.readFileSync(path.resolve(__dirname, '../sw.js'), 'utf8');

function loadWorker({ failAsset } = {}) {
  const handlers = {};
  const cached = new Map();
  const cache = {
    add: async (url) => {
      if (failAsset && String(url).includes(failAsset)) throw new Error('network down');
      cached.set(url, { url: url });
    },
    put: async (req, res) => { cached.set(req.url || req, res); }
  };
  const sandbox = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    self: {
      addEventListener: (type, handler) => { handlers[type] = handler; },
      skipWaiting: () => Promise.resolve(),
      clients: { claim: () => Promise.resolve() },
      location: { origin: 'https://app.example.test' }
    },
    caches: {
      open: async () => cache,
      keys: async () => [],
      delete: async () => true,
      match: async (req) => cached.get(typeof req === 'string' ? req : req.url) || null
    },
    fetch: async () => { throw new Error('offline'); },
    Response: function Response(body, init) { this.body = body; this.status = (init && init.status) || 200; },
    URL,
    Promise
  };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'sw.js' });
  return { handlers, cached };
}

(async () => {
  // 1. Every asset caches -> install succeeds
  const healthy = loadWorker();
  let settled = null;
  await healthy.handlers.install({ waitUntil: (p) => { settled = p; } });
  await settled;

  // 2. One asset fails -> install rejects instead of installing an empty cache
  const broken = loadWorker({ failAsset: 'js/app.js' });
  let brokenPromise = null;
  await broken.handlers.install({ waitUntil: (p) => { brokenPromise = p; } });
  let rejected = false;
  try {
    await brokenPromise;
  } catch (e) {
    rejected = true;
  }
  assert.ok(rejected, 'install must fail when an asset cannot be cached');

  // 3. Offline navigation to a page that is not cached answers 503, not the dashboard shell
  const offline = loadWorker();
  offline.cached.set('./index.html', { url: './index.html', status: 200 });
  let respondPromise = null;
  await offline.handlers.fetch({
    request: { method: 'GET', url: 'https://app.example.test/users.html', headers: { get: () => 'text/html' } },
    respondWith: (p) => { respondPromise = p; }
  });
  const pageResponse = await respondPromise;
  assert.strictEqual(pageResponse.status, 503, 'an uncached page must not be answered with the app shell');

  // 4. The app shell itself still falls back to index.html
  let shellPromise = null;
  await offline.handlers.fetch({
    request: { method: 'GET', url: 'https://app.example.test/index.html', headers: { get: () => 'text/html' } },
    respondWith: (p) => { shellPromise = p; }
  });
  const shellResponse = await shellPromise;
  assert.strictEqual(shellResponse.status, 200);

  console.log('PASS: the worker installs only when it has something to serve, and offline pages say so');
})().catch((err) => { console.error(err); process.exit(1); });
