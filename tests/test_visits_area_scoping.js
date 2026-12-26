/**
 * @file test_visits_area_scoping.js
 * Verifies that the Area Filter dropdown on visits.html strictly scopes areas
 * to the manager's hierarchy (DMs only see their team's areas, not areas of other DMs,
 * and vacant areas without explicit DM assignment in multi-DM lines do not leak).
 */

const assert = require("assert");
const fs = require("fs");

console.log("=== RUNNING VISITS AREA SCOPING & HIERARCHY TEST ===");

// 1. Mock browser environment
const domMock = {
  elements: {},
  getElementById(id) {
    if (!this.elements[id]) {
      const defVal = id.toLowerCase().includes("search") ? "" : "all";
      this.elements[id] = {
        id,
        value: defVal,
        options: [],
        innerHTML: "",
        style: {},
        classList: { add() {}, remove() {} },
        addEventListener() {},
        replaceChildren() {},
      };
    }
    return this.elements[id];
  },
  querySelectorAll() {
    return [];
  },
  addEventListener() {},
};

global.document = domMock;
global.window = global;
global.visitsApp = {};
global.window.visitsApp = global.visitsApp;
global.window.location = { href: "visits.html", pathname: "visits.html", replace() {} };
global.window.addEventListener = () => {};
global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
global.sessionStorage = {
  getItem: (key) => {
    if (key === "pharma_user") return JSON.stringify(global.currentUser);
    return null;
  },
  setItem: () => {},
  removeItem: () => {},
};
global.escapeHtml = (s) => String(s || "");

require("../js/core-time.js");
require("../js/core-default-data.js");
require("../js/core-persistence.js");
require("../js/core-helpers.js");
require("../js/core-engines.js");
require("../js/core-nav.js");
require("../js/core-shell.js");
require("../js/app.js");
require("../js/store.js");

