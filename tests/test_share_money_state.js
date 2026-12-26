'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Fix 19: Unified Share Money State (Budget & Costing Agreement) Tests ===');

const lmUser = { id: 'u_lm1', name: 'LM One', role: 'line_manager', lineId: 'L1' };
const dmUser = { id: 'u_dm1', name: 'DM One', email: 'dm1@test.com', employeeCode: 'DM01', role: 'district_manager', lineId: 'L1', managerId: 'u_lm1' };
const repA = { id: 'u_repA', name: 'Rep A', role: 'medical_rep', lineId: 'L1', areaId: 'A1', managerId: 'u_dm1', dmId: 'u_dm1' };
const repB = { id: 'u_repB', name: 'Rep B', role: 'medical_rep', lineId: 'L1', areaId: 'A2', managerId: 'u_dm1', dmId: 'u_dm1' };
const users = [lmUser, dmUser, repA, repB];
const doctors = [{ id: 'doc1', name: 'Dr. One', specialty: 'Cardio', class: 'A', areaId: 'A1', lineId: 'L1', repId: 'u_repA' }];
const areas = [
  { id: 'A1', name: 'Area 1', lineId: 'L1', repId: 'u_repA', dmId: 'u_dm1', lmId: 'u_lm1' },
  { id: 'A2', name: 'Area 2', lineId: 'L1', repId: 'u_repB', dmId: 'u_dm1', lmId: 'u_lm1' }
];
const productLines = [{ id: 'L1', name: 'Line 1' }];

const services = [
  {
    id: 'srv_mix',
    targetId: 'doc1',
    targetType: 'doctor',
    targetName: 'Dr. One',
    category: 'CME',
    date: '2026-07-10',
    department: 'sales',
    requesterId: 'u_repA',
    lineId: 'L1',
    isShared: true,
    cost: 15000,
    status: 'pending_lm',
    shares: [
      { id: 'sh1', lineId: 'L1', areaId: 'A1', repId: 'u_repA', dmId: 'u_dm1', lmId: 'u_lm1', shareAmount: 10000, status: 'approved' },
      { id: 'sh2', lineId: 'L1', areaId: 'A2', repId: 'u_repB', dmId: 'u_dm1', lmId: 'u_lm1', shareAmount: 5000, status: 'pending_lm' }
    ]
  }
];

const budgets = {
  L1: {
    totalBudget: 100000,
    lmAllocations: { u_lm1: 50000 },
    dmAllocations: { u_dm1: 20000 },
    repAllocations: { u_repA: 12000, u_repB: 8000 }
  }
};

const makeEl = (val = '') => ({
  value: val,
  innerHTML: '',
  textContent: '',
  style: {},
  dataset: {},
  options: [],
  classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  addEventListener() {},
  setAttribute() {}
});

const domMap = {
  lmDistributionSection: makeEl(),
  lmDmAllocationTableBody: makeEl(),
  accountsCostingDateFrom: makeEl('2026-01-01'),
  accountsCostingDateTo: makeEl('2026-12-31'),
  accountsCostingLineFilter: makeEl('all'),
  accountsCostingLmFilter: makeEl('all'),
  accountsCostingDmFilter: makeEl('all'),
  accountsCostingRepFilter: makeEl('all'),
  accountsCostingAreaFilter: makeEl('all'),
  accountsCostingSpecialtyFilter: makeEl('all'),
  accountsCostingClassFilter: makeEl('all'),
  accountsCostingCategoryFilter: makeEl('all'),
  accountsCostingSearchInput: makeEl('')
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
  RegExp,
  isNaN,
  isFinite,
  parseFloat,
  parseInt,
  localStorage: {
    _d: {},
    getItem(k) { return this._d[k] || null; },
    setItem(k, v) { this._d[k] = String(v); },
    removeItem(k) { delete this._d[k]; }
  },
  document: {
    documentElement: { lang: 'en' },
    getElementById(id) { return domMap[id] || null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {}
  },
  MASTER_DATA: { users, doctors, hospitals: [], areas, productLines, services, salesBudgets: budgets },
  checkAuth: () => lmUser,
  requireAuth: () => lmUser,
  store: {
    users: { getAll: () => users },
    doctors: { getAll: () => doctors },
    hospitals: { getAll: () => [] },
    areas: { getAll: () => areas },
    productLines: { getAll: () => productLines },
    services: { getAll: () => services },
    budgets: { getAll: () => budgets },
    activities: { getAllForUser: () => ({}) }
  }
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../js/activities-core.js'), 'utf8'), sandbox);
vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../js/activities-tab-services.js'), 'utf8'), sandbox);
vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../js/activities-tab-budget.js'), 'utf8'), sandbox);
vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../js/accounts-costing-report.js'), 'utf8'), sandbox);

const Core = sandbox.ActivitiesCore;

// 1. Matrix of share status against parent status
const parentStatuses = ['pending_dm', 'pending_shared', 'approved', 'rejected', 'cancelled'];
const shareStatuses = ['pending_dm', 'pending_lm', 'approved', 'accepted', 'rejected', 'cancelled'];

for (const pSt of parentStatuses) {
  for (const shSt of shareStatuses) {
    const actual = Core.getShareMoneyState({ status: pSt }, { status: shSt });
    let expected;
    if (pSt === 'rejected' || pSt === 'cancelled' || shSt === 'rejected' || shSt === 'cancelled') {
      expected = 'excluded';
    } else if (shSt === 'approved' || shSt === 'accepted') {
      expected = 'approved';
    } else {
      expected = 'pending';
    }
    assert.strictEqual(actual, expected, `Matrix (${pSt}, ${shSt}) expected ${expected}, got ${actual}`);
  }
}

// 2. Fixture with one approved share at 10,000 and one pending share at 5,000:
// utilized = 10,000, committed = 15,000, costing ledger = 10,000
sandbox.ActivitiesBudget.renderLmDistributionSection('L1', lmUser);
const dmTableHtml = domMap.lmDmAllocationTableBody.innerHTML;
assert.ok(dmTableHtml.includes('Used:</small> 10,000 EGP'), `Expected Used: 10,000 EGP in DM row, got: ${dmTableHtml}`);
assert.ok(dmTableHtml.includes('Committed:</small> 15,000 EGP'), `Expected Committed: 15,000 EGP in DM row, got: ${dmTableHtml}`);

const dmMetrics = sandbox.ActivitiesServices.getBudgetMetricsForUser('L1', dmUser);
assert.strictEqual(dmMetrics.utilized, 10000, 'DM utilized metric must equal 10,000');
assert.strictEqual(dmMetrics.pending, 5000, 'DM pending metric must equal 5,000');
assert.strictEqual(dmMetrics.utilized + dmMetrics.pending, 15000, 'DM committed (utilized + pending) must equal 15,000');

sandbox.renderAccountsCostingReport();
const ledgerTotal = sandbox.CostingState.currentRows.reduce((s, r) => s + (Number(r.grandTotal) || 0), 0);
assert.strictEqual(ledgerTotal, 10000, 'Costing ledger must equal 10,000');

console.log('test_share_money_state.js PASSED');
