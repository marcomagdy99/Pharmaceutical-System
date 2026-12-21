'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Fix 14 (M4): Dead Write Routes Deleted & Unmounted Tests ===');

const repoRoot = path.resolve(__dirname, '..');
const jsDir = path.join(repoRoot, 'js');
const forbiddenEndpoints = ['/api/expenses', '/api/services', '/api/leaves'];

for (const file of fs.readdirSync(jsDir)) {
  if (!file.endsWith('.js')) continue;
  const src = fs.readFileSync(path.join(jsDir, file), 'utf8');
  assert.strictEqual(src.includes('/api/leaves'), false, `js/${file} must not call /api/leaves`);
  if (file !== 'claims-api.js') {
    for (const endpoint of ['/api/expenses', '/api/services']) {
      assert.strictEqual(src.includes(endpoint), false, `js/${file} must not call ${endpoint} directly`);
    }
  }
}

const routesDir = path.join(repoRoot, 'backend/src/routes');
assert.ok(fs.existsSync(path.join(routesDir, 'README.md')), 'backend/src/routes/README.md must exist');
for (const deadFile of ['leaves.js']) {
  assert.strictEqual(
    fs.existsSync(path.join(routesDir, deadFile)),
    false,
    `Dead route file backend/src/routes/${deadFile} must be deleted`
  );
}
for (const livePhase2 of ['expenses.js', 'services.js']) {
  const src = fs.readFileSync(path.join(routesDir, livePhase2), 'utf8');
  assert.ok(src.includes('assertStepAllowed') && src.includes('STATUS_CONFLICT'),
    `Phase 2 route ${livePhase2} must enforce assertStepAllowed and expectedStatus conflict checks`);
}

const apiIndexSrc = fs.readFileSync(path.join(repoRoot, 'backend/api/index.js'), 'utf8');
for (const mount of ['/api/leaves']) {
  assert.strictEqual(apiIndexSrc.includes(mount), false, `backend/api/index.js must not mount ${mount}`);
}

console.log('test_no_dead_route_calls.js PASSED');
