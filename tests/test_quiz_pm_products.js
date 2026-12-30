'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { scopeMasterPayload, mergeScopedMasterPayload } = require('../backend/src/utils/masterScope');
const { guardCatalogWrites } = require('../backend/src/utils/masterCatalog');

console.log('=== Quizzes PM product ownership (Marco, 2026-12-30) ===');
const clone = (v) => JSON.parse(JSON.stringify(v));

// L1 has three active PMs: pm1 owns p1, pm2 owns p2, pm3 unassigned.
// L2 has a sole PM with no assignment. pmOld is inactive on L1 (not a peer).
const base = {
  users: [
    { id: 'u_admin', role: 'admin' },
    { id: 'pm1', role: 'product_manager', lineId: 'L1', lineIds: ['L1'], productIds: ['p1'], status: 'Active' },
    { id: 'pm2', role: 'product_manager', lineId: 'L1', lineIds: ['L1'], productIds: ['p2'], status: 'Active' },
    { id: 'pm3', role: 'product_manager', lineId: 'L1', lineIds: ['L1'], productIds: [], status: 'Active' },
    { id: 'pmOld', role: 'product_manager', lineId: 'L1', lineIds: ['L1'], productIds: [], status: 'Inactive' },
    { id: 'pmSolo', role: 'product_manager', lineId: 'L2', lineIds: ['L2'], productIds: [], status: 'Active' },
    { id: 'u_rep1', role: 'medical_rep', lineId: 'L1', status: 'Active' },
    { id: 'u_rep2', role: 'medical_rep', lineId: 'L2', status: 'Active' }
  ],
  productLines: [
    { id: 'L1', name: 'Line 1', products: [{ id: 'p1', name: 'Prod 1' }, { id: 'p2', name: 'Prod 2' }] },
    { id: 'L2', name: 'Line 2', products: [{ id: 'p3', name: 'Prod 3' }] }
  ],
  areas: [],
  quizzes: [
    { id: 'q_p1', title: 'P1 Quiz', totalMarks: 50, lineId: 'L1', lineIds: ['L1'], productId: 'p1', createdBy: 'pm1' },
    { id: 'q_p2', title: 'P2 Quiz', totalMarks: 50, lineId: 'L1', lineIds: ['L1'], productId: 'p2', createdBy: 'pm2' },
    { id: 'q_legacy', title: 'Legacy L1', totalMarks: 50, lineId: 'L1', lineIds: ['L1'], createdBy: 'u_admin' },
    { id: 'q_global', title: 'Global General', totalMarks: 50, lineId: null, lineIds: [], createdBy: 'u_admin' },
    { id: 'q_global_p2', title: 'Global P2', totalMarks: 50, lineId: null, lineIds: [], productId: 'p2', createdBy: 'u_admin' },
    { id: 'q_l2', title: 'L2 Legacy', totalMarks: 50, lineId: 'L2', lineIds: ['L2'], createdBy: 'pmSolo' }
  ],
  quizScores: [
    { id: 's_p1', quizId: 'q_p1', userId: 'u_rep1', score: 40, totalMarks: 50 },
    { id: 's_p2', quizId: 'q_p2', userId: 'u_rep1', score: 41, totalMarks: 50 },
    { id: 's_legacy', quizId: 'q_legacy', userId: 'u_rep1', score: 42, totalMarks: 50 },
    { id: 's_global', quizId: 'q_global', userId: 'u_rep1', score: 43, totalMarks: 50 },
    { id: 's_global_p2', quizId: 'q_global_p2', userId: 'u_rep1', score: 44, totalMarks: 50 },
    { id: 's_l2', quizId: 'q_l2', userId: 'u_rep2', score: 45, totalMarks: 50 }
  ]
};
const ctx = (lineIds) => ({ subordinateIds: [], lineIds });
const view = (id, lineIds) => scopeMasterPayload(clone(base), { id, role: 'product_manager' }, 'product_manager', ctx(lineIds));
const ids = (arr) => arr.map((x) => x.id).sort();

// Read: each PM only own product quizzes/scores; product-less Global readable;
// legacy line quiz and other PM's product hidden.
const pm1View = view('pm1', ['L1']);
assert.deepStrictEqual(ids(pm1View.quizzes), ['q_global', 'q_p1'], 'pm1 reads own product + general global only');
assert.deepStrictEqual(ids(pm1View.quizScores), ['s_global', 's_p1'], 'pm1 reads own product + general global scores only');

