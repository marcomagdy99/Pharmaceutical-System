'use strict';
/**
 * Marco's Distributors decisions, 2026-12-30:
 * 1. Exact catalog product name still needs manual mapping per distributor.
 * 2. Brick matching several Areas resolves by the product's line; still
 *    ambiguous inside the line stays Pending, never guess the first.
 * 3. Returns are deducted from the pharmacy month before Bulk.
 * 4. Deleting a distributor with sales is blocked, client and server.
 * 5. Multi-sheet Excel: first sheet only.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

console.log('=== Distributors decisions ===');

global.window = global;
global.document = {
  getElementById: () => null,
  querySelectorAll: () => [],
  addEventListener: () => {},
  dispatchEvent: () => true,
};
global.CustomEvent = class { constructor(type, opts) { this.type = type; this.detail = opts && opts.detail; } };
global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

window.MASTER_DATA = {
  users: [
    { id: 'rep1', role: 'medical_rep', lineId: 'line1' },
    { id: 'rep2', role: 'medical_rep', lineId: 'line1' },
    { id: 'rep3', role: 'medical_rep', lineId: 'line2' },
  ],
  productLines: [
    { id: 'line1', name: 'Pioneers', products: [{ id: 'p1', name: 'Cholerose 10', cutPoint: 10, aliases: [] }] },
    { id: 'line2', name: 'Cardio', products: [{ id: 'p2', name: 'CardioShield', cutPoint: 0, aliases: [] }] },
  ],
  areas: [
    { id: 'a1', name: 'Giza V - Brick 1', code: 'GZA-B49', lineId: 'line1', repId: 'rep1', bricks: ['Giza'], aliases: [] },
    { id: 'a2', name: 'Giza V - Brick 2', code: 'GZA-B50', lineId: 'line1', repId: 'rep2', bricks: ['Giza'], aliases: [] },
    { id: 'a3', name: 'Giza V - Brick 1', code: 'GZA-B49', lineId: 'line2', repId: 'rep3', bricks: ['Giza'], aliases: [] },
  ],
  distributors: [
    { id: 'dist1', name: 'Dist One' },
    { id: 'dist2', name: 'Dist Two' },
    { id: 'dist_empty', name: 'Empty Dist' },
  ],
  pharmacyOverrides: [],
  bulkWeights: [{ id: 'bw1', productId: 'p1', areaId: 'a1', weight: 100, lineId: 'line1' }],
  importBatches: [],
  distributorSales: [],
};
require('../js/store.js');
const store = window.store;

// 1. Exact name, no alias yet: stays pending, no auto-link.
window.MASTER_DATA.distributorSales = [
  { id: 's1', distributorId: 'dist1', month: '2026-12', product: 'Cholerose 10', areaRaw: 'Giza', pharmacyCode: '001', pharmacyName: 'Pharm', value: 100, quantity: 5 },
];
assert.strictEqual(store.distributorSales.applyProductMatching(false), 0, 'exact name must not auto-link');
assert.ok(!window.MASTER_DATA.distributorSales[0].productId, 'no productId before manual mapping');
assert.strictEqual(store.distributorSales.getPendingProductTexts().length, 1, 'exact name shows as pending product');

// Manual mapping is per distributor: dist1 alias does not cover dist2.
store.productLines.addProductAlias('line1', 'p1', 'dist1', 'Cholerose 10');
assert.ok(store.productLines.findProductByAlias('dist1', 'Cholerose 10'), 'manual alias resolves dist1');
assert.strictEqual(store.productLines.findProductByAlias('dist2', 'Cholerose 10'), null, 'dist2 still needs its own mapping');
assert.strictEqual(store.distributorSales.applyProductMatching(false), 1, 'manual alias matches the row');
console.log('ok 1 manual product mapping');

// 2. Brick Giza matches a1+a2 in line1 (tie) and a3 in line2.
assert.strictEqual(store.areas.findByBrickNameForLine('Giza', 'line2').id, 'a3', 'product line resolves cross-line brick');
assert.strictEqual(store.areas.findByBrickNameForLine('Giza', 'line1'), null, 'tie inside the line is ambiguous');
store.distributorSales.applyAreaMatching(false, false);
const s1 = window.MASTER_DATA.distributorSales[0];
assert.ok(!s1.areaId, 'ambiguous brick row stays unassigned, not guessed to first area');
let pending = store.distributorSales.getPendingAreaTexts();
assert.strictEqual(pending.length, 1, 'ambiguous brick shows in Pending Areas');
assert.strictEqual(pending[0].areaRaw, 'Giza');

// Manual choice resolves it.
store.areas.addAlias('a2', 'dist1', 'Giza');
store.distributorSales.applyAreaMatching(true, false);
assert.strictEqual(s1.areaId, 'a2', 'manual Pending choice wins');
assert.strictEqual(store.distributorSales.getPendingAreaTexts().length, 0, 'pending cleared after manual choice');

// Cross-line row resolves by its product's line with no manual step.
window.MASTER_DATA.distributorSales.push(
  { id: 's2', distributorId: 'dist1', month: '2026-12', productId: 'p2', lineId: 'line2', areaRaw: 'Giza', pharmacyCode: '002', pharmacyName: 'Pharm 2', value: 50, quantity: 2 },
);
store.distributorSales.applyAreaMatching(false, false);
assert.strictEqual(window.MASTER_DATA.distributorSales.find((r) => r.id === 's2').areaId, 'a3', 'line2 brick resolves to line2 area');
console.log('ok 2 brick ambiguity');

// 3. Returns deducted before Bulk: 30 sold, 10 returned, cutPoint 10.
window.MASTER_DATA.distributorSales = [
  { id: 'sale', batchId: 'b1', distributorId: 'dist1', month: '2026-12', productId: 'p1', lineId: 'line1', pharmacyCode: '001', pharmacyName: 'Pharm', value: 3000, quantity: 30 },
  { id: 'ret', batchId: 'b1', distributorId: 'dist1', month: '2026-12', productId: 'p1', lineId: 'line1', pharmacyCode: '001', pharmacyName: 'Pharm', value: -1000, quantity: -10 },
];
store.distributorSales.applyCutPointAndBulk(false);
const bulkRows = window.MASTER_DATA.distributorSales.filter((r) => r.salesType === 'bulk');
const bulkQty = bulkRows.reduce((a, r) => a + r.quantity, 0);
const totalQty = window.MASTER_DATA.distributorSales.reduce((a, r) => a + r.quantity, 0);
const totalVal = window.MASTER_DATA.distributorSales.reduce((a, r) => a + r.value, 0);
assert.strictEqual(bulkQty, 10, 'bulk is net 20 minus cutPoint 10, returns deducted first');
assert.strictEqual(totalQty, 20, 'net quantity preserved');
assert.strictEqual(totalVal, 2000, 'net value preserved');
console.log('ok 3 returns before bulk');

// 4a. Client: distributor with sales (or batches) cannot be deleted.
assert.strictEqual(store.distributors.delete('dist1'), false, 'delete blocked with sales rows');
assert.ok(store.distributors.getById('dist1'), 'distributor with sales still there');
window.MASTER_DATA.distributorSales = [];
window.MASTER_DATA.importBatches = [{ id: 'b1', distributorId: 'dist2', month: '2026-12' }];
assert.strictEqual(store.distributors.delete('dist2'), false, 'delete blocked with import batches');
assert.strictEqual(store.distributors.delete('dist_empty'), true, 'empty distributor deletes');
assert.strictEqual(store.distributors.getById('dist_empty'), null);
const distUi = read('js/distributors.js');
assert.ok(/Cannot delete a distributor with sales/.test(distUi), 'UI explains the block');
console.log('ok 4a client delete block');

// 5. First sheet only in every sales upload path.
['js/distributors-sales.js', 'js/shared-report-import.js', 'js/sales-report.js'].forEach((f) => {
  assert.ok(/SheetNames\[0\]/.test(read(f)), f + ' reads first sheet');
  assert.ok(!/SheetNames\[1\]/.test(read(f)), f + ' never reads second sheet');
});
console.log('ok 5 first sheet only');

// 4b. Server: master save removing a distributor with ledger sales restores it.
const { enforceMasterWriteGuards } = require('../backend/src/utils/masterGuards');
const clone = (v) => JSON.parse(JSON.stringify(v));
const base = {
  users: [{ id: 'admin1', role: 'admin', name: 'Admin', status: 'Active' }],
  distributors: [{ id: 'dist1', name: 'Dist One' }, { id: 'dist_empty', name: 'Empty' }],
  productLines: [], companySettings: {}, areas: [], visits: [],
};
const admin = { id: 'admin1', role: 'admin' };
const txWithSales = {
  query: async (sql, params) => {
    if (sql.includes('distributor_sales_records')) {
      const ids = (params && params[0]) || [];
      return { rows: ids.filter((id) => id === 'dist1').map((id) => ({ distributor_id: id })) };
    }
    return { rows: [] };
  },
};

(async () => {
  const incoming = clone(base);
  incoming.distributors = [];
  const res = await enforceMasterWriteGuards(incoming, clone(base), admin, txWithSales);
  assert.ok(res.ok, 'save itself accepted');
  assert.deepStrictEqual(res.payload.distributors.map((d) => d.id), ['dist1'],
    'distributor with sales restored, empty one deleted');
  assert.ok(res.catalogRejected.some((r) => r.collection === 'distributors' && r.id === 'dist1' && r.reason === 'has_sales'),
    'refusal named in catalogRejected: ' + JSON.stringify(res.catalogRejected));
  console.log('ok 4b server delete block');
  console.log('PASS: Distributors decisions');
})().catch((err) => { console.error(err); process.exit(1); });
