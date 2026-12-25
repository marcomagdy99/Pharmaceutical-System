'use strict';

const { isApprovalChainStrict } = require('./featureFlags');

function normalizeRoleLocal(role) {
  const r = String(role || '').toLowerCase().trim();
  if (r === 'dm' || r === 'district manager') return 'district_manager';
  if (r === 'lm' || r === 'line manager') return 'line_manager';
  if (r === 'bu' || r === 'business unit') return 'business_unit';
  if (r === 'gm' || r === 'general manager') return 'general_manager';
  if (r === 'pm' || r === 'product manager') return 'product_manager';
  if (r === 'rep' || r === 'medical rep') return 'medical_rep';
  if (r === 'administrator') return 'admin';
  return r;
}

const STEP_ROLE_MAP = Object.freeze({
  services: {
    pending: ['district_manager'],
    pending_dm: ['district_manager'],
    pending_lm: ['line_manager'],
    pending_bu: ['business_unit'],
    pending_pm: ['product_manager'],
    pending_hr: ['hr'],
    pending_shared: ['business_unit', 'line_manager']
  },
  expenses: {
    pending: ['district_manager'],
    pending_dm: ['district_manager'],
    pending_lm: ['line_manager'],
    pending_bu: ['business_unit'],
    pending_hr: ['hr']
  },
  leaves: {
    pending_dm: ['district_manager'],
    pending_lm: ['line_manager'],
    pending_bu: ['business_unit'],
    pending_hr: ['hr']
  },
  accountLocationRequests: {
    pending: ['district_manager'],
    pending_dm: ['district_manager'],
    pending_lm: ['line_manager'],
    pending_bu: ['business_unit']
  },
  gpsRequests: {
    pending: ['district_manager'],
    pending_dm: ['district_manager'],
    pending_lm: ['line_manager'],
    pending_bu: ['business_unit']
  },
  rescheduleRequests: {
    pending: ['district_manager', 'line_manager', 'business_unit'],
    pending_dm: ['district_manager'],
    pending_lm: ['line_manager'],
    pending_bu: ['business_unit']
  }
});

const ALLOWED_NEXT_STATUSES = new Set([
  'pending',
  'pending_dm',
  'pending_lm',
  'pending_bu',
  'pending_pm',
  'pending_hr',
  'pending_shared',
  'pending_admin',
  'approved',
  'accepted',
  'rejected'
]);

function deriveEffectiveLeavePrevStatus(prevItem, rawPrevStatus) {
  const prev = String(rawPrevStatus || '').trim().toLowerCase();
  if (prev !== 'pending' || !prevItem || typeof prevItem !== 'object') return prev;
  const app = prevItem.approvals;
  if (!app || typeof app !== 'object') return 'pending_dm';
  if (app.dm && String(app.dm.status || '').toLowerCase() === 'pending') return 'pending_dm';
  if (app.lm && String(app.lm.status || '').toLowerCase() === 'pending') return 'pending_lm';
  if (app.bu && String(app.bu.status || '').toLowerCase() === 'pending') return 'pending_bu';
  if (app.hr && String(app.hr.status || '').toLowerCase() === 'pending') return 'pending_hr';
  return prev;
}

function assertStepAllowed(wfKey, prevStatus, nextStatus, actorRole, actor, options = {}) {
  const role = normalizeRoleLocal(actorRole || (actor && actor.role));
  const prev = wfKey === 'leaves'
    ? deriveEffectiveLeavePrevStatus(options.prevItem, prevStatus)
    : String(prevStatus || '').trim().toLowerCase();
  const next = String(nextStatus || '').trim().toLowerCase();
  const actorId = actor && actor.id != null ? String(actor.id) : '';
  const ownerId = options && options.ownerId != null ? String(options.ownerId) : '';

  const deny = () => ({
    allowed: false,
    status: 403,
    error: `Access Denied: ${role || 'unknown'} cannot decide ${prev || 'unknown'} on ${wfKey}.`
  });

  if (next === 'disbursed') {
    if (wfKey !== 'expenses' || prev !== 'approved' || (role !== 'hr' && role !== 'admin')) {
      return deny();
    }
    if (ownerId && actorId && ownerId === actorId) {
      return deny();
    }
    return { allowed: true };
  }

  const strictChain = isApprovalChainStrict();

  if (role === 'admin') {
    // L4, behind APPROVAL_CHAIN_STRICT: an admin cannot approve their own request.
    // Flag off keeps 6ca413f's rule, where an admin could decide anything.
    if (strictChain && ownerId && actorId && ownerId === actorId) {
      return deny();
    }
    return { allowed: true };
  }

  // 1. Cancellation: requester only while pending
  if (next === 'cancelled' || next === 'canceled') {
    const isPending = prev === 'pending' || prev.startsWith('pending_');
    // L5, behind APPROVAL_CHAIN_STRICT: an unknown owner is not the same as "anyone owns
    // it". Flag off keeps 6ca413f's rule, where an ownerless record could be cancelled.
    const isOwner = strictChain
      ? Boolean(ownerId && actorId && actorId === ownerId)
      : (!ownerId || Boolean(actorId && actorId === ownerId));
    return isPending && isOwner ? { allowed: true } : deny();
  }

  // 2. Self-approval/self-rejection is prohibited for non-admins
  if (ownerId && actorId && ownerId === actorId) {
    return deny();
  }

  // 3. Cannot transition out of terminal states
  if (!prev || (!prev.startsWith('pending_') && prev !== 'pending')) {
    return deny();
  }

  if (!ALLOWED_NEXT_STATUSES.has(next)) {
    return deny();
  }

  const wfMap = STEP_ROLE_MAP[wfKey];
  if (!wfMap) {
    return deny();
  }

  const allowedRolesForStep = wfMap[prev] || [];
  let matchesRole = allowedRolesForStep.includes(role);

  // Vacant-DM escalation: when requester has no active DM, LM/BU may decide pending_dm
  if (!matchesRole && (prev === 'pending_dm' || prev === 'pending') && options.hasVacantDm === true) {
    if (role === 'line_manager' || role === 'business_unit') {
      matchesRole = true;
    }
  }

  if (!matchesRole) {
    return deny();
  }

  // When the caller knows the stored approval chain, the decision may only
  // move to the immediate next step (or finish from the last step). Without
  // this, a DM could jump pending_dm straight to approved, skipping LM/BU.
  if (Array.isArray(options.chain) && options.chain.length > 0 && next !== 'rejected') {
    const chain = options.chain.map((s) => String(s).toLowerCase().startsWith('pending_') ? String(s).toLowerCase() : `pending_${String(s).toLowerCase()}`);
    let idx = chain.indexOf(prev === 'pending' ? chain[0] : prev);
    if (idx === -1) return deny();
    if (options.hasVacantDm === true && (prev === 'pending_dm' || prev === 'pending')) {
      // The vacant DM step is skipped, and the escalated manager's own step
      // is decided in the same action.
      while (idx + 1 < chain.length && chain[idx + 1] === `pending_${role === 'line_manager' ? 'lm' : 'bu'}`) idx++;
      if (role === 'business_unit') {
        while (idx + 1 < chain.length && ['pending_lm', 'pending_bu'].includes(chain[idx + 1])) idx++;
      }
    }
    const expected = idx === chain.length - 1 ? ['approved', 'accepted'] : [chain[idx + 1]];
    if (!expected.includes(next)) return deny();
  }

  return { allowed: true };
}

module.exports = {
  STEP_ROLE_MAP,
  deriveEffectiveLeavePrevStatus,
  assertStepAllowed
};
