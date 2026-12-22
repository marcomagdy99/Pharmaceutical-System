'use strict';
const assert = require('assert');
const { loadStateRoute, callRoute } = require('./support/masterRouteStub');

console.log('=== Review M7: a master write bumps the settings version ===');

const masterPayload = {
  users: [], doctors: [], pharmacies: [], hospitals: [], productLines: [], areas: [],
  leaves: [], expenses: [], services: [], notifications: [], distributors: [],
  companySettings: { gpsMaxDistanceMeters: 250 }
};

(async () => {
  const route = loadStateRoute({
    query: async () => ({ rows: [], rowCount: 0 }),
    clientQuery: async (sql) => {
      if (/SELECT payload, updated_at FROM app_state/i.test(sql)) {
        return { rows: [{ payload: masterPayload, updated_at: new Date('2026-12-21T10:00:00Z') }], rowCount: 1 };
      }
      if (/INSERT INTO app_state/i.test(sql)) return { rows: [{ updated_at: new Date('2026-12-21T10:01:00Z') }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    }
  });
  const put = await callRoute(route.router, 'put', '/master', {
    user: { id: 'u_admin', role: 'admin', email: 'admin@example.test' },
    body: { payload: masterPayload, baseUpdatedAt: '2026-12-21T10:00:00.000Z' }
  });
  assert.strictEqual(put.statusCode, 200, JSON.stringify(put.body));
  // Round 11: the bump runs inside the transaction, so it is issued on the client.
  const settingsWrite = route.clientCalls.find((c) => /INSERT INTO company_settings/i.test(c.sql));
  assert.ok(settingsWrite, 'company settings must be written on an admin master push');
  assert.ok(
    /version\s*=\s*COALESCE\(company_settings\.version, 1\) \+ 1/.test(settingsWrite.sql),
    `the settings write must bump the version it compares against: ${settingsWrite.sql}`
  );

  // A non-admin push does not write company_settings at all
  const repRoute = loadStateRoute({
    query: async () => ({ rows: [], rowCount: 0 }),
    clientQuery: async (sql) => {
      if (/SELECT payload, updated_at FROM app_state/i.test(sql)) {
        return { rows: [{ payload: masterPayload, updated_at: new Date('2026-12-21T10:00:00Z') }], rowCount: 1 };
      }
      if (/INSERT INTO app_state/i.test(sql)) return { rows: [{ updated_at: new Date('2026-12-21T10:01:00Z') }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    }
  });
  await callRoute(repRoute.router, 'put', '/master', {
    user: { id: 'u_rep1', role: 'medical_rep', email: 'rep1@example.test' },
    body: { payload: masterPayload, baseUpdatedAt: '2026-12-21T10:00:00.000Z' }
  });
  assert.ok(!repRoute.clientCalls.some((c) => /INSERT INTO company_settings/i.test(c.sql)));

  console.log('PASS: the master write bumps the settings version');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
