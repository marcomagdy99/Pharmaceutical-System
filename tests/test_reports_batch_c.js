'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function grabFunction(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} must exist`);
  const braceStart = src.indexOf('{', start);
  let depth = 0;
  for (let i = braceStart; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`unterminated function ${name}`);
}

function loadFunctions(src, names, params, values) {
  const code = names.map((name) => grabFunction(src, name)).join('\n')
    + `\nreturn { ${names.join(', ')} };`;
  return new Function(...params, code)(...values);
}

console.log('=== Reports Batch C: SOPs, Missing Days, Coverage, Print ===');

// ---------------------------------------------------------------- SOPs
const sopsSrc = read('js/sops-report.js');
const sopsNames = [
  'getSopsHalfDayOffPart',
  'getSopsDayOffPart',
  'getSopsVisitHalf',
  'isSopsPharmacyVisit',
  'isSopsVisitCounted',
  'getSopsLeaveClosedHalves',
  'normalizeSopsActivityPeriod',
  'getSopsRecordPeriod',
  'isSopsHalfRecord',
  'classifySopsActivityType',
  'computeSopsActivityWeights',
];
const sops = loadFunctions(sopsSrc, sopsNames, ['window'], [{
  getLeaveHalfDaySide: (leave) => (String((leave && leave.halfDaySide) || '').toLowerCase() === 'am' ? 'am' : 'pm'),
}]);
const noWeekend = { secondaryWeekendDay: 'none', secondaryWeekendMode: 'full_day' };
const monday = '2026-12-21';
const tuesday = '2026-12-22';
const wednesday = '2026-12-23';
const thursday = '2026-12-24';

assert.strictEqual(sops.isSopsVisitCounted({ date: monday, targetType: 'pharmacy' }, noWeekend, []), false);
assert.strictEqual(sops.isSopsVisitCounted({ date: monday, period: 'pharmacy' }, noWeekend, []), false);
assert.strictEqual(sops.isSopsVisitCounted({ date: monday, period: 'PHARM' }, noWeekend, []), false);
assert.strictEqual(sops.isSopsVisitCounted({ date: monday, doctorId: 'pharm_123' }, noWeekend, []), false);
assert.strictEqual(sops.isSopsVisitCounted({ date: monday, pharmacyId: 'pharm_456' }, noWeekend, []), false);
assert.strictEqual(sops.isSopsVisitCounted({ date: monday, targetType: 'doctor', period: 'pm' }, noWeekend, []), true);
console.log('ok 1 - SOPs Actual excludes every pharmacy-visit marker');

const sopsOptions = (extra) => Object.assign({
  monthPrefix: '2026-12',
  effectiveStartStr: '2026-12-01',
  workingDateStrings: new Set([monday, tuesday, wednesday, thursday]),
  halfWorkingDates: new Set(),
  halfWorkingOffParts: new Map(),
  deductedVacationWeights: new Map(),
  leaves: [],
}, extra || {});

assert.deepStrictEqual(
  sops.computeSopsActivityWeights({ [monday]: { AM: { type: 'Office Work' } } }, [], sopsOptions()),
  { activities: 0, officeWork: 0.5 },
  'AM-only Office Work is half a day'
);
assert.deepStrictEqual(
  sops.computeSopsActivityWeights({
    [monday]: { AM: { type: 'Office Work' }, PM: { type: 'Conference' } },
  }, [], sopsOptions()),
  { activities: 0.5, officeWork: 0.5 },
  'AM office + PM activity split the day'
);
assert.deepStrictEqual(
  sops.computeSopsActivityWeights({
    [monday]: { AM: { type: 'Office Work' }, PM: { type: 'Office Work' } },
  }, [], sopsOptions()),
  { activities: 0, officeWork: 1 },
  'AM + PM Office Work is one day'
);
assert.deepStrictEqual(
  sops.computeSopsActivityWeights([
    { date: monday, period: 'AM', type: 'Training' },
    { date: monday, shift: 'PM', type: 'Meeting' },
    { date: tuesday, durationType: 'half', type: 'Office Work' },
    { date: wednesday, type: 'Conference' },
  ], [], sopsOptions()),
  { activities: 1, officeWork: 1.5 },
  'array periods and unspecified half records weigh correctly'
);
assert.deepStrictEqual(
  sops.computeSopsActivityWeights(
    { [monday]: { AM: { type: 'Office Work' } } },
    [{ date: monday, type: 'Congress' }, { date: tuesday, shift: 'PM', type: 'Congress' }],
    sopsOptions()
  ),
  { activities: 1, officeWork: 0.5 },
  'a full approved service fills only the free half beside AM office; a PM service is 0.5'
);
assert.deepStrictEqual(
  sops.computeSopsActivityWeights(
    { [monday]: { AM: { type: 'Office Work' }, PM: { type: 'Conference' } } },
    [],
    sopsOptions({
      deductedVacationWeights: new Map([[monday, 0.5]]),
      leaves: [{ startDate: monday, endDate: monday, dayDuration: 'half', halfDaySide: 'am', days: 0.5 }],
    })
  ),
  { activities: 0.5, officeWork: 0 },
  'the leave half is not charged again as Office Work'
);
assert.deepStrictEqual(
  sops.computeSopsActivityWeights(
    { [thursday]: { AM: { type: 'Office Work' }, PM: { type: 'Conference' } } },
    [],
    sopsOptions({
      halfWorkingDates: new Set([thursday]),
      halfWorkingOffParts: new Map([[thursday, 'pm']]),
    })
  ),
  { activities: 0, officeWork: 0.5 },
  'on a PM-off half-working day only the AM half can be deducted'
);
console.log('ok 2 - SOPs Activity/Office Work weighs AM and PM at 0.5 without double counting');

