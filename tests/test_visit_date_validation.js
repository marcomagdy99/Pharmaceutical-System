'use strict';
const assert = require('assert');
const { loadRoute, callRoute } = require('./support/masterRouteStub');

console.log('=== Review L6: a malformed visit date is a 400 ===');

(async () => {
  const route = loadRoute('visits', {
    query: async (sql) => {
      if (/FROM doctors/i.test(sql)) return { rows: [{ lat: 30.01, lng: 31.2, rep_id: 'u_rep1' }], rowCount: 1 };
      if (/app_state/i.test(sql)) return { rows: [{ payload: { users: [{ id: 'u_rep1', role: 'medical_rep' }], areas: [], doctors: [{ id: 'doc-1', repId: 'u_rep1' }] } }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    }
  });
  const rep = { id: 'u_rep1', role: 'medical_rep', email: 'rep1@example.test' };

  for (const bad of ['not-a-date', '2026-13-45', '21/12/2026']) {
    const result = await callRoute(route.router, 'post', '/', { user: rep, body: { date: bad, status: 'planned' } });
    assert.strictEqual(result.statusCode, 400, bad + ' -> ' + JSON.stringify(result.body));
    assert.ok(/YYYY-MM-DD/.test(result.body.error));
  }
  assert.ok(!route.queryCalls.some((c) => /INSERT INTO visits/i.test(c.sql)), 'nothing may be written');

  const good = await callRoute(route.router, 'post', '/', { user: rep, body: { date: '2026-12-21', status: 'planned', doctorId: 'doc-1' } });
  assert.ok(good.statusCode === 200 || good.statusCode === 201, 'a valid date must be accepted: ' + JSON.stringify(good.body));

  console.log('PASS: a bad date is refused before it reaches Postgres');
})().catch((err) => { console.error(err); process.exit(1); });
