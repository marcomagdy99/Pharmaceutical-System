'use strict';
const assert = require('assert');
const { diffEntity } = require('../backend/src/utils/masterReconcile');

console.log('=== Phase 0: Master Reconciliation Audit Tests ===');

// 1. Only in blob, only in table, field diff, and matching row
const blobRows = [
  { id: 'r_same', status: 'approved', amount: 100 },
  { id: 'r_blob_only', status: 'pending_dm', amount: 200 },
  { id: 'r_diff', status: 'pending_lm', amount: 300 }
];
const tableRows = [
  { id: 'r_same', status: 'approved', amount: 100 },
  { id: 'r_table_only', status: 'approved', amount: 400 },
  { id: 'r_diff', status: 'pending_dm', amount: 300 }
];

const report = diffEntity(blobRows, tableRows, ['status', 'amount']);
assert.strictEqual(report.blobCount, 3);
assert.strictEqual(report.tableCount, 3);
assert.deepStrictEqual(report.counts, { onlyInBlob: 1, onlyInTable: 1, fieldDiffs: 1 });
assert.deepStrictEqual(report.onlyInBlob, ['r_blob_only']);
assert.deepStrictEqual(report.onlyInTable, ['r_table_only']);
assert.deepStrictEqual(report.fieldDiffs, [
  { id: 'r_diff', fields: { status: { blob: 'pending_lm', table: 'pending_dm' } } }
]);

// 2. Identical stores produce zero diffs
const clean = diffEntity(blobRows, blobRows, ['status', 'amount']);
assert.deepStrictEqual(clean.counts, { onlyInBlob: 0, onlyInTable: 0, fieldDiffs: 0 });
assert.deepStrictEqual(clean.onlyInBlob, []);
assert.deepStrictEqual(clean.onlyInTable, []);
assert.deepStrictEqual(clean.fieldDiffs, []);

// 3. Caps sample arrays at 20 by default while keeping exact counts
const manyBlob = Array.from({ length: 25 }, (_, i) => ({ id: `b_${i}`, status: 'pending' }));
const capped = diffEntity(manyBlob, [], ['status']);
assert.strictEqual(capped.counts.onlyInBlob, 25);
assert.strictEqual(capped.onlyInBlob.length, 20);

console.log('test_master_reconcile.js PASSED');
