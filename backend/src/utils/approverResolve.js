'use strict';
/**
 * Server-side next-approver resolution for expense/service claims.
 *
 * The client resolves the first approver from the requester's hierarchy
 * (js/workflow-engine.js resolveHierarchy/_resolveInitialSteps) and writes
 * the claim + a bell notification into master_data. The claims API used to
 * insert next_approver_id = NULL and sync that null over the client's DM id
 * while bumping master updated_at, so the client's master PUT (carrying the
 * notification) 409'd and the notification was dropped. Resolving the same
 * approver here, storing it, and inserting the same deterministic
 * notification id makes the two writes converge instead of racing.
 */

const ROLE_MAP = {
  dm: 'district_manager', 'district manager': 'district_manager',
  lm: 'line_manager', 'line manager': 'line_manager',
  bu: 'business_unit', 'business unit': 'business_unit',
  gm: 'general_manager', 'general manager': 'general_manager',
  pm: 'product_manager', 'product manager': 'product_manager',
  rep: 'medical_rep', 'medical rep': 'medical_rep',
  administrator: 'admin'
};

function normalizeRole(role) {
  const r = String(role || '').toLowerCase().trim();
  return ROLE_MAP[r] || r;
}

const TIER_ROLE = {
  dm: 'district_manager', lm: 'line_manager', bu: 'business_unit',
  pm: 'product_manager', hr: 'hr', admin: 'admin'
};

function normalizeUser(u) {
  if (!u || u.id == null) return null;
  const lineIds = Array.isArray(u.lineIds) ? u.lineIds
    : Array.isArray(u.line_ids) ? u.line_ids : [];
  return {
    id: String(u.id),
    name: u.name || '',
    role: normalizeRole(u.role),
    status: u.status || 'Active',
    managerId: u.managerId || u.manager_id || null,
    dmId: u.dmId || u.dm_id || null,
    lineId: u.lineId || u.line_id || null,
    lineIds: lineIds.map(String),
    areaId: u.areaId || u.area_id || null
  };
}

function isActive(u) {
  return String((u && u.status) || 'Active').trim().toLowerCase() === 'active';
}

function matchesTier(u, tier) {
  return Boolean(u) && u.role === TIER_ROLE[tier];
}

function userLineIds(u) {
  if (!u) return [];
  if (Array.isArray(u.lineIds) && u.lineIds.length > 0) return u.lineIds;
  return u.lineId ? [String(u.lineId)] : [];
}

