'use strict';

// Top-level array keys that every complete client master snapshot carries
// (distributorSales and visits have dedicated endpoints and are stripped by pushLocalToCloud)
const PROTECTED_KEYS = Object.freeze([
  'users',
  'productLines',
  'areas',
  'doctors',
  'pharmacies',
  'hospitals',
  'leaves',
  'expenses',
  'services',
  'notifications',
  'distributors'
]);

function assertCompleteMasterPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, missing: PROTECTED_KEYS.slice() };
  }
  const missing = [];
  for (const key of PROTECTED_KEYS) {
    if (!(key in payload) || !Array.isArray(payload[key])) {
      missing.push(key);
    }
  }
  if (missing.length > 0) {
    return { ok: false, missing };
  }
  return { ok: true, missing: [] };
}

function toTimestampInfo(val) {
  if (val === undefined || val === null || val === '') return null;
  if (val instanceof Date) {
    const ms = val.getTime();
    return Number.isFinite(ms) ? { ms, hasSubSecond: true, iso: val.toISOString() } : null;
  }
  if (typeof val === 'number') {
    return Number.isFinite(val) ? { ms: val, hasSubSecond: (val % 1000) !== 0, iso: new Date(val).toISOString() } : null;
  }
  const str = String(val).trim();
  if (!str) return null;
  const ms = Date.parse(str);
  if (!Number.isFinite(ms)) return null;
  return {
    ms,
    hasSubSecond: /\.\d+/.test(str),
    iso: new Date(ms).toISOString()
  };
}

function checkPrecondition(storedUpdatedAt, baseUpdatedAt, role) {
  const normRole = String(role || '').toLowerCase().trim();
  const storedInfo = toTimestampInfo(storedUpdatedAt);
  if (!storedInfo) {
    return { ok: true };
  }

  const hasBase = baseUpdatedAt !== undefined && baseUpdatedAt !== null && String(baseUpdatedAt).trim() !== '';
  if (!hasBase) {
    if (normRole === 'admin') {
      return { ok: true, forcedByAdmin: true };
    }
    return {
      ok: false,
      status: 428,
      error: 'baseUpdatedAt is required'
    };
  }

  const baseInfo = toTimestampInfo(baseUpdatedAt);
  if (!baseInfo) {
    return {
      ok: false,
      status: 409,
      error: 'Conflict: master state changed since you loaded it',
      updatedAt: storedInfo.iso
    };
  }

  const matches = (storedInfo.hasSubSecond && baseInfo.hasSubSecond)
    ? Math.abs(storedInfo.ms - baseInfo.ms) <= 1
    : Math.floor(storedInfo.ms / 1000) === Math.floor(baseInfo.ms / 1000);

  if (!matches) {
    return {
      ok: false,
      status: 409,
      error: 'Conflict: master state changed since you loaded it',
      updatedAt: storedInfo.iso
    };
  }

  return { ok: true };
}

module.exports = {
  PROTECTED_KEYS,
  assertCompleteMasterPayload,
  checkPrecondition
};
