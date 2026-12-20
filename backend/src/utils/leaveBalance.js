'use strict';

function parseIsoUtcDate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return dt;
}

function computeLeaveDays(startDate, endDate, dayDuration = 'full', weekendDays = [0, 6]) {
  const start = parseIsoUtcDate(startDate);
  const end = parseIsoUtcDate(endDate);
  if (!start || !end || start.getTime() > end.getTime()) return 0;

  if (String(dayDuration || 'full').toLowerCase() === 'half' && start.getTime() === end.getTime()) {
    return 0.5;
  }

  const weekendSet = new Set(Array.isArray(weekendDays) ? weekendDays.map(Number) : [0, 6]);
  let count = 0;
  const cur = new Date(start.getTime());
  while (cur.getTime() <= end.getTime()) {
    if (!weekendSet.has(cur.getUTCDay())) {
      count += 1;
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return count;
}

function computeLeaveBalance(entitlements, approvedLeaves, year) {
  const base = entitlements && typeof entitlements === 'object' ? entitlements : {};
  const list = Array.isArray(approvedLeaves) ? approvedLeaves : [];
  const targetYear = year != null ? String(year) : null;

  const result = {};
  for (const [key, rawVal] of Object.entries(base)) {
    const num = Number(rawVal);
    result[key] = Number.isFinite(num) ? num : 0;
  }

  for (const lv of list) {
    if (!lv || typeof lv !== 'object') continue;
    if (lv.status !== undefined && lv.status !== null && String(lv.status).toLowerCase() !== 'approved') {
      continue;
    }
    const rawDate = lv.startDate || lv.start_date || null;
    if (targetYear && rawDate) {
      const lvYear = rawDate instanceof Date
        ? String(rawDate.getUTCFullYear())
        : String(rawDate).slice(0, 4);
      if (lvYear && lvYear !== targetYear) continue;
    }
    const days = Number(lv.days);
    if (!Number.isFinite(days) || days <= 0) continue;

    const rawType = String(lv.type || 'annual').toLowerCase();
    let bucketKey = rawType;
    if (!(bucketKey in result)) {
      if ((rawType === 'casual' || rawType === 'emergency') && 'emergency' in result) {
        bucketKey = 'emergency';
      } else if ((rawType === 'casual' || rawType === 'emergency') && 'casual' in result) {
        bucketKey = 'casual';
      }
    }
    if (bucketKey in result) {
      result[bucketKey] = Math.round((result[bucketKey] - days) * 100) / 100;
    }
  }

  return result;
}

function resolveLeaveDecisionStage(approvals, actorRole) {
  const app = approvals && typeof approvals === 'object' ? approvals : {};
  const role = String(actorRole || '').toLowerCase().trim();
  const isDone = (k) => !app[k] || app[k].status === 'approved' || app[k].status === 'skipped';

  let stageKey = null;
  if (role === 'district_manager' && app.dm?.status === 'pending') {
    stageKey = 'dm';
  } else if (role === 'line_manager' && app.lm?.status === 'pending' && isDone('dm')) {
    stageKey = 'lm';
  } else if (role === 'business_unit' && app.bu?.status === 'pending' && isDone('dm') && isDone('lm')) {
    stageKey = 'bu';
  } else if (role === 'hr' && app.hr?.status === 'pending' && isDone('dm') && isDone('lm') && isDone('bu') && isDone('admin')) {
    stageKey = 'hr';
  } else if (role === 'admin') {
    if (app.admin?.status === 'pending') {
      stageKey = 'admin';
    } else if (app.hr?.status === 'pending' && isDone('dm') && isDone('lm') && isDone('bu') && isDone('admin')) {
      stageKey = 'hr';
    } else {
      const firstPending = ['dm', 'lm', 'bu', 'admin', 'hr'].find((k) => app[k]?.status === 'pending');
      if (firstPending) stageKey = firstPending;
    }
  }

  if (!stageKey) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid state transition: previous approval step pending or stage not applicable.'
    };
  }
  return { ok: true, stageKey };
}

module.exports = {
  computeLeaveDays,
  computeLeaveBalance,
  resolveLeaveDecisionStage
};
