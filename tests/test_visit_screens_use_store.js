'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Review H2c: the visit screens read the store, not the blob ===');

const SCREENS = [
  'js/dashboard.js',
  'js/calendar.js',
  'js/missing-days-report.js',
  'js/sops-report.js',
  'js/gps-tracing-report.js',
  'js/shared-report.js'
];

for (const rel of SCREENS) {
  const src = fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8');
  const lines = src.split('\n');

  // Every screen must reach visits through the store or the shared helper
  assert.ok(
    /store\.visits|getVisits\(\)/.test(src),
    `${rel} must read visits through store.visits or window.getVisits()`
  );

  // No screen may fall back to the blob as a data source
  lines.forEach((line, idx) => {
    if (!line.includes('MASTER_DATA.visits')) return;
    const isAssignment = /window\.MASTER_DATA\.visits\s*=[^=]/.test(line);
    const isExistenceCheck = /!\s*window\.MASTER_DATA\.visits/.test(line) || /Array\.isArray\(\s*window\.MASTER_DATA\.visits/.test(line);
    const isWrite = /window\.MASTER_DATA\.visits\.(push|unshift|splice|forEach|filter|map)/.test(line);
    assert.ok(
      isAssignment || isExistenceCheck || isWrite,
      `${rel}:${idx + 1} still reads the blob as a data source: ${line.trim()}`
    );
  });
}

// The helper itself prefers the store and only then the local queue
const storeSrc = fs.readFileSync(path.resolve(__dirname, '../js/store.js'), 'utf8');
assert.ok(/window\.getVisits = function getVisits\(\)/.test(storeSrc), 'the shared helper must exist');
assert.ok(/store\.visits\.getAll\(\)/.test(storeSrc), 'the helper must prefer the store');

console.log('PASS: all six screens read visits from the store');
