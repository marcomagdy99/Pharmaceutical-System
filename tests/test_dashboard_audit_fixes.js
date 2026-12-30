'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = (f) => fs.readFileSync(path.resolve(__dirname, '..', f), 'utf8');
const { scopeMasterPayload, mergeScopedMasterPayload } = require('../backend/src/utils/masterScope');
const { guardCatalogWrites, CATALOG_WRITE_ROLES } = require('../backend/src/utils/masterCatalog');

// ---------- Backend: targets scope ----------
const payload = {
  users: [
    { id: 'admin1', role: 'admin' },
    { id: 'hr1', role: 'hr' },
    { id: 'bu1', role: 'business_unit', lineIds: ['L1'] },
    { id: 'lm1', role: 'line_manager', managerId: 'bu1', lineIds: ['L1'] },
    { id: 'dm1', role: 'district_manager', managerId: 'lm1', lineIds: ['L1'] },
    { id: 'dm2', role: 'district_manager', managerId: 'lm1', lineIds: ['L1'] },
    { id: 'rep1', role: 'medical_rep', managerId: 'dm1', dmId: 'dm1', lineIds: ['L1'], areaIds: ['a1'] },
    { id: 'rep2', role: 'medical_rep', managerId: 'dm2', dmId: 'dm2', lineIds: ['L1'], areaIds: ['a2'] },
    { id: 'pm1', role: 'product_manager', lineIds: ['L1'] },
    { id: 'pm2', role: 'product_manager', lineIds: ['L2'] }
  ],
  areas: [
    { id: 'a1', name: 'Area 1', lineId: 'L1', repId: 'rep1', dmId: 'dm1' },
    { id: 'a2', name: 'Area 2', lineId: 'L1', repId: 'rep2', dmId: 'dm2' },
    { id: 'av', name: 'Vacant Area', lineId: 'L1', repId: null, dmId: 'dm1' },
    { id: 'av2', name: 'Other Vacant', lineId: 'L2', repId: null, dmId: 'dm2' }
  ],
  productLines: [
    { id: 'L1', name: 'Line 1', lineManagerId: 'lm1', products: [{ id: 'p1', name: 'Prod 1' }] },
    { id: 'L2', name: 'Line 2', products: [{ id: 'p2', name: 'Prod 2' }] }
  ],
  targets: [
    { id: 't1', repId: 'rep1', areaId: 'a1', productId: 'p1', lineId: 'L2', month: '2026-01', target: 100 },
    { id: 't2', repId: 'rep2', areaId: 'a2', productId: 'p1', lineId: 'L1', month: '2026-01', target: 100 },
    { id: 'tv', repId: null, areaId: 'av', productId: 'p1', lineId: 'L1', month: '2026-01', target: 50 },
    { id: 'tv2', repId: null, areaId: 'av2', productId: 'p2', lineId: 'L2', month: '2026-01', target: 50 }
  ],
  announcements: [
    { id: 'ann1', title: 'All', target: 'all', targetLineId: null, published: true, createdBy: 'hr1' },
    { id: 'ann2', title: 'Draft', target: 'all', targetLineId: null, published: false, createdBy: 'hr1' },
    { id: 'ann3', title: 'DMs L1', target: 'dm_lm_bu', targetLineId: 'L1', published: true, createdBy: 'hr1' },
    { id: 'ann4', title: 'Reps L2', target: 'rep', targetLineId: 'L2', published: true, createdBy: 'hr1' },
    { id: 'ann5', title: 'HR only', target: 'hr_admin', targetLineId: null, published: true, createdBy: 'hr1' },
    { id: 'ann6', title: 'BU only', target: 'bu', targetLineId: null, published: true, createdBy: 'hr1' },
    { id: 'ann7', title: 'My draft', target: 'all', targetLineId: null, published: false, createdBy: 'rep1' }
  ]
};
const clone = (o) => JSON.parse(JSON.stringify(o));
const view = (id, role, subs, lines) =>
  scopeMasterPayload(clone(payload), { id, role }, role, { subordinateIds: subs, lineIds: lines });

