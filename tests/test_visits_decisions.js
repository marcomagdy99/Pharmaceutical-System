'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.resolve(__dirname, '..', f), 'utf8');
const {
  validateVisitDecisions,
  targetInOwnerTerritory,
  rescheduleNeedsFreshApproval
} = require('../backend/src/utils/visitDecisions');

const base = {
  id: 'v1', repId: 'rep1', doctorId: 'doc1', targetType: 'doctor',
  date: '2026-12-30', period: 'pm', visitType: 'single',
  status: 'completed', products: ['Cholerose 10'], productIds: ['p1'],
  comment: 'Discussed dosage'
};
const asRep = { actorId: 'rep1', actorRole: 'medical_rep', ownerId: 'rep1', ownerRole: 'medical_rep', existing: null, territoryOk: true };

// 7. Products + Comment mandatory in Actual Visit
assert.strictEqual(validateVisitDecisions({ visit: base, ...asRep }).ok, true);
assert.strictEqual(validateVisitDecisions({ visit: { ...base, products: [], productIds: [] }, ...asRep }).ok, false, 'no products refused');
assert.strictEqual(validateVisitDecisions({ visit: { ...base, comment: '  ' }, ...asRep }).ok, false, 'blank comment refused');
// ...but not for a plan
assert.strictEqual(validateVisitDecisions({
  visit: { ...base, status: 'pending_approval', products: [], productIds: [], comment: '' }, ...asRep
}).ok, true, 'plan needs no products/comment');

// 1. PM cannot record a Joint Visit in his own name (or any visit)
assert.strictEqual(validateVisitDecisions({
  visit: { ...base, repId: 'pm1', visitType: 'double', doubleWithUserIds: ['rep1'] },
  actorId: 'pm1', actorRole: 'product_manager', ownerId: 'pm1', ownerRole: 'product_manager',
  existing: null, territoryOk: true
}).ok, false, 'PM joint in own name refused');
assert.strictEqual(validateVisitDecisions({
  visit: { ...base, repId: 'pm1', visitType: 'double', doubleWithUserIds: ['rep1'] },
  actorId: 'admin1', actorRole: 'admin', ownerId: 'pm1', ownerRole: 'product_manager',
  existing: null, territoryOk: null
}).ok, false, 'admin cannot create PM-owned joint either');
// Rep naming PM as companion is the allowed shape
assert.strictEqual(validateVisitDecisions({
  visit: { ...base, visitType: 'double', doubleWithUserIds: ['pm1'] }, ...asRep
}).ok, true, 'rep joint with PM companion allowed');

// 8. Pharmacy Actual only
assert.strictEqual(validateVisitDecisions({
  visit: { ...base, targetType: 'pharmacy', period: 'pharmacy', status: 'pending_approval' }, ...asRep
}).ok, false, 'pharmacy plan refused');
assert.strictEqual(validateVisitDecisions({
  visit: { ...base, targetType: 'pharmacy', period: 'pharmacy' }, ...asRep
}).ok, true, 'pharmacy actual allowed');

// 6. Manager Actual in his own name; not in a subordinate's
assert.strictEqual(validateVisitDecisions({
  visit: { ...base, repId: 'dm1' },
  actorId: 'dm1', actorRole: 'district_manager', ownerId: 'dm1', ownerRole: 'district_manager',
  existing: null, territoryOk: true
}).ok, true, 'manager own-name actual allowed');
assert.strictEqual(validateVisitDecisions({
  visit: base,
  actorId: 'dm1', actorRole: 'district_manager', ownerId: 'rep1', ownerRole: 'medical_rep',
  existing: null, territoryOk: true
}).ok, false, 'manager actual in rep name refused');
// Planning for the team stays allowed
assert.strictEqual(validateVisitDecisions({
  visit: { ...base, status: 'pending_approval', products: [], productIds: [], comment: '' },
  actorId: 'dm1', actorRole: 'district_manager', ownerId: 'rep1', ownerRole: 'medical_rep',
  existing: null, territoryOk: true
}).ok, true, 'manager planning for rep allowed');

