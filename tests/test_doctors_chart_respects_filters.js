'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Reports 18: the doctors class chart counts the doctors the filters leave on screen ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/doctors-report.js'), 'utf8');

// 1. The chart block no longer counts the unfiltered list
assert.ok(!/const classACount = docs\.filter/.test(src), 'class A must not be counted from the unfiltered list');
assert.ok(!/const classBCount = docs\.filter/.test(src), 'class B must not be counted from the unfiltered list');
assert.ok(/const classACount = filtered\.filter/.test(src));
assert.ok(/const classBCount = filtered\.filter/.test(src));

// 2. Behaviour: load the module and read what the chart is given
const doctors = [
  { id: 'd1', name: 'Dr A1', class: 'A', areaId: 'a1', specialty: 'Cardiology' },
  { id: 'd2', name: 'Dr A2', class: 'A', areaId: 'a1', specialty: 'Cardiology' },
  { id: 'd3', name: 'Dr A3', class: 'a', areaId: 'a1', specialty: 'Dermatology' },
  { id: 'd4', name: 'Dr B1', class: 'B', areaId: 'a1', specialty: 'Cardiology' },
  { id: 'd5', name: 'Dr B2', class: 'B', areaId: 'a1', specialty: 'Dermatology' },
];
const areas = [{ id: 'a1', name: 'Area One', lineId: 'l1', repId: 'r1' }];
const users = [{ id: 'r1', name: 'Rep One', role: 'medical_rep', managerId: 'admin1' }];

function makeEl(value) {
  return {
    value: value === undefined ? '' : value,
    style: {},
    innerHTML: '',
    textContent: '',
    options: [{ value: 'all' }, { value: 'x' }],
    classList: { add() {}, remove() {}, contains: () => false },
    dataset: {},
    appendChild() {},
    addEventListener() {},
    querySelectorAll: () => [],
  };
}

function run(filters) {
  const els = {
    doctorsPromptContainer: makeEl(),
    doctorsResultsContainer: makeEl(),
    doctorsDirectoryGrid: makeEl(),
    doctorsEmptyState: makeEl(),
    totalDoctorsCountBadge: makeEl(),
    doctorSpecialtyFilter: makeEl(filters.specialty || 'all'),
    doctorSearchInput: makeEl(filters.search || ''),
    doctorClassFilter: makeEl(filters.class || 'all'),
    reportLineFilter: makeEl('all'),
    doctorRepSelect: makeEl('all'),
    doctorLmSelect: makeEl('all'),
    doctorDmSelect: makeEl('all'),
  };
  const chartCalls = [];
  const sandbox = {
    console,
    document: {
      getElementById: (id) => els[id] || null,
      addEventListener() {},
      readyState: 'complete',
      querySelectorAll: () => [],
      body: { appendChild() {}, removeChild() {} },
      createElement: () => makeEl(),
    },
  };
  sandbox.window = sandbox;
  Object.assign(sandbox, {
    store: {
      doctors: { getAll: () => doctors },
      areas: { getAll: () => areas, getByRep: () => [] },
      users: { getAll: () => users },
      specialties: { getAll: () => [{ id: 's1', name: 'Cardiology' }, { id: 's2', name: 'Dermatology' }] },
      productLines: { getAll: () => [{ id: 'l1', name: 'Line One' }] },
      hospitals: { getAll: () => [] },
    },
    MASTER_DATA: {},
    checkAuth: () => ({ id: 'admin1', role: 'admin', name: 'Admin' }),
    normalizeRole: (r) => String(r || '').toLowerCase(),
    isAdmin: (u) => String(u && u.role || '').toLowerCase() === 'admin',
    isRepRole: (u) => String(u && u.role || '').toLowerCase() === 'medical_rep',
    isManagerRole: (u) => String(u && u.role || '').toLowerCase() === 'admin',
    escapeHtml: (s) => String(s === undefined || s === null ? '' : s),
    getCurrentLang: () => 'en',
    getUserLines: () => [{ id: 'l1' }],
    getScopedHospitals: () => [],
    renderDoctorClassesChart: (canvasId, a, b, hosp) => { chartCalls.push({ canvasId, a, b, hosp }); },
    selectedReportLineId: 'all',
  });
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  sandbox.renderDoctorsReport();
  assert.strictEqual(chartCalls.length, 1, 'the chart must be rendered once');
  return chartCalls[0];
}

// No filter: the whole scoped list
const all = run({});
assert.strictEqual(all.a, 3, 'three class A doctors');
assert.strictEqual(all.b, 2, 'two class B doctors');

// Class filter: only what the grid shows
const classA = run({ class: 'A' });
assert.strictEqual(classA.a, 3);
assert.strictEqual(classA.b, 0, 'filtering to class A leaves no class B doctor to chart');

// Search filter
const searched = run({ search: 'B2' });
assert.strictEqual(searched.a, 0);
assert.strictEqual(searched.b, 1, 'the search leaves one doctor, so the chart shows one');

// Specialty filter
const specialty = run({ specialty: 'Dermatology' });
assert.strictEqual(specialty.a, 1);
assert.strictEqual(specialty.b, 1);

console.log('PASS: the class chart follows the search, class and specialty filters');
