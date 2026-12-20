'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Fix 13 (M3): Dead Report Endpoints Removed Tests ===');

const repoRoot = path.resolve(__dirname, '..');
const reportsSrc = fs.readFileSync(path.join(repoRoot, 'backend/src/routes/reports.js'), 'utf8');

assert.strictEqual(/router\.get\s*\(\s*['"]\/costing['"]/.test(reportsSrc), false, '/costing route must be deleted');
assert.strictEqual(/router\.get\s*\(\s*['"]\/achievements['"]/.test(reportsSrc), false, '/achievements route must be deleted');
assert.ok(/router\.get\s*\(\s*['"]\/sales-summary['"]/.test(reportsSrc), '/sales-summary must stay');
assert.ok(/router\.post\s*\(\s*['"]\/pharmacy-sales['"]/.test(reportsSrc), '/pharmacy-sales must stay');

const jsDir = path.join(repoRoot, 'js');
for (const file of fs.readdirSync(jsDir)) {
  if (!file.endsWith('.js')) continue;
  const src = fs.readFileSync(path.join(jsDir, file), 'utf8');
  assert.strictEqual(src.includes('/api/reports/costing'), false, `js/${file} must not call /api/reports/costing`);
  assert.strictEqual(src.includes('/api/reports/achievements'), false, `js/${file} must not call /api/reports/achievements`);
}

console.log('test_dead_report_endpoints.js PASSED');
