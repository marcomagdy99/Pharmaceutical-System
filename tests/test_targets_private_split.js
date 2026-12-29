'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const repoRoot = path.resolve(__dirname, '..');
const salesSrc = fs.readFileSync(path.join(repoRoot, 'js/sales-report.js'), 'utf8');
const achSrc = fs.readFileSync(path.join(repoRoot, 'js/achievements-report.js'), 'utf8');

function extract(src, startMarker, endMarker) {
  const start = src.indexOf(startMarker);
  assert.ok(start >= 0, startMarker + ' not found');
  const end = src.indexOf(endMarker, start);
  assert.ok(end > start, endMarker + ' not found after ' + startMarker);
  return src.slice(start, end);
}

const code = [
  extract(salesSrc, 'function getAllProductsFlat() {', 'function getLinePrivatePercentDefault'),
  extract(salesSrc, 'function getLinePrivatePercentDefault(lineId) {', 'function currentTargetLineId'),
  extract(salesSrc, 'function normalizeTargetImportText(v) {', 'function renderTargetsImportResult')
].join('\n');

const areas = [
  { id: 'area_1', name: 'Giza IV', code: '661', lineId: 'line_1', repId: 'u_rep1' },
  { id: 'area_2', name: 'Giza V', code: '211', lineId: 'line_1', repId: null },
  { id: 'area_3', name: 'Other', code: '999', lineId: 'line_2', repId: 'u_rep1' }
];
const sandbox = {
  console, Number, String, Array, Map, Set, Math, Date, parseFloat, parseInt, isNaN,
  window: {
    MASTER_DATA: {
      areas,
      productLines: [
        { id: 'line_1', name: 'Pioneers', products: [{ id: 'prod_1', name: 'Cholerose', dosage: '10MG', price: 50 }] },
        { id: 'line_2', name: 'Other Line', products: [{ id: 'prod_2', name: 'OtherMed', price: 10 }] }
      ],
      companySettings: { targetPrivatePercentByLine: { line_1: 60 } }
    },
    store: {
      areas: { getAll: () => areas },
      users: { getAll: () => [{ id: 'u_rep1', name: 'Marco', employeeCode: 'REP-001' }] },
      productLines: { getAll: () => sandbox.window.MASTER_DATA.productLines },
      companySettings: { get: () => sandbox.window.MASTER_DATA.companySettings }
    }
  }
};
sandbox.window.window = sandbox.window;
vm.runInNewContext(code, sandbox);
const validate = sandbox.validateTargetsImportRows;
assert.strictEqual(typeof validate, 'function');

const header = ['Employee Code', 'Month', 'Product', 'Target Value', 'Private %'];
const result = validate([
  header,
  ['REP-001', '2026-01', 'Cholerose 10MG', 100000, ''],          // line default 60
  ['VACANT:211', '2026-01', 'Cholerose 10MG', 50000, '70%'],     // vacant override
  ['REP-001', '2026-02', 'Cholerose 10MG', 80000, 0.5],         // fraction = 50%
  ['REP-001', '2026-03', 'Cholerose 10MG', '', 60],             // blank value skipped
  ['NOPE', '2026-01', 'Cholerose 10MG', 1000, 60],              // bad code
  ['REP-001', '2026-13', 'Cholerose 10MG', 1000, 60],           // bad month
  ['REP-001', '2026-01', 'MissingMed', 1000, 60],               // bad product
  ['REP-001', '2026-01', 'Cholerose 10MG', -5, 60],             // negative
  ['REP-001', '2026-01', 'Cholerose 10MG', 1000, 140],          // pct out of range
  ['REP-001', '2026-01', 'Cholerose 10MG', 120000, 60]          // duplicate, last wins
]);
assert.strictEqual(result.valid.length, 3, JSON.stringify(result));
assert.strictEqual(result.skippedBlank, 1);
assert.strictEqual(result.errors.length, 5, result.errors.join(' | '));
assert.strictEqual(result.warnings.length, 1);
const jan = result.valid.find((t) => t.areaId === 'area_1' && t.month === '2026-01');
assert.strictEqual(jan.target, 120000, 'duplicate last row wins');
assert.strictEqual(jan.privatePercent, 60);
assert.strictEqual(jan.privatePercentSource, 'line-default');
assert.strictEqual(jan.lineId, 'line_1');
assert.strictEqual(jan.targetUnits, 2400, 'units derived from price');
const vacant = result.valid.find((t) => t.areaId === 'area_2');
assert.strictEqual(vacant.repId, null, 'vacant target stays linked to Area');
assert.strictEqual(vacant.privatePercent, 70);
assert.strictEqual(vacant.privatePercentSource, 'import');
const feb = result.valid.find((t) => t.month === '2026-02');
assert.strictEqual(feb.privatePercent, 50, '0.5 read as 50%');

