'use strict';

/**
 * Behaviour switches for the approval chain.
 *
 * APPROVAL_CHAIN_STRICT is OFF by default and must stay off until the approval-workflow
 * PR lands. Off means the server behaves exactly as 6ca413f did for expenses, services
 * and leaves: the same initial status, the same allowed transitions and the same
 * auto-approval. On means the two stricter transition rules from L4 and L5 apply.
 *
 * It is read from the environment on every call so a test can flip it per case.
 */
function isApprovalChainStrict() {
  return String(process.env.APPROVAL_CHAIN_STRICT || '').toLowerCase() === 'true';
}

module.exports = { isApprovalChainStrict };
