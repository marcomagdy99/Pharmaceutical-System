'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

console.log('=== Distributors audit fixes ===');

// ---------- parseSalesNumber: strict, Arabic digits, separators ----------
global.window = global;
require('../js/core-engines.js');
const parse = window.parseSalesNumber;
assert.strictEqual(parse(1500), 1500);
assert.strictEqual(parse('1,250.50'), 1250.5);
assert.strictEqual(parse('1.250,50'), 1250.5);
assert.strictEqual(parse('١٢٥٠٫٥٠'), 1250.5);
assert.strictEqual(parse('(1,500)'), -1500);
assert.strictEqual(parse('1500-'), -1500);
assert.strictEqual(parse('-250'), -250);
['12abc34', '1e6', '5-3', 'Infinity', '-Infinity', 'abc', '', '1.2.3', '12,34,56'].forEach((v) => {
  assert.ok(Number.isNaN(parse(v)), `must reject ${v}`);
});
assert.ok(Number.isNaN(parse(Infinity)));
console.log('ok parseSalesNumber');

// ---------- totals / headers / skipped summary ----------
assert.strictEqual(window.isSalesTotalRowText('Grand Total'), true);
assert.strictEqual(window.isSalesTotalRowText('الإجمالي'), true);
assert.strictEqual(window.isSalesTotalRowText('المجموع'), true);
assert.strictEqual(window.isSalesTotalRowText('Total Care Cream'), false);
const headerCheck = window.salesImportMissingHeaders(
  { product: 'Product', value: 'Value', quantity: 'Qty' },
  ['Product', 'Amount'],
);
assert.deepStrictEqual(headerCheck.missing.map((m) => m.role), ['value', 'quantity']);
assert.deepStrictEqual(headerCheck.found, ['Product', 'Amount']);
const tracker = window.createSalesSkippedTracker();
window.recordSalesSkipped(tracker, 'blank', 4);
window.recordSalesSkipped(tracker, 'bad-value', 6);
window.recordSalesSkipped(tracker, 'total-row', 10);
const summary = window.formatSalesSkippedSummary(tracker);
assert.ok(/blank 1 \(row 4\)/.test(summary), summary);
assert.ok(/bad value 1 \(row 6\)/.test(summary), summary);
assert.ok(/total\/footer row 1 \(row 10\)/.test(summary), summary);
console.log('ok import helpers');

// ---------- store: pending, bulk renormalize, anonymous, alias move, overrides ----------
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
    { id: 'rep2', role: 'medical_rep', lineId: 'line2' },
  ],
  productLines: [
    { id: 'line1', name: 'Line 1', products: [{ id: 'p1', name: 'Prod 1', cutPoint: 10, aliases: [{ distributorId: 'dist1', rawText: 'RAW P' }] }] },
    { id: 'line2', name: 'Line 2', products: [{ id: 'p2', name: 'Prod 2', cutPoint: 0, aliases: [] }] },
  ],
  areas: [
    { id: 'a1', name: 'Dokki', lineId: 'line1', repId: 'rep1', aliases: [{ distributorId: 'dist1', rawText: 'XYZ Raw' }] },
    { id: 'a2', name: 'Dokki', lineId: 'line2', repId: 'rep2', aliases: [] },
    { id: 'a3', name: 'Nasr', lineId: 'line1', repId: 'rep1', aliases: [] },
  ],
  distributors: [{ id: 'dist1', name: 'Dist One' }],
  pharmacyOverrides: [],
  bulkWeights: [
    { id: 'bw1', productId: 'p1', areaId: 'a1', weight: 30, lineId: 'line1' },
    { id: 'bw2', productId: 'p1', areaId: 'a3', weight: 30, lineId: 'line1' },
    { id: 'bw3', productId: 'p1', areaId: 'deleted_area', weight: 40, lineId: 'line1' },
  ],
  importBatches: [
    { id: 'batch_old1', distributorId: 'dist1', month: '2026-12', fileName: 'a.xlsx', rowCount: 2 },
    { id: 'batch_old2', distributorId: 'dist1', month: '2026-12', fileName: 'b.xlsx', rowCount: 3 },
    { id: 'batch_other', distributorId: 'dist1', month: '2026-11', fileName: 'a.xlsx', rowCount: 1 },
  ],
  distributorSales: [],
};
delete require.cache[require.resolve('../js/store.js')];
require('../js/store.js');
const store = window.store;

