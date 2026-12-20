'use strict';
const assert = require('assert');

if (!process.env.DATABASE_URL) {
  console.log('SKIP: test_sales_batch_atomicity (DATABASE_URL is unset)');
  process.exit(0);
}

const { query } = require('../backend/src/config/db');
const { saveSalesRows, getSalesMeta, getAllSalesRows } = require('../backend/src/utils/salesStore');

(async () => {
  const initialRows = [
    { id: 'ds_atom_1', month: '2026-12', value: 100, quantity: 2 },
    { id: 'ds_atom_2', month: '2026-12', value: 200, quantity: 4 },
    { id: 'ds_atom_3', month: '2026-12', value: 300, quantity: 6 }
  ];
  await saveSalesRows(initialRows, 'replace', 'test-seed', { isFinal: true, batchId: 'b_seed_atom1' });
  const beforeMeta = await getSalesMeta();

  // Stage chunk 1 of a 2-chunk replace, then abort before chunk 2
  const abortedBatch = 'b_aborted_atom2';
  const staged = await saveSalesRows(
    [{ id: 'ds_new_1', month: '2026-12', value: 999, quantity: 1 }],
    'replace',
    'test-abort',
    { isFinal: false, batchId: abortedBatch }
  );
  assert.strictEqual(staged.staged, true);

  const liveAfterAbort = await getAllSalesRows();
  const afterMeta = await getSalesMeta();
  assert.strictEqual(liveAfterAbort.length, 3);
  assert.deepStrictEqual(liveAfterAbort.map((r) => r.id).sort(), ['ds_atom_1', 'ds_atom_2', 'ds_atom_3']);
  assert.strictEqual(afterMeta.updatedMs, beforeMeta.updatedMs);

  await query(`DELETE FROM distributor_sales_staging WHERE upload_batch_id = $1`, [abortedBatch]);
  console.log('PASS: test_sales_batch_atomicity');
  process.exit(0);
})().catch((err) => {
  console.error('FAIL: test_sales_batch_atomicity', err);
  process.exit(1);
});
