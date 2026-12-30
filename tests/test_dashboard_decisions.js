'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = (f) => fs.readFileSync(path.resolve(__dirname, '..', f), 'utf8');
const { resolvePmProductIds } = require('../backend/src/utils/actorLines');
const { scopeMasterPayload } = require('../backend/src/utils/masterScope');

// --- PM product ownership (Marco 2026-12-30) ---
const pmPayload = {
  users: [
    { id: 'pm1', role: 'product_manager', lineIds: ['L1'], productIds: ['p1'], status: 'Active' },
    { id: 'pm2', role: 'product_manager', lineIds: ['L1'], productIds: ['p2'], status: 'Active' },
    { id: 'pm3', role: 'product_manager', lineIds: ['L1'], productIds: [], status: 'Active' },
    { id: 'pmOld', role: 'product_manager', lineIds: ['L2'], productIds: [], status: 'Inactive' },
    { id: 'pmSolo', role: 'product_manager', lineIds: ['L2'], productIds: [], status: 'Active' },
    { id: 'rep1', role: 'medical_rep', lineIds: ['L1'], status: 'Active' }
  ],
  areas: [{ id: 'a1', lineId: 'L1', repId: 'rep1' }],
  productLines: [
    { id: 'L1', products: [{ id: 'p1' }, { id: 'p2' }] },
    { id: 'L2', products: [{ id: 'p3' }] }
  ],
  targets: [
    { id: 't1', repId: 'rep1', areaId: 'a1', productId: 'p1', month: '2026-12', target: 10 },
    { id: 't2', repId: 'rep1', areaId: 'a1', productId: 'p2', month: '2026-12', target: 20 }
  ]
};
const clone = (o) => JSON.parse(JSON.stringify(o));
assert.deepStrictEqual([...resolvePmProductIds({ id: 'pm1', product_ids: ['p1'] }, pmPayload, new Set(['L1']))], ['p1']);
assert.strictEqual(resolvePmProductIds({ id: 'pm3' }, pmPayload, new Set(['L1'])).size, 0,
  'several PMs on a line + none assigned = fail closed');
assert.strictEqual(resolvePmProductIds({ id: 'pmSolo' }, pmPayload, new Set(['L2'])), null,
  'sole active PM on a line keeps all line products');
const pmView = scopeMasterPayload(clone(pmPayload), { id: 'pm1', role: 'product_manager', product_ids: ['p1'] },
  'product_manager', { subordinateIds: [], lineIds: ['L1'] });
assert.deepStrictEqual(pmView.targets.map((t) => t.id), ['t1'], 'PM targets only own products');
const pmNoAssign = scopeMasterPayload(clone(pmPayload), { id: 'pm3', role: 'product_manager' },
  'product_manager', { subordinateIds: [], lineIds: ['L1'] });
assert.deepStrictEqual(pmNoAssign.targets, [], 'unassigned PM among several sees no targets');

// --- GM subtree targets ---
const gmPayload = {
  users: [
    { id: 'gm1', role: 'general_manager', lineIds: ['L1', 'L2'] },
    { id: 'bu1', role: 'business_unit', managerId: 'gm1', lineIds: ['L1'] },
    { id: 'rep1', role: 'medical_rep', managerId: 'bu1', lineIds: ['L1'], areaIds: ['a1'] },
    { id: 'rep2', role: 'medical_rep', managerId: 'buOther', lineIds: ['L2'], areaIds: ['a2'] }
  ],
  areas: [
    { id: 'a1', lineId: 'L1', repId: 'rep1', buId: 'bu1' },
    { id: 'a2', lineId: 'L2', repId: 'rep2', buId: 'buOther' },
    { id: 'av2', lineId: 'L2', repId: null, buId: 'buOther' }
  ],
  productLines: [
    { id: 'L1', products: [{ id: 'p1' }] },
    { id: 'L2', products: [{ id: 'p2' }] }
  ],
  targets: [
    { id: 't1', repId: 'rep1', areaId: 'a1', productId: 'p1', month: '2026-12', target: 10 },
    { id: 't2', repId: 'rep2', areaId: 'a2', productId: 'p2', month: '2026-12', target: 20 },
    { id: 'tv2', repId: null, areaId: 'av2', productId: 'p2', month: '2026-12', target: 5 }
  ]
};
const gmView = scopeMasterPayload(clone(gmPayload), { id: 'gm1', role: 'general_manager' },
  'general_manager', { subordinateIds: ['bu1', 'rep1'], lineIds: ['L1', 'L2'] });