// replace detection: all batches for distributor+month, any filename
assert.deepStrictEqual(
  store.importBatches.findAll('dist1', '2026-12').map((b) => b.id),
  ['batch_old1', 'batch_old2'],
);

// pending area: alias exists only for line1, row is line2 -> still pending
window.MASTER_DATA.distributorSales = [
  { id: 's_line2', distributorId: 'dist1', month: '2026-12', productId: 'p2', lineId: 'line2', areaRaw: 'XYZ Raw', value: 10, quantity: 1 },
  { id: 's_line1', distributorId: 'dist1', month: '2026-12', productId: 'p1', lineId: 'line1', areaRaw: 'XYZ Raw', value: 10, quantity: 1 },
];
let pending = store.distributorSales.getPendingAreaTexts();
assert.strictEqual(pending.length, 1, JSON.stringify(pending));
assert.strictEqual(pending[0].count, 1, 'only the line2 row is pending');

// product alias link moves alias off the old product
store.productLines.addProductAlias('line2', 'p2', 'dist1', 'RAW P');
assert.strictEqual(window.MASTER_DATA.productLines[0].products[0].aliases.length, 0, 'old product loses alias');
assert.strictEqual(window.MASTER_DATA.productLines[1].products[0].aliases.length, 1);

// pharmacy override identity + duplicate replace (same pharmacy+line)
const first = store.pharmacyOverrides.save({
  distributorId: 'dist1', pharmacyCode: '00123', pharmacyName: 'صيدلية النور',
  mode: 'single', areaId: 'a1', effectiveScope: 'all_history',
});
const second = store.pharmacyOverrides.save({
  distributorId: 'dist1', pharmacyCode: '123', pharmacyName: 'صيدليه النور',
  mode: 'single', areaId: 'a3', effectiveScope: 'all_history',
});
assert.strictEqual(store.pharmacyOverrides.getAll().length, 1, 'duplicate replaces, not coexists');
assert.strictEqual(second.id, first.id);
assert.strictEqual(second.areaId, 'a3');
assert.ok(store.pharmacyOverrides.findMatch('dist1', '٠١٢٣', '', '2026-12', 'line1'), 'Arabic-Indic code matches');
assert.ok(store.pharmacyOverrides.findMatch('dist1', '', 'صيدلية النور', '2026-12', 'line1'), 'Arabic name variant matches');
// same pharmacy, other line coexists
store.pharmacyOverrides.save({
  distributorId: 'dist1', pharmacyCode: '123', pharmacyName: 'صيدلية النور',
  mode: 'single', areaId: 'a2', effectiveScope: 'all_history',
});
assert.strictEqual(store.pharmacyOverrides.getAll().length, 2, 'other line keeps its own override');
window.MASTER_DATA.pharmacyOverrides = [];

