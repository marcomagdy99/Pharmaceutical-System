'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

// Regression: LM on Challengers+Pioneers saw vacant areas from every company
// line. Same area exists per line and manager matching by area name leaks
// across lines, so vacant options must be gated on the user's own lines
// (BU/GM included); admin/HR keep full view.
global.window = global;
window.normalizeRole = (r) => String(r || '').toLowerCase();
window.getAreaManagerId = () => 'dm1'; // name-match leak: every copy maps to dm1
global.getAreaManagerId = window.getAreaManagerId;
window.isAreaManagedByDm = () => true;
window.getAllSubordinates = () => [{ id: 'lm1' }, { id: 'dm1' }];

const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'visits-core.js'), 'utf8');
const slice = src.slice(src.indexOf('function _getUserEffectiveLineIds'), src.indexOf('function _getLocalDateStr'));
(0, eval)(slice + '\nwindow._isVacantAreaAuthorized = _isVacantAreaAuthorized;');
const _isVacantAreaAuthorized = window._isVacantAreaAuthorized;

const users = [
  { id: 'lm1', role: 'line_manager', lineIds: ['challengers', 'pioneers'] },
  { id: 'dm1', role: 'district_manager', managerId: 'lm1', lineIds: ['pioneers'] },
];
const lm = users[0];
const own = { id: 'a1', name: 'Giza V - Brick 2', lineId: 'pioneers', dmId: 'dm1' };
const otherLine = { id: 'a2', name: 'Giza V - Brick 2', lineId: 'derma', dmId: 'dm1' };
const noLine = { id: 'a3', name: 'Giza V - Brick 2', dmId: 'dm1' };

assert.strictEqual(_isVacantAreaAuthorized(own, lm, 'line_manager', users), true, 'LM sees own-line vacant');
assert.strictEqual(_isVacantAreaAuthorized(otherLine, lm, 'line_manager', users), false, 'LM does not see other-line vacant');
assert.strictEqual(_isVacantAreaAuthorized(noLine, lm, 'line_manager', users), false, 'LM does not see line-less vacant');

const bu = { id: 'bu1', role: 'business_unit', lineIds: ['pioneers'] };
assert.strictEqual(_isVacantAreaAuthorized(otherLine, bu, 'business_unit', users), false, 'BU own lines only');
const gm = { id: 'gm1', role: 'general_manager', lineIds: ['pioneers'] };
assert.strictEqual(_isVacantAreaAuthorized(otherLine, gm, 'general_manager', users), false, 'GM own lines only');
const dm = users[1];
assert.strictEqual(_isVacantAreaAuthorized(otherLine, dm, 'district_manager', users), false, 'DM own lines only');
const pm = { id: 'pm1', role: 'product_manager', lineIds: ['derma'] };
assert.strictEqual(_isVacantAreaAuthorized(otherLine, pm, 'product_manager', users), true, 'PM sees his line');
assert.strictEqual(_isVacantAreaAuthorized(own, pm, 'product_manager', users), false, 'PM does not see other line');
assert.strictEqual(_isVacantAreaAuthorized(otherLine, { id: 'hr1' }, 'hr', users), true, 'HR full view');
assert.strictEqual(_isVacantAreaAuthorized(otherLine, { id: 'ad1' }, 'admin', users), true, 'admin full view');

// The other dropdown builders carry the same own-line gate.
const shared = fs.readFileSync(path.join(__dirname, '..', 'js', 'shared-report.js'), 'utf8');
assert.ok(shared.includes('ownLineIds.has(a.lineId)'), 'reports rep dropdown gated on own lines');
assert.ok(shared.includes('getEffectiveLineIdsForUser(user).has(targetVacant.lineId)'), 'reports vacant selection gated');
const ach = fs.readFileSync(path.join(__dirname, '..', 'js', 'achievements-report.js'), 'utf8');
assert.ok(ach.includes('ownLineIds.includes(a.lineId)'), 'achievements area list gated on own lines');
const visits = fs.readFileSync(path.join(__dirname, '..', 'js', 'visits.js'), 'utf8');
assert.ok(!visits.includes('!a.lineId || mgrLineIds.includes(a.lineId)'), 'visits modal no line-less vacant');

console.log('test_vacant_area_scope.js PASSED');
