'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {
  deriveSharedServiceStatus,
  deriveSharedServiceNextApprover
} = require('../backend/src/utils/sharedServiceStatus');

console.log('=== Fix 10: Scoped Shared Service Rejection Tests ===');

// 1. Backend shared helper tests
assert.strictEqual(
  deriveSharedServiceStatus([
    { id: 'shA', status: 'approved', lineId: 'L1', shareAmount: 10000 },
    { id: 'shB', status: 'rejected', lineId: 'L2', shareAmount: 5000 }
  ]),
  'approved',
  'One approved + one rejected (none pending) -> parent approved'
);

assert.strictEqual(
  deriveSharedServiceStatus([
    { id: 'shA', status: 'rejected', lineId: 'L1', shareAmount: 10000 },
    { id: 'shB', status: 'rejected', lineId: 'L2', shareAmount: 5000 }
  ]),
  'rejected',
  'All rejected -> parent rejected'
);

assert.strictEqual(
  deriveSharedServiceStatus([
    { id: 'shA', status: 'pending_bu', lineId: 'L1', shareAmount: 10000 },
    { id: 'shB', status: 'pending_dm', lineId: 'L2', dmId: 'u_dm2', shareAmount: 5000 }
  ]),
  'pending_dm',
  'Earliest pending status wins (pending_dm before pending_bu)'
);

assert.strictEqual(
  deriveSharedServiceNextApprover(
    [
      { id: 'shA', status: 'approved', lineId: 'L1' },
      { id: 'shB', status: 'pending_lm', lineId: 'L2', lmId: 'u_lm2' }
    ],
    'pending_lm'
  ),
  'u_lm2'
);

// 2. End-to-end client execution through ActivitiesCore + ActivitiesDecisions
const users = [
  { id: 'u_rep1', name: 'Rep 1', role: 'medical_rep', lineId: 'L1', managerId: 'u_dm1' },
  { id: 'u_dm1', name: 'DM 1', role: 'district_manager', lineId: 'L1', managerId: 'u_lm1' },
  { id: 'u_lm1', name: 'LM 1', role: 'line_manager', lineId: 'L1' },
  { id: 'u_rep2', name: 'Rep 2', role: 'medical_rep', lineId: 'L2', managerId: 'u_dm2' },
  { id: 'u_dm2', name: 'DM 2', role: 'district_manager', lineId: 'L2', managerId: 'u_lm2' },
  { id: 'u_lm2', name: 'LM 2', role: 'line_manager', lineId: 'L2' }
];

let activeUser = users.find((u) => u.id === 'u_dm2');
const servicesStore = [
  {
    id: 'srv_shared_1',
    title: 'Cardio Joint Workshop',
    requesterId: 'u_rep1',
    department: 'sales',
    isShared: true,
    cost: 15000,
    status: 'pending_dm',
    shares: [
      { id: 'sh_L1', lineId: 'L1', repId: 'u_rep1', dmId: 'u_dm1', lmId: 'u_lm1', sharePercent: 60, shareAmount: 9000, status: 'approved', nextApproverId: null },
      { id: 'sh_L2', lineId: 'L2', repId: 'u_rep2', dmId: 'u_dm2', lmId: 'u_lm2', sharePercent: 40, shareAmount: 6000, status: 'pending_dm', nextApproverId: 'u_dm2' }
    ],
    history: [{ action: 'submitted', at: '2026-12-01T10:00:00Z', by: 'u_rep1' }]
  }
];

const elements = {
  decisionModal: { style: {}, classList: { add() {}, remove() {} } },
  decisionModalTitle: { textContent: '' },
  decisionModalMessage: { textContent: '' },
  decisionCommentInput: { value: 'Out of Q4 territory budget', style: {}, focus() {} },
  decisionCommentLabel: { style: {} },
  decisionConfirmBtn: { textContent: '', className: '', disabled: false }
};

