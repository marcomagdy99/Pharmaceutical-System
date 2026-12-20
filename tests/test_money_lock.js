'use strict';
const assert = require('assert');
const { hasFirstDecision, restoreLockedMoneyFields } = require('../backend/src/utils/moneyLock');

// (a) pending_lm with 2 history entries ([submitted, approved]): owner sends cost: 50000 -> restored to 5000
const prevAfterDm = {
  id: 'srv_1',
  requesterId: 'rep_1',
  status: 'pending_lm',
  cost: 5000,
  lineId: 'line_1',
  history: [{ action: 'submitted' }, { action: 'pending_lm', by: 'dm_1' }]
};
assert.strictEqual(hasFirstDecision(prevAfterDm), true);
const incomingOwnerTamper = { ...prevAfterDm, cost: 50000 };
restoreLockedMoneyFields(prevAfterDm, incomingOwnerTamper, 'medical_rep', 'rep_1');
assert.strictEqual(incomingOwnerTamper.cost, 5000);

// (b) pending_dm with 1 history entry ([submitted]): owner edits amount before any decision -> kept
const prevFresh = {
  id: 'exp_1',
  requesterId: 'rep_1',
  status: 'pending_dm',
  amount: 300,
  lineId: 'line_1',
  history: [{ action: 'submitted' }]
};
assert.strictEqual(hasFirstDecision(prevFresh), false);
const incomingFreshEdit = { ...prevFresh, amount: 450 };
restoreLockedMoneyFields(prevFresh, incomingFreshEdit, 'medical_rep', 'rep_1');
assert.strictEqual(incomingFreshEdit.amount, 450);

// (c) pending_lm with 2 history entries: LM approves AND tries to send cost: 50000 -> cost restored, approval status kept
const incomingLmApproveTamper = {
  ...prevAfterDm,
  status: 'approved',
  cost: 50000
};
restoreLockedMoneyFields(prevAfterDm, incomingLmApproveTamper, 'line_manager', 'lm_1');
assert.strictEqual(incomingLmApproveTamper.cost, 5000);
assert.strictEqual(incomingLmApproveTamper.status, 'approved');

console.log('PASS: test_money_lock');