// ---------------------------------------------------------------- Missing Days
const missingSrc = read('js/missing-days-report.js');
const missingNames = [
  'formatDateForInput',
  'parseLocalDate',
  'getPublicHolidayRecords',
  'getPublicHolidaysList',
  'getHalfPublicHolidaysSet',
  'getMissingDayWeight',
  'getMissingVisitHalf',
  'getMissingFieldDateWeight',
  'getMissingDaysTargetDeduction',
  'calculateMissingTargetFd',
  'calculateWorkingDays',
];
const missing = loadFunctions(missingSrc, missingNames, ['window', 'localStorage'], [
  {},
  { getItem: () => null },
]);
const friday = '2026-12-25';
const saturday = '2026-12-26';
const sunday = '2026-12-27';
const pmOnlySaturday = { secondaryWeekendDay: 'saturday', secondaryWeekendMode: 'pm_only' };
const fullSaturday = { secondaryWeekendDay: 'saturday', secondaryWeekendMode: 'full_day' };
const holidays = new Set([monday]);

assert.strictEqual(missing.getMissingDayWeight(monday, missing.parseLocalDate(monday), pmOnlySaturday, holidays), 0, 'holiday weighs 0');
assert.strictEqual(missing.getMissingDayWeight(friday, missing.parseLocalDate(friday), pmOnlySaturday, holidays), 0, 'Friday weighs 0');
assert.strictEqual(missing.getMissingDayWeight(saturday, missing.parseLocalDate(saturday), pmOnlySaturday, holidays), 0.5, 'PM-only Saturday weighs 0.5');
assert.strictEqual(missing.getMissingDayWeight(saturday, missing.parseLocalDate(saturday), fullSaturday, holidays), 0, 'full Saturday weighs 0');
assert.strictEqual(missing.getMissingDayWeight(sunday, missing.parseLocalDate(sunday), pmOnlySaturday, holidays), 1);

assert.strictEqual(missing.getMissingFieldDateWeight(monday, [{ period: 'AM' }], pmOnlySaturday, holidays), 0, 'holiday visit excluded from Actual F.D');
assert.strictEqual(missing.getMissingFieldDateWeight(friday, [{ period: 'AM' }], pmOnlySaturday, holidays), 0, 'Friday visit excluded from Actual F.D');
assert.strictEqual(missing.getMissingFieldDateWeight(saturday, [{ period: 'PM' }], fullSaturday, holidays), 0, 'full-weekend visit excluded');
assert.strictEqual(missing.getMissingFieldDateWeight(saturday, [{ period: 'AM' }], pmOnlySaturday, holidays), 0.5, 'AM visit earns the PM-only half day');
assert.strictEqual(missing.getMissingFieldDateWeight(saturday, [{ period: 'PM' }], pmOnlySaturday, holidays), 0, 'PM visit does not earn the PM-off half');
assert.strictEqual(missing.getMissingFieldDateWeight(saturday, [{}], pmOnlySaturday, holidays), 0.5, 'untimed visit is not discarded');
assert.strictEqual(missing.getMissingFieldDateWeight(sunday, [{ period: 'PM' }], pmOnlySaturday, holidays), 1);
assert.strictEqual(
  missing.calculateWorkingDays(missing.parseLocalDate(monday), missing.parseLocalDate(sunday), {
    ...pmOnlySaturday,
    publicHolidays: [{ date: monday }],
  }),
  4.5,
  'Working Days and Actual F.D use the same date weights'
);
console.log('ok 3 - Missing Days Actual F.D excludes weekend/holiday visits and weighs PM-only at 0.5');

