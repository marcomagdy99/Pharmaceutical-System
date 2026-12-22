/**
 * E: HR, admin and GM leave is auto-approved, and says so.
 *
 * These three roles are the approvers, so their own leave has nobody above them to ask.
 * Rather than let them approve themselves through the normal path (which the transition
 * rule refuses) the request is recorded as approved with the reason, so an audit can tell
 * an automatic approval from a decision a person made, and can see when it happened.
 */
const assert = require('assert');
const { selfApprovalRecord, isSelfApprovingRole, SELF_APPROVING_ROLES, resolveTransition } = require('../backend/src/utils/workflowStatuses');

let checks = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  checks++;
}

const AT = '2026-12-22T09:15:00.000Z';

for (const role of ['hr', 'admin', 'general_manager']) {
  ok(isSelfApprovingRole(role), `${role} must auto-approve their own leave`);
  const rec = selfApprovalRecord(role, AT);
  ok(rec, `${role} must produce a record`);
  ok(rec.status === 'approved', `${role}: the record is approved, got ${rec.status}`);
  ok(rec.autoApproved === true, `${role}: the record must be marked automatic`);
  ok(rec.reason === 'self_approval_bypass', `${role}: the reason must be self_approval_bypass, got ${rec.reason}`);
  ok(rec.decidedBy === role, `${role}: the record names who it was for, got ${rec.decidedBy}`);
  ok(rec.decidedAt === AT, `${role}: the record carries the timestamp it happened, got ${rec.decidedAt}`);
}

// A Date is accepted and recorded in a comparable form.
const dated = selfApprovalRecord('hr', new Date(AT));
ok(dated.decidedAt === AT, `a Date must be recorded as an ISO timestamp, got ${dated.decidedAt}`);

// Nobody else auto-approves their own request.
for (const role of ['medical_rep', 'district_manager', 'line_manager', 'business_unit', 'product_manager', '']) {
  ok(!isSelfApprovingRole(role), `${role || '(no role)'} must not auto-approve`);
  ok(selfApprovalRecord(role, AT) === null, `${role || '(no role)'} must not produce a record`);
}

// The three roles are exactly the ones declared, so a new one cannot slip in unnoticed.
ok(SELF_APPROVING_ROLES.length === 3, `expected 3 self-approving roles, found ${SELF_APPROVING_ROLES.length}`);

// The bypass is what makes their leave work without weakening the transition rule: the
// machine still refuses a self-approval, which is why the record has to come from here.
const selfHr = resolveTransition({ wfKey: 'leaves', currentStatus: 'pending_hr', role: 'hr', intent: 'approve', actorId: 'user-9', ownerId: 'user-9' });
ok(!selfHr.ok && selfHr.code === 'SELF_APPROVAL', 'the transition rule must still refuse a self-approval; the bypass records it instead');
const selfDm = resolveTransition({ wfKey: 'leaves', currentStatus: 'pending_dm', role: 'district_manager', intent: 'approve', actorId: 'user-9', ownerId: 'user-9' });
ok(!selfDm.ok && selfDm.code === 'SELF_APPROVAL', 'no role may walk its own leave through its own step');

console.log(`test_self_approval_bypass: ${checks} checks passed`);
