'use strict';

// Marco, 2026-12-30: an unexecuted planned visit past Planned Visits
// Auto-Expiry is deleted permanently, not hidden and not marked Missed.
// Only status 'planned' (an approved plan) expires this way: a plan still
// Pending Approval stays approvable however old it is (Marco, 2026-12-30),
// and rejected/missed/completed records are history and stay.

function cairoTodayStr(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(now);
}

function isExpiredPlannedVisit(visit, expiryDays, todayStr) {
  if (!visit || String(visit.status || '').toLowerCase() !== 'planned') return false;
  const dateStr = String(visit.date || visit.visit_date || visit.visitDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const days = Number.isFinite(Number(expiryDays)) ? Math.max(1, Number(expiryDays)) : 7;
  const today = todayStr || cairoTodayStr();
  const diffDays = (Date.parse(today + 'T12:00:00Z') - Date.parse(dateStr + 'T12:00:00Z')) / 86400000;
  return diffDays > days;
}

async function purgeExpiredPlannedVisits(queryFn, expiryDays, todayStr) {
  const days = Number.isFinite(Number(expiryDays)) ? Math.max(1, Number(expiryDays)) : 7;
  const today = todayStr || cairoTodayStr();
  const res = await queryFn(
    `DELETE FROM visits WHERE status = 'planned' AND visit_date < ($1::date - $2::int)`,
    [today, days]
  );
  return res && typeof res.rowCount === 'number' ? res.rowCount : 0;
}

module.exports = { cairoTodayStr, isExpiredPlannedVisit, purgeExpiredPlannedVisits };
