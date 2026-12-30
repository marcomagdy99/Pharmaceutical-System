'use strict';
// Marco's Settings/Profile decisions, 2026-12-30.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.resolve(__dirname, '..', f), 'utf8');

// 1. Dead Email/Push toggles removed.
const profileHtml = read('profile.html');
assert.ok(!profileHtml.includes('Email Notifications'), 'email toggle removed');
assert.ok(!profileHtml.includes('Push Notifications'), 'push toggle removed');
assert.ok(!profileHtml.includes('preferencesForm'), 'preferences form removed');
const profileJs = read('js/profile.js');
assert.ok(!profileJs.includes('preferencesForm'), 'preferences handler removed');

// 2. Photo syncs to server compressed small, shows in Topbar.
assert.ok(profileJs.includes('const maxDim = 256'), 'photo compressed to 256px');
assert.ok(profileJs.includes('/api/users/me'), 'photo saved via PATCH /me');
assert.ok(profileJs.includes('photoURL: photoData'), 'photoURL sent to server');
assert.ok(!profileJs.includes('localStorage.setItem("user_photo_"'), 'photo no longer local-only');
const coreNav = read('js/core-nav.js');
assert.ok(coreNav.includes('getUserPhotoUrl'), 'topbar/sidebar read server photo');
assert.ok(coreNav.includes('user-avatar-img'), 'avatar image rendered');
const usersRoute = read('backend/src/routes/users.js');
assert.ok(usersRoute.includes('photoStr.length > 150000'), 'server photo size cap tightened');

// 3. Name/Phone Admin-only including API and master-save.
const meBlock = usersRoute.slice(usersRoute.indexOf("router.patch('/me'"), usersRoute.indexOf("router.patch('/:id'"));
assert.ok(meBlock.includes('Name and Phone are managed by the System Administrator'), 'PATCH /me refuses name/phone change');
const guards = read('backend/src/utils/masterGuards.js');
assert.ok(guards.includes('name: existingUser.name'), 'master-save preserves name');
assert.ok(guards.includes('phone: existingUser.phone'), 'master-save preserves phone');

// 4. GPS flag behaviour kept (recorded with audit flag, not blocked).
assert.ok(profileHtml.includes('audit flag is reported'), 'GPS flag hint kept');

// 5. Cash Disbursement off blocks everyone except Admin.
const { resolveTransition } = require('../backend/src/utils/workflowStatuses');
const disburse = (role, enabled) => resolveTransition({
  wfKey: 'expenses', currentStatus: 'approved', role, intent: 'disburse',
  actorId: 'a1', ownerId: 'r1', disbursementEnabled: enabled,
});
assert.strictEqual(disburse('hr', false).ok, false, 'HR blocked when disbursement off');
assert.strictEqual(disburse('hr', false).code, 'DISBURSEMENT_DISABLED');
assert.strictEqual(disburse('admin', false).ok, true, 'Admin exception');
assert.strictEqual(disburse('hr', true).ok, true, 'HR allowed when on');
assert.ok(read('js/workflow-engine.js').includes('requireDisbursement === false && baseRole !== "admin"'),
  'client mirrors admin exception');
assert.ok(read('backend/src/routes/expenses.js').includes('disbursementEnabled'), 'expenses API passes the setting');
assert.ok(guards.includes('disbursementEnabled:'), 'master-save passes the setting');

// 6. Minimum Evening Visits: visits stay in Actual; only the day is credited
// as a Daily Report Day at/above the minimum (Marco clarified 2026-12-30).
const sopsSrc = read('js/sops-report.js');
function grab(name) {
  const m = sopsSrc.match(new RegExp('function ' + name + '\\([^)]*\\) \\{[\\s\\S]*?\\n\\}'));
  assert.ok(m, name + ' must exist');
  return m[0];
}
const sops = new Function(
  ['getSopsVisitHalf', 'isSopsEveningVisit', 'countSopsReportDays'].map(grab).join('\n')
  + '\nreturn { isSopsEveningVisit, countSopsReportDays };'
)();
const day = (date, pmCount, amCount) => [
  ...Array.from({ length: amCount }, () => ({ date, period: 'AM', time: '10:00' })),
  ...Array.from({ length: pmCount }, () => ({ date, period: 'PM', time: '15:00' })),
];
// 21st meets the minimum (4 PM), 22nd is below it (3 PM), 23rd is PM-exempt.
const visits = [...day('2026-12-21', 4, 2), ...day('2026-12-22', 3, 5), ...day('2026-12-23', 0, 3)];
assert.strictEqual(visits.length, 17, 'fixture: 17 counted visits');
assert.strictEqual(sops.countSopsReportDays(visits, 4, (d) => d === '2026-12-23'), 2,
  'only the at-minimum and PM-exempt days are credited; below-minimum day is not');
assert.strictEqual(sops.countSopsReportDays(visits, 4, null), 1, 'without exemption only the at-minimum day counts');
assert.strictEqual(sops.countSopsReportDays(visits, 0, null), 3, 'minimum 0 disables the rule');
assert.ok(sopsSrc.includes('const actualVisits = countedVisits.length;'),
  'Actual keeps every counted visit, including below-minimum days');
assert.ok(sopsSrc.includes('countSopsReportDays(countedVisits, minPmVisits'), 'rule wired into Daily Report Days');
assert.ok(!sopsSrc.includes('filterSopsVisitsByEveningMinimum'), 'visits are no longer filtered out by the minimum');

// 7. Planned auto-expiry deletes entirely; pending approval survives.
const { isExpiredPlannedVisit, purgeExpiredPlannedVisits } = require('../backend/src/utils/visitExpiry');
assert.strictEqual(isExpiredPlannedVisit({ status: 'planned', date: '2026-12-20' }, 7, '2026-12-30'), true);
assert.strictEqual(isExpiredPlannedVisit({ status: 'planned', date: '2026-12-24' }, 7, '2026-12-30'), false);
assert.strictEqual(isExpiredPlannedVisit({ status: 'pending_approval', date: '2026-12-01' }, 7, '2026-12-30'), false,
  'pending approval stays approvable');
assert.strictEqual(isExpiredPlannedVisit({ status: 'completed', date: '2026-12-01' }, 7, '2026-12-30'), false);
assert.strictEqual(isExpiredPlannedVisit({ status: 'rejected', date: '2026-12-01' }, 7, '2026-12-30'), false);
(async () => {
  let sql = ''; let params = null;
  await purgeExpiredPlannedVisits(async (q, p) => { sql = q; params = p; return { rowCount: 2 }; }, 7, '2026-12-30');
  assert.ok(sql.includes("DELETE FROM visits WHERE status = 'planned'"), 'purge deletes planned rows');
  assert.deepStrictEqual(params, ['2026-12-30', 7]);
  assert.ok(read('backend/src/routes/visits.js').includes('purgeExpiredPlannedVisits(query'), 'purge runs on visits read');
  assert.ok(profileHtml.includes('deleted permanently'), 'expiry hint says deleted');

  // 8. Visit time conflict setting exposed in Settings UI and saved.
  assert.ok(profileHtml.includes('id="toggleVisitTimeConflict"'), 'conflict toggle in Settings');
  assert.ok(profileJs.includes('enforceVisitTimeConflict'), 'conflict setting loaded/saved');
  assert.ok(read('js/core-helpers.js').includes('enforceVisitTimeConflict === false'), 'conflict check reads the setting');

  console.log('Settings/Profile decisions: all checks passed');
})().catch((err) => { console.error(err); process.exit(1); });
