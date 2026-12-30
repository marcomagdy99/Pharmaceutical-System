'use strict';

function resolveActorLineIds(user, payload) {
  const set = new Set();
  if (user && user.line_id) set.add(String(user.line_id));
  if (user && user.lineId) set.add(String(user.lineId));
  if (user && Array.isArray(user.line_ids)) {
    user.line_ids.forEach((lid) => { if (lid) set.add(String(lid)); });
  }
  if (user && Array.isArray(user.lineIds)) {
    user.lineIds.forEach((lid) => { if (lid) set.add(String(lid)); });
  }
  const actorId = user && user.id != null ? String(user.id) : '';
  if (actorId && payload && typeof payload === 'object') {
    if (Array.isArray(payload.areas)) {
      payload.areas.forEach((a) => {
        if (!a || !a.lineId) return;
        if (
          String(a.repId || '') === actorId ||
          String(a.dmId || '') === actorId ||
          String(a.lmId || '') === actorId ||
          String(a.buId || '') === actorId
        ) {
          set.add(String(a.lineId));
        }
      });
    }
    if (Array.isArray(payload.productLines)) {
      payload.productLines.forEach((pl) => {
        if (pl && pl.id && String(pl.lineManagerId || '') === actorId) {
          set.add(String(pl.id));
        }
      });
    }
  }
  return set;
}

const ADMIN_ROLES = new Set(['admin', 'administrator']);

function userLineIds(user) {
  const ids = new Set();
  if (!user) return ids;
  if (user.line_id) ids.add(String(user.line_id));
  if (user.lineId) ids.add(String(user.lineId));
  [user.line_ids, user.lineIds].forEach((list) => {
    if (Array.isArray(list)) list.forEach((id) => { if (id) ids.add(String(id)); });
  });
  return ids;
}

function userProductIds(user) {
  const ids = [];
  [user && user.product_ids, user && user.productIds].forEach((list) => {
    if (Array.isArray(list)) list.forEach((id) => { if (id != null && id !== '') ids.push(String(id)); });
  });
  return ids;
}

// Marco 2026-12-30: a PM sees own line; when several active PMs share a
// line, each sees only the products assigned to them (users.productIds).
// Returns null for "all products in own line" (sole PM, none assigned) or a
// Set (possibly empty = fail closed until Admin assigns products).
function resolvePmProductIds(user, payload, actorLineIds) {
  const assigned = userProductIds(user);
  if (assigned.length > 0) return new Set(assigned);
  const actorId = user && user.id != null ? String(user.id) : '';
  const lineIds = actorLineIds && actorLineIds.size > 0
    ? new Set(Array.from(actorLineIds, String))
    : userLineIds(user);
  if (!actorId || lineIds.size === 0) return new Set();
  const users = payload && Array.isArray(payload.users) ? payload.users : [];
  const actorRecord = users.find((u) => u && String(u.id) === actorId);
  const recordAssigned = userProductIds(actorRecord);
  if (recordAssigned.length > 0) return new Set(recordAssigned);
  const peers = users.filter((u) => {
    if (!u || u.id == null) return false;
    const role = String(u.role || '').toLowerCase().trim();
    if (role !== 'product_manager' && role !== 'pm' && role !== 'product manager') return false;
    const status = String(u.status || 'Active').toLowerCase();
    if (status === 'inactive' || status === 'suspended' || status === 'disabled') return false;
    return Array.from(userLineIds(u)).some((lid) => lineIds.has(lid));
  });
  return peers.length > 1 ? new Set() : null;
}

function resolveActorAreaIds(user, payload) {
  const set = new Set();
  if (user && user.area_id) set.add(String(user.area_id));
  if (user && user.areaId) set.add(String(user.areaId));
  if (user && Array.isArray(user.area_ids)) user.area_ids.forEach((id) => { if (id) set.add(String(id)); });
  if (user && Array.isArray(user.areaIds)) user.areaIds.forEach((id) => { if (id) set.add(String(id)); });
  const actorId = user && user.id != null ? String(user.id) : '';
  if (actorId && payload && typeof payload === 'object' && Array.isArray(payload.areas)) {
    payload.areas.forEach((a) => {
      if (!a || !a.id) return;
      if (
        String(a.repId || '') === actorId ||
        String(a.dmId || '') === actorId ||
        String(a.lmId || '') === actorId ||
        String(a.buId || '') === actorId
      ) {
        set.add(String(a.id));
      }
    });
  }
  return set;
}

/**
 * True when the request names a product line or area the actor does not own. A
 * claim filed against another line lands on that line's budget and in another
 * manager's queue.
 */
function isOutsideActorScope(user, payload, { lineId, areaId } = {}) {
  const role = String((user && user.role) || '').toLowerCase().trim();
  if (ADMIN_ROLES.has(role)) return false;
  if (lineId && !resolveActorLineIds(user, payload).has(String(lineId))) return true;
  if (areaId && !resolveActorAreaIds(user, payload).has(String(areaId))) return true;
  return false;
}

module.exports = {
  resolveActorLineIds,
  resolveActorAreaIds,
  resolvePmProductIds,
  isOutsideActorScope
};
