'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.resolve(__dirname, '..', f), 'utf8');

function extract(file, name) {
  const src = read(file);
  const m = src.match(new RegExp(`function ${name}\\(v\\) \\{[\\s\\S]*?\\n\\}`));
  assert.ok(m, `${name} in ${file}`);
  return new Function(`${m[0]}\nreturn ${name};`)();
}
const label = extract('js/visits-data.js', 'getPlanStatusLabel');
assert.strictEqual(label({ status: 'pending_approval', source: 'plan' }), 'Pending Approval');
assert.strictEqual(label({ status: 'planned', source: 'plan' }), 'Planned');
assert.strictEqual(label({ status: 'approved', source: 'plan' }), 'Approved');
assert.strictEqual(label({ status: 'rejected', source: 'plan' }), 'Rejected');
assert.strictEqual(label({ status: 'completed', planId: 'p1' }), 'Planned & Executed');
assert.strictEqual(label({ status: 'completed' }), 'Actual without Plan');

const visits = read('js/visits.js');
assert.ok(visits.includes('badgeLabel = getPlanStatusLabel(v)'), 'timeline badge uses real status');
assert.ok(visits.includes('["planned", "pending_approval", "pending", "pending_admin", "approved"]'), 'From Plan counter excludes completed/rejected/missed');
assert.ok(visits.includes('_visitsRenderLimitMedical') && visits.includes('_visitsRenderLimitPharmacy'), 'per-scope render limits');
assert.ok(visits.includes('business_unit: "BU"') && visits.includes('general_manager: "GM"'), 'role labels');
assert.ok(visits.includes('setVisitTargetLocked(true)'), 'complete modal locks target/period');
assert.ok(visits.includes('newVisit.status === "pending_approval"'), 'single plan message matches status');
assert.ok(!visits.includes('classText = v.class || (doc ? doc.class : "A")'), 'no invented Class A');

const data = read('js/visits-data.js');
assert.ok(data.includes('pharma:storage:synced') && data.includes('pharma:cloud:ready'), 'sync rebuild listeners');

const bulk = read('js/visits-bulk-planner.js');
assert.ok(bulk.includes('_bulkSelectedIds'), 'bulk selections persist across re-render');
assert.ok(bulk.includes('Array.from(_bulkSelectedIds)'), 'bulk save includes filter-hidden selections');

const exp = read('js/visits-export.js');
assert.ok(exp.includes('currentVisitsScope'), 'export respects scope tab');
assert.ok(exp.includes('"Joint With"'), 'export joint companion column');
assert.ok(exp.includes('Verified (In Range)'), 'export readable GPS label');

const css = read('css/visits.css');
assert.ok(css.includes('[data-theme="dark"] .bulk-target-area-badge'), 'dark area badge');
assert.ok(css.includes('[data-theme="dark"] .bulk-target-badge-hosp'), 'dark hosp badge');

assert.ok(!read('visits.html').includes('submitted to your District Manager'), 'relocation text not hardcoded DM');
console.log('PASS visits audit frontend');
