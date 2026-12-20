'use strict';

const HR_MANAGED_ROLES = new Set(['medical_rep', 'district_manager']);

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

function canAdministerUser(actorRole, targetRole) {
  const actor = normalizeRoleLocal(actorRole);
  const target = normalizeRoleLocal(targetRole);
  if (!actor || !target) return false;
  if (actor === 'admin') return true;
  if (actor === 'hr') return HR_MANAGED_ROLES.has(target);
  return false;
}

module.exports = {
  HR_MANAGED_ROLES,
  canAdministerUser
};
