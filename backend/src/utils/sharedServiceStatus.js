'use strict';

const PENDING_ORDER = [
  'pending',
  'pending_dm',
  'pending_lm',
  'pending_bu',
  'pending_pm',
  'pending_hr',
  'pending_admin',
  'pending_shared'
];

function isPendingShareStatus(st) {
  return st === 'pending' || st.startsWith('pending_');
}

function deriveSharedServiceStatus(shares) {
  const list = Array.isArray(shares) ? shares.filter((sh) => sh && typeof sh === 'object') : [];
  if (list.length === 0) return 'rejected';

  const pendingStatuses = [];
  let hasApproved = false;

  for (const sh of list) {
    const st = String(sh.status || '').trim().toLowerCase();
    if (isPendingShareStatus(st)) {
      pendingStatuses.push(st === 'pending' ? 'pending_dm' : st);
    } else if (st === 'approved' || st === 'accepted') {
      hasApproved = true;
    }
  }

  if (pendingStatuses.length > 0) {
    let best = pendingStatuses[0];
    let bestRank = PENDING_ORDER.indexOf(best);
    if (bestRank === -1) bestRank = PENDING_ORDER.length;
    for (let i = 1; i < pendingStatuses.length; i++) {
      const cand = pendingStatuses[i];
      let rank = PENDING_ORDER.indexOf(cand);
      if (rank === -1) rank = PENDING_ORDER.length;
      if (rank < bestRank) {
        best = cand;
        bestRank = rank;
      }
    }
    return best;
  }

  if (hasApproved) {
    return 'approved';
  }
  return 'rejected';
}

function deriveSharedServiceNextApprover(shares, derivedStatus) {
  const st = String(derivedStatus || '').trim().toLowerCase();
  if (!isPendingShareStatus(st)) return null;
  const list = Array.isArray(shares) ? shares.filter((sh) => sh && typeof sh === 'object') : [];
  const matching = list.find((sh) => {
    const shSt = String(sh.status || '').trim().toLowerCase();
    return shSt === st || (st === 'pending_dm' && shSt === 'pending');
  }) || list.find((sh) => isPendingShareStatus(String(sh.status || '').trim().toLowerCase()));
  if (!matching) return null;
  if (matching.nextApproverId || matching.next_approver_id) {
    return matching.nextApproverId || matching.next_approver_id;
  }
  if (st === 'pending_dm') return matching.dmId || matching.dm_id || null;
  if (st === 'pending_lm') return matching.lmId || matching.lm_id || null;
  return null;
}

function getShareMoneyState(service, share) {
  const parentSt = String((service && service.status) || '').trim().toLowerCase();
  const shareSt = String((share && share.status) || '').trim().toLowerCase();
  if (
    parentSt === 'rejected' ||
    parentSt === 'cancelled' ||
    parentSt === 'canceled' ||
    shareSt === 'rejected' ||
    shareSt === 'cancelled' ||
    shareSt === 'canceled'
  ) {
    return 'excluded';
  }
  if (shareSt === 'approved' || shareSt === 'accepted') {
    return 'approved';
  }
  return 'pending';
}

module.exports = {
  PENDING_ORDER,
  deriveSharedServiceStatus,
  deriveSharedServiceNextApprover,
  getShareMoneyState
};
