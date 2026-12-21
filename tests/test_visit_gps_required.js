'use strict';
const assert = require('assert');
const { validateVisitAgainstPolicies } = require('../backend/src/utils/policyEngine');

console.log('=== Review M1: requireGpsValidation is enforced by the API ===');

const policies = { requireGpsValidation: true, gpsMaxDistanceMeters: 200, pastVisitGraceDays: 2 };
const today = new Date().toISOString().slice(0, 10);

// 1. A completed visit with no device coordinates is refused when the policy is on
const noCoords = validateVisitAgainstPolicies({ status: 'completed', date: today }, 'Rep', policies);
assert.strictEqual(noCoords.ok, false, 'completed visit without GPS must be refused');
assert.strictEqual(noCoords.statusCode, 422);
assert.ok(/GPS validation is required/.test(noCoords.error));

// 2. The same visit is accepted when the policy is off
const off = validateVisitAgainstPolicies({ status: 'completed', date: today }, 'Rep', { ...policies, requireGpsValidation: false });
assert.strictEqual(off.ok, true);
assert.strictEqual(off.gpsStatus, 'unverified');

// 3. A planned visit is unaffected: it is not a completed call yet
const planned = validateVisitAgainstPolicies({ status: 'planned', date: today }, 'Rep', policies);
assert.strictEqual(planned.ok, true);

// 4. Device coordinates that miss the geofence are still stored as out_of_range, not refused
const far = validateVisitAgainstPolicies(
  { status: 'completed', date: today, deviceLat: 30.09, deviceLng: 31.2357 },
  'Rep',
  policies,
  { lat: 30.0444, lng: 31.2357 }
);
assert.strictEqual(far.ok, true);
assert.strictEqual(far.gpsStatus, 'out_of_range');

// 5. Coordinates inside the radius are verified and accepted
const near = validateVisitAgainstPolicies(
  { status: 'completed', date: today, deviceLat: 30.0448, deviceLng: 31.2357 },
  'Rep',
  policies,
  { lat: 30.0444, lng: 31.2357 }
);
assert.strictEqual(near.ok, true);
assert.strictEqual(near.gpsStatus, 'verified');

console.log('PASS: completed visits without device coordinates are refused under requireGpsValidation');