/** Mirror of client WorkflowEngine.resolveHierarchy over normalized users. */
function resolveHierarchy(users, areas, { lineId = null, areaId = null, requesterId = null } = {}) {
  const all = (Array.isArray(users) ? users : []).map(normalizeUser).filter(Boolean);
  const allAreas = Array.isArray(areas) ? areas : [];
  const rep = requesterId ? all.find((u) => u.id === String(requesterId)) || null : null;
  let dmUser = null;
  let lmUser = null;
  let buUser = null;
  let pmUser = null;

  const repDirectMgrId = rep ? (rep.managerId || rep.dmId || null) : null;
  if (rep) {
    if (matchesTier(rep, 'dm')) dmUser = rep;
    else if (rep.dmId) {
      // managerId may point at the LM while dmId names the DM.
      dmUser = all.find((u) => u.id === String(rep.dmId) && matchesTier(u, 'dm') && isActive(u)) || null;
    }
    if (!dmUser && repDirectMgrId) {
      dmUser = all.find((u) => u.id === String(repDirectMgrId) && matchesTier(u, 'dm') && isActive(u)) || null;
    }
  }
  if (!dmUser && areaId) {
    const areaObj = allAreas.find((a) => a && String(a.id) === String(areaId));
    const areaMgrId = areaObj && (areaObj.dmId || areaObj.districtManagerId || areaObj.managerId || areaObj.dm_id);
    if (areaMgrId) {
      dmUser = all.find((u) => u.id === String(areaMgrId) && matchesTier(u, 'dm') && isActive(u)) || null;
    }
  }
  if (!dmUser && lineId && (!rep || !repDirectMgrId)) {
    const lineDms = all.filter((u) => matchesTier(u, 'dm') && isActive(u) && userLineIds(u).includes(String(lineId)));
    if (lineDms.length === 1) dmUser = lineDms[0];
  }

  if (dmUser && dmUser.managerId) {
    lmUser = all.find((u) => u.id === String(dmUser.managerId) && matchesTier(u, 'lm') && isActive(u)) || null;
  }
  if (!lmUser && rep && repDirectMgrId) {
    lmUser = all.find((u) => u.id === String(repDirectMgrId) && matchesTier(u, 'lm') && isActive(u)) || null;
  }
  if (!lmUser && rep && matchesTier(rep, 'lm')) lmUser = rep;
  const hasDirectHigherMgr = Boolean((dmUser && dmUser.managerId && !lmUser) || (!dmUser && rep && repDirectMgrId && !lmUser));
  if (!lmUser && lineId && !hasDirectHigherMgr) {
    const lineLms = all.filter((u) => matchesTier(u, 'lm') && isActive(u) && userLineIds(u).includes(String(lineId)));
    if (lineLms.length === 1) lmUser = lineLms[0];
  }

  const buVia = (mgrId) => (mgrId
    ? all.find((u) => u.id === String(mgrId) && matchesTier(u, 'bu') && isActive(u)) || null
    : null);
  buUser = buVia(lmUser && lmUser.managerId) || buVia(dmUser && dmUser.managerId) || buVia(rep && rep.managerId);
  if (!buUser && lineId) {
    buUser = all.find((u) => matchesTier(u, 'bu') && isActive(u) && userLineIds(u).includes(String(lineId))) || null;
  }
  if (!buUser && !lineId) {
    buUser = all.find((u) => matchesTier(u, 'bu') && isActive(u)) || null;
  }

  if (lineId) {
    pmUser = all.find((u) => matchesTier(u, 'pm') && isActive(u) && userLineIds(u).includes(String(lineId))) || null;
  }
  if (!pmUser && !lineId) {
    pmUser = all.find((u) => matchesTier(u, 'pm') && isActive(u)) || null;
  }

  return {
    rep,
    dmId: dmUser ? dmUser.id : null,
    lmId: lmUser ? lmUser.id : null,
    buId: buUser ? buUser.id : null,
    pmId: pmUser ? pmUser.id : null,
    dmUser, lmUser, buUser, pmUser,
    users: all
  };
}

/** Approver id for a pending_* status; null for final/non-pending statuses. */
function approverIdForStatus(status, hierarchy, users, excludeId = null) {
  const st = String(status || '').toLowerCase();
  if (!st.startsWith('pending_')) return null;
  const tier = st.replace(/^pending_/, '');
  if (tier === 'dm') return hierarchy.dmId || null;
  if (tier === 'lm') return hierarchy.lmId || null;
  if (tier === 'bu') return hierarchy.buId || null;
  if (tier === 'pm') return hierarchy.pmId || null;
  if (tier === 'hr' || tier === 'admin') {
    const all = (Array.isArray(users) ? users : hierarchy.users || []).map(normalizeUser).filter(Boolean);
    const found = all.find((u) => matchesTier(u, tier) && isActive(u)
      && (!excludeId || u.id !== String(excludeId)));
    return found ? found.id : null;
  }
  return null;
}

/**
 * First approver for a freshly submitted claim, mirroring the client's
 * _resolveInitialSteps: a DM/LM chair missing from this requester's own
 * hierarchy is skipped to the next configured step (status moves with it);
 * a configured PM/BU/HR/admin step with nobody to take it stays pending
 * with no approver so submission fails closed, exactly like the client.
 * Returns { status, approverId, chain } where chain is the remaining steps.
 */