const sandbox = {
  console,
  Date,
  Math,
  JSON,
  Set,
  Map,
  Array,
  Object,
  String,
  Number,
  Boolean,
  Promise,
  setTimeout,
  clearTimeout,
  localStorage: {
    _d: {},
    getItem(k) { return this._d[k] || null; },
    setItem(k, v) { this._d[k] = String(v); },
    removeItem(k) { delete this._d[k]; }
  },
  document: {
    documentElement: { lang: 'en' },
    getElementById(id) { return elements[id] || null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {}
  },
  MASTER_DATA: {
    users,
    productLines: [{ id: 'L1', name: 'Line 1' }, { id: 'L2', name: 'Line 2' }],
    areas: [],
    services: servicesStore
  },
  requireAuth: () => activeUser,
  checkAuth: () => activeUser,
  canApproveFor: () => true,
  store: {
    users: { getAll: () => users },
    productLines: { getAll: () => [{ id: 'L1', name: 'Line 1' }, { id: 'L2', name: 'Line 2' }] },
    services: {
      getAll: () => servicesStore,
      getById: (id) => servicesStore.find((s) => s.id === id) || null,
      update: (id, updated) => {
        const i = servicesStore.findIndex((s) => s.id === id);
        if (i !== -1) servicesStore[i] = updated;
        return updated;
      },
      add: (obj) => { servicesStore.push(obj); return obj; }
    }
  }
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../js/activities-core.js'), 'utf8'), sandbox);
vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../js/activities-decisions.js'), 'utf8'), sandbox);

// DM of Line 2 rejects their share (sh_L2) while sh_L1 is already approved
sandbox.ActivitiesCore._state.currentUser = activeUser;
sandbox.ActivitiesDecisions.openDecisionModal('service', 'srv_shared_1', 'reject');
elements.decisionCommentInput.value = 'Line 2 declined participation';
sandbox.ActivitiesDecisions.executeDecisionConfirm();

const updated = servicesStore[0];
assert.strictEqual(updated.shares[0].status, 'approved', 'Line 1 approved share must stay approved');
assert.strictEqual(updated.shares[0].shareAmount, 9000, 'Line 1 share amount must remain intact');
assert.strictEqual(updated.shares[1].status, 'rejected', 'Line 2 share in DM2 scope is rejected');
assert.strictEqual(updated.shares[1].nextApproverId, null);
assert.strictEqual(updated.status, 'approved', 'Parent becomes approved because remaining non-rejected share is approved');
assert.strictEqual(JSON.stringify(updated.history[updated.history.length - 1].shareIds), JSON.stringify(['sh_L2']), 'History records rejected shareIds');

// All-pending case where every share ends up rejected -> parent rejected
servicesStore.push({
  id: 'srv_shared_2',
  title: 'Single-DM Two Areas Split',
  requesterId: 'u_rep2',
  department: 'sales',
  isShared: true,
  cost: 4000,
  status: 'pending_dm',
  shares: [
    { id: 'sh_2a', lineId: 'L2', repId: 'u_rep2', dmId: 'u_dm2', lmId: 'u_lm2', sharePercent: 50, shareAmount: 2000, status: 'pending_dm', nextApproverId: 'u_dm2' },
    { id: 'sh_2b', lineId: 'L2', repId: 'u_rep2', dmId: 'u_dm2', lmId: 'u_lm2', sharePercent: 50, shareAmount: 2000, status: 'pending_dm', nextApproverId: 'u_dm2' }
  ],
  history: [{ action: 'submitted', at: '2026-12-01T10:00:00Z', by: 'u_rep2' }]
});
sandbox.ActivitiesDecisions.openDecisionModal('service', 'srv_shared_2', 'reject');
elements.decisionCommentInput.value = 'Both shares declined';
sandbox.ActivitiesDecisions.executeDecisionConfirm();
assert.strictEqual(servicesStore[1].status, 'rejected', 'Parent is rejected when every share is rejected');

console.log('test_shared_reject.js PASSED');
