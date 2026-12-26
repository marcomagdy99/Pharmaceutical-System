'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Reports 13: imports take the row\'s area and dedupe rows with no rep and no contact detail ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/shared-report.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/shared-report-import.js'), 'utf8');

function body(fnName) {
  const start = src.indexOf('function ' + fnName + '(');
  assert.ok(start >= 0, fnName + ' must exist');
  let depth = 0, i = src.indexOf('{', start);
  const open = i;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) break; }
  }
  return src.slice(open, i + 1);
}
const doctors = body('confirmImportDoctors');
const pharmacies = body('confirmImportPharmacies');

// 1. Neither importer falls back to "the first area the rep has"
assert.ok(!/repAreas\[0\] : null;/.test(src), 'the blind first-area fallback must be gone');
for (const [name, fn] of [['doctors', doctors], ['pharmacies', pharmacies]]) {
  assert.ok(/const defaultArea = rowArea \|\| \(repAreas\.length === 1 \? repAreas\[0\] : null\);/.test(fn),
    name + ' must use the row area, or the rep area only when it is the only one');
  assert.ok(/item\.area \|\| item\.areaName \|\| item\.brick/.test(fn),
    name + ' must read the area named on the row');
}

// 2. Rows with no rep and no contact detail dedupe by name
// (the doctors predicate moved into findDuplicateDoctor, the pharmacy keys into
// getPharmacyImportKeys; tests/test_import_skipped_rows.js exercises both in detail)
assert.ok(/const duplicateDoctor = findDuplicateDoctor\(item, existingDocs, rowAreaName, allAreas\);/.test(doctors),
  'the doctor import must match through the name-aware duplicate check');
assert.ok(/const itemKeys = getPharmacyImportKeys\(item\);/.test(pharmacies),
  'the pharmacy import must match through the shared key builder');
assert.ok(/function getPharmacyImportKeys\(item\) \{[\s\S]*?else keys\.push\(`name:\$\{n\}`\);/.test(src),
  'a pharmacy row with no rep, address or area is keyed by name alone');

// 3. Behaviour of the area rule, exercised on the same expression the importers use
const pickArea = (rowAreaName, repAreas) => {
  const name = String(rowAreaName || '').trim().toLowerCase();
  const rowArea = name
    ? repAreas.find((a) => String(a.name || '').trim().toLowerCase() === name
        || String(a.code || '').trim().toLowerCase() === name)
    : null;
  return rowArea || (repAreas.length === 1 ? repAreas[0] : null);
};
const twoAreas = [{ id: 'a1', name: 'Mohandseen' }, { id: 'a2', name: 'Nasr City', code: 'NAS' }];
assert.strictEqual(pickArea('Nasr City', twoAreas).id, 'a2', 'a row naming an area lands in that area');
assert.strictEqual(pickArea('nas', twoAreas).id, 'a2', 'a row naming the area code lands in that area');
assert.strictEqual(pickArea('', twoAreas), null, 'several areas and no hint means unassigned, not the first one');
assert.strictEqual(pickArea('Heliopolis', twoAreas), null, 'an area the rep does not cover is not silently replaced');
assert.strictEqual(pickArea('', [{ id: 'a1', name: 'Only' }]).id, 'a1', 'one area is unambiguous');

// 4. Behaviour of the name-only dedupe
const doctorIsDuplicate = (item, existing) => existing.some((d) => {
  if (String(d.name || '').trim().toLowerCase() !== String(item.name || '').trim().toLowerCase()) return false;
  const normPhone = String(item.phone || '').trim();
  if (item.repId && d.repId === item.repId) return true;
  if (normPhone && String(d.phone || '').trim() === normPhone) return true;
  if (!item.repId && !normPhone) return true;
  return false;
});
assert.strictEqual(doctorIsDuplicate({ name: 'Dr A' }, [{ name: 'Dr A' }]), true,
  're-importing a name-only doctor row is a duplicate');
assert.strictEqual(doctorIsDuplicate({ name: 'Dr A', repId: 'r2' }, [{ name: 'Dr A', repId: 'r1' }]), false,
  'the same name under another rep is a different doctor');
assert.strictEqual(doctorIsDuplicate({ name: 'Dr A', phone: '012' }, [{ name: 'Dr A', phone: '011' }]), false,
  'two phone numbers stay two doctors');

const pharmKey = (item) => {
  const n = String(item.name || '').trim().toLowerCase();
  const a = String(item.address || '').trim().toLowerCase();
  if (item.repId) return `rep:${n}::${item.repId}`;
  if (a) return `addr:${n}::${a}`;
  return `name:${n}`;
};
assert.strictEqual(pharmKey({ name: 'Pharm X' }), 'name:pharm x', 'an unassigned pharmacy row keys on its name');
assert.strictEqual(pharmKey({ name: 'Pharm X', address: '1 St' }), 'addr:pharm x::1 st', 'an address still keys the row');
assert.strictEqual(pharmKey({ name: 'Pharm X', repId: 'r1' }), 'rep:pharm x::r1', 'a rep still keys the row');

console.log('PASS: imports use the row area and do not duplicate rows with no rep and no contact detail');
