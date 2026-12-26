'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Perf batch 1: SW stale-while-revalidate + lean precache ===');

const swSrc = fs.readFileSync(path.resolve(__dirname, '../sw.js'), 'utf8');
const shellSrc = fs.readFileSync(path.resolve(__dirname, '../js/core-shell.js'), 'utf8');

// Heavy first-use files are runtime-cached, not precached.
for (const heavy of ['xlsx.full.min.js', 'egypt-bricks-data.js', 'shared-report.js', 'coverage-report.js']) {
  assert.ok(!swSrc.includes(`'./js/${heavy}'`), `${heavy} must not be in the precache list`);
}
// Core modules every page needs are precached.
for (const core of ['core-time', 'core-default-data', 'core-persistence', 'core-helpers', 'core-engines', 'core-nav', 'core-shell']) {
  assert.ok(swSrc.includes(`'./js/${core}.js'`), `${core}.js must be precached`);
}
// Chat engine must not load on the login page.
assert.ok(/login\\\.html\$\/i\.test\(window\.location\.pathname/.test(shellSrc), 'chat loader must skip login.html');

function loadWorker({ networkFails = false } = {}) {
  const handlers = {};
  const cached = new Map();
  const cache = {
    add: async (url) => { cached.set(String(url), { url: String(url), status: 200 }); },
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
    fetch: async (req) => {
      if (networkFails) throw new Error('offline');
      return {
        status: 200, type: 'basic', url: req.url,
        headers: { get: () => '' },
        clone() { return this; }
      };
    },
    Response: function Response(body, init) { this.body = body; this.status = (init && init.status) || 200; },
    URL,
    Promise
  };
  vm.createContext(sandbox);
  vm.runInContext(swSrc, sandbox, { filename: 'sw.js' });
  return { handlers, cached };
}

(async () => {
  // A cached versioned asset is served from cache even while online (SWR),
  // and the background refresh still updates the cache entry.
  const w = loadWorker();
  const assetUrl = 'https://app.example.test/js/app.js?v=v2.0.6';
  w.cached.set(assetUrl, { url: assetUrl, status: 200, stale: true });
  let respondPromise = null;
  let waitPromise = null;
  await w.handlers.fetch({
    request: { method: 'GET', url: assetUrl, mode: 'script', headers: { get: () => '*/*' } },
    respondWith: (p) => { respondPromise = p; },
    waitUntil: (p) => { waitPromise = p; }
  });
  const res = await respondPromise;
  assert.strictEqual(res.stale, true, 'cached asset must answer immediately (stale-while-revalidate)');
  await waitPromise;
  assert.ok(!w.cached.get(assetUrl).stale, 'background revalidate must refresh the cache entry');

  // An uncached heavy asset is fetched from network and runtime-cached.
  const xlsxUrl = 'https://app.example.test/js/xlsx.full.min.js?v=v2.0.6';
  let respond2 = null;
  await w.handlers.fetch({
    request: { method: 'GET', url: xlsxUrl, mode: 'script', headers: { get: () => '*/*' } },
    respondWith: (p) => { respond2 = p; },
    waitUntil: () => {}
  });
  const res2 = await respond2;
  assert.strictEqual(res2.status, 200);
  assert.ok(w.cached.has(xlsxUrl), 'first online use must runtime-cache the heavy asset');

  // HTML stays network-first: online it returns the network copy, not cache.
  const pageUrl = 'https://app.example.test/login.html';
  w.cached.set(pageUrl, { url: pageUrl, status: 200, stale: true });
  let respond3 = null;
  await w.handlers.fetch({
    request: { method: 'GET', url: pageUrl, mode: 'navigate', headers: { get: () => 'text/html' } },
    respondWith: (p) => { respond3 = p; },
    waitUntil: () => {}
  });
  const res3 = await respond3;
  assert.ok(!res3.stale, 'HTML must come from the network when online');

  console.log('PASS: assets serve stale-while-revalidate, HTML network-first, precache lean');
})().catch((err) => { console.error(err); process.exit(1); });