assert.deepStrictEqual(view('rep1', 'medical_rep', [], ['L1']).targets.map((t) => t.id), ['t1'], 'rep own targets only');
assert.deepStrictEqual(view('dm1', 'district_manager', ['rep1'], ['L1']).targets.map((t) => t.id), ['t1', 'tv'], 'DM subtree + own vacant');
assert.deepStrictEqual(view('lm1', 'line_manager', ['dm1', 'dm2', 'rep1', 'rep2'], ['L1']).targets.map((t) => t.id), ['t1', 't2', 'tv'], 'LM subtree + vacant in line');
assert.deepStrictEqual(view('pm1', 'product_manager', [], ['L1']).targets.map((t) => t.id), ['t1', 't2', 'tv'], 'PM own-line by product line, not stored lineId');
assert.deepStrictEqual(view('hr1', 'hr', [], []).targets, [], 'HR no targets');
assert.deepStrictEqual(view('x1', 'mystery_role', [], ['L1']).targets, [], 'unknown role fail closed');
assert.strictEqual(view('admin1', 'admin', [], []).targets.length, 4, 'admin all targets');

// Scoped save must not delete hidden targets; PM cannot write targets.
const repSave = mergeScopedMasterPayload(clone(payload), { targets: [clone(payload.targets[0])] },
  { id: 'rep1', role: 'medical_rep' }, 'medical_rep', { subordinateIds: [], lineIds: ['L1'] });
assert.strictEqual(repSave.targets.length, 4, 'hidden targets restored on scoped save');
assert.ok(!CATALOG_WRITE_ROLES.targets.has('product_manager'), 'PM cannot write targets');
const pmAttempt = clone(payload);
pmAttempt.targets[0].target = 999;
const pmGuard = guardCatalogWrites(pmAttempt, clone(payload), { id: 'pm1', role: 'product_manager' },
  'product_manager', { subordinateIds: [], lineIds: ['L1'] });
assert.strictEqual(pmAttempt.targets[0].target, 100, 'PM target edit refused');
assert.ok(pmGuard.rejected.some((r) => r.collection === 'targets'));
const dmAttempt = clone(payload);
dmAttempt.targets[1].target = 999; // rep2 belongs to dm2, same line
const dmGuard = guardCatalogWrites(dmAttempt, clone(payload), { id: 'dm1', role: 'district_manager' },
  'district_manager', { subordinateIds: ['rep1'], lineIds: ['L1'] });
assert.strictEqual(dmAttempt.targets[1].target, 100, 'DM cannot edit another DM target on same line');
assert.ok(dmGuard.rejected.some((r) => r.collection === 'targets' && r.id === 't2'));
const dmOwn = clone(payload);
dmOwn.targets[0].target = 123;
guardCatalogWrites(dmOwn, clone(payload), { id: 'dm1', role: 'district_manager' },
  'district_manager', { subordinateIds: ['rep1'], lineIds: ['L1'] });
assert.strictEqual(dmOwn.targets[0].target, 123, 'DM in-scope target edit kept');

// ---------- Backend: announcements filter ----------
assert.deepStrictEqual(view('rep1', 'medical_rep', [], ['L1']).announcements.map((a) => a.id),
  ['ann1', 'ann7'], 'rep: published all + own draft, no dm/hr/other-line');
assert.deepStrictEqual(view('dm1', 'district_manager', ['rep1'], ['L1']).announcements.map((a) => a.id),
  ['ann1', 'ann3'], 'DM: dm_lm_bu own line only');
assert.deepStrictEqual(view('bu1', 'business_unit', ['lm1'], ['L1']).announcements.map((a) => a.id),
  ['ann1', 'ann3', 'ann6'], 'BU audience');
assert.strictEqual(view('hr1', 'hr', [], []).announcements.length, 7, 'HR full announcements');

// Sales-summary: manager rows by repId subtree, vacant-area exception only.
const reportsSrc = read('backend/src/routes/reports.js');
assert.ok(!reportsSrc.includes('allowedIds.has(r.dmId)'), 'sales-summary drops dmId pass');
assert.ok(!reportsSrc.includes('allowedIds.has(r.lmId)'), 'sales-summary drops lmId pass');
assert.ok(reportsSrc.includes('vacantAreaIds'), 'vacant summary rows kept for line totals');

