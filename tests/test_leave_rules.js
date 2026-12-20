'use strict';
const assert = require('assert');
const {
  computeLeaveDays,
  computeLeaveBalance,
  resolveLeaveDecisionStage
} = require('../backend/src/utils/leaveBalance');

console.log('=== Fix 15: Leave Computed Days, Derived Balance & Ordered Rejection Tests ===');

// 1. Friday to Monday full -> 2 working days (2026-06-05 Friday to 2026-06-08 Monday)
assert.strictEqual(computeLeaveDays('2026-06-05', '2026-06-08', 'full'), 2);

// 2. Ten-working-day range (2026-06-01 Monday to 2026-06-12 Friday) -> 10 days regardless of client-sent 0.5
assert.strictEqual(computeLeaveDays('2026-06-01', '2026-06-12', 'full'), 10);

// 3. Single half day -> 0.5
assert.strictEqual(computeLeaveDays('2026-06-03', '2026-06-03', 'half'), 0.5);

// 4. Ordered rejection: LM rejecting while DM stage is still pending -> 400
const approvalsWithPendingDm = {
  dm: { status: 'pending' },
  lm: { status: 'pending' },
  hr: { status: 'pending' }
};
const lmEarlyReject = resolveLeaveDecisionStage(approvalsWithPendingDm, 'line_manager');
assert.strictEqual(lmEarlyReject.ok, false);
assert.strictEqual(lmEarlyReject.status, 400);

// 5. DM rejecting a pending DM stage -> allowed (200)
const dmValidReject = resolveLeaveDecisionStage(approvalsWithPendingDm, 'district_manager');
assert.strictEqual(dmValidReject.ok, true);
assert.strictEqual(dmValidReject.stageKey, 'dm');

// 6. LM rejecting after DM approved -> allowed
const approvalsAfterDm = {
  dm: { status: 'approved' },
  lm: { status: 'pending' },
  hr: { status: 'pending' }
};
const lmValidReject = resolveLeaveDecisionStage(approvalsAfterDm, 'line_manager');
assert.strictEqual(lmValidReject.ok, true);
assert.strictEqual(lmValidReject.stageKey, 'lm');

// 7. computeLeaveBalance({ annual: 21 }, [5 approved days], 2026) -> { annual: 16 }
const bal = computeLeaveBalance(
  { annual: 21, sick: 7 },
  [
    { type: 'annual', days: 3, startDate: '2026-04-10', status: 'approved' },
    { type: 'annual', days: 2, startDate: '2026-09-02', status: 'approved' },
    { type: 'annual', days: 4, startDate: '2025-11-01', status: 'approved' }, // previous year ignored
    { type: 'annual', days: 2, startDate: '2026-10-01', status: 'pending' }   // pending ignored
  ],
  2026
);
assert.strictEqual(bal.annual, 16);
assert.strictEqual(bal.sick, 7);

console.log('test_leave_rules.js PASSED');
