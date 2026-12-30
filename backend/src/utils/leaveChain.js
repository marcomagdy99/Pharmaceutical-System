'use strict';

/**
 * F: the leave chain, decided on the server.
 *
 * Leaves were the last request type whose chain the browser decided: it wrote the initial
 * status, picked the next step, and the server only checked whether the move it was handed
 * was legal. Expenses and services already had a server-side chain. This module makes the
 * server the single source of truth for leaves too, including the admin step.
 *
 * It composes the pieces that already exist rather than restating them: the chain comes
 * from resolveInitialWorkflowState (the settings the company has always used), a vacant
 * step is dropped by applyVacancyRule, the self-approval bypass covers HR, admin and GM,
 * and every transition goes through resolveTransition.
 */

const { resolveInitialWorkflowState } = require('./policyEngine');
const {
  applyVacancyRule,
  resolveTransition,
  selfApprovalRecord,
  isSelfApprovingRole,
  normalizeStatus
} = require('./workflowStatuses');

function leaveConfig(policies) {
  const wf = (policies && policies.approvalWorkflows) || {};
  return wf.leaves && typeof wf.leaves === 'object' ? wf.leaves : {};
}

/** The step codes ("dm", "lm", "hr", "admin") this company's leave chain uses, in order. */
function leaveStepCodes(policies) {
  const derived = resolveInitialWorkflowState('leaves', 'medical_rep', 0, policies);
  const codes = derived.chain.slice();
  // The admin step is part of the chain when the company asks for it. It is the last step,
  // because the admin is the fallback approver everywhere else.
  if (leaveConfig(policies).requireAdmin === true && codes.indexOf('admin') < 0) codes.push('admin');
  return codes;
}

/** The active roles that actually exist, as the caller reads them from the user table. */
function activeRoleSet(users) {
  const set = new Set();
  for (const u of Array.isArray(users) ? users : []) {
    if (!u || typeof u !== 'object') continue;
    const status = String(u.status || 'Active').toLowerCase();
    if (status === 'inactive' || status === 'disabled' || status === 'suspended') continue;
    const role = String(u.role || '').trim().toLowerCase();
    if (role) set.add(role);
  }
  return set;
}

/**
 * The status a new leave starts at, decided here and not by the browser.
 *
 * Returns { status, approvals, autoApproval?, adminFallback, chain }.
 */
function resolveLeaveInitialState({ requesterRole, policies, users, now } = {}) {
  const role = String(requesterRole || 'medical_rep').trim().toLowerCase();

  // E's bypass: the approvers' own leave waits for nobody, and says so in the record.
  if (isSelfApprovingRole(role)) {
    return {
      status: 'approved',
      approvals: {},
      chain: [],
      adminFallback: false,
      autoApproval: selfApprovalRecord(role, now || new Date())
    };
  }

  // Marco, 2026-12-30: a PM's leave goes to HR directly, whatever the chain says.
  if (role === 'product_manager') {
    const vacancies = applyVacancyRule('leaves', ['pending_hr'], activeRoleSet(users));
    const approvals = {};
    for (const status of vacancies.chain) approvals[status.replace(/^pending_/, '')] = { status: 'pending' };
    return {
      status: vacancies.initialStatus,
      approvals,
      chain: vacancies.chain,
      adminFallback: Boolean(vacancies.adminFallback),
      skipped: vacancies.skipped
    };
  }

  const codes = leaveStepCodes(policies);
  const skipByRole = {
    district_manager: new Set(['dm']),
    line_manager: new Set(['dm', 'lm']),
    business_unit: new Set(['dm', 'lm', 'bu'])
  };
  const roleSkips = skipByRole[role] || null;
  const scopedCodes = roleSkips ? codes.filter((code) => !roleSkips.has(code)) : codes;
  const statuses = scopedCodes.map((code) => `pending_${code}`);
  const vacancies = applyVacancyRule('leaves', statuses, activeRoleSet(users));

  const approvals = {};
  for (const status of vacancies.chain) approvals[status.replace(/^pending_/, '')] = { status: 'pending' };

  return {
    status: vacancies.initialStatus,
    approvals,
    chain: vacancies.chain,
    adminFallback: Boolean(vacancies.adminFallback),
    skipped: vacancies.skipped
  };
}

/**
 * The one status a leave may move to from where it is, given who is deciding.
 *
 * The caller passes what the client asked for as `requested`; the intent is read from it,
 * and the status that comes back is the server's answer, which is not always the one that
 * was asked for. Returns { ok, nextStatus } or { ok: false, error, code, status }.
 */
function resolveLeaveTransition({ leave, requested, actorRole, actorId } = {}) {
  const prev = leave && typeof leave === 'object' ? leave : {};
  const current = normalizeStatus(prev.status);
  const asked = normalizeStatus(requested);
  const ownerId = prev.requesterId != null ? prev.requesterId : (prev.userId != null ? prev.userId : prev.repId);

  let intent = 'approve';
  if (asked === 'cancelled') intent = 'cancel';
  else if (asked === 'rejected') intent = 'reject';

  // The steps this leave was actually created with, in order. A step that was skipped
  // because its role had nobody in it must stay skipped.
  const stored = prev.approvals && typeof prev.approvals === 'object' ? prev.approvals : null;
  const order = ['dm', 'lm', 'bu', 'pm', 'hr', 'admin'];
  let chain = stored ? order.filter((step) => Object.prototype.hasOwnProperty.call(stored, step)).map((step) => `pending_${step}`) : null;
  // Acting DM: the LM decides a vacant DM step even when LM is not itself a
  // step in this chain (DM+HR), instead of the request parking forever.
  if (chain && current === 'pending_lm' && !chain.includes('pending_lm') && chain.includes('pending_dm')) {
    chain = chain.map((s) => (s === 'pending_dm' ? 'pending_lm' : s));
  }

  return resolveTransition({
    wfKey: 'leaves',
    currentStatus: current,
    role: actorRole,
    intent,
    actorId,
    ownerId,
    chain: chain && chain.length > 0 ? chain : null
  });
}

module.exports = {
  leaveStepCodes,
  activeRoleSet,
  resolveLeaveInitialState,
  resolveLeaveTransition
};
