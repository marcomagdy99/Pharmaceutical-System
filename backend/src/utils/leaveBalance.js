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

/**
 * The company calendar a leave is counted against: which day is the second weekend
 * day, whether it is a full day or a half day off, and the public holidays.
 */
function normalizeCalendar(calendar) {
  const cfg = calendar || {};
  const company = (cfg.companySettings && typeof cfg.companySettings === 'object') ? cfg.companySettings : {};
  const secondaryDay = company.secondaryWeekendDay || (company.isThursdayWeekend ? 'thursday' : 'none');
  const secondaryMode = String(company.secondaryWeekendMode || 'full_day').toLowerCase();
  const holidays = Array.isArray(cfg.publicHolidays) ? cfg.publicHolidays : [];
  return { secondaryDay, secondaryMode, holidays };
}

/**
 * Working days between two dates on the company calendar: Friday off, the configured
 * second weekend day off when it is a full day (a pm_only one counts half a working
 * day), and public holidays off, with a half holiday counting half a day.
 * Mirrors countLeaveWorkingDays in js/app.js so the client and the server agree.
 */
function countLeaveWorkingDays(startDate, endDate, calendar) {
  const start = parseIsoUtcDate(startDate);
  const end = parseIsoUtcDate(endDate);
  if (!start || !end || start.getTime() > end.getTime()) return 0;
  const { secondaryDay, secondaryMode, holidays } = normalizeCalendar(calendar);
  const holidayDates = new Set();
  const halfHolidayDates = new Set();
  holidays.forEach((h) => {
    if (!h) return;
    if (typeof h === 'string') {
      holidayDates.add(h.slice(0, 10));
      return;
    }
    const d = String(h.date || '').slice(0, 10);
    if (!d) return;
    holidayDates.add(d);
    if (String(h.duration || '').toLowerCase() === 'half') halfHolidayDates.add(d);
  });

  let count = 0;
  const cur = new Date(start.getTime());
  let guard = 0;
  while (cur.getTime() <= end.getTime() && guard < 366) {
    guard++;
    const dateStr = cur.toISOString().slice(0, 10);
    const dayOfWeek = cur.getUTCDay(); // 0: Sun, ... 4: Thu, 5: Fri, 6: Sat
    const isSecondary = (secondaryDay === 'saturday' && dayOfWeek === 6) || (secondaryDay === 'thursday' && dayOfWeek === 4);
    if (dayOfWeek === 5) {
      // Friday rest day — a half holiday falling on it deducts nothing
    } else if (isSecondary && secondaryMode === 'full_day') {
      // Second rest day, same rule
    } else if (holidayDates.has(dateStr)) {
      if (halfHolidayDates.has(dateStr)) count += 0.5;
    } else if (isSecondary) {
      count += 0.5;
    } else {
      count += 1;
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return count;
}

/**
 * How many of a leave's days fall in a given year, or null when the record carries no
 * usable dates and cannot be placed in any year. A leave wholly inside the year keeps
 * the day count it was approved with; only one that crosses the boundary is measured
 * day by day, so a leave running from December into January is charged to each year
 * for its own days instead of wholly to the year it started in.
 */
function leaveDaysInYear(leave, year, calendar) {
  if (!leave) return null;
  const start = String(leave.startDate || leave.start_date || leave.endDate || leave.end_date || '').slice(0, 10);
  const end = String(leave.endDate || leave.end_date || leave.startDate || leave.start_date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return null;
  const yearStr = String(year || '');
  if (!/^\d{4}$/.test(yearStr)) return null;
  const from = `${yearStr}-01-01`;
  const to = `${yearStr}-12-31`;
  const approved = Number(leave.days);
  const approvedDays = Number.isFinite(approved) && approved > 0 ? approved : null;
  if (start >= from && end <= to) {
    if (approvedDays === null) return 1;
    // Marco, 2026-12-30: a holiday declared retroactively on an approved
    // leave refunds the balance. Only the holiday overlap is refunded, so a
    // legacy approved count is otherwise left exactly as approved.
    const isHalf = leave.isHalfDay === true || String(leave.dayDuration || '').toLowerCase() === 'half';
    const { secondaryDay, secondaryMode, holidays } = normalizeCalendar(calendar);
    let refund = 0;
    for (const h of holidays) {
      const d = typeof h === 'string' ? h.slice(0, 10) : String((h && h.date) || '').slice(0, 10);
      if (!d || d < start || d > end) continue;
      const dow = parseIsoUtcDate(d).getUTCDay();
      const isSecondary = (secondaryDay === 'saturday' && dow === 6) || (secondaryDay === 'thursday' && dow === 4);
      const base = (dow === 5 || (isSecondary && secondaryMode === 'full_day')) ? 0 : isSecondary ? 0.5 : 1;
      const holidayValue = (h && typeof h === 'object' && String(h.duration || '').toLowerCase() === 'half') ? 0.5 : 0;
      refund += isHalf ? (holidayValue === 0 && base > 0 ? 0.5 : 0) : Math.max(0, base - holidayValue);
    }
    return Math.max(0, approvedDays - refund);
  }
  const spanStart = start > from ? start : from;
  const spanEnd = end < to ? end : to;
  if (spanStart > spanEnd) return 0;
  const counted = countLeaveWorkingDays(spanStart, spanEnd, calendar);
  return approvedDays !== null ? Math.min(counted, approvedDays) : counted;
}

function computeLeaveBalance(entitlements, approvedLeaves, year, calendar) {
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
    const approvedDays = Number(lv.days);
    if (!Number.isFinite(approvedDays) || approvedDays <= 0) continue;
    let days = approvedDays;
    if (targetYear) {
      // Charge the year for the days that fall in it, so a leave that spans New Year
      // is not charged wholly to the year it started in
      const inYear = leaveDaysInYear(lv, targetYear, calendar);
      days = inYear === null ? approvedDays : inYear;
      if (!days) continue;
    }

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
  computeLeaveBalance,
  countLeaveWorkingDays,
  leaveDaysInYear,
  resolveLeaveDecisionStage
};
