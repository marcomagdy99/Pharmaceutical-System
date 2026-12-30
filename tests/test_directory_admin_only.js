'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { CATALOG_WRITE_ROLES, guardCatalogWrites } = require('../backend/src/utils/masterCatalog');

console.log('=== Batch A: Directory write is admin-only (Marco, 2026-12-29) ===');
for (const key of ['doctors', 'hospitals', 'pharmacies']) {
  assert.deepStrictEqual([...CATALOG_WRITE_ROLES[key]], ['admin'], key + ' must be admin-only');
}
const base = {
  doctors: [{ id: 'd1', name: 'Dr One', repId: 'u_rep1', lineId: 'line_1' }],
  hospitals: [{ id: 'h1', name: 'Hosp', repId: 'u_rep1', lineId: 'line_1' }],
  pharmacies: [{ id: 'p1', name: 'Pharm', repId: 'u_rep1', lineId: 'line_1' }]
};
for (const role of ['hr', 'business_unit', 'line_manager', 'district_manager', 'product_manager', 'medical_rep', 'general_manager']) {
  const payload = JSON.parse(JSON.stringify(base));
  payload.doctors[0].name = 'Edited';
  payload.hospitals.push({ id: 'h2', name: 'New' });
  payload.pharmacies = [];
  const { rejected } = guardCatalogWrites(payload, base, { id: 'u_x' }, role, { subordinateIds: ['u_x', 'u_rep1'], lineIds: ['line_1'] });
  assert.strictEqual(payload.doctors[0].name, 'Dr One', role + ' must not edit doctors');
  assert.strictEqual(payload.hospitals.length, 1, role + ' must not add hospitals');
  assert.strictEqual(payload.pharmacies.length, 1, role + ' must not empty pharmacies');
  assert.strictEqual(rejected.length, 3, role + ' refusals are reported');
}
// Approved Location coordinates are applied server-side (state.js), since the
// approver can no longer write the directory record through master-save.
const stateSrc = fs.readFileSync(path.join(__dirname, '..', 'backend', 'src', 'routes', 'state.js'), 'utf8') + fs.readFileSync(path.join(__dirname, '..', 'backend', 'src', 'utils', 'masterGuards.js'), 'utf8');
assert.ok(stateSrc.includes('accountLocationRequests') && stateSrc.includes("dirKeyByType"),
  'state.js must apply approved location coordinates server-side');
console.log('PASS: directory admin-only for every non-admin role');
