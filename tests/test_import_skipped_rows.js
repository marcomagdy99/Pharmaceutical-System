'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Imports: skipped rows are reported, and a name-only match takes the area with it ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/shared-report.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/shared-report-import.js'), 'utf8');
const html = fs.readFileSync(path.resolve(__dirname, '../reports.html'), 'utf8');

function grab(name) {
  const m = src.match(new RegExp('function ' + name + '\\([^)]*\\) \\{[\\s\\S]*?\\n\\}'));
  assert.ok(m, name + ' must exist');
  return m[0];
}
const names = ['doctorImportAreaMatches', 'findDuplicateDoctor', 'describeImportSkip', 'getPharmacyImportKeys', 'describePharmacySkip'];
const api = new Function(names.map(grab).join('\n') + '\nreturn {' + names.join(',') + '};')();

// 1. Two doctors, same name, different areas, no rep and no phone: two records, not one
const areas = [{ id: 'a1', name: 'Dokki', code: 'DOK' }, { id: 'a2', name: 'Nasr City', code: 'NAS' }];
const existing = [{ id: 'd1', name: 'Dr Ahmed Mohamed', area: 'Dokki', areaId: 'a1' }];
assert.strictEqual(api.findDuplicateDoctor({ name: 'Dr Ahmed Mohamed', area: 'Nasr City' }, existing, 'nasr city', areas), null,
  'the same name in another area is a different doctor');
assert.ok(api.findDuplicateDoctor({ name: 'Dr Ahmed Mohamed', area: 'Dokki' }, existing, 'dokki', areas),
  'the same name in the same area is the same doctor');
assert.ok(api.findDuplicateDoctor({ name: 'Dr Ahmed Mohamed', area: 'DOK' }, existing, 'dok', areas),
  'an area code on the row matches the recorded area');

// 2. With no area on the row, the name alone still decides
assert.ok(api.findDuplicateDoctor({ name: 'Dr Ahmed Mohamed' }, existing, '', areas),
  'no rep, no phone and no area falls back to the name');

// 3. Rep and phone matches are unchanged
const withRep = [{ id: 'd2', name: 'Dr Same', repId: 'r1', phone: '0100' }];
assert.ok(api.findDuplicateDoctor({ name: 'Dr Same', repId: 'r1' }, withRep, '', areas), 'same name and rep');
assert.strictEqual(api.findDuplicateDoctor({ name: 'Dr Same', repId: 'r2' }, withRep, '', areas), null,
  'a different rep is a different doctor when no phone matches');
assert.ok(api.findDuplicateDoctor({ name: 'Dr Same', phone: '0100' }, withRep, '', areas), 'same phone');

// 4. The reason shown to the uploader names what matched
assert.strictEqual(api.describeImportSkip({ name: 'Dr Same', repId: 'r1' }, withRep[0], ''), 'Same name and rep');
assert.strictEqual(api.describeImportSkip({ name: 'Dr Same', phone: '0100' }, withRep[0], ''), 'Same phone number');
assert.strictEqual(api.describeImportSkip({ name: 'Dr A', area: 'Dokki' }, existing[0], 'dokki'), 'Same name in the same area');
assert.strictEqual(api.describeImportSkip({ name: 'Dr A' }, existing[0], ''), 'Same name, and no rep, phone or area to tell them apart');

// 5. Pharmacy keys: rep, then address, then area, then name alone
assert.strictEqual(JSON.stringify(api.getPharmacyImportKeys({ name: 'Pharm X', repId: 'r1', address: '1 St' })), JSON.stringify(['rep:pharm x::r1', 'addr:pharm x::1 st']));
assert.strictEqual(JSON.stringify(api.getPharmacyImportKeys({ name: 'Pharm X', area: 'Dokki' })), JSON.stringify(['area:pharm x::dokki']));
assert.strictEqual(JSON.stringify(api.getPharmacyImportKeys({ name: 'Pharm X' })), JSON.stringify(['name:pharm x']));
assert.strictEqual(api.describePharmacySkip({ name: 'Pharm X', address: '1 St' }), 'Same name and address');