assert.strictEqual(missing.calculateMissingTargetFd(22, {}), 22, 'default deduction is 0, not the old automatic day over 20');
assert.strictEqual(missing.calculateMissingTargetFd(22, { missingDaysTargetDeduction: 1 }), 21);
assert.strictEqual(missing.calculateMissingTargetFd(22, { missingDaysTargetDeduction: 0.5 }), 21.5);
assert.strictEqual(missing.calculateMissingTargetFd(0.5, { missingDaysTargetDeduction: 1 }), 0, 'Target F.D never goes negative');
assert.strictEqual(missing.calculateMissingTargetFd(22, { missingDaysTargetDeduction: -2 }), 22, 'negative settings cannot inflate Target F.D');
assert.strictEqual(missing.calculateMissingTargetFd(22, { missingDaysTargetDeduction: 'bad' }), 22);
assert.ok(!/repWorkingDays > 20 \? repWorkingDays - 1/.test(missingSrc), 'hardcoded deduction is gone');
console.log('ok 4 - Missing Days Target F.D deduction comes from Settings with default 0');

const profileHtml = read('profile.html');
const profileJs = read('js/profile.js');
const storeJs = read('js/store.js');
const masterScopeJs = read('backend/src/utils/masterScope.js');
assert.ok(profileHtml.includes('id="missingDaysTargetDeductionInput"'), 'Settings exposes the deduction');
assert.ok(profileJs.includes('missingDaysTargetDeduction,'), 'Settings saves the deduction');
assert.ok(storeJs.includes('missingDaysTargetDeduction: 0'), 'store default is 0');
assert.ok(masterScopeJs.includes("'missingDaysTargetDeduction'"), 'report users receive the operational setting');
console.log('ok 5 - Missing Days deduction is plumbed through Settings, store, and scoped payload');

// ---------------------------------------------------------------- Coverage
const coverageSrc = read('js/coverage-report.js');
const reportsHtml = read('reports.html');
assert.ok(coverageSrc.includes('const coveredTargets = new Set();'), 'Summary partitions targets exactly once');
assert.ok(coverageSrc.includes('const leftoverByOwner = new Map();'), 'owners outside scopedReps still get Summary rows');
assert.ok(coverageSrc.includes('const totalVisitsExecuted = grandActualVisits;'), 'KPI executed visits come from Summary grand total');
assert.ok(coverageSrc.includes('const coveredTargetsCount = grandVisited;'), 'KPI covered targets come from Summary grand total');
assert.ok(coverageSrc.includes('`${coveredTargetsCount} / ${grandDoctors}`'), 'KPI denominator is Summary doctors');
assert.ok(reportsHtml.includes('<th>Rep</th>'), 'Coverage Details has a Rep column header');
assert.ok(coverageSrc.includes("const repName = targetOwner ? targetOwner.name : 'Vacant / Unassigned';"), 'Coverage Details resolves Rep names');
assert.ok(coverageSrc.includes("'Target Name,Rep,Area,Class,Specialty,Target Visits,Actual Visits\\n'"), 'Coverage export carries Rep too');
console.log('ok 6 - Coverage Summary/KPI share one partition and Details shows Rep');

// ---------------------------------------------------------------- Print
const sharedSrc = read('js/shared-report.js');
const salesSrc = read('js/sales-report.js');
const reportsCss = read('css/reports.css');
assert.ok(reportsHtml.includes('id="printReportHeader"'), 'Reports page has a print header');
assert.ok(!reportsHtml.includes('onclick="window.print()"'), 'every Reports print button uses printCurrentReport');
assert.ok(sharedSrc.includes('function collectReportPrintFilters(panel)'), 'print collects active filters/period');
assert.ok(sharedSrc.includes('buildReportPrintHeader(tabKey, panel);'), 'print builds the filter/period header');
assert.ok(sharedSrc.includes('window.preparePharmSalesPrint()'), 'sales print prepares all rows');
assert.ok(sharedSrc.includes('window.restorePharmSalesPrint()'), 'sales print restores the screen page');
assert.ok(salesSrc.includes('async function preparePharmSalesPrint()'), 'Pharmacies Sales can prepare all filtered rows');
assert.ok(salesSrc.includes('fetchAllPharmSalesPages(async (page)'), 'server sales print pulls every page');
assert.ok(salesSrc.includes('renderPharmSalesRowsToDom(\n        pageResult.rows,'), 'server sales print renders all fetched rows');
assert.ok(salesSrc.includes('async function restorePharmSalesPrint()'), 'Pharmacies Sales restores pagination after print');
assert.ok(/@media print \{[\s\S]*\.print-report-header \{\s*display: block;/.test(reportsCss), 'print header is visible only in print CSS');
assert.ok(!/\.kpi-grid,\s*\.print-report-header,/.test(reportsCss), 'print header is no longer hidden by print CSS');
console.log('ok 7 - Print carries filters/period and Pharmacies Sales prints all filtered rows');

console.log('PASS: Reports Batch C decisions are implemented and guarded');
