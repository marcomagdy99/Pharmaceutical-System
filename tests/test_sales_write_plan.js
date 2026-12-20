'use strict';
const assert = require('assert');
const { salesWritePlan } = require('../backend/src/utils/salesStore');

const p1 = salesWritePlan('replace', { isFinal: false, batchId: 'b_12345678', rowCount: 1500 });
assert.strictEqual(p1.useStaging, true);
assert.strictEqual(p1.swap, false);

const p2 = salesWritePlan('replace', { isFinal: true, batchId: 'b_12345678', rowCount: 400 });
assert.strictEqual(p2.useStaging, true);
assert.strictEqual(p2.swap, true);

const p3 = salesWritePlan('append', { isFinal: true, batchId: 'b_12345678', rowCount: 200 });
assert.strictEqual(p3.useStaging, false);
assert.strictEqual(p3.swap, false);

const p4 = salesWritePlan('replace', { isFinal: true, batchId: 'b_empty001', rowCount: 0 });
assert.strictEqual(p4.useStaging, false);
assert.strictEqual(p4.swap, true);

// Fix 24 (L2): Verify saveSalesRows runs stale-staging cleanup before inserting into staging
const dbPath = require.resolve('../backend/src/config/db');
const storePath = require.resolve('../backend/src/utils/salesStore');
const recordedSql = [];

delete require.cache[storePath];
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    query: async (sql) => {
      recordedSql.push(String(sql));
      return { rows: [], rowCount: 1 };
    },
    pool: {
      connect: async () => ({
        query: async () => ({ rows: [], rowCount: 0 }),
        release: () => {}
      })
    }
  }
};

const { saveSalesRows } = require('../backend/src/utils/salesStore');

(async () => {
  // Warm up ensureSalesRecordsTable, then clear recordedSql to inspect the steady-state staged write
  await saveSalesRows([{ id: 'r_warm', month: '2026-12', value: 1 }], 'replace', 'u_admin', { isFinal: false, batchId: 'b_warm0001' });
  recordedSql.length = 0;

  await saveSalesRows([{ id: 'r_test', month: '2026-12', value: 10 }], 'replace', 'u_admin', { isFinal: false, batchId: 'b_prune001' });
  const cleanupIdx = recordedSql.findIndex((s) => s.includes("DELETE FROM distributor_sales_staging WHERE created_at < NOW() - INTERVAL '1 day'"));
  const insertIdx = recordedSql.findIndex((s) => s.includes('INSERT INTO distributor_sales_staging'));
  assert.ok(cleanupIdx >= 0, 'saveSalesRows must issue stale staging DELETE on staged writes');
  assert.ok(insertIdx > cleanupIdx, 'Stale staging DELETE must execute before INSERT INTO distributor_sales_staging');
  console.log('PASS: test_sales_write_plan');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
