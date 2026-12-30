'use strict';
const { buildQuizContext, scopeQuizCollections, canWriteQuiz, canWriteQuizScore, scoreKey } = require('./quizAccess');
const { buildTargetContext, isTargetVisibleToActor } = require('./masterScope');

// Collections the client sends on every master push but that only some roles may
// change. Visibility (masterScope) decides who can read a record; this decides
// who can write one. Anything not listed here keeps the previous behaviour.
const CATALOG_WRITE_ROLES = Object.freeze({
  // Directory is admin-only (Marco, 2026-12-29), like Areas/Products. The one
  // non-admin write that used to ride this path -- applying an approved
  // Location Request's coordinates -- now happens server-side in state.js.
  doctors: new Set(['admin']),
  hospitals: new Set(['admin']),
  pharmacies: new Set(['admin']),
  targets: new Set(['admin', 'business_unit', 'line_manager', 'district_manager']),
  importBatches: new Set(['admin']),
  pharmacyOverrides: new Set(['admin']),
  announcements: new Set(['admin', 'hr', 'product_manager']),
  specialties: new Set(['admin', 'hr']),
  // Quizzes/scores: Admin + PM (own lines only, quizAccess.js); HR is out
  // entirely (Marco, 2026-12-30). Guarded separately below because a PM may
  // also delete in-scope records, unlike the never-delete catalog rule.
  quizzes: new Set(['admin', 'product_manager']),
  quizScores: new Set(['admin', 'product_manager']),
  bulkWeights: new Set(['admin']),
  territoryHistory: new Set(['admin'])
});

const PROTECTED_CATALOG_KEYS = Object.freeze(Object.keys(CATALOG_WRITE_ROLES));

// Collections whose records belong to one owner in the field hierarchy: a writer
// inside the collection's role set may still only change the records in their own
// subtree. The rest are company-wide (an announcement written by a product manager
// is exactly what HR edits), so for them the role set is the only rule.
const SUBTREE_SCOPED_COLLECTIONS = Object.freeze(new Set([
  'doctors',
  'hospitals',
  'pharmacies',
  'targets'
]));

function itemOwnerIds(item) {
  if (!item || typeof item !== 'object') return [];
  const ids = [item.repId, item.userId, item.requesterId, item.authorId, item.createdBy, item.dmId, item.lmId, item.managerId];
  return ids.filter((id) => id !== undefined && id !== null && String(id) !== '').map(String);
}

function itemLineIds(item) {
  if (!item || typeof item !== 'object') return [];
  const ids = [];
  if (item.lineId) ids.push(String(item.lineId));
  if (item.targetLineId) ids.push(String(item.targetLineId));
  if (Array.isArray(item.lineIds)) item.lineIds.forEach((id) => { if (id) ids.push(String(id)); });
  return ids;
}

function isItemInActorScope(item, ctx) {
  const owners = itemOwnerIds(item);
  const lines = itemLineIds(item);
  // A record nobody owns and nobody's line claims cannot be placed in a subtree at
  // all. Freezing it would make it unmaintainable, so the collection's role set is
  // the only authority over it.
  if (owners.length === 0 && lines.length === 0) return true;
  if (owners.some((id) => ctx.subordinateIds.has(id))) return true;
  if (lines.some((id) => ctx.lineIds.has(id))) return true;
  return false;
}

// A legacy score stored without an id comes back from the client with the
// synthesized quizId_userId id; that alone is not an edit.
function isSameQuizScore(prev, rec) {
  if (JSON.stringify(rec) === JSON.stringify(prev)) return true;
  if (!prev || (prev.id !== undefined && prev.id !== null)) return false;
  const { id, ...rest } = rec;
  return String(id || '') === `${rec.quizId}_${rec.userId || rec.repId}`
    && JSON.stringify(rest) === JSON.stringify(prev);
}

