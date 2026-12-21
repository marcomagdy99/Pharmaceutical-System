'use strict';
const assert = require('assert');
const { loadStateRoute, callRoute } = require('./support/masterRouteStub');

console.log('=== Review H3: A master push cannot write visit records ===');

const basePayload = {
  users: [{ id: 'u_rep1', role: 'medical_rep' }],
  doctors: [{ id: 'd1', name: 'Dr One', repId: 'u_rep1', lineId: 'line_1' }],
  pharmacies: [],
  hospitals: [],
  productLines: [],
  areas: [],
  leaves: [],
  expenses: [],
  services: [],
  notifications: [],
  distributors: [],
  visits: [{ id: 'v_old', repId: 'u_rep1', status: 'planned', gpsStatus: 'unverified', date: '2026-12-20' }]
};

function stubRoute(stored) {
  return loadStateRoute({
    query: async () => ({ rows: [], rowCount: 0 }),
    clientQuery: async (sql) => {
      if (/SELECT payload, updated_at FROM app_state/i.test(sql)) {
        return { rows: [{ payload: stored, updated_at: new Date('2026-12-21T10:00:00Z') }], rowCount: 1 };
      }
      if (/INSERT INTO app_state/i.test(sql)) {
        return { rows: [{ updated_at: new Date('2026-12-21T10:01:00Z') }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }
  });
}

(async () => {
  // 1. A rep pushes a self-verified visit -> it never reaches the stored payload
  const stored = JSON.parse(JSON.stringify(basePayload));
  const repRoute = stubRoute(stored);
  const forged = JSON.parse(JSON.stringify(basePayload));
  forged.visits = [{
    id: 'v_forged',
    repId: 'u_rep1',
    status: 'completed',
    gpsStatus: 'verified',
    deviceLat: 30.1,
    deviceLng: 31.2,
    date: '2026-12-01'
  }];
  const repResult = await callRoute(repRoute.router, 'put', '/master', {
    user: { id: 'u_rep1', role: 'medical_rep', email: 'rep1@example.test' },
    body: { payload: forged, baseUpdatedAt: '2026-12-21T10:00:00.000Z' }
  });
  assert.strictEqual(repResult.statusCode, 200, JSON.stringify(repResult.body));
  const repInsert = repRoute.clientCalls.find((c) => /INSERT INTO app_state/i.test(c.sql));
  const repWritten = JSON.parse(repInsert.params[0]);
  assert.ok(!repWritten.visits.some((v) => v.id === 'v_forged'), 'forged visit must not be persisted');
  assert.deepStrictEqual(repWritten.visits.map((v) => v.id), ['v_old'], 'stored visits must survive the push');

  // 2. A rep cannot empty the visits array either
  const stored2 = JSON.parse(JSON.stringify(basePayload));
  const repRoute2 = stubRoute(stored2);
  const emptied = JSON.parse(JSON.stringify(basePayload));
  emptied.visits = [];
  await callRoute(repRoute2.router, 'put', '/master', {
    user: { id: 'u_rep1', role: 'medical_rep', email: 'rep1@example.test' },
    body: { payload: emptied, baseUpdatedAt: '2026-12-21T10:00:00.000Z' }
  });
  const repInsert2 = repRoute2.clientCalls.find((c) => /INSERT INTO app_state/i.test(c.sql));
  const repWritten2 = JSON.parse(repInsert2.params[0]);
  assert.deepStrictEqual(repWritten2.visits.map((v) => v.id), ['v_old']);

  console.log('PASS: visits are ignored on a non-admin master push');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