// bulk renormalize + anonymous rows stand alone + quantity null preserved
window.MASTER_DATA.distributorSales = [
  { id: 'anon1', batchId: 'b1', distributorId: 'dist1', month: '2026-12', productId: 'p1', lineId: 'line1', pharmacyCode: '', pharmacyName: '', value: 100, quantity: 8 },
  { id: 'anon2', batchId: 'b1', distributorId: 'dist1', month: '2026-12', productId: 'p1', lineId: 'line1', pharmacyCode: '', pharmacyName: '', value: 100, quantity: 8 },
  { id: 'big1', batchId: 'b1', distributorId: 'dist1', month: '2026-12', productId: 'p1', lineId: 'line1', pharmacyCode: '001', pharmacyName: 'Pharm', value: 1000, quantity: 30 },
  { id: 'noqty', batchId: 'b1', distributorId: 'dist1', month: '2026-12', productId: 'p2', lineId: 'line2', pharmacyCode: '002', pharmacyName: 'Pharm 2', value: 500, quantity: null },
];
store.distributorSales.applyCutPointAndBulk(false);
const rows = window.MASTER_DATA.distributorSales;
const anon = rows.filter((r) => r.id.startsWith('anon'));
assert.ok(anon.every((r) => r.quantity === 8), 'anonymous rows do not share a cutPoint: ' + JSON.stringify(anon));
const bulk = rows.filter((r) => r.salesType === 'bulk');
assert.strictEqual(bulk.length, 2, 'deleted-area weight renormalized over survivors');
const bulkQty = bulk.reduce((a, r) => a + r.quantity, 0);
const bulkVal = bulk.reduce((a, r) => a + r.value, 0);
assert.strictEqual(Math.round(bulkQty * 100) / 100, 20, 'surplus quantity fully distributed');
assert.strictEqual(Math.round(bulkVal * 100) / 100, 666.67, 'surplus value fully distributed');
assert.ok(bulk.every((r) => Math.abs(r.bulkWeight - 50) < 0.01), 'effective weight 50/50');
assert.strictEqual(rows.find((r) => r.id === 'noqty').quantity, null, 'missing quantity stays null');
console.log('ok store mapping/bulk/overrides');

// ---------- server: master scope + catalog guard + quantity round-trip ----------
const { scopeMasterPayload, mergeScopedMasterPayload } = require('../backend/src/utils/masterScope');
const { guardCatalogWrites } = require('../backend/src/utils/masterCatalog');
const payload = {
  users: [], areas: [], productLines: [], companySettings: {},
  distributors: [{ id: 'dist1', name: 'Dist One', type: 'commercial', columnMap: { product: 'P' }, mappingSampleHeaders: ['P'] }],
  importBatches: [{ id: 'b1' }], pharmacyOverrides: [{ id: 'o1' }], bulkWeights: [{ id: 'w1' }],
  sales: [{ id: 's1' }], distributorSales: [{ id: 'ds1' }],
};
const repView = scopeMasterPayload(JSON.parse(JSON.stringify(payload)), { id: 'rep1', role: 'medical_rep' }, 'medical_rep', { subordinateIds: [], lineIds: ['line1'] });
assert.deepStrictEqual(repView.distributors, [{ id: 'dist1', name: 'Dist One' }], 'id+name only, filters still work');
['importBatches', 'pharmacyOverrides', 'bulkWeights', 'sales', 'distributorSales'].forEach((k) => {
  assert.ok(!(k in repView), k + ' must not reach non-admin');
});
const adminView = scopeMasterPayload(JSON.parse(JSON.stringify(payload)), { id: 'a', role: 'admin' }, 'admin', {});
assert.ok(adminView.distributors[0].columnMap, 'admin keeps mapping');

const base = JSON.parse(JSON.stringify(payload));
const incoming = JSON.parse(JSON.stringify(payload));
incoming.importBatches = [{ id: 'planted' }];
incoming.pharmacyOverrides = [{ id: 'planted' }];
const merged = mergeScopedMasterPayload(base, incoming, { id: 'lm1', role: 'line_manager' }, 'line_manager', { subordinateIds: [], lineIds: ['line1'] });
const guarded = guardCatalogWrites(merged, base, { id: 'lm1' }, 'line_manager', { subordinateIds: [], lineIds: ['line1'] });
assert.deepStrictEqual(merged.importBatches, base.importBatches, 'stored importBatches win');
assert.deepStrictEqual(merged.pharmacyOverrides, base.pharmacyOverrides, 'stored pharmacyOverrides win');
assert.ok(guarded.rejected.some((r) => r.collection === 'importBatches'));

const guardsSrc = read('backend/src/utils/masterGuards.js');
assert.ok(/delete next\.sales;/.test(guardsSrc) && /delete next\.distributorSales;/.test(guardsSrc),
  'master write strips planted sales');
