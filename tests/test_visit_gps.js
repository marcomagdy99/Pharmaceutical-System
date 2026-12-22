'use strict';
const assert = require('assert');
const { resolveVisitGps } = require('../backend/src/utils/policyEngine');

console.log('=== Fix 2 (C2): Server-Authoritative Visit GPS Tests ===');

const policies = { gpsMaxDistanceMeters: 200, requireGpsValidation: true };

// 1. Body claiming gpsStatus: 'verified' with no device coordinates -> 'unverified'
const spoofed = resolveVisitGps({
  visit: { gpsStatus: 'verified', targetLat: 30.0444, targetLng: 31.2357 },
  targetPoint: { lat: 30.0444, lng: 31.2357 },
  policies
});
assert.strictEqual(spoofed.gpsStatus, 'unverified');
assert.strictEqual(spoofed.distanceMeters, null);

// 2. Device coordinates ~5 km from doctor's stored point -> 'out_of_range' with computed distance
const far = resolveVisitGps({
  visit: { deviceLat: 30.0900, deviceLng: 31.2357, gpsStatus: 'verified' },
  targetPoint: { lat: 30.0444, lng: 31.2357 },
  policies
});
assert.strictEqual(far.gpsStatus, 'out_of_range');
assert.ok(far.distanceMeters > 4500 && far.distanceMeters < 5500, `Expected ~5070m, got ${far.distanceMeters}`);

// 3. Device coordinates inside 200m radius -> 'verified'
const close = resolveVisitGps({
  visit: { deviceLat: 30.0448, deviceLng: 31.2357 },
  targetPoint: { lat: 30.0444, lng: 31.2357 },
  policies
});
assert.strictEqual(close.gpsStatus, 'verified');
assert.ok(close.distanceMeters >= 0 && close.distanceMeters <= 200);

// 4. Target point absent on server (even if client supplies targetLat/targetLng in body):
// the client's target coordinates are still ignored, and the state is no_target_coords
// rather than unverified - the device did send a fix, there is just nothing to measure to.
const missingTarget = resolveVisitGps({
  visit: { deviceLat: 30.0444, deviceLng: 31.2357, targetLat: 30.0444, targetLng: 31.2357, gpsStatus: 'verified' },
  targetPoint: null,
  policies
});
assert.strictEqual(missingTarget.gpsStatus, 'no_target_coords');
assert.strictEqual(missingTarget.targetLat, null);
assert.strictEqual(missingTarget.distanceMeters, null);
assert.strictEqual(missingTarget.deviceLat, 30.0444);

// 5. No device fix at all stays unverified, whatever the target
const noDevice = resolveVisitGps({ visit: {}, targetPoint: null, policies });
assert.strictEqual(noDevice.gpsStatus, 'unverified');

console.log('test_visit_gps.js PASSED');
