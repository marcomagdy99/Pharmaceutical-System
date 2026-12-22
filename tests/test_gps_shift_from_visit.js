'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Reports 17: the GPS shift filter reads the visit, not the account type ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/gps-tracing-report.js'), 'utf8');

function grab(name) {
  const m = src.match(new RegExp('function ' + name + '\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}'));
  assert.ok(m, name + ' must exist');
  return m[0];
}
const api = new Function(grab('getGpsVisitShift') + '\n' + grab('getGpsVisitTargetTypeLabel')
  + '\nreturn { getGpsVisitShift, getGpsVisitTargetTypeLabel };')();

// 1. A visit's own period decides its shift
assert.strictEqual(api.getGpsVisitShift({ period: 'am' }), 'am');
assert.strictEqual(api.getGpsVisitShift({ period: 'PM' }), 'pm');
assert.strictEqual(api.getGpsVisitShift({ period: 'morning' }), 'am');
assert.strictEqual(api.getGpsVisitShift({ period: 'evening' }), 'pm');

// 2. With no period, the time it was made at decides it
assert.strictEqual(api.getGpsVisitShift({ time: '09:30' }), 'am');
assert.strictEqual(api.getGpsVisitShift({ time: '15:00' }), 'pm');
assert.strictEqual(api.getGpsVisitShift({ time: '12:00' }), 'pm', 'noon is the afternoon');
assert.strictEqual(api.getGpsVisitShift({ insertionTime: '08:05' }), 'am');
assert.strictEqual(api.getGpsVisitShift({ time: '10:00 AM' }), 'am');
assert.strictEqual(api.getGpsVisitShift({ time: '4:15 PM' }), 'pm');

// 3. The target type no longer decides a shift
assert.strictEqual(api.getGpsVisitShift({ targetType: 'hospital' }), null,
  'a hospital visit with no period and no time is not an AM visit');
assert.strictEqual(api.getGpsVisitShift({ targetType: 'doctor' }), null,
  'a doctor visit with no period and no time is not a PM visit');
assert.strictEqual(api.getGpsVisitShift({}), null);

// 4. The filter itself: an unknown shift stays visible under both, a known one only in its own
const filter = (selectedShift, visits) => visits.filter((v) => (selectedShift === 'am'
  ? api.getGpsVisitShift(v) !== 'pm'
  : api.getGpsVisitShift(v) !== 'am'));
const visits = [
  { id: 'a', period: 'am' },
  { id: 'p', period: 'pm' },
  { id: 'unknown', targetType: 'hospital' },
  { id: 'timed', time: '16:00' },
];
const ids = (list) => JSON.stringify(list.map((v) => v.id));
assert.strictEqual(ids(filter('am', visits)), JSON.stringify(['a', 'unknown']));
assert.strictEqual(ids(filter('pm', visits)), JSON.stringify(['p', 'unknown', 'timed']));

// 5. The old rule is gone from the report
assert.ok(!/p === "am" \|\| \(!p && v\.targetType === "hospital"\)/.test(src),
  'the shift filter must not fall back to the target type');
assert.ok(!/v\.period === "am" \? "Hospital" : "Doctor"/.test(src),
  'the target type column must not be read off the shift either');
assert.ok(/const targetType = getGpsVisitTargetTypeLabel\(v\);/.test(src));
assert.ok(/getGpsVisitTargetTypeLabel\(v\),\r?\n/.test(src), 'the CSV column uses the same label');

// 6. The target type label comes from the visit, not the shift
assert.strictEqual(api.getGpsVisitTargetTypeLabel({ targetType: 'pharmacy' }), 'pharmacy');
assert.strictEqual(api.getGpsVisitTargetTypeLabel({ hospitalId: 'hosp_1', period: 'pm' }), 'Hospital');
assert.strictEqual(api.getGpsVisitTargetTypeLabel({ doctorId: 'doc_1', period: 'am' }), 'Doctor');

console.log('PASS: the GPS shift filter reads the visit and never the account type');