const pm2View = view('pm2', ['L1']);
assert.deepStrictEqual(ids(pm2View.quizzes), ['q_global', 'q_global_p2', 'q_p2'], 'pm2 reads own product incl. global p2 quiz');
assert.deepStrictEqual(ids(pm2View.quizScores), ['s_global', 's_global_p2', 's_p2'], 'pm2 scores follow product');

// Several PMs, none assigned: sees none at all (message is frontend).
const pm3View = view('pm3', ['L1']);
assert.deepStrictEqual(pm3View.quizzes, [], 'unassigned PM among several reads no quizzes');
assert.deepStrictEqual(pm3View.quizScores, [], 'unassigned PM among several reads no scores');

// Sole PM, no assignment: line as before, legacy quiz included.
const soloView = view('pmSolo', ['L2']);
assert.deepStrictEqual(ids(soloView.quizzes), ['q_global', 'q_global_p2', 'q_l2'], 'sole PM reads whole line + global as before');
assert.deepStrictEqual(ids(soloView.quizScores), ['s_l2'], 'sole PM reads own-line scores as before');

// Write path: scoped push -> merge -> catalog guard.
function push(id, lineIds, mutate) {
  const incoming = view(id, lineIds);
  mutate(incoming);
  const merged = mergeScopedMasterPayload(clone(base), incoming, { id, role: 'product_manager' }, 'product_manager', ctx(lineIds));
  const { rejected } = guardCatalogWrites(merged, clone(base), { id }, 'product_manager', ctx(lineIds));
  return { payload: merged, rejected };
}
const quizOf = (payload, id) => payload.quizzes.find((q) => q.id === id);
const scoreOf = (payload, id) => payload.quizScores.find((s) => s.id === id);

// Clean scoped save from a restricted/unassigned PM restores hidden records.
for (const id of ['pm1', 'pm3']) {
  const clean = push(id, ['L1'], () => {});
  assert.deepStrictEqual(clean.rejected, [], `${id} clean save has no rejections`);
  assert.deepStrictEqual(ids(clean.payload.quizzes), ids(base.quizzes), `${id} clean save keeps every quiz`);
  assert.deepStrictEqual(ids(clean.payload.quizScores), ids(base.quizScores), `${id} clean save keeps every score`);
}

// pm1 creates/edits/deletes own-product quiz and scores; cannot touch p2,
// legacy (no product), or create a quiz without/for another product.
const pm1Write = push('pm1', ['L1'], (p) => {
  p.quizzes.push({ id: 'q_new_p1', title: 'New P1', totalMarks: 10, lineId: 'L1', lineIds: ['L1'], productId: 'p1' });
  p.quizzes.push({ id: 'q_new_p2', title: 'New P2', totalMarks: 10, lineId: 'L1', lineIds: ['L1'], productId: 'p2' });
  p.quizzes.push({ id: 'q_new_none', title: 'New None', totalMarks: 10, lineId: 'L1', lineIds: ['L1'], productId: null });
  p.quizScores.push({ id: 's_new', quizId: 'q_new_p1', userId: 'u_rep1', score: 9, totalMarks: 10 });
  p.quizScores.find((s) => s.id === 's_p1').score = 49;
});
assert.ok(quizOf(pm1Write.payload, 'q_new_p1'), 'pm1 creates own-product quiz');
assert.ok(!quizOf(pm1Write.payload, 'q_new_p2'), 'pm1 cannot create other PM product quiz');
assert.ok(!quizOf(pm1Write.payload, 'q_new_none'), 'restricted pm1 cannot create product-less line quiz');
assert.ok(scoreOf(pm1Write.payload, 's_new'), 'pm1 scores own-product quiz');
assert.strictEqual(scoreOf(pm1Write.payload, 's_p1').score, 49, 'pm1 edits own-product score');
assert.ok(pm1Write.rejected.length >= 2, 'refused creates are reported');

// Direct full-payload tampering with the other PM's / legacy records refused.
const pm1Direct = clone(base);
pm1Direct.quizzes.find((q) => q.id === 'q_p2').title = 'Hijacked';
pm1Direct.quizzes.find((q) => q.id === 'q_legacy').productId = 'p1';
pm1Direct.quizScores = pm1Direct.quizScores.filter((s) => s.id !== 's_p2' && s.id !== 's_legacy');
guardCatalogWrites(pm1Direct, clone(base), { id: 'pm1' }, 'product_manager', ctx(['L1']));
assert.strictEqual(quizOf(pm1Direct, 'q_p2').title, 'P2 Quiz', 'pm1 cannot edit p2 quiz via full payload');
assert.strictEqual(quizOf(pm1Direct, 'q_legacy').productId, undefined, 'pm1 cannot claim legacy quiz by setting product');
assert.ok(scoreOf(pm1Direct, 's_p2') && scoreOf(pm1Direct, 's_legacy'), 'pm1 cannot delete p2/legacy scores');

