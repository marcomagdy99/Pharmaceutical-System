'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Review L8: dev scripts are not published; internal test pages are removed ===');

const repoRoot = path.resolve(__dirname, '..');
const ignore = fs.readFileSync(path.join(repoRoot, '.vercelignore'), 'utf8');
const lines = ignore.split(/\r?\n/).map((l) => l.trim());

for (const entry of ['scripts/', 'backend/', 'tests/', '*.md']) {
  assert.ok(lines.includes(entry), entry + ' must be ignored by the Vercel deployment');
}

// Marco decision 2026-12-30: the internal Approval/Costing test pages are
// deleted outright, not merely excluded from publishing, and nothing in the
// repo (nav, service-worker cache lists, publish ignore lists) may point at
// them anymore.
const removedPages = ['approval-test-suite.html', 'costing-test-suite.html'];
for (const page of removedPages) {
  assert.ok(!fs.existsSync(path.join(repoRoot, page)), page + ' must not exist in the repo');
}

const skipDirs = new Set(['.git', 'node_modules']);
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skipDirs.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.isFile() && /\.(html|js|json)$/.test(entry.name) || entry.name === '.vercelignore') {
      if (full === __filename) continue;
      const text = fs.readFileSync(full, 'utf8');
      for (const page of removedPages) {
        assert.ok(!text.includes(page),
          path.relative(repoRoot, full) + ' must not reference removed page ' + page);
      }
    }
  }
}
walk(repoRoot);

console.log('PASS: one-off scripts stay out of the deployment and the internal test pages are gone');
