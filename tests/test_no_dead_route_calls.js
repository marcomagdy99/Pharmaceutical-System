'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Fix 17: Unwired Normalized Workflow Routes Boundary Tests ===');

const jsDir = path.resolve(__dirname, '../js');
const forbiddenEndpoints = ['/api/expenses', '/api/services', '/api/leaves'];

for (const file of fs.readdirSync(jsDir)) {
  if (!file.endsWith('.js')) continue;
  const fullPath = path.join(jsDir, file);
  const src = fs.readFileSync(fullPath, 'utf8');
  for (const endpoint of forbiddenEndpoints) {
    assert.strictEqual(
      src.includes(endpoint),
      false,
      `Front-end file js/${file} must not call unwired endpoint ${endpoint} without a full state-blob migration`
    );
  }
}

const routesDir = path.resolve(__dirname, '../backend/src/routes');
assert.ok(fs.existsSync(path.join(routesDir, 'README.md')), 'backend/src/routes/README.md must exist');
for (const routeFile of ['expenses.js', 'services.js', 'leaves.js']) {
  const header = fs.readFileSync(path.join(routesDir, routeFile), 'utf8').slice(0, 400);
  assert.ok(
    header.includes('Not called by the web client.'),
    `backend/src/routes/${routeFile} must carry the dead-write-path header notice`
  );
}

console.log('test_no_dead_route_calls.js PASSED');
