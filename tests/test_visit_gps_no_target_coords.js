'use strict';
const assert = require('assert');

const { resolveVisitGps, validateVisitAgainstPolicies } = require('../backend/src/utils/policyEngine');

console.log('=== Visits: an account with no coordinates does not block a visit the rep made with a device fix ===');

const policies = { requireGpsValidation: true, gpsMaxDistanceMeters: 200, pastVisitGraceDays: 3 };
const today = new Date().toISOString().slice(0, 10);
const withDeviceFix = { id: 'v1', status: 'completed', date: today, doctorId: 'doc_no_coords', deviceLat: 30.0444, deviceLng: 31.2357 };

// 1. The device sent a fix, the account has no coordinates: accepted, marked no_target_coords
const noTarget = validateVisitAgainstPolicies(withDeviceFix, 'medical_rep', policies, null);
assert.strictEqual(noTarget.ok, true, 'a visit to an account without coordinates must be accepted');
assert.strictEqual(noTarget.gpsStatus, 'no_target_coords');
assert.strictEqual(noTarget.distanceMeters, null, 'there is nothing to measure a distance to');
assert.strictEqual(noTarget.deviceLat, 30.0444, 'the device coordinates are kept');
assert.strictEqual(noTarget.deviceLng, 31.2357);
assert.strictEqual(noTarget.targetLat, null);
assert.strictEqual(noTarget.targetLng, null);

// 2. The same visit with no device fix is still refused while the policy is on
const noDevice = validateVisitAgainstPolicies({ ...withDeviceFix, deviceLat: null, deviceLng: null }, 'medical_rep', policies, null);
assert.strictEqual(noDevice.ok, false, 'no device fix is still a policy violation');
assert.strictEqual(noDevice.statusCode, 422);
assert.ok(/no device coordinates/.test(noDevice.error), 'the message must name the missing device fix');
assert.ok(!/no device coordinates were received/i.test(noDevice.error), 'and must not read as a generic server message');

// 3. The policy off lets the same visit through as unverified, unchanged
const policyOff = validateVisitAgainstPolicies({ ...withDeviceFix, deviceLat: null, deviceLng: null }, 'medical_rep', { ...policies, requireGpsValidation: false }, null);
assert.strictEqual(policyOff.ok, true);
assert.strictEqual(policyOff.gpsStatus, 'unverified');

// 4. Both sets of coordinates present still measure the distance, as before
const verified = resolveVisitGps({ visit: withDeviceFix, targetPoint: { lat: 30.0444, lng: 31.2357 }, policies });
assert.strictEqual(verified.gpsStatus, 'verified');
assert.strictEqual(verified.distanceMeters, 0);
const far = resolveVisitGps({ visit: withDeviceFix, targetPoint: { lat: 30.1000, lng: 31.3000 }, policies });
assert.strictEqual(far.gpsStatus, 'out_of_range');
assert.ok(far.distanceMeters > 200);

// 5. The three states are distinct
assert.strictEqual(resolveVisitGps({ visit: withDeviceFix, targetPoint: null, policies }).gpsStatus, 'no_target_coords');
assert.strictEqual(resolveVisitGps({ visit: { ...withDeviceFix, deviceLat: null, deviceLng: null }, targetPoint: null, policies }).gpsStatus, 'unverified');
assert.strictEqual(resolveVisitGps({ visit: { ...withDeviceFix, deviceLat: null, deviceLng: null }, targetPoint: { lat: 30.04, lng: 31.23 }, policies }).gpsStatus, 'unverified');

// 6. A planned visit is not gated at all, whatever the coordinates
const planned = validateVisitAgainstPolicies({ id: 'v2', status: 'planned', date: today, doctorId: 'doc_no_coords' }, 'medical_rep', policies, null);
assert.strictEqual(planned.ok, true);

console.log('PASS: no_target_coords is accepted, a missing device fix is still refused');
