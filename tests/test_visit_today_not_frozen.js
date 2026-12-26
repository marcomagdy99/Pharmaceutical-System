'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Reports 5: the visits page does not freeze "today" at load ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/visits-core.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/visits-data.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/visits-export.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/visits.js'), 'utf8');

// 1. The date is computed on demand, not captured once at load
assert.ok(!/^const todayStr =/m.test(src), 'today must not be a module-level constant');
const match = src.match(/function getTodayStr\(\) \{[\s\S]*?\n\}/);
assert.ok(match, 'getTodayStr must exist');

let clock = '2026-12-21';
const sandbox = {
  window: { getSystemTodayStr: () => clock },
  Date,
  String
};
const getTodayStr = new Function('window', `${match[0]}\nreturn getTodayStr;`)(sandbox.window);

// 2. Two calls an "overnight" apart return two different days
assert.strictEqual(getTodayStr(), '2026-12-21');
clock = '2026-12-22';
assert.strictEqual(getTodayStr(), '2026-12-22', 'a page left open overnight must pick up the new day');

// 3. Callers read it through the function
assert.ok(/getTodayStr\(\)/.test(src), 'the page must call getTodayStr()');
assert.ok(!/typeof todayStr !== "undefined"/.test(src), 'no stale snapshot fallback may remain');

console.log('PASS: today is read when it is used');
