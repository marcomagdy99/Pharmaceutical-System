'use strict';
/**
 * Live-test findings (v2.3.20):
 * 1+2. Expense/service bell + Next Approver lost to the dual-write race:
 *      the claims API inserted next_approver_id = NULL, synced the null over
 *      the client's approver id and bumped master updated_at, so the
 *      client's notification-carrying master PUT 409'd and dropped.
 * 3.   Dark-mode white-on-white surfaces + missing global .btn-danger/
 *      .btn-success + ambiguous Cancel/Cancel dialog labels.
 * 4.   Users table Actions column unreachable on mobile.
 * 5.   Pharmacies/Hospitals directory: selectedReportLineId '' treated as a
 *      specific line (directory data itself is genuinely empty; no rows
 *      are fabricated here).
 * 6.   Coverage: DM/LM selecting themselves scoped to themselves only.
 * 7.   Dashboard vs Pharmacies Sales mismatch: product_id NULL rows counted
 *      in the summary, excluded in the report; raw line_id SQL prefilter
 *      dropped effective-line rows; client fallback kept unmatched rows.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

// --- 1+2: approver resolution unit behaviour -------------------------------
const {
  resolveHierarchy, approverIdForStatus, resolveFirstApprover,
  mergePreservingNonNull, buildApprovalNotification, upsertNotification
} = require(path.join(repoRoot, 'backend/src/utils/approverResolve'));

const users = [
  { id: 'rep1', name: 'Rep One', role: 'medical_rep', managerId: 'dm1', lineId: 'l1', status: 'Active' },
  { id: 'dm1', name: 'Dee Em', role: 'district_manager', managerId: 'lm1', lineId: 'l1', status: 'Active' },
  { id: 'lm1', name: 'El Em', role: 'line_manager', managerId: 'bu1', lineId: 'l1', status: 'Active' },
  { id: 'bu1', name: 'Bee You', role: 'business_unit', lineIds: ['l1'], status: 'Active' },
  { id: 'hr1', name: 'Aitch Ar', role: 'hr', status: 'Active' },
  { id: 'adm1', name: 'Admin', role: 'admin', status: 'Active' }
];
{
  const h = resolveHierarchy(users, [], { lineId: 'l1', requesterId: 'rep1' });
  assert.strictEqual(h.dmId, 'dm1');
  assert.strictEqual(h.lmId, 'lm1');
  assert.strictEqual(h.buId, 'bu1');
  const first = resolveFirstApprover(['dm', 'lm', 'hr'], h, users, 'rep1');
  assert.deepStrictEqual(first, { status: 'pending_dm', approverId: 'dm1', chain: ['dm', 'lm', 'hr'] },
    'first approver is the requester DM, not null');
  assert.strictEqual(approverIdForStatus('pending_lm', h, users, 'rep1'), 'lm1');
  assert.strictEqual(approverIdForStatus('pending_hr', h, users, 'rep1'), 'hr1');
  assert.strictEqual(approverIdForStatus('approved', h, users, 'rep1'), null, 'final status has no approver');
  assert.strictEqual(approverIdForStatus('rejected', h, users, 'rep1'), null);
  assert.strictEqual(approverIdForStatus('cancelled', h, users, 'rep1'), null);
}
{
  // No DM in this requester's hierarchy: skip to LM, mirroring the client.
  const noDm = users.filter((u) => u.id !== 'dm1')
    .map((u) => (u.id === 'rep1' ? { ...u, managerId: 'lm1' } : u));
  const h = resolveHierarchy(noDm, [], { lineId: 'l1', requesterId: 'rep1' });
  const first = resolveFirstApprover(['dm', 'lm', 'hr'], h, noDm, 'rep1');
  assert.strictEqual(first.status, 'pending_lm');
  assert.strictEqual(first.approverId, 'lm1');
  assert.deepStrictEqual(first.chain, ['lm', 'hr']);
}
{
  // DB-shaped rows (snake_case) resolve the same way.
  const dbUsers = users.map((u) => ({
    id: u.id, name: u.name, role: u.role, manager_id: u.managerId || null,
    line_id: u.lineId || null, line_ids: u.lineIds || [], status: u.status
  }));
  const h = resolveHierarchy(dbUsers, [], { lineId: 'l1', requesterId: 'rep1' });
  assert.strictEqual(h.dmId, 'dm1');
}
{
  // Sync merge: null must not erase the client's approver; a decision's
  // authoritative null (final) still clears it.
  const existing = { id: 'exp_1', status: 'pending_dm', nextApproverId: 'dm1', notes: 'keep' };
  const merged = mergePreservingNonNull(existing, { id: 'exp_1', status: 'pending_dm', nextApproverId: null, notes: null });
  assert.strictEqual(merged.nextApproverId, 'dm1', 'null does not overwrite the DM id');
  assert.strictEqual(merged.notes, 'keep');
  const cleared = mergePreservingNonNull(existing,
    { id: 'exp_1', status: 'approved', nextApproverId: null }, ['nextApproverId']);
  assert.strictEqual(cleared.nextApproverId, null, 'final decision clears the approver');
  assert.strictEqual(cleared.status, 'approved');
}
{
  const notif = buildApprovalNotification({
    kind: 'expense', id: 'exp_1', status: 'pending_dm', approverId: 'dm1',
    title: 'Expense Claim Pending Approval', message: 'm', actorName: 'Rep One', icon: '💵'
  });
  assert.strictEqual(notif.id, 'notif_req_expense_exp_1_pending_dm_dm1',
    'same deterministic id the client uses');
  assert.strictEqual(notif.userId, 'dm1');
  assert.strictEqual(notif.read, false);
  const payload = { notifications: [] };
  assert.strictEqual(upsertNotification(payload, notif), true);
  assert.strictEqual(upsertNotification(payload, { ...notif }), false, 'duplicate id is not inserted twice');
  assert.strictEqual(payload.notifications.length, 1);
  assert.strictEqual(buildApprovalNotification({ kind: 'expense', id: 'x', status: 'approved', approverId: null }), null);
}
console.log('ok 1+2a - approver resolution, merge and notification units');

// --- 1+2: routes wire it in (expenses and the identical services path) -----
for (const [file, kind] of [['backend/src/routes/expenses.js', 'expense'], ['backend/src/routes/services.js', 'service']]) {
  const src = read(file);
  assert.ok(!/wf\.initialStatus,\s*\n\s*null,/.test(src), `${file}: POST no longer inserts NULL next_approver_id`);
  assert.ok(src.includes('resolveFirstApprover'), `${file}: POST resolves the first approver`);
  assert.ok(src.includes('mergePreservingNonNull'), `${file}: master sync preserves non-null values`);
  assert.ok(src.includes('upsertNotification'), `${file}: notification inserted into master server-side`);
  assert.ok(/next_approver_id = \$/.test(src), `${file}: decision writes next_approver_id`);
  assert.ok(src.includes("allowNullFields: ['nextApproverId']"), `${file}: final decision may clear the approver`);
  assert.ok(src.includes(`kind: '${kind}'`), `${file}: deterministic ${kind} notification id`);
}
{
  const svc = read('backend/src/routes/services.js');
  assert.ok(svc.includes('shareApprovers'), 'services: per-share approvers resolved');
  assert.ok(/UPDATE service_shares SET status = \$1, approved_by = \$2::jsonb, next_approver_id = \$3/.test(svc),
    'services: share decision writes next_approver_id');
}
console.log('ok 1+2b - expenses and services routes resolve approver + bell server-side');

// --- 3: dark surfaces, global buttons, cancel labels -----------------------
{
  const reportsCss = read('css/reports.css');
  assert.ok(!reportsCss.includes('var(--gray-100, #222731)'),
    'reports.css dark blocks no longer use the light --gray-100');
  assert.ok((reportsCss.match(/background(?:-color)?: var\(--surface-alt\);/g) || []).length >= 4,
    'the four dark surfaces use --surface-alt');
  const styleCss = read('css/style.css');
  const outlineHover = styleCss.slice(styleCss.indexOf('.btn-outline:hover'));
  assert.ok(outlineHover.slice(0, 400).includes('background: var(--surface-hover)'),
    '.btn-outline:hover uses --surface-hover');
  assert.ok(/^\.btn-danger,/m.test(styleCss), 'global .btn-danger exists in style.css');
  assert.ok(/^\.btn-success,/m.test(styleCss), 'global .btn-success exists in style.css');
  const decisions = read('js/activities-decisions.js');
  assert.ok(decisions.includes('confirmBtn.textContent = "Cancel Request"'),
    'cancel confirm label is "Cancel Request"');
  assert.ok(decisions.includes('dismissBtn.textContent = "Keep Request"'),
    'cancel dismiss label is "Keep Request"');
  assert.ok(decisions.includes('dismissBtn.textContent = "Cancel"'),
    'dismiss label resets to Cancel for other decisions');
}
console.log('ok 3 - dark surfaces, global danger/success buttons, cancel dialog labels');

// --- 4: users mobile sticky actions ----------------------------------------
{
  const usersCss = read('css/users.css');
  const mobile = usersCss.slice(usersCss.indexOf('@media (max-width: 768px)'));
  const block = mobile.slice(0, mobile.indexOf('/* --- END: Responsive Fixes'));
  assert.ok(/th:last-child/.test(block) && /td\.user-actions-cell/.test(block),
    'actions header + cell targeted on mobile');
  assert.ok(/position: sticky;[\s\S]{0,200}right: 0;/.test(block), 'actions column sticks to the right');
  assert.ok(block.includes('min-width: 160px'), 'actions column min-width 160px');
}
console.log('ok 4 - users Actions column sticky-right on mobile');

// --- 5: directory ''/'none' line means all ---------------------------------
for (const file of ['js/pharmacies-report.js', 'js/hospitals-report.js']) {
  const src = read(file);
  assert.ok(src.includes("(!rawSelectedLineId || rawSelectedLineId === 'none') ? 'all' : rawSelectedLineId"),
    `${file}: ''/'none' treated as 'all' lines`);
}
console.log('ok 5 - pharmacies/hospitals empty line selection means all lines');

// --- 6: coverage DM/LM self = team ------------------------------------------
{
  const cov = read('js/coverage-report.js');
  const hits = cov.match(/selectedRep === 'all' \|\| selectedRep === user\.id/g) || [];
  assert.strictEqual(hits.length, 2, 'DM and LM branches both treat self as team scope');
}
console.log('ok 6 - coverage DM/LM self-selection is team scope');

// --- 7: sales mismatch -------------------------------------------------------
{
  const salesStore = read('backend/src/utils/salesStore.js');
  const summary = salesStore.slice(salesStore.indexOf('async function getSalesSummaryRows'));
  assert.ok(summary.includes('WHERE zeroed_by_bulk = FALSE AND product_id IS NOT NULL'),
    'dashboard summary excludes product_id NULL rows like the report');
  const reports = read('backend/src/routes/reports.js');
  assert.ok(!reports.includes("sqlWhere.push(`line_id = ANY("),
    'pharmacy-sales has no raw line_id SQL prefilter');
  assert.ok(reports.includes('getEffectiveLineId'), 'effective-line JS filter remains');
  const salesReport = read('js/sales-report.js');
  const fallback = salesReport.slice(salesReport.indexOf('function getFilteredPharmSalesRows'));
  assert.ok(fallback.slice(0, 2500).includes('.filter((r) => r && r.productId && !r.zeroedByBulk)'),
    'client fallback excludes unmatched-product and bulk-zeroed rows like the server');
}
console.log('ok 7 - dashboard/report/fallback sales rows agree');

console.log('test_live_test_findings.js PASSED');