// 4+5. Joint completion by partner; Actual while plan Pending Approval
const pendingJoint = {
  id: 'v1', rep_id: 'rep1', doctor_id: 'doc1', target_type: 'doctor',
  visit_date: '2026-12-30', period: 'pm', visit_type: 'double',
  double_with_user_ids: ['dm1'], status: 'pending_approval'
};
assert.strictEqual(validateVisitDecisions({
  visit: { ...base, visitType: 'double', doubleWithUserIds: ['dm1'] },
  actorId: 'dm1', actorRole: 'district_manager', ownerId: 'rep1', ownerRole: 'medical_rep',
  existing: pendingJoint, territoryOk: null
}).ok, true, 'partner completes pending joint');
assert.strictEqual(validateVisitDecisions({
  visit: { ...base, visitType: 'double', doubleWithUserIds: ['dm1'] },
  actorId: 'dm2', actorRole: 'district_manager', ownerId: 'rep1', ownerRole: 'medical_rep',
  existing: pendingJoint, territoryOk: null
}).ok, false, 'non-partner manager cannot complete');
assert.strictEqual(validateVisitDecisions({
  visit: base, ...asRep, existing: { ...pendingJoint, visit_type: 'single', double_with_user_ids: [] }, territoryOk: null
}).ok, true, 'owner completes own pending plan');

// 9. Completed locked: edit refused for everyone, identical re-sync passes
const completedRow = {
  id: 'v1', rep_id: 'rep1', doctor_id: 'doc1', target_type: 'doctor',
  visit_date: '2026-12-30', visit_time: '10:00', period: 'pm', visit_type: 'single',
  status: 'completed', products: ['Cholerose 10'], product_ids: ['p1'], comment: 'Discussed dosage'
};
const sameCore = { ...base, time: '10:00' };
assert.strictEqual(validateVisitDecisions({ visit: sameCore, ...asRep, existing: completedRow, territoryOk: null }).ok, true, 'identical re-sync passes');
assert.strictEqual(validateVisitDecisions({ visit: { ...sameCore, comment: 'edited' }, ...asRep, existing: completedRow, territoryOk: null }).ok, false, 'owner edit refused');
assert.strictEqual(validateVisitDecisions({
  visit: { ...sameCore, comment: 'edited' },
  actorId: 'admin1', actorRole: 'admin', ownerId: 'rep1', ownerRole: 'medical_rep',
  existing: completedRow, territoryOk: null
}).ok, false, 'admin edit refused too');

// 10. Territory
const payload = {
  users: [
    { id: 'rep1', role: 'medical_rep', managerId: 'dm1' },
    { id: 'rep2', role: 'medical_rep', managerId: 'dm2' },
    { id: 'dm1', role: 'district_manager' },
    { id: 'dm2', role: 'district_manager' }
  ],
  areas: [
    { id: 'a1', name: 'Giza V - Brick 1', repId: 'rep1', lineId: 'l1' },
    { id: 'a2', name: 'Giza V - Brick 2', repId: 'rep2', lineId: 'l1' },
    { id: 'a3', name: 'Vacant Brick', repId: null, dmId: 'dm1', lineId: 'l1' },
    { id: 'a4', name: 'Other Vacant', repId: null, dmId: 'dm2', lineId: 'l1' }
  ]
};
assert.strictEqual(targetInOwnerTerritory({ payload, ownerId: 'rep1', subordinateIds: [], target: { id: 'd1', repId: 'rep1', areaId: 'a1' } }), true, 'own doctor');
assert.strictEqual(targetInOwnerTerritory({ payload, ownerId: 'rep1', subordinateIds: [], target: { id: 'd2', areaId: 'a1' } }), true, 'doctor in own area');
assert.strictEqual(targetInOwnerTerritory({ payload, ownerId: 'rep1', subordinateIds: [], target: { id: 'd3', repId: 'rep2', areaId: 'a2' } }), false, 'other rep doctor refused');
assert.strictEqual(targetInOwnerTerritory({ payload, ownerId: 'rep1', subordinateIds: [], target: null }), false, 'unknown target refused');
assert.strictEqual(targetInOwnerTerritory({ payload, ownerId: 'dm1', subordinateIds: ['rep1'], target: { id: 'd3', repId: 'rep2', areaId: 'a2' } }), false, 'manager outside team refused');
assert.strictEqual(targetInOwnerTerritory({ payload, ownerId: 'dm1', subordinateIds: ['rep1'], target: { id: 'd4', areaId: 'a3' } }), true, 'vacant area his team manages');
assert.strictEqual(targetInOwnerTerritory({ payload, ownerId: 'dm1', subordinateIds: ['rep1'], target: { id: 'd5', areaId: 'a4' } }), false, 'other team vacant refused');
assert.strictEqual(validateVisitDecisions({ visit: base, ...asRep, territoryOk: false }).ok, false, 'outside territory refused at gate');