const salesRoute = read('backend/src/routes/sales.js');
assert.ok(/requireRoles\(\['admin'\]\)/.test(salesRoute), 'sales batch admin-only');
assert.ok(/batchId \}\)/.test(salesRoute) && !/r\.batchId \|\| batchId/.test(salesRoute), 'row batchId forced to request batch');
const stateRoute = read('backend/src/routes/state.js');
assert.ok(/router\.put\('\/distributor-sales', requireAuth, requireRoles\(\['admin'\]\)/.test(stateRoute),
  'distributor-sales PUT admin-only');

const { sqlRowToFrontendObj } = require('../backend/src/utils/salesStore');
assert.strictEqual(sqlRowToFrontendObj({ id: 'x', sales_month: '2026-12', quantity: null, value: '100', extra: {} }).quantity, null);
const storeSrc = read('backend/src/utils/salesStore.js');
assert.ok(!/COALESCE\(x\.quantity, 0\)/.test(storeSrc), 'quantity NULL not coalesced to 0');
assert.ok(/ALTER COLUMN quantity DROP NOT NULL/.test(storeSrc), 'existing table quantity nullable');
console.log('ok server scope/guards/quantity');

// ---------- client wiring: delete server-first, reports posts, rematch push ----------
const distSales = read('js/distributors-sales.js');
const deleteIdx = distSales.indexOf('await window.SalesApi.deleteBatch(batchId)');
const localDeleteIdx = distSales.indexOf('window.store.distributorSales.deleteByBatch(batchId)', deleteIdx);
assert.ok(deleteIdx > -1 && localDeleteIdx > deleteIdx, 'deleteImportBatch calls server before local delete');
assert.ok(/pushRematchedSalesToServer/.test(distSales), 'alias/override rematch pushes to server');
const salesReport = read('js/sales-report.js');
assert.ok(/window\.saveSalesImportBatch\(/.test(salesReport), 'Reports upload uses shared server-posting save');
assert.ok(/window\.saveSalesImportBatch\(/.test(distSales), 'Distributors upload uses shared save');
assert.ok(!/find\(distId, monthKey, file\.name\)/.test(distSales), 'replace ignores filename');
console.log('ok client wiring');

// ---------- cold load: queue + deep link + failure message ----------
async function coldLoadTest() {
  const listeners = {};
  const elements = {};
  const fakeDocument = {
    readyState: 'complete',
    body: { firstChild: null, insertBefore(el) { elements[el.id] = el; } },
    addEventListener(type, fn) { listeners[type] = fn; },
    getElementById(id) { return elements[id] || null; },
    createElement() {
      return {
        children: [], style: {}, className: '', textContent: '',
        setAttribute() {}, appendChild(c) { this.children.push(c); },
        addEventListener() {}, remove() { delete elements[this.id]; },
      };
    },
    contains: () => true,
  };
  elements.pageContent = {
    firstChild: null,
    insertBefore(el) { elements[el.id] = el; },
  };
  let resolveLoad;
  let rejectLoad;
  let loadCalls = 0;
  const sandbox = {
    console, URLSearchParams, setTimeout,
    document: fakeDocument,
    location: { search: '?tab=import', hash: '' },
    PharmLazy: {
      loadReport() {
        loadCalls++;
        return new Promise((resolve, reject) => { resolveLoad = resolve; rejectLoad = reject; });
      },
    },
    addEventListener() {},
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('js/distributors-inline.js'), sandbox);
  // early click before module arrives: queued, not lost
  sandbox.switchDistTab('import');
  assert.strictEqual(loadCalls, 1, 'load started');
  const seen = [];
  sandbox.switchDistTab = (tab) => seen.push(tab);
  sandbox.populateUploadControls = () => {};
  resolveLoad(true);
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(seen.includes('import'), 'queued deep-link tab replayed: ' + JSON.stringify(seen));
  assert.strictEqual(sandbox.__distSalesReady, true);

  // failure shows a message
  const sandbox2 = {
    console, URLSearchParams, setTimeout,
    document: fakeDocument,
    location: { search: '', hash: '' },
    PharmLazy: { loadReport: () => Promise.reject(new Error('offline')) },
    addEventListener() {},
  };
  sandbox2.window = sandbox2;
  vm.createContext(sandbox2);
  vm.runInContext(read('js/distributors-inline.js'), sandbox2);
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(elements.distSalesLoadError, 'load failure message shown');
  console.log('ok cold load');
}

coldLoadTest().then(() => {
  console.log('PASS: Distributors audit fixes');
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