// Unassigned PM among several writes nothing.
const pm3Write = push('pm3', ['L1'], (p) => {
  p.quizzes.push({ id: 'q_pm3', title: 'PM3', totalMarks: 10, lineId: 'L1', lineIds: ['L1'], productId: 'p1' });
});
assert.ok(!quizOf(pm3Write.payload, 'q_pm3'), 'unassigned PM cannot create a quiz');

// Sole PM keeps creating product-less line quizzes as before.
const soloWrite = push('pmSolo', ['L2'], (p) => {
  p.quizzes.push({ id: 'q_solo_new', title: 'Solo New', totalMarks: 10, lineId: 'L2', lineIds: ['L2'], productId: null });
  p.quizScores.find((s) => s.id === 's_l2').score = 46;
});
assert.ok(quizOf(soloWrite.payload, 'q_solo_new'), 'sole PM creates product-less line quiz as before');
assert.strictEqual(scoreOf(soloWrite.payload, 's_l2').score, 46, 'sole PM edits legacy quiz score');

// Admin assigns a product to the legacy quiz, then that PM can manage it.
const assigned = clone(base);
assigned.quizzes.find((q) => q.id === 'q_legacy').productId = 'p1';
const pm1After = scopeMasterPayload(clone(assigned), { id: 'pm1', role: 'product_manager' }, 'product_manager', ctx(['L1']));
assert.ok(ids(pm1After.quizzes).includes('q_legacy'), 'legacy quiz appears once Admin assigns its product');

// Frontend: same scope helpers, Product select, unassigned message.
const quizJs = fs.readFileSync(path.resolve(__dirname, '..', 'js/quizzes.js'), 'utf8');
const quizHtml = fs.readFileSync(path.resolve(__dirname, '..', 'quizzes.html'), 'utf8');
assert.ok(quizHtml.includes('id="new-quiz-product"'), 'Product select in quiz modal');
assert.ok(quizHtml.includes('id="pm-no-products-message"') && quizHtml.includes('No products assigned'), 'unassigned PM message element');
assert.ok(quizJs.includes('function getPmQuizProductScope') && quizJs.includes('function populateQuizProductSelect'), 'frontend PM product scope + product select');
assert.ok(quizJs.includes('productId: scopedProductId'), 'quiz saves productId');
assert.ok(quizJs.includes('pmQuizProductOk(quiz, getPmQuizProductScope(currentUser))'), 'manage gate checks product');

const sandbox = { console, setTimeout, clearTimeout };
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
sandbox.document = { addEventListener() {}, querySelectorAll: () => [], getElementById: () => null };
sandbox.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
sandbox.normalizeRole = (r) => String(r || '').toLowerCase();
sandbox.MASTER_DATA = clone(base);
vm.createContext(sandbox);
vm.runInContext(quizJs, sandbox);
const scopeOf = (id) => sandbox.getPmQuizProductScope(base.users.find((u) => u.id === id));
assert.deepStrictEqual([...scopeOf('pm1')], ['p1'], 'frontend pm1 scope is p1');
assert.strictEqual(scopeOf('pm3').size, 0, 'frontend unassigned PM scope empty');
assert.strictEqual(scopeOf('pmSolo'), null, 'frontend sole PM scope null (whole line)');
assert.strictEqual(sandbox.isQuizVisibleForPm(base.quizzes[0], ['L1'], scopeOf('pm1')), true, 'frontend pm1 sees p1 quiz');
assert.strictEqual(sandbox.isQuizVisibleForPm(base.quizzes[1], ['L1'], scopeOf('pm1')), false, 'frontend pm1 hides p2 quiz');
assert.strictEqual(sandbox.isQuizVisibleForPm(base.quizzes[2], ['L1'], scopeOf('pm1')), false, 'frontend pm1 hides legacy quiz');
assert.strictEqual(sandbox.isQuizVisibleForPm(base.quizzes[3], ['L1'], scopeOf('pm1')), true, 'frontend pm1 sees general global quiz');
assert.strictEqual(sandbox.isQuizVisibleForPm(base.quizzes[3], ['L1'], scopeOf('pm3')), false, 'frontend unassigned PM sees none, global included');

console.log('PASS quiz PM product ownership: read, write, merge, frontend scope');
