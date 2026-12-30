'use strict';

const { canAdministerUser } = require('./userAdmin');

const VALID_ROLES = new Set([
  'admin',
  'hr',
  'general_manager',
  'business_unit',
  'line_manager',
  'district_manager',
  'product_manager',
  'medical_rep'
]);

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

function stableStringify(val) {
  if (val === null || typeof val !== 'object') return JSON.stringify(val);
  if (Array.isArray(val)) return '[' + val.map(stableStringify).join(',') + ']';
  const keys = Object.keys(val).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(val[k])).join(',') + '}';
}

function toArray(val) {
  return Array.isArray(val) ? val : [];
}

function toObject(val) {
  return val && typeof val === 'object' && !Array.isArray(val) ? val : {};
}

function normalizeUserSnapshot(u) {
  const rawRole = u && u.role !== undefined && u.role !== null ? String(u.role).trim() : '';
  const normRole = rawRole ? normalizeRoleLocal(rawRole) : '';
  return {
    role: normRole,
    manager_id: u && u.managerId !== undefined ? (u.managerId || null) : null,
    line_id: u && u.lineId !== undefined ? (u.lineId || null) : null,
    line_ids: toArray(u && u.lineIds),
    area_id: u && u.areaId !== undefined ? (u.areaId || null) : null,
    area_ids: toArray(u && u.areaIds),
    product_ids: toArray(u && u.productIds),
    status: u && u.status !== undefined && u.status !== null ? String(u.status) : 'Active',
    name: u && u.name !== undefined && u.name !== null ? String(u.name) : '',
    phone: u && u.phone !== undefined ? (u.phone || null) : null,
    hire_date: u && u.hireDate !== undefined ? (u.hireDate || null) : null,
    daily_target: u && u.dailyTarget !== undefined && u.dailyTarget !== null ? Number(u.dailyTarget) : null,
    leave_balance: toObject(u && u.leaveBalance),
    employee_code: u && (u.employeeCode || u.code) ? String(u.employeeCode || u.code) : null
  };
}

const SYNCABLE_FIELDS = [
  'role',
  'manager_id',
  'line_id',
  'line_ids',
  'area_id',
  'area_ids',
  'product_ids',
  'status',
  'name',
  'phone',
  'hire_date',
  'daily_target',
  'leave_balance',
  'employee_code'
];

const JSONB_FIELDS = new Set(['line_ids', 'area_ids', 'product_ids', 'leave_balance']);
const SELF_EDITABLE_FIELDS = new Set(['name', 'phone']);
const HR_NON_MANAGED_FIELDS = new Set(['name', 'phone', 'leave_balance']);

function diffUserAuthRows(baseUsers, nextUsers, actorRole, actorId) {
  const normActor = normalizeRoleLocal(actorRole);
  const isAdmin = normActor === 'admin';
  const isHr = normActor === 'hr';
  const hasActorId = actorId !== undefined && actorId !== null && String(actorId) !== '';
  if (!isAdmin && !isHr && !hasActorId) {
    return [];
  }
  if (!Array.isArray(baseUsers) || !Array.isArray(nextUsers)) {
    return [];
  }

  const baseMap = new Map();
  for (const bu of baseUsers) {
    if (bu && bu.id != null) baseMap.set(String(bu.id), bu);
  }

  const diffs = [];
  for (const nu of nextUsers) {
    if (!nu || nu.id == null) continue;
    const id = String(nu.id);
    const bu = baseMap.get(id);
    if (!bu) continue;

    const prevSnap = normalizeUserSnapshot(bu);
    const nextSnap = normalizeUserSnapshot(nu);
    const isSelf = hasActorId && id === String(actorId);
    const isHrNonManaged = isHr && !canAdministerUser('hr', prevSnap.role);

    if (!isAdmin && !isHr && !isSelf) {
      continue;
    }

    if ((isAdmin || (isHr && !isHrNonManaged)) && nu.dmId && !nu.managerId) {
      console.warn(`[State] User ${id} has dmId without managerId; leaving manager_id unchanged.`);
    }

    const changed = {};
    let hasChanges = false;

    for (const col of SYNCABLE_FIELDS) {
      if (isAdmin) {
        // Admin may sync every field in SYNCABLE_FIELDS
      } else if (isHr && !isHrNonManaged) {
        if (col === 'role') continue;
      } else if (isHrNonManaged) {
        if (!HR_NON_MANAGED_FIELDS.has(col)) continue;
      } else if (isSelf) {
        if (!SELF_EDITABLE_FIELDS.has(col)) continue;
      } else {
        continue;
      }
      if (col === 'manager_id' && nu.dmId && !nu.managerId) continue;

      const prevVal = prevSnap[col];
      const nextVal = nextSnap[col];
      const equal = JSONB_FIELDS.has(col)
        ? stableStringify(prevVal) === stableStringify(nextVal)
        : prevVal === nextVal;

      if (!equal) {
        changed[col] = nextVal;
        hasChanges = true;
      }
    }

    if (hasChanges) {
      diffs.push({ id, fields: changed });
    }
  }

  return diffs;
}

module.exports = {
  VALID_ROLES,
  JSONB_FIELDS,
  diffUserAuthRows
};
