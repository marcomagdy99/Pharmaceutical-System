'use strict';

// Chat membership is computed from the current hierarchy on every request,
// never stored as member lists: transfers, promotions and departures adjust
// automatically. Channel ids carry a g2_/direct2. prefix so pre-rebuild
// channels (group_announcements, group_line_*, group_district_*, direct_*)
// are simply unknown and denied for everyone: chat starts clean.

function normalizeRoleLocal(role) {
  const r = String(role || '').toLowerCase().trim();
  if (r === 'dm' || r === 'district manager') return 'district_manager';
  if (r === 'lm' || r === 'line manager') return 'line_manager';
  if (r === 'bu' || r === 'business unit') return 'business_unit';
  if (r === 'gm' || r === 'general manager') return 'general_manager';
  if (r === 'pm' || r === 'product manager') return 'product_manager';
  if (r === 'rep' || r === 'medical rep') return 'medical_rep';
  if (r === 'administrator') return 'admin';
  if (r === 'human_resources' || r === 'human resources') return 'hr';
  return r;
}

function isActiveUser(u) {
  if (!u || u.id == null) return false;
  const st = String(u.status || 'Active').toLowerCase().trim();
  return st !== 'inactive' && st !== 'suspended' && st !== 'disabled' && st !== 'deleted';
}

// A rep's DM is dmId when set; managerId may point at the LM above the DM.
// Crediting reps to managerId first put every line rep in the LM-as-DM
// group and leaked other DMs' per-line groups to each DM.
function directManagerIdOf(u) {
  if (!u) return '';
  if (normalizeRoleLocal(u.role) === 'medical_rep') {
    return String(u.dmId || u.dm_id || u.managerId || u.manager_id || '');
  }
  return String(u.managerId || u.manager_id || '');
}

function managerIdsOf(u) {
  if (!u) return [];
  return Array.from(new Set([u.managerId, u.manager_id, u.dmId, u.dm_id]
    .filter((v) => v != null && String(v) !== '').map(String)));
}

// Effective product lines per user: explicit assignment, line-manager of a
// line, area assignment, then managers inherit their subordinates' lines
// (a DM covering two lines is in both). GM covers every line. Admin/HR: none.
function computeEffectiveLines(users, lines, areas) {
  const lineIds = (lines || []).filter((l) => l && l.id != null).map((l) => String(l.id));
  const eff = new Map();
  (users || []).forEach((u) => {
    if (!u || u.id == null) return;
    const set = new Set();
    if (u.lineId) set.add(String(u.lineId));
    if (u.line_id) set.add(String(u.line_id));
    [u.lineIds, u.line_ids].forEach((arr) => {
      if (Array.isArray(arr)) arr.forEach((l) => { if (l) set.add(String(l)); });
    });
    eff.set(String(u.id), set);
  });
  (lines || []).forEach((l) => {
    if (l && l.id != null && l.lineManagerId && eff.has(String(l.lineManagerId))) {
      eff.get(String(l.lineManagerId)).add(String(l.id));
    }
  });
  (areas || []).forEach((a) => {
    if (!a || !a.lineId) return;
    [a.repId, a.dmId, a.lmId, a.buId].forEach((uid) => {
      if (uid && eff.has(String(uid))) eff.get(String(uid)).add(String(a.lineId));
    });
  });
  const byId = new Map((users || []).filter((u) => u && u.id != null).map((u) => [String(u.id), u]));
  // Rep with no line data at all: fall back to the manager's first line.
  byId.forEach((u, uid) => {
    if (normalizeRoleLocal(u.role) !== 'medical_rep') return;
    const set = eff.get(uid);
    if (set.size > 0) return;
    const mgrLines = eff.get(directManagerIdOf(u));
    if (mgrLines && mgrLines.size > 0) set.add(Array.from(mgrLines).sort()[0]);
  });
  // Managers inherit subordinate lines until stable.
  for (let pass = 0; pass < 10; pass++) {
    let changed = false;
    byId.forEach((u, uid) => {
      managerIdsOf(u).forEach((mgrId) => {
        const mgr = byId.get(mgrId);
        if (!mgr) return;
        const mgrRole = normalizeRoleLocal(mgr.role);
        if (!['district_manager', 'line_manager', 'business_unit'].includes(mgrRole)) return;
        const mgrSet = eff.get(mgrId);
        eff.get(uid).forEach((lid) => {
          if (!mgrSet.has(lid)) { mgrSet.add(lid); changed = true; }
        });
      });
    });
    if (!changed) break;
  }
  byId.forEach((u, uid) => {
    const role = normalizeRoleLocal(u.role);
    if (role === 'general_manager') lineIds.forEach((lid) => eff.get(uid).add(lid));
    if (role === 'admin' || role === 'hr') eff.set(uid, new Set());
  });
  return eff;
}

