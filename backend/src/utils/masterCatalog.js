'use strict';

// Collections the client sends on every master push but that only some roles may
// change. Visibility (masterScope) decides who can read a record; this decides
// who can write one. Anything not listed here keeps the previous behaviour.
const CATALOG_WRITE_ROLES = Object.freeze({
  doctors: new Set(['admin', 'hr', 'business_unit', 'line_manager', 'district_manager', 'product_manager']),
  hospitals: new Set(['admin', 'hr', 'business_unit', 'line_manager', 'district_manager', 'product_manager']),
  pharmacies: new Set(['admin', 'hr', 'business_unit', 'line_manager', 'district_manager', 'product_manager']),
  targets: new Set(['admin', 'business_unit', 'line_manager', 'district_manager', 'product_manager']),
  importBatches: new Set(['admin', 'hr', 'business_unit', 'line_manager', 'district_manager', 'product_manager']),
  pharmacyOverrides: new Set(['admin', 'line_manager', 'district_manager']),
  announcements: new Set(['admin', 'hr', 'product_manager']),
  specialties: new Set(['admin', 'hr']),
  quizzes: new Set(['admin', 'hr']),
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
  'targets',
  'importBatches',
  'pharmacyOverrides'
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

  for (const key of PROTECTED_CATALOG_KEYS) {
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
        if ((!scoped || isItemInActorScope(rec, scope)) && pmMayWrite(rec)) {
          kept.push(rec);
        } else {
          rejected.push({ collection: key, id, action: 'create', reason: 'out_of_subtree' });
        }
        continue;
      }
      if ((!scoped || isItemInActorScope(prev, scope)) && pmMayWrite(prev) && pmMayWrite(rec)) {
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