// 6. The preview carries the row number and the area into the pending rows
assert.ok(/rowNumber: idx \+ 1,/.test(src), 'the row number from the preview must be kept');
assert.strictEqual((src.match(/area: rowAreaText,/g) || []).length, 2, 'both importers must carry the area from the file');
assert.ok(/const rowAreaText = String\(r\.area \|\| r\.areaName \|\| r\.territory \|\| r\.brick/.test(src),
  'the area must be read from the file, including a territory column');

// 7. Both importers report what they skipped
assert.strictEqual((src.match(/const skippedRows = \[\];/g) || []).length, 2, 'each importer keeps its own skipped list');
assert.strictEqual((src.match(/skippedRows\.push\(\{/g) || []).length, 2, 'each importer records the rows it drops');
assert.ok(/renderImportResult\('doctorsImportResult', 'doctorsPreviewContainer', 'btnConfirmImportDoctors'/.test(src));
assert.ok(/renderImportResult\('pharmaciesImportResult', 'pharmaciesPreviewContainer', 'btnConfirmImportPharmacies'/.test(src));
assert.ok(/see the summary/.test(src), 'the toast must point at the summary');

// 8. The modals have somewhere to show it
assert.ok(/id="doctorsImportResult"/.test(html), 'the doctors modal needs a result block');
assert.ok(/id="pharmaciesImportResult"/.test(html), 'the pharmacies modal needs a result block');

// 9. Behaviour: the summary lists the skipped rows with their numbers and names
const boxes = {};
const els = {
  doctorsPreviewContainer: { style: {} },
  btnConfirmImportDoctors: { disabled: false },
  doctorsImportResult: { style: {}, innerHTML: '', scrollIntoView() {} },
};
const document = { getElementById: (id) => els[id] || null };
const window = { escapeHtml: (v) => String(v == null ? '' : v).replace(/</g, '&lt;') };
const renderImportResult = new Function('document', 'window', grab('renderImportResult') + '\nreturn renderImportResult;')(document, window);

renderImportResult('doctorsImportResult', 'doctorsPreviewContainer', 'btnConfirmImportDoctors', 97,
  [{ row: 12, name: 'Dr Ahmed Mohamed', reason: 'Same name in the same area' },
   { row: 51, name: 'Dr Mona Fathy', reason: 'Same phone number' }], 'doctors');
assert.strictEqual(els.btnConfirmImportDoctors.disabled, true, 'the import button must not run twice');
assert.strictEqual(els.doctorsPreviewContainer.style.display, 'none', 'the stale preview is hidden');
assert.ok(/97<\/strong> of <strong>99<\/strong> rows imported, <strong>2<\/strong> skipped/.test(els.doctorsImportResult.innerHTML),
  'the summary states imported and skipped counts');
assert.ok(/<td>12<\/td>/.test(els.doctorsImportResult.innerHTML), 'the skipped row numbers are listed');
assert.ok(/Dr Ahmed Mohamed/.test(els.doctorsImportResult.innerHTML), 'the skipped names are listed');
assert.ok(/Same name in the same area/.test(els.doctorsImportResult.innerHTML), 'and why each was skipped');
assert.strictEqual(els.doctorsImportResult.style.display, 'block');

// 10. A clean import says so rather than showing an empty table
els.doctorsImportResult.innerHTML = '';
renderImportResult('doctorsImportResult', 'doctorsPreviewContainer', 'btnConfirmImportDoctors', 100, [], 'doctors');
assert.ok(/100<\/strong> doctors imported\. No rows were skipped/.test(els.doctorsImportResult.innerHTML));
assert.ok(!/<table/.test(els.doctorsImportResult.innerHTML), 'no table when nothing was skipped');

console.log('PASS: skipped import rows are reported, and name-only matches take the area into account');
