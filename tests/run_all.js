'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const testsDir = __dirname;
const repoRoot = path.resolve(testsDir, '..');

const filter = String(process.env.TEST_FILTER || '').trim();

const files = fs.readdirSync(testsDir)
  .filter((f) => /^test_.*\.js$/.test(f))
  .filter((f) => (filter ? f.includes(filter) : true))
  .sort();

let passed = 0;
let skipped = 0;
let failed = 0;
const failures = [];

for (const file of files) {
  const fullPath = path.join(testsDir, file);
  const res = spawnSync(process.execPath, [fullPath], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 30000
  });
  const out = `${res.stdout || ''}\n${res.stderr || ''}`;
  if (res.status !== 0) {
    failed++;
    failures.push({ file, status: res.status, out: out.trim().slice(-600) });
    console.log(`FAIL  ${file} (exit ${res.status})`);
  } else if (/^SKIP\b/m.test(out)) {
    skipped++;
    console.log(`SKIP  ${file}`);
  } else {
    passed++;
    console.log(`PASS  ${file}`);
  }
}

console.log(`\nSummary: ${passed} passed, ${skipped} skipped, ${failed} failed (total ${files.length})`);
if (failed > 0) {
  console.log('\nFailures:');
  for (const f of failures) {
    console.log(`--- ${f.file} ---\n${f.out}\n`);
  }
  process.exit(1);
}
