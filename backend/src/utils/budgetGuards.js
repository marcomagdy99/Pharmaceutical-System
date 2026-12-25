'use strict';

const ALLOWED_LINE_KEYS = ['totalBudget', 'lmAllocations', 'dmAllocations', 'repAllocations'];

function sanitizeAmount(val, fallback) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') {
    return fallback;
  }
  const num = typeof val === 'number' ? val : Number(String(val).trim());
  if (!Number.isFinite(num) || num < 0) {
    return fallback;
  }
  return Math.round(num * 100) / 100;
}

function normalizeBaseAllocMap(rawMap) {
  const out = {};
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return out;
  for (const [uid, amt] of Object.entries(rawMap)) {
    const clean = sanitizeAmount(amt, 0);
    out[String(uid)] = clean;
  }
  return out;
}

function normalizeBaseLine(rawLine) {
  const src = rawLine && typeof rawLine === 'object' && !Array.isArray(rawLine) ? rawLine : {};
  return {
    totalBudget: sanitizeAmount(src.totalBudget, 0),
    lmAllocations: normalizeBaseAllocMap(src.lmAllocations),
    dmAllocations: normalizeBaseAllocMap(src.dmAllocations),
    repAllocations: normalizeBaseAllocMap(src.repAllocations)
  };
}

function normalizeBaseBudgets(baseBudgets) {
  const out = {};
  if (!baseBudgets || typeof baseBudgets !== 'object' || Array.isArray(baseBudgets)) return out;
  for (const [lid, lineObj] of Object.entries(baseBudgets)) {
    if (!lineObj || typeof lineObj !== 'object' || Array.isArray(lineObj)) continue;
    out[String(lid)] = normalizeBaseLine(lineObj);
  }
  return out;
}

function mergeAllocTier(baseMap, incMap, canEditUser, allowKeyDeletion = false) {
  const out = allowKeyDeletion ? {} : { ...baseMap };
  if (!incMap || typeof incMap !== 'object' || Array.isArray(incMap)) {
    return { ...baseMap };
  }
  if (allowKeyDeletion) {
    for (const [uid, prevVal] of Object.entries(baseMap)) {
      if (!canEditUser(String(uid))) {
        out[String(uid)] = prevVal;
      }
    }
  }
  for (const [uidRaw, rawVal] of Object.entries(incMap)) {
    const uid = String(uidRaw);
    const hasBase = Object.prototype.hasOwnProperty.call(baseMap, uid);
    if (!canEditUser(uid)) {
      if (hasBase) out[uid] = baseMap[uid];
      continue;
    }
    const fallback = hasBase ? baseMap[uid] : undefined;
    const clean = sanitizeAmount(rawVal, fallback);
    if (clean !== undefined) {
      out[uid] = clean;
    }
  }
  return out;
}

// A tier may not allocate more than the line total (when a total is set).
// An over-allocating write reverts that tier to its stored values.
function capAllocations(out, base, rejected) {
  for (const [lid, line] of Object.entries(out)) {
    const total = Number(line.totalBudget) || 0;
    if (total <= 0) continue;
    for (const tier of ['lmAllocations', 'dmAllocations', 'repAllocations']) {
      const sum = Object.values(line[tier] || {}).reduce((a, b) => a + (Number(b) || 0), 0);
      if (sum > total + 0.005) {
        line[tier] = { ...((base[lid] && base[lid][tier]) || {}) };
        if (Array.isArray(rejected)) rejected.push({ collection: 'salesBudgets', id: lid, action: tier, reason: 'allocations_exceed_line_total' });
      }
    }
  }
  return out;
}

function mergeBudgetWrites(baseBudgets, incomingBudgets, actor, role, actorLineSet, subordinateIds, rejected) {
  const cleanBase = normalizeBaseBudgets(baseBudgets);
  if (!incomingBudgets || typeof incomingBudgets !== 'object' || Array.isArray(incomingBudgets)) {
    return cleanBase;
  }

  const normRole = String(role || (actor && actor.role) || '').toLowerCase().trim();
  if (!['admin', 'business_unit', 'line_manager', 'district_manager'].includes(normRole)) {
    return cleanBase;
  }

  const lineSet = new Set(Array.from(actorLineSet || [], String));
  const rawSubs = subordinateIds || (actor && actor.subordinateIds) || [];
  const subSet = new Set(Array.from(rawSubs, String));

  if (normRole === 'admin') {
    const adminOut = {};
    for (const [lid, baseLine] of Object.entries(cleanBase)) {
      adminOut[lid] = {
        totalBudget: baseLine.totalBudget,
        lmAllocations: { ...baseLine.lmAllocations },
        dmAllocations: { ...baseLine.dmAllocations },
        repAllocations: { ...baseLine.repAllocations }
      };
    }
    for (const [lidRaw, incLine] of Object.entries(incomingBudgets)) {
      const lid = String(lidRaw);
      const baseLine = adminOut[lid] || normalizeBaseLine({});
      if (!incLine || typeof incLine !== 'object' || Array.isArray(incLine)) {
        continue;
      }
      adminOut[lid] = {
        totalBudget: sanitizeAmount(incLine.totalBudget, baseLine.totalBudget),
        lmAllocations: mergeAllocTier(baseLine.lmAllocations, incLine.lmAllocations, () => true, true),
        dmAllocations: mergeAllocTier(baseLine.dmAllocations, incLine.dmAllocations, () => true, true),
        repAllocations: mergeAllocTier(baseLine.repAllocations, incLine.repAllocations, () => true, true)
      };
    }
    return adminOut; // admin may intentionally exceed; cap binds managers
  }

  const merged = {};
  for (const [lid, baseLine] of Object.entries(cleanBase)) {
    merged[lid] = {
      totalBudget: baseLine.totalBudget,
      lmAllocations: { ...baseLine.lmAllocations },
      dmAllocations: { ...baseLine.dmAllocations },
      repAllocations: { ...baseLine.repAllocations }
    };
  }

  for (const [lidRaw, incLine] of Object.entries(incomingBudgets)) {
    const lid = String(lidRaw);
    if (!lineSet.has(lid)) continue;
    if (!incLine || typeof incLine !== 'object' || Array.isArray(incLine)) continue;
    const baseLine = merged[lid] || normalizeBaseLine({});

    if (normRole === 'business_unit') {
      merged[lid] = {
        totalBudget: sanitizeAmount(incLine.totalBudget, baseLine.totalBudget),
        lmAllocations: mergeAllocTier(baseLine.lmAllocations, incLine.lmAllocations, () => true, false),
        dmAllocations: { ...baseLine.dmAllocations },
        repAllocations: { ...baseLine.repAllocations }
      };
    } else if (normRole === 'line_manager') {
      merged[lid] = {
        totalBudget: baseLine.totalBudget,
        lmAllocations: { ...baseLine.lmAllocations },
        dmAllocations: mergeAllocTier(baseLine.dmAllocations, incLine.dmAllocations, (uid) => subSet.has(uid), false),
        repAllocations: { ...baseLine.repAllocations }
      };
    } else if (normRole === 'district_manager') {
      merged[lid] = {
        totalBudget: baseLine.totalBudget,
        lmAllocations: { ...baseLine.lmAllocations },
        dmAllocations: { ...baseLine.dmAllocations },
        repAllocations: mergeAllocTier(baseLine.repAllocations, incLine.repAllocations, (uid) => subSet.has(uid), false)
      };
    }
  }

  return capAllocations(merged, cleanBase, rejected);
}

module.exports = {
  ALLOWED_LINE_KEYS,
  sanitizeAmount,
  mergeBudgetWrites
};
