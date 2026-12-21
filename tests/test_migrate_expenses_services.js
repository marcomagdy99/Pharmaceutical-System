'use strict';
const assert = require('assert');
const { buildMigrationPlan } = require('../backend/scripts/migrate-expenses-services');

console.log('=== Phase 2 Step 2: Expenses & Services Migration Planner Tests ===');

const sampleBlob = {
  expenses: [
    { id: 'e1', requesterId: 'u_rep1', amount: 150.5, category: 'fuel', date: '2026-12-01', status: 'pending_pm' },
    { id: 'e_bad_amt', requesterId: 'u_rep1', amount: 0, category: 'fuel' },
    { id: 'e_no_owner', amount: 100 }
  ],
  requestExpenses: [
    // Duplicate e1 must be ignored; e2 must be included
    { id: 'e1', requesterId: 'u_rep1', amount: 999 },
    { id: 'e2', userId: 'u_rep2', amount: 80, type: 'hotel', createdAt: '2026-12-05T10:00:00Z' }
  ],
  services: [
    {
      id: 's1',
      requesterId: 'u_rep1',
      department: 'marketing',
      cost: 1000,
      date: '2026-12-10',
      isShared: true,
      shares: [
        { lineId: 'l1', repId: 'u_rep1', percentage: 60 },
        { id: 'sh_custom', lineId: 'l2', repId: 'u_rep2', percentage: 40, shareAmount: 400 }
      ]
    }
  ],
  requestServices: [
    { id: 's1', requesterId: 'u_rep1', cost: 5000 }
  ]
};

const plan = buildMigrationPlan(sampleBlob);
assert.strictEqual(plan.expenses.length, 2);
assert.strictEqual(plan.skippedExpenses, 2);
assert.strictEqual(plan.expenses[0].id, 'e1');
assert.strictEqual(plan.expenses[0].amount, 150.5);
assert.strictEqual(plan.expenses[0].status, 'pending_pm');
assert.strictEqual(plan.expenses[1].id, 'e2');
assert.strictEqual(plan.expenses[1].expense_date, '2026-12-05');

assert.strictEqual(plan.services.length, 1);
assert.strictEqual(plan.skippedServices, 0);
assert.strictEqual(plan.services[0].cost, 1000);
assert.strictEqual(plan.services[0].is_shared, true);

assert.strictEqual(plan.shares.length, 2);
assert.strictEqual(plan.shares[0].id, 's1_sh_0');
assert.strictEqual(plan.shares[0].share_amount, 600);
assert.strictEqual(plan.shares[1].id, 'sh_custom');
assert.strictEqual(plan.shares[1].share_amount, 400);

console.log('test_migrate_expenses_services.js PASSED');
