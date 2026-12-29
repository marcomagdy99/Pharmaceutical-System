'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

// Regression: Reports filters (Month/Area/Product/Distributor/Year) stayed
// empty because tab filter init ran before the tab's lazy script loaded,
// and the default Sales tab never triggered that load at all.
global.window = global;
window.location = { search: '', pathname: '/reports.html' };
window.addEventListener = () => {};
const lm = { id: 'lm1', name: 'LM One', role: 'line_manager' };
window.checkAuth = () => lm;
global.checkAuth = window.checkAuth;
window.normalizeRole = (r) => String(r || '').toLowerCase();
window.MASTER_DATA = { users: [lm] };
global.document = {
  readyState: 'loading',
  body: { classList: { add: () => {}, remove: () => {} } },
  addEventListener: () => {},
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: () => ({ style: {}, dataset: {}, classList: { add: () => {}, remove: () => {}, toggle: () => {} }, appendChild: () => {} }),
};

const loaded = [];
const initCalls = [];
window.PharmLazy = {
  loadReport: (key) => {
    loaded.push(key);
    // Simulate the lazy script arriving and defining its filter inits.
    if (key === 'sales') {
      window.initPharmSalesFilters = () => initCalls.push('initPharmSalesFilters');
      window.updatePharmSalesProductsForLine = () => initCalls.push('updatePharmSalesProductsForLine');
      window.populatePharmSalesAreas = () => initCalls.push('populatePharmSalesAreas');
    }
    return Promise.resolve(true);
  },
};

eval(fs.readFileSync(path.join(__dirname, '..', 'js', 'shared-report.js'), 'utf8'));

// Stub the shared hierarchy population (not under test here).
window.populateUnifiedReportEmployeeFilters = () => {};
global.populateUnifiedReportEmployeeFilters = window.populateUnifiedReportEmployeeFilters;
window.populateTabHierarchyFilters = () => {};
global.populateTabHierarchyFilters = window.populateTabHierarchyFilters;
window.setupRolePermissions = () => {};
global.setupRolePermissions = window.setupRolePermissions;

(async () => {
  // First activation: inits do not exist yet at click time, must run after load.
  window.switchReportTab('sales');
  await new Promise((r) => setTimeout(r, 10));
  assert.deepStrictEqual(loaded, ['sales'], 'sales lazy script loaded on activation');
  assert.deepStrictEqual(initCalls, [
    'initPharmSalesFilters',
    'updatePharmSalesProductsForLine',
    'populatePharmSalesAreas',
  ], 'sales filters initialized after lazy load');

  // Default tab activation is wired in page init.
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'shared-report.js'), 'utf8');
  assert.ok(src.includes("switchReportTab('sales')"), 'default Sales tab activated on page init');
  assert.ok(src.includes("ensureReportScript('sales')"), 'achievements loads sales dependency first');

  console.log('test_reports_lazy_filter_init.js PASSED');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
