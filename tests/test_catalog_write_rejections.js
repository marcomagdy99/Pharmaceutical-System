/**
 * The catalog write guard used to revert a refused change and answer 200 as if it
 * had been saved. These tests pin the two halves of the fix: the guard says what it
 * refused, and a collection that is company-wide is not subtree-scoped at all.
 */
const assert = require('assert');
const { guardCatalogWrites, SUBTREE_SCOPED_COLLECTIONS } = require('../backend/src/utils/masterCatalog');
const { loadStateRoute, callRoute } = require('./support/masterRouteStub');

const base = {
  doctors: [
    { id: 'd1', name: 'Dr One', repId: 'u_rep1', lineId: 'line_1' },
    { id: 'd2', name: 'Dr Two', repId: 'u_rep2', lineId: 'line_2' }
  ],
  announcements: [
    { id: 'a1', title: 'PM notice', authorId: 'u_pm1', lineId: 'line_2' }
  ],
  specialties: [
    { id: 's1', name: 'Cardiology' }
  ],
  // The master push refuses an incomplete payload, so the fixture carries every
  // collection a real client sends.
  users: [],
  productLines: [],
  areas: [],
  pharmacies: [],
  hospitals: [],
  leaves: [],
  expenses: [],
  services: [],
  notifications: [],
  distributors: [],
  targets: []
};

const clone = (v) => JSON.parse(JSON.stringify(v));

(async () => {
  // 1. A rep may not empty the doctor directory, and the refusal is reported.
  {
    const payload = clone(base);
    payload.doctors = [];
    const result = guardCatalogWrites(payload, base, { id: 'u_rep1' }, 'medical_rep', { subordinateIds: ['u_rep1'] });
    assert.strictEqual(payload.doctors.length, 2, 'the doctors stay');
    assert.strictEqual(result.rejected.length, 1, 'the refusal is reported');
    assert.strictEqual(result.rejected[0].collection, 'doctors');
    assert.strictEqual(result.rejected[0].action, 'collection');
  }
  console.log('ok 1 - a refused collection is reported, not swallowed');

  // 2. HR editing a product manager's announcement is applied: announcements are
  //    company-wide, so the role set decides, not the author's subtree.
  {
    const payload = clone(base);
    payload.announcements[0].title = 'HR rewrote the PM notice';
    const result = guardCatalogWrites(payload, base, { id: 'u_hr1' }, 'hr', { subordinateIds: ['u_hr1'] });
    assert.strictEqual(payload.announcements[0].title, 'HR rewrote the PM notice');
    assert.strictEqual(result.rejected.length, 0, 'nothing to report');
    assert.ok(!SUBTREE_SCOPED_COLLECTIONS.has('announcements'));
  }
  console.log('ok 2 - HR can edit a PM announcement');

  // 3. Directory is admin-only: a DM editing any doctor is refused at collection level.
  {
    const payload = clone(base);
    payload.doctors[1].name = 'Renamed by a DM who does not own it';
    const result = guardCatalogWrites(payload, base, { id: 'u_dm1' }, 'district_manager', { subordinateIds: ['u_dm1', 'u_rep1'] });
    assert.strictEqual(payload.doctors[1].name, 'Dr Two', 'the record is restored');
    assert.strictEqual(result.rejected.length, 1);
    assert.strictEqual(result.rejected[0].collection, 'doctors');
    assert.strictEqual(result.rejected[0].action, 'collection');
    assert.strictEqual(result.rejected[0].reason, 'role_cannot_write_collection');
  }
  console.log('ok 3 - a DM doctor edit is refused, directory is admin-only');

  // 4. Deleting a stored record through a master push is refused and reported.
  {
    const payload = clone(base);
    payload.doctors = payload.doctors.filter((d) => d.id !== 'd1');
    const result = guardCatalogWrites(payload, base, { id: 'u_dm1' }, 'district_manager', { subordinateIds: ['u_dm1', 'u_rep1'] });
    assert.ok(payload.doctors.some((d) => d.id === 'd1'), 'the record survives');
    const deletion = result.rejected.find((r) => r.collection === 'doctors' && r.action === 'collection');
    assert.ok(deletion, 'the deletion is reported');
  }
  console.log('ok 4 - a deletion through the master push is refused and reported');

  // 5. A record nobody owns is not frozen: the role set is the only authority over it.
  {
    const payload = clone(base);
    payload.specialties[0].name = 'Cardiology (renamed)';
    const result = guardCatalogWrites(payload, base, { id: 'u_hr1' }, 'hr', { subordinateIds: ['u_hr1'] });
    assert.strictEqual(payload.specialties[0].name, 'Cardiology (renamed)', 'an ownerless record stays editable');
    assert.strictEqual(result.rejected.length, 0);
  }
  console.log('ok 5 - an ownerless record is not silently frozen');

  // 6. Through the route: the response carries what was refused.
  {
    const stored = clone(base);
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
    const push = clone(base);
    push.doctors[1].name = 'Renamed by a DM who does not own it';
    const result = await callRoute(router, 'put', '/master', {
      user: { id: 'u_dm1', role: 'district_manager', email: 'dm1@example.test' },
      body: { payload: push, baseUpdatedAt: '2026-12-21T10:00:00.000Z' }
    });
    assert.strictEqual(result.statusCode, 200, JSON.stringify(result.body));
    assert.ok(Array.isArray(result.body.catalogRejected), 'the body names the refused changes');
    assert.strictEqual(result.body.catalogRejected.length, 1);
    assert.strictEqual(result.body.catalogRejected[0].collection, 'doctors');
    const insert = clientCalls.find((c) => /INSERT INTO app_state/i.test(c.sql));
    const written = JSON.parse(insert.params[0]);
    assert.strictEqual(written.doctors[1].name, 'Dr Two', 'the stored record is untouched');

    // A push with nothing refused carries no catalogRejected key at all.
    const clean = clone(base);
    const cleanResult = await callRoute(router, 'put', '/master', {
      user: { id: 'u_dm1', role: 'district_manager', email: 'dm1@example.test' },
      body: { payload: clean, baseUpdatedAt: '2026-12-21T10:00:00.000Z' }
    });
    assert.strictEqual(cleanResult.statusCode, 200);
    assert.strictEqual(cleanResult.body.catalogRejected, undefined, 'a clean push says nothing extra');
  }
  console.log('ok 6 - PUT /api/state/master returns the refused changes');

  console.log('\nAll catalog write rejection tests passed.');
})().catch((err) => {
  console.error('FAIL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
