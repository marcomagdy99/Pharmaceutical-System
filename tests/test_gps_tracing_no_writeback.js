'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Reports 2: the GPS report does not write verdicts back into stored visits ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/gps-tracing-report.js'), 'utf8');

// 1. The report walks copies, not the stored records
assert.ok(/visits = visits\.map\(\(visit\) => \{/.test(src), 'the report must map over copies');
assert.ok(/const v = \{ \.\.\.visit \};/.test(src), 'each row must be a copy');
assert.ok(!/visits\.forEach\(\(v\) => \{/.test(src), 'the in-place walk must be gone');

// 2. Behaviour: a stored visit keeps its recorded verdict when the report renders it
const enrichMatch = src.match(/visits = visits\.map\(\(visit\) => \{[\s\S]*?\n    \}\);/);
assert.ok(enrichMatch, 'the enrichment block must exist');
const stored = {
  id: 'v1',
  doctorId: 'doc1',
  deviceLat: 30.0445,
  deviceLng: 31.2358,
  targetLat: 30.0445,
  targetLng: 31.2358,
  gpsStatus: 'verified',
  distanceMeters: 0
};
const snapshot = JSON.stringify(stored);
const sandbox = {
  allDoctors: [{ id: 'doc1', name: 'Dr One', lat: 30.0600, lng: 31.2358 }],
  allHospitals: [],
  allPharmacies: [],
  maxRadius: 50,
  hasValidCoordPair: (a, b) => a != null && b != null && a !== '' && b !== '',
  window: { calculateDistanceMeters: () => 1800 },
  Math,
  Number,
  String
};
let visits = [stored];
const run = new Function(
  'visits', 'allDoctors', 'allHospitals', 'allPharmacies', 'maxRadius', 'hasValidCoordPair', 'window',
  `${enrichMatch[0].replace(/^visits = /, 'visits = ')}\nreturn visits;`
);
const rendered = run(visits, sandbox.allDoctors, sandbox.allHospitals, sandbox.allPharmacies, sandbox.maxRadius, sandbox.hasValidCoordPair, sandbox.window);

assert.strictEqual(JSON.stringify(stored), snapshot, 'the stored visit must not be modified');
assert.notStrictEqual(rendered[0].gpsStatus, 'verified', 'the rendered copy carries the recomputed verdict');
assert.strictEqual(rendered[0].gpsStatus, 'out_of_range');

console.log('PASS: the report recomputes for display and leaves the record alone');
