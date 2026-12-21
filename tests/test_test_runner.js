'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

console.log('=== Runner: one command runs every test and fails the build ===');

const repoRoot = path.resolve(__dirname, '..');
const runner = path.join(__dirname, 'run_all.js');

// 1. The runner exists and is wired to a command that works from backend/ on any OS
assert.ok(fs.existsSync(runner), 'tests/run_all.js must exist');
const backendPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'backend/package.json'), 'utf8'));
assert.strictEqual(backendPkg.scripts.test, 'node ../tests/run_all.js', 'backend/package.json must expose the suite as `npm test`');

// 2. It discovers test_*.js only, so helper and fixture files are not run as tests
const runnerSrc = fs.readFileSync(runner, 'utf8');
assert.ok(/\/\^test_\.\*\\\.js\$\//.test(runnerSrc), 'the runner must select test_*.js');

// 3. A failing test makes the whole run fail, with a count
const probe = path.join(__dirname, 'test_zz_runner_probe.js');
fs.writeFileSync(probe, "'use strict';\nthrow new Error('probe failure');\n");
let failingRun;
try {
  failingRun = spawnSync(process.execPath, [runner], {
    cwd: repoRoot, encoding: 'utf8', timeout: 120000,
    env: Object.assign({}, process.env, { TEST_FILTER: 'zz_runner_probe' })
  });
} finally {
  fs.unlinkSync(probe);
}
assert.strictEqual(failingRun.status, 1, 'a failing test must exit nonzero');
assert.ok(/1 failed/.test(failingRun.stdout), `the summary must count the failure:\n${failingRun.stdout.slice(-400)}`);
assert.ok(/test_zz_runner_probe/.test(failingRun.stdout), 'the failing file must be named');

// 4. A clean run exits zero and reports the counts
const cleanRun = spawnSync(process.execPath, [runner], {
  cwd: repoRoot, encoding: 'utf8', timeout: 120000,
  env: Object.assign({}, process.env, { TEST_FILTER: 'test_visit_write' })
});
assert.strictEqual(cleanRun.status, 0, `the suite must pass:\n${(cleanRun.stdout || '').slice(-800)}`);
assert.ok(/0 failed/.test(cleanRun.stdout), 'the summary must report zero failures');
assert.ok(/\d+ passed/.test(cleanRun.stdout), 'the summary must report the pass count');

console.log('PASS: `npm test` in backend/ runs every test, counts them, and fails on any failure');
