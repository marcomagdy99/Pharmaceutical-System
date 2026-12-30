'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const { computeLeaveBalance, leaveDaysInYear } = require('../backend/src/utils/leaveBalance');

console.log('=== Leaves: two halves on one date are one day, and a visit inside a leave does not count ===');

const appSrc = fs.readFileSync(path.resolve(__dirname, '../js/core-time.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-default-data.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-persistence.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-helpers.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-engines.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-nav.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-shell.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/app.js'), 'utf8');
const sopsSrc = fs.readFileSync(path.resolve(__dirname, '../js/sops-report.js'), 'utf8');
const missingSrc = fs.readFileSync(path.resolve(__dirname, '../js/missing-days-report.js'), 'utf8');

function grab(src, name) {
  const m = src.match(new RegExp('function ' + name + '\\([^)]*\\) \\{[\\s\\S]*?\\n\\}'));
  assert.ok(m, name + ' must exist');
  return m[0];
}

// --- 1. The per-year split and the balance: two halves are two 0.5s, which is one day
const client = new Function('window', ['getLeaveDaysInRange', 'countLeaveWorkingDays', 'getLeaveDaysInYear'].map((n) => grab(appSrc, n)).join('\n')
  + '\nreturn { getLeaveDaysInYear };')({ store: { companySettings: { get: () => ({ secondaryWeekendDay: 'none' }) }, publicHolidays: { getAll: () => [] } } });
const amHalf = { type: 'annual', status: 'approved', dayDuration: 'half', halfDaySide: 'am', days: 0.5, startDate: '2026-06-03', endDate: '2026-06-03' };
const pmHalf = { ...amHalf, halfDaySide: 'pm' };
assert.strictEqual(client.getLeaveDaysInYear(amHalf, 2026), 0.5);
assert.strictEqual(client.getLeaveDaysInYear(pmHalf, 2026), 0.5);
assert.strictEqual(client.getLeaveDaysInYear(amHalf, 2026) + client.getLeaveDaysInYear(pmHalf, 2026), 1,
  'the client balance adds the two halves to one day');

const calendar = { companySettings: { secondaryWeekendDay: 'none' }, publicHolidays: [] };
assert.strictEqual(leaveDaysInYear(amHalf, 2026, calendar) + leaveDaysInYear(pmHalf, 2026, calendar), 1);
assert.strictEqual(computeLeaveBalance({ annual: 21 }, [amHalf, pmHalf], 2026, calendar).annual, 20,
  'the server charges one day for the pair, not 1.5');

// --- 2. Missing days: the per-date weight is capped, so the second half is not dropped
assert.ok(/const vacationWeights = new Map\(\);/.test(missingSrc), 'missing days must accumulate weight per date');
assert.ok(/const addWeight = Math\.min\(dayWeight - occupied - alreadyCharged, isHalfDay \? 0\.5 : dayWeight\);/.test(missingSrc),
  'and cap the day at its own weight');

// --- 3. SOPS: a leave closes the visits inside it, a half day only its own half
const sopsNames = ['getSopsHalfDayOffPart', 'getSopsDayOffPart', 'getSopsVisitHalf', 'isSopsPharmacyVisit', 'isSopsVisitCounted', 'getSopsLeaveClosedHalves', 'isSopsVisitInsideLeave'];
const sops = new Function('window', sopsNames.map((n) => grab(sopsSrc, n)).join('\n') + '\nreturn {' + sopsNames.join(',') + '};')({
  getLeaveHalfDaySide: (l) => (String((l && l.halfDaySide) || '').toLowerCase() === 'am' ? 'am' : 'pm'),
});

const wednesday = '2026-06-03';
const morningVisit = { date: wednesday, time: '10:30' };
const afternoonVisit = { date: wednesday, time: '15:00' };

// A morning leave: the morning visit is inside it, the afternoon visit is not
assert.strictEqual(sops.isSopsVisitInsideLeave(morningVisit, [amHalf]), true, 'a visit inside the am leave does not count');
assert.strictEqual(sops.isSopsVisitInsideLeave(afternoonVisit, [amHalf]), false, 'a visit in the working half still counts');

// A pm leave is the mirror image
assert.strictEqual(sops.isSopsVisitInsideLeave(afternoonVisit, [pmHalf]), true);
assert.strictEqual(sops.isSopsVisitInsideLeave(morningVisit, [pmHalf]), false);

// Both halves on the date close the whole day
assert.strictEqual(sops.isSopsVisitInsideLeave(morningVisit, [amHalf, pmHalf]), true);
assert.strictEqual(sops.isSopsVisitInsideLeave(afternoonVisit, [amHalf, pmHalf]), true);
assert.strictEqual(sops.isSopsVisitInsideLeave({ date: wednesday }, [amHalf, pmHalf]), true,
  'with the whole day closed, a visit with no time cannot be rescued either');

// A leave on another date does not touch this one
assert.strictEqual(sops.isSopsVisitInsideLeave(morningVisit, [{ ...amHalf, startDate: '2026-06-04', endDate: '2026-06-04' }]), false);

// A full-day leave closes the whole date, whatever time the visit carries
const fullDayLeave = { type: 'annual', status: 'approved', dayDuration: 'full', days: 1, startDate: wednesday, endDate: wednesday };
assert.strictEqual(sops.isSopsVisitInsideLeave(morningVisit, [fullDayLeave]), true, 'a visit during a full-day leave does not count');
assert.strictEqual(sops.isSopsVisitInsideLeave(afternoonVisit, [fullDayLeave]), true);
assert.strictEqual(sops.isSopsVisitInsideLeave({ date: wednesday }, [fullDayLeave]), true,
  'an undated visit is closed too: the whole date is off');
assert.strictEqual(sops.isSopsVisitInsideLeave(morningVisit, [{ ...fullDayLeave, startDate: '2026-06-01', endDate: '2026-06-05' }]), true,
  'every date inside a multi-day leave is closed');
assert.strictEqual(sops.isSopsVisitInsideLeave({ date: '2026-06-09', time: '10:00' }, [fullDayLeave]), false,
  'a date the leave does not cover is untouched');

// A visit with no time is kept when only one half is closed
assert.strictEqual(sops.isSopsVisitInsideLeave({ date: wednesday }, [amHalf]), false,
  'an undated visit is not thrown away for a half it cannot be placed in');

// --- 4. SOPS still deducts 0.5 of net working days for a half-day leave
assert.ok(/isHalfLeave/.test(sopsSrc) && /reqWeight = isHalfLeave \? 0\.5 : maxWeight/.test(sopsSrc),
  'the net working days still lose half a day for a half-day leave');

// --- 5. The report uses the new rule alongside the rest-day rule
assert.ok(/&& !isSopsVisitInsideLeave\(v, userApprovedLeaves\)/.test(sopsSrc),
  'the SOPs actual side must drop visits made inside the leave half');

console.log('PASS: two halves are one day everywhere, and a visit inside the leave half no longer counts');
