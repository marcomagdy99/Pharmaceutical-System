'use strict';

/**
 * One declaration of every request status, and one strict transition rule.
 *
 * Before this file there were three implementations of the approval rule (the server
 * guard, the client's workflow engine, and a hard-coded ladder used when a record is
 * created) and two statuses - pending_admin and pending_gm - that existed in code but
 * were declared nowhere. This is the server's answer, and the client mirrors it in
 * js/workflow-statuses.js; a test asserts the two lists are identical so they cannot
 * drift.
 *
 * pending_gm is NOT declared here. It was produced by nothing and read by one label in
 * the client: it is dead, and blessing it would only make it harder to remove.
 */

// Terminal statuses decide nothing further.
const TERMINAL_STATUSES = Object.freeze(['approved', 'rejected', 'cancelled', 'canceled', 'disbursed']);

// Every status a request can hold, with the roles that may act on it. 'pending' is the
// legacy name for the first step and is kept as an alias of pending_dm.
const STATUS_ROLES = Object.freeze({
  pending: ['district_manager'],
  pending_dm: ['district_manager'],
  pending_lm: ['line_manager'],
  pending_bu: ['business_unit'],
  pending_pm: ['product_manager'],
  pending_hr: ['hr'],
  pending_shared: ['business_unit', 'line_manager'],
  pending_admin: ['admin'],
  approved: ['hr', 'admin'],
  disbursed: [],
  rejected: [],
  cancelled: [],
  canceled: []
});

// The chain per request type, in order. The last step approves.
const WORKFLOW_CHAINS = Object.freeze({
  expenses: ['pending_dm', 'pending_lm', 'pending_hr'],
  marketingServices: ['pending_pm', 'pending_bu'],
  services: ['pending_dm', 'pending_lm', 'pending_bu'],
  commercialServices: ['pending_dm', 'pending_lm', 'pending_bu'],
  leaves: ['pending_dm', 'pending_lm', 'pending_hr'],
  gpsRequests: ['pending_dm', 'pending_lm', 'pending_bu'],
  accountLocationRequests: ['pending_dm', 'pending_lm', 'pending_bu'],
  rescheduleRequests: ['pending_dm', 'pending_lm', 'pending_bu']
});

const INTENTS = Object.freeze(['approve', 'reject', 'cancel', 'disburse']);

function normalizeStatus(status) {
  const s = String(status || '').trim().toLowerCase();
  if (s === 'canceled') return 'cancelled';
  return s;
}

function isTerminal(status) {
  const s = normalizeStatus(status);
  return TERMINAL_STATUSES.indexOf(s) >= 0;
}

function chainFor(wfKey) {
  return WORKFLOW_CHAINS[wfKey] || null;
}

/** The status after `current` in this type's chain, or null when it is the last step. */
function nextChainStatus(wfKey, current) {
  const chain = chainFor(wfKey);
  if (!chain) return null;
  const s = normalizeStatus(current);
  const idx = chain.indexOf(s === 'pending' ? chain[0] : s);
  if (idx < 0) return null;
  return idx + 1 < chain.length ? chain[idx + 1] : null;
}

/**
 * The one transition this (status, role, intent) may make.
 *
 * Returns { ok: true, nextStatus } or { ok: false, status, code, error }:
 *   403 when this role may not act on this step at all,
 *   409 when the transition is invalid for any other reason (a skip, a move backwards,
 *       a terminal status, an unknown status),
 *   400 for an intent the server does not know.
 */
function nextInChain(chain, current) {
  if (!Array.isArray(chain) || chain.length === 0) return null;
  const s = normalizeStatus(current);
  const idx = chain.indexOf(s === 'pending' ? chain[0] : s);
  if (idx < 0) return null;
  return idx + 1 < chain.length ? chain[idx + 1] : null;
}