function resolveFirstApprover(chain, hierarchy, users, requesterId = null) {
  const steps = Array.isArray(chain) ? chain.slice() : [];
  if (steps.length === 0) {
    return { status: 'approved', approverId: null, chain: [] };
  }
  const rep = hierarchy.rep;
  const hasDirectBuNoLm = Boolean(
    !hierarchy.lmId && hierarchy.buId
    && ((hierarchy.dmUser && String(hierarchy.dmUser.managerId) === String(hierarchy.buId))
      || (!hierarchy.dmUser && rep && String(rep.managerId) === String(hierarchy.buId)))
  );
  while (steps.length > 0
    && ((steps[0] === 'dm' && !hierarchy.dmId) || (steps[0] === 'lm' && hasDirectBuNoLm))) {
    steps.shift();
  }
  if (steps.length === 0) {
    return {
      status: 'pending_admin',
      approverId: approverIdForStatus('pending_admin', hierarchy, users, requesterId),
      chain: []
    };
  }
  const status = `pending_${steps[0]}`;
  return { status, approverId: approverIdForStatus(status, hierarchy, users, requesterId), chain: steps };
}

/**
 * Merge a server-mapped row into the master copy without letting a null
 * from the row erase a value the client already wrote (the dual-write
 * race). Fields named in allowNullFields are authoritative even when null
 * (a decision's final nextApproverId really is null).
 */
function mergePreservingNonNull(existing, mapped, allowNullFields = []) {
  const allow = new Set(allowNullFields);
  const merged = { ...(existing || {}), ...(mapped || {}) };
  for (const key of Object.keys(mapped || {})) {
    if ((mapped[key] === null || mapped[key] === undefined)
      && existing && existing[key] !== null && existing[key] !== undefined
      && !allow.has(key)) {
      merged[key] = existing[key];
    }
  }
  return merged;
}

/** Notification in the exact shape store.notifications.add persists. */
function buildApprovalNotification({ kind, id, status, approverId, type, title, message, actorName, icon, link }) {
  if (!approverId) return null;
  return {
    id: `notif_req_${kind}_${id}_${status}_${approverId}`,
    userId: String(approverId),
    type: type || `${kind}_approval`,
    title,
    message,
    note: null,
    link: link || 'activities.html',
    read: false,
    createdAt: new Date().toISOString(),
    icon: icon || '⏳',
    badgeClass: 'bg-warning',
    actorName: actorName || null,
    action: 'pending_approval'
  };
}

/** Insert into master payload.notifications unless the deterministic id exists. */
function upsertNotification(payload, notif) {
  if (!payload || !notif || !notif.id) return false;
  if (!Array.isArray(payload.notifications)) payload.notifications = [];
  if (payload.notifications.some((n) => n && String(n.id) === String(notif.id))) return false;
  payload.notifications.unshift(notif);
  if (payload.notifications.length > 2000) payload.notifications.length = 2000;
  return true;
}

/**
 * Load hierarchy inputs: DB users are authoritative for role/manager/line/
 * status; master users add dmId (no such column) and areas. Either source
 * alone is enough to resolve the common DM/LM/BU chain.
 */
async function loadApproverContext(client) {
  let master = {};
  try {
    const mRes = await client.query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
    master = (mRes.rows[0] && mRes.rows[0].payload) || {};
  } catch (_) { /* hierarchy falls back to DB users below */ }
  const byId = new Map();
  for (const u of Array.isArray(master.users) ? master.users : []) {
    const n = normalizeUser(u);
    if (n) byId.set(n.id, n);
  }
  try {
    const uRes = await client.query(
      `SELECT id, name, role, manager_id, line_id, line_ids, area_id, status
       FROM users WHERE deleted_at IS NULL`
    );
    for (const row of uRes.rows || []) {
      const n = normalizeUser(row);
      if (!n) continue;
      const prev = byId.get(n.id);
      byId.set(n.id, { ...prev, ...n, dmId: n.dmId || (prev && prev.dmId) || null });
    }
  } catch (_) { /* master users already loaded */ }
  return {
    users: Array.from(byId.values()),
    areas: Array.isArray(master.areas) ? master.areas : [],
    master
  };
}

function displayName(users, id, fallback = '') {
  const found = (Array.isArray(users) ? users : []).find((u) => u && String(u.id) === String(id));
  return (found && found.name) || fallback;
}

module.exports = {
  normalizeRole,
  normalizeUser,
  resolveHierarchy,
  approverIdForStatus,
  resolveFirstApprover,
  mergePreservingNonNull,
  buildApprovalNotification,
  upsertNotification,
  loadApproverContext,
  displayName
};
