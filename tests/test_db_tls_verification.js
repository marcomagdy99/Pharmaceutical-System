'use strict';
const assert = require('assert');
const { spawnSync } = require('child_process');
const path = require('path');

console.log('=== Review M8: the database certificate is verified ===');

const dbPath = path.resolve(__dirname, '../backend/src/config/db.js');

function sslFor(env) {
  const res = spawnSync(process.execPath, ['-e', `const {pool}=require(${JSON.stringify(dbPath)}); console.log(JSON.stringify(pool.options.ssl))`], {
    env: Object.assign({ PATH: process.env.PATH }, env),
    encoding: 'utf8'
  });
  assert.strictEqual(res.status, 0, res.stderr);
  return JSON.parse(res.stdout.trim().split('\n').pop());
}

// 1. A remote database verifies the certificate by default
assert.deepStrictEqual(sslFor({ DATABASE_URL: 'postgres://u:p@db.example.test:5432/x' }), { rejectUnauthorized: true });

// 2. A pinned CA is used when provided
assert.deepStrictEqual(
  sslFor({ DATABASE_URL: 'postgres://u:p@db.example.test:5432/x', PG_SSL_CA: 'PEM' }),
  { ca: 'PEM', rejectUnauthorized: true }
);

// 3. The old behaviour is still reachable, deliberately and loudly
const unverified = spawnSync(process.execPath, ['-e', `const {pool}=require(${JSON.stringify(dbPath)}); console.log(JSON.stringify(pool.options.ssl))`], {
  env: Object.assign({ PATH: process.env.PATH }, {
    DATABASE_URL: 'postgres://u:p@db.example.test:5432/x',
    PG_SSL_NO_VERIFY: 'true'
  }),
  encoding: 'utf8'
});
assert.deepStrictEqual(JSON.parse(unverified.stdout.trim().split('\n').pop()), { rejectUnauthorized: false });
assert.ok(/PG_SSL_NO_VERIFY/.test(unverified.stderr), 'opting out must warn');

// 4. Local databases stay on plain TCP
assert.strictEqual(sslFor({ DATABASE_URL: 'postgres://u:p@localhost:5432/x' }), false);

console.log('PASS: TLS is verified unless the deployment opts out');
