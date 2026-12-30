'use strict';
const { resolvePmProductIds } = require('./actorLines');

// Quiz / quiz-score access rules (Marco, 2026-12-30).
//
// Data model (js/quizzes.js): a quiz carries lineId/lineIds and productId
// (the product the quiz is about, chosen in Create/Edit Quiz; legacy quizzes
// have none); no line means a global (company-wide) quiz, which only Admin
// creates. A score carries quizId + userId (the rep scored); it has no line
// or product of its own, so score scope follows its quiz.
//
// PM product ownership (Marco, 2026-12-30): several active PMs on one line
// each see/manage only quizzes whose productId is in their assigned
// productIds (resolvePmProductIds, same rule as Dashboard/Targets). A sole
// PM with no assignment keeps the whole line (legacy no-product quizzes
// included); a PM among several with no assignment sees/manages none until
// Admin assigns products. A restricted PM does not see a line quiz with no
// productId -- Admin assigns the product via Edit Quiz first. A global quiz
// with no productId stays readable (scores included) for a PM who has a
// product scope; a global quiz with a productId follows that product.
//
// Write: Admin anywhere; Product Manager only for their own line(s) -- a quiz
// whose lines are all theirs (never a global quiz), and scores of reps
// currently on their line(s) for such a quiz. Nobody else writes, HR included.
// Read: Admin all; rep own scores only (by userId, so scores from before a
// transfer to another line stay theirs); DM/LM/BU/GM their subtree only; PM
// reps currently on their line(s); HR and every other role none. A quiz is
// readable when it is global, belongs to a line the actor covers, or carries
// a score the actor may read (so a transferred rep's old quiz never orphans
// their score). Inactive reps stay in scope server-side; hiding them is a
// display rule, their scores are never deleted here.

const MANAGER_ROLES = new Set(['district_manager', 'line_manager', 'business_unit', 'general_manager']);

function normalizeQuizRole(role) {
  const r = String(role || '').toLowerCase().trim();
  if (r === 'dm' || r === 'district manager') return 'district_manager';
  if (r === 'lm' || r === 'line manager') return 'line_manager';
  if (r === 'bu' || r === 'business unit') return 'business_unit';
  if (r === 'gm' || r === 'general manager') return 'general_manager';
  if (r === 'pm' || r === 'product manager') return 'product_manager';
  if (r === 'rep' || r === 'medical rep') return 'medical_rep';
  if (r === 'administrator') return 'admin';
  return r;
}

function idOf(value) {
  return value === undefined || value === null || String(value) === '' ? '' : String(value);
}

function quizLineIds(quiz) {
  if (!quiz || typeof quiz !== 'object') return [];
  const ids = new Set();
  if (quiz.lineId) ids.add(String(quiz.lineId));
  if (Array.isArray(quiz.lineIds)) quiz.lineIds.forEach((id) => { if (id) ids.add(String(id)); });
  return Array.from(ids);
}

function quizProductIds(quiz) {
  if (!quiz || typeof quiz !== 'object') return [];
  const ids = new Set();
  if (quiz.productId) ids.add(String(quiz.productId));
  if (Array.isArray(quiz.productIds)) quiz.productIds.forEach((id) => { if (id) ids.add(String(id)); });
  return Array.from(ids);
}

// Null pmProductIds = sole PM, no assignment: whole line as before. Empty
// set = several PMs, none assigned to this PM: nothing. Otherwise the quiz
// product must be assigned; only a product-less global quiz is exempt.
function pmQuizProductOk(quiz, qctx) {
  if (!qctx.pmProductIds) return true;
  if (qctx.pmProductIds.size === 0) return false;
  const products = quizProductIds(quiz);
  if (products.length === 0) return quizLineIds(quiz).length === 0;
  return products.some((id) => qctx.pmProductIds.has(id));
}

function userLineIds(user) {
  if (!user || typeof user !== 'object') return [];
  const ids = new Set();
  if (user.lineId) ids.add(String(user.lineId));
  if (user.line_id) ids.add(String(user.line_id));
  if (Array.isArray(user.lineIds)) user.lineIds.forEach((id) => { if (id) ids.add(String(id)); });
  if (Array.isArray(user.line_ids)) user.line_ids.forEach((id) => { if (id) ids.add(String(id)); });
  return Array.from(ids);
}

function scoreUserId(score) {
  if (!score || typeof score !== 'object') return '';
  return idOf(score.userId || score.repId);
}

// Scores created before ids were assigned are identified by quiz+rep, the
// same composite the client synthesizes (js/quizzes.js getStoredScores).
function scoreKey(score) {
  if (!score || typeof score !== 'object') return '';
  const userId = scoreUserId(score);
  if (score.quizId && userId) return `${String(score.quizId)}::${userId}`;
  return idOf(score.id);
}

