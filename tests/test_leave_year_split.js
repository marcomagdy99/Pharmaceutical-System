'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Reports 15: a leave that spans New Year is charged to each year for its own days ===');

const root = path.resolve(__dirname, '..');
const appSrc = fs.readFileSync(path.join(root, 'js/core-time.js'), 'utf8') + fs.readFileSync(path.join(root, 'js/core-default-data.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-persistence.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-helpers.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-engines.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-nav.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-shell.js'), 'utf8') + fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
const leavesSrc = fs.readFileSync(path.join(root, 'js/leaves.js'), 'utf8');

function extract(src, name) {
  const start = src.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name + ' must exist');
  let depth = 0;
  let i = src.indexOf('{', start);
  const open = i;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) break; }
  }
  return src.slice(start, i + 1);
}

// Load app.js's helpers and rollover with a stubbed window
function loadAppHelpers(settings, leaves, users) {
  const code = ['getLeaveDaysInRange', 'countLeaveWorkingDays', 'getLeaveDaysInYear', 'getEmployeeLeaveRollover']
    .map((n) => extract(appSrc, n)).join('\n');
  const win = {
    store: {
      companySettings: { get: () => settings },
      users: { getAll: () => users },
      leaves: { getAll: () => leaves },
      publicHolidays: { getAll: () => [] },
    },
    getSystemDate: () => new Date('2027-01-10T10:00:00'),
    getSystemTodayStr: () => '2027-01-10',
  };
  return new Function('window', code + '\nreturn { getLeaveDaysInRange, getLeaveDaysInYear, getEmployeeLeaveRollover };')(win);
}

// 2026-12-31 Thursday, 2027-01-01 Friday, 2027-01-02 Saturday, 2027-01-03 Sunday
const spanning = { startDate: '2026-12-31', endDate: '2027-01-03', days: 3, type: 'annual', status: 'approved', userId: 'u1' };
const settings = { secondaryWeekendDay: 'none', allowLeaveRollover: true, leaveRolloverMaxDays: 0, leaveRolloverGraceMonths: 3 };
const users = [{ id: 'u1', leaveBalance: { annual: 21 } }];
const api = loadAppHelpers(settings, [spanning], users);

// 1. Each year gets its own days
assert.strictEqual(api.getLeaveDaysInYear(spanning, 2026), 1, '2026 is charged the one working day it holds');
assert.strictEqual(api.getLeaveDaysInYear(spanning, 2027), 2, '2027 is charged its two working days');
assert.strictEqual(api.getLeaveDaysInYear(spanning, 2028), 0, 'a year the leave does not touch is charged nothing');

// 2. A leave wholly inside one year keeps its approved count and does not spill
const inside = { startDate: '2026-11-02', endDate: '2026-11-06', days: 5, type: 'annual', status: 'approved', userId: 'u1' };
assert.strictEqual(api.getLeaveDaysInYear(inside, 2026), 5);
assert.strictEqual(api.getLeaveDaysInYear(inside, 2027), 0);

// 3. A half day stays half a day, in its own year only
const halfDay = { startDate: '2026-12-31', endDate: '2026-12-31', days: 0.5, durationType: 'half', type: 'annual', status: 'approved', userId: 'u1' };
assert.strictEqual(api.getLeaveDaysInYear(halfDay, 2026), 0.5);
assert.strictEqual(api.getLeaveDaysInYear(halfDay, 2027), 0);

// 4. Days that fall on a rest day are not invented for the new year
const intoFriday = { startDate: '2026-12-30', endDate: '2027-01-01', days: 2, type: 'annual', status: 'approved', userId: 'u1' };
assert.strictEqual(api.getLeaveDaysInYear(intoFriday, 2026), 2, 'the Wednesday and the Thursday');
assert.strictEqual(api.getLeaveDaysInYear(intoFriday, 2027), 0, 'the Friday is a rest day, so 2027 holds no leave days');

// 5. A record with no dates cannot be placed in a year
assert.strictEqual(api.getLeaveDaysInYear({ days: 2 }, 2027), null);

// 6. The carry-over no longer absorbs the whole leave
const rollover = api.getEmployeeLeaveRollover('u1', 2027);
assert.strictEqual(rollover.initialCarriedOver, 20, 'only one day of the leave is charged to 2026');
assert.strictEqual(rollover.consumedFromRollover, 2, 'the two days in 2027 come out of the new year first');
assert.strictEqual(rollover.remainingRollover, 18);

// The old rule charged all three days to 2026 and none to 2027
const oldWay = 21 - 3;
assert.strictEqual(oldWay, 18, 'the old carry-over was 18 instead of 20');

// 7. leaves.js reads the same years and no longer filters by the start date
assert.ok(/const daysThisYear = leaveDaysInYear\(l, currentYearStr\);/.test(leavesSrc),
  'the leave balance and the request check must use the per-year day count');
assert.ok(!/leaveYear !== currentYearStr/.test(leavesSrc), 'the start-date year filter must be gone');
assert.ok(!/startDate\.startsWith\(prevYearStr\)/.test(leavesSrc), 'the previous-year charge must not key on the start date');
assert.ok(!/startDate\.startsWith\(currentYearStr\)/.test(leavesSrc), 'nor the current-year charge');
assert.ok(!/startDate\.startsWith\(prevYearStr\)/.test(appSrc), 'the copy in app.js must be fixed too');
assert.ok(/window\.getLeaveDaysInRange = getLeaveDaysInRange;/.test(appSrc), 'app.js exposes the helper for pages without leaves.js');

// 8. leaves.js uses the shared helper when it is loaded, and its own day counter otherwise
assert.ok(/return window\.PharmaLeaveRules\.daysInRange\(leave, fromStr, toStr\);/.test(leavesSrc),
  'leaves.js calls the shared rules rather than carrying its own copy');
assert.ok(/window\.PharmaLeaveRules = \{/.test(appSrc), 'and app.js is where they live');

console.log('PASS: a New Year leave is charged to each year for its own days');