function buildDirectory(ctx, actor) {
  const users = Array.isArray(ctx && ctx.users) ? ctx.users.slice() : [];
  if (actor && actor.id != null && !users.some((u) => u && String(u.id) === String(actor.id))) {
    users.push(actor);
  }
  const lines = Array.isArray(ctx && ctx.lines) ? ctx.lines : [];
  const areas = Array.isArray(ctx && ctx.areas) ? ctx.areas : [];
  const byId = new Map(users.filter((u) => u && u.id != null).map((u) => [String(u.id), u]));
  return { users, lines, areas, byId, eff: computeEffectiveLines(users, lines, areas) };
}

function lineNameOf(dir, lineId) {
  const line = dir.lines.find((l) => l && String(l.id) === String(lineId));
  return (line && (line.name || line.nameAr)) || `Line ${lineId}`;
}

function membersWhere(dir, predicate) {
  return dir.users.filter((u) => isActiveUser(u) && predicate(u, normalizeRoleLocal(u.role), dir.eff.get(String(u.id)) || new Set()))
    .map((u) => String(u.id));
}

function ownersOfLine(dir, lineId) {
  return membersWhere(dir, (u, role, eff) =>
    role === 'general_manager' ||
    ((role === 'business_unit' || role === 'line_manager') && eff.has(String(lineId))));
}

// Every group channel that exists under the current hierarchy.
function listGroupChannels(ctx, actor) {
  const dir = buildDirectory(ctx, actor);
  const channels = [];
  const push = (id, kind, defaultName, memberIds, ownerIds, lineId) => {
    if (memberIds.length === 0) return;
    channels.push({ id, kind, defaultName, memberIds, ownerIds, lineId: lineId || null });
  };

  dir.lines.forEach((line) => {
    if (!line || line.id == null) return;
    const lid = String(line.id);
    const name = lineNameOf(dir, lid);
    const owners = ownersOfLine(dir, lid);
    push(`g2_line_${lid}`, 'line', name,
      membersWhere(dir, (u, role, eff) => eff.has(lid) &&
        ['general_manager', 'business_unit', 'line_manager', 'district_manager', 'medical_rep', 'product_manager'].includes(role)),
      owners, lid);
    push(`g2_managers_${lid}`, 'managers', `${name} Managers`,
      membersWhere(dir, (u, role, eff) => eff.has(lid) &&
        ['general_manager', 'business_unit', 'line_manager', 'district_manager', 'product_manager'].includes(role)),
      owners, lid);
  });

  dir.users.forEach((u) => {
    if (!isActiveUser(u)) return;
    const uid = String(u.id);
    const role = normalizeRoleLocal(u.role);
    const eff = dir.eff.get(uid) || new Set();
    if (role === 'line_manager') {
      eff.forEach((lid) => {
        const dms = membersWhere(dir, (x, r, xEff) =>
          r === 'district_manager' && directManagerIdOf(x) === uid && xEff.has(lid));
        if (dms.length === 0) return;
        push(`g2_lm_${uid}_${lid}`, 'lm_dms', `${lineNameOf(dir, lid)} DMs`, [uid, ...dms], [uid], lid);
      });
    }
    if (role === 'district_manager') {
      const reps = membersWhere(dir, (x, r) => r === 'medical_rep' && directManagerIdOf(x) === uid);
      if (reps.length === 0) return;
      push(`g2_dmteam_${uid}`, 'dm_team', `${u.name || 'DM'} Team`, [uid, ...reps], [uid], null);
      if (eff.size > 1) {
        eff.forEach((lid) => {
          const lineReps = reps.filter((rid) => (dir.eff.get(rid) || new Set()).has(lid));
          if (lineReps.length === 0) return;
          push(`g2_dmline_${uid}_${lid}`, 'dm_line', `${lineNameOf(dir, lid)} - ${u.name || 'DM'}`,
            [uid, ...lineReps], [uid], lid);
        });
      }
    }
  });
  return channels;
}

function directChannelId(a, b) {
  const sorted = [String(a), String(b)].sort();
  return `direct2.${encodeURIComponent(sorted[0])}.${encodeURIComponent(sorted[1])}`;
}

function parseDirectChannel(convId) {
  const parts = String(convId || '').split('.');
  if (parts.length !== 3 || parts[0] !== 'direct2') return null;
  try {
    const a = decodeURIComponent(parts[1]);
    const b = decodeURIComponent(parts[2]);
    if (!a || !b || a === b) return null;
    return [a, b];
  } catch (e) {
    return null;
  }
}