// ---------- Client: dashboard-core in a VM ----------
const sandbox = { console, setTimeout, clearTimeout };
sandbox.window = sandbox;
sandbox.document = {
  addEventListener() {},
  getElementById: () => null,
  querySelectorAll: () => [],
  createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }),
  body: { style: {} }
};
sandbox.localStorage = { _m: {}, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = v; }, removeItem(k) { delete this._m[k]; } };
sandbox.escapeHtml = (v) => String(v == null ? '' : v);
sandbox.normalizeRole = (r) => String(r || '').toLowerCase();
sandbox.getSystemDate = () => new Date(2026, 5, 15); // 15 Jun 2026
sandbox.getSystemTodayStr = () => '2026-06-15';
vm.createContext(sandbox);
vm.runInContext(read('js/dashboard-core.js'), sandbox);

assert.strictEqual(sandbox._dashAchLabel(50, 0), '—', 'target 0 + sales shows dash');
assert.strictEqual(sandbox._dashAchPct(50, 0), null);
assert.strictEqual(sandbox._dashAchPct(Infinity, 10), null, 'Infinity guarded');
assert.strictEqual(sandbox._dashIsYtdMonth('2026-06', new Date(2026, 5, 15)), true);
assert.strictEqual(sandbox._dashIsYtdMonth('2026-07', new Date(2026, 5, 15)), false, 'future month not YTD');
assert.strictEqual(sandbox._dashIsYtdMonth('2025-12', new Date(2026, 5, 15)), false);
assert.strictEqual(sandbox.isPlanVisitAlreadyCompleted(
  { id: 'v1', repId: 'rep1', date: '2026-06-10', doctorId: 'd1', doctorName: 'Dr Same' },
  [{ id: 'v2', repId: 'rep1', date: '2026-06-10', doctorId: 'd9', doctorName: 'Dr Same', status: 'completed' }]
), false, 'plan completion by doctorId only, never name');

// Sales data: vacant kept, unmapped/unknown/zeroedByBulk dropped, line from product.
sandbox.store = {
  targets: { getAll: () => [
    { id: 't1', repId: 'rep1', areaId: 'a1', productId: 'p1', lineId: 'L2', month: '2026-06', target: 100 },
    { id: 'tv', repId: null, areaId: 'av', productId: 'p1', lineId: 'L1', month: '2026-06', target: 50 }
  ] },
  distributorSales: { getAll: () => [
    { repId: 'rep1', areaId: 'a1', productId: 'p1', lineId: 'L2', month: '2026-06', value: 80 },
    { repId: null, areaId: 'av', productId: 'p1', lineId: 'L1', month: '2026-06', value: 20 },
    { repId: 'rep1', areaId: 'a1', productId: null, month: '2026-06', value: 999 },
    { repId: 'rep1', areaId: 'a1', productId: 'unknown', month: '2026-06', value: 999 },
    { repId: 'rep1', areaId: 'a1', productId: 'p1', month: '2026-06', value: 999, zeroedByBulk: true }
  ] },
  productLines: { getAll: () => [{ id: 'L1', products: [{ id: 'p1' }] }, { id: 'L2', products: [{ id: 'p2' }] }] },
  users: { getAll: () => [{ id: 'rep1', name: 'Rep One' }] },
  areas: { getAll: () => [
    { id: 'a1', lineId: 'L1', repId: 'rep1', dmId: 'dm1' },
    { id: 'av', lineId: 'L1', repId: null, dmId: 'dm1' }
  ] },
  visits: { getAll: () => [] },
  doctors: { getAll: () => [] },
  hospitals: { getAll: () => [] }
};
const sales = sandbox.getDashboardSalesData();
assert.strictEqual(sales.length, 2, 'only mapped known non-zeroed rows');
assert.ok(sales.every((r) => r.lineId === 'L1'), 'effective line from product');
const vacantRow = sales.find((r) => !r.repId);
assert.ok(vacantRow && vacantRow.areaId === 'av' && vacantRow.target === 50 && vacantRow.actual === 20, 'vacant target+sales kept');

