/**
 * One strict state machine for the three request types, and one declaration of every
 * status they can hold.
 *
 * Before this, three implementations disagreed (the server guard, the client's workflow
 * engine, and a hard-coded ladder at creation time), pending_gm was produced by nothing
 * and pending_admin was declared nowhere, and a request could be moved by a role that did
 * not own the step. These cases pin the transition matrix: exactly one next status per
 * (status, role), no skips, no moves backwards, no self-approval.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const {
  STATUS_ROLES,
  WORKFLOW_CHAINS,
  TERMINAL_STATUSES,
  resolveTransition,
  nextChainStatus,
  isTerminal
} = require('../backend/src/utils/workflowStatuses');

const repoRoot = path.resolve(__dirname, '..');
let checks = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  checks++;
}

// ---------------------------------------------------------------- B: one status list
// Every status the chain names is declared, and every declared status that is not
// terminal has at least one role that can act on it.
for (const [wfKey, chain] of Object.entries(WORKFLOW_CHAINS)) {
  for (const status of chain) {
    ok(STATUS_ROLES[status], `${wfKey}: chain names "${status}" but STATUS_ROLES does not declare it`);
    ok(STATUS_ROLES[status].length > 0, `${wfKey}: "${status}" has no role that can act on it`);
  }
}

for (const [status, roles] of Object.entries(STATUS_ROLES)) {
  if (TERMINAL_STATUSES.indexOf(status) >= 0) continue;
  ok(roles.length > 0, `"${status}" is a live step but no role owns it`);
}

// pending_gm is dead: nothing produces it, so the enum does not bless it.
ok(!Object.prototype.hasOwnProperty.call(STATUS_ROLES, 'pending_gm'), 'pending_gm is dead and must not be declared');

// The client mirror must agree with the server, or the screens will name a status the
// server rejects.
const clientSource = fs.readFileSync(path.join(repoRoot, 'js/workflow-statuses.js'), 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(clientSource, sandbox);
const client = sandbox.window.WorkflowStatuses;
ok(JSON.stringify(Object.keys(client.STATUS_ROLES).sort()) === JSON.stringify(Object.keys(STATUS_ROLES).sort()),
  'the client status list and the server status list must name the same statuses');
ok(JSON.stringify(client.WORKFLOW_CHAINS) === JSON.stringify(WORKFLOW_CHAINS), 'the client chains must match the server chains');

// ------------------------------------------------ A: exactly one transition per step
const OWNER = 'user-1';
const OTHER = 'user-2';

// Walk each type's chain from the first step. The owning role approves; every other role
// is refused with 403; every skip and every move backwards is refused with 409.
for (const [wfKey, chain] of Object.entries(WORKFLOW_CHAINS)) {
  let current = chain[0];
  for (let i = 0; i < chain.length; i++) {
    const step = chain[i];
    ok(current === step, `${wfKey}: expected to be at ${step}, was at ${current}`);
    const owners = STATUS_ROLES[step];

    // The owning role approves and lands on the next step (or approved at the end).
    const res = resolveTransition({ wfKey, currentStatus: step, role: owners[0], intent: 'approve', actorId: OTHER, ownerId: OWNER });
    ok(res.ok, `${wfKey} at ${step}: ${owners[0]} should be allowed to approve, got ${res.code}`);
    const expected = i + 1 < chain.length ? chain[i + 1] : 'approved';
    ok(res.nextStatus === expected, `${wfKey} at ${step}: expected ${expected}, got ${res.nextStatus}`);

    // Every role that does not own this step is refused with 403.
    for (const role of ['district_manager', 'line_manager', 'business_unit', 'product_manager', 'hr', 'admin', 'sales_rep']) {
      if (owners.indexOf(role) >= 0) continue;
      const denied = resolveTransition({ wfKey, currentStatus: step, role, intent: 'approve', actorId: OTHER, ownerId: OWNER });
      ok(!denied.ok && denied.status === 403, `${wfKey} at ${step}: ${role} must be refused with 403, got ${denied.status || 'ok'}`);
    }

    // A skip is not a transition: the step after next is not reachable from here.
    const after = nextChainStatus(wfKey, step);
    const skipTarget = after ? nextChainStatus(wfKey, after) : null;
    if (skipTarget) {
      const skipped = resolveTransition({ wfKey, currentStatus: skipTarget, role: owners[0], intent: 'approve', actorId: OTHER, ownerId: OWNER });
      ok(!skipped.ok, `${wfKey}: ${owners[0]} must not approve a request already at ${skipTarget}`);
    }

    current = res.nextStatus;
  }
  ok(current === 'approved', `${wfKey}: the chain must end at approved, ended at ${current}`);
}

// A move backwards is refused. From pending_hr back to pending_lm is not a decision
// either role can make.
const backwards = resolveTransition({ wfKey: 'expenses', currentStatus: 'pending_lm', role: 'district_manager', intent: 'approve', actorId: OTHER, ownerId: OWNER });
ok(!backwards.ok && backwards.status === 403, 'the district manager must not act on a request that already passed their step');

// Rejection ends the request, and only the owning role may do it.
const reject = resolveTransition({ wfKey: 'expenses', currentStatus: 'pending_lm', role: 'line_manager', intent: 'reject', actorId: OTHER, ownerId: OWNER });
ok(reject.ok && reject.nextStatus === 'rejected', 'the owning role must be able to reject');
const rejectWrong = resolveTransition({ wfKey: 'expenses', currentStatus: 'pending_lm', role: 'hr', intent: 'reject', actorId: OTHER, ownerId: OWNER });
ok(!rejectWrong.ok && rejectWrong.status === 403, 'a role that does not own the step must not reject');

// A terminal request takes no further decision.
for (const terminal of ['approved', 'rejected', 'cancelled', 'disbursed']) {
  ok(isTerminal(terminal), `${terminal} must be terminal`);
  const again = resolveTransition({ wfKey: 'expenses', currentStatus: terminal, role: 'hr', intent: 'approve', actorId: OTHER, ownerId: OWNER });
  ok(!again.ok && again.status === 409, `a request at ${terminal} must refuse a further decision with 409`);
}

// Nobody decides their own request.
const self = resolveTransition({ wfKey: 'expenses', currentStatus: 'pending_dm', role: 'district_manager', intent: 'approve', actorId: OWNER, ownerId: OWNER });
ok(!self.ok && self.status === 403 && self.code === 'SELF_APPROVAL', 'an approver must not approve their own request');

// Cancelling is the requester's, and only while the request is open.
const cancel = resolveTransition({ wfKey: 'expenses', currentStatus: 'pending_lm', role: 'sales_rep', intent: 'cancel', actorId: OWNER, ownerId: OWNER });
ok(cancel.ok && cancel.nextStatus === 'cancelled', 'the requester must be able to cancel an open request');
const cancelOther = resolveTransition({ wfKey: 'expenses', currentStatus: 'pending_lm', role: 'admin', intent: 'cancel', actorId: OTHER, ownerId: OWNER });
ok(!cancelOther.ok && cancelOther.status === 403, 'someone who does not own the request must not cancel it');
const cancelClosed = resolveTransition({ wfKey: 'expenses', currentStatus: 'approved', role: 'sales_rep', intent: 'cancel', actorId: OWNER, ownerId: OWNER });
ok(!cancelClosed.ok && cancelClosed.status === 409, 'an approved request cannot be cancelled');

// An ownerless record has no requester, so nobody can cancel it - and no role may decide
// it either unless it owns the step. This is the L5 gap the flag keeps closed.
const ownerless = resolveTransition({ wfKey: 'expenses', currentStatus: 'pending_lm', role: 'line_manager', intent: 'cancel', actorId: OTHER, ownerId: null });
ok(!ownerless.ok && ownerless.status === 403, 'a record with no owner cannot be cancelled');

// Disbursing is HR's or an admin's, only on an approved expense, never on their own.
const disburse = resolveTransition({ wfKey: 'expenses', currentStatus: 'approved', role: 'hr', intent: 'disburse', actorId: OTHER, ownerId: OWNER });
ok(disburse.ok && disburse.nextStatus === 'disbursed', 'HR must be able to disburse an approved expense');
const disburseEarly = resolveTransition({ wfKey: 'expenses', currentStatus: 'pending_hr', role: 'hr', intent: 'disburse', actorId: OTHER, ownerId: OWNER });
ok(!disburseEarly.ok && disburseEarly.status === 409, 'an expense cannot be disbursed before it is approved');

// An unknown workflow or status is a 409, never a silent pass.
const unknownWf = resolveTransition({ wfKey: 'mystery', currentStatus: 'pending_dm', role: 'admin', intent: 'approve', actorId: OTHER, ownerId: OWNER });
ok(!unknownWf.ok && unknownWf.status === 409, 'an unknown request type must be refused');
const unknownStatus = resolveTransition({ wfKey: 'expenses', currentStatus: 'pending_gm', role: 'admin', intent: 'approve', actorId: OTHER, ownerId: OWNER });
ok(!unknownStatus.ok && unknownStatus.status === 409, 'a status the server does not declare must be refused');

// The legacy "pending" name is the first step, not a status of its own.
const legacy = resolveTransition({ wfKey: 'expenses', currentStatus: 'pending', role: 'district_manager', intent: 'approve', actorId: OTHER, ownerId: OWNER });
ok(legacy.ok && legacy.nextStatus === 'pending_lm', 'a legacy pending row must advance to pending_lm');

console.log(`test_workflow_state_machine: ${checks} checks passed`);
