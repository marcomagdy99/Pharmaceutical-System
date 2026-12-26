'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Phase 1 Step 5: distributors.js SalesApi.postBatch Integration Check ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/distributors.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/distributors-sales.js'), 'utf8');
assert.ok(
  src.includes('window.SalesApi.isEnabled()') && src.includes('window.SalesApi.postBatch(batchId,'),
  'distributors.js must gate chunked SalesApi.postBatch behind window.SalesApi.isEnabled()'
);

const addBatchIdx = src.indexOf('window.store.distributorSales.addBatch(imported);');
const postBatchIdx = src.indexOf('window.SalesApi.postBatch(batchId,');
const catchIdx = src.indexOf('} catch (saveErr)', addBatchIdx);
assert.ok(addBatchIdx >= 0 && postBatchIdx > addBatchIdx && postBatchIdx < catchIdx,
  'SalesApi.postBatch must run inside the same try/rollback block immediately after addBatch');

console.log('test_distributors_sales_api_batch.js PASSED');