function resolveTransition({ wfKey, currentStatus, role, intent, actorId, ownerId, chain, disbursementEnabled }) {
  const next = String(intent || 'approve').trim().toLowerCase();
  const current = normalizeStatus(currentStatus);
  const actorRole = String(role || '').trim().toLowerCase();
  const actor = actorId == null ? '' : String(actorId);
  const owner = ownerId == null ? '' : String(ownerId);

  if (INTENTS.indexOf(next) < 0) {
    return { ok: false, status: 400, code: 'UNKNOWN_INTENT', error: `Unknown decision "${intent}".` };
  }
  if (!chainFor(wfKey)) {
    return { ok: false, status: 409, code: 'UNKNOWN_WORKFLOW', error: `Unknown request type "${wfKey}".` };
  }
  if (!current) {
    return { ok: false, status: 409, code: 'NO_STATUS', error: 'The request has no status to move from.' };
  }
  // Disbursing is a payment on an approved expense, and it is HR's or admin's.
  if (next === 'disburse') {
    // Marco, 2026-12-30: Cash Disbursement off in Settings blocks everyone
    // except Admin.
    if (disbursementEnabled === false && actorRole !== 'admin') {
      return { ok: false, status: 403, code: 'DISBURSEMENT_DISABLED', error: 'Cash Disbursement is disabled in Settings. Only an admin can disburse.' };
    }
    if (wfKey !== 'expenses' || current !== 'approved' || (actorRole !== 'hr' && actorRole !== 'admin')) {
      return { ok: false, status: 409, code: 'INVALID_DISBURSE', error: 'Only an approved expense can be disbursed, by HR or an admin.' };
    }
    if (owner && actor && owner === actor) {
      return { ok: false, status: 403, code: 'SELF_APPROVAL', error: 'You cannot disburse your own request.' };
    }
    return { ok: true, nextStatus: 'disbursed' };
  }

  if (isTerminal(current)) {
    return { ok: false, status: 409, code: 'TERMINAL', error: `A request at "${current}" cannot be decided again.` };
  }

  // Cancelling is the requester's, while the request is still open.
  if (next === 'cancel') {
    const isOwner = Boolean(owner && actor && owner === actor);
    if (!isOwner) {
      return { ok: false, status: 403, code: 'NOT_OWNER', error: 'Only the requester can cancel this request.' };
    }
    return { ok: true, nextStatus: 'cancelled' };
  }

  // Approving or rejecting belongs to the role that owns the current step, and only it.
  const owners = STATUS_ROLES[current];
  if (!owners) {
    return { ok: false, status: 409, code: 'UNKNOWN_STATUS', error: `"${current}" is not a status this server knows.` };
  }
  if (owners.indexOf(actorRole) < 0) {
    return { ok: false, status: 403, code: 'WRONG_ROLE', error: `${actorRole || 'This role'} cannot decide a request at "${current}".` };
  }
  if (owner && actor && owner === actor) {
    return { ok: false, status: 403, code: 'SELF_APPROVAL', error: 'You cannot decide your own request.' };
  }

  if (next === 'reject') {
    return { ok: true, nextStatus: 'rejected' };
  }

  // Admin fallback step ends in approval when no approvers exist in the chain.
  if (current === 'pending_admin') {
    return { ok: true, nextStatus: 'approved' };
  }

  // A record carries the chain it was created with (its approvals map). Following that
  // chain is what makes a step skipped at creation stay skipped, instead of reappearing
  // when the next decision is made. Never fail open to 'approved' on an unknown step.
  const activeChain = Array.isArray(chain) ? chain : chainFor(wfKey);
  if (!Array.isArray(activeChain) || activeChain.length === 0) {
    return { ok: false, status: 409, code: 'UNKNOWN_WORKFLOW', error: `Unknown request type "${wfKey}".` };
  }
  const stepKey = current === 'pending' ? activeChain[0] : current;
  const stepIdx = activeChain.indexOf(stepKey);
  if (stepIdx < 0) {
    return { ok: false, status: 409, code: 'INVALID_TRANSITION', error: `Status "${current}" is not a valid step in the "${wfKey}" chain.` };
  }
  const after = stepIdx + 1 < activeChain.length ? activeChain[stepIdx + 1] : null;
  return { ok: true, nextStatus: after || 'approved' };
}

