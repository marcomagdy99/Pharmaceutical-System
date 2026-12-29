'use strict';
const assert = require('assert');

console.log('=== Phase 4: Settings Version & Reference Read Route Tests ===');

const dbPath = require.resolve('../backend/src/config/db');
const authMwPath = require.resolve('../backend/src/middleware/auth');
const settingsPath = require.resolve('../backend/src/routes/settings');
const refPath = require.resolve('../backend/src/routes/reference');

let mockSettingsRow = { settings: { companyName: 'PharmaCare' }, version: 2, updated_at: '2026-12-21T15:00:00Z' };

function makeClient() {
  return {
    query: async (sql, params = []) => {
      const s = String(sql);
      if (/BEGIN|COMMIT|ROLLBACK/i.test(s)) return { rows: [] };
      if (s.includes('FROM company_settings WHERE id')) return { rows: [mockSettingsRow] };
      if (s.includes('INSERT INTO company_settings')) {
        mockSettingsRow = {
          settings: JSON.parse(params[0]),
          version: params[1],
          updated_at: '2026-12-21T15:20:00Z'
        };
        return { rows: [mockSettingsRow] };
      }
      if (s.includes("key = 'master_data'")) return { rows: [{ payload: { companySettings: {} } }] };
      return { rows: [] };
    },
    release() {}
  };
}

delete require.cache[settingsPath];
delete require.cache[refPath];
require.cache[authMwPath] = {
  id: authMwPath,
  filename: authMwPath,
  loaded: true,
  exports: {
    normalizeRole: (role) => String(role || '').toLowerCase().trim(),
    requireAuth: (req, _res, next) => next(),
    requireRoles: (allowed) => (req, res, next) => {
      const r = String((req.user && req.user.role) || '').toLowerCase();
      if (!allowed.includes(r)) return res.status(403).json({ error: 'Forbidden' });
      next();
    }
  }
};
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    query: async (sql) => {
      const s = String(sql);
      if (s.includes('SELECT COUNT(*)')) return { rows: [{ cnt: 2 }] };
      if (s.includes('FROM doctors')) return { rows: [{ id: 'd1', name: 'Dr A' }, { id: 'd2', name: 'Dr B' }] };
      if (s.includes('FROM company_settings')) return { rows: [mockSettingsRow] };
      return { rows: [] };
    },
    pool: { connect: async () => makeClient() }
  }
};

const settingsRouter = require('../backend/src/routes/settings');
const refRouter = require('../backend/src/routes/reference');

function runChain(router, method, routePath, req) {
  const layer = router.stack.find((l) => l.route && l.route.path === routePath && l.route.methods[method]);
  assert.ok(layer, `${method.toUpperCase()} ${routePath} must exist`);
  const fns = layer.route.stack.map((s) => s.handle);
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(c) { this.statusCode = c; return this; },
      json(b) { resolve({ status: this.statusCode, body: b }); }
    };
    let i = 0;
    const next = () => { const fn = fns[i++]; if (fn) fn(req, res, next); };
    next();
  });
}

(async () => {
  // 1. Non-admin cannot PUT /api/settings
  const repPut = await runChain(settingsRouter, 'put', '/', {
    user: { id: 'u_rep', role: 'medical_rep' },
    body: { settings: { x: 1 }, version: 2 }
  });
  assert.strictEqual(repPut.status, 403);

  // 2. Stale version returns 409 VERSION_CONFLICT
  const stalePut = await runChain(settingsRouter, 'put', '/', {
    user: { id: 'u_adm', role: 'admin' },
    body: { settings: { x: 1 }, version: 1 }
  });
  assert.strictEqual(stalePut.status, 409);
  assert.strictEqual(stalePut.body.code, 'VERSION_CONFLICT');

  // 3. Matching version succeeds and bumps version to 3
  const okPut = await runChain(settingsRouter, 'put', '/', {
    user: { id: 'u_adm', role: 'admin', email: 'a@t.com' },
    body: { settings: { companyName: 'New' }, version: 2 }
  });
  assert.strictEqual(okPut.status, 200);
  assert.strictEqual(okPut.body.version, 3);

  // 4. Unknown reference entity returns 400
  const badEntity = await runChain(refRouter, 'get', '/:entity', {
    user: { id: 'u_adm', role: 'admin' },
    params: { entity: 'users; DROP TABLE users' },
    query: {}
  });
  assert.strictEqual(badEntity.status, 400);

  // 5. Valid reference entity returns { entity, totalRows, rows }
  const docRes = await runChain(refRouter, 'get', '/:entity', {
    user: { id: 'u_adm', role: 'admin' },
    params: { entity: 'doctors' },
    query: {}
  });
  assert.strictEqual(docRes.status, 200);
  assert.strictEqual(docRes.body.entity, 'doctors');
  assert.strictEqual(docRes.body.totalRows, 2);
  assert.strictEqual(docRes.body.rows.length, 2);

  // 6. Batch D: unscoped Directory reference rows are Admin/HR only; other
  // roles must use their scoped master payload, not page the full table.
  for (const entity of ['doctors', 'hospitals', 'pharmacies']) {
    const repRes = await runChain(refRouter, 'get', '/:entity', {
      user: { id: 'u_rep', role: 'medical_rep' },
      params: { entity },
      query: {}
    });
    assert.strictEqual(repRes.status, 403, `rep must not read reference ${entity}`);
  }
  const hrRes = await runChain(refRouter, 'get', '/:entity', {
    user: { id: 'u_hr', role: 'hr' },
    params: { entity: 'doctors' },
    query: {}
  });
  assert.strictEqual(hrRes.status, 200, 'HR keeps full Directory reference view');
  const repAreas = await runChain(refRouter, 'get', '/:entity', {
    user: { id: 'u_rep', role: 'medical_rep' },
    params: { entity: 'areas' },
    query: {}
  });
  assert.strictEqual(repAreas.status, 200, 'non-Directory reference entities stay readable');

  console.log('test_phase4_settings_reference.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
