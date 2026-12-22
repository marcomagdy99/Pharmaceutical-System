/**
 * The two shapes of an old request, and the request that would have been born approved.
 *
 * G: a stored row says which chain it is on by its own shape. "pending" with an empty
 * approvals map was raised when nobody had to approve it, so it is admin-only and must not
 * acquire a chain that did not exist then. A row with no approvals key never recorded a
 * chain, so its chain is derived from the settings in force, which is what the client has
 * always shown. Anything else keeps what it stored.
 *
 * H: a chain with every step switched off is not an approval chain. It cannot be saved,
 * and if one is reached anyway the request parks on the admin instead of approving itself.
 */
const assert = require('assert');
const {
  resolveInitialWorkflowState,
  resolveStoredChain,
  validateApprovalChainConfig
} = require('../backend/src/utils/policyEngine');

let checks = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  checks++;
}

function setFlag(value) {
  if (value === null) delete process.env.APPROVAL_CHAIN_STRICT;
  else process.env.APPROVAL_CHAIN_STRICT = String(value);
}

const fullChain = { approvalWorkflows: { expenses: { requireDM: true, requireLM: true, requireHR: true } } };

// ------------------------------------------------------------------ H: empty chain
setFlag('true');
const emptyStrict = resolveInitialWorkflowState('expenses', 'medical_rep', 100, { approvalWorkflows: { expenses: { requireDM: false, requireLM: false, requireHR: false } } });
ok(emptyStrict.initialStatus === 'pending_admin', `with the flag on an empty chain must park on the admin, got ${emptyStrict.initialStatus}`);
ok(emptyStrict.initialStatus !== 'approved', 'an empty chain must never approve itself');
ok(emptyStrict.chain.length === 0 && Object.keys(emptyStrict.approvals).length === 0, 'an empty chain carries no steps');
ok(emptyStrict.adminFallback === true, 'an empty chain must be marked as an admin fallback');

// The 6ca413f rule still stands with the flag off, which is what ships on the release branch.
setFlag(null);
const emptyLegacy = resolveInitialWorkflowState('expenses', 'medical_rep', 100, { approvalWorkflows: { expenses: { requireDM: false, requireLM: false, requireHR: false } } });
ok(emptyLegacy.initialStatus === 'approved', `with the flag off an empty chain keeps the 6ca413f rule, got ${emptyLegacy.initialStatus}`);
ok(!emptyLegacy.adminFallback, 'the flag-off path must not claim an admin fallback');

// H's other half: the configuration cannot be saved with every step off.
ok(validateApprovalChainConfig('expenses', { requireDM: false, requireLM: false, requireBU: false, requirePM: false, requireHR: false }) !== null,
  'a chain with every step off must be rejected at save');
ok(validateApprovalChainConfig('expenses', { requireDm: false, requireLm: false, requireBu: false, requirePm: false, requireHr: false }) !== null,
  'the short key names must be rejected the same way');
ok(validateApprovalChainConfig('expenses', { requireDM: false, requireLM: true, requireHR: false }) === null,
  'a chain with one step still on is usable');
ok(validateApprovalChainConfig('expenses', {}) === null, 'an unset config defaults to the full chain and is usable');
ok(validateApprovalChainConfig('expenses', null) === null, 'a missing config defaults to the full chain and is usable');

// ------------------------------------------------------------- G: the two old shapes
// "pending" with an empty approvals map: raised when nobody had to approve it.
const adminOnly = resolveStoredChain('expenses', { status: 'pending', approvals: {} }, fullChain);
ok(adminOnly.source === 'admin_only', `an empty approvals map must be admin-only, got ${adminOnly.source}`);
ok(adminOnly.initialStatus === 'pending_admin', `an admin-only row must sit on the admin, got ${adminOnly.initialStatus}`);
ok(adminOnly.chain.length === 0, 'an admin-only row has no chain steps');
ok(adminOnly.adminFallback === true, 'an admin-only row is an admin fallback');

// No approvals key at all: the chain is derived from the settings in force.
const derived = resolveStoredChain('expenses', { status: 'pending', requesterRole: 'medical_rep', amount: 100 }, fullChain);
ok(derived.source === 'derived', `a row with no approvals key must derive its chain, got ${derived.source}`);
ok(derived.chain.join(',') === 'dm,lm,hr', `derived chain must be dm,lm,hr, got ${derived.chain.join(',')}`);
ok(derived.initialStatus === 'pending_dm', `a derived row starts at its first step, got ${derived.initialStatus}`);

// A row that stored its chain keeps it, in order, whatever the settings say now.
const explicit = resolveStoredChain('expenses', { status: 'pending_lm', approvals: { dm: { status: 'approved' }, lm: { status: 'pending' } } }, fullChain);
ok(explicit.source === 'explicit', `a row with approvals must keep them, got ${explicit.source}`);
ok(explicit.chain.join(',') === 'dm,lm', `stored chain must be dm,lm, got ${explicit.chain.join(',')}`);

// An explicit row whose steps are all decided does not fall back to "approved" silently:
// it parks on the admin, same as H.
const explicitEmpty = resolveStoredChain('expenses', { status: 'pending_lm', approvals: { unknown_step: { status: 'pending' } } }, fullChain);
ok(explicitEmpty.initialStatus === 'pending_admin', 'a stored chain with no recognised step must park on the admin');

// The two shapes are distinguishable, which is the whole point of G.
ok(adminOnly.source !== derived.source, 'an empty approvals map and a missing approvals key are different rows');

setFlag(null);
console.log(`test_approval_chain_old_rows: ${checks} checks passed`);
