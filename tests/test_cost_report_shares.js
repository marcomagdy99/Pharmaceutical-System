'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Fix 11: Accounts Costing Report Per-Share Ledger Tests ===');

function runCostingWithServices(services) {
  const adminUser = { id: 'u_admin', name: 'Admin', role: 'admin' };
  const users = [
    adminUser,
    { id: 'u_rep1', name: 'Rep 1', role: 'medical_rep', lineId: 'L1', areaId: 'A1' },
    { id: 'u_rep2', name: 'Rep 2', role: 'medical_rep', lineId: 'L2', areaId: 'A2' }
  ];
  const doctors = [
    { id: 'doc1', name: 'Dr. Cardio', specialty: 'Cardiology', class: 'A', areaId: 'A1', lineId: 'L1', repId: 'u_rep1' }
  ];
  const areas = [
    { id: 'A1', name: 'Cairo East', lineId: 'L1', repId: 'u_rep1' },
    { id: 'A2', name: 'Cairo West', lineId: 'L2', repId: 'u_rep2' }
  ];
  const productLines = [{ id: 'L1', name: 'Line 1' }, { id: 'L2', name: 'Line 2' }];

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
    MASTER_DATA: { users, doctors, hospitals: [], areas, productLines, services },
    checkAuth: () => adminUser,
    requireAuth: () => adminUser,
    store: {
      users: { getAll: () => users },
      doctors: { getAll: () => doctors },
      hospitals: { getAll: () => [] },
      areas: { getAll: () => areas },
      productLines: { getAll: () => productLines },
      services: { getAll: () => services },
      activities: { getAllForUser: () => ({}) }
    }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../js/activities-core.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../js/accounts-costing-report.js'), 'utf8'), sandbox);
  sandbox.renderAccountsCostingReport();
  return sandbox.CostingState.currentRows.reduce((sum, r) => sum + (Number(r.grandTotal) || 0), 0);
}

// Case 1: Share A approved at 10,000 and Share B rejected (parent approved after Fix 10) -> total 10,000
const totalCase1 = runCostingWithServices([
  {
    id: 'srv_1',
    targetId: 'doc1',
    targetType: 'doctor',
    targetName: 'Dr. Cardio',
    category: 'Workshop',
    date: '2026-06-15',
    department: 'sales',
    isShared: true,
    cost: 15000,
    status: 'approved',
    shares: [
      { id: 'shA', lineId: 'L1', areaId: 'A1', repId: 'u_rep1', shareAmount: 10000, status: 'approved' },
      { id: 'shB', lineId: 'L2', areaId: 'A2', repId: 'u_rep2', shareAmount: 5000, status: 'rejected' }
    ]
  }
]);
assert.strictEqual(totalCase1, 10000, 'Approved share (10,000) must count when sibling share is rejected');

// Case 2: Share A approved at 10,000 and Share B pending (parent pending_dm / pending_shared) -> total 10,000
const totalCase2 = runCostingWithServices([
  {
    id: 'srv_2',
    targetId: 'doc1',
    targetType: 'doctor',
    targetName: 'Dr. Cardio',
    category: 'Workshop',
    date: '2026-06-16',
    department: 'sales',
    isShared: true,
    cost: 15000,
    status: 'pending_dm',
    shares: [
      { id: 'shA', lineId: 'L1', areaId: 'A1', repId: 'u_rep1', shareAmount: 10000, status: 'approved' },
      { id: 'shB', lineId: 'L2', areaId: 'A2', repId: 'u_rep2', shareAmount: 5000, status: 'pending_dm' }
    ]
  }
]);
assert.strictEqual(totalCase2, 10000, 'Approved share (10,000) must count while sibling share is still pending');

// Case 3: Both shares rejected -> total 0
const totalCase3 = runCostingWithServices([
  {
    id: 'srv_3',
    targetId: 'doc1',
    targetType: 'doctor',
    targetName: 'Dr. Cardio',
    category: 'Workshop',
    date: '2026-06-17',
    department: 'sales',
    isShared: true,
    cost: 15000,
    status: 'rejected',
    shares: [
      { id: 'shA', lineId: 'L1', areaId: 'A1', repId: 'u_rep1', shareAmount: 10000, status: 'rejected' },
      { id: 'shB', lineId: 'L2', areaId: 'A2', repId: 'u_rep2', shareAmount: 5000, status: 'rejected' }
    ]
  }
]);
assert.strictEqual(totalCase3, 0, 'Both shares rejected -> total 0');

console.log('test_cost_report_shares.js PASSED');