function buildQuizContext(payload, actor, actorRole, ctx = {}) {
  const role = normalizeQuizRole(actorRole || (actor && actor.role));
  const actorId = idOf(actor && actor.id);
  const users = payload && Array.isArray(payload.users) ? payload.users.filter(Boolean) : [];
  const userById = new Map(users.filter((u) => u.id != null).map((u) => [String(u.id), u]));

  const lineSet = new Set(Array.from(ctx.lineIds || [], String));
  userLineIds(actor).forEach((id) => lineSet.add(id));
  userLineIds(userById.get(actorId)).forEach((id) => lineSet.add(id));

  // Subtree: DB subordinate ids plus the payload hierarchy (managerId/dmId),
  // matching activityReadableUserIds -- a rep's managerId may point at the LM
  // while dmId names the DM, and either link makes them that manager's rep.
  const subtreeIds = new Set(Array.from(ctx.subordinateIds || [], String));
  if (actorId) subtreeIds.add(actorId);
  if (MANAGER_ROLES.has(role) && actorId && users.length > 0) {
    const childrenByParent = new Map();
    for (const u of users) {
      if (!u || u.id == null) continue;
      for (const parentId of [u.managerId, u.dmId]) {
        if (!parentId) continue;
        const key = String(parentId);
        if (!childrenByParent.has(key)) childrenByParent.set(key, []);
        childrenByParent.get(key).push(String(u.id));
      }
    }
    const queue = Array.from(subtreeIds);
    const seen = new Set(queue);
    while (queue.length > 0) {
      const current = queue.shift();
      for (const childId of childrenByParent.get(current) || []) {
        if (seen.has(childId)) continue;
        seen.add(childId);
        subtreeIds.add(childId);
        queue.push(childId);
      }
    }
  }

  const lineUserIds = new Set();
  if (actorId) lineUserIds.add(actorId);
  for (const u of users) {
    if (u.id != null && userLineIds(u).some((lid) => lineSet.has(lid))) lineUserIds.add(String(u.id));
  }

  const teamLineIds = new Set(lineSet);
  subtreeIds.forEach((uid) => userLineIds(userById.get(uid)).forEach((lid) => teamLineIds.add(lid)));

  const pmProductIds = role === 'product_manager'
    ? resolvePmProductIds(actor, payload, lineSet)
    : null;

  return { role, actorId, users, userById, lineSet, subtreeIds, lineUserIds, teamLineIds, pmProductIds };
}

function isQuizScoreVisible(score, qctx, quizById) {
  if (!score || typeof score !== 'object' || !qctx.actorId) return false;
  if (qctx.role === 'admin') return true;
  const userId = scoreUserId(score);
  if (!userId) return false;
  if (qctx.role === 'medical_rep') return userId === qctx.actorId;
  if (qctx.role === 'product_manager') {
    if (!qctx.lineUserIds.has(userId)) return false;
    const quiz = quizById ? quizById.get(String(score.quizId || '')) : null;
    return Boolean(quiz) && pmQuizProductOk(quiz, qctx);
  }
  if (MANAGER_ROLES.has(qctx.role)) return qctx.subtreeIds.has(userId);
  return false;
}

function isQuizVisible(quiz, qctx, visibleScoreQuizIds) {
  if (!quiz || typeof quiz !== 'object' || !qctx.actorId) return false;
  if (qctx.role === 'admin') return true;
  if (qctx.role !== 'medical_rep' && qctx.role !== 'product_manager' && !MANAGER_ROLES.has(qctx.role)) return false;
  if (qctx.role === 'product_manager') {
    const lines = quizLineIds(quiz);
    const onOwnLine = lines.length === 0 || lines.some((lid) => qctx.lineSet.has(lid));
    return onOwnLine && pmQuizProductOk(quiz, qctx);
  }
  if (quiz.id != null && visibleScoreQuizIds && visibleScoreQuizIds.has(String(quiz.id))) return true;
  const lines = quizLineIds(quiz);
  if (lines.length === 0) return true;
  const covered = MANAGER_ROLES.has(qctx.role) ? qctx.teamLineIds : qctx.lineSet;
  return lines.some((lid) => covered.has(lid));
}

function scopeQuizCollections(payload, actor, actorRole, ctx = {}) {
  const qctx = buildQuizContext(payload, actor, actorRole, ctx);
  const scores = Array.isArray(payload && payload.quizScores) ? payload.quizScores : [];
  const quizzes = Array.isArray(payload && payload.quizzes) ? payload.quizzes : [];
  const quizById = new Map(quizzes.filter((q) => q && q.id != null).map((q) => [String(q.id), q]));
  const visibleScores = scores.filter((s) => isQuizScoreVisible(s, qctx, quizById));
  const visibleScoreQuizIds = new Set(visibleScores.map((s) => String(s.quizId || '')).filter(Boolean));
  return {
    qctx,
    quizScores: visibleScores,
    quizzes: quizzes.filter((q) => isQuizVisible(q, qctx, visibleScoreQuizIds))
  };
}

// PM quiz write: every line on the quiz must be theirs, and a global quiz is
// Admin's alone. Editing (any date, future included) follows the same rule.
function canWriteQuiz(quiz, qctx) {
  if (qctx.role === 'admin') return true;
  if (qctx.role !== 'product_manager') return false;
  const lines = quizLineIds(quiz);
  return lines.length > 0 && lines.every((lid) => qctx.lineSet.has(lid)) && pmQuizProductOk(quiz, qctx);
}

// PM score write: the quiz is one they may manage (own lines only, never
// global or another line's, even for a rep who has since transferred in) and
// the rep is currently on their line(s).
function canWriteQuizScore(score, quiz, qctx) {
  if (qctx.role === 'admin') return true;
  if (qctx.role !== 'product_manager' || !quiz) return false;
  if (!qctx.lineUserIds.has(scoreUserId(score))) return false;
  return canWriteQuiz(quiz, qctx);
}

module.exports = {
  MANAGER_ROLES,
  normalizeQuizRole,
  quizLineIds,
  quizProductIds,
  pmQuizProductOk,
  userLineIds,
  scoreUserId,
  scoreKey,
  buildQuizContext,
  isQuizScoreVisible,
  isQuizVisible,
  scopeQuizCollections,
  canWriteQuiz,
  canWriteQuizScore
};
