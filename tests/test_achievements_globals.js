'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Fix 23 (L1): No Stray allowedRepIds Assignments in achievements-report.js ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/achievements-report.js'), 'utf8');

function extractFuncBody(name) {
  const idx = src.indexOf(`function ${name}(`);
  assert.ok(idx >= 0, `Function ${name} must exist in achievements-report.js`);
  const nextFn = src.indexOf('\nfunction ', idx + 10);
  return nextFn >= 0 ? src.slice(idx, nextFn) : src.slice(idx);
}

const popBody = extractFuncBody('populateAchAreas');
assert.strictEqual(
  /\ballowedRepIds\b/.test(popBody),
  false,
  'populateAchAreas must not reference undeclared allowedRepIds'
);

const buildBody = extractFuncBody('buildAchievementsData');
assert.strictEqual(
  /\ballowedRepIds\b/.test(buildBody),
  false,
  'buildAchievementsData must not reference undeclared allowedRepIds'
);

console.log('test_achievements_globals.js PASSED');
