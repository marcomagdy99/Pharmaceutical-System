'use strict';
const assert = require('assert');
const { scopeMasterPayload, mergeScopedMasterPayload } = require('../backend/src/utils/masterScope');
const { guardCatalogWrites } = require('../backend/src/utils/masterCatalog');
const { loadStateRoute, callRoute } = require('./support/masterRouteStub');

console.log('=== Calendar+Quizzes backend: quiz/score read scope + Admin/PM-only writes (Marco, 2026-12-30) ===');

const clone = (v) => JSON.parse(JSON.stringify(v));

// rep_t moved from L1 to L2 after earning s_old on the L1 quiz.
const base = {
  users: [
    { id: 'u_admin', role: 'admin' },
    { id: 'u_hr', role: 'hr' },
    { id: 'u_pm1', role: 'product_manager', lineId: 'L1', lineIds: ['L1'] },
    { id: 'u_dm1', role: 'district_manager', lineId: 'L1' },
    { id: 'u_rep1', role: 'medical_rep', managerId: 'u_dm1', lineId: 'L1', status: 'Active' },
    { id: 'u_rep_inactive', role: 'medical_rep', managerId: 'u_dm1', lineId: 'L1', status: 'Inactive' },
    { id: 'u_rep_t', role: 'medical_rep', managerId: 'u_dm2', lineId: 'L2', status: 'Active' },
    { id: 'u_dm2', role: 'district_manager', lineId: 'L2' },
    { id: 'u_rep2', role: 'medical_rep', managerId: 'u_dm2', lineId: 'L2', status: 'Active' }
  ],
  productLines: [{ id: 'L1', name: 'Line 1' }, { id: 'L2', name: 'Line 2' }],
  areas: [],
  quizzes: [
    { id: 'q_global', title: 'Global', date: '2026-12-01', totalMarks: 50, lineId: null, lineIds: [], createdBy: 'u_admin' },
    { id: 'q_l1', title: 'Line 1 Quiz', date: '2026-12-02', totalMarks: 50, lineId: 'L1', lineIds: ['L1'], createdBy: 'u_pm1' },
    { id: 'q_l2', title: 'Line 2 Quiz', date: '2026-12-03', totalMarks: 50, lineId: 'L2', lineIds: ['L2'], createdBy: 'u_admin' }
  ],
  quizScores: [
    { id: 's1', quizId: 'q_l1', userId: 'u_rep1', score: 40, totalMarks: 50 },
    { id: 's_inactive', quizId: 'q_l1', userId: 'u_rep_inactive', score: 30, totalMarks: 50 },
    { id: 's_old', quizId: 'q_l1', userId: 'u_rep_t', score: 35, totalMarks: 50 },
    { id: 's_global1', quizId: 'q_global', userId: 'u_rep1', score: 45, totalMarks: 50 },
    { id: 's2', quizId: 'q_l2', userId: 'u_rep2', score: 20, totalMarks: 50 },
    { id: 's_t2', quizId: 'q_l2', userId: 'u_rep_t', score: 25, totalMarks: 50 }
  ]
};

const ctxFor = {
  admin: { subordinateIds: [], lineIds: [] },
  hr: { subordinateIds: [], lineIds: [] },
  pm1: { subordinateIds: ['u_pm1'], lineIds: ['L1'] },
  dm1: { subordinateIds: ['u_dm1', 'u_rep1', 'u_rep_inactive'], lineIds: ['L1'] },
  rep1: { subordinateIds: ['u_rep1'], lineIds: ['L1'] },
  repT: { subordinateIds: ['u_rep_t'], lineIds: ['L2'] }
};
const view = (id, role, ctx) => scopeMasterPayload(clone(base), { id, role }, role, ctx);
const ids = (arr) => arr.map((x) => x.id).sort();

// --- Read scope ---
assert.deepStrictEqual(ids(view('u_admin', 'admin', ctxFor.admin).quizScores), ids(base.quizScores), 'Admin reads all scores');
assert.deepStrictEqual(ids(view('u_admin', 'admin', ctxFor.admin).quizzes), ids(base.quizzes), 'Admin reads all quizzes');

