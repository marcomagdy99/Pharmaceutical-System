/**
 * One missing optional asset must not cost the app its offline support.
 *
 * The install cached every asset and threw if any of them failed, which is right for
 * the shell and wrong for the other eighty-five: a single 404 left the app with no
 * service worker at all. The shell still fails closed.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const repoRoot = path.resolve(__dirname, '..');
const swSource = fs.readFileSync(path.join(repoRoot, 'sw.js'), 'utf8');

function loadServiceWorker({ failUrls = [] } = {}) {
  const listeners = {};
  const cached = [];
  const warnings = [];
  const cache = {
    add: async (url) => {
      if (failUrls.includes(url)) throw new Error(`404 ${url}`);
      cached.push(url);
    },
    put: async () => {},
    match: async () => null
  };
  const sandbox = {
    console: { log() {}, warn: (...args) => warnings.push(args.join(' ')), error() {}, info() {} },
    Promise,
    URL,
    Response: function Response(body, init) { this.body = body; this.status = (init && init.status) || 200; },
    fetch: async () => ({ ok: true, status: 200, headers: { get: () => '' }, clone() { return this; } }),
    caches: {
      open: async () => cache,
      keys: async () => [],
      delete: async () => true,
      match: async () => null
    },
    self: {
      addEventListener: (type, fn) => { listeners[type] = fn; },
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
      location: { origin: 'https://app.example.test' }
    }
  };
  sandbox.self.self = sandbox.self;
  sandbox.self.caches = sandbox.caches;
  vm.runInNewContext(swSource, sandbox, { filename: 'sw.js' });
  return { listeners, cached, warnings };
}

async function runInstall(sw) {
  let promise = null;
  sw.listeners.install({ waitUntil: (p) => { promise = p; } });
  assert.ok(promise, 'install registered work');
  return promise;
}

(async () => {
  const all = /const ASSETS_TO_CACHE = \[([\s\S]*?)\];/.exec(swSource)[1]
    .split('\n')
    .map((line) => line.trim().replace(/^'|',?$/g, ''))
    .filter((line) => line && line !== ']');
  assert.ok(all.length > 20, `the asset list is read (${all.length})`);

  let baseline = 0;
  // 1. Every asset caches: install succeeds and caches them all.
  {
    const sw = loadServiceWorker();
    await runInstall(sw);
    baseline = sw.cached.length;
    assert.ok(baseline > 50, `every asset is cached (${baseline})`);
    assert.ok(sw.cached.includes('./index.html'), 'the shell is cached');
    assert.ok(sw.cached.some((u) => u.startsWith('./js/app.js?v=')), 'the app script is cached under its versioned URL');
  }
  console.log('ok 1 - a clean install caches everything');

  // 2. One optional asset fails: the install still succeeds.
  {
    const optional = all.find((u) => /egypt-bricks-data|webfonts|xlsx/.test(u)) || all[all.length - 1];
    const sw = loadServiceWorker({ failUrls: [optional] });
    await runInstall(sw);
    assert.strictEqual(sw.cached.length, baseline - 1, 'the rest is cached');
    assert.ok(sw.warnings.some((w) => /optional asset/.test(w) && w.includes(optional)), 'the failure is reported');
  }
  console.log('ok 2 - one failed optional asset no longer aborts the install');

  // 3. The shell fails closed: a page that will not cache aborts the install.
  {
    const sw = loadServiceWorker({ failUrls: ['./index.html'] });
    let error = null;
    try {
      await runInstall(sw);
    } catch (err) {
      error = err;
    }
    assert.ok(error, 'the install must fail when the shell cannot be cached');
    assert.ok(/app shell/.test(String(error.message)), String(error.message));
  }
  console.log('ok 3 - a shell asset that will not cache still fails the install');

  // 4. The shell list is a subset of the assets being cached.
  {
    const essentials = /const ESSENTIAL_ASSETS = \[([\s\S]*?)\];/.exec(swSource)[1]
      .split('\n')
      .map((line) => line.trim().replace(/^'|',?$/g, ''))
      .filter(Boolean);
    assert.ok(essentials.length >= 5, 'the shell list exists');
    essentials.forEach((url) => assert.ok(all.includes(url), `${url} is in the cache list`));
  }
  console.log('ok 4 - the shell list only names assets that are cached');

  console.log('\nAll service worker install tests passed.');
})().catch((err) => {
  console.error('FAIL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
