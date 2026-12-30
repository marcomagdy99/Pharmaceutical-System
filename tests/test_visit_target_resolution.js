/**
 * The gate judges the rep's evidence, not the doctor's record.
 *
 * GPS policy alone still flags an unresolved target instead of refusing it,
 * but Marco's 2026-12-30 territory decision sits in front of it on the write
 * paths: a target that is not in the owner's list — unknown included — is
 * refused outright, so target_unresolved no longer reaches storage.
 *
 *   no device fix                 -> refused (422), there is no evidence at all
 *   target not in owner's list    -> refused (403) at the route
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
    products: ['ProdA'],
    productIds: ['p1'],
    comment: 'Discussed dosage',
    ...overrides
  };
}

// The route's own lookup, exercised through the handler: the stub answers for one
// doctor with coordinates, one without, and nothing for anything else.
function loadRoute() {
  return loadStateRoute({
    query: async (sql, params) => {
      if (/FROM doctors/i.test(sql)) {
        const id = params[0];
        if (id === 'doc_no_coords') return { rows: [{ lat: null, lng: null, rep_id: 'rep-1' }], rowCount: 1 };
        if (id === 'doc_with_coords') return { rows: [{ lat: 30.0131, lng: 31.2089, rep_id: 'rep-1' }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      }
      if (/app_state/i.test(sql)) {
        return { rows: [{ payload: {
          users: [{ id: 'rep-1', role: 'medical_rep' }],
          areas: [],
          doctors: [
            { id: 'doc_no_coords', repId: 'rep-1' },
            { id: 'doc_with_coords', repId: 'rep-1', lat: 30.0131, lng: 31.2089 }
          ]
        } }], rowCount: 1 };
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
    assert.strictEqual(withCoords.gpsStatus, 'in_range');

    // A caller that never looked the target up keeps the old behaviour.
    const notChecked = validateVisitAgainstPolicies(visit({}), 'medical_rep', POLICIES, null);
    assert.strictEqual(notChecked.ok, true, 'no lookup, no new refusal');
    assert.strictEqual(notChecked.gpsStatus, 'no_target_coords');

    // With the policy off, an unresolved target is not the GPS gate's business.
    const policyOff = validateVisitAgainstPolicies(visit({}), 'medical_rep', { ...POLICIES, requireGpsValidation: false }, { resolved: false });
    assert.strictEqual(policyOff.ok, true);
  }
  console.log('ok 1 - the policy separates an unresolved target from a target without coordinates');

  // 2. Through the route: a target outside the owner's list is refused,
  //    unknown target and no target alike (territory decision, 2026-12-30).
  {
    const { router, queryCalls } = loadRoute();
    const missing = await callRoute(router, 'post', '/visits', {
      user: rep,
      body: visit({ id: 'v_missing', doctorId: 'doc_that_does_not_exist' })
    });
    assert.strictEqual(missing.statusCode, 403, JSON.stringify(missing.body));
    assert.ok(/territory/i.test(String(missing.body.error)), missing.body.error);
    assert.ok(!queryCalls.some((c) => /INSERT INTO visits/i.test(c.sql)), 'nothing is written');

    const noTarget = await callRoute(router, 'post', '/visits', {
      user: rep,
      body: visit({ id: 'v_no_target', doctorId: null })
    });
    assert.strictEqual(noTarget.statusCode, 403, JSON.stringify(noTarget.body));

    const noEvidence = await callRoute(router, 'post', '/visits', {
      user: rep,
      body: visit({ id: 'v_no_evidence', doctorId: 'doc_that_does_not_exist', deviceLat: null, deviceLng: null })
    });
    assert.strictEqual(noEvidence.statusCode, 403, JSON.stringify(noEvidence.body));
  }
  console.log('ok 2 - a target outside the owner list is refused at the route');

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
    assert.strictEqual(insert.params[12], 'in_range');
  }
  console.log('ok 4 - a doctor with coordinates is still geofenced');

  // 6. A planned visit to an unknown target is refused too: planning a
  //    doctor who is not in the rep's list is the same impossibility.
  {
    const { router } = loadRoute();
    const planned = await callRoute(router, 'post', '/visits', {
      user: rep,
      body: visit({ id: 'v_planned', doctorId: 'doc_that_does_not_exist', status: 'planned' })
    });
    assert.strictEqual(planned.statusCode, 403, JSON.stringify(planned.body));
  }
  console.log('ok 5 - planning outside the owner list is refused');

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