// Vacant template form carries the Area name; older forms still import.
// Past months in the current year stay importable/editable (wrong entries
// can be fixed) — only the Settings default is non-retroactive.
const pastMonth = `${new Date().getFullYear()}-01`;
const vacantForms = validate([
  header,
  ['VACANT:211 - Giza V', pastMonth, 'Cholerose 10MG', 50000, 70],
  ['VACANT - Giza V (211)', pastMonth, 'Cholerose 10MG', 51000, 70],
  ['REP-001', pastMonth, 'Cholerose 10MG', 90000, 55]
]);
assert.strictEqual(vacantForms.errors.length, 0, vacantForms.errors.join(' | '));
assert.strictEqual(vacantForms.valid.length, 2, 'vacant duplicate last row wins + rep row');
const pastVacant = vacantForms.valid.find((t) => t.areaId === 'area_2');
assert.strictEqual(pastVacant.month, pastMonth);
assert.strictEqual(pastVacant.target, 51000);
const pastRep = vacantForms.valid.find((t) => t.areaId === 'area_1');
assert.strictEqual(pastRep.month, pastMonth, 'past month same year accepted');
assert.strictEqual(pastRep.privatePercent, 55);
// Template writes the Area name and Manage Targets has no past-month block.
assert.ok(salesSrc.includes('VACANT:${area.code || area.id} - ${area.name}'),
  'template shows vacant Area name');
assert.ok(!/past month|previous month/i.test(extract(salesSrc, 'function saveTarget() {', 'function deleteTarget')),
  'saveTarget does not block past months');

// Area column: a rep can hold more than one Area in the same line.
areas.push({ id: 'area_4', name: 'Giza VI', code: '212', lineId: 'line_1', repId: 'u_rep1' });
const header6 = ['Employee Code', 'Area', 'Month', 'Product', 'Target Value', 'Private %'];
const areaCol = validate([
  header6,
  ['REP-001', 'Giza IV (661)', '2026-04', 'Cholerose 10MG', 1000, 60],
  ['REP-001', '212', '2026-04', 'Cholerose 10MG', 2000, 60],
  ['REP-001', 'Giza V', '2026-04', 'Cholerose 10MG', 3000, 60],
  ['VACANT:211 - Giza V', 'Giza V (211)', '2026-04', 'Cholerose 10MG', 4000, 60]
]);
assert.strictEqual(areaCol.valid.length, 3, JSON.stringify(areaCol));
assert.strictEqual(areaCol.errors.length, 1, areaCol.errors.join(' | '));
assert.ok(/not assigned/.test(areaCol.errors[0]), 'wrong Area for rep rejected');
assert.ok(areaCol.valid.find((t) => t.areaId === 'area_1'));
assert.ok(areaCol.valid.find((t) => t.areaId === 'area_4'));
assert.ok(areaCol.valid.find((t) => t.areaId === 'area_2' && t.repId === null), 'vacant row carries Area');
// Without Area column the multi-Area rep is ambiguous, with guidance.
const ambiguous = validate([header, ['REP-001', '2026-04', 'Cholerose 10MG', 1000, 60]]);
assert.strictEqual(ambiguous.valid.length, 0);
assert.ok(/Area column/.test(ambiguous.errors[0]), ambiguous.errors[0]);
areas.pop();
assert.ok(salesSrc.includes("['Employee Code', 'Area', 'Month', 'Product', 'Target Value', 'Private %']"),
  'template has Area column');

// Achievements denominators come from the stored snapshot.
assert.ok(achSrc.includes('targetSplitFactor'), 'achievements splits target by snapshot');
assert.ok(/privatePercent/.test(achSrc), 'achievements reads privatePercent snapshot');
assert.ok(!/targets = targets\.filter\(\(t\) => !t\.salesType/.test(achSrc),
  'old total-denominator filter is gone');

// Regression: handleTargetsImportFile must wrap file.arrayBuffer() in a
// Uint8Array — SheetJS type:'array' parses a raw ArrayBuffer as an empty
// sheet, so every upload failed with "Missing columns" (found 2026-12-29
// by generating a real template file and re-importing it).
assert.ok(salesSrc.includes('window.XLSX.read(new Uint8Array(buf)'),
  'targets import wraps ArrayBuffer in Uint8Array');
{
  const xlsxSandbox = { console };
  xlsxSandbox.window = xlsxSandbox;
  vm.runInNewContext(fs.readFileSync(path.join(repoRoot, 'js/xlsx.full.min.js'), 'utf8'), xlsxSandbox);
  const X = xlsxSandbox.XLSX;
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([header, ['REP-001', '2026-12', 'Cholerose 10MG', 1000, 60]]), 'Targets');
  const buf = Buffer.from(X.write(wb, { type: 'buffer', bookType: 'xlsx' }));
  const arrayBuffer = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const parsed = X.read(new Uint8Array(arrayBuffer), { type: 'array', cellDates: true });
  const aoa = X.utils.sheet_to_json(parsed.Sheets[parsed.SheetNames[0]], { header: 1, defval: '' });
  assert.strictEqual(JSON.stringify(aoa[0]), JSON.stringify(header), 'uploaded sheet header survives the read path');
  assert.strictEqual(validate(aoa).valid.length, 1, 'uploaded sheet validates');
}

console.log('PASS: targets Private/Bulk split, vacant import, per-row errors');
