/**
 * C: one vacancy rule for all three request types.
 *
 * A step whose role has no active user is skipped rather than left waiting on a chair
 * nobody is sitting in. Only leaves had any handling before, and it disagreed with the
 * expenses rule. When every step is vacant the request parks on the admin, which is the
 * same fallback an empty chain uses, and it is never auto-approved.
 */
const assert = require('assert');
const { applyVacancyRule, WORKFLOW_CHAINS, STEP_ROLE } = require('../backend/src/utils/workflowStatuses');

let checks = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  checks++;
}

const ALL = ['district_manager', 'line_manager', 'business_unit', 'product_manager', 'hr', 'admin'];

// Every chain step knows its role, or the vacancy rule cannot judge it.
for (const chain of Object.values(WORKFLOW_CHAINS)) {
  for (const step of chain) ok(STEP_ROLE[step], `step ${step} has no role, so a vacancy cannot be detected`);
}

// Nobody missing: the chain is untouched for every type.
for (const wfKey of Object.keys(WORKFLOW_CHAINS)) {
  const res = applyVacancyRule(wfKey, null, new Set(ALL));
  ok(res.chain.join(',') === WORKFLOW_CHAINS[wfKey].join(','), `${wfKey}: a fully staffed chain must be untouched`);
  ok(res.skipped.length === 0, `${wfKey}: nothing should be skipped when every role is staffed`);
  ok(res.adminFallback === false, `${wfKey}: a staffed chain is not an admin fallback`);
  ok(res.initialStatus === WORKFLOW_CHAINS[wfKey][0], `${wfKey}: the first step is the initial status`);
}

// One vacancy in the middle is skipped and the chain closes up.
const noLm = applyVacancyRule('expenses', null, new Set(['district_manager', 'hr']));
ok(noLm.skipped.join(',') === 'pending_lm', `a missing line manager must be skipped, skipped ${noLm.skipped.join(',')}`);
ok(noLm.chain.join(',') === 'pending_dm,pending_hr', `the chain must close up, got ${noLm.chain.join(',')}`);

// A vacancy at the first step means the request starts at the next staffed one, not on a
// status nobody can decide.
const noDm = applyVacancyRule('leaves', null, new Set(['line_manager', 'hr']));
ok(noDm.initialStatus === 'pending_lm', `a request with no district manager must start at pending_lm, got ${noDm.initialStatus}`);
ok(noDm.skipped.indexOf('pending_dm') >= 0, 'the vacant first step must be reported as skipped');

// A vacancy at the last step approves at the previous step instead of hanging.
const noHr = applyVacancyRule('leaves', null, new Set(['district_manager', 'line_manager']));
ok(noHr.chain.join(',') === 'pending_dm,pending_lm', `a missing HR must leave the chain ending at the line manager, got ${noHr.chain.join(',')}`);

// Every role vacant: park on the admin, never auto-approve.
for (const wfKey of Object.keys(WORKFLOW_CHAINS)) {
  const res = applyVacancyRule(wfKey, null, new Set([]));
  ok(res.chain.length === 0, `${wfKey}: with nobody staffed the chain is empty`);
  ok(res.adminFallback === true, `${wfKey}: with nobody staffed the request parks on the admin`);
  ok(res.initialStatus === 'pending_admin', `${wfKey}: the admin fallback status is pending_admin, got ${res.initialStatus}`);
  ok(res.initialStatus !== 'approved', `${wfKey}: the admin fallback must never be auto-approved`);
}

// The rule accepts a plain array of roles as well as a Set, and an explicit chain.
const fromArray = applyVacancyRule('expenses', null, ['district_manager', 'line_manager', 'hr']);
ok(fromArray.chain.length === 3, 'a plain array of active roles must work');
const explicitChain = applyVacancyRule('expenses', ['pending_pm', 'pending_bu'], new Set(['business_unit']));
ok(explicitChain.chain.join(',') === 'pending_bu', 'an explicit chain must be filtered by the same rule');
ok(explicitChain.initialStatus === 'pending_bu', 'an explicit chain starts at its first staffed step');

// The admin fallback is the same answer as the empty-chain rule, so the two cannot drift.
ok(applyVacancyRule('expenses', [], new Set(ALL)).initialStatus === 'pending_admin', 'an empty chain parks on the admin too');

console.log(`test_approval_vacancy_rule: ${checks} checks passed`);
