'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const jwt = require('../backend/node_modules/jsonwebtoken');

console.log('=== Fix A3: token_version Migration & Runtime Ensure Tests ===');

const migSql = fs.readFileSync(
  path.resolve(__dirname, '../backend/supabase/migrations/2026-12-21-token-version.sql'),
  'utf8'
);
const EXPECTED_CLAUSE = 'ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0';
assert.ok(migSql.includes(EXPECTED_CLAUSE), 'Migration SQL must contain exact idempotent ALTER clause');

const SECRET = 'test-secret-for-schema-ensure';
process.env.JWT_SECRET = SECRET;
const dbPath = require.resolve('../backend/src/config/db');
const schemaPath = require.resolve('../backend/src/utils/schemaEnsure');
const authMwPath = require.resolve('../backend/src/middleware/auth');

const queries = [];
delete require.cache[schemaPath];
delete require.cache[authMwPath];
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    query: async (sql) => {
      queries.push(String(sql));
      if (/ALTER TABLE/i.test(sql)) return { rows: [] };
      return {
        rows: [{
          id: 'u1', name: 'One', email: 'u1@test.com', role: 'medical_rep',
          status: 'Active', line_id: 'l1', line_ids: ['l1'], area_id: 'a1', area_ids: ['a1'],
          product_ids: [], token_version: 0
        }]
      };
    }
  }
};

const { requireAuth } = require('../backend/src/middleware/auth');

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; }
  };
}

(async () => {
  const token = jwt.sign({ sub: 'u1', role: 'medical_rep', tv: 0 }, SECRET);
  let nextCount = 0;

  await requireAuth({ headers: { authorization: `Bearer ${token}` } }, makeRes(), () => { nextCount++; });
  await requireAuth({ headers: { authorization: `Bearer ${token}` } }, makeRes(), () => { nextCount++; });

  assert.strictEqual(nextCount, 2, 'Both requests must succeed');
  const alterCalls = queries.filter((q) => q.includes(EXPECTED_CLAUSE));
  assert.strictEqual(alterCalls.length, 1, `Expected exactly 1 ALTER call per process, got ${alterCalls.length}`);
  assert.ok(queries[0].includes(EXPECTED_CLAUSE), 'ALTER must execute before first SELECT');

  console.log('test_token_version_migration.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
