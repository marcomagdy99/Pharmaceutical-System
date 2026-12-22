/**
 * The gate judges the rep's evidence, not the doctor's record.
 *
 * Marco's decision: a doctor missing from the server is not a phantom. The device is
 * holding an older copy of the directory - a doctor deleted on the server, or one
 * created on another device that has not synced yet - and the rep really did visit.
 * So a device fix is enough to keep the visit; it is flagged for review instead.
 *
 *   no device fix                 -> refused (422), there is no evidence at all
 *   device fix, target unresolved -> accepted, gps_status target_unresolved
 *   target exists, no coords      -> accepted, gps_status no_target_coords
 *   target exists with coords     -> accepted, gps_status verified / out_of_range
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
  // 1. Pure policy: the four outcomes.
  {
    const unknownWithFix = validateVisitAgainstPolicies(visit({}), 'medical_rep', POLICIES, { resolved: false, lat: null, lng: null });
    assert.strictEqual(unknownWithFix.ok, true, 'an unresolved target with a device fix is kept');
    assert.strictEqual(unknownWithFix.gpsStatus, 'target_unresolved');

    const unknownNoFix = validateVisitAgainstPolicies(visit({ deviceLat: null, deviceLng: null }), 'medical_rep', POLICIES, { resolved: false, lat: null, lng: null });
    assert.strictEqual(unknownNoFix.ok, false, 'an unresolved target with no device fix is refused');
    assert.strictEqual(unknownNoFix.statusCode, 422);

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

  // 2. Through the route: a doctor that does not exist is kept and flagged, because the
  //    device supplied a fix.
  {
    const { router, queryCalls } = loadRoute();
    const missing = await callRoute(router, 'post', '/visits', {
      user: rep,
      body: visit({ id: 'v_missing', doctorId: 'doc_that_does_not_exist' })
    });
    assert.strictEqual(missing.statusCode, 200, JSON.stringify(missing.body));
    const insert = queryCalls.find((c) => /INSERT INTO visits/i.test(c.sql));
    assert.strictEqual(insert.params[12], 'target_unresolved', 'stored as target_unresolved');
    assert.strictEqual(insert.params[13], 30.0131, 'the device coordinates are kept');
    assert.strictEqual(insert.params[15], null, 'there is no target coordinate to compare with');

    // A completed visit with no target at all, but a device fix, is the same case.
    const noTarget = await callRoute(router, 'post', '/visits', {
      user: rep,
      body: visit({ id: 'v_no_target', doctorId: null })
    });
    assert.strictEqual(noTarget.statusCode, 200, JSON.stringify(noTarget.body));

    // No device fix and an unresolvable target: nothing to judge, so it is refused.
    const noEvidence = await callRoute(router, 'post', '/visits', {
      user: rep,
      body: visit({ id: 'v_no_evidence', doctorId: 'doc_that_does_not_exist', deviceLat: null, deviceLng: null })
    });
    assert.strictEqual(noEvidence.statusCode, 422, JSON.stringify(noEvidence.body));
    assert.ok(/no device coordinates/i.test(String(noEvidence.body.error)), noEvidence.body.error);
  }
  console.log('ok 2 - an unresolved target is kept with a device fix and refused without one');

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

  // 6. The new status is labelled and filterable where no_target_coords already is.
  {
    const fs = require('fs');
    const path = require('path');
    const root = path.resolve(__dirname, '..');
    const report = fs.readFileSync(path.join(root, 'js/gps-tracing-report.js'), 'utf8');
    assert.ok(/selectedGpsFilter === "target_unresolved"/.test(report), 'the report can filter on it');
    assert.ok(/v\.gpsStatus === "target_unresolved"/.test(report), 'and files visits under it');
    assert.ok(/Target Not Confirmed/.test(report), 'and labels it');

    const html = fs.readFileSync(path.join(root, 'reports.html'), 'utf8');
    assert.ok(/<option value="target_unresolved"/.test(html), 'the filter has an option');

    const gps = fs.readFileSync(path.join(root, 'js/gps-service.js'), 'utf8');
    assert.ok(/effectiveStatus === "target_unresolved"/.test(gps), 'the badge knows the status');
  }
  console.log('ok 6 - the new status is labelled and filterable in the GPS report');

  console.log('\nAll visit target resolution tests passed.');
})().catch((err) => {
  console.error('FAIL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