// Quizzes/scores write guard (rules in quizAccess.js). Unlike the generic
// catalog rule, an in-scope PM delete is honoured -- deleting a quiz cascades
// to its scores, including scores of reps who have transferred off the line.
// A stored record the actor cannot even read is restored silently when absent
// (a scoped client never received it); refusing a change to a record they can
// read is reported in `rejected`.
function guardQuizWrites(payload, base, actor, actorRole, ctx, rejected) {
  const qctx = buildQuizContext(base, actor, actorRole, ctx);
  const view = scopeQuizCollections(base, actor, actorRole, ctx);
  const visibleQuizIds = new Set(view.quizzes.map((q) => String(q.id)));
  const visibleScoreKeys = new Set(view.quizScores.map((s) => scoreKey(s)));
  const baseQuizzes = Array.isArray(base.quizzes) ? base.quizzes : [];
  const baseScores = Array.isArray(base.quizScores) ? base.quizScores : [];
  const baseQuizById = new Map(baseQuizzes.filter((q) => q && q.id != null).map((q) => [String(q.id), q]));

  const deletedQuizIds = new Set();
  if (Array.isArray(payload.quizzes)) {
    const kept = [];
    const seen = new Set();
    for (const rec of payload.quizzes) {
      if (!rec || typeof rec !== 'object' || rec.id === undefined || rec.id === null) {
        rejected.push({ collection: 'quizzes', id: null, action: 'create', reason: 'missing_id' });
        continue;
      }
      const id = String(rec.id);
      if (seen.has(id)) continue;
      seen.add(id);
      const prev = baseQuizById.get(id);
      if (!prev) {
        if (canWriteQuiz(rec, qctx)) kept.push({ ...rec, createdBy: qctx.actorId });
        else rejected.push({ collection: 'quizzes', id, action: 'create', reason: 'out_of_scope' });
      } else if (JSON.stringify(rec) === JSON.stringify(prev)) {
        kept.push(prev);
      } else if (canWriteQuiz(prev, qctx) && canWriteQuiz(rec, qctx)) {
        const edited = { ...rec };
        if (prev.createdBy !== undefined) edited.createdBy = prev.createdBy;
        kept.push(edited);
      } else {
        kept.push(prev);
        rejected.push({ collection: 'quizzes', id, action: 'update', reason: 'out_of_scope' });
      }
    }
    for (const [id, prev] of baseQuizById) {
      if (seen.has(id)) continue;
      if (canWriteQuiz(prev, qctx)) {
        deletedQuizIds.add(id);
      } else {
        kept.push(prev);
        if (visibleQuizIds.has(id)) {
          rejected.push({ collection: 'quizzes', id, action: 'delete', reason: 'out_of_scope' });
        }
      }
    }
    // Stored quizzes without an id cannot be addressed by any client; keep
    // them rather than dropping data on an unrelated save.
    for (const prev of baseQuizzes) {
      if (prev && (prev.id === undefined || prev.id === null)) kept.push(prev);
    }
    payload.quizzes = kept;
  } else if ('quizzes' in payload || baseQuizzes.length > 0) {
    payload.quizzes = baseQuizzes;
  }

  if (Array.isArray(payload.quizScores)) {
    const finalQuizById = new Map(
      (Array.isArray(payload.quizzes) ? payload.quizzes : [])
        .filter((q) => q && q.id != null).map((q) => [String(q.id), q])
    );
    const baseByKey = new Map();
    for (const prev of baseScores) {
      const key = scoreKey(prev);
      if (key && !baseByKey.has(key)) baseByKey.set(key, prev);
    }
    const mayWrite = (rec, quizById) => canWriteQuizScore(rec, quizById.get(String((rec && rec.quizId) || '')), qctx);
    const kept = [];
    const seen = new Set();
    for (const rec of payload.quizScores) {
      const key = scoreKey(rec);
      if (!key) {
        rejected.push({ collection: 'quizScores', id: null, action: 'create', reason: 'missing_id' });
        continue;
      }
      if (seen.has(key)) continue;
      seen.add(key);
      const prev = baseByKey.get(key);
      if (rec.quizId != null && deletedQuizIds.has(String(rec.quizId))) {
        if (!prev) rejected.push({ collection: 'quizScores', id: key, action: 'create', reason: 'out_of_scope' });
        continue;
      }
      if (!prev) {
        if (mayWrite(rec, finalQuizById)) kept.push(rec);
        else rejected.push({ collection: 'quizScores', id: key, action: 'create', reason: 'out_of_scope' });
      } else if (isSameQuizScore(prev, rec)) {
        kept.push(prev);
      } else if (mayWrite(prev, baseQuizById) && mayWrite(rec, finalQuizById)) {
        kept.push(rec);
      } else {
        kept.push(prev);
        rejected.push({ collection: 'quizScores', id: key, action: 'update', reason: 'out_of_scope' });
      }
    }
    for (const prev of baseScores) {
      const key = scoreKey(prev);
      if (!key) { kept.push(prev); continue; }
      if (seen.has(key)) continue;
      seen.add(key);
      if (prev.quizId != null && deletedQuizIds.has(String(prev.quizId))) continue;
      if (mayWrite(prev, baseQuizById)) continue;
      kept.push(prev);
      if (visibleScoreKeys.has(scoreKey(prev))) {
        rejected.push({ collection: 'quizScores', id: key, action: 'delete', reason: 'out_of_scope' });
      }
    }
    payload.quizScores = kept;
  } else if ('quizScores' in payload || baseScores.length > 0) {
    payload.quizScores = baseScores;
  }
}

/**
 * Restores catalog records the actor may not write: a role outside a
 * collection's write set loses the collection entirely, and inside a
 * subtree-scoped collection a role can only change records in its own subtree.
 * No stored record can be deleted through this path by a non-admin.
 *
 * Every refused change is returned in `rejected`, so the caller can tell the
 * user instead of answering 200 while their edit quietly disappears.
 */