const hrView = view('u_hr', 'hr', ctxFor.hr);
assert.deepStrictEqual(hrView.quizzes, [], 'HR reads no quizzes');
assert.deepStrictEqual(hrView.quizScores, [], 'HR reads no scores');

// Transferred rep: own scores by rep id, incl. the old-line score and its quiz.
const repTView = view('u_rep_t', 'medical_rep', ctxFor.repT);
assert.deepStrictEqual(ids(repTView.quizScores), ['s_old', 's_t2'], 'transferred rep still reads own old-line score');
assert.ok(ids(repTView.quizzes).includes('q_l1'), 'old-line quiz stays readable so the score is not orphaned');
assert.ok(!ids(repTView.quizScores).includes('s2'), 'rep never reads a colleague score');

const rep1View = view('u_rep1', 'medical_rep', ctxFor.rep1);
assert.deepStrictEqual(ids(rep1View.quizScores), ['s1', 's_global1'], 'rep reads own scores only');
assert.deepStrictEqual(ids(rep1View.quizzes), ['q_global', 'q_l1'], 'rep reads global + own-line quizzes');

// DM: subtree only (inactive rep included server-side; hiding is display-only).
const dmView = view('u_dm1', 'district_manager', ctxFor.dm1);
assert.deepStrictEqual(ids(dmView.quizScores), ['s1', 's_global1', 's_inactive'], 'DM reads subtree scores only');
assert.deepStrictEqual(ids(dmView.quizzes), ['q_global', 'q_l1'], 'DM reads global + team-line quizzes');

// PM: reps currently on own line (transferred-out rep and L2 gone), global quiz visible.
const pmView = view('u_pm1', 'product_manager', ctxFor.pm1);
assert.deepStrictEqual(ids(pmView.quizScores), ['s1', 's_global1', 's_inactive'], 'PM reads own-line reps scores only');
assert.deepStrictEqual(ids(pmView.quizzes), ['q_global', 'q_l1'], 'PM reads global + own-line quizzes');

// --- Write path: merge scoped payload, then catalog guard (masterGuards order) ---
function push(actorId, role, ctx, mutate) {
  const incoming = view(actorId, role, ctx);
  mutate(incoming);
  const merged = mergeScopedMasterPayload(clone(base), incoming, { id: actorId, role }, role, ctx);
  const { rejected } = guardCatalogWrites(merged, clone(base), { id: actorId, role }, role, ctx);
  return { payload: merged, rejected };
}
const scoreOf = (payload, id) => payload.quizScores.find((s) => s.id === id);
const quizOf = (payload, id) => payload.quizzes.find((q) => q.id === id);

// Clean scoped save from any role: hidden records restored, nothing rejected.
for (const [id, role, ctx] of [
  ['u_rep1', 'medical_rep', ctxFor.rep1],
  ['u_dm1', 'district_manager', ctxFor.dm1],
  ['u_pm1', 'product_manager', ctxFor.pm1],
  ['u_hr', 'hr', ctxFor.hr]
]) {
  const clean = push(id, role, ctx, () => {});
  assert.deepStrictEqual(clean.rejected, [], `${role} clean scoped save has no rejections`);
  assert.deepStrictEqual(ids(clean.payload.quizScores), ids(base.quizScores), `${role} clean save keeps every score`);
  assert.deepStrictEqual(ids(clean.payload.quizzes), ids(base.quizzes), `${role} clean save keeps every quiz`);
}

// Rep cannot write/delete own or others' scores, nor create a quiz.
const repTamper = push('u_rep1', 'medical_rep', ctxFor.rep1, (p) => {
  p.quizScores.find((s) => s.id === 's1').score = 50;
  p.quizScores = p.quizScores.filter((s) => s.id !== 's_global1');
  p.quizScores.push({ id: 's_fake', quizId: 'q_l1', userId: 'u_rep2', score: 50, totalMarks: 50 });
  p.quizzes.push({ id: 'q_fake', title: 'Fake', lineId: 'L1', lineIds: ['L1'] });
});
assert.strictEqual(scoreOf(repTamper.payload, 's1').score, 40, 'rep cannot edit own score');
assert.ok(scoreOf(repTamper.payload, 's_global1'), 'rep cannot delete own score');
assert.ok(!scoreOf(repTamper.payload, 's_fake'), 'rep cannot create a score for another rep');
assert.ok(!quizOf(repTamper.payload, 'q_fake'), 'rep cannot create a quiz');
assert.ok(repTamper.rejected.length >= 4, 'rep tampering is reported, not silently swallowed');

