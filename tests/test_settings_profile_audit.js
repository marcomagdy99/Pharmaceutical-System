'use strict';
// Settings+Profile audit 2026-12-30: settings read scope, identity fields,
// password session renewal, profile validation, dead-default alignment.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.resolve(__dirname, '..', f), 'utf8');

const { scopeCompanySettings } = require('../backend/src/utils/masterScope');
const settings = {
  requireGpsValidation: true,
  gpsMaxDistanceMeters: 200,
  approvalWorkflows: { plans: { requireDm: true } },
  branding: { gradient: 'x' },
  targetPrivatePercentByLine: { line1: 60 },
  isProductionLaunched: false,
  futureSecretKey: 'nope',
};
const repView = scopeCompanySettings(settings, 'medical_rep');
assert.strictEqual(repView.requireGpsValidation, true, 'operational key stays for rep');
assert.ok(repView.approvalWorkflows, 'approvalWorkflows stays (client derives next approver)');
assert.strictEqual(repView.targetPrivatePercentByLine, undefined, 'Private % defaults hidden from rep');
assert.strictEqual(repView.isProductionLaunched, undefined);
assert.strictEqual(repView.futureSecretKey, undefined, 'unknown future keys hidden by default');
assert.strictEqual(scopeCompanySettings(settings, 'admin'), settings, 'admin full');
assert.strictEqual(scopeCompanySettings(settings, 'hr'), settings, 'hr full');

// GET /api/settings applies the same scope (no bypass around master payload).
const settingsRoute = read('backend/src/routes/settings.js');
assert.ok(settingsRoute.includes('scopeCompanySettings('), 'settings GET scoped');
assert.ok(settingsRoute.includes("requireRoles(['admin'])"), 'settings PUT admin only');

// Identity fields a user cannot rewrite about themselves via master-save.
const guards = read('backend/src/utils/masterGuards.js');
for (const f of ['dmId', 'hireDate', 'nameAr', 'mustChangePassword', 'passwordHash', 'managerId', 'productIds', 'leaveBalance']) {
  assert.ok(guards.includes(`${f}: existingUser.${f}`), `${f} preserved from stored record`);
}

// Password change renews the current session instead of silently killing it.
const auth = read('backend/src/routes/auth.js');
assert.ok(auth.includes('RETURNING token_version'), 'password change reads new token_version');
assert.ok(/token_version[\s\S]{0,600}setSessionCookie/.test(auth), 'fresh session cookie issued');

// PATCH /me: impersonation blocked, validation present, audited.
const users = read('backend/src/routes/users.js');
const meBlock = users.slice(users.indexOf("router.patch('/me'"), users.indexOf("router.patch('/:id'"));
assert.ok(meBlock.includes('impersonatedBy'), 'PATCH /me blocked while impersonating');
assert.ok(meBlock.includes('Name is too long'), 'name length validated');
assert.ok(meBlock.includes('Phone number format is invalid'), 'phone format validated');
assert.ok(meBlock.includes('Photo URL is invalid'), 'photoURL scheme/length validated');
assert.ok(meBlock.includes('PROFILE_UPDATED'), 'profile update audited');

// Frontend defaults/text match actual behavior.
const profileHtml = read('profile.html');
assert.ok(profileHtml.includes('<option value="none" selected>None - Friday Only'), 'weekend default is Friday Only');
assert.ok(!profileHtml.includes('Administrator or HR'), 'HR does not manage users');
assert.ok(profileHtml.includes('id="emergencyLeaveText">0 / 6'), 'emergency default matches calculation');
assert.ok(!profileHtml.includes('expire and become missed'), 'expiry hint matches hide-only behavior');
assert.ok(profileHtml.includes('autocomplete="current-password"'));
assert.ok(profileHtml.includes('autocomplete="new-password"'));

const profileJs = read('js/profile.js');
assert.ok(profileJs.includes('...(prevWorkflows.commercialServices || {})'), 'workflow save keeps hidden keys');
assert.ok(profileJs.includes('...prevBranding'), 'branding save keeps hidden keys');
assert.ok(profileJs.includes('Password cannot be changed while impersonating'), 'impersonation notice shown');

// Leaves frontend honors requireHr like the server.
const leaves = read('js/leaves.js');
assert.ok(leaves.includes('const requireHr = lvsWf.requireHr !== false;'));
assert.strictEqual((leaves.match(/if \(requireHr\) initialApprovals\.hr/g) || []).length, 3);

// Absent-key defaults agree front/back: relocation DM on, GPS on.
assert.ok(read('js/store.js').includes('if (wf.requireDm !== false) chainLoc.push("dm")'));
assert.ok(!read('js/visits.js').includes('!!companySettings.requireGpsValidation'));

// Blank Private % default means "no default", not 0%.
assert.ok(read('js/sales-report.js').includes("raw === undefined || raw === null || raw === ''"));

console.log('test_settings_profile_audit: ok');
