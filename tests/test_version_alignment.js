'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Fix 10 (H4): Cache Version & HTML ?v= Alignment Tests ===');

const repoRoot = path.resolve(__dirname, '..');
const versionSrc = fs.readFileSync(path.join(repoRoot, 'js/version.js'), 'utf8');
const swSrc = fs.readFileSync(path.join(repoRoot, 'sw.js'), 'utf8');

const verMatch = versionSrc.match(/PHARMA_VERSION\s*=\s*["']([^"']+)["']/);
assert.ok(verMatch, 'js/version.js must define window.PHARMA_VERSION');
const expectedVersion = verMatch[1];

const swMatch = swSrc.match(/CACHE_VERSION\s*=\s*["']([^"']+)["']/);
assert.ok(swMatch, 'sw.js must define CACHE_VERSION');
assert.strictEqual(swMatch[1], expectedVersion, `sw.js CACHE_VERSION (${swMatch[1]}) must equal js/version.js (${expectedVersion})`);

const htmlFiles = fs.readdirSync(repoRoot).filter((f) => f.endsWith('.html'));
const scriptRe = /<script\b[^>]*\bsrc=["'](?:\.\/)?(js\/[^"'?]+)(?:\?v=([^"'&]+))?["']/gi;

for (const hf of htmlFiles) {
  const html = fs.readFileSync(path.join(repoRoot, hf), 'utf8');
  let m;
  while ((m = scriptRe.exec(html)) !== null) {
    const scriptPath = m[1];
    const ver = m[2];
    if (ver) {
      assert.strictEqual(
        ver,
        expectedVersion,
        `${hf} references ${scriptPath}?v=${ver}, expected ?v=${expectedVersion}`
      );
    }
  }
  const cbIdx = html.indexOf('js/cache-bust.js');
  if (cbIdx >= 0) {
    const verIdx = html.indexOf('js/version.js');
    assert.ok(verIdx >= 0, `${hf} loads js/cache-bust.js without loading js/version.js`);
    assert.ok(verIdx < cbIdx, `${hf} must load js/version.js before js/cache-bust.js`);
  }
}

console.log(`test_version_alignment.js PASSED (aligned at ${expectedVersion})`);
