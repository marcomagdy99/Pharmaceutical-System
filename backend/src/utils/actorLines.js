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

module.exports = {
  resolveActorLineIds
};
