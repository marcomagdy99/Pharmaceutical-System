'use strict';
const assert = require('assert');
const {
  scopeMasterPayload,
  mergeScopedMasterPayload
} = require('../backend/src/utils/masterScope');

console.log('=== Fix 7: Master Read Scoping & Write Merge Tests ===');

const basePayload = {
  users: [
    { id: 'u_admin', name: 'Admin', role: 'admin', phone: '0100000001', leaveBalance: { annual: 30 } },
    { id: 'u_dm1', name: 'DM One', role: 'district_manager', lineId: 'L1', phone: '0100000002', leaveBalance: { annual: 21 } },
    { id: 'u_rep1', name: 'Rep One', role: 'medical_rep', managerId: 'u_dm1', lineId: 'L1', phone: '0100000003', leaveBalance: { annual: 21 } },
    { id: 'u_rep2', name: 'Rep Two', role: 'medical_rep', managerId: 'u_dm2', lineId: 'L2', phone: '0100000004', leaveBalance: { annual: 18 } }
  ],
  expenses: [
    { id: 'e1', requesterId: 'u_rep1', lineId: 'L1', amount: 250, status: 'pending_dm' },
    { id: 'e2', requesterId: 'u_rep2', lineId: 'L2', amount: 400, status: 'pending_dm' }
  ],
  services: [
    { id: 's1', requesterId: 'u_rep1', lineId: 'L1', cost: 1500, status: 'pending_dm' },
    { id: 's2', requesterId: 'u_rep2', lineId: 'L2', cost: 2200, status: 'approved' }
  ],
  leaves: [
    { id: 'lv1', userId: 'u_rep1', lineId: 'L1', days: 2, reason: 'Medical', status: 'pending' },
    { id: 'lv2', userId: 'u_rep2', lineId: 'L2', days: 3, reason: 'Private', status: 'approved' }
  ],
  visits: [
    { id: 'v1', repId: 'u_rep1', lineId: 'L1', doctorId: 'd1', status: 'completed' },
    { id: 'v2', repId: 'u_rep2', lineId: 'L2', doctorId: 'd2', status: 'planned' }
  ],
  doctors: [{ id: 'd1', name: 'Dr. One' }, { id: 'd2', name: 'Dr. Two' }],
  productLines: [{ id: 'L1', name: 'Line 1' }, { id: 'L2', name: 'Line 2' }],
  salesBudgets: { L1: { totalBudget: 100000 }, L2: { totalBudget: 200000 } },
  companySettings: { companyName: 'PharmaCRM' }
};

// 1. Rep read: only own claims, no colleague phone or leaveBalance
const repActor = { id: 'u_rep1', role: 'medical_rep' };
const repCtx = { subordinateIds: [], lineIds: ['L1'] };
const repView = scopeMasterPayload(basePayload, repActor, 'medical_rep', repCtx);

assert.deepStrictEqual(repView.expenses.map((x) => x.id), ['e1']);
assert.deepStrictEqual(repView.services.map((x) => x.id), ['s1']);
assert.deepStrictEqual(repView.leaves.map((x) => x.id), ['lv1']);
assert.deepStrictEqual(repView.visits.map((x) => x.id), ['v1']);
assert.deepStrictEqual(repView.doctors.map((d) => d.id), ['d1'], 'Directory is scoped: only the referenced/own doctor reaches the rep');

const repSelfEntry = repView.users.find((u) => u.id === 'u_rep1');
const repColleagueEntry = repView.users.find((u) => u.id === 'u_rep2');
assert.strictEqual(repSelfEntry.phone, '0100000003');
assert.deepStrictEqual(repSelfEntry.leaveBalance, { annual: 21 });
assert.strictEqual(repColleagueEntry.phone, undefined, 'Colleague phone must be stripped');
assert.strictEqual(repColleagueEntry.leaveBalance, undefined, 'Colleague leaveBalance must be stripped');
assert.strictEqual(repColleagueEntry.name, 'Rep Two', 'Colleague directory fields stay present');

