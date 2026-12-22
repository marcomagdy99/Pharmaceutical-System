'use strict';

const assert = require('assert');
const db = require('../backend/src/config/db');
db.query = async () => ({ rows: [{ id: 'rep-1' }] });

const { resolveTransition } = require('../backend/src/utils/workflowStatuses');
const stateRouter = require('../backend/src/routes/state');
const { enforceMasterWriteGuards } = stateRouter._testHelpers;

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

(async () => {
  // 1. resolveTransition never fails open to 'approved' on an unknown chain step
  const badStep = resolveTransition({
    wfKey: 'services',
    currentStatus: 'pending_pm',
    role: 'product_manager',
    intent: 'approve',
    actorId: 'pm-1',
    ownerId: 'rep-1'
  });
  assert.strictEqual(badStep.ok, false, 'unknown step in commercial services chain must fail closed, not approve');
  assert.strictEqual(badStep.status, 409);

  // 2. Commercial service chain: pending_dm -> pending_lm -> pending_bu -> approved
  assert.deepStrictEqual(
    resolveTransition({ wfKey: 'services', currentStatus: 'pending_dm', role: 'district_manager', intent: 'approve', actorId: 'dm-1', ownerId: 'rep-1' }),
    { ok: true, nextStatus: 'pending_lm' }
  );
  assert.deepStrictEqual(
    resolveTransition({ wfKey: 'services', currentStatus: 'pending_lm', role: 'line_manager', intent: 'approve', actorId: 'lm-1', ownerId: 'rep-1' }),
    { ok: true, nextStatus: 'pending_bu' }
  );
  assert.deepStrictEqual(
    resolveTransition({ wfKey: 'services', currentStatus: 'pending_bu', role: 'business_unit', intent: 'approve', actorId: 'bu-1', ownerId: 'rep-1' }),
    { ok: true, nextStatus: 'approved' }
  );

  // 2b. pending_admin fallback returns string 'approved', never an object
  const adminRes = resolveTransition({
    wfKey: 'leaves',
    currentStatus: 'pending_admin',
    role: 'admin',
    intent: 'approve',
    actorId: 'admin-1',
    ownerId: 'rep-1'
  });
  assert.deepStrictEqual(adminRes, { ok: true, nextStatus: 'approved' });
  assert.strictEqual(typeof adminRes.nextStatus, 'string');

  // 3. Real client payloads via enforceMasterWriteGuards
  const users = [
    { id: 'rep-1', role: 'medical_rep', status: 'Active', dmId: 'dm-1', managerId: 'dm-1', lineId: 'line-1' },
    { id: 'dm-1', role: 'district_manager', status: 'Active', managerId: 'lm-1', lineId: 'line-1' },
    { id: 'lm-1', role: 'line_manager', status: 'Active', managerId: 'bu-1', lineId: 'line-1' },
    { id: 'bu-1', role: 'business_unit', status: 'Active', lineId: 'line-1' },
    { id: 'hr-1', role: 'hr', status: 'Active', lineId: 'line-1' }
  ];

  const base = {
    users,
    leaves: [{
      id: 'lv-1',
      userId: 'rep-1',
      type: 'annual',
      startDate: '2026-12-25',
      endDate: '2026-12-26',
      status: 'pending',
      approvals: {
        dm: { status: 'pending' },
        lm: { status: 'pending' },
        hr: { status: 'pending' }
      }
    }],
    services: [
      { id: 'srv-1', requesterId: 'rep-1', department: 'commercial', lineId: 'line-1', status: 'pending_dm' },
      { id: 'srv-m1', requesterId: 'rep-1', department: 'marketing', lineId: 'line-1', status: 'pending_pm' }
    ],
    expenses: [],
    visits: [],
    companySettings: { approvalWorkflows: {} }
  };

  const dmActor = { id: 'dm-1', role: 'district_manager', email: 'dm@example.test', lineId: 'line-1' };
  const lmActor = { id: 'lm-1', role: 'line_manager', email: 'lm@example.test', lineId: 'line-1' };
  const hrActor = { id: 'hr-1', role: 'hr', email: 'hr@example.test', lineId: 'line-1' };

  // 3a. DM approves leave using real js/leaves.js payload (status advances to 'pending_lm')
  const dmLeave = clone(base);
  dmLeave.leaves[0].approvals.dm = { status: 'approved', approverId: 'dm-1' };
  const dmRes = await enforceMasterWriteGuards(dmLeave, base, dmActor);
  assert.strictEqual(dmRes.ok, true, `DM legacy leave approval must succeed: ${JSON.stringify(dmRes)}`);
  assert.strictEqual(dmRes.payload.leaves[0].status, 'pending_lm');

  // 3b. DM tries to also forge LM approval in the same request -> blocked
  const forgeLeave = clone(base);
  forgeLeave.leaves[0].approvals.dm = { status: 'approved', approverId: 'dm-1' };
  forgeLeave.leaves[0].approvals.lm = { status: 'approved', approverId: 'dm-1' };
  const forgeRes = await enforceMasterWriteGuards(forgeLeave, base, dmActor);
  assert.ok(!forgeRes.ok && forgeRes.statusCode >= 400, `DM forging LM approval must be blocked, got ${JSON.stringify(forgeRes)}`);

  // 3c. LM approves leave using real js/leaves.js payload (after DM approved)
  const lmBase = clone(dmRes.payload);
  const lmLeave = clone(lmBase);
  lmLeave.leaves[0].approvals.lm = { status: 'approved', approverId: 'lm-1' };
  const lmRes = await enforceMasterWriteGuards(lmLeave, lmBase, lmActor);
  assert.strictEqual(lmRes.ok, true, `LM legacy leave approval must succeed: ${JSON.stringify(lmRes)}`);
  assert.strictEqual(lmRes.payload.leaves[0].status, 'pending_hr');

  // 3d. HR approves final leave step -> status='approved'
  const hrBase = clone(lmRes.payload);
  const hrLeave = clone(hrBase);
  hrLeave.leaves[0].approvals.hr = { status: 'approved', approverId: 'hr-1' };
  hrLeave.leaves[0].status = 'approved';
  const hrRes = await enforceMasterWriteGuards(hrLeave, hrBase, hrActor);
  assert.strictEqual(hrRes.ok, true, `HR final leave approval must succeed: ${JSON.stringify(hrRes)}`);
  assert.strictEqual(hrRes.payload.leaves[0].status, 'approved');

  // 3e. Commercial service: DM tries to jump pending_dm -> approved -> blocked
  const skipSrv = clone(base);
  skipSrv.services[0].status = 'approved';
  const skipRes = await enforceMasterWriteGuards(skipSrv, base, dmActor);
  assert.ok(!skipRes.ok && skipRes.statusCode >= 400, `Commercial service DM->approved skip must be blocked, got ${JSON.stringify(skipRes)}`);

  // 3f. Commercial service: DM moves pending_dm -> pending_lm -> allowed
  const srvDm = clone(base);
  srvDm.services[0].status = 'pending_lm';
  const srvDmRes = await enforceMasterWriteGuards(srvDm, base, dmActor);
  assert.strictEqual(srvDmRes.ok, true, `Commercial service DM->pending_lm must succeed: ${JSON.stringify(srvDmRes)}`);
  assert.strictEqual(srvDmRes.payload.services[0].status, 'pending_lm');

  // 3g. Leave created by resolveLeaveInitialState with status='pending_dm' where client keeps status='pending_dm'
  const newLeaveBase = clone(base);
  newLeaveBase.leaves[0].status = 'pending_dm';
  const newLeaveDm = clone(newLeaveBase);
  newLeaveDm.leaves[0].approvals.dm = { status: 'approved', approverId: 'dm-1' };
  const newLeaveDmRes = await enforceMasterWriteGuards(newLeaveDm, newLeaveBase, dmActor);
  assert.strictEqual(newLeaveDmRes.ok, true, `DM approval on status='pending_dm' leave must succeed: ${JSON.stringify(newLeaveDmRes)}`);
  assert.strictEqual(newLeaveDmRes.payload.leaves[0].status, 'pending_lm');

  // 3h. Admin submitting their own leave must still run resolveLeaveInitialState and auto-approve
  const adminActor = { id: 'adm-1', role: 'admin', email: 'admin@example.test', lineId: 'line-1' };
  const adminBase = clone(base);
  adminBase.users.push({ id: 'adm-1', role: 'admin', status: 'Active', lineId: 'line-1' });
  const adminIncoming = clone(adminBase);
  adminIncoming.leaves.push({
    id: 'lv-admin-1',
    userId: 'adm-1',
    type: 'annual',
    startDate: '2027-12-28',
    endDate: '2027-12-28',
    status: 'pending',
    approvals: { hr: { status: 'pending' } }
  });
  const adminLeaveRes = await enforceMasterWriteGuards(adminIncoming, adminBase, adminActor);
  assert.strictEqual(adminLeaveRes.ok, true, `Admin leave submit must succeed: ${JSON.stringify(adminLeaveRes)}`);
  const createdAdminLeave = adminLeaveRes.payload.leaves.find((l) => l.id === 'lv-admin-1');
  assert.ok(createdAdminLeave, 'Admin leave must exist in payload');
  assert.strictEqual(createdAdminLeave.status, 'approved', `Admin leave must auto-approve, got ${createdAdminLeave.status}`);
  assert.ok(createdAdminLeave.autoApproval && createdAdminLeave.autoApproval.autoApproved === true, 'Admin leave must carry autoApproval record');

  console.log('PASS: all real-client approval payload checks passed');
})().catch((err) => {
  console.error('FAIL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
