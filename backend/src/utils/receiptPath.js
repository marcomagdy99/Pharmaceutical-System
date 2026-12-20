'use strict';

const RECEIPT_PATH_RE = /^receipts\/([A-Za-z0-9._:-]+)\/[A-Za-z0-9_.-]+$/;

function isSafeReceiptPathShape(path) {
  if (typeof path !== 'string') return false;
  const p = path.trim();
  if (!p || p !== path) return false;
  if (/^(https?:)?\/\//i.test(p) || /^[a-z]+:/i.test(p)) return false;
  if (p.split('/').some((seg) => seg === '..' || seg === '.')) return false;
  return RECEIPT_PATH_RE.test(p);
}

function getReceiptPathOwner(path) {
  if (!isSafeReceiptPathShape(path)) return null;
  return path.match(RECEIPT_PATH_RE)[1];
}

// Returns { ok: true, ownerId } or { ok: false, status, error }
function validateReceiptSignRequest(path, caller, subordinateIds = []) {
  const ownerId = getReceiptPathOwner(path);
  if (!ownerId) return { ok: false, status: 400, error: 'Invalid receipt path.' };
  const callerId = caller && caller.id != null ? String(caller.id) : '';
  const role = String((caller && caller.role) || '').toLowerCase();
  if (!callerId) return { ok: false, status: 401, error: 'Unauthenticated.' };
  if (ownerId === callerId || role === 'admin' || role === 'hr') return { ok: true, ownerId };
  const subs = new Set(Array.from(subordinateIds || [], String));
  if (subs.has(ownerId)) return { ok: true, ownerId };
  return { ok: false, status: 403, error: 'Access Denied: receipt is outside your reporting hierarchy.' };
}

module.exports = { isSafeReceiptPathShape, getReceiptPathOwner, validateReceiptSignRequest };