function guardCatalogWrites(payload, base, actor, actorRole, ctx = {}) {
  const rejected = [];
  if (!payload || typeof payload !== 'object' || !base || typeof base !== 'object') {
    return { payload, rejected };
  }
  if (actorRole === 'admin') return payload;
  const actorId = actor && actor.id != null ? String(actor.id) : '';
  const scope = {
    subordinateIds: new Set(Array.from(ctx.subordinateIds || [], String)),
    lineIds: new Set(Array.from(ctx.lineIds || [], String))
  };
  if (actorId) scope.subordinateIds.add(actorId);

  guardQuizWrites(payload, base, actor, actorRole, scope, rejected);

  for (const key of PROTECTED_CATALOG_KEYS) {
    if (key === 'quizzes' || key === 'quizScores') continue;
    // An absent collection is an empty one, not an unguarded one: otherwise
    // any role could create announcements/quizzes from scratch.
    const baseArr = Array.isArray(base[key]) ? base[key] : [];
    const allowedRoles = CATALOG_WRITE_ROLES[key];
    if (!allowedRoles.has(actorRole) || !Array.isArray(payload[key])) {
      const incoming = payload[key];
      payload[key] = baseArr;
      if (Array.isArray(incoming) && JSON.stringify(incoming) !== JSON.stringify(baseArr)) {
        rejected.push({ collection: key, id: null, action: 'collection', reason: 'role_cannot_write_collection' });
      }
      continue;
    }
    const scoped = SUBTREE_SCOPED_COLLECTIONS.has(key);
    // Targets use the read-scope rule (masterScope) for writes too: a
    // non-admin may only create/edit a target inside their own scope, and
    // may not move one out of it. The generic subtree check let any DM edit
    // another DM's target on the same line.
    const targetCtx = key === 'targets' ? buildTargetContext(base, actor, actorRole, scope.subordinateIds, scope.lineIds) : null;
    const targetInScope = (rec) => !targetCtx || isTargetVisibleToActor(rec, targetCtx);
    // A product manager may only write announcements scoped to their own
    // line(s), mirroring the UI rule; HR/admin keep company-wide reach.
    const pmAnnouncement = key === 'announcements' && actorRole === 'product_manager';
    const pmAllowedTargets = new Set(['line_team', 'dm_lm_bu', 'lm_bu', 'bu', 'rep']);
    const pmMayWrite = (rec) => {
      if (!pmAnnouncement) return true;
      if (!rec || !rec.targetLineId || !scope.lineIds.has(String(rec.targetLineId))) return false;
      return !rec.target || pmAllowedTargets.has(rec.target);
    };
    const baseById = new Map();
    for (const rec of baseArr) {
      if (rec && rec.id !== undefined && rec.id !== null) baseById.set(String(rec.id), rec);
    }
    const kept = [];
    const seen = new Set();
    for (const rec of payload[key]) {
      if (!rec || typeof rec !== 'object' || rec.id === undefined || rec.id === null) continue;
      const id = String(rec.id);
      if (seen.has(id)) continue;
      seen.add(id);
      const prev = baseById.get(id);
      if (!prev) {
        if ((!scoped || isItemInActorScope(rec, scope)) && targetInScope(rec) && pmMayWrite(rec)) {
          kept.push(rec);
        } else {
          rejected.push({ collection: key, id, action: 'create', reason: 'out_of_subtree' });
        }
        continue;
      }
      if ((!scoped || isItemInActorScope(prev, scope)) && targetInScope(prev) && targetInScope(rec) && pmMayWrite(prev) && pmMayWrite(rec)) {
        kept.push(rec);
      } else if (key === 'announcements') {
        // Keep the stored announcement, but still accept read receipts:
        // marking an announcement read is how every role writes readBy.
        const merged = { ...prev };
        if (Array.isArray(rec.readBy)) {
          const ids = new Set((Array.isArray(prev.readBy) ? prev.readBy : []).map(String));
          if (actorId) ids.add(actorId);
          merged.readBy = Array.from(ids);
        }
        kept.push(merged);
        const { readBy: _r, ...recRest } = rec;
        const { readBy: _p, ...prevRest } = prev;
        if (JSON.stringify(recRest) !== JSON.stringify(prevRest)) {
          rejected.push({ collection: key, id, action: 'update', reason: 'out_of_subtree' });
        }
      } else {
        kept.push(prev);
        if (JSON.stringify(rec) !== JSON.stringify(prev)) {
          rejected.push({ collection: key, id, action: 'update', reason: 'out_of_subtree' });
        }
      }
    }
    for (const [id, prev] of baseById) {
      if (!seen.has(id)) {
        kept.push(prev);
        rejected.push({ collection: key, id, action: 'delete', reason: 'stored_records_are_never_deleted_here' });
      }
    }
    payload[key] = kept;
  }
  return { payload, rejected };
}

module.exports = {
  CATALOG_WRITE_ROLES,
  PROTECTED_CATALOG_KEYS,
  SUBTREE_SCOPED_COLLECTIONS,
  guardCatalogWrites
};
