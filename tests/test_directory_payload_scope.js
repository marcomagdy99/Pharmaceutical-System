'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { scopeMasterPayload, mergeScopedMasterPayload } = require('../backend/src/utils/masterScope');
const { guardCatalogWrites } = require('../backend/src/utils/masterCatalog');

console.log('=== Batch D: Directory payload scoped per user (Marco, 2026-12-29) ===');

const users = [
  { id: 'admin1', role: 'admin' },
  { id: 'hr1', role: 'hr' },
  { id: 'gm1', role: 'general_manager', lineIds: ['L1'] },
  { id: 'bu1', role: 'business_unit', managerId: 'gm1', lineIds: ['L1'] },
  { id: 'bu2', role: 'business_unit', lineIds: ['L2'] },
  { id: 'lm1', role: 'line_manager', managerId: 'bu1', lineIds: ['L1'] },
  { id: 'lm2', role: 'line_manager', managerId: 'bu2', lineIds: ['L2'] },
  { id: 'dm1', role: 'district_manager', managerId: 'lm1', lineIds: ['L1'], areaIds: ['area_vacant_dm'] },
  { id: 'dm2', role: 'district_manager', managerId: 'lm2', lineIds: ['L2'] },
  { id: 'pm1', role: 'product_manager', lineIds: ['L1'] },
  { id: 'rep1', role: 'medical_rep', managerId: 'lm1', dmId: 'dm1', lineIds: ['L1'], areaIds: ['area_rep1'] },
  { id: 'rep2', role: 'medical_rep', managerId: 'lm2', dmId: 'dm2', lineIds: ['L2'], areaIds: ['area_rep2'] },
  { id: 'rep_inactive', role: 'medical_rep', managerId: 'lm1', dmId: 'dm1', lineIds: ['L1'], status: 'Inactive' },
];
const areas = [
  { id: 'area_rep1', name: 'Dokki', lineId: 'L1', repId: 'rep1', dmId: 'dm1', lmId: 'lm1', buId: 'bu1' },
  { id: 'area_rep2', name: 'Dokki', lineId: 'L2', repId: 'rep2', dmId: 'dm2', lmId: 'lm2', buId: 'bu2' },
  { id: 'area_vacant_dm', name: 'Maadi', lineId: 'L1', repId: null, dmId: 'dm1', lmId: 'lm1', buId: 'bu1' },
  { id: 'area_vacant_l2', name: 'Maadi', lineId: 'L2', repId: null, dmId: 'dm2', lmId: 'lm2', buId: 'bu2' },
  { id: 'area_history', name: 'Zamalek', lineId: 'L1', repId: 'rep2', dmId: 'dm2', lmId: 'lm2', buId: 'bu2' },
];
const doctors = [
  { id: 'doc_own', name: 'Own', repId: 'rep1', areaId: 'area_rep1', lineId: 'L1', lat: 30.1, lng: 31.1 },
  { id: 'doc_area', name: 'Area Only', repId: null, areaId: 'area_rep1', lineId: 'L1' },
  { id: 'doc_other', name: 'Other Line', repId: 'rep2', areaId: 'area_rep2', lineId: 'L2' },
  { id: 'doc_vacant', name: 'Vacant DM', repId: null, areaId: 'area_vacant_dm', lineId: 'L1' },
  { id: 'doc_vacant_l2', name: 'Vacant L2', repId: null, areaId: 'area_vacant_l2', lineId: 'L2' },
  { id: 'doc_manager', name: 'Manager Owned', repId: 'dm1', areaId: 'area_vacant_dm', lineId: 'L1' },
  { id: 'doc_inactive', name: 'Inactive Owner', repId: 'rep_inactive', areaId: 'area_rep1', lineId: 'L1' },
  { id: 'doc_legacy', name: 'Legacy Name', repId: null, area: 'Dokki', lineId: 'L1' },
  { id: 'doc_legacy_l2', name: 'Legacy L2', repId: null, area: 'Dokki', lineId: 'L2' },
  { id: 'doc_history', name: 'History Area', repId: 'rep2', areaId: 'area_history', lineId: 'L1' },
  { id: 'doc_referenced', name: 'Referenced Elsewhere', repId: 'rep2', areaId: 'area_rep2', lineId: 'L2', lat: 29.9, lng: 31.9 },
  { id: 'doc_unowned', name: 'Unowned', repId: null, areaId: null, lineId: null },
];
const base = {
  users,
  areas,
  productLines: [
    { id: 'L1', name: 'Line 1', lineManagerId: 'lm1' },
    { id: 'L2', name: 'Line 2', lineManagerId: 'lm2' },
  ],
  doctors,
  hospitals: [
    { id: 'hosp_own', name: 'Own Hospital', repId: 'rep1', areaId: 'area_rep1', lineId: 'L1' },
    { id: 'hosp_other', name: 'Other Hospital', repId: 'rep2', areaId: 'area_rep2', lineId: 'L2' },
  ],
  pharmacies: [
    { id: 'pharm_own', name: 'Own Pharmacy', repId: 'rep1', areaId: 'area_rep1', lineId: 'L1' },
    { id: 'pharm_other', name: 'Other Pharmacy', repId: 'rep2', areaId: 'area_rep2', lineId: 'L2' },
  ],
  visits: [
    { id: 'v1', repId: 'rep1', doctorId: 'doc_referenced', lineId: 'L1', status: 'completed' },
    { id: 'v2', repId: 'rep2', doctorId: 'doc_other', lineId: 'L2', status: 'completed' },
  ],
  expenses: [],
  services: [{ id: 's1', requesterId: 'rep1', targetId: 'hosp_other', lineId: 'L1', status: 'approved' }],
  leaves: [],
  notifications: [],
  accountLocationRequests: [
    { id: 'loc1', userId: 'rep1', targetId: 'pharm_other', targetType: 'pharmacy', status: 'pending_dm' },
  ],
  territoryHistory: [{ id: 'th1', areaId: 'area_history', repId: 'rep1', startDate: '2026-01-01', endDate: '2026-06-01' }],
  companySettings: {},
};
const ids = (list) => list.map((r) => r.id).sort();
const view = (id, role, subordinates, lines) => scopeMasterPayload(
  JSON.parse(JSON.stringify(base)),
  { id, role },
  role,
  { subordinateIds: subordinates, lineIds: lines }
);

