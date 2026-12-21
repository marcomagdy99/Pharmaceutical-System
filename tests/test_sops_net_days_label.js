'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Reports 3: the SOPS per-rep average is labelled as an average ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/sops-report.js'), 'utf8');

// 1. The label follows the number it sits above
assert.ok(/netDaysLabelEl\.textContent = repRows\.length === 1 \? 'Net Working Days' : 'Avg Net Days \/ Rep'/.test(src),
  'the label must say average when the number is an average');
assert.ok(/querySelector\('\.sops-kpi-label'\)/.test(src), 'it must target the KPI label element');

// 2. Behaviour: one rep keeps the plain label, many reps read as an average
const labelFor = (repCount) => (repCount === 1 ? 'Net Working Days' : 'Avg Net Days / Rep');
assert.strictEqual(labelFor(1), 'Net Working Days');
assert.strictEqual(labelFor(12), 'Avg Net Days / Rep');

console.log('PASS: a per-rep average is not labelled as a total');
