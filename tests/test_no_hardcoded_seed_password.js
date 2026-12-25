'use strict';
/**
 * Guard: seed scripts must not bake a known password into the (public) repo.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const scriptsDir = path.join(__dirname, '..', 'backend', 'scripts');
const offenders = [];
for (const file of fs.readdirSync(scriptsDir).filter((f) => f.endsWith('.js'))) {
  const src = fs.readFileSync(path.join(scriptsDir, file), 'utf8');
  if (/bcrypt\.hash\(\s*['"`]/.test(src)) offenders.push(file);
}
assert.deepStrictEqual(offenders, [], `Hardcoded seed password in: ${offenders.join(', ')}`);
console.log('PASS: no hardcoded seed passwords');
