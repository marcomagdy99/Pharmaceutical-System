'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Leaves: a half day carries a side, am or pm, and two halves on one date are a full day ===');

const leavesSrc = fs.readFileSync(path.resolve(__dirname, '../js/leaves-core.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/leaves.js'), 'utf8');
const appSrc = fs.readFileSync(path.resolve(__dirname, '../js/core-time.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-default-data.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-persistence.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-helpers.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-engines.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-nav.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-shell.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/app.js'), 'utf8');
const html = fs.readFileSync(path.resolve(__dirname, '../leaves.html'), 'utf8');

function grab(src, name) {
  const m = src.match(new RegExp('function ' + name + '\\([^)]*\\) \\{[\\s\\S]*?\\n\\}'));
  assert.ok(m, name + ' must exist');
  return m[0];
}

// 1. The form offers the side, with am/pm values, only for a half day
assert.ok(/id="halfDaySideGroup"[^>]*style="display: none"/.test(html), 'the side choice starts hidden');
assert.ok(/name="leaveHalfDaySide" value="am"/.test(html), 'the morning choice is am');
assert.ok(/name="leaveHalfDaySide" value="pm" checked/.test(html), 'the afternoon choice is pm, and is the default');
assert.ok(!/name="leaveHalfDaySide" value="(morning|afternoon)"/.test(html), 'nothing writes morning or afternoon as a value');
assert.ok(/sideGroup\.style\.display = durationType === "half" \? "" : "none";/.test(leavesSrc),
  'the side choice is shown only for a half day');

// 2. The record stores the side, and only for a half day
assert.ok(/halfDaySide: durationType === "half" \? getSelectedHalfDaySide\(\) : null,/.test(leavesSrc),
  'the leave carries halfDaySide, null for a full day');
assert.ok(/return picked === "am" \|\| picked === "morning" \? "am" : "pm";/.test(leavesSrc),
  'the picked side is am or pm');

// 3. Reading the side: am/pm stored, older spellings tolerated, company setting next, pm last
const app = new Function('window', grab(appSrc, 'getLeaveHalfDaySide') + '\nreturn getLeaveHalfDaySide;')({});
assert.strictEqual(app({ halfDaySide: 'am' }), 'am');
assert.strictEqual(app({ halfDaySide: 'pm' }), 'pm');
assert.strictEqual(app({ halfDaySide: 'morning' }), 'am', 'the older spelling is read as am');
assert.strictEqual(app({ halfDaySide: 'afternoon' }), 'pm', 'the older spelling is read as pm');
assert.strictEqual(app({}), 'pm', 'no side and no setting is the pm half');
assert.strictEqual(app({}, { halfDayPart: 'am' }), 'am', 'a leave with no side follows the company setting');
assert.strictEqual(app({}, { halfDayPart: 'morning' }), 'am', 'an older company setting is read as am');
assert.strictEqual(app({ halfDaySide: 'pm' }, { halfDayPart: 'am' }), 'pm', 'the leave itself wins over the company setting');

// 4. The overlap check. The side rule lives in app.js, so the harness wires the two
// files together the way the page does, through window.PharmaLeaveRules.
const appSide = new Function('window', grab(appSrc, 'getLeaveHalfDaySide') + '\nreturn getLeaveHalfDaySide;')({});
const overlap = new Function('window',
  grab(leavesSrc, 'leaveHalfDaySide') + '\n' + grab(leavesSrc, 'findLeaveOverlap') + '\nreturn findLeaveOverlap;'
)({ PharmaLeaveRules: { halfDaySide: appSide } });
const amLeave = { userId: 'u1', status: 'approved', type: 'annual', dayDuration: 'half', halfDaySide: 'am', days: 0.5, startDate: '2026-06-03', endDate: '2026-06-03' };
const request = (side) => ({ startDate: '2026-06-03', endDate: '2026-06-03', isHalfDay: true, halfDaySide: side });

assert.strictEqual(overlap(request('pm'), [amLeave], 'u1'), null, 'an afternoon half day next to a morning one is allowed');
assert.ok(overlap(request('am'), [amLeave], 'u1'), 'the same half twice is a clash');
assert.ok(overlap({ startDate: '2026-06-03', endDate: '2026-06-03', isHalfDay: false }, [amLeave], 'u1'),
  'a full day over a half day is a clash');
assert.ok(overlap(request('pm'), [{ ...amLeave, halfDaySide: 'am', startDate: '2026-06-01', endDate: '2026-06-05' }], 'u1'),
  'a half day inside a longer leave is a clash');
assert.strictEqual(overlap(request('pm'), [amLeave], 'u2'), null, 'another user\'s leave is not this user\'s clash');
assert.strictEqual(overlap(request('am'), [{ ...amLeave, status: 'rejected' }], 'u1'), null, 'a rejected leave does not clash');
// A leave written before the side existed counts as the pm half
const legacyHalf = { userId: 'u1', status: 'approved', type: 'annual', dayDuration: 'half', days: 0.5, startDate: '2026-06-03', endDate: '2026-06-03' };
assert.strictEqual(overlap(request('am'), [legacyHalf], 'u1'), null, 'a side-less leave is the pm half, so an am request fits beside it');
assert.ok(overlap(request('pm'), [legacyHalf], 'u1'), 'and a pm request clashes with it');

// 5. The label says which half
assert.ok(/leaveHalfDaySide\(l\) === "am" \? "AM Half-Day" : "PM Half-Day"/.test(leavesSrc),
  'the leave lists name the half');

// 6. The three rules are declared once, in app.js, and reached through the object
for (const name of ['getLeaveDaysInYear', 'getLeaveDaysInRange', 'getLeaveHalfDaySide']) {
  assert.ok(!new RegExp('function ' + name + '\\(').test(leavesSrc),
    name + ' must not be declared in leaves.js: a top-level declaration there shadows app.js and the guard calls itself');
}
assert.ok(/window\.PharmaLeaveRules = \{/.test(appSrc), 'app.js exposes the rules under one name');
assert.ok(/return window\.PharmaLeaveRules\.daysInYear\(leave, year\);/.test(leavesSrc), 'leaves.js calls through it');

console.log('PASS: a half-day leave carries am or pm, and two different halves on one date do not clash');
