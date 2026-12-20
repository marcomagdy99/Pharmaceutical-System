'use strict';

function normalizeRoleLocal(role) {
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

function isDirectParticipant(convId, actorId) {
  if (!actorId || !convId.startsWith('direct_')) return false;
  const prefix = `direct_${actorId}_`;
  const suffix = `_${actorId}`;
  if (convId.startsWith(prefix) && convId.length > prefix.length) return true;
  if (convId.endsWith(suffix) && convId.length > ('direct_'.length + suffix.length)) return true;
  return false;
}

function checkDistrictMembership(dmId, actor, actorRole, ctx) {
  if (!dmId) return false;
  const actorId = actor && actor.id != null ? String(actor.id) : '';
  if (!actorId) return false;
  if (actorRole === 'admin' || actorRole === 'hr') return true;
  if (actorId === dmId) return true;

  // Subordinate of dmId (direct managerId / dmId on actor, or ancestorIds in ctx)
  const mgrId = String((actor && (actor.managerId || actor.manager_id)) || '');
  const actorDmId = String((actor && (actor.dmId || actor.dm_id)) || '');
  if (mgrId === dmId || actorDmId === dmId) return true;
  if (ctx && ctx.ancestorIds && new Set(Array.from(ctx.ancestorIds, String)).has(dmId)) {
    return true;
  }

  // Upper manager (LM / BU / GM) whose subtree contains dmId, or BU/LM on that DM's line
  const subSet = new Set(Array.from((ctx && ctx.subordinateIds) || [], String));
  if (['line_manager', 'business_unit', 'general_manager'].includes(actorRole) && subSet.has(dmId)) {
    return true;
  }
  if ((actorRole === 'line_manager' || actorRole === 'business_unit') && ctx && ctx.dmLineMap) {
    const lineSet = new Set(Array.from((ctx && ctx.lineIds) || [], String));
    const dmLines = ctx.dmLineMap instanceof Map ? ctx.dmLineMap.get(dmId) : ctx.dmLineMap[dmId];
    if (Array.isArray(dmLines) && dmLines.some((lid) => lineSet.has(String(lid)))) {
      return true;
    }
  }
  return false;
}

function canReadChannel(conversationId, actor, ctx = {}) {
  const convId = String(conversationId || '').trim();
  const actorId = actor && actor.id != null ? String(actor.id) : '';
  if (!convId || !actorId) return false;
  const actorRole = normalizeRoleLocal(actor && actor.role);

  if (convId.startsWith('direct_')) {
    return isDirectParticipant(convId, actorId);
  }
  if (convId === 'group_announcements') {
    return true;
  }
  if (convId.startsWith('group_line_')) {
    const lineId = convId.slice('group_line_'.length);
    if (!lineId) return false;
    if (actorRole === 'admin' || actorRole === 'hr') return true;
    const lineSet = new Set(Array.from((ctx && ctx.lineIds) || [], String));
    return lineSet.has(lineId);
  }
  if (convId.startsWith('group_district_')) {
    const dmId = convId.slice('group_district_'.length);
    return checkDistrictMembership(dmId, actor, actorRole, ctx);
  }

  console.warn('[ChatAccess] Unknown conversation channel id:', convId);
  return actorRole === 'admin';
}

function canPostChannel(conversationId, actor, ctx = {}) {
  const convId = String(conversationId || '').trim();
  const actorId = actor && actor.id != null ? String(actor.id) : '';
  if (!convId || !actorId) return false;
  const actorRole = normalizeRoleLocal(actor && actor.role);

  if (convId === 'group_announcements') {
    return actorRole === 'admin' || actorRole === 'hr';
  }
  return canReadChannel(convId, actor, ctx);
}

module.exports = {
  canReadChannel,
  canPostChannel
};