// 11. Reschedule of approved plan needs fresh approval
const approvedRow = { status: 'planned', approved_by: 'dm1', visit_date: '2026-12-30', period: 'pm' };
assert.strictEqual(rescheduleNeedsFreshApproval(approvedRow, { status: 'planned', date: '2026-12-31', period: 'pm' }), true, 'date move re-approves');
assert.strictEqual(rescheduleNeedsFreshApproval(approvedRow, { status: 'planned', date: '2026-12-30', period: 'pm' }), false, 'no move, no re-approval');
assert.strictEqual(rescheduleNeedsFreshApproval(approvedRow, { status: 'completed', date: '2026-12-31', period: 'pm' }), false, 'completing is execution');
assert.strictEqual(rescheduleNeedsFreshApproval({ status: 'pending_approval', visit_date: '2026-12-30', period: 'pm' }, { status: 'pending_approval', date: '2026-12-31', period: 'pm' }), false, 'pending plan reschedule stays pending');

// Wiring: both write paths + delete + HR read + client mirrors
const state = read('backend/src/routes/state.js');
assert.ok(state.includes('validateVisitDecisions'), 'state visit write gated');
assert.ok(state.includes('rescheduleNeedsFreshApproval(existingVisit, v)'), 'server forces fresh approval');
assert.ok(state.includes("router.delete('/visits/:id', requireAuth, requireRoles(['admin'])"), 'delete admin-only');
const visitsRoute = read('backend/src/routes/visits.js');
assert.ok(visitsRoute.includes('validateVisitDecisions'), 'visits create gated');
assert.ok(visitsRoute.includes("role === 'admin' || role === 'hr'"), 'HR reads all visits');
const visitsJs = read('js/visits.js');
assert.ok(visitsJs.includes('Products are required to log an Actual Visit.'), 'client products mandatory');
assert.ok(visitsJs.includes('Pharmacy visits are Actual only'), 'client pharmacy actual only');
assert.ok(read('js/visits-data.js').includes('return currentUserRole === "admin";'), 'client delete admin-only');
assert.ok(read('js/reschedule.js').includes('resetPlanApprovalAfterReschedule'), 'client reschedule fresh approval');

console.log('PASS visits decisions');

// PM companion visibility (Marco 2026-12-30): Joint Visit shows for PM as his
const visitsDataSrc = read('js/visits-data.js');
const timelineSrc = read('js/timeline-report.js');
const visitsRouteSrc = read('backend/src/routes/visits.js');
assert(visitsDataSrc.includes('hasComp(v, currentUser.id) ||'), 'PM companion bypasses line scope in visits list');
assert(visitsDataSrc.includes('"My Visits" for a PM = Joint Visits he accompanied'), 'PM My Visits = accompanied joints');
assert(timelineSrc.includes('matchesCompanionSet(v, new Set([user.id]))'), 'timeline PM companion bypass');
assert(visitsRouteSrc.includes('double_with_user_ids @> to_jsonb($1::text)'), 'visits API companion array scope');
assert(visitsDataSrc.includes('ANY Joint/Double partner (DM/LM/BU/PM/GM/rep)'), 'any partner sees joint in own list');
assert(timelineSrc.includes('Any Joint partner sees the visit in their own timeline'), 'any partner timeline');
