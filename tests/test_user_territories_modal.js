/**
 * @file test_user_territories_modal.js
 * Unit test for Dynamic User Territories Modal, Line Filtering, and Badge Rendering
 */

const assert = require('assert');
const fs = require('fs');

console.log('=== Starting User Territories Modal & Line Filter Test ===\n');

// 1. Mock browser environment
global.window = global;
global.document = {
  getElementById: (id) => {
    return {
      textContent: '',
      innerHTML: '',
      value: '',
      classList: { contains: () => false, add: () => {}, remove: () => {} },
      addEventListener: () => {}
    };
  },
  querySelectorAll: () => [],
  addEventListener: () => {},
  dispatchEvent: () => {}
};
global.addEventListener = () => {};
global.localStorage = { getItem: () => null, setItem: () => {} };
global.sessionStorage = { getItem: () => null, setItem: () => {} };

require('../js/core-time.js');
require('../js/core-default-data.js');
require('../js/core-persistence.js');
require('../js/core-helpers.js');
require('../js/core-engines.js');
require('../js/core-nav.js');
require('../js/core-shell.js');
require('../js/app.js');
require('../js/store.js');

// Deterministic org fixtures: these assertions name specific people, so the
// directory is set here instead of relying on whatever the app seeds.
const __fixtureUsers = [
  { id: 'u1790626000012', name: 'John Mahfouz', role: 'line_manager', managerId: null, lineId: 'line_1790626000001', lineIds: ['line_1790626000001'] },
  { id: 'u1790626000014', name: 'Amir Ayoup', role: 'district_manager', managerId: 'u1790626000012', lineId: 'line_1790626000001', lineIds: ['line_1790626000001'] },
  { id: 'u1790626000001', name: 'Marco Magdy', role: 'medical_rep', managerId: 'u1790626000014', lineId: 'line_1790626000001', lineIds: ['line_1790626000001'], areaId: 'area_marco_1', area: 'Mohndseen' },
  { id: 'u1790626000099', name: 'Other DM', role: 'district_manager', managerId: 'u1790626000012', lineId: 'line_1790626000001', lineIds: ['line_1790626000001'] },
  { id: 'u1790626000098', name: 'Other Rep', role: 'medical_rep', managerId: 'u1790626000099', lineId: 'line_1790626000001', lineIds: ['line_1790626000001'], areaId: 'area_other_1', area: 'Dokki' },
  { id: 'u1790626000000', name: 'Admin User', role: 'admin', managerId: null, lineId: null, lineIds: [] }
];
const __fixtureAreas = [
  { id: 'area_marco_1', name: 'Mohndseen', lineId: 'line_1790626000001', repId: 'u1790626000001', dmId: 'u1790626000014' },
  { id: 'area_marco_2', name: 'Nasr City', lineId: 'line_1790626000001', repId: 'u1790626000001', dmId: 'u1790626000014' },
  { id: 'area_other_1', name: 'Dokki', lineId: 'line_1790626000001', repId: 'u1790626000098', dmId: 'u1790626000099' },
  { id: 'area_other_2', name: 'Maadi', lineId: 'line_1790626000001', repId: 'u1790626000098', dmId: 'u1790626000099' }
];
const __fixtureLines = [
  { id: 'line_1790626000001', name: 'Cardio Line', products: [{ id: 'prod_1', name: 'Cardio 10' }] }
];
window.MASTER_DATA = window.MASTER_DATA || {};
window.MASTER_DATA.users = __fixtureUsers;
window.MASTER_DATA.areas = __fixtureAreas;
window.MASTER_DATA.productLines = __fixtureLines;
global.MASTER_DATA = window.MASTER_DATA;

// 2. Load users.js functions
const usersCode = fs.readFileSync('js/users.js', 'utf8');

// Compile userMgmt
eval(usersCode);
eval(fs.readFileSync('js/users-areas.js', 'utf8'));
eval(fs.readFileSync('js/users-render.js', 'utf8'));
eval(fs.readFileSync('js/users-form.js', 'utf8'));
eval(fs.readFileSync('js/users-actions.js', 'utf8'));

assert(window.userMgmt, 'userMgmt must be defined');
console.log('✓ userMgmt loaded successfully');

// Initialize userMgmt data
window.userMgmt.users = window.MASTER_DATA.users;
if (!window.MASTER_DATA.productLines || window.MASTER_DATA.productLines.length < 2) {
  window.MASTER_DATA.productLines = [
    { id: 'line_1790626000001', name: 'Line 1' },
    { id: 'line_1790626000002', name: 'Line 2' }
  ];
  (window.MASTER_DATA.areas || []).forEach((a, i) => {
    a.lineId = i % 2 === 0 ? 'line_1790626000001' : 'line_1790626000002';
  });
}
window.userMgmt.lines = window.MASTER_DATA.productLines;

// 3. Test getUserAssignedAreas for DM with multi-line coverage
const amirDM = window.userMgmt.users.find(u => u.name === 'Amir Ayoup');
assert(amirDM, 'Amir Ayoup DM must exist');
const amirAreas = window.userMgmt.getUserAssignedAreas(amirDM);
console.log(`✓ Amir Ayoup (DM) assigned areas: ${amirAreas.length}`);
assert(amirAreas.length >= 2, 'Amir should have multiple areas across his team');

// 4. Test formatAreasBadges output
const badgeHtml = window.userMgmt.formatAreasBadges(amirAreas, 'badge-primary', amirDM);
assert(badgeHtml.includes('openUserTerritoriesModal'), 'Must include openUserTerritoriesModal click event');
console.log('✓ formatAreasBadges correctly links to modal: ' + badgeHtml.replace(/<[^>]+>/g, ' ').trim());

// 5. Test Multi-Line User (John Mahfouz - LM)
const johnLM = window.userMgmt.users.find(u => u.name === 'John Mahfouz');
assert(johnLM, 'John Mahfouz LM must exist');
const johnAreas = window.userMgmt.getUserAssignedAreas(johnLM);
console.log(`✓ John Mahfouz (LM) assigned areas: ${johnAreas.length}`);

// Test modal data initialization
window.userMgmt.openUserTerritoriesModal(johnLM.id);
const modalData = window.userMgmt.currentTerritoriesModalData;
assert(modalData, 'Modal data must be populated');
assert.strictEqual(modalData.user.id, johnLM.id, 'User ID in modal must match');
console.log(`✓ Modal data initialized with ${modalData.areas.length} enriched areas`);

// Check if multiple lines detected
const uniqueLines = new Set(modalData.areas.map(a => a.lineId).filter(Boolean));
console.log(`✓ John Mahfouz manages territories across ${uniqueLines.size} product lines`);
assert(uniqueLines.size >= 2, 'Should detect multiple lines for line filtering');

// 6. Test Line Filter Switching
window.userMgmt.setTerritoriesLineFilter('line_1790626000001');
assert.strictEqual(window.userMgmt.activeTerritoriesLineFilter, 'line_1790626000001', 'Line filter must be updated');
console.log('✓ Line filter set to Cardio Line');

window.userMgmt.setTerritoriesLineFilter('all');
assert.strictEqual(window.userMgmt.activeTerritoriesLineFilter, 'all', 'Line filter reset to all');
console.log('✓ Line filter reset to all');

console.log('\n=== ALL TESTS PASSED (100%) ===');
