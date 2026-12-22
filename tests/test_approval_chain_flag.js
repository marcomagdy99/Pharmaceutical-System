/**
 * APPROVAL_CHAIN_STRICT is off, and with it off the three request types behave exactly
 * as they did at 6ca413f.
 *
 * What changed in the approval area on this branch, and what this test pins:
 *   - the chain itself did NOT change. resolveInitialWorkflowState and the stored
 *     settings chain are identical at 6ca413f and at HEAD, so the initial status, the
 *     chain and the auto-approval rule are the same with the flag either way. The test
 *     compares the current implementation against the 6ca413f rule table to prove it.
 *   - two transition rules DID change: L4 (an admin cannot approve their own request)
 *     and L5 (an ownerless record cannot be cancelled). Both now sit behind the flag,
 *     and with it off the 6ca413f answer is what comes back.
 */
const assert = require('assert');
const { assertStepAllowed } = require('../backend/src/utils/workflowSteps');
const { resolveInitialWorkflowState } = require('../backend/src/utils/policyEngine');
const { isApprovalChainStrict } = require('../backend/src/utils/featureFlags');

const DEFAULTS = { requireGpsValidation: true, gpsMaxDistanceMeters: 200, pastVisitGraceDays: 2, dailyTarget: 8 };

function setFlag(value) {
  if (value === null) delete process.env.APPROVAL_CHAIN_STRICT;
  else process.env.APPROVAL_CHAIN_STRICT = String(value);
}

(async () => {
  // -------------------------------------------------------------------------
  // 1. The flag ships off, and off is what an unset environment means.
  // -------------------------------------------------------------------------
  {
    setFlag(null);
    assert.strictEqual(isApprovalChainStrict(), false, 'unset means off');
    setFlag('false');
    assert.strictEqual(isApprovalChainStrict(), false);
    setFlag('true');
    assert.strictEqual(isApprovalChainStrict(), true);
    setFlag(null);
  }
  console.log('ok 1 - APPROVAL_CHAIN_STRICT defaults to off');

  // -------------------------------------------------------------------------
  // 2. Allowed transitions, flag off, against the 6ca413f rules.
  //    6ca413f: an admin may decide anything, and an ownerless record may be cancelled.
  // -------------------------------------------------------------------------
  {
    setFlag(null);
    const adminSelf = assertStepAllowed('expenses', 'pending_dm', 'approved', 'admin', { id: 'u1' }, { ownerId: 'u1' });
    assert.strictEqual(adminSelf.allowed, true, '6ca413f: an admin may approve their own request');

    const ownerless = assertStepAllowed('expenses', 'pending', 'cancelled', 'district_manager', { id: 'u2' }, { ownerId: '' });
    assert.strictEqual(ownerless.allowed, true, '6ca413f: an ownerless record may be cancelled');

    const ownerCancel = assertStepAllowed('leaves', 'pending', 'cancelled', 'medical_rep', { id: 'u3' }, { ownerId: 'u3' });
    assert.strictEqual(ownerCancel.allowed, true, 'the requester can still cancel their own pending request');

    const otherCancel = assertStepAllowed('leaves', 'pending', 'cancelled', 'medical_rep', { id: 'u3' }, { ownerId: 'u4' });
    assert.strictEqual(otherCancel.allowed, false, 'and nobody else can');

    // The chain itself is untouched: a DM decides pending_dm, and only for its own step.
    assert.strictEqual(assertStepAllowed('expenses', 'pending_dm', 'pending_lm', 'district_manager', { id: 'u5' }, { ownerId: 'u6' }).allowed, true);
    // Step-skipping is allowed today, and it was allowed at 6ca413f too: this branch did
    // not touch the step map. The approval-workflow PR is where that gets closed, so the
    // flag deliberately leaves it alone rather than half-fixing it here.
    assert.strictEqual(assertStepAllowed('expenses', 'pending_dm', 'approved', 'district_manager', { id: 'u5' }, { ownerId: 'u6' }).allowed, true, 'step-skipping is unchanged from 6ca413f');
    assert.strictEqual(assertStepAllowed('services', 'pending_pm', 'pending_bu', 'product_manager', { id: 'u7' }, { ownerId: 'u8' }).allowed, true);
  }
  console.log('ok 2 - with the flag off the transition rules are 6ca413f');

  // -------------------------------------------------------------------------
  // 3. And with the flag on, the two stricter rules apply (what the PR will ship).
  // -------------------------------------------------------------------------
  {
    setFlag('true');
    assert.strictEqual(assertStepAllowed('expenses', 'pending_dm', 'approved', 'admin', { id: 'u1' }, { ownerId: 'u1' }).allowed, false, 'L4 when the flag is on');
    assert.strictEqual(assertStepAllowed('expenses', 'pending', 'cancelled', 'district_manager', { id: 'u2' }, { ownerId: '' }).allowed, false, 'L5 when the flag is on');
    setFlag(null);
  }
  console.log('ok 3 - the flag is what switches L4 and L5, and nothing else');

  // -------------------------------------------------------------------------
  // 4. Initial status and chain, for the three types, against the 6ca413f table.
  //    The same answers must come back with the flag either way: the flag does not
  //    reach the chain.
  // -------------------------------------------------------------------------
  {
    const cases = [
      // expenses: dm -> lm -> hr, no auto-approval
      { wf: 'expenses', role: 'medical_rep', amount: 500, chain: ['dm', 'lm', 'hr'], status: 'pending_dm' },
      // services (marketing): pm -> bu
      { wf: 'marketingServices', role: 'medical_rep', amount: 0, chain: ['pm', 'bu'], status: 'pending_pm' },
      // leaves: dm -> lm -> hr
      { wf: 'leaves', role: 'medical_rep', amount: 0, chain: ['dm', 'lm', 'hr'], status: 'pending_dm' },
      // a role at the top of a chain is skipped by the smart-skip rule
      { wf: 'expenses', role: 'district_manager', amount: 500, chain: ['lm', 'hr'], status: 'pending_lm' }
    ];
    for (const flagValue of [null, 'true']) {
      setFlag(flagValue);
      for (const c of cases) {
        const result = resolveInitialWorkflowState(c.wf, c.role, c.amount, DEFAULTS);
        assert.strictEqual(
          JSON.stringify(result.chain),
          JSON.stringify(c.chain),
          `${c.wf} for ${c.role} (flag ${flagValue || 'off'}): chain ${JSON.stringify(result.chain)}`
        );
        assert.strictEqual(result.initialStatus, c.status, `${c.wf} for ${c.role} (flag ${flagValue || 'off'}): status ${result.status}`);
      }
    }
    setFlag(null);
  }
  console.log('ok 4 - the chain and the initial status are the same with the flag on or off');

  // -------------------------------------------------------------------------
  // 5. The auto-approval rule: an empty stored chain still auto-approves, which is the
  //    6ca413f behaviour. The flag does not change it; the approval PR will.
  // -------------------------------------------------------------------------
  {
    setFlag(null);
    const everyStepOff = { approvalWorkflows: { expenses: { requireDM: false, requireLM: false, requireHR: false } } };
    const result = resolveInitialWorkflowState('expenses', 'medical_rep', 100, { ...DEFAULTS, ...everyStepOff });
    assert.strictEqual(JSON.stringify(result.chain), JSON.stringify([]), 'an empty chain stays empty');
    assert.strictEqual(result.initialStatus, 'approved', 'and the request is auto-approved, as at 6ca413f');
  }
  console.log('ok 5 - an empty stored chain still auto-approves, unchanged by the flag');

  console.log('\nAll approval-chain flag tests passed.');
})().catch((err) => {
  console.error('FAIL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
