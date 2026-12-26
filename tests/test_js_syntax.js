'use strict';
// Light lint: every shipped JS file must at least parse. Catches the
// syntax-error class of breakage without adding a linter dependency.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const dirs = ['js', 'backend/api', 'backend/src', 'backend/scripts'];
const failures = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith('.js')) {
      try {
        new vm.Script(fs.readFileSync(full, 'utf8'), { filename: full });
      } catch (err) {
        failures.push(`${path.relative(root, full)}: ${err.message}`);
      }
    }
  }
}

for (const d of dirs) walk(path.join(root, d));

assert.deepStrictEqual(failures, [], `JS syntax errors:\n${failures.join('\n')}`);
console.log('PASS: test_js_syntax');
