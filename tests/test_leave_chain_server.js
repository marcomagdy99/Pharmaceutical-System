/**
 * F: the leave chain is decided on the server, including the admin step.
 *
 * Leaves were the last type whose chain the browser decided. The server now computes the
 * initial status and every transition, so a client cannot widen the chain by asking for a
 * different status: the answer it gets back is the server's, not the one it sent.
 */
const assert = require('assert');
const {
  leaveStepCodes,
  activeRoleSet,
  resolveLeaveInitialState,
  resolveLeaveTransition
} = require('../backend/src/utils/leaveChain');

let checks = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  checks++;
}

const USERS = [
  { id: 'rep1', role: 'medical_rep', status: 'Active' },
  { id: 'dm1', role: 'district_manager', status: 'Active' },
  { id: 'lm1', role: 'line_manager', status: 'Active' },
  { id: 'hr1', role: 'hr', status: 'Active' },
  { id: 'ad1', role: 'admin', status: 'Active' },
  { id: 'gm1', role: 'general_manager', status: 'Active' }
];

const FULL = { approvalWorkflows: { leaves: { requireDM: true, requireLM: true, requireHR: true } } };
const WITH_ADMIN = { approvalWorkflows: { leaves: { requireDM: true, requireLM: true, requireHR: true, requireAdmin: true } } };

// The chain comes from the company settings, and the admin step is added only when asked.
ok(leaveStepCodes(FULL).join(',') === 'dm,lm,hr', `the default leave chain must be dm,lm,hr, got ${leaveStepCodes(FULL).join(',')}`);
ok(leaveStepCodes(WITH_ADMIN).join(',') === 'dm,lm,hr,admin', `with the admin step the chain must end at admin, got ${leaveStepCodes(WITH_ADMIN).join(',')}`);
ok(leaveStepCodes(WITH_ADMIN).indexOf('admin') === leaveStepCodes(WITH_ADMIN).length - 1, 'the admin step must be last, because the admin is the fallback approver');

// A rep's leave starts at the first step, with every later step recorded as pending.
const rep = resolveLeaveInitialState({ requesterRole: 'medical_rep', policies: FULL, users: USERS });
ok(rep.status === 'pending_dm', `a rep's leave must start at pending_dm, got ${rep.status}`);
ok(Object.keys(rep.approvals).join(',') === 'dm,lm,hr', `the approvals map must hold every step, got ${Object.keys(rep.approvals).join(',')}`);
ok(!rep.autoApproval, 'a rep\'s leave is not auto-approved');

// HR, admin and GM wait for nobody, and the record says why and when.
for (const role of ['hr', 'admin', 'general_manager']) {
  const res = resolveLeaveInitialState({ requesterRole: role, policies: FULL, users: USERS, now: '2026-12-22T10:00:00.000Z' });
  ok(res.status === 'approved', `${role} leave must be auto-approved, got ${res.status}`);
  ok(res.autoApproval && res.autoApproval.reason === 'self_approval_bypass', `${role} leave must record the reason`);
  ok(res.autoApproval.autoApproved === true, `${role} leave must be marked automatic`);
  ok(res.autoApproval.decidedAt === '2026-12-22T10:00:00.000Z', `${role} leave must carry the timestamp, got ${res.autoApproval.decidedAt}`);
}

// A vacancy in the chain is skipped, the same rule the other types use.
const noLmUsers = USERS.filter((u) => u.role !== 'line_manager');
const noLm = resolveLeaveInitialState({ requesterRole: 'medical_rep', policies: FULL, users: noLmUsers });
ok(noLm.chain.join(',') === 'pending_dm,pending_hr', `a missing line manager must be skipped, got ${noLm.chain.join(',')}`);
ok(!('lm' in noLm.approvals), 'a skipped step must not appear in the approvals map');

// Nobody staffed at all: park on the admin, never auto-approved.
const nobody = resolveLeaveInitialState({ requesterRole: 'medical_rep', policies: FULL, users: [{ id: 'rep1', role: 'medical_rep', status: 'Active' }] });
ok(nobody.status === 'pending_admin', `an all-vacant chain must park on the admin, got ${nobody.status}`);
ok(nobody.adminFallback === true, 'the admin fallback must be marked');
ok(nobody.status !== 'approved', 'the admin fallback must never be auto-approved');

// The inactive flag is what makes a role vacant, not the absence of the row alone.
const inactive = activeRoleSet([{ role: 'line_manager', status: 'Inactive' }, { role: 'hr', status: 'Active' }]);
ok(!inactive.has('line_manager'), 'an inactive user does not staff a role');
ok(inactive.has('hr'), 'an active user staffs a role');

// Transitions: the server answers, and the answer is the next step, not what was asked.
const leave = { id: 'lv1', requesterId: 'rep1', status: 'pending_dm' };
const dmApprove = resolveLeaveTransition({ leave, requested: 'pending_hr', actorRole: 'district_manager', actorId: 'dm1' });
ok(dmApprove.ok, 'the district manager may decide pending_dm');
ok(dmApprove.nextStatus === 'pending_lm', `a skip must come back as the next step, got ${dmApprove.nextStatus}`);

const hrTooEarly = resolveLeaveTransition({ leave, requested: 'approved', actorRole: 'hr', actorId: 'hr1' });
ok(!hrTooEarly.ok && hrTooEarly.status === 403, 'HR must not approve a leave that is still at the first step');

const self = resolveLeaveTransition({ leave, requested: 'approved', actorRole: 'district_manager', actorId: 'rep1' });
ok(!self.ok && self.code === 'SELF_APPROVAL', 'a requester must not decide their own leave');

const cancel = resolveLeaveTransition({ leave, requested: 'cancelled', actorRole: 'medical_rep', actorId: 'rep1' });
ok(cancel.ok && cancel.nextStatus === 'cancelled', 'the requester must be able to cancel their own open leave');

const cancelAfter = resolveLeaveTransition({ leave: { ...leave, status: 'approved' }, requested: 'cancelled', actorRole: 'medical_rep', actorId: 'rep1' });
ok(!cancelAfter.ok && cancelAfter.status === 409, 'an approved leave cannot be cancelled');

// The admin step is decided by an admin, and only at pending_admin.
const atAdmin = { id: 'lv2', requesterId: 'rep1', status: 'pending_admin' };
const adminApprove = resolveLeaveTransition({ leave: atAdmin, requested: 'approved', actorRole: 'admin', actorId: 'ad1' });
ok(adminApprove.ok && adminApprove.nextStatus === 'approved', 'an admin must be able to close a leave parked on them');
const dmAtAdmin = resolveLeaveTransition({ leave: atAdmin, requested: 'approved', actorRole: 'district_manager', actorId: 'dm1' });
ok(!dmAtAdmin.ok && dmAtAdmin.status === 403, 'a district manager must not decide a leave parked on the admin');

// The full walk: dm, then lm, then hr, ending approved.
let walk = { id: 'lv3', requesterId: 'rep1', status: rep.status };
for (const [role, actorId] of [['district_manager', 'dm1'], ['line_manager', 'lm1'], ['hr', 'hr1']]) {
  const step = resolveLeaveTransition({ leave: walk, requested: 'pending_dm', actorRole: role, actorId });
  ok(step.ok, `${role} must be able to decide at ${walk.status}`);
  walk = { ...walk, status: step.nextStatus };
}
ok(walk.status === 'approved', `the walk must end approved, ended at ${walk.status}`);

console.log(`test_leave_chain_server: ${checks} checks passed`);