// Rep: own + own area + legacy own-line name + history area + referenced
// targets from visible visit/service/location request. No company directory.
const repView = view('rep1', 'medical_rep', [], ['L1']);
assert.deepStrictEqual(ids(repView.doctors), [
  'doc_area', 'doc_history', 'doc_inactive', 'doc_legacy', 'doc_own', 'doc_referenced',
].sort(), 'rep directory scope');
assert.ok(!ids(repView.doctors).includes('doc_other'), 'rep must not receive other-line doctor');
assert.ok(!ids(repView.doctors).includes('doc_vacant'), 'rep must not receive vacant-area doctor');
assert.ok(!ids(repView.doctors).includes('doc_unowned'), 'unowned doctor fails closed');
assert.deepStrictEqual(ids(repView.hospitals), ['hosp_own', 'hosp_other'].sort(), 'referenced hospital stays for service name');
assert.deepStrictEqual(ids(repView.pharmacies), ['pharm_own', 'pharm_other'].sort(), 'referenced pharmacy stays for location request');
console.log('ok 1 - Rep receives own/area/history/referenced Directory only');

// DM: subtree (incl. inactive + manager-owned) + authorized vacant area.
const dmView = view('dm1', 'district_manager', ['rep1', 'rep_inactive'], ['L1']);
for (const id of ['doc_own', 'doc_area', 'doc_vacant', 'doc_manager', 'doc_inactive', 'doc_legacy']) {
  assert.ok(ids(dmView.doctors).includes(id), `DM must see ${id}`);
}
for (const id of ['doc_other', 'doc_vacant_l2', 'doc_legacy_l2', 'doc_unowned']) {
  assert.ok(!ids(dmView.doctors).includes(id), `DM must not see ${id}`);
}
console.log('ok 2 - DM receives subtree + authorized vacant Directory only');

// LM/BU/GM/PM line scope; other line never leaks.
const lmView = view('lm1', 'line_manager', ['dm1', 'rep1', 'rep_inactive'], ['L1']);
assert.ok(ids(lmView.doctors).includes('doc_vacant'), 'LM sees own-line vacant doctor');
assert.ok(!ids(lmView.doctors).includes('doc_other'), 'LM must not see other-line doctor');
const buView = view('bu1', 'business_unit', ['lm1', 'dm1', 'rep1', 'rep_inactive'], ['L1']);
assert.ok(ids(buView.doctors).includes('doc_vacant'), 'BU sees own-line vacant doctor');
assert.ok(!ids(buView.doctors).includes('doc_vacant_l2'), 'BU must not see other-line vacant doctor');
const gmView = view('gm1', 'general_manager', ['bu1', 'lm1', 'dm1', 'rep1', 'rep_inactive'], ['L1']);
assert.ok(ids(gmView.doctors).includes('doc_own'), 'GM sees subtree doctor');
assert.ok(!ids(gmView.doctors).includes('doc_other'), 'GM must not see other-line doctor');
const pmView = view('pm1', 'product_manager', [], ['L1']);
assert.ok(ids(pmView.doctors).includes('doc_own'), 'PM sees own-line doctor');
assert.ok(ids(pmView.doctors).includes('doc_vacant'), 'PM sees own-line vacant doctor');
assert.ok(!ids(pmView.doctors).includes('doc_other'), 'PM must not see other-line doctor');
assert.ok(!ids(pmView.doctors).includes('doc_unowned'), 'PM unowned doctor fails closed');
console.log('ok 3 - LM/BU/GM/PM stay inside own line/subtree');