// Rep sending the whole company payload (direct API) still cannot touch others.
const repDirect = clone(base);
repDirect.quizScores.find((s) => s.id === 's2').score = 50;
repDirect.quizScores = repDirect.quizScores.filter((s) => s.id !== 's_old');
const repDirectGuard = guardCatalogWrites(repDirect, clone(base), { id: 'u_rep1' }, 'medical_rep', ctxFor.rep1);
assert.strictEqual(scoreOf(repDirect, 's2').score, 20, 'rep cannot edit another rep score via full payload');
assert.ok(scoreOf(repDirect, 's_old'), 'rep cannot delete another rep score via full payload');
assert.ok(repDirectGuard.rejected.some((r) => r.collection === 'quizScores'), 'direct tampering reported');

// HR cannot write quizzes/scores at all.
const hrWrite = push('u_hr', 'hr', ctxFor.hr, (p) => {
  p.quizzes.push({ id: 'q_hr', title: 'HR Quiz', lineId: 'L1', lineIds: ['L1'] });
  p.quizScores.push({ id: 's_hr', quizId: 'q_l1', userId: 'u_rep1', score: 50, totalMarks: 50 });
});
assert.ok(!quizOf(hrWrite.payload, 'q_hr'), 'HR cannot create a quiz');
assert.ok(!scoreOf(hrWrite.payload, 's_hr'), 'HR cannot create a score');
assert.deepStrictEqual(ids(hrWrite.payload.quizScores), ids(base.quizScores), 'HR write leaves scores untouched');

// DM (manager, not PM) cannot write either.
const dmWrite = push('u_dm1', 'district_manager', ctxFor.dm1, (p) => {
  p.quizScores.find((s) => s.id === 's1').score = 50;
});
assert.strictEqual(scoreOf(dmWrite.payload, 's1').score, 40, 'DM cannot edit a subtree score');

// PM: create/edit/delete own-line quiz (future date allowed), enter/clear scores.
const pmCreate = push('u_pm1', 'product_manager', ctxFor.pm1, (p) => {
  p.quizzes.push({ id: 'q_new', title: 'New', date: '2099-01-01', totalMarks: 10, lineId: 'L1', lineIds: ['L1'], createdBy: 'u_admin' });
  p.quizScores.push({ id: 's_new', quizId: 'q_new', userId: 'u_rep1', score: 9, totalMarks: 10 });
});
assert.ok(quizOf(pmCreate.payload, 'q_new'), 'PM creates own-line quiz');
assert.strictEqual(quizOf(pmCreate.payload, 'q_new').createdBy, 'u_pm1', 'creator is the PM, not a spoofed value');
assert.ok(scoreOf(pmCreate.payload, 's_new'), 'PM enters a score on the new own-line quiz');
assert.deepStrictEqual(pmCreate.rejected, [], 'PM own-line create is not rejected');

const pmEdit = push('u_pm1', 'product_manager', ctxFor.pm1, (p) => {
  const q = p.quizzes.find((x) => x.id === 'q_l1');
  q.title = 'Renamed'; q.date = '2099-06-01'; q.totalMarks = 60;
  p.quizScores.find((s) => s.id === 's1').score = 55;
  p.quizScores = p.quizScores.filter((s) => s.id !== 's_inactive');
});
assert.strictEqual(quizOf(pmEdit.payload, 'q_l1').title, 'Renamed', 'PM edits own-line quiz');
assert.strictEqual(quizOf(pmEdit.payload, 'q_l1').date, '2099-06-01', 'future quiz date allowed');
assert.strictEqual(scoreOf(pmEdit.payload, 's1').score, 55, 'PM edits own-line score');
assert.ok(!scoreOf(pmEdit.payload, 's_inactive'), 'PM clears (deletes) an own-line score');
assert.deepStrictEqual(pmEdit.rejected, [], 'PM own-line edit is not rejected');

