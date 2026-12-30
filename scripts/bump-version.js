/**
 * @file bump-version.js
 * @description Centralized Version Synchronization Script.
 * Synchronizes version across sw.js, cache-bust.js, and all HTML files.
 *
 * Usage:
 *   node scripts/bump-version.js [newVersion]
 * Example:
 *   node scripts/bump-version.js v281
 */

const fs = require('fs');
const path = require('path');

const rootDir = path.join(__dirname, '..');
const swPath = path.join(rootDir, 'sw.js');
const versionPath = path.join(rootDir, 'js/version.js');
const cbPath = path.join(rootDir, 'js/cache-bust.js');

let targetVersion = process.argv[2];

if (!targetVersion) {
  const swContent = fs.readFileSync(swPath, 'utf8');
  const m = swContent.match(/const CACHE_VERSION = ['"]v(\d+)\.(\d+)\.(\d+)['"];/);
  if (m) {
    targetVersion = `v${m[1]}.${m[2]}.${parseInt(m[3], 10) + 1}`;
  } else {
    targetVersion = 'v' + Date.now();
  }
}

console.log('Target Version:', targetVersion);

// 1. Update sw.js
let sw = fs.readFileSync(swPath, 'utf8');
sw = sw.replace(/const CACHE_VERSION = ['"][^'"]+['"];/, `const CACHE_VERSION = '${targetVersion}';`);
fs.writeFileSync(swPath, sw, 'utf8');
console.log('Updated sw.js CACHE_VERSION ->', targetVersion);

// 2. Update js/version.js (source of truth for PHARMA_VERSION)
if (fs.existsSync(versionPath)) {
  let ver = fs.readFileSync(versionPath, 'utf8');
  ver = ver.replace(/PHARMA_VERSION\s*=\s*['"][^'"]+['"];/, `PHARMA_VERSION = "${targetVersion}";`);
  fs.writeFileSync(versionPath, ver, 'utf8');
  console.log('Updated js/version.js PHARMA_VERSION ->', targetVersion);
}

// 3. Update cache-bust.js only if legacy EXPECTED_SW is present
if (fs.existsSync(cbPath)) {
  let cb = fs.readFileSync(cbPath, 'utf8');
  if (/var EXPECTED_SW\s*=/.test(cb)) {
    cb = cb.replace(/var EXPECTED_SW = ['"][^'"]+['"];/, `var EXPECTED_SW = "${targetVersion}";`);
    fs.writeFileSync(cbPath, cb, 'utf8');
    console.log('Updated cache-bust.js EXPECTED_SW ->', targetVersion);
  }
}

// 4. Update all HTML files (?v=v2.0.4 or ?v=v281)
const htmlFiles = fs.readdirSync(rootDir).filter(f => f.endsWith('.html'));
htmlFiles.forEach(f => {
  const fp = path.join(rootDir, f);
  let c = fs.readFileSync(fp, 'utf8');
  c = c.replace(/\?v=v[0-9.]+/g, `?v=${targetVersion}`);
  fs.writeFileSync(fp, c, 'utf8');
});
console.log(`Updated ${htmlFiles.length} HTML files with ?v=${targetVersion}`);
console.log('Version synchronization complete!');
