'use strict';
const assert = require('assert');
const { validateVisitAgainstPolicies, resolveVisitGps, cairoTodayStr } = require('../backend/src/utils/policyEngine');
const policies = { requireGpsValidation: true, gpsMaxDistanceMeters: 200, pastVisitGraceDays: 2 };
const today = cairoTodayStr();
const shift = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

// Pharmacy completed exempt from device coords
let r = validateVisitAgainstPolicies({ status: 'completed', date: today, targetType: 'pharmacy', doctorId: 'pharm1' }, 'medical_rep', policies);
assert.strictEqual(r.ok, true, 'pharmacy exempt');
// permission_denied accepted with audit flag
r = validateVisitAgainstPolicies({ status: 'completed', date: today, gpsStatus: 'permission_denied' }, 'medical_rep', policies);
assert.strictEqual(r.ok, true);
assert.strictEqual(r.gpsStatus, 'permission_denied');
assert.strictEqual(r.gpsAuditFlag, 'permission_denied');
// plain no-coords still refused
r = validateVisitAgainstPolicies({ status: 'completed', date: today }, 'medical_rep', policies);
assert.strictEqual(r.ok, false);
// coordinate range + (0,0) rejected as device fix
for (const bad of [{ deviceLat: 0, deviceLng: 0 }, { deviceLat: 91, deviceLng: 31 }, { deviceLat: 30, deviceLng: 181 }]) {
  const g = resolveVisitGps({ visit: bad, targetPoint: { resolved: true, lat: 30.04, lng: 31.23 }, policies });
  assert.strictEqual(g.gpsStatus, 'unverified', JSON.stringify(bad));
  assert.strictEqual(g.deviceLat, null);
}
// (0,0) target is no_target_coords, not a geofence
let g = resolveVisitGps({ visit: { deviceLat: 30.04, deviceLng: 31.23 }, targetPoint: { resolved: true, lat: 0, lng: 0 }, policies });
assert.strictEqual(g.gpsStatus, 'no_target_coords');
// in_range naming
g = resolveVisitGps({ visit: { deviceLat: 30.0448, deviceLng: 31.2357 }, targetPoint: { resolved: true, lat: 30.0444, lng: 31.2357 }, policies });
assert.strictEqual(g.gpsStatus, 'in_range');
// completed tomorrow (Cairo) rejected, admin too; today ok
for (const role of ['medical_rep', 'admin']) {
  r = validateVisitAgainstPolicies({ status: 'completed', date: shift(today, 1), targetType: 'pharmacy' }, role, policies);
  assert.strictEqual(r.ok, false, `${role} tomorrow`);
}
r = validateVisitAgainstPolicies({ status: 'completed', date: today, targetType: 'pharmacy' }, 'admin', policies);
assert.strictEqual(r.ok, true);
console.log('PASS visits audit gps policy');