// Direct messages: same line, same direct manager (a DM covering two lines
// bridges his reps across lines), manager<->report, or either side is HR.
function canDirectUsers(a, b, dir) {
  if (!a || !b || String(a.id) === String(b.id)) return false;
  if (!isActiveUser(a) || !isActiveUser(b)) return false;
  const ra = normalizeRoleLocal(a.role);
  const rb = normalizeRoleLocal(b.role);
  if (ra === 'hr' || rb === 'hr') return true;
  if (ra === 'admin' || rb === 'admin') return false;
  const ma = directManagerIdOf(a);
  const mb = directManagerIdOf(b);
  if (ma && ma === mb) return true;
  if (managerIdsOf(a).includes(String(b.id)) || managerIdsOf(b).includes(String(a.id))) return true;
  const ea = dir.eff.get(String(a.id)) || new Set();
  const eb = dir.eff.get(String(b.id)) || new Set();
  for (const lid of ea) if (eb.has(lid)) return true;
  return false;
}

function findChannel(conversationId, actor, ctx) {
  const convId = String(conversationId || '').trim();
  if (!convId || !actor || actor.id == null) return null;
  const dir = buildDirectory(ctx, actor);
  const me = dir.byId.get(String(actor.id)) || actor;
  if (!isActiveUser(me)) return null;
  const direct = parseDirectChannel(convId);
  if (direct) {
    if (!direct.includes(String(actor.id))) return null;
    const peer = dir.byId.get(direct.find((id) => id !== String(actor.id)));
    if (!peer || !canDirectUsers(me, peer, dir)) return null;
    return { id: convId, kind: 'direct', memberIds: direct, ownerIds: [] };
  }
  if (!convId.startsWith('g2_')) return null;
  const channel = listGroupChannels(ctx, actor).find((c) => c.id === convId);
  if (!channel || !channel.memberIds.includes(String(actor.id))) return null;
  return channel;
}

function canReadChannel(conversationId, actor, ctx = {}) {
  return Boolean(findChannel(conversationId, actor, ctx));
}

function canPostChannel(conversationId, actor, ctx = {}) {
  return canReadChannel(conversationId, actor, ctx);
}

function isChannelOwner(conversationId, actor, ctx = {}) {
  const channel = findChannel(conversationId, actor, ctx);
  return Boolean(channel && actor && channel.ownerIds.includes(String(actor.id)));
}

// Doctor-card scope, mirroring doctor visibility elsewhere: own/subtree
// doctors (repId or area owner inside the sender's subtree), plus line
// scope for PM/BU/GM. Reps and DMs do not get whole-line reach, and an
// unowned doctor is not shareable. Admin/HR are out of chat.
function isDoctorInSenderScope(doctor, actor, ctx = {}) {
  if (!doctor || !actor || actor.id == null) return false;
  const dir = buildDirectory(ctx, actor);
  const me = dir.byId.get(String(actor.id)) || actor;
  if (!isActiveUser(me)) return false;
  const role = normalizeRoleLocal(me.role);
  if (role === 'admin' || role === 'hr') return false;
  const subtree = new Set([String(me.id)]);
  for (let pass = 0; pass < 10; pass++) {
    let changed = false;
    dir.users.forEach((u) => {
      if (!u || u.id == null || subtree.has(String(u.id))) return;
      if (managerIdsOf(u).some((id) => subtree.has(id))) { subtree.add(String(u.id)); changed = true; }
    });
    if (!changed) break;
  }
  const ownerIds = [doctor.repId, doctor.userId, doctor.dmId, doctor.lmId, doctor.managerId]
    .filter((v) => v != null && String(v) !== '').map(String);
  if (ownerIds.some((id) => subtree.has(id))) return true;
  const area = doctor.areaId
    ? dir.areas.find((a) => a && String(a.id) === String(doctor.areaId))
    : null;
  if (area) {
    const areaOwners = [area.repId, area.dmId, area.lmId, area.buId, area.managerId]
      .filter((v) => v != null && String(v) !== '').map(String);
    if (areaOwners.some((id) => subtree.has(id))) return true;
  }
  if (['product_manager', 'business_unit', 'general_manager'].includes(role)) {
    const eff = dir.eff.get(String(me.id)) || new Set();
    const docLine = doctor.lineId || (area && area.lineId);
    if (docLine && eff.has(String(docLine))) return true;
  }
  return false;
}

module.exports = {
  normalizeRoleLocal,
  isActiveUser,
  computeEffectiveLines,
  buildDirectory,
  listGroupChannels,
  directChannelId,
  parseDirectChannel,
  canDirectUsers,
  findChannel,
  canReadChannel,
  canPostChannel,
  isChannelOwner,
  isDoctorInSenderScope
};