// 2. Manager read: subtree only
const dmActor = { id: 'u_dm1', role: 'district_manager' };
const dmCtx = { subordinateIds: ['u_rep1'], lineIds: ['L1'] };
const dmView = scopeMasterPayload(basePayload, dmActor, 'district_manager', dmCtx);
assert.deepStrictEqual(dmView.expenses.map((x) => x.id), ['e1']);
assert.strictEqual(dmView.users.find((u) => u.id === 'u_rep1').phone, '0100000003', 'Subordinate phone visible to DM');
assert.strictEqual(dmView.users.find((u) => u.id === 'u_rep2').phone, undefined, 'Other team phone hidden from DM');

// 3. Admin read: unchanged
const adminView = scopeMasterPayload(basePayload, { id: 'u_admin', role: 'admin' }, 'admin', {});
assert.strictEqual(adminView.expenses.length, 2);
assert.strictEqual(adminView.users.find((u) => u.id === 'u_rep2').phone, '0100000004');

// 4. Write merge: rep edits own expense, adds new one, omits colleague's expense -> colleague preserved
const repIncoming = {
  ...repView,
  expenses: [
    { id: 'e1', requesterId: 'u_rep1', lineId: 'L1', amount: 300, status: 'pending_dm' },
    { id: 'e3', requesterId: 'u_rep1', lineId: 'L1', amount: 120, status: 'pending_dm' }
  ]
};
const merged = mergeScopedMasterPayload(basePayload, repIncoming, repActor, 'medical_rep', repCtx);
assert.strictEqual(merged.expenses.length, 3);
assert.strictEqual(merged.expenses.find((e) => e.id === 'e1').amount, 300, 'Own edit applied');
assert.strictEqual(merged.expenses.find((e) => e.id === 'e2').amount, 400, 'Colleague expense preserved');
assert.strictEqual(merged.expenses.find((e) => e.id === 'e3').amount, 120, 'New record appended');
assert.strictEqual(merged.users.find((u) => u.id === 'u_rep2').phone, '0100000004', 'Colleague stripped PII restored on merge');

// 5. Write merge: omitting a whole collection key must not delete it (C1)
const baseWithGps = { ...basePayload, gpsRequests: [{ id: 'g1', userId: 'u_rep2' }], workflowNotifications: [{ id: 'n1', userId: 'u_rep2' }] };
const omitIncoming = { users: basePayload.users };
const omitMerged = mergeScopedMasterPayload(baseWithGps, omitIncoming, repActor, 'medical_rep', repCtx);
assert.deepStrictEqual(omitMerged.gpsRequests, [{ id: 'g1', userId: 'u_rep2' }], 'Omitted gpsRequests preserved');
assert.deepStrictEqual(omitMerged.workflowNotifications, [{ id: 'n1', userId: 'u_rep2' }], 'Omitted workflowNotifications preserved');
assert.strictEqual(omitMerged.expenses.length, 2, 'Omitted expenses preserved');

// 6. Sensitive keys scoped on read: budgets by line, targets hidden, quiz answers stripped
const sensitiveBase = {
  ...basePayload,
  salesTargets: { L1: 100 },
  monthlyTargets: { '2026-12': 50 },
  quizzes: [{ id: 'q1', title: 'Quiz', questions: [{ text: 'Q?', correctAnswer: 'A', options: ['A', 'B'] }] }]
};
const repSensitive = scopeMasterPayload(sensitiveBase, repActor, 'medical_rep', repCtx);
assert.deepStrictEqual(Object.keys(repSensitive.salesBudgets), ['L1'], 'Rep sees only own line budget');
assert.strictEqual(repSensitive.salesTargets, undefined, 'Targets hidden from rep');
assert.strictEqual(repSensitive.monthlyTargets, undefined, 'Monthly targets hidden from rep');
assert.strictEqual(repSensitive.quizzes[0].questions[0].correctAnswer, undefined, 'Quiz answers stripped for rep');
assert.strictEqual(repSensitive.quizzes[0].questions[0].text, 'Q?', 'Quiz question kept');

console.log('test_master_scope.js PASSED');
