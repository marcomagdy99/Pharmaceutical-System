'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { resolveInitialPassword } = require('../backend/src/utils/userInvite');

console.log('=== Fix 14: No Shared Default Password & Invite Decision Tests ===');

// 1. resolveInitialPassword({}) -> { generated: true, mustChangePassword: true }
assert.deepStrictEqual(resolveInitialPassword({}), {
  generated: true,
  mustChangePassword: true
});

// 2. resolveInitialPassword({ password: 'x' }) -> { generated: false, ... }
const supplied = resolveInitialPassword({ password: 'x' });
assert.strictEqual(supplied.generated, false);
assert.strictEqual(supplied.mustChangePassword, true);

// 3. Source scan asserting no file under js/ or backend/src/ contains the literal Pharma@2026
function collectJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectJsFiles(full));
    } else if (entry.isFile() && /\.(js|mjs|cjs)$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const repoRoot = path.resolve(__dirname, '..');
const filesToScan = [
  ...collectJsFiles(path.join(repoRoot, 'js')),
  ...collectJsFiles(path.join(repoRoot, 'backend', 'src'))
];

for (const filePath of filesToScan) {
  const src = fs.readFileSync(filePath, 'utf8');
  assert.strictEqual(
    src.includes('Pharma@2026'),
    false,
    `Hardcoded shared default password found in ${path.relative(repoRoot, filePath)}`
  );
}

console.log('test_default_password.js PASSED');
