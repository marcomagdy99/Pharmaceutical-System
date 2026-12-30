'use strict';

function isSyntheticSalesRow(row) {
  if (!row || typeof row !== 'object') return true;
  if (row.id === undefined || row.id === null) return true;
  const idStr = String(row.id).trim();
  if (!idStr) return true;
  return /^sum_\d+$/.test(idStr);
}

function isRealCalendarDateStr(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (!m) return false;
  const y = Number(m[1]); const mo = Number(m[2]); const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

// Column bounds: value NUMERIC(16,2), quantity NUMERIC(14,2). Anything the
// column would silently round or overflow is rejected, never coerced.
const VALUE_MAX = 99999999999999.99;
const QUANTITY_MAX = 999999999999.99;
function withinColumnBounds(num, max) {
  return Number.isFinite(num) && Math.abs(num) <= max &&
    Math.abs(Math.round(num * 100) / 100 - num) < 1e-9;
}

function assertSalesPayload(rows) {
  if (!Array.isArray(rows)) {
    return { ok: false, reason: 'Sales payload must be an array.' };
  }
  const seenIds = new Set();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!r || typeof r !== 'object' || Array.isArray(r)) {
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
    const hasDate = r.date !== undefined && r.date !== null && String(r.date).trim() !== '';
    const dateStr = hasDate ? String(r.date).trim() : '';
    if (hasDate && !isRealCalendarDateStr(dateStr)) {
      return { ok: false, reason: `Row ${i} ("${idStr}") has invalid date "${dateStr}" (expected a real YYYY-MM-DD date).` };
    }
    const monthStr = hasMonth ? String(r.month).trim() : (hasDate ? dateStr.slice(0, 7) : '');
    const monthMatch = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(monthStr);
    if (!monthMatch || Number(monthMatch[1]) < 2000 || Number(monthMatch[1]) > 2100) {
      return { ok: false, reason: `Row ${i} ("${idStr}") has invalid month "${monthStr}" (expected YYYY-MM).` };
    }
    if (hasDate && dateStr.slice(0, 7) !== monthStr) {
      return { ok: false, reason: `Row ${i} ("${idStr}") date "${dateStr}" does not match month "${monthStr}".` };
    }
    if (typeof r.value !== 'number' || !withinColumnBounds(r.value, VALUE_MAX)) {
      return { ok: false, reason: `Row ${i} ("${idStr}") has invalid value (expected a finite number within column bounds).` };
    }
    if (r.quantity !== undefined && r.quantity !== null &&
        (typeof r.quantity !== 'number' || !withinColumnBounds(r.quantity, QUANTITY_MAX))) {
      return { ok: false, reason: `Row ${i} ("${idStr}") has invalid quantity (expected a finite number or null).` };
    }
    if (r.salesType !== undefined && r.salesType !== 'private' && r.salesType !== 'bulk') {
      return { ok: false, reason: `Row ${i} ("${idStr}") has invalid salesType "${String(r.salesType)}" (expected private or bulk).` };
    }
    for (const pctKey of ['splitPercent', 'bulkWeight']) {
      const pct = r[pctKey];
      if (pct !== undefined && pct !== null &&
          (typeof pct !== 'number' || !Number.isFinite(pct) || pct < 0 || pct > 100)) {
        return { ok: false, reason: `Row ${i} ("${idStr}") has invalid ${pctKey} (expected 0-100).` };
      }
    }
  }
  return { ok: true };
}

function authorizeSalesWriteMode(mode, role) {
  const cleanMode = mode === 'append' || mode === 'upsert' ? mode : 'replace';
  const normRole = String(role || '').toLowerCase().trim();
  // Distributors (and every sales write) are admin-only (Marco): BU/LM/PM
  // append is closed, exactly like replace/upsert always were.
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