assert.deepStrictEqual(gmView.targets.map((t) => t.id), ['t1'], 'GM targets subtree only, even with all lines assigned');

// --- Client helpers in a VM ---
const sandbox = { console, setTimeout, clearTimeout, Intl };
sandbox.window = sandbox;
sandbox.document = {
  addEventListener() {},
  getElementById: () => null,
  querySelectorAll: () => [],
  createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }),
  body: { style: {} }
};
sandbox.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
sandbox.escapeHtml = (v) => String(v == null ? '' : v);
sandbox.normalizeRole = (r) => {
  const s = String(r || '').toLowerCase();
  return s === 'pm' ? 'product_manager' : (s === 'gm' ? 'general_manager' : s);
};
vm.createContext(sandbox);
vm.runInContext(read('js/dashboard-core.js'), sandbox);

// Cairo calendar regardless of device timezone (Cairo is UTC+2 in Dec).
assert.strictEqual(sandbox._dashTodayStr(sandbox._dashNow(new Date('2026-12-30T22:30:00Z'))), '2026-12-31');
assert.strictEqual(sandbox._dashTodayStr(sandbox._dashNow(new Date('2026-12-31T22:30:00Z'))), '2027-01-01');
assert.strictEqual(sandbox._dashIsYtdMonth('2027-01', sandbox._dashNow(new Date('2026-12-31T22:30:00Z'))), true);

// PM scope mirrors the server rule.
sandbox.getUserLines = (uid) => (uid === 'pmSolo' || uid === 'pmOld' ? [{ id: 'L2' }] : [{ id: 'L1' }]);
const clientUsers = clone(pmPayload.users);
assert.deepStrictEqual([...sandbox._dashPmProductScope({ id: 'pm1', productIds: ['p1'] }, clientUsers)], ['p1']);
assert.strictEqual(sandbox._dashPmProductScope({ id: 'pm3', productIds: [] }, clientUsers).size, 0);
assert.strictEqual(sandbox._dashPmProductScope({ id: 'pmSolo', productIds: [] }, clientUsers), null);

// GM lines come from subordinates only.
sandbox.getAllSubordinates = () => [
  { id: 'bu1', role: 'business_unit', lineIds: ['L1'] },
  { id: 'lm1', role: 'line_manager', lineIds: [] }
];
const gmLines = sandbox._dashSubtreeLines(
  { id: 'gm1', role: 'general_manager', lineIds: ['L1', 'L2'] },
  [],
  [{ id: 'L1' }, { id: 'L2' }, { id: 'L3', lineManagerId: 'lm1' }]
);
assert.deepStrictEqual(gmLines.map((l) => l.id), ['L1', 'L3'], 'GM assigned L2 excluded, subordinate-managed L3 included');

// --- Source-level decisions ---
const roles = read('js/dashboard-roles.js');
const core = read('js/dashboard-core.js');
const dash = read('js/dashboard.js');
assert.ok(roles.includes('!_dashIsPharmacyVisit(v)') && roles.includes('Team Visits (This Month)'),
  'Team Visits excludes Pharmacy');
assert.ok(!roles.includes('Nationwide'), 'PM is not Nationwide');
assert.ok(roles.includes('getDashboardUsers().filter(_dashIsActiveUser)'), 'Admin total Active only');
assert.ok(roles.includes('const activeEmployees = allUsers.filter(_dashIsActiveUser)'), 'HR total Active only');
assert.ok(core.includes('timeZone: "Africa/Cairo"'), 'Dashboard timezone fixed to Cairo');
assert.ok(!roles.includes('Leave Balance') && !core.includes('Private/Bulk') && !dash.includes('Private/Bulk'),
  'no new cards, no Private/Bulk selector');
assert.ok(roles.includes('Upcoming') || core.includes('filter_upcoming'), 'Upcoming unchanged');
assert.ok(roles.includes('Recent System Activity') || core.includes('recent_activity'), 'Recent System Activity unchanged');

console.log('Dashboard decisions: all assertions passed');
