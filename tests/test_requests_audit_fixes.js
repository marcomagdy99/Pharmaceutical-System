'use strict';
const assert = require('assert');
const { resolveInitialWorkflowState } = require('../backend/src/utils/policyEngine');
const { scopeMasterPayload } = require('../backend/src/utils/masterScope');
const { chainFor } = require('../backend/src/utils/workflowStatuses');

// Commercial services must read approvalWorkflows.commercialServices even when
// callers pass the collection key 'services' (admin Settings were ignored).
const policies = { approvalWorkflows: { commercialServices: { requireDm: false, requireLm: true, requireBu: false } } };
const wf = resolveInitialWorkflowState('services', 'medical_rep', 100, policies);
assert.deepStrictEqual(wf.chain, ['lm'], 'commercial chain from Settings, DM/BU off');
assert.strictEqual(wf.initialStatus, 'pending_lm');
assert.deepStrictEqual(chainFor('commercialServices'), ['pending_dm', 'pending_lm', 'pending_bu']);

// Legacy requestExpenses/requestServices must be scoped like expenses/services.
const payload = {
  requestExpenses: [
    { id: 'e1', requesterId: 'rep1', lineId: 'pioneers' },
    { id: 'e2', requesterId: 'rep9', lineId: 'derma' },
  ],
  requestServices: [
    { id: 's1', requesterId: 'rep9', lineId: 'derma' },
  ],
};
const scoped = scopeMasterPayload(payload, { id: 'rep1', role: 'medical_rep' }, 'medical_rep', { subordinateIds: [], lineIds: ['pioneers'] });
assert.deepStrictEqual(scoped.requestExpenses.map((e) => e.id), ['e1'], 'rep sees only own legacy expenses');
assert.deepStrictEqual(scoped.requestServices, [], 'rep does not see other legacy services');

console.log('test_requests_audit_fixes: ok');

// --- Marco's Requests decisions (2026-12-29) ---
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { mergeScopedMasterPayload } = require('../backend/src/utils/masterScope');
const { resolveTransition } = require('../backend/src/utils/workflowStatuses');

