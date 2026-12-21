'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Review L8: dev scripts and test harnesses are not published ===');

const ignore = fs.readFileSync(path.resolve(__dirname, '../.vercelignore'), 'utf8');
const lines = ignore.split(/\r?\n/).map((l) => l.trim());

for (const entry of ['scripts/', 'approval-test-suite.html', 'costing-test-suite.html']) {
  assert.ok(lines.includes(entry), entry + ' must be ignored by the Vercel deployment');
}
for (const entry of ['backend/', 'tests/', '*.md']) {
  assert.ok(lines.includes(entry), 'existing entry ' + entry + ' must stay');
}

console.log('PASS: one-off scripts and the two test pages stay out of the deployment');
