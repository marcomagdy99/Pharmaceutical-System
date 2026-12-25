'use strict';

function isSyntheticSalesRow(row) {
  if (!row || typeof row !== 'object') return true;
  if (row.id === undefined || row.id === null) return true;
  const idStr = String(row.id).trim();
  if (!idStr) return true;
  return /^sum_\d+$/.test(idStr);
}

function assertSalesPayload(rows) {
  if (!Array.isArray(rows)) {
    return { ok: false, reason: 'Sales payload must be an array.' };
  }
  const seenIds = new Set();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!r || typeof r !== 'object') {
      return { ok: false, reason: `Row ${i} must be an object.` };
    }
    if (r.id === undefined || r.id === null || String(r.id).trim() === '') {
      return { ok: false, reason: `Row ${i} is missing a required id.` };
    }
    const idStr = String(r.id).trim();
    if (seenIds.has(idStr)) {
      return { ok: false, reason: `Duplicate sales row id "${idStr}" in one payload.` };
    }
    seenIds.add(idStr);
    if (/^sum_\d+$/.test(idStr)) {
      return { ok: false, reason: `Synthetic summary aggregate row "${idStr}" cannot be written to sales ledger.` };
    }
    const hasMonth = r.month !== undefined && r.month !== null && String(r.month).trim() !== '';
    const monthStr = hasMonth
      ? String(r.month).trim()
      : (r.date !== undefined && r.date !== null ? String(r.date).trim().slice(0, 7) : '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthStr)) {
      return { ok: false, reason: `Row ${i} ("${idStr}") has invalid month "${monthStr}" (expected YYYY-MM).` };
    }
    const rawVal = r.value;
    const valNum = (rawVal === '' || rawVal === null || rawVal === undefined || typeof rawVal === 'boolean')
      ? NaN
      : Number(rawVal);
    if (!Number.isFinite(valNum)) {
      return { ok: false, reason: `Row ${i} ("${idStr}") has non-finite value.` };
    }
  }
  return { ok: true };
}

function authorizeSalesWriteMode(mode, role) {
  const cleanMode = mode === 'append' || mode === 'upsert' ? mode : 'replace';
  const normRole = String(role || '').toLowerCase().trim();
  if (cleanMode === 'replace' || cleanMode === 'upsert') {
    if (normRole !== 'admin') {
      return {
        allowed: false,
        mode: cleanMode,
        status: 403,
        error: `Access Denied: Mode "${cleanMode}" on distributor sales is restricted to Administrators.`
      };
    }
    return { allowed: true, mode: cleanMode };
  }
  if (!['admin', 'business_unit', 'line_manager', 'product_manager'].includes(normRole)) {
    return {
      allowed: false,
      mode: cleanMode,
      status: 403,
      error: 'Access Denied: Role is not permitted to append distributor sales.'
    };
  }
  return { allowed: true, mode: cleanMode };
}

function filterSalesRowsForActor(rows, actor, role, subordinateIds, lineIds) {
  if (!Array.isArray(rows)) return { kept: [], dropped: [] };
  const normRole = String(role || (actor && actor.role) || '').toLowerCase().trim();
  if (normRole === 'admin') {
    return { kept: rows.slice(), dropped: [] };
  }

  const actorId = actor && actor.id != null ? String(actor.id) : '';
  const subSet = new Set(Array.from(subordinateIds || [], String));
  const lineSet = new Set(Array.from(lineIds || [], String));
  const requiresLineScope = normRole === 'product_manager' || normRole === 'line_manager' || normRole === 'business_unit';

  const kept = [];
  const dropped = [];

  for (const row of rows) {
    if (!row || typeof row !== 'object') {
      dropped.push(row);
      continue;
    }
    const repId = row.repId != null && String(row.repId).trim() !== '' ? String(row.repId).trim() : '';
    const lineId = row.lineId != null && String(row.lineId).trim() !== '' ? String(row.lineId).trim() : '';

    let allowed = false;
    if (normRole === 'product_manager') {
      const inLine = Boolean(lineId && lineSet.has(lineId));
      const inSubtreeOrUnscoped = !repId || repId === actorId || subSet.size === 0 || subSet.has(repId);
      allowed = inLine && inSubtreeOrUnscoped;
    } else {
      const inSubtree = Boolean(repId && (repId === actorId || subSet.has(repId)));
      const inLine = !requiresLineScope || (lineSet.size > 0 ? (!lineId || lineSet.has(lineId)) : false);
      allowed = inSubtree && inLine;
    }

    if (allowed) {
      kept.push(row);
    } else {
      dropped.push(row);
    }
  }

  return { kept, dropped };
}

function assertReplaceAllowed(rows, options = {}) {
  const mode = options && options.mode ? String(options.mode).toLowerCase().trim() : 'replace';
  if (mode !== 'replace') {
    return { ok: true };
  }
  const list = Array.isArray(rows) ? rows : [];
  if (list.length > 0) {
    return { ok: true };
  }
  const allowEmpty = Boolean(options && options.allowEmpty === true);
  const hasRole = Boolean(options && options.role !== undefined && options.role !== null && String(options.role).trim() !== '');
  const isAdmin = !hasRole || String(options.role).toLowerCase().trim() === 'admin';
  if (allowEmpty && isAdmin) {
    return { ok: true };
  }
  return {
    ok: false,
    status: 409,
    code: 'EMPTY_REPLACE_BLOCKED',
    reason: 'Refusing empty replace on distributor sales ledger; pass allowEmpty: true as admin to clear.'
  };
}

module.exports = {
  isSyntheticSalesRow,
  assertSalesPayload,
  assertReplaceAllowed,
  authorizeSalesWriteMode,
  filterSalesRowsForActor
};
