/**
 * Guard: no fail-open escape aliases.
 *
 * GEMINI.md section 1 forbids silent fallbacks that return user text
 * unescaped when window.escapeHtml is missing. A fallback that escapes
 * (contains .replace(/&/g, ...)) is fail-closed and allowed; a fallback
 * that only stringifies is fail-open and must not come back.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const jsDir = path.join(__dirname, '..', 'js');
const offenders = [];

for (const file of fs.readdirSync(jsDir).filter((f) => f.endsWith('.js'))) {
  const lines = fs.readFileSync(path.join(jsDir, file), 'utf8').split('\n');
  lines.forEach((line, i) => {
    const isEscapeAlias = /const\s+esc\w*\s*=/.test(line) && line.includes('window.escapeHtml');
    const fallbackOnlyStringifies = /:\s*\(?\w*\)?\s*=>\s*String\(/.test(line) && !line.includes('.replace(');
    if (isEscapeAlias && fallbackOnlyStringifies) {
      offenders.push(`${file}:${i + 1}: ${line.trim()}`);
    }
  });
}

assert.strictEqual(
  offenders.length,
  0,
  `Fail-open escape aliases found (call window.escapeHtml directly instead):\n${offenders.join('\n')}`
);

console.log('PASS: no fail-open escape aliases in js/');
