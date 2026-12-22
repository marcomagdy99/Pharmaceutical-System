'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Leave form: a half day locks the end date to the start date ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/leaves.js'), 'utf8');

function grab(name) {
  const m = src.match(new RegExp('function ' + name + '\\([^)]*\\) \\{[\\s\\S]*?\\n\\}'));
  assert.ok(m, name + ' must exist');
  return m[0];
}

// 1. The helper exists and does what the label says
const body = grab('syncLeaveEndDateToDuration');
assert.ok(/endInput\.disabled = true;/.test(body), 'a half day must disable the end date');
assert.ok(/if \(startInput\) endInput\.value = startInput\.value \|\| "";/.test(body), 'and take the start date as its value');
assert.ok(/endInput\.disabled = false;/.test(body), 'a full day must give the end date back');

// 2. It runs whenever the duration or the dates change
assert.ok(/syncLeaveEndDateToDuration\(\);/.test(grab('calcDays')), 'calcDays must keep the two in step');
const onChange = src.match(/onDurationTypeChange\(\) \{[\s\S]*?\n  \},/);
assert.ok(onChange && /syncLeaveEndDateToDuration\(\);/.test(onChange[0]), 'picking Half Day must apply it immediately');

// 3. Behaviour
function makeDocument(startValue) {
  const els = {
    startDate: { value: startValue, disabled: false },
    endDate: { value: '', disabled: false },
  };
  return {
    els,
    getElementById: (id) => els[id] || null,
    querySelector: (sel) => (sel.indexOf('leaveDurationType') >= 0 ? { value: makeDocument.duration } : null),
  };
}
const load = new Function('document', 'window', body + '\nreturn syncLeaveEndDateToDuration;');
const run = (doc) => load(doc, {})();

makeDocument.duration = 'half';
const docHalf = makeDocument('2026-06-03');
docHalf.els.endDate.value = '2026-06-09';
run(docHalf);
assert.strictEqual(docHalf.els.endDate.disabled, true, 'half day: end date disabled');
assert.strictEqual(docHalf.els.endDate.value, '2026-06-03', 'half day: end date is the start date');

makeDocument.duration = 'full';
const docFull = makeDocument('2026-06-03');
docFull.els.endDate.value = '2026-06-09';
run(docFull);
assert.strictEqual(docFull.els.endDate.disabled, false, 'full day: end date editable again');
assert.strictEqual(docFull.els.endDate.value, '2026-06-09', 'full day: the end date the user picked is kept');

makeDocument.duration = 'half';
const docEmpty = makeDocument('');
run(docEmpty);
assert.strictEqual(docEmpty.els.endDate.value, '', 'no start date yet: the end date stays empty rather than holding a stale date');

console.log('PASS: the half-day form locks the end date to the start date');
