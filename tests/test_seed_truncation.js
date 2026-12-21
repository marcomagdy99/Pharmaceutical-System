'use strict';
const assert = require('assert');
const { loadStateRoute, callRoute } = require('./support/masterRouteStub');

console.log('=== Review M10: a seeded snapshot names the collections it cut off ===');

function seedRoute(visitsCount) {
  return loadStateRoute({
    query: async (sql, params) => {
      if (/FROM app_state/i.test(sql)) return { rows: [], rowCount: 0 };
      if (/INSERT INTO app_state/i.test(sql)) {
        return { rows: [{ payload: JSON.parse(params[0]), updated_at: new Date('2026-12-21T10:00:00Z'), updated_by: 'system-seed' }], rowCount: 1 };
      }
      if (/FROM visits/i.test(sql)) return { rows: new Array(visitsCount).fill({ id: 'v' }), rowCount: visitsCount };
      return { rows: [], rowCount: 0 };
    }
  });
}

(async () => {
  // 1. A visits table at the 500-row limit is reported as truncated
  const truncated = await callRoute(seedRoute(500).router, 'get', '/master', {
    user: { id: 'u_admin', role: 'admin', email: 'admin@example.test' },
    query: {}
  });
  assert.strictEqual(truncated.statusCode, 200, JSON.stringify(truncated.body));
  assert.deepStrictEqual(truncated.body.payload._seedTruncated, ['visits']);

  // 2. A small database seeds nothing truncated
  const complete = await callRoute(seedRoute(12).router, 'get', '/master', {
    user: { id: 'u_admin', role: 'admin', email: 'admin@example.test' },
    query: {}
  });
  assert.deepStrictEqual(complete.body.payload._seedTruncated, []);

  console.log('PASS: the seeded payload reports its cut-off collections');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