// Admin and HR keep the full Directory (HR Accounts Costing full view).
assert.strictEqual(view('admin1', 'admin', [], []).doctors.length, doctors.length, 'admin full directory');
assert.strictEqual(view('hr1', 'hr', [], []).doctors.length, doctors.length, 'HR full directory');
console.log('ok 4 - Admin/HR full Directory unchanged');

// Scoped master-save: hidden records restored silently, no catalogRejected.
const repIncoming = JSON.parse(JSON.stringify(repView));
const merged = mergeScopedMasterPayload(base, repIncoming, { id: 'rep1', role: 'medical_rep' }, 'medical_rep', {
  subordinateIds: [], lineIds: ['L1'],
});
assert.strictEqual(merged.doctors.length, doctors.length, 'hidden doctors restored on merge');
assert.strictEqual(merged.hospitals.length, 2, 'hidden hospitals restored on merge');
const cleanGuard = guardCatalogWrites(
  JSON.parse(JSON.stringify(merged)), base, { id: 'rep1' }, 'medical_rep',
  { subordinateIds: ['rep1'], lineIds: ['L1'] }
);
assert.deepStrictEqual(cleanGuard.rejected, [], 'scoped save produces no catalogRejected noise');
console.log('ok 5 - Scoped save restores hidden Directory silently');

// Actual Directory edit/delete/new attempts still reach the catalog guard.
const editIncoming = JSON.parse(JSON.stringify(repView));
editIncoming.doctors.find((d) => d.id === 'doc_own').name = 'Edited By Rep';
const editMerged = mergeScopedMasterPayload(base, editIncoming, { id: 'rep1', role: 'medical_rep' }, 'medical_rep', {
  subordinateIds: [], lineIds: ['L1'],
});
const editGuard = guardCatalogWrites(editMerged, base, { id: 'rep1' }, 'medical_rep', {
  subordinateIds: ['rep1'], lineIds: ['L1'],
});
assert.ok(editGuard.rejected.some((r) => r.collection === 'doctors'), 'rep doctor edit is refused and reported');
assert.strictEqual(editMerged.doctors.find((d) => d.id === 'doc_own').name, 'Own', 'stored doctor wins');

const deleteIncoming = JSON.parse(JSON.stringify(repView));
deleteIncoming.doctors = deleteIncoming.doctors.filter((d) => d.id !== 'doc_own');
const deleteMerged = mergeScopedMasterPayload(base, deleteIncoming, { id: 'rep1', role: 'medical_rep' }, 'medical_rep', {
  subordinateIds: [], lineIds: ['L1'],
});
const deleteGuard = guardCatalogWrites(deleteMerged, base, { id: 'rep1' }, 'medical_rep', {
  subordinateIds: ['rep1'], lineIds: ['L1'],
});
assert.ok(deleteGuard.rejected.some((r) => r.collection === 'doctors'), 'rep doctor delete is refused and reported');
assert.ok(deleteMerged.doctors.some((d) => d.id === 'doc_own'), 'stored doctor survives delete attempt');
console.log('ok 6 - Directory edit/delete attempts still refused by catalog guard');

// Cache invalidation: one forced full master fetch per directory-scope version.
const syncSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'firebase-sync.js'), 'utf8');
assert.ok(syncSrc.includes('pharma_directory_scope_version'), 'client tracks directory scope version');
assert.ok(syncSrc.includes('needsDirectoryScopeRefresh'), 'client forces full fetch to prune cached directory');
const authSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'auth-service.js'), 'utf8');
assert.ok(authSrc.includes('pharma_directory_scope_version'), 'logout clears directory scope version');
console.log('ok 7 - Cached full Directory is pruned on first scoped sync');

console.log('PASS: Directory payload is scoped per user with silent merge and referenced exception');
