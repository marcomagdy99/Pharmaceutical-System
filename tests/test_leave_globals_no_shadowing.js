'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Leaves page: app.js and leaves.js load together without a global shadowing itself ===');

// The page order leaves.html uses: app.js (line 38) then leaves.js (line 552), both defer.
// Loading them in one context is the point: the per-file extraction the other leave
// tests use is exactly why a duplicated top-level declaration went unnoticed.
const html = fs.readFileSync(path.resolve(__dirname, '../leaves.html'), 'utf8');
const appAt = html.indexOf('js/app.js');
const leavesAt = html.indexOf('js/leaves.js');
assert.ok(appAt > 0 && leavesAt > appAt, 'leaves.html must load app.js before leaves.js');

function makeSandbox() {
  const el = () => ({
    style: {},
    classList: { add() {}, remove() {}, contains: () => false, toggle() {} },
    addEventListener() {},
    appendChild() {},
    removeChild() {},
    querySelectorAll: () => [],
    querySelector: () => null,
    dataset: {},
    innerHTML: '',
    textContent: '',
    value: '',
    options: [],
    checked: false,
    disabled: false,
  });
  const doc = {
    readyState: 'complete',
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
    createElement: () => el(),
    body: { appendChild() {}, removeChild() {} },
    head: { appendChild() {} },
    documentElement: { style: {}, classList: { add() {}, remove() {} } },
  };
  const store = () => ({ getAll: () => [], get: () => ({}), add() {}, save() {}, remove() {}, refresh: async () => [] });
  const sb = {
    console,
    document: doc,
    navigator: { onLine: true, userAgent: 'node' },
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    fetch: () => Promise.reject(new Error('no network')),
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { href: '', reload() {} },
    alert() {},
    CustomEvent: function () {},
    Event: function () {},
    XMLHttpRequest: function () {},
    MutationObserver: function () { return { observe() {}, disconnect() {} }; },
    requestAnimationFrame: () => 0,
    addEventListener() {},
    removeEventListener() {},
  };
  sb.store = {
    users: store(), leaves: store(), companySettings: store(), publicHolidays: store(),
    areas: store(), doctors: store(), visits: store(), activities: store(), productLines: store(),
    specialties: store(), pharmacies: store(), hospitals: store(), services: store(), expenses: store(),
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.self = sb;
  return sb;
}

const sb = makeSandbox();
vm.createContext(sb);
vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../js/core-time.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-default-data.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-persistence.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-helpers.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-engines.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-nav.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-shell.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/app.js'), 'utf8'), sb, { filename: 'js/app.js' });
vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../js/leaves-core.js'), 'utf8'), sb, { filename: 'js/leaves-core.js' });
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../js/leaves.js'), 'utf8'), sb, { filename: 'js/leaves.js' });

// 1. The rules are reachable once and answer without recursing
assert.ok(sb.PharmaLeaveRules && typeof sb.PharmaLeaveRules.daysInYear === 'function', 'app.js must expose the rules');
const spanning = { type: 'annual', status: 'approved', days: 3, startDate: '2026-12-31', endDate: '2027-01-03' };
assert.strictEqual(sb.PharmaLeaveRules.daysInYear(spanning, 2026), 1);
assert.strictEqual(sb.PharmaLeaveRules.daysInYear(spanning, 2027), 2);
assert.strictEqual(sb.PharmaLeaveRules.halfDaySide({ halfDaySide: 'am' }), 'am');
assert.strictEqual(sb.PharmaLeaveRules.halfDaySide({}), 'pm');

// 2. The same through the global names leaves.js used to shadow, which now belong to app.js
assert.strictEqual(sb.getLeaveDaysInYear(spanning, 2026), 1, 'getLeaveDaysInYear must answer, not recurse');
assert.strictEqual(sb.getLeaveDaysInRange(spanning, '2026-01-01', '2026-12-31'), 1);
assert.strictEqual(sb.getLeaveHalfDaySide({ halfDaySide: 'am' }), 'am');

// 3. The wrappers leaves.js keeps answer through the object
assert.strictEqual(sb.leaveDaysInYear(spanning, 2027), 2);
assert.strictEqual(sb.leaveDaysInRange(spanning, '2027-01-01', '2027-12-31'), 2);
assert.strictEqual(sb.leaveHalfDaySide({ halfDaySide: 'am' }), 'am');
assert.strictEqual(sb.leaveHalfDaySide({}), 'pm');

// 4. A balance calculation runs end to end, which is what used to blow the stack
const users = [{ id: 'u1', name: 'Rep One', role: 'medical_rep', leaveBalance: { annual: 21, sick: 7, emergency: 6 } }];
const leaves = [
  { id: 'l1', userId: 'u1', type: 'annual', status: 'approved', days: 3, startDate: '2026-12-31', endDate: '2027-01-03' },
  { id: 'l2', userId: 'u1', type: 'annual', status: 'approved', dayDuration: 'half', halfDaySide: 'am', days: 0.5, startDate: '2026-06-03', endDate: '2026-06-03' },
];
sb.store.users.getAll = () => users;
sb.store.leaves.getAll = () => leaves;
sb.currentUser = users[0];
let threw = null;
try {
  sb.calculateBalances();
} catch (e) {
  threw = e;
}
assert.strictEqual(threw, null, 'calculateBalances must not throw: ' + (threw && threw.message));

// 5. And the overlap check, which also reads the side, runs on the real pair
const clash = sb.findLeaveOverlap({ startDate: '2026-06-03', endDate: '2026-06-03', isHalfDay: true, halfDaySide: 'pm' }, leaves, 'u1');
assert.strictEqual(clash, null, 'a pm request beside an am leave is allowed');

// 6. No page script may declare a name that app.js also declares as a top-level function
const appSrc = fs.readFileSync(path.resolve(__dirname, '../js/core-time.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-default-data.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-persistence.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-helpers.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-engines.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-nav.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-shell.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/app.js'), 'utf8');
const leavesSrc = fs.readFileSync(path.resolve(__dirname, '../js/leaves.js'), 'utf8');
const topLevelFns = (src) => {
  const names = new Set();
  src.split('\n').forEach((line) => {
    const m = line.match(/^function ([A-Za-z_$][\w$]*)\(/);
    if (m) names.add(m[1]);
  });
  return names;
};
const appFns = topLevelFns(appSrc);
const shared = [...topLevelFns(leavesSrc)].filter((n) => appFns.has(n));
// getEmployeeLeaveRollover is a known duplicate that predates this work: leaves.js
// carries a full copy that shadows app.js's on this page. It is not a recursion risk
// because neither copy calls through window, and it is listed in the dead-code report
// rather than changed here. Anything else appearing in this list is new and suspect.
assert.deepStrictEqual(shared, ['getEmployeeLeaveRollover'],
  'unexpected duplicate top-level declaration(s) between app.js and leaves.js: ' + shared.join(', '));
for (const name of shared) {
  assert.ok(!new RegExp('typeof window\\.' + name + ' === "function"').test(leavesSrc),
    name + ' must not call itself through window: that is the recursion this test exists for');
}

console.log('PASS: the two files load in page order and every leave rule answers without recursing');
