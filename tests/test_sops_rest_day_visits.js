'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Reports 16: rest days count for nothing, a half-day holiday only takes its own half ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/sops-report.js'), 'utf8');

function grab(name) {
  const m = src.match(new RegExp('function ' + name + '\\([^)]*\\) \\{[\\s\\S]*?\\n\\}'));
  assert.ok(m, name + ' must exist');
  return m[0];
}
const names = ['getSopsHalfDayOffPart', 'getSopsDayOffPart', 'getSopsVisitHalf', 'isSopsPharmacyVisit', 'isSopsVisitCounted'];
const sops = new Function(
  names.map(grab).join('\n') + '\nreturn {' + names.join(',') + '};'
)();

// 2026-12-21 Monday, 12-23 Wednesday, 12-24 Thursday, 12-25 Friday, 12-26 Saturday
const monday = '2026-12-21';
const wednesday = '2026-12-23';
const thursday = '2026-12-24';
const friday = '2026-12-25';
const saturday = '2026-12-26';

const settings = (extra) => Object.assign({ secondaryWeekendDay: 'none', secondaryWeekendMode: 'full_day' }, extra || {});
const morningVisit = (date) => ({ date, time: '10:30' });
const afternoonVisit = (date) => ({ date, time: '15:00' });
const undatedVisit = (date) => ({ date });
const count = (visit, cfg, holidays) => sops.isSopsVisitCounted(visit, cfg, holidays);

// 1. A full rest day excludes both halves
assert.strictEqual(sops.getSopsDayOffPart(friday, settings(), []), 'all');
assert.strictEqual(count(morningVisit(friday), settings(), []), false, 'no morning visit counts on a Friday');
assert.strictEqual(count(afternoonVisit(friday), settings(), []), false, 'no afternoon visit counts on a Friday');
assert.strictEqual(count(morningVisit(saturday), settings({ secondaryWeekendDay: 'saturday' }), []), false,
  'a full second weekend day excludes the whole day');
assert.strictEqual(count(afternoonVisit(saturday), settings({ secondaryWeekendDay: 'saturday' }), []), false);

// 2. A morning half-day excludes the morning and counts the afternoon
const morningHalfHoliday = [{ date: monday, duration: 'half', part: 'am' }];
assert.strictEqual(sops.getSopsDayOffPart(monday, settings(), morningHalfHoliday), 'am');
assert.strictEqual(count(morningVisit(monday), settings(), morningHalfHoliday), false, 'the morning half is off');
assert.strictEqual(count(afternoonVisit(monday), settings(), morningHalfHoliday), true, 'the afternoon still counts');

// 3. An afternoon half-day excludes the afternoon and counts the morning
const afternoonHalfHoliday = [{ date: monday, duration: 'half', part: 'pm' }];
assert.strictEqual(sops.getSopsDayOffPart(monday, settings(), afternoonHalfHoliday), 'pm');
assert.strictEqual(count(morningVisit(monday), settings(), afternoonHalfHoliday), true, 'the morning still counts');
assert.strictEqual(count(afternoonVisit(monday), settings(), afternoonHalfHoliday), false, 'the afternoon half is off');

// 4. A normal working day counts everything
assert.strictEqual(sops.getSopsDayOffPart(wednesday, settings(), []), null);
assert.strictEqual(count(morningVisit(wednesday), settings(), []), true);
assert.strictEqual(count(afternoonVisit(wednesday), settings(), []), true);
assert.strictEqual(count(undatedVisit(wednesday), settings(), []), true);

// 5. The second weekend half day keeps the app's existing PM-off mode
const pmOnly = settings({ secondaryWeekendDay: 'thursday', secondaryWeekendMode: 'pm_only' });
assert.strictEqual(sops.getSopsDayOffPart(thursday, pmOnly, []), 'pm');
assert.strictEqual(count(morningVisit(thursday), pmOnly, []), true, 'morning work on a PM-off day counts');
assert.strictEqual(count(afternoonVisit(thursday), pmOnly, []), false);

// 6. A generic half-day setting carries the side for every half day, and the older
// morning/afternoon spellings are still read as am/pm without ever being written
assert.strictEqual(sops.getSopsDayOffPart(monday, settings(), [{ date: monday, duration: 'half', part: 'morning' }]), 'am',
  'a record still holding morning reads as am');
assert.strictEqual(sops.getSopsDayOffPart(monday, settings({ halfDayPart: 'afternoon' }), [{ date: monday, duration: 'half' }]), 'pm',
  'a setting still holding afternoon reads as pm');
assert.strictEqual(sops.getSopsDayOffPart(monday, settings({ halfDayPart: 'am' }), morningHalfHoliday), 'am',
  'the holiday record wins over the company default');
assert.strictEqual(sops.getSopsDayOffPart(monday, settings({ halfDayPart: 'am' }), [{ date: monday, duration: 'half' }]), 'am',
  'a half holiday with no side of its own takes the company setting');
assert.strictEqual(sops.getSopsDayOffPart(monday, settings(), [{ date: monday, duration: 'half' }]), 'pm',
  'with nothing configured, the half day is the PM half, as everywhere else in the app');

// 7. An undated visit is not discarded for a half day it cannot be placed in
assert.strictEqual(count(undatedVisit(monday), settings(), afternoonHalfHoliday), true);

// 8. A full holiday still takes the whole day, and an unknown time is not rescued from it
assert.strictEqual(count(morningVisit(monday), settings(), [{ date: monday, duration: 'full' }]), false);
assert.strictEqual(count(undatedVisit(monday), settings(), [{ date: monday, duration: 'full' }]), false);

// 9. The target side is unchanged: half a day for a half day, a full day for a full one
assert.ok(/statutoryWorkingDays \+= 0\.5;/.test(src), 'a half day contributes half a working day to the target');
assert.ok(/weekendDaysCount \+= 0\.5;/.test(src), 'and half a weekend day');
assert.ok(/holidayMatch\.duration === 'half'/.test(src), 'a half holiday is still the half-day case on the target side');

// 10. The report filters through the new helper
assert.ok(/\(v\) => isSopsVisitCounted\(v, sopsSettings, sopsHolidays\)/.test(src),
  'the SOPs actual side must use the counted-visit rule');
assert.ok(!/isSopsRestDay/.test(src), 'the old whole-day-only rule is gone');

console.log('PASS: rest days exclude everything, a half-day holiday excludes only its own half');