// Charts: unknown role + PM missing helper fail closed; 12 months; No Data.
let trendOpts = null;
sandbox.renderSalesTargetTrendChart = (id, opts) => { if (id === 'dashSalesTrendChart') trendOpts = opts; };
sandbox.renderDoctorClassesChart = () => {};
sandbox.renderCoverageGaugeChart = () => {};
sandbox.document.getElementById = (id) => (id === 'dashSalesTrendChart' ? {} : null);
sandbox.getUserLines = () => [{ id: 'L1' }];
sandbox.initDashboardCharts({ id: 'x1', role: 'mystery_role' });
assert.strictEqual(trendOpts.noData, true, 'unknown role charts empty, not company');
assert.strictEqual(trendOpts.labels.length, 12, 'all 12 months axis');
assert.strictEqual(trendOpts.targets[11], null, 'future months are gaps not zeros');
delete sandbox.getScopedTeamForLine;
sandbox.initDashboardCharts({ id: 'pm1', role: 'product_manager', productIds: ['p1'] });
assert.strictEqual(trendOpts.noData, true, 'PM missing helper fail closed');
// DM sees own rep + vacant in YTD only
sandbox.getAllSubordinates = () => [{ id: 'rep1', role: 'medical_rep' }];
sandbox.initDashboardCharts({ id: 'dm1', role: 'district_manager' });
assert.strictEqual(trendOpts.noData, false);
assert.strictEqual(trendOpts.targets[5], 150, 'DM trend includes vacant target');
assert.strictEqual(trendOpts.actuals[5], 100, 'DM trend includes vacant sales');

// ---------- Source-level checks for role dashboards / cold paths ----------
const roles = read('js/dashboard-roles.js');
const dash = read('js/dashboard.js');
const core = read('js/dashboard-core.js');
const charts = read('js/interactive-charts.js');
const css = read('css/dashboard.css');
assert.ok(!roles.includes('? 100 : 0') && !roles.includes('? 100\n'), 'no fake 100% achievement');
assert.ok(!roles.includes('totalHospitalsCount > 0 ? (totalHospitalsCount * 6) : 6'), 'no fake Hospitals minimum');
assert.ok(!roles.includes('repName.toLowerCase() === r.name.toLowerCase()'), 'DM team sales by repId only');
assert.ok(roles.includes('_dashVisitCreditedTo(v, currentUserId)'), 'joint partner credited');
assert.ok(roles.includes('pending_pm') && roles.includes('ownerId === user.id'), 'PM pending_pm only excl own');
assert.ok(roles.includes('allMyRepIds.includes(l.userId)'), 'DM pending leaves not line-filtered');
assert.ok(roles.includes('plansWf.requireDm'), 'DM plans stage respects approvalWorkflows');
assert.ok(roles.includes('sv.status === "planned"') && roles.includes('pv.status === "planned"'), 'Log Double only planned');
assert.ok(roles.includes('typeof v.giveawaySamples === "string"'), 'DM feed Samples string');
assert.ok(roles.includes('No completed visits yet.'), 'Recent Completed empty state');
assert.ok(roles.includes('_dashValidLineFilter'), 'stale line filter validated');
assert.ok(roles.includes('a.published === true'), 'HR announcements published only');
assert.ok(roles.includes('u && u.department'), 'HR departments actual only');
assert.ok(roles.includes('"M EGP"') && roles.includes('adminMonthName'), 'Admin Monthly Sales EGP/month/1M');
assert.ok(core.includes('_dmSelectedDateKey'), 'DM selected date per user');
assert.ok(dash.includes('"pharma:store:changed"') && dash.includes('entity === "visits"'), 'dashboard listens store changed');
assert.ok(dash.includes('_dashRefreshSidebarBadges'), 'sidebar badges refresh on sync');
assert.ok(dash.includes('Products are required') && dash.includes('Comment is required'), 'Convert modal mandatory Products+Comment');
assert.ok(!dash.includes('attachDashboardModal'), 'dead duplicate modal removed');
assert.ok(dash.includes('Dashboard Could Not Load') && dash.includes('retry-dashboard'), 'honest render error + retry');
assert.ok(charts.includes('Chart could not load') && charts.includes("options.noData"), 'chart load failure + No Data state');
assert.ok(charts.includes('dashLineTrend_'), 'theme refresh per-line charts');
for (const cls of ['.row', '.col-6', '.g-2', '.mb-3', '.form-control', '.bg-primary', '.text-end', '.ach-good']) {
  assert.ok(css.includes(cls + ' ') || css.includes(cls + '{') || css.includes(cls + '.'), `dashboard css defines ${cls}`);
}
assert.ok(!read('index.html').includes('bootstrap'), 'Bootstrap not loaded on dashboard');

console.log('Dashboard audit fixes: all assertions passed');
