'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Phase 1 Step 5: SalesApi.postBatch Integration Check ===');

// The transactional save is shared by Distributors + Reports uploads and
// lives in core-engines.js (saveSalesImportBatch).
const core = fs.readFileSync(path.resolve(__dirname, '../js/core-engines.js'), 'utf8');
assert.ok(
  core.includes('window.SalesApi.isEnabled()') && core.includes('window.SalesApi.postBatch(batchId,'),
  'shared save must gate chunked SalesApi.postBatch behind window.SalesApi.isEnabled()'
);

const addBatchIdx = core.indexOf('store.distributorSales.addBatch(imported);');
const postBatchIdx = core.indexOf('window.SalesApi.postBatch(batchId,');
const catchIdx = core.indexOf('} catch (saveErr)', addBatchIdx);
assert.ok(addBatchIdx >= 0 && postBatchIdx > addBatchIdx && postBatchIdx < catchIdx,
  'SalesApi.postBatch must run inside the same try/rollback block immediately after addBatch');

const distSales = fs.readFileSync(path.resolve(__dirname, '../js/distributors-sales.js'), 'utf8');
const salesReport = fs.readFileSync(path.resolve(__dirname, '../js/sales-report.js'), 'utf8');
assert.ok(distSales.includes('window.saveSalesImportBatch('), 'Distributors upload uses shared save');
assert.ok(salesReport.includes('window.saveSalesImportBatch('), 'Reports upload uses shared save');

console.log('test_distributors_sales_api_batch.js PASSED');
