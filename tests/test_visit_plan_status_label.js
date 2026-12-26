'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Reports 4: an executed planned visit is not "Actual without Plan" ===');

function extract(file, name) {
  const src = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
  const match = src.match(new RegExp(`function ${name}\\(v\\) \\{[\\s\\S]*?\\n\\}`));
  assert.ok(match, `${name} must exist in ${file}`);
  return new Function(`${match[0]}\nreturn ${name};`)();
}

const label = extract('js/visits-data.js', 'getPlanStatusLabel');
const badge = extract('js/timeline-report.js', 'getTimelinePlanBadge');

// 1. Planned and executed reads as such, in the CSV and on the timeline
assert.strictEqual(label({ planId: 'plan_1', status: 'completed' }), 'Planned & Executed');
assert.strictEqual(badge({ planId: 'plan_1', status: 'completed' }).label, 'Planned & Executed');

// 2. A plan that was not executed yet is just planned
assert.strictEqual(label({ source: 'plan', status: 'planned' }), 'Planned');
assert.strictEqual(badge({ source: 'plan', status: 'planned' }).label, 'Planned');

// 3. A visit with no plan behind it is the actual-without-plan case
assert.strictEqual(label({ status: 'completed' }), 'Actual without Plan');
assert.strictEqual(badge({ status: 'completed' }).label, 'Actual without Plan');
assert.strictEqual(badge({ status: 'completed' }).cls, 'actual');

// 4. A planned-and-executed visit keeps the planned styling, not the actual one
assert.strictEqual(badge({ planId: 'plan_1', status: 'completed' }).cls, 'planned');

console.log('PASS: plan status is decided by plan origin and execution, not by isActual alone');
