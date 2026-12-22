'use strict';

/**
 * A visit date has to be a day that exists.
 *
 * The previous check was a regex plus Date.parse, and both are lenient: Date.parse
 * rolls 2026-02-31 over to 3 March, so the value reached Postgres and came back as a
 * 500. Year 0000 is also accepted by Date.parse and rejected by Postgres, which has no
 * year zero. This accepts only a real calendar day in the Gregorian calendar Postgres
 * stores.
 */
function isRealCalendarDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value == null ? '' : value).trim());
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  // Postgres DATE has no year 0, and no month or day outside these ranges.
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return probe.getUTCFullYear() === year
    && probe.getUTCMonth() === month - 1
    && probe.getUTCDate() === day;
}

module.exports = { isRealCalendarDate };
