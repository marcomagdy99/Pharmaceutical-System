'use strict';
const assert = require('assert');
const { mergeBudgetWrites } = require('../backend/src/utils/budgetGuards');

const base = {
  line_1: {
    totalBudget: 100000,
    lmAllocations: { lm_1: 60000, lm_2: 40000 },
    dmAllocations: { dm_1: 30000, dm_other: 20000 },
    repAllocations: { rep_1: 15000, rep_other: 10000 }
  },
  line_2: {
    totalBudget: 50000,
    lmAllocations: { lm_b: 50000 },
    dmAllocations: { dm_b: 25000 },
    repAllocations: { rep_b: 12000 }
  }
};

// 1. Rep payload modifying salesBudgets -> equals base
const repEdited = JSON.parse(JSON.stringify(base));
repEdited.line_1.totalBudget = 999999;
repEdited.line_1.repAllocations.rep_1 = 999999;
assert.deepStrictEqual(
  mergeBudgetWrites(base, repEdited, { id: 'rep_1' }, 'medical_rep', new Set(['line_1']), []),
  base
);

// 2. LM editing subordinate DM on own line -> applied; editing other LM's DM or other line -> base
const lmIncoming = {
  line_1: {
    totalBudget: 999999,
    lmAllocations: { lm_1: 999999 },
    dmAllocations: { dm_1: '35000', dm_other: 99999 },
    repAllocations: { rep_1: 99999 },
    extraInjectedKey: 'ignored'
  },
  line_2: {
    totalBudget: 1,
    lmAllocations: {},
    dmAllocations: { dm_b: 1 },
    repAllocations: {}
  }
};
const lmMerged = mergeBudgetWrites(
  base,
  lmIncoming,
  { id: 'lm_1', subordinateIds: ['dm_1', 'rep_1'] },
  'line_manager',
  new Set(['line_1'])
);
assert.strictEqual(lmMerged.line_1.totalBudget, 100000);
assert.strictEqual(lmMerged.line_1.lmAllocations.lm_1, 60000);
assert.strictEqual(lmMerged.line_1.dmAllocations.dm_1, 35000);
assert.strictEqual(lmMerged.line_1.dmAllocations.dm_other, 20000);
assert.strictEqual(lmMerged.line_1.repAllocations.rep_1, 15000);
assert.strictEqual('extraInjectedKey' in lmMerged.line_1, false);
assert.deepStrictEqual(lmMerged.line_2, base.line_2);

// 3. DM editing own rep -> applied; rep outside subtree -> base; invalid values -> base
const dmIncoming = {
  line_1: {
    dmAllocations: { dm_1: 88888 },
    repAllocations: { rep_1: '5000', rep_other: 77777 }
  }
};
const dmMerged = mergeBudgetWrites(
  base,
  dmIncoming,
  { id: 'dm_1', subordinateIds: ['rep_1'] },
  'district_manager',
  new Set(['line_1'])
);
assert.strictEqual(dmMerged.line_1.repAllocations.rep_1, 5000);
assert.strictEqual(dmMerged.line_1.repAllocations.rep_other, 10000);
assert.strictEqual(dmMerged.line_1.dmAllocations.dm_1, 30000);

// 4. Invalid numbers (-1, "abc", null) fall back to base
const badNumbers = {
  line_1: {
    totalBudget: -1,
    lmAllocations: { lm_1: 'abc', lm_2: null },
    dmAllocations: { dm_1: -50 },
    repAllocations: { rep_1: 'NaN' }
  }
};
const admSanitized = mergeBudgetWrites(base, badNumbers, { id: 'adm_1' }, 'admin', new Set(['line_1', 'line_2']));
assert.strictEqual(admSanitized.line_1.totalBudget, 100000);
assert.strictEqual(admSanitized.line_1.lmAllocations.lm_1, 60000);
assert.strictEqual(admSanitized.line_1.lmAllocations.lm_2, 40000);
assert.strictEqual(admSanitized.line_1.dmAllocations.dm_1, 30000);
assert.strictEqual(admSanitized.line_1.repAllocations.rep_1, 15000);

// 5. Admin valid edit -> applied
const admValid = JSON.parse(JSON.stringify(base));
admValid.line_2.totalBudget = 75000;
const admRes = mergeBudgetWrites(base, admValid, { id: 'adm_1' }, 'admin', new Set());
assert.strictEqual(admRes.line_2.totalBudget, 75000);

// 6. Absent salesBudgets -> base
assert.deepStrictEqual(mergeBudgetWrites(base, undefined, { id: 'bu_1' }, 'business_unit', new Set(['line_1'])), base);

// 7. Fix 7 (H3): Admin overlay keeps omitted lines intact & rejects negative/non-numeric values
const admPartial = {
  line_2: { totalBudget: 85000, lmAllocations: { lm_other: 40000 }, dmAllocations: {}, repAllocations: {} }
};
const admOverlay = mergeBudgetWrites(base, admPartial, { id: 'adm_1' }, 'admin', new Set());
assert.deepStrictEqual(admOverlay.line_1, base.line_1, 'Admin payload containing only line_2 must keep line_1 intact');
assert.strictEqual(admOverlay.line_2.totalBudget, 85000);

const admNeg = mergeBudgetWrites(base, { line_1: { totalBudget: -5 } }, { id: 'adm_1' }, 'admin', new Set());
assert.strictEqual(admNeg.line_1.totalBudget, 100000, 'Admin negative totalBudget must keep stored value');

const admNonNum = mergeBudgetWrites(base, { line_1: { totalBudget: 'not-a-number' } }, { id: 'adm_1' }, 'admin', new Set());
assert.strictEqual(admNonNum.line_1.totalBudget, 100000, 'Admin non-numeric totalBudget must keep stored value');

console.log('PASS: test_budget_guards');
