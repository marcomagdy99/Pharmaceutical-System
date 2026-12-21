'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Review L1: the leaves table accepts the statuses the workflow uses ===');

const migration = fs.readFileSync(
  path.resolve(__dirname, '../backend/supabase/migrations/2026-12-22-leaves-status-check.sql'),
  'utf8'
);
const schema = fs.readFileSync(path.resolve(__dirname, '../backend/supabase/schema.sql'), 'utf8');

for (const status of ['pending_dm', 'pending_lm', 'pending_bu', 'pending_hr', 'cancelled']) {
  assert.ok(migration.includes("'" + status + "'"), 'the migration must allow ' + status);
  assert.ok(schema.includes("'" + status + "'"), 'schema.sql must allow ' + status);
}
assert.ok(/ALTER TABLE leaves DROP CONSTRAINT IF EXISTS leaves_status_check/.test(migration));
assert.ok(/ADD CONSTRAINT leaves_status_check CHECK/.test(migration));

for (const status of ['pending', 'approved', 'rejected']) {
  assert.ok(migration.includes("'" + status + "'"), 'the migration must keep ' + status);
}

console.log('PASS: leaves accepts every workflow status');
