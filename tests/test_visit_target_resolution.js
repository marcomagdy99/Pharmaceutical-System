/**
 * A completed visit whose target the server cannot resolve must be refused.
 *
 * 70bf950 stopped treating "the target has no coordinates" as a missing device fix.
 * It also, unintentionally, treated "the target does not exist" the same way, so a
 * completed visit naming a doctor that is not in the database came back 200 with
 * gps_status no_target_coords - the geofence could be skipped by naming a target
 * the server cannot resolve. Three outcomes have to stay apart:
 *
 *   unknown id / no id at all   -> refused (422), nothing can be verified
 *   target exists, no coords    -> accepted, gps_status no_target_coords
 *   target exists with coords   -> accepted, gps_status verified / out_of_range
 */
const assert = require('assert');
const { validateVisitAgainstPolicies, resolveVisitGps } = require('../backend/src/utils/policyEngine');
const { loadStateRoute, callRoute } = require('./support/masterRouteStub');

const POLICIES = { requireGpsValidation: true, gpsMaxDistanceMeters: 200, pastVisitGraceDays: 2 };
const TODAY = new Date().toISOString().slice(0, 10);
const rep = { id: 'rep-1', role: 'medical_rep', email: 'rep@example.test' };

function visit(overrides) {
  return {
    id: 'v-1',
    doctorId: 'doc-1',
    doctorName: 'Dr One',
    targetType: 'doctor',
    date: TODAY,
    status: 'completed',
    deviceLat: 30.0131,
    deviceLng: 31.2089,
    ...overrides
  };
}

// The route's own lookup, exercised through the handler: the stub answers for one
// doctor with coordinates, one without, and nothing for anything else.
function loadRoute() {
  return loadStateRoute({
    query: async (sql, params) => {
      if (/SELECT lat, lng FROM doctors/i.test(sql)) {
        const id = params[0];
        if (id === 'doc_no_coords') return { rows: [{ lat: null, lng: null }], rowCount: 1 };
        if (id === 'doc_with_coords') return { rows: [{ lat: 30.0131, lng: 31.2089 }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      }
      if (/^\s*INSERT INTO visits/i.test(sql)) {
        return { rows: [{ updated_at: '2026-12-22T09:00:00.000Z' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }
  });
}

(async () => {
  // 1. Pure policy: the three outcomes.
  {
    const unknown = validateVisitAgainstPolicies(visit({}), 'medical_rep', POLICIES, { resolved: false, lat: null, lng: null });
    assert.strictEqual(unknown.ok, false, 'an unresolved target is refused');
    assert.strictEqual(unknown.statusCode, 422);

    const noCoords = validateVisitAgainstPolicies(visit({}), 'medical_rep', POLICIES, { resolved: true, lat: null, lng: null });
    assert.strictEqual(noCoords.ok, true, 'a target without coordinates is accepted');
    assert.strictEqual(noCoords.gpsStatus, 'no_target_coords');

    const withCoords = validateVisitAgainstPolicies(visit({}), 'medical_rep', POLICIES, { resolved: true, lat: 30.0131, lng: 31.2089 });
    assert.strictEqual(withCoords.ok, true);
    assert.strictEqual(withCoords.gpsStatus, 'verified');

    // A caller that never looked the target up keeps the old behaviour.
    const notChecked = validateVisitAgainstPolicies(visit({}), 'medical_rep', POLICIES, null);
    assert.strictEqual(notChecked.ok, true, 'no lookup, no new refusal');
    assert.strictEqual(notChecked.gpsStatus, 'no_target_coords');

    // With the policy off, an unresolved target is not the GPS gate's business.
    const policyOff = validateVisitAgainstPolicies(visit({}), 'medical_rep', { ...POLICIES, requireGpsValidation: false }, { resolved: false });
    assert.strictEqual(policyOff.ok, true);
  }
  console.log('ok 1 - the policy separates an unresolved target from a target without coordinates');

  // 2. Through the route: a doctor that does not exist is refused.
  {
    const { router } = loadRoute();
    const missing = await callRoute(router, 'post', '/visits', {
      user: rep,
      body: visit({ id: 'v_missing', doctorId: 'doc_that_does_not_exist' })
    });
    assert.strictEqual(missing.statusCode, 422, JSON.stringify(missing.body));
    assert.ok(/could not be found/i.test(String(missing.body.error)), missing.body.error);

    // 3. A completed visit with no target at all is refused too.
    const noTarget = await callRoute(router, 'post', '/visits', {
      user: rep,
      body: visit({ id: 'v_no_target', doctorId: null })
    });
    assert.strictEqual(noTarget.statusCode, 422, JSON.stringify(noTarget.body));
  }
  console.log('ok 2 - an unknown target and a missing target are both refused');

  // 4. A doctor that exists without coordinates is still accepted.
  {
    const { router, queryCalls } = loadRoute();
    const noCoords = await callRoute(router, 'post', '/visits', {
      user: rep,
      body: visit({ id: 'v_no_coords', doctorId: 'doc_no_coords' })
    });
    assert.strictEqual(noCoords.statusCode, 200, JSON.stringify(noCoords.body));
    const insert = queryCalls.find((c) => /INSERT INTO visits/i.test(c.sql));
    assert.ok(insert, 'the visit is written');
    // params[12] is gps_status in the upsert's parameter list
    assert.strictEqual(insert.params[12], 'no_target_coords', 'stored as no_target_coords');
    assert.strictEqual(insert.params[13], 30.0131, 'the device coordinates are kept');
  }
  console.log('ok 3 - a doctor with no coordinates is accepted as no_target_coords');

  // 5. And a doctor with coordinates is geofenced as before.
  {
    const { router, queryCalls } = loadRoute();
    const near = await callRoute(router, 'post', '/visits', {
      user: rep,
      body: visit({ id: 'v_near', doctorId: 'doc_with_coords' })
    });
    assert.strictEqual(near.statusCode, 200, JSON.stringify(near.body));
    const insert = queryCalls.find((c) => /INSERT INTO visits/i.test(c.sql));
    assert.strictEqual(insert.params[12], 'verified');
  }
  console.log('ok 4 - a doctor with coordinates is still geofenced');

  // 6. A planned visit to an unknown target is untouched: the geofence gate is about
  //    completed visits, and planning must keep working offline.
  {
    const { router } = loadRoute();
    const planned = await callRoute(router, 'post', '/visits', {
      user: rep,
      body: visit({ id: 'v_planned', doctorId: 'doc_that_does_not_exist', status: 'planned' })
    });
    assert.strictEqual(planned.statusCode, 200, JSON.stringify(planned.body));
  }
  console.log('ok 5 - planning to a target that is not on the server yet still works');

  console.log('\nAll visit target resolution tests passed.');
})().catch((err) => {
  console.error('FAIL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