const pmDelete = push('u_pm1', 'product_manager', ctxFor.pm1, (p) => {
  p.quizzes = p.quizzes.filter((q) => q.id !== 'q_l1');
  p.quizScores = p.quizScores.filter((s) => s.quizId !== 'q_l1');
});
assert.ok(!quizOf(pmDelete.payload, 'q_l1'), 'PM deletes own-line quiz');
assert.ok(!scoreOf(pmDelete.payload, 's_old'), 'quiz delete cascades to transferred-out rep score');
assert.deepStrictEqual(ids(pmDelete.payload.quizScores), ['s2', 's_global1', 's_t2'], 'only the deleted quiz scores are gone');

// PM cannot write other-line / global quizzes or scores.
const pmOut = push('u_pm1', 'product_manager', ctxFor.pm1, (p) => {
  p.quizzes.push({ id: 'q_pm_global', title: 'PM Global', lineId: null, lineIds: [] });
  p.quizzes.push({ id: 'q_pm_l2', title: 'PM L2', lineId: 'L2', lineIds: ['L2'] });
  p.quizzes.find((q) => q.id === 'q_global').title = 'Hijacked';
  p.quizzes = p.quizzes.filter((q) => q.id !== 'q_global');
  p.quizScores.find((s) => s.id === 's_global1').score = 1;
  p.quizScores.push({ id: 's_pm_l2', quizId: 'q_l2', userId: 'u_rep1', score: 10, totalMarks: 50 });
  p.quizScores.push({ id: 's_pm_rep2', quizId: 'q_l1', userId: 'u_rep2', score: 10, totalMarks: 50 });
});
assert.ok(!quizOf(pmOut.payload, 'q_pm_global'), 'PM cannot create a global quiz');
assert.ok(!quizOf(pmOut.payload, 'q_pm_l2'), 'PM cannot create an other-line quiz');
assert.strictEqual(quizOf(pmOut.payload, 'q_global').title, 'Global', 'PM cannot edit/delete the global quiz');
assert.strictEqual(scoreOf(pmOut.payload, 's_global1').score, 45, 'PM cannot edit scores on a global quiz');
assert.ok(!scoreOf(pmOut.payload, 's_pm_l2'), 'PM cannot score on another line quiz');
assert.ok(!scoreOf(pmOut.payload, 's_pm_rep2'), 'PM cannot score a rep from another line');
assert.ok(pmOut.rejected.length >= 5, 'PM out-of-scope writes are reported');

// PM direct full-payload tampering with L2 records is refused too.
const pmDirect = clone(base);
pmDirect.quizzes.find((q) => q.id === 'q_l2').title = 'Hijacked';
pmDirect.quizScores = pmDirect.quizScores.filter((s) => s.id !== 's2');
guardCatalogWrites(pmDirect, clone(base), { id: 'u_pm1' }, 'product_manager', ctxFor.pm1);
assert.strictEqual(quizOf(pmDirect, 'q_l2').title, 'Line 2 Quiz', 'PM cannot edit other-line quiz via full payload');
assert.ok(scoreOf(pmDirect, 's2'), 'PM cannot delete other-line score via full payload');

// Admin: global + specific line, edit/delete anything (guard bypass).
const adminPayload = clone(base);
adminPayload.quizzes.push({ id: 'q_admin_l2', title: 'Admin L2', lineId: 'L2', lineIds: ['L2'] });
adminPayload.quizzes = adminPayload.quizzes.filter((q) => q.id !== 'q_global');
adminPayload.quizScores = adminPayload.quizScores.filter((s) => s.quizId !== 'q_global');
guardCatalogWrites(adminPayload, clone(base), { id: 'u_admin' }, 'admin', ctxFor.admin);
assert.ok(quizOf(adminPayload, 'q_admin_l2'), 'Admin creates a line-specific quiz');
assert.ok(!quizOf(adminPayload, 'q_global'), 'Admin deletes the global quiz');

