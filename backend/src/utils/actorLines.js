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
  isOutsideActorScope
};