// Deterministic org fixtures: these assertions name specific people, so the
// directory is set here instead of relying on whatever the app seeds.
const __fixtureUsers = [
  { id: 'u1790626000012', name: 'John Mahfouz', role: 'line_manager', managerId: null, lineId: 'line_1790626000001', lineIds: ['line_1790626000001'] },
  { id: 'u1790626000014', name: 'Amir Ayoup', role: 'district_manager', managerId: 'u1790626000012', lineId: 'line_1790626000001', lineIds: ['line_1790626000001'] },
  { id: 'u1790626000001', name: 'Marco Magdy', role: 'medical_rep', managerId: 'u1790626000014', lineId: 'line_1790626000001', lineIds: ['line_1790626000001'], areaId: 'area_marco_1', area: 'Mohndseen' },
  { id: 'u1790626000099', name: 'Other DM', role: 'district_manager', managerId: 'u1790626000012', lineId: 'line_1790626000001', lineIds: ['line_1790626000001'] },
  { id: 'u1790626000098', name: 'Other Rep', role: 'medical_rep', managerId: 'u1790626000099', lineId: 'line_1790626000001', lineIds: ['line_1790626000001'], areaId: 'area_other_1', area: 'Dokki' },
  { id: 'u1790626000020', name: 'Jonathan Erian', role: 'district_manager', managerId: 'u1790626000012', lineId: 'line_1790626000001', lineIds: ['line_1790626000001'] },
  { id: 'u1790626000021', name: 'Mohamed Ramadan', role: 'medical_rep', managerId: 'u1790626000020', lineId: 'line_1790626000001', lineIds: ['line_1790626000001'], areaId: 'area_other_2', area: 'Maadi' },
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

global.checkAuth = () => global.currentUser;

const visitsCode = fs.readFileSync("js/visits-core.js", "utf8") + fs.readFileSync("js/visits-data.js", "utf8") + fs.readFileSync("js/visits-export.js", "utf8") + fs.readFileSync("js/visits.js", "utf8");
eval(visitsCode);

// Setup users & areas in window.MASTER_DATA
const allUsers = window.MASTER_DATA.users;
const amir = allUsers.find((u) => u.name === "Amir Ayoup");
const jonathan = allUsers.find((u) => u.name === "Jonathan Erian");
const marco = allUsers.find((u) => u.name === "Marco Magdy");
const mohamedRamadan = allUsers.find((u) => u.name === "Mohamed Ramadan");

assert.ok(amir, "Amir Ayoup DM must exist");
assert.ok(jonathan, "Jonathan Erian DM must exist");
assert.ok(marco, "Marco Magdy rep must exist");
assert.ok(mohamedRamadan, "Mohamed Ramadan rep must exist");

// Add test areas into store / MASTER_DATA
const testAreas = [
  { id: "area_dokki_vacant", name: "Dokki", lineId: "line_1790626000001", repId: null }, // Vacant in Line 1 (multi-DM line)
  { id: "area_maadi_vacant", name: "Maadi", lineId: "line_1790626000002", repId: null }, // Vacant in Line 2 (multi-DM line)
  { id: "area_mohndseen", name: "Mohndseen", lineId: "line_1790626000001", repId: marco.id },
  { id: "area_nasr", name: "Nasr City", lineId: "line_1790626000001", repId: marco.id },
  { id: "area_amir_vacant", name: "Amir Assigned Vacant", lineId: "line_1790626000001", repId: null, dmId: amir.id },
];
window.MASTER_DATA.areas = testAreas;

// Scenario 1: Amir Ayoup (DM) views All Team in Line
global.currentUser = amir;
global.currentUserRole = "district_manager";
global.isManager = true;
domMock.getElementById("filterRep").value = "all";
domMock.getElementById("filterLine").value = "all";

const amirAreas = window.getAvailableAreas();
const amirAreaNames = amirAreas.map((a) => a.name);
console.log("Amir Ayoup available areas:", amirAreaNames);

assert.ok(amirAreaNames.includes("Mohndseen"), "Amir must see Mohndseen (Marco's area)");
assert.ok(amirAreaNames.includes("Nasr City"), "Amir must see Nasr City (Marco's area)");
assert.ok(amirAreaNames.includes("Amir Assigned Vacant"), "Amir must see vacant area explicitly assigned to him");
assert.ok(!amirAreaNames.includes("Dokki"), "Amir must NOT see Dokki [Vacant] (unassigned vacant area in multi-DM line)!");
assert.ok(!amirAreaNames.includes("Maadi"), "Amir must NOT see Maadi [Vacant] (unassigned vacant area in multi-DM line)!");
console.log(" PASS: Dokki [Vacant] and Maadi [Vacant] are correctly excluded for Amir Ayoup.");

// Scenario 2: Amir filters by Marco Magdy specifically
domMock.getElementById("filterRep").value = marco.id;
const marcoFilteredAreas = window.getAvailableAreas();
const marcoFilteredNames = marcoFilteredAreas.map((a) => a.name);
console.log("Marco filtered areas for Amir:", marcoFilteredNames);

assert.ok(marcoFilteredNames.includes("Mohndseen"), "Must see Mohndseen");
assert.ok(marcoFilteredNames.includes("Nasr City"), "Must see Nasr City");
assert.ok(!marcoFilteredNames.includes("Dokki"), "Must NOT see Dokki");
assert.ok(!marcoFilteredNames.includes("Maadi"), "Must NOT see Maadi");
console.log(" PASS: Specific rep filter accurately scopes to only that rep's areas.");

// Scenario 3: Admin sees all areas
global.currentUser = allUsers.find((u) => u.role === "admin");
global.currentUserRole = "admin";
global.isManager = true;
domMock.getElementById("filterRep").value = "all";

const adminAreas = window.getAvailableAreas();
const adminAreaNames = adminAreas.map((a) => a.name);
console.log("Admin available areas count:", adminAreas.length);
assert.ok(adminAreaNames.includes("Dokki"), "Admin sees Dokki");
assert.ok(adminAreaNames.includes("Maadi"), "Admin sees Maadi");
assert.ok(adminAreaNames.includes("Mohndseen"), "Admin sees Mohndseen");
console.log(" PASS: Admin sees all areas.");

console.log("\n=== ALL VISITS AREA SCOPING TESTS PASSED (100%) ===");