// Legacy id-less scores: the client synthesizes quizId_userId ids, which must
// neither look like tampering on a clean save nor block a PM edit.
const legacyBase = clone(base);
legacyBase.users.push({ id: 'u_rep3', role: 'medical_rep', managerId: 'u_dm1', lineId: 'L1', status: 'Active' });
legacyBase.quizScores.push({ quizId: 'q_global', userId: 'u_rep3', score: 11, totalMarks: 50 });
legacyBase.quizScores.push({ quizId: 'q_l1', userId: 'u_rep3', score: 12, totalMarks: 50 });
const legacyIncoming = scopeMasterPayload(clone(legacyBase), { id: 'u_pm1', role: 'product_manager' }, 'product_manager', ctxFor.pm1);
legacyIncoming.quizScores = legacyIncoming.quizScores.map((s) => ({ ...s, id: s.id || `${s.quizId}_${s.userId}` }));
legacyIncoming.quizScores.find((s) => s.id === 'q_l1_u_rep3').score = 13;
const legacyMerged = mergeScopedMasterPayload(clone(legacyBase), legacyIncoming, { id: 'u_pm1', role: 'product_manager' }, 'product_manager', ctxFor.pm1);
const legacyGuard = guardCatalogWrites(legacyMerged, clone(legacyBase), { id: 'u_pm1' }, 'product_manager', ctxFor.pm1);
assert.deepStrictEqual(legacyGuard.rejected, [], 'synthesized ids on legacy scores produce no rejections');
assert.strictEqual(legacyMerged.quizScores.find((s) => s.quizId === 'q_l1' && s.userId === 'u_rep3').score, 13, 'PM edits a legacy id-less own-line score');
assert.strictEqual(legacyMerged.quizScores.find((s) => s.quizId === 'q_global' && s.userId === 'u_rep3').score, 11, 'legacy global score untouched');

// --- Route level: rep PUT /api/state/master cannot rewrite scores ---
(async () => {
  const stored = {
    ...clone(base),
    doctors: [], pharmacies: [], hospitals: [], leaves: [], expenses: [],
    services: [], notifications: [], distributors: [], companySettings: {}
  };
  const { router, clientCalls } = loadStateRoute({
    query: async () => ({ rows: [], rowCount: 0 }),
    clientQuery: async (sql) => {
      if (/SELECT payload, updated_at FROM app_state/i.test(sql)) {
        return { rows: [{ payload: clone(stored), updated_at: new Date('2026-12-30T10:00:00Z') }], rowCount: 1 };
      }
      if (/INSERT INTO app_state/i.test(sql)) {
        return { rows: [{ updated_at: new Date('2026-12-30T10:01:00Z') }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }
  });
  const pushBody = clone(stored);
  pushBody.quizScores.find((s) => s.id === 's2').score = 50;
  pushBody.quizScores = pushBody.quizScores.filter((s) => s.id !== 's1');
  const result = await callRoute(router, 'put', '/master', {
    user: { id: 'u_rep1', role: 'medical_rep', email: 'rep1@example.test', lineId: 'L1' },
    body: { payload: pushBody, baseUpdatedAt: '2026-12-30T10:00:00.000Z' }
  });
  assert.strictEqual(result.statusCode, 200, `expected 200, got ${result.statusCode} ${JSON.stringify(result.body)}`);
  const insert = clientCalls.find((c) => /INSERT INTO app_state/i.test(c.sql));
  const written = JSON.parse(insert.params[0]);
  assert.strictEqual(scoreOf(written, 's2').score, 20, 'route: rep cannot edit another rep score');
  assert.ok(scoreOf(written, 's1'), 'route: rep cannot delete own score');
  assert.ok(Array.isArray(result.body.catalogRejected)
    && result.body.catalogRejected.some((r) => r.collection === 'quizScores'),
  'route: refused score writes are named in catalogRejected');
  console.log('PASS: quiz/score scope holds at read, merge, catalog guard, and PUT /api/state/master');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
