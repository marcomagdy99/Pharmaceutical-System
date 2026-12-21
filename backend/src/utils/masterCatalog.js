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

function itemOwnerIds(item) {
  if (!item || typeof item !== 'object') return [];
  const ids = [item.repId, item.userId, item.requesterId, item.authorId, item.createdBy, item.dmId, item.lmId, item.managerId];
  return ids.filter((id) => id !== undefined && id !== null && String(id) !== '').map(String);
}

function itemLineIds(item) {
  if (!item || typeof item !== 'object') return [];
  const ids = [];
  if (item.lineId) ids.push(String(item.lineId));
  if (Array.isArray(item.lineIds)) item.lineIds.forEach((id) => { if (id) ids.push(String(id)); });
  return ids;
}

function isItemInActorScope(item, ctx) {
  const owners = itemOwnerIds(item);
  if (owners.some((id) => ctx.subordinateIds.has(id))) return true;
  const lines = itemLineIds(item);
  if (lines.some((id) => ctx.lineIds.has(id))) return true;
  return false;
}

/**
 * Restores catalog records the actor may not write: a role outside a
 * collection's write set loses the collection entirely, and a role inside it can
 * only change records in its own subtree and cannot delete a stored record.
 */
function guardCatalogWrites(payload, base, actor, actorRole, ctx = {}) {
  if (!payload || typeof payload !== 'object' || !base || typeof base !== 'object') return payload;
  if (actorRole === 'admin') return payload;
  const actorId = actor && actor.id != null ? String(actor.id) : '';
  const scope = {
    subordinateIds: new Set(Array.from(ctx.subordinateIds || [], String)),
    lineIds: new Set(Array.from(ctx.lineIds || [], String))
  };
  if (actorId) scope.subordinateIds.add(actorId);

  for (const key of PROTECTED_CATALOG_KEYS) {
    const baseArr = Array.isArray(base[key]) ? base[key] : null;
    if (!baseArr) continue;
    const allowedRoles = CATALOG_WRITE_ROLES[key];
    if (!allowedRoles.has(actorRole) || !Array.isArray(payload[key])) {
      payload[key] = baseArr;
      continue;
    }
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
        if (isItemInActorScope(rec, scope)) kept.push(rec);
        continue;
      }
      kept.push(isItemInActorScope(prev, scope) ? rec : prev);
    }
    for (const [id, prev] of baseById) {
      if (!seen.has(id)) kept.push(prev);
    }
    payload[key] = kept;
  }
  return payload;
}

module.exports = {
  CATALOG_WRITE_ROLES,
  PROTECTED_CATALOG_KEYS,
  guardCatalogWrites
};
