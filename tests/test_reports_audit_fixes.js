'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// Sales server: DM/LM selection must not prefilter SQL by rep_id = manager id
const reportsRoute = read('backend/src/routes/reports.js');
assert(!reportsRoute.includes("sqlWhere.push(`rep_id = ANY"), 'rep_id SQL prefilter breaks DM/LM team sales');
assert(reportsRoute.includes('u.dmId === selectedRep'), 'DM team includes dmId reps');

// GPS tab visibility decided in shared-report (its own script is lazy)
const shared = read('js/shared-report.js');
assert(shared.includes("getElementById('tabBtn-gps-tracing')"), 'GPS visibility in shared init');
assert(shared.includes('REPORT_HANDLER_TABS'), 'lazy handler stubs exist');
assert(shared.includes('Vacant / Unassigned'), 'modal vacant option');
assert(shared.includes('lineSelect.disabled = userLines.length < 2'), 'multi-line rep can switch line');

// SOPs year populates despite placeholder option; export rebuilds first
const sops = read('js/sops-report.js');
assert(sops.includes('yearSelect.options.length <= 1'), 'SOPs year populate');
assert(/function exportSopsReport\(\) \{\s*\/\/ Rebuild/.test(sops), 'SOPs export fresh');

// Achievements Private/Bulk denominators split by stored privatePercent; PM productIds applied
const ach = read('js/achievements-report.js');
assert(ach.includes('targetSplitFactor'), 'bulk/private target split by snapshot percent');
assert(ach.includes('curUser.productIds'), 'PM productIds in achievements');

// Costing export loads XLSX on demand (HR only has this tab)
const costing = read('js/accounts-costing-report.js');
assert(costing.includes('await window.PharmLazy.loadXLSX()'), 'costing XLSX on demand');
assert(costing.includes('repVal.startsWith("vacant:")'), 'costing vacant area filter');

// GPS default All reps + AM/PM sort + extra statuses
const gps = read('js/gps-tracing-report.js');
assert(gps.includes('repSelect.value = "all"'), 'GPS rep default All');
assert(gps.includes('ap === "PM"'), 'GPS AM/PM sort');
const html = read('reports.html');
assert(html.includes('value="no_coords"') && html.includes('value="unverified"'), 'GPS status options');
assert(html.includes('Class C'), 'class C option');

// Coverage zero target stays zero; joint visit counts
const cov = read('js/coverage-report.js');
assert(!cov.includes('_targetFreq || 1'), 'coverage target zero not forced to 1');
assert(cov.includes('doubleWithUserId === rawTarget.repId'), 'joint visit coverage');

// Missing target never exceeds working days: deduction is non-negative and
// the result is floored at zero (Batch C Settings value, default 0).
const missing = read('js/missing-days-report.js');
assert(missing.includes('calculateMissingTargetFd(repWorkingDays, companySettings)'), 'missing target uses Settings deduction');
assert(missing.includes('Math.max(0, Math.round((wd - getMissingDaysTargetDeduction(companySettings)) * 10) / 10)'), 'missing target floored at zero');

// Doctors chart never falls back to unscoped hospitals
const doctors = read('js/doctors-report.js');
assert(!doctors.includes('scopedHospitals = rawHospitals'), 'no unscoped hospitals fallback');

console.log('PASS test_reports_audit_fixes');
