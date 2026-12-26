'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const { computeLeaveBalance, leaveDaysInYear, countLeaveWorkingDays } = require('../backend/src/utils/leaveBalance');

console.log('=== Leave balance on the server: a New Year leave is charged to each year for its own days ===');

// The client's per-year split, loaded the same way the app runs it
const appSrc = fs.readFileSync(path.resolve(__dirname, '../js/core-time.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-default-data.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-persistence.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-helpers.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-engines.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-nav.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-shell.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/app.js'), 'utf8');
function grab(name) {
  const m = appSrc.match(new RegExp('function ' + name + '\\([^)]*\\) \\{[\\s\\S]*?\\n\\}'));
  assert.ok(m, name + ' must exist');
  return m[0];
}
function loadClient(companySettings, publicHolidays) {
  const code = ['getLeaveDaysInRange', 'countLeaveWorkingDays', 'getLeaveDaysInYear'].map(grab).join('\n');
  const win = { store: { companySettings: { get: () => companySettings }, publicHolidays: { getAll: () => publicHolidays } } };
  return new Function('window', code + '\nreturn { getLeaveDaysInYear };')(win);
}

// 2026-12-31 Thursday, 2027-01-01 Friday, 01-02 Saturday, 01-03 Sunday, 01-06 Wednesday
const spanning = { type: 'annual', status: 'approved', days: 3, startDate: '2026-12-31', endDate: '2027-01-03' };
const calendar = { companySettings: { secondaryWeekendDay: 'none' }, publicHolidays: [] };

// 1. Each year is charged its own days
assert.strictEqual(leaveDaysInYear(spanning, 2026, calendar), 1, '2026 holds one working day');
assert.strictEqual(leaveDaysInYear(spanning, 2027, calendar), 2, '2027 holds two');
assert.strictEqual(leaveDaysInYear(spanning, 2028, calendar), 0, 'a year the leave does not touch is charged nothing');

// 2. The balance itself: 21 days of annual leave, three of them across the boundary
const bal2026 = computeLeaveBalance({ annual: 21 }, [spanning], 2026, calendar);
const bal2027 = computeLeaveBalance({ annual: 21 }, [spanning], 2027, calendar);
assert.strictEqual(bal2026.annual, 20, '2026 is charged the one day it holds, not all three');
assert.strictEqual(bal2027.annual, 19, '2027 is charged its two days');

// 3. The server and the client agree on the same leave, year by year
const cases = [
  { leave: spanning, settings: { secondaryWeekendDay: 'none' }, holidays: [] },
  { leave: spanning, settings: { secondaryWeekendDay: 'saturday', secondaryWeekendMode: 'full_day' }, holidays: [] },
  { leave: { ...spanning, endDate: '2027-01-06' }, settings: { secondaryWeekendDay: 'none' }, holidays: [{ date: '2027-01-06', duration: 'full' }] },
  { leave: { ...spanning, endDate: '2027-01-06' }, settings: { secondaryWeekendDay: 'none' }, holidays: [{ date: '2027-01-06', duration: 'half' }] },
  { leave: { ...spanning, endDate: '2027-01-06' }, settings: { secondaryWeekendDay: 'thursday', secondaryWeekendMode: 'pm_only' }, holidays: [] },
];
for (const c of cases) {
  const client = loadClient(c.settings, c.holidays);
  const cal = { companySettings: c.settings, publicHolidays: c.holidays };
  for (const year of [2026, 2027]) {
    assert.strictEqual(leaveDaysInYear(c.leave, year, cal), client.getLeaveDaysInYear(c.leave, year),
      'server and client must agree for ' + year + ' with ' + JSON.stringify(c.settings) + ' / ' + JSON.stringify(c.holidays));
  }
}

// 4. A leave wholly inside the year keeps the days it was approved with
assert.strictEqual(leaveDaysInYear({ days: 5, startDate: '2026-11-02', endDate: '2026-11-06' }, 2026, calendar), 5);
assert.strictEqual(computeLeaveBalance({ annual: 21 }, [{ type: 'annual', status: 'approved', days: 5, startDate: '2026-11-02', endDate: '2026-11-06' }], 2026, calendar).annual, 16);

// 5. A half day is half a day, in its own year only
const halfDay = { type: 'annual', status: 'approved', days: 0.5, dayDuration: 'half', startDate: '2026-12-31', endDate: '2026-12-31' };
assert.strictEqual(leaveDaysInYear(halfDay, 2026, calendar), 0.5);
assert.strictEqual(leaveDaysInYear(halfDay, 2027, calendar), 0);
assert.strictEqual(computeLeaveBalance({ annual: 21 }, [halfDay], 2026, calendar).annual, 20.5);

// 6. The rest of the balance behaves as before
const mixed = computeLeaveBalance({ annual: 21, sick: 7 }, [
  { type: 'annual', status: 'approved', days: 3, startDate: '2026-04-10', endDate: '2026-04-12' },
  { type: 'annual', status: 'pending', days: 2, startDate: '2026-10-01', endDate: '2026-10-02' },
  { type: 'sick', status: 'approved', days: 1, startDate: '2026-05-04', endDate: '2026-05-04' },
  { type: 'annual', status: 'approved', days: 4, startDate: '2025-11-01', endDate: '2025-11-04' },
], 2026, calendar);
assert.strictEqual(mixed.annual, 18, 'only approved days inside the year are charged');
assert.strictEqual(mixed.sick, 6);

// 7. A record with no usable dates is charged as before rather than dropped
assert.strictEqual(computeLeaveBalance({ annual: 21 }, [{ type: 'annual', status: 'approved', days: 2 }], 2026, calendar).annual, 19);

// 8. The calendar the scope passes in is the one from the payload
const scopeSrc = fs.readFileSync(path.resolve(__dirname, '../backend/src/utils/masterScope.js'), 'utf8');
assert.ok(/computeLeaveBalance\(entry\.leaveBalance, userLeaves, currentYear, leaveCalendar\)/.test(scopeSrc),
  'the scoped balance must be computed against the payload calendar');
assert.ok(/publicHolidays: Array\.isArray\(payload\.publicHolidays\) \? payload\.publicHolidays : \[\]/.test(scopeSrc),
  'and must carry the public holidays');

// 9. Working days only: the counter skips Friday and holidays
assert.strictEqual(countLeaveWorkingDays('2026-12-28', '2027-01-06', calendar), 9, 'Friday 1 Jan is skipped, the rest count');
assert.strictEqual(countLeaveWorkingDays('2026-12-28', '2027-01-06', { companySettings: {}, publicHolidays: [{ date: '2027-01-04', duration: 'full' }] }), 8);
assert.strictEqual(countLeaveWorkingDays('2026-12-28', '2027-01-06', { companySettings: {}, publicHolidays: [{ date: '2027-01-04', duration: 'half' }] }), 8.5);

console.log('PASS: the server charges a New Year leave to each year for its own days, and matches the client');
