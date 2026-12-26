'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { resolveInitialWorkflowState } = require('../backend/src/utils/policyEngine');
const { STEP_ROLE_MAP } = require('../backend/src/utils/workflowSteps');

console.log('=== Fix 19 (M9): Frontend/Backend Workflow Chain Parity ===');

const wfSrc = fs.readFileSync(path.resolve(__dirname, '../js/workflow-engine.js'), 'utf8');
const sandbox = {
  console: { log() {}, warn() {}, error() {} },
  Date,
  Math,
  JSON,
  Object,
  Array,
  String,
  Number,
  Boolean,
  MASTER_DATA: { companySettings: {} }
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(wfSrc, sandbox);

const WF = sandbox.WorkflowEngine;
assert.ok(WF && typeof WF.getWorkflows === 'function', 'WorkflowEngine.getWorkflows must be exposed');

const defaults = WF.getWorkflows();
const policies = {
  approvalWorkflows: {
    leaves: defaults.leaves,
    expenses: defaults.expenses,
    commercialServices: defaults.commercialServices,
    marketingServices: defaults.marketingServices
  }
};

// 1. Commercial services: frontend steps vs backend resolveInitialWorkflowState
const clientSrvSteps = WF.getServiceSteps({ department: 'commercial', cost: 500 });
const serverSrv = resolveInitialWorkflowState('commercialServices', 'medical_rep', 500, policies);
assert.deepStrictEqual(
  serverSrv.chain,
  Array.from(clientSrvSteps.map((s) => s.role)),
  `Commercial services chain mismatch: server=${JSON.stringify(serverSrv.chain)} client=${JSON.stringify(clientSrvSteps.map((s) => s.role))}`
);
assert.strictEqual(serverSrv.initialStatus, clientSrvSteps[0].status);

// 2. Marketing services: frontend steps vs backend resolveInitialWorkflowState
const clientMktSteps = WF.getServiceSteps({ department: 'marketing', cost: 500 });
const serverMkt = resolveInitialWorkflowState('marketingServices', 'medical_rep', 500, policies);
assert.deepStrictEqual(
  serverMkt.chain,
  Array.from(clientMktSteps.map((s) => s.role)),
  `Marketing services chain mismatch: server=${JSON.stringify(serverMkt.chain)} client=${JSON.stringify(clientMktSteps.map((s) => s.role))}`
);
assert.strictEqual(serverMkt.initialStatus, clientMktSteps[0].status);

// 3. Expenses: frontend steps vs backend resolveInitialWorkflowState
const clientExpSteps = typeof WF.getExpenseSteps === 'function'
  ? WF.getExpenseSteps({ amount: 500 })
  : [{ role: 'dm', status: 'pending_dm' }, { role: 'lm', status: 'pending_lm' }, { role: 'hr', status: 'pending_hr' }];
const serverExp = resolveInitialWorkflowState('expenses', 'medical_rep', 500, policies);
assert.deepStrictEqual(
  serverExp.chain,
  Array.from(clientExpSteps.map((s) => s.role)),
  `Expenses chain mismatch: server=${JSON.stringify(serverExp.chain)} client=${JSON.stringify(clientExpSteps.map((s) => s.role))}`
);
assert.strictEqual(serverExp.initialStatus, clientExpSteps[0].status);

// 4. Leaves: default chain matches dm -> lm -> hr and every step is in STEP_ROLE_MAP
const serverLeave = resolveInitialWorkflowState('leaves', 'medical_rep', 0, policies);
assert.deepStrictEqual(serverLeave.chain, ['dm', 'lm', 'hr']);
assert.strictEqual(serverLeave.initialStatus, 'pending_dm');

for (const [mapKey, res] of [['services', serverSrv], ['services', serverMkt], ['expenses', serverExp], ['leaves', serverLeave]]) {
  const stepMap = STEP_ROLE_MAP[mapKey];
  assert.ok(Object.prototype.hasOwnProperty.call(stepMap, res.initialStatus), `${mapKey}.${res.initialStatus} must exist in STEP_ROLE_MAP`);
  for (const step of res.chain) {
    assert.ok(Object.prototype.hasOwnProperty.call(stepMap, `pending_${step}`), `${mapKey}.pending_${step} must exist in STEP_ROLE_MAP`);
  }
}

// 5. Verify camelCase frontend keys (requireDm, requireLm, requireBu, buRule: 'all', smartSkip)
const dmSubmitRes = resolveInitialWorkflowState('commercialServices', 'district_manager', 100, {
  approvalWorkflows: {
    commercialServices: { requireDm: true, requireLm: true, requireBu: true, buRule: 'all', smartSkip: true }
  }
});
assert.deepStrictEqual(dmSubmitRes.chain, ['lm', 'bu']);
assert.strictEqual(dmSubmitRes.initialStatus, 'pending_lm');

console.log('test_workflow_chain_parity.js PASSED');