const users = [
  { id: 'admin1', role: 'admin', status: 'Active' },
  { id: 'hr1', role: 'hr', status: 'Active' },
  { id: 'gm1', role: 'general_manager', status: 'Active' },
  { id: 'bu1', role: 'business_unit', lineId: 'line1', lineIds: ['line1'], status: 'Active' },
  { id: 'pm1', role: 'product_manager', lineId: 'line1', lineIds: ['line1'], status: 'Active' },
  { id: 'lm1', role: 'line_manager', lineId: 'line1', managerId: 'bu1', status: 'Active' },
  { id: 'dm1', role: 'district_manager', lineId: 'line1', managerId: 'lm1', status: 'Active' },
  { id: 'rep1', role: 'medical_rep', lineId: 'line1', managerId: 'lm1', dmId: 'dm1', status: 'Active' },
  { id: 'rep2', role: 'medical_rep', lineId: 'line1', managerId: 'lm1', status: 'Active' },
];
let settings = { approvalWorkflows: {
  expenses: { requireDm: false, requireLm: true, requireBu: false, requireBuThreshold: true, buThresholdAmount: 1000, requireHr: true, autoSkipSubmitterRole: true },
  commercialServices: { requireDm: false, requireLm: true, requireBu: true, buThresholdMode: 'all', autoSkipSubmitterRole: true },
  marketingServices: { requirePm: true, requireDm: false, requireLm: false, requireBu: true, buThresholdMode: 'threshold', buThresholdAmount: 5000, autoSkipSubmitterRole: true },
  relocation: { requireDm: true, requireLm: true, requireBu: true },
} };
const sandbox = { console, Date, Math, JSON, Object, Array, String, Number, Boolean, Set, Map,
  localStorage: { getItem: () => null, setItem: () => {} },
  document: { documentElement: {}, querySelectorAll: () => [], addEventListener: () => {}, getElementById: () => null },
  normalizeRole: (r) => ({ dm: 'district_manager', lm: 'line_manager', bu: 'business_unit', pm: 'product_manager', gm: 'general_manager', rep: 'medical_rep' }[String(r || '').toLowerCase()] || String(r || '').toLowerCase()),
  MASTER_DATA: { users, companySettings: settings, expenses: [], services: [], accountLocationRequests: [] },
  store: { users: { getAll: () => users }, companySettings: { get: () => settings } },
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../js/workflow-engine.js'), 'utf8'), sandbox);
const WE = sandbox.WorkflowEngine;
const byId = (id) => users.find((u) => u.id === id);

// Expenses read Settings: DM off -> LM first, with LM as Next Approver.
assert.deepStrictEqual({ ...WE.resolveInitialExpenseStatus({ amount: 100, lineId: 'line1' }, byId('rep1')) },
  { status: 'pending_lm', nextApproverId: 'lm1', isFinal: false });
// Smart skip + BU threshold: LM over threshold -> BU; BU -> HR; HR over threshold -> BU; Admin -> HR; PM -> BU.
assert.strictEqual(WE.resolveInitialExpenseStatus({ amount: 1500, lineId: 'line1' }, byId('lm1')).status, 'pending_bu');
assert.strictEqual(WE.resolveInitialExpenseStatus({ amount: 1500, lineId: 'line1' }, byId('bu1')).status, 'pending_hr');
assert.strictEqual(WE.resolveInitialExpenseStatus({ amount: 1500, lineId: 'line1' }, byId('hr1')).status, 'pending_bu');
assert.strictEqual(WE.resolveInitialExpenseStatus({ amount: 100, lineId: 'line1' }, byId('admin1')).nextApproverId, 'hr1');
assert.strictEqual(WE.resolveInitialExpenseStatus({ amount: 1500, lineId: 'line1' }, byId('pm1')).status, 'pending_bu');
// HR with no BU step left parks on Admin (strict empty chain), never self-approves.
assert.deepStrictEqual({ ...WE.resolveInitialExpenseStatus({ amount: 100, lineId: 'line1' }, byId('hr1')) },
  { status: 'pending_admin', nextApproverId: 'admin1', isFinal: false });
// Alias spellings from Settings are honoured.
settings = { approvalWorkflows: { expenses: { requireDM: true, requireLM: false, requireHR: false, smartSkip: true } } };
assert.strictEqual(WE.resolveInitialExpenseStatus({ amount: 100, lineId: 'line1' }, byId('rep1')).status, 'pending_dm');
settings = { approvalWorkflows: {
  expenses: { requireDm: true, requireLm: true, requireHr: true, autoSkipSubmitterRole: true },
  commercialServices: { requireDm: false, requireLm: true, requireBu: true, buThresholdMode: 'all', autoSkipSubmitterRole: true },
  marketingServices: { requirePm: true, requireBu: true, buThresholdMode: 'threshold', buThresholdAmount: 5000, autoSkipSubmitterRole: true },
  relocation: { requireDm: true, requireLm: true, requireBu: true },
} };
sandbox.MASTER_DATA.companySettings = settings;
// Services align with server: commercial DM off -> LM; HR smart-skips DM/LM -> BU; BU/Admin park on Admin.
assert.strictEqual(WE.resolveInitialServiceStatus({ department: 'sales', cost: 100, lineId: 'line1' }, byId('rep1')).status, 'pending_lm');
assert.strictEqual(WE.resolveInitialServiceStatus({ department: 'sales', cost: 100, lineId: 'line1' }, byId('hr1')).status, 'pending_bu');
assert.strictEqual(WE.resolveInitialServiceStatus({ department: 'sales', cost: 100, lineId: 'line1' }, byId('bu1')).status, 'pending_admin');
assert.strictEqual(WE.resolveInitialServiceStatus({ department: 'marketing', cost: 9000, lineId: 'line1' }, byId('pm1')).status, 'pending_bu');
assert.strictEqual(WE.resolveInitialServiceStatus({ department: 'marketing', cost: 100, lineId: 'line1' }, byId('rep1')).status, 'pending_pm');

// Cancel: server transition is owner + open only.
assert.strictEqual(resolveTransition({ wfKey: 'expenses', currentStatus: 'pending_lm', role: 'medical_rep', intent: 'cancel', actorId: 'rep1', ownerId: 'rep1' }).ok, true);
assert.strictEqual(resolveTransition({ wfKey: 'expenses', currentStatus: 'pending_lm', role: 'district_manager', intent: 'cancel', actorId: 'dm1', ownerId: 'rep1' }).ok, false);
assert.strictEqual(resolveTransition({ wfKey: 'services', currentStatus: 'approved', role: 'medical_rep', intent: 'cancel', actorId: 'rep1', ownerId: 'rep1' }).ok, false);
assert.strictEqual(resolveTransition({ wfKey: 'services', currentStatus: 'cancelled', role: 'medical_rep', intent: 'cancel', actorId: 'rep1', ownerId: 'rep1' }).ok, false);

// Daily Activities: DM reads reps via dmId even when managerId points at LM;
// PM reads own line; rep reads own only; HR/managers cannot write for others.
const dailyPayload = { users, _activitiesByUser: { rep1: { '2026-12-29': { AM: { type: 'Visit' } } }, rep2: {}, dm1: {}, hr1: {} } };
const dmDaily = scopeMasterPayload(dailyPayload, byId('dm1'), 'district_manager', { subordinateIds: [], lineIds: ['line1'] });
assert.ok(dmDaily._activitiesByUser.rep1, 'DM sees rep Daily Activities via dmId');
const pmDaily = scopeMasterPayload(dailyPayload, byId('pm1'), 'product_manager', { subordinateIds: [], lineIds: ['line1'] });
assert.ok(pmDaily._activitiesByUser.rep1 && pmDaily._activitiesByUser.rep2, 'PM sees own-line Daily Activities');
const repDaily = scopeMasterPayload(dailyPayload, byId('rep1'), 'medical_rep', { subordinateIds: [], lineIds: ['line1'] });
assert.deepStrictEqual(Object.keys(repDaily._activitiesByUser), ['rep1'], 'rep sees own Daily Activities only');
const hrWrite = mergeScopedMasterPayload(dailyPayload,
  { users, _activitiesByUser: { hr1: { x: 1 }, rep1: { hacked: true } } },
  byId('hr1'), 'hr', { subordinateIds: [], lineIds: [] });
assert.deepStrictEqual(hrWrite._activitiesByUser.rep1, dailyPayload._activitiesByUser.rep1, 'HR cannot write another user Daily Activities');
assert.deepStrictEqual(hrWrite._activitiesByUser.hr1, { x: 1 }, 'HR can write own Daily Activities');
const dmWrite = mergeScopedMasterPayload(dailyPayload,
  { users, _activitiesByUser: { dm1: { x: 2 }, rep1: { hacked: true } } },
  byId('dm1'), 'district_manager', { subordinateIds: ['rep1'], lineIds: ['line1'] });
assert.deepStrictEqual(dmWrite._activitiesByUser.rep1, dailyPayload._activitiesByUser.rep1, 'manager cannot write subordinate Daily Activities');

// Requests badge counts each type awaiting the user, shared once, never own.
vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../js/core-nav.js'), 'utf8'), sandbox);
sandbox.MASTER_DATA.expenses = [
  { id: 'e1', requesterId: 'rep1', status: 'pending_dm', nextApproverId: 'dm1' },
  { id: 'e2', requesterId: 'dm1', status: 'pending_lm', nextApproverId: 'lm1' },
  { id: 'e3', requesterId: 'rep1', status: 'pending_hr' },
  { id: 'e4', requesterId: 'rep1', status: 'cancelled' },
];
sandbox.MASTER_DATA.services = [
  { id: 's1', requesterId: 'rep1', department: 'marketing', lineId: 'line1', status: 'pending_pm', nextApproverId: 'pm1' },
  { id: 's2', requesterId: 'rep2', department: 'sales', lineId: 'line1', status: 'pending_shared', isShared: true,
    shares: [{ id: 'sh1', lineId: 'line1', repId: 'rep2', dmId: 'dm1', lmId: 'lm1', status: 'pending_dm' },
             { id: 'sh2', lineId: 'line1', repId: 'rep1', dmId: 'dm1', lmId: 'lm1', status: 'pending_dm' }] },
  { id: 's3', requesterId: 'rep1', department: 'sales', lineId: 'line1', status: 'cancelled', isShared: true,
    shares: [{ id: 'sh3', lineId: 'line1', repId: 'rep1', dmId: 'dm1', status: 'pending_dm' }] },
];
sandbox.MASTER_DATA.accountLocationRequests = [
  { id: 'l1', repId: 'rep1', status: 'pending_dm' },
  { id: 'l2', repId: 'rep2', status: 'pending_dm' },
  { id: 'l3', repId: 'rep1', status: 'pending_bu' },
];
assert.strictEqual(sandbox.getRequestsPendingCount(byId('dm1')), 3, 'DM badge: expense + shared once + location');
assert.strictEqual(sandbox.getRequestsPendingCount(byId('lm1')), 2, 'LM badge: DM expense + vacant-DM location');
assert.strictEqual(sandbox.getRequestsPendingCount(byId('hr1')), 1, 'HR badge: pending_hr expense');
assert.strictEqual(sandbox.getRequestsPendingCount(byId('pm1')), 1, 'PM badge: marketing pending_pm');
assert.strictEqual(sandbox.getRequestsPendingCount(byId('bu1')), 1, 'BU badge: pending_bu location');
assert.strictEqual(sandbox.getRequestsPendingCount(byId('rep1')), 0, 'rep badge: own requests never count');
assert.strictEqual(sandbox.getRequestsPendingCount(byId('admin1')), 8, 'Admin badge: all pending not own');

// Receipt asterisk removed; Location next-approver notification + dedupe wired.
const activitiesHtml = fs.readFileSync(path.resolve(__dirname, '../activities.html'), 'utf8');
assert.ok(!/colReceipt">Receipt \/ Invoice Attachment<\/span> <span class="required-star">/.test(activitiesHtml), 'Receipt has no required asterisk');
const storeSrc = fs.readFileSync(path.resolve(__dirname, '../js/store.js'), 'utf8');
assert.ok(storeSrc.includes('notif_req_location_${item.id}_${item.status}_${recipientId}'), 'Location advance notifies next approver');
assert.ok(storeSrc.includes('const existing = window.MASTER_DATA.notifications.find'), 'notification add dedupes by id');
