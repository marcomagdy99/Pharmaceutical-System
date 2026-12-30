/**
 * A visit handed out by the master payload has to carry its server stamp, or the
 * client has no base to send back: a save from a seeded row posted a null base and
 * always won, whatever had been saved since.
 */
const assert = require('assert');
const { loadStateRoute, callRoute } = require('./support/masterRouteStub');

const STAMP = new Date('2026-12-20T08:15:00.000Z');

(async () => {
  const visitRow = {
    id: 'v-seeded-1',
    rep_id: 'rep-1',
    doctor_id: 'doc-1',
    target_type: 'doctor',
    doctor_name: 'Dr Seeded',
    visit_date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    visit_time: '09:00',
    period: 'am',
    visit_type: 'single',
    status: 'planned',
    gps_status: 'unverified',
    products: [],
    product_ids: [],
    comment: null,
    plan_id: 'plan-1',
    source: 'plan',
    updated_at: STAMP,
    created_at: STAMP
  };

  const { router } = loadStateRoute({
    query: async (sql, params) => {
      if (/FROM visits ORDER BY visit_date DESC LIMIT 500/i.test(sql)) return { rows: [visitRow], rowCount: 1 };
      if (/INSERT INTO app_state/i.test(sql)) {
        // The route seeds the row and returns what it wrote.
        const written = JSON.parse(params[0]);
        return { rows: [{ payload: written, updated_at: STAMP, updated_by: 'system-seed' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    clientQuery: async () => ({ rows: [], rowCount: 0 })
  });

  const res = await callRoute(router, 'get', '/master', {
    user: { id: 'rep-1', role: 'medical_rep', email: 'rep@example.test' }
  });
  assert.strictEqual(res.statusCode, 200, JSON.stringify(res.body));
  const payload = res.body.payload || res.body;
  const visit = (payload.visits || []).find((v) => v.id === 'v-seeded-1');
  assert.ok(visit, 'the seeded visit is in the payload');
  assert.ok(visit.updatedAt, 'the seeded visit carries its server stamp');
  assert.strictEqual(new Date(visit.updatedAt).toISOString(), STAMP.toISOString());
  console.log('PASS: a visit in the master payload carries the stamp a save needs as its base');
})().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
