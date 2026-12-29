'use strict';
const assert = require('assert');
const { guardCatalogWrites } = require('../backend/src/utils/masterCatalog');
const { loadStateRoute, callRoute } = require('./support/masterRouteStub');

console.log('=== Review H1: Catalog collections cannot be rewritten by roles that only read them ===');

const base = {
  users: [{ id: 'u_rep1', role: 'medical_rep' }, { id: 'u_rep2', role: 'medical_rep' }],
  doctors: [
    { id: 'd1', name: 'Dr One', repId: 'u_rep1', lineId: 'line_1' },
    { id: 'd2', name: 'Dr Two', repId: 'u_rep2', lineId: 'line_2' }
  ],
  announcements: [
    { id: 'a1', title: 'Published', status: 'published', authorId: 'u_pm1', target: 'line_team', targetLineId: 'line_1' },
    { id: 'a2', title: 'Other line', status: 'published', authorId: 'u_hr1', target: 'all', targetLineId: null }
  ],
  productLines: [],
  areas: [],
  pharmacies: [],
  hospitals: [],
  leaves: [],
  expenses: [],
  services: [],
  notifications: [],
  distributors: []
};

const repCtx = { subordinateIds: new Set(['u_rep1']), lineIds: new Set(['line_1']) };
const dmCtx = { subordinateIds: new Set(['u_dm1', 'u_rep1']), lineIds: new Set(['line_1']) };

// 1. A rep cannot wipe the doctor directory
const repPayload = JSON.parse(JSON.stringify(base));
repPayload.doctors = [];
guardCatalogWrites(repPayload, base, { id: 'u_rep1', role: 'medical_rep' }, 'medical_rep', repCtx);
assert.strictEqual(repPayload.doctors.length, 2, 'rep must not be able to empty doctors');
assert.strictEqual(repPayload.doctors[0].name, 'Dr One');

// 2. A rep cannot edit a published announcement they can read
const repAnn = JSON.parse(JSON.stringify(base));
repAnn.announcements[0].title = 'Rewritten by rep';
guardCatalogWrites(repAnn, base, { id: 'u_rep1', role: 'medical_rep' }, 'medical_rep', repCtx);
assert.strictEqual(repAnn.announcements[0].title, 'Published');

// 3. A rep cannot add a doctor either
const repAdd = JSON.parse(JSON.stringify(base));
repAdd.doctors.push({ id: 'd9', name: 'Injected', repId: 'u_rep1' });
guardCatalogWrites(repAdd, base, { id: 'u_rep1', role: 'medical_rep' }, 'medical_rep', repCtx);
assert.ok(!repAdd.doctors.some((d) => d.id === 'd9'), 'rep must not inject doctors');

// 4. Directory is admin-only (Marco, 2026-12-29): even a DM editing a doctor
//    in their own subtree is refused; approved Location coordinates are
//    applied server-side in state.js instead.
const dmPayload = JSON.parse(JSON.stringify(base));
dmPayload.doctors[0].lat = 30.1;
const dmGuard = guardCatalogWrites(dmPayload, base, { id: 'u_dm1', role: 'district_manager' }, 'district_manager', dmCtx);
assert.strictEqual(dmPayload.doctors[0].lat, undefined, 'DM must not write doctors directly');
assert.ok(dmGuard.rejected.some((r) => r.collection === 'doctors'), 'the refused DM doctor write is reported');
assert.strictEqual(dmPayload.doctors[1].name, 'Dr Two', 'DM must not touch a doctor outside their subtree');

// 5. A DM cannot delete a stored doctor
const dmDelete = JSON.parse(JSON.stringify(base));
dmDelete.doctors = dmDelete.doctors.filter((d) => d.id !== 'd1');
guardCatalogWrites(dmDelete, base, { id: 'u_dm1', role: 'district_manager' }, 'district_manager', dmCtx);
assert.ok(dmDelete.doctors.some((d) => d.id === 'd1'), 'stored catalog records must survive a non-admin push');

// 6. A PM edits announcements scoped to their own line, but a company-wide
//    HR announcement is restored (Marco's rule, 2026-12-29: PM = own line only).
const pmPayload = JSON.parse(JSON.stringify(base));
pmPayload.announcements[0].title = 'PM edit';
pmPayload.announcements[1].title = 'PM edit of HR notice';
const pmGuard = guardCatalogWrites(pmPayload, base, { id: 'u_pm1', role: 'product_manager' }, 'product_manager', { subordinateIds: new Set(['u_pm1']), lineIds: new Set(['line_1']) });
assert.strictEqual(pmPayload.announcements[0].title, 'PM edit');
assert.strictEqual(pmPayload.announcements[1].title, 'Other line', 'PM must not edit a company-wide announcement');
assert.strictEqual(pmGuard.rejected.length, 1, 'the refused company-wide edit is reported');
assert.strictEqual(pmGuard.rejected[0].collection, 'announcements');

// 7. Admin is untouched
const adminPayload = JSON.parse(JSON.stringify(base));
adminPayload.doctors = [];
guardCatalogWrites(adminPayload, base, { id: 'u_admin', role: 'admin' }, 'admin', {});
assert.strictEqual(adminPayload.doctors.length, 0);

// 8. Through the route: a rep PUT /api/state/master with doctors: [] stores the doctors intact
(async () => {
  const stored = JSON.parse(JSON.stringify(base));
  stored.companySettings = { gpsMaxDistanceMeters: 200 };
  const { router, clientCalls } = loadStateRoute({
    query: async () => ({ rows: [], rowCount: 0 }),
    clientQuery: async (sql) => {
      if (/SELECT payload, updated_at FROM app_state/i.test(sql)) {
        return { rows: [{ payload: stored, updated_at: new Date('2026-12-21T10:00:00Z') }], rowCount: 1 };
      }
      if (/INSERT INTO app_state/i.test(sql)) {
        return { rows: [{ updated_at: new Date('2026-12-21T10:01:00Z') }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }
  });
  const push = JSON.parse(JSON.stringify(base));
  push.doctors = [];
  const result = await callRoute(router, 'put', '/master', {
    user: { id: 'u_rep1', role: 'medical_rep', email: 'rep1@example.test' },
    body: { payload: push, baseUpdatedAt: '2026-12-21T10:00:00.000Z' }
  });
  assert.strictEqual(result.statusCode, 200, `expected 200, got ${result.statusCode} ${JSON.stringify(result.body)}`);
  const insert = clientCalls.find((c) => /INSERT INTO app_state/i.test(c.sql));
  assert.ok(insert, 'master payload must be written');
  const written = JSON.parse(insert.params[0]);
  assert.strictEqual(written.doctors.length, 2, 'route must not persist an emptied doctor directory');
  assert.strictEqual(written.doctors[1].name, 'Dr Two');
  console.log('PASS: catalog write guard holds at the utility and at PUT /api/state/master');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
