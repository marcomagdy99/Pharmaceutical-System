'use strict';

const MONEY_FIELDS = Object.freeze([
  'amount',
  'cost',
  'days',
  'startDate',
  'endDate',
  'isHalfDay',
  'halfDaySide',
  'lineId',
  'receiptUrl',
  'receiptPath',
  'shares',
  'requesterId',
  'userId',
  'repId'
]);

const SHARE_MONEY_FIELDS = Object.freeze([
  'lineId',
  'areaId',
  'repId',
  'dmId',
  'lmId',
  'percentage',
  'shareAmount',
  'cost',
  'amount'
]);

function hasFirstDecision(prev) {
  if (!prev || typeof prev !== 'object') return false;
  if (prev.approvals && typeof prev.approvals === 'object' && Object.keys(prev.approvals).length > 0) {
    return true;
  }
  if (Array.isArray(prev.history) && prev.history.length > 1) {
    return true;
  }
  return false;
}

function isPendingOrDraftStatus(status) {
  const s = String(status || '').trim().toLowerCase();
  return !s || s === 'draft' || s === 'pending' || s.startsWith('pending_');
}

function didShareDecisionChange(prev, item) {
  if (!prev || !item || !Array.isArray(prev.shares) || !Array.isArray(item.shares)) return false;
  if (prev.shares.length !== item.shares.length) return false;
  return prev.shares.some((psh, idx) => {
    const nsh = item.shares[idx];
    if (!psh || !nsh) return false;
    return String(psh.status || '').toLowerCase() !== String(nsh.status || '').toLowerCase();
  });
}

function restoreLockedMoneyFields(prev, item, actorRole, actorId) {
  if (!prev || !item || typeof prev !== 'object' || typeof item !== 'object') return false;
  const normRole = String(actorRole || '').toLowerCase().trim();
  if (normRole === 'admin') return false;

  const ownerId = String(prev.requesterId || prev.userId || prev.repId || '');
  const prevStatus = String(prev.status || '').toLowerCase();
  const isOwner = Boolean(ownerId && actorId != null && ownerId === String(actorId));
  const shouldLock = hasFirstDecision(prev) || !isPendingOrDraftStatus(prevStatus) || !isOwner;

  if (!shouldLock) return false;

  const shareStatusChanged = didShareDecisionChange(prev, item);

  for (const field of MONEY_FIELDS) {
    if (field === 'shares') {
      if (!('shares' in prev)) {
        delete item.shares;
        continue;
      }
      if (shareStatusChanged && Array.isArray(prev.shares) && Array.isArray(item.shares) && prev.shares.length === item.shares.length) {
        item.shares = prev.shares.map((psh, idx) => {
          const nsh = item.shares[idx];
          if (!psh || typeof psh !== 'object' || !nsh || typeof nsh !== 'object') return psh;
          const lockedShare = { ...nsh };
          for (const sk of SHARE_MONEY_FIELDS) {
            if (sk in psh) lockedShare[sk] = psh[sk];
            else delete lockedShare[sk];
          }
          return lockedShare;
        });
      } else {
        item.shares = Array.isArray(prev.shares)
          ? prev.shares.map((sh) => (sh && typeof sh === 'object' ? { ...sh } : sh))
          : prev.shares;
      }
      continue;
    }

    if (field in prev) {
      item[field] = prev[field];
    } else if (field in item) {
      delete item[field];
    }
  }

  return true;
}

module.exports = {
  MONEY_FIELDS,
  hasFirstDecision,
  isPendingOrDraftStatus,
  didShareDecisionChange,
  restoreLockedMoneyFields
};