// The role that owns each chain step, so a vacancy check can ask "is anyone in this role
// active?" without the caller translating statuses to roles again.
const STEP_ROLE = Object.freeze({
  pending: 'district_manager',
  pending_dm: 'district_manager',
  pending_lm: 'line_manager',
  pending_bu: 'business_unit',
  pending_pm: 'product_manager',
  pending_hr: 'hr',
  pending_shared: 'business_unit',
  pending_admin: 'admin'
});

/**
 * C: one vacancy rule for every request type.
 *
 * A step whose role has no active user is skipped, so a request does not sit forever in
 * front of a chair nobody is sitting in. Before this only leaves had any handling, and it
 * was a different rule from the one expenses used.
 *
 * `activeRoles` is the set of roles that currently have at least one active user; the
 * caller reads it once per request. If every step is vacant the chain is empty and the
 * request parks on the admin, which is the same fallback an empty chain uses and is never
 * auto-approved.
 *
 * Returns { chain, skipped, adminFallback }.
 */
function applyVacancyRule(wfKey, chain, activeRoles) {
  const steps = Array.isArray(chain) ? chain : (chainFor(wfKey) || []);
  const active = activeRoles instanceof Set ? activeRoles : new Set(activeRoles || []);
  const kept = [];
  const skipped = [];
  for (const step of steps) {
    const role = STEP_ROLE[step];
    if (role && active.has(role)) kept.push(step);
    else skipped.push(step);
  }
  if (kept.length === 0) {
    return { chain: [], skipped, adminFallback: true, initialStatus: 'pending_admin' };
  }
  return { chain: kept, skipped, adminFallback: false, initialStatus: `pending_${kept[0].replace(/^pending_?/, '')}` };
}

// Roles whose own leave does not go to an approver (Marco, 2026-12-30: HR/Admin/GM/BU
// auto-approved). A request from
// one of them is recorded as approved, and recorded as such, rather than silently looking
// like a normal approval nobody gave.
const SELF_APPROVING_ROLES = Object.freeze(['hr', 'admin', 'general_manager', 'business_unit']);

/**
 * E: the record written when a self-approving role submits their own leave.
 *
 * The reason is recorded so an audit can tell an automatic approval from one a person
 * made, and the timestamp is the moment it happened, not the moment it was read.
 */
function selfApprovalRecord(role, at) {
  const actorRole = String(role || '').trim().toLowerCase();
  if (SELF_APPROVING_ROLES.indexOf(actorRole) < 0) return null;
  const when = at instanceof Date ? at.toISOString() : String(at || '');
  return {
    status: 'approved',
    autoApproved: true,
    reason: 'self_approval_bypass',
    decidedBy: actorRole,
    decidedAt: when
  };
}

function isSelfApprovingRole(role) {
  return SELF_APPROVING_ROLES.indexOf(String(role || '').trim().toLowerCase()) >= 0;
}

/**
 * A decision names the status it expects to produce. The rule decides which status is
 * allowed; this checks the caller asked for that one and nothing else, so a skip is
 * refused rather than quietly corrected.
 *
 * `accepted` is the word the service screens use for the end of their chain, so an approval
 * that ends the request may be named either way.
 */
function assertRequestedStatus(resolved, requested) {
  if (!resolved || !resolved.ok) return resolved;
  const asked = normalizeStatus(requested);
  if (asked === resolved.nextStatus) return { ok: true, nextStatus: resolved.nextStatus };
  if (resolved.nextStatus === 'approved' && asked === 'accepted') return { ok: true, nextStatus: 'accepted' };
  return {
    ok: false,
    status: 409,
    code: 'INVALID_TRANSITION',
    error: `Invalid transition: this request can only move to "${resolved.nextStatus}", not "${asked || 'nothing'}".`
  };
}

module.exports = {
  TERMINAL_STATUSES,
  STATUS_ROLES,
  STEP_ROLE,
  WORKFLOW_CHAINS,
  INTENTS,
  normalizeStatus,
  isTerminal,
  chainFor,
  nextChainStatus,
  nextInChain,
  applyVacancyRule,
  SELF_APPROVING_ROLES,
  selfApprovalRecord,
  isSelfApprovingRole,
  assertRequestedStatus,
  resolveTransition
};
