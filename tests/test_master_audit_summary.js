'use strict';
// Guard: master writes leave an audit summary (counts only, no contents),
// and no-op writes leave nothing.
const assert = require('assert');
const fs = require('fs');
const src = fs.readFileSync('backend/src/routes/state.js', 'utf8');

assert.ok(src.includes('function summarizeMasterDiff'), 'summarizeMasterDiff must exist');
assert.ok(src.includes("action: 'MASTER_WRITE'"), 'master writes must audit-log');
assert.ok(src.includes('if (auditChanges)'), 'no-op writes must not audit-log');

// Exercise the summarizer directly.
const fnSrc = src.slice(src.indexOf('function summarizeMasterDiff'), src.indexOf("router.put('/master'"));
const summarizeMasterDiff = eval(`(${fnSrc.replace('function summarizeMasterDiff', 'function')})`);

assert.strictEqual(summarizeMasterDiff({ users: [{ id: 1 }] }, { users: [{ id: 1 }] }), null);
assert.deepStrictEqual(
  summarizeMasterDiff({ doctors: [{ id: 'a' }] }, { doctors: [{ id: 'a' }, { id: 'b' }] }),
  { doctors: { added: 1, removed: 0 } }
);
assert.deepStrictEqual(
  summarizeMasterDiff({ doctors: [{ id: 'a' }, { id: 'b' }] }, { doctors: [] }),
  { doctors: { added: 0, removed: 2 } }
);
assert.deepStrictEqual(
  summarizeMasterDiff({ companySettings: { x: 1 } }, { companySettings: { x: 2 } }),
  { companySettings: { changed: true } }
);
console.log('PASS: test_master_audit_summary');
