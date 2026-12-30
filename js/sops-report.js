function getSafeSystemDate() {
  return (typeof window !== "undefined" && window.getSystemDate && window.getSystemDate()) || new Date();
}

/**
 * @file sops-report.js
 * @description Monthly Record Analysis (SOPs & Field Productivity Report)
 * Calculates rep field productivity according to pharma sales management standards:
 * - Official statutory working days in month (dynamically factoring company weekend policy: Fri-only, Fri-Sat, or Thu-Fri)
 * - Multi-month / Quarterly review capabilities (Q1, Q2, Q3, Q4, custom month selection)
 * - Approved leaves / vacations (excluding statutory rest days)
 * - Approved activities / conferences / medical symposiums attended
 * - Approved office work days
 * - Net Working Days = Working Days - (Vacations + Office Work + Activities)
 * - Period Visits Target = Net Working Days * Daily Target
 * - Actual Completed Visits & Distinct Field Reporting Days
 * - SOPs Compliance % & True Field Daily Velocity (Avg Visits / Day)
 *
 * Gatekeeper & Strict Privacy Controls:
 * - No auto-render on load: Results are displayed ONLY after clicking the Show button.
 * - Territory / Brick column removed for clean presentation with multi-brick reps.
 * - Medical Rep: strictly sees only their own individual record, no peer dropdowns.
 * - Line Manager / District Manager: strictly sees only their direct subordinate reps.
 * - BU Manager / Admin / HR: organization-wide / division view.
 */

(function () {
  'use strict';

  // Available months configuration
  const MONTHS_LIST = [
    { value: '01', num: 1, nameEn: 'January', nameAr: 'يناير' },
    { value: '02', num: 2, nameEn: 'February', nameAr: 'فبراير' },
    { value: '03', num: 3, nameEn: 'March', nameAr: 'مارس' },
    { value: '04', num: 4, nameEn: 'April', nameAr: 'أبريل' },
    { value: '05', num: 5, nameEn: 'May', nameAr: 'مايو' },
    { value: '06', num: 6, nameEn: 'June', nameAr: 'يونيو' },
    { value: '07', num: 7, nameEn: 'July', nameAr: 'يوليو' },
    { value: '08', num: 8, nameEn: 'August', nameAr: 'أغسطس' },
    { value: '09', num: 9, nameEn: 'September', nameAr: 'سبتمبر' },
    { value: '10', num: 10, nameEn: 'October', nameAr: 'أكتوبر' },
    { value: '11', num: 11, nameEn: 'November', nameAr: 'نوفمبر' },
    { value: '12', num: 12, nameEn: 'December', nameAr: 'ديسمبر' }
  ];

  let currentSopsData = [];
  let currentPeriodSummary = null;

  /**
   * Initialize SOPs Report Tab filters and lifecycle
   * Note: Does NOT auto-render data; prompt remains visible until user clicks Show.
   */
  function initSopsReport(user) {
    const effectiveUser = user || (typeof checkAuth === 'function' ? checkAuth() : null);
    populateSopsFilters();
    populateSopsHierarchyFilters(effectiveUser);
  }

  /**
   * Populate Year and Month multi-select dropdowns
   */
  function populateSopsFilters() {
    const container = document.getElementById('sopsMonthCheckboxList');
    const yearSelect = document.getElementById('sopsYearSelect');
    const now = getSafeSystemDate();
    const curMonthVal = String(now.getMonth() + 1).padStart(2, '0');
    const curYear = now.getFullYear();
    const lang = typeof getCurrentLang === 'function' ? getCurrentLang() : 'en';

    if (container && !container.dataset.populated) {
      container.textContent = '';
      MONTHS_LIST.forEach((m) => {
        const label = document.createElement('label');
        label.className = 'multi-select-item';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'sops-month-checkbox';
        cb.value = m.value;
        if (m.value === curMonthVal) cb.checked = true;
        cb.addEventListener('change', window.onSopsMonthCheckboxChange);

        const span = document.createElement('span');
        span.textContent = `${m.num} - ${m.nameEn || m.nameAr}`;

        label.appendChild(cb);
        label.appendChild(span);
        container.appendChild(label);
      });
      container.dataset.populated = 'true';
      updateSopsMonthDropdownLabel();
    }

    if (yearSelect && yearSelect.options.length <= 1) {
      const startY = curYear - 2;
      const endY = curYear + 1;
      for (let y = startY; y <= endY; y++) {
        const opt = document.createElement('option');
        opt.value = y;
        opt.textContent = y;
        if (y === curYear) opt.selected = true;
        yearSelect.appendChild(opt);
      }
    }
  }

  /**
   * Multi-select Month Dropdown handlers
   */
  window.toggleSopsMonthDropdown = function (e) {
    if (e) {
      if (typeof e.stopPropagation === 'function') e.stopPropagation();
      if (typeof e.preventDefault === 'function') e.preventDefault();
    }
    populateSopsFilters();
    const menu = document.getElementById('sopsMonthDropdownMenu');
    if (menu) menu.classList.toggle('show');
  };

  window.closeSopsMonthDropdown = function () {
    const menu = document.getElementById('sopsMonthDropdownMenu');
    if (menu) menu.classList.remove('show');
  };

  window.toggleSelectAllSopsMonths = function (isChecked) {
    document.querySelectorAll('.sops-month-checkbox').forEach((cb) => {
      cb.checked = isChecked;
    });
    updateSopsMonthDropdownLabel();
  };

  window.onSopsMonthCheckboxChange = function () {
    const allBoxes = document.querySelectorAll('.sops-month-checkbox');
    const checkedBoxes = document.querySelectorAll('.sops-month-checkbox:checked');
    const selectAll = document.getElementById('sopsSelectAllMonths');
    if (selectAll) {
      selectAll.checked = (allBoxes.length > 0 && allBoxes.length === checkedBoxes.length);
    }
    updateSopsMonthDropdownLabel();
  };

  /**
   * Quick Quarter selection (Q1, Q2, Q3, Q4, or Current Month)
   */
  window.selectSopsQuarter = function (quarterNum) {
    const quarters = {
      1: ['01', '02', '03'],
      2: ['04', '05', '06'],
      3: ['07', '08', '09'],
      4: ['10', '11', '12']
    };

    let targetMonths = [];
    if (quarterNum === 0) {
      // Current month
      const now = getSafeSystemDate();
      targetMonths = [String(now.getMonth() + 1).padStart(2, '0')];
    } else if (quarters[quarterNum]) {
      targetMonths = quarters[quarterNum];
    }

    document.querySelectorAll('.sops-month-checkbox').forEach((cb) => {
      cb.checked = targetMonths.includes(cb.value);
    });

    const selectAll = document.getElementById('sopsSelectAllMonths');
    if (selectAll) selectAll.checked = false;

    updateSopsMonthDropdownLabel();
  };

  function updateSopsMonthDropdownLabel() {
    const labelEl = document.getElementById('sopsMonthDropdownLabel');
    if (!labelEl) return;
    const allBoxes = document.querySelectorAll('.sops-month-checkbox');
    const checkedBoxes = Array.from(document.querySelectorAll('.sops-month-checkbox:checked'));

    if (checkedBoxes.length === 0) {
      labelEl.textContent = 'No Months Selected';
    } else if (checkedBoxes.length === allBoxes.length && allBoxes.length > 0) {
      labelEl.textContent = 'All Months (Full Year)';
    } else if (checkedBoxes.length <= 2) {
      const names = checkedBoxes.map((cb) => {
        const mObj = MONTHS_LIST.find((m) => m.value === cb.value);
        return mObj ? mObj.nameEn.slice(0, 3) : cb.value;
      });
      labelEl.textContent = names.join(', ');
    } else if (checkedBoxes.length === 3) {
      const vals = checkedBoxes.map((cb) => cb.value).sort().join(',');
      if (vals === '01,02,03') labelEl.textContent = 'Quarter 1 (Jan - Mar)';
      else if (vals === '04,05,06') labelEl.textContent = 'Quarter 2 (Apr - Jun)';
      else if (vals === '07,08,09') labelEl.textContent = 'Quarter 3 (Jul - Sep)';
      else if (vals === '10,11,12') labelEl.textContent = 'Quarter 4 (Oct - Dec)';
      else labelEl.textContent = `${checkedBoxes.length} Months Selected`;
    } else {
      labelEl.textContent = `${checkedBoxes.length} Months Selected`;
    }
  }

  function getSelectedSopsMonths() {
    const checked = document.querySelectorAll('.sops-month-checkbox:checked');
    if (checked.length === 0) {
      const now = getSafeSystemDate();
      return [String(now.getMonth() + 1).padStart(2, '0')];
    }
    return Array.from(checked).map((cb) => cb.value);
  }

  /**
   * Populate and enforce strict hierarchy filters for SOPs report
   */
  function populateSopsHierarchyFilters(user) {
    const currentUser = user || (typeof checkAuth === 'function' ? checkAuth() : null);
    if (!currentUser) return;

    const role = window.normalizeRole ? window.normalizeRole(currentUser.role) : (currentUser.role || '').toLowerCase();
    const isRep = window.isRepRole ? window.isRepRole(currentUser) : (role === 'medical_rep' || role === 'rep');
    const isDM = role === 'district_manager' || role === 'dm';
    const isLM = role === 'line_manager' || role === 'lm';

    const lmContainer = document.getElementById('sopsLmFilterContainer');
    const dmContainer = document.getElementById('sopsDmFilterContainer');
    const repContainer = document.getElementById('sopsRepFilterContainer');

    // Strict Rule: Medical Rep only sees their own individual performance
    if (isRep) {
      if (lmContainer) lmContainer.style.display = 'none';
      if (dmContainer) dmContainer.style.display = 'none';
      if (repContainer) repContainer.style.display = 'none';
      return;
    }

    if (lmContainer) lmContainer.style.display = isLM ? 'none' : 'block';
    if (dmContainer) dmContainer.style.display = isDM ? 'none' : 'block';
    if (repContainer) repContainer.style.display = 'block';

    if (typeof window.populateTabHierarchyFilters === 'function') {
      const selectedLine = typeof window.selectedReportLineId === 'string' ? window.selectedReportLineId : 'all';
      window.populateTabHierarchyFilters('sops', currentUser, selectedLine);
    }
  }

  /**
   * Compute official statutory working days in a single month
   */
  /**
 * Which half of a half-day off is the half that is off: 'am' or 'pm'.
 * A holiday record can say so itself (part / halfDayPart), the company settings can
 * say so once for all of them (halfDayPart), and the second weekend day keeps using
 * its existing mode ('pm_only' is the afternoon off). Everything else follows the
 * app's existing half-day convention, which is the PM half ("Day Off PM").
 */
function getSopsHalfDayOffPart(settings, holiday, isSecondaryDay) {
  const cfg = settings || {};
  // am and pm are the stored values; morning and afternoon are accepted on read from
  // records written before the names were settled, and are never written back.
  const normalize = (value) => {
    const v = String(value || '').trim().toLowerCase();
    if (v === 'am' || v === 'morning' || v === 'first') return 'am';
    if (v === 'pm' || v === 'afternoon' || v === 'second') return 'pm';
    return '';
  };
  if (holiday && typeof holiday === 'object') {
    const fromHoliday = normalize(holiday.part || holiday.halfDayPart || holiday.half);
    if (fromHoliday) return fromHoliday;
  }
  if (isSecondaryDay) {
    const mode = String(cfg.secondaryWeekendMode || '').trim().toLowerCase();
    if (mode === 'pm_only') return 'pm';
    if (mode === 'am_only') return 'am';
  }
  const fromSettings = normalize(cfg.halfDayPart || cfg.halfDayOffPart);
  if (fromSettings) return fromSettings;
  return 'pm';
}

/**
 * What part of a date is not a working day:
 *   'all' - a full rest day: no visit on it counts
 *   'am'  - a half day off, the morning half
 *   'pm'  - a half day off, the afternoon half
 *   null        - a normal working day
 * The target side (computeMonthWorkingDays) subtracts a full day for 'all' and half a
 * day for either half, which is what a half-day holiday costs either way.
 */
function getSopsDayOffPart(dateStr, settings, publicHolidays) {
  const cfg = settings || {};
  const raw = String(dateStr || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const holidays = Array.isArray(publicHolidays) ? publicHolidays : [];
  const holiday = holidays.find((h) => (typeof h === 'string' ? h : h && h.date) === raw);
  const dow = new Date(raw + 'T00:00:00').getDay();
  const secDay = cfg.secondaryWeekendDay || (cfg.isThursdayWeekend ? 'thursday' : 'none');
  const secMode = String(cfg.secondaryWeekendMode || 'full_day').trim().toLowerCase();
  const isSecondary = (secDay === 'saturday' && dow === 6) || (secDay === 'thursday' && dow === 4);

  // A full rest day takes the whole day whatever else is set on it
  if (dow === 5) return 'all';
  if (isSecondary && secMode === 'full_day') return 'all';

  const isHalfHoliday = holiday && typeof holiday === 'object'
    && String(holiday.duration || '').trim().toLowerCase() === 'half';
  if (holiday && !isHalfHoliday) return 'all';
  if (isHalfHoliday) return getSopsHalfDayOffPart(cfg, holiday, isSecondary);
  if (isSecondary) return getSopsHalfDayOffPart(cfg, null, true);
  return null;
}

/**
 * Which half of the day a visit falls in, from its own time. Returns null when the
 * visit carries no time at all, so an undated visit is never thrown away for a
 * half day it cannot be placed in.
 */
function getSopsVisitHalf(visit) {
  if (!visit) return null;
  const rawTime = String(visit.time || visit.insertionTime || '').trim();
  let hour = null;
  const hm = rawTime.match(/^(\d{1,2}):(\d{2})/);
  if (hm) {
    hour = Number(hm[1]);
    const suffix = rawTime.match(/(am|pm)\b/i);
    if (suffix) {
      const isPm = suffix[1].toLowerCase() === 'pm';
      if (hour === 12) hour = isPm ? 12 : 0;
      else if (isPm) hour += 12;
    }
  } else if (visit.createdAt) {
    const created = new Date(visit.createdAt);
    if (!isNaN(created.getTime())) hour = created.getHours();
  }
  if (hour === null || isNaN(hour)) return null;
  return hour < 12 ? 'am' : 'pm';
}

/**
 * Which halves of a date an approved leave closes for a rep. A half-day leave carries its
 * side as am or pm; a full-day leave closes both halves, and two halves on one date close
 * the whole day between them.
 */
function getSopsLeaveClosedHalves(leaves, dateStr) {
  const closed = { am: false, pm: false };
  const raw = String(dateStr || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return closed;
  (Array.isArray(leaves) ? leaves : []).forEach((l) => {
    if (!l) return;
    const start = String(l.startDate || l.endDate || '').slice(0, 10);
    const end = String(l.endDate || l.startDate || '').slice(0, 10);
    if (!start || !end || raw < start || raw > end) return;
    const isHalfDay = l.dayDuration === 'half' || l.durationType === 'half' || l.type === 'half_day' || Number(l.days) === 0.5;
    if (!isHalfDay) {
      // A full-day leave closes the whole date, whatever time a visit on it carries
      closed.am = true;
      closed.pm = true;
      return;
    }
    const side = (typeof window.getLeaveHalfDaySide === 'function')
      ? window.getLeaveHalfDaySide(l)
      : (String(l.halfDaySide || '').toLowerCase() === 'am' ? 'am' : 'pm');
    if (side === 'am') closed.am = true;
    else closed.pm = true;
  });
  return closed;
}

/**
 * Whether a visit was made inside a half of the day that a half-day leave takes off.
 * Marco's rule: the visit does not count, and only the visits in the working half do.
 * Two halves on one date close the whole day.
 */
function isSopsVisitInsideLeave(visit, leaves) {
  const dateStr = String((visit && (visit.date || visit.visitDate)) || '').slice(0, 10);
  const closed = getSopsLeaveClosedHalves(leaves, dateStr);
  if (!closed.am && !closed.pm) return false;
  if (closed.am && closed.pm) return true;
  const visitHalf = getSopsVisitHalf(visit);
  if (!visitHalf) return false;
  return closed[visitHalf] === true;
}

/**
 * Pharmacy visits are not part of the SOPs work calculation (Marco, 2026-12-29).
 * The markers mirror the rest of the app: explicit type/period first, then the
 * legacy pharmacy id prefix on whichever target reference the record carries.
 */
function isSopsPharmacyVisit(visit) {
  if (!visit) return false;
  const targetType = String(visit.targetType || visit.type || '').trim().toLowerCase();
  const period = String(visit.period || '').trim().toLowerCase();
  const visitClass = String(visit.class || '').trim().toLowerCase();
  if (targetType === 'pharmacy' || period === 'pharmacy' || period === 'pharm' || visitClass === 'pharmacy') return true;
  const targetRef = String(visit.doctorId || visit.targetId || visit.pharmacyId || '').trim().toLowerCase();
  return targetRef.startsWith('pharm');
}

/**
 * A visit counts towards SOPs unless it is a pharmacy visit, falls on a full rest
 * day, or falls in the half of the day a half-day holiday takes off.
 */
function isSopsVisitCounted(visit, settings, publicHolidays) {
  if (isSopsPharmacyVisit(visit)) return false;
  const dateStr = String((visit && (visit.date || visit.visitDate)) || '').slice(0, 10);
  const offPart = getSopsDayOffPart(dateStr, settings, publicHolidays);
  if (!offPart) return true;
  if (offPart === 'all') return false;
  const visitHalf = getSopsVisitHalf(visit);
  if (!visitHalf) return true;
  return visitHalf !== offPart;
}

/**
 * Marco, 2026-12-30: a day counts as a work/report day in SOPs only when its
 * evening (PM) clinic visits reach Minimum Evening Visits. Visits on a day
 * below the minimum still count in Actual; only the day itself is not
 * credited. PM-off days (half rest day, half holiday, PM half-day leave) and
 * days with a PM activity/office record are exempt, because no evening
 * clinic quota was owed that day.
 */
function isSopsEveningVisit(visit) {
  const period = String((visit && visit.period) || '').trim().toLowerCase();
  if (period === 'pm' || period === 'evening' || period === 'afternoon') return true;
  if (period === 'am' || period === 'morning') return false;
  return getSopsVisitHalf(visit) === 'pm';
}

function countSopsReportDays(visits, minPmVisits, isPmExemptDate) {
  const min = Number(minPmVisits);
  const list = Array.isArray(visits) ? visits : [];
  const pmByDate = new Map();
  list.forEach((v) => {
    const dateStr = String((v && (v.date || v.visitDate)) || '').slice(0, 10);
    if (!dateStr) return;
    if (!pmByDate.has(dateStr)) pmByDate.set(dateStr, 0);
    if (isSopsEveningVisit(v)) pmByDate.set(dateStr, pmByDate.get(dateStr) + 1);
  });
  let days = 0;
  pmByDate.forEach((pmCount, dateStr) => {
    if (!Number.isFinite(min) || min <= 0 || pmCount >= min
      || (typeof isPmExemptDate === 'function' && isPmExemptDate(dateStr))) days++;
  });
  return days;
}

function normalizeSopsActivityPeriod(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (raw === 'am' || raw === 'morning') return 'am';
  if (raw === 'pm' || raw === 'afternoon' || raw === 'evening') return 'pm';
  return null;
}

function getSopsRecordPeriod(record, explicitPeriod) {
  const explicit = normalizeSopsActivityPeriod(explicitPeriod);
  if (explicit) return explicit;
  if (!record || typeof record !== 'object') return null;
  return normalizeSopsActivityPeriod(
    record.period || record.shift || record.halfDaySide || record.dayPart || record.timePeriod
  );
}

function isSopsHalfRecord(record) {
  if (!record || typeof record !== 'object') return false;
  const duration = String(record.durationType || record.dayDuration || record.duration || '').trim().toLowerCase();
  return duration === 'half' || duration === 'half_day' || duration === '0.5'
    || Number(record.days) === 0.5 || Number(record.weight) === 0.5 || record.isHalfDay === true;
}

function classifySopsActivityType(type, strictObjectTypes) {
  const raw = String(type || '').trim().toLowerCase();
  if (!raw || raw === 'visit') return null;
  if (raw.includes('office') || raw.includes('training') || raw.includes('meeting')) return 'office';
  if (!strictObjectTypes) return 'activity';
  if (raw.includes('conference') || raw.includes('symposium') || raw.includes('activity') || raw.includes('event')) return 'activity';
  return null;
}

/**
 * Weight Daily Activities / Office Work by the half they occupy. One AM or PM
 * record is 0.5, AM + PM is 1, and the same half is never charged twice across
 * activity, office work, an approved service, a leave, or a half-working day.
 */
function computeSopsActivityWeights(userActivities, approvedServices, options) {
  const opts = options || {};
  const monthPrefix = String(opts.monthPrefix || '');
  const effectiveStartStr = String(opts.effectiveStartStr || '');
  const workingDateStrings = opts.workingDateStrings instanceof Set ? opts.workingDateStrings : new Set();
  const halfWorkingDates = opts.halfWorkingDates instanceof Set ? opts.halfWorkingDates : new Set();
  const halfWorkingOffParts = opts.halfWorkingOffParts instanceof Map ? opts.halfWorkingOffParts : new Map();
  const deductedVacationWeights = opts.deductedVacationWeights instanceof Map ? opts.deductedVacationWeights : new Map();
  const leaves = Array.isArray(opts.leaves) ? opts.leaves : [];
  const byDate = new Map();

  const entryFor = (dateStr) => {
    if (!byDate.has(dateStr)) {
      byDate.set(dateStr, { am: null, pm: null, unspecifiedOffice: 0, unspecifiedActivity: 0 });
    }
    return byDate.get(dateStr);
  };
  const setSlot = (entry, period, category) => {
    if (!entry[period] || category === 'office') entry[period] = category;
  };
  const addRecord = (dateStr, category, record, explicitPeriod) => {
    const cleanDate = String(dateStr || '').slice(0, 10);
    if (!category || !cleanDate) return;
    if (monthPrefix && !cleanDate.startsWith(monthPrefix)) return;
    if (effectiveStartStr && cleanDate < effectiveStartStr) return;
    if (!workingDateStrings.has(cleanDate)) return;
    const entry = entryFor(cleanDate);
    const period = getSopsRecordPeriod(record, explicitPeriod);
    if (period) {
      setSlot(entry, period, category);
    } else if (isSopsHalfRecord(record)) {
      if (category === 'office') entry.unspecifiedOffice = Math.max(entry.unspecifiedOffice, 0.5);
      else entry.unspecifiedActivity = Math.max(entry.unspecifiedActivity, 0.5);
    } else {
      setSlot(entry, 'am', category);
      setSlot(entry, 'pm', category);
    }
  };
  const acceptedStatus = (record) => {
    const status = String((record && record.status) || 'approved').trim().toLowerCase();
    return status === 'approved' || status === 'completed' || status === 'logged';
  };

  if (Array.isArray(userActivities)) {
    userActivities.forEach((act) => {
      if (!act || typeof act !== 'object' || !acceptedStatus(act)) return;
      const category = classifySopsActivityType(act.type || act.activityType, false);
      addRecord(act.date || act.activityDate, category, act, null);
    });
  } else if (userActivities && typeof userActivities === 'object') {
    Object.entries(userActivities).forEach(([dateStr, periods]) => {
      if (!periods || typeof periods !== 'object') return;
      Object.entries(periods).forEach(([periodKey, periodValue]) => {
        const records = Array.isArray(periodValue) ? periodValue : [periodValue];
        records.forEach((act) => {
          if (!act || typeof act !== 'object' || !acceptedStatus(act)) return;
          const category = classifySopsActivityType(act.type || act.activityType, true);
          addRecord(dateStr, category, act, periodKey);
        });
      });
    });
  }

  (Array.isArray(approvedServices) ? approvedServices : []).forEach((srv) => {
    if (!srv || typeof srv !== 'object') return;
    addRecord(srv.date || srv.eventDate, 'activity', srv, null);
  });

  let activities = 0;
  let officeWork = 0;
  byDate.forEach((entry, dateStr) => {
    const maxWeight = halfWorkingDates.has(dateStr) ? 0.5 : 1;
    let remaining = Math.max(0, maxWeight - (deductedVacationWeights.get(dateStr) || 0));
    if (remaining <= 0) return;
    const offPart = halfWorkingOffParts.get(dateStr) || null;
    const closed = getSopsLeaveClosedHalves(leaves, dateStr);
    const addWeight = (category, requested) => {
      const weight = Math.min(remaining, requested);
      if (weight <= 0) return;
      if (category === 'office') officeWork += weight;
      else activities += weight;
      remaining -= weight;
    };

    ['am', 'pm'].forEach((period) => {
      if (!entry[period] || closed[period]) return;
      if (maxWeight === 0.5 && offPart && period === offPart) return;
      addWeight(entry[period], 0.5);
    });
    addWeight('office', entry.unspecifiedOffice);
    addWeight('activity', entry.unspecifiedActivity);
  });

  return {
    activities: Math.round(activities * 100) / 100,
    officeWork: Math.round(officeWork * 100) / 100,
  };
}

function computeMonthWorkingDays(year, monthInt) {
    const daysInMonth = new Date(year, monthInt, 0).getDate();
    const companySettings = ((window.store && window.store.companySettings)
      ? window.store.companySettings.get()
      : (window.MASTER_DATA && window.MASTER_DATA.companySettings)) || {};

    const secDay = companySettings.secondaryWeekendDay || (companySettings.isThursdayWeekend ? 'thursday' : 'none');
    const secMode = companySettings.secondaryWeekendMode || 'full_day';

    let publicHolidays = (window.store && window.store.publicHolidays)
      ? window.store.publicHolidays.getAll()
      : (window.MASTER_DATA && window.MASTER_DATA.publicHolidays) || [];
    if (!Array.isArray(publicHolidays) || publicHolidays.length === 0) {
      try {
        const rawHol = localStorage.getItem('pharma_public_holidays');
        if (rawHol) {
          const parsedHol = JSON.parse(rawHol);
          if (Array.isArray(parsedHol)) publicHolidays = parsedHol;
        }
      } catch (_e) {}
    }

    let statutoryWorkingDays = 0;
    let weekendDaysCount = 0;
    let officialHolidaysCount = 0;
    const workingDateStrings = new Set();
    const halfWorkingDates = new Set();
    const halfWorkingOffParts = new Map();

    for (let d = 1; d <= daysInMonth; d++) {
      const cur = new Date(year, monthInt - 1, d);
      const dayOfWeek = cur.getDay(); // 0: Sun, 1: Mon, ..., 4: Thu, 5: Fri, 6: Sat
      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, '0');
      const dayStr = String(cur.getDate()).padStart(2, '0');
      const dateStr = `${y}-${m}-${dayStr}`;

      const isFriday = (dayOfWeek === 5);
      const isSecondary = (secDay === 'saturday' && dayOfWeek === 6) || (secDay === 'thursday' && dayOfWeek === 4);
      const holidayMatch = publicHolidays.find((h) => (typeof h === 'string' ? h : h && h.date) === dateStr);

      if (holidayMatch) {
        officialHolidaysCount++;
        if (typeof holidayMatch === 'object' && holidayMatch.duration === 'half' && !isFriday && !(isSecondary && secMode === 'full_day')) {
          statutoryWorkingDays += 0.5;
          workingDateStrings.add(dateStr);
          halfWorkingDates.add(dateStr);
          halfWorkingOffParts.set(dateStr, getSopsDayOffPart(dateStr, companySettings, publicHolidays));
        } else if (isFriday || (isSecondary && secMode === 'full_day')) {
          weekendDaysCount++;
        }
      } else if (isFriday) {
        weekendDaysCount++;
      } else if (isSecondary) {
        if (secMode === 'full_day') {
          weekendDaysCount++;
        } else {
          weekendDaysCount += 0.5;
          statutoryWorkingDays += 0.5;
          workingDateStrings.add(dateStr);
          halfWorkingDates.add(dateStr);
          halfWorkingOffParts.set(dateStr, getSopsDayOffPart(dateStr, companySettings, publicHolidays));
        }
      } else {
        statutoryWorkingDays += 1;
        workingDateStrings.add(dateStr);
      }
    }

    return {
      daysInMonth,
      statutoryWorkingDays,
      weekendDaysCount,
      officialHolidaysCount,
      workingDateStrings,
      halfWorkingDates,
      halfWorkingOffParts,
      secDay,
      secMode
    };
  }

  /**
   * Build SOPs dataset aggregated across all selected months (Quarter, Semester, Year, or Single Month)
   */
  function buildSopsData(year, selectedMonths) {
    const monthsArr = (Array.isArray(selectedMonths) && selectedMonths.length > 0)
      ? selectedMonths
      : [String(getSafeSystemDate().getMonth() + 1).padStart(2, '0')];

    // Compute calendar stats per month
    const monthCalendars = monthsArr.map((mStr) => {
      const mInt = parseInt(mStr, 10);
      return {
        monthStr: mStr,
        monthInt: mInt,
        ...computeMonthWorkingDays(year, mInt)
      };
    });

    const totalPeriodWorkingDays = monthCalendars.reduce((acc, c) => acc + c.statutoryWorkingDays, 0);
    const totalPeriodCalendarDays = monthCalendars.reduce((acc, c) => acc + c.daysInMonth, 0);
    const secDayPolicy = monthCalendars[0]?.secDay || 'saturday';

    const currentUser = (typeof checkAuth === 'function' ? checkAuth() : null);
    if (!currentUser) {
      return {
        periodInfo: {
          year,
          monthsArr,
          totalPeriodWorkingDays,
          totalPeriodCalendarDays,
          secDayPolicy
        },
        repRows: []
      };
    }

    const role = window.normalizeRole ? window.normalizeRole(currentUser.role) : (currentUser.role || '').toLowerCase();
    const isRep = window.isRepRole ? window.isRepRole(currentUser) : (role === 'medical_rep' || role === 'rep');

    const allLines = (window.store && window.store.productLines ? window.store.productLines.getAll() : null)
      || (window.MASTER_DATA && window.MASTER_DATA.productLines)
      || [];

    // Filter Reps based on Role & Hierarchy Scope (Fail-Closed)
    let targetReps = [];

    if (isRep) {
      targetReps = [currentUser];
    } else {
      const scope = typeof window.getReportHierarchyFilterScope === 'function'
        ? window.getReportHierarchyFilterScope('sops')
        : null;

      if (scope && Array.isArray(scope.allowedReps)) {
        targetReps = scope.allowedReps;
      }

      // Check rep selector filter if manager selected a specific rep
      const repSelect = document.getElementById('sopsRepSelect');
      if (repSelect && repSelect.value && repSelect.value !== 'all') {
        const specificId = repSelect.value;
        targetReps = targetReps.filter((r) => r.id === specificId);
      }
    }

    // Load leaves, activities, services, and visits stores once outside the rep loop
    const companySettings = ((window.store && window.store.companySettings)
      ? window.store.companySettings.get()
      : (window.MASTER_DATA && window.MASTER_DATA.companySettings)) || {};
    const rawCompanyDaily = (companySettings.defaultDailyVisitsTarget !== undefined && companySettings.defaultDailyVisitsTarget !== null && companySettings.defaultDailyVisitsTarget !== '')
      ? Number(companySettings.defaultDailyVisitsTarget)
      : 8.0;
    const companyDefaultDaily = Number.isFinite(rawCompanyDaily) ? rawCompanyDaily : 8.0;

    const allLeaves = (window.store && window.store.leaves ? window.store.leaves.getAll() : (window.MASTER_DATA && window.MASTER_DATA.leaves) || []);
    const allVisits = (window.store && window.store.visits ? window.store.visits.getAll() : window.getVisits() || (window.visitsData || []));
    const allServices = (window.store && window.store.services && typeof window.store.services.getAll === 'function')
      ? window.store.services.getAll()
      : (Array.isArray(window.MASTER_DATA?.services) ? window.MASTER_DATA.services : []);
    const monthPrefixes = monthsArr.map((mStr) => `${year}-${mStr}`);

    const leavesByRep = new Map();
    for (let i = 0; i < allLeaves.length; i++) {
      const l = allLeaves[i];
      if (!l || (l.status || '').toLowerCase() !== 'approved') continue;
      const uid = l.userId || l.repId;
      if (!uid) continue;
      let list = leavesByRep.get(uid);
      if (!list) { list = []; leavesByRep.set(uid, list); }
      list.push(l);
      if (l.repId && l.repId !== l.userId) {
        let list2 = leavesByRep.get(l.repId);
        if (!list2) { list2 = []; leavesByRep.set(l.repId, list2); }
        list2.push(l);
      }
    }

    const servicesByRep = new Map();
    const pushServiceForUid = (uid, srv) => {
      if (!uid) return;
      let list = servicesByRep.get(uid);
      if (!list) { list = []; servicesByRep.set(uid, list); }
      if (!list.includes(srv)) list.push(srv);
    };
    for (let i = 0; i < allServices.length; i++) {
      const srv = allServices[i];
      if (!srv) continue;
      const st = String(srv.status || '').toLowerCase();
      if (srv.isShared && Array.isArray(srv.shares) && srv.shares.length > 0) {
        if (st === 'rejected' || st === 'cancelled' || st === 'canceled') continue;
        srv.shares.forEach((sh) => {
          if (!sh || !sh.repId) return;
          const shSt = String(sh.status || '').toLowerCase();
          if (shSt === 'approved' || shSt === 'completed' || (st === 'approved' && !shSt)) {
            pushServiceForUid(sh.repId, srv);
          }
        });
        continue;
      }
      if (st !== 'approved' && st !== 'completed') continue;
      pushServiceForUid(srv.requesterId || srv.userId || srv.repId, srv);
      if (srv.repId) pushServiceForUid(srv.repId, srv);
    }

    const visitsByRep = new Map();
    for (let i = 0; i < allVisits.length; i++) {
      const v = allVisits[i];
      if (!v || v.isDeleted || v.archived || v.type === 'activity' || v.source === 'activity') continue;
      const vStatus = (v.status || '').toLowerCase();
      if (['cancelled', 'canceled', 'rejected', 'planned', 'pending_approval', 'missed', 'rescheduled'].includes(vStatus)) continue;
      if (vStatus !== 'completed' && vStatus !== 'executed' && !v.isActual && v.source !== 'actual') continue;
      const vDate = v.date || v.visitDate || '';
      if (!monthPrefixes.some((p) => vDate.startsWith(p))) continue;
      const uid = v.repId || v.userId;
      if (!uid) continue;
      let list = visitsByRep.get(uid);
      if (!list) { list = []; visitsByRep.set(uid, list); }
      list.push(v);
    }

    const lineNameById = new Map();
    for (let i = 0; i < allLines.length; i++) {
      if (allLines[i] && allLines[i].id) lineNameById.set(allLines[i].id, allLines[i].name);
    }

    const repRows = targetReps.map((rep) => {
      const resolvedUserLines = typeof window.getUserLines === 'function' ? (window.getUserLines(rep.id) || []) : [];
      const repLineIds = resolvedUserLines.length > 0
        ? resolvedUserLines.map((l) => l.id)
        : (Array.isArray(rep.lineIds) && rep.lineIds.length > 0 ? rep.lineIds : (rep.lineId ? [rep.lineId] : []));
      const activeLineId = (typeof window.selectedReportLineId === 'string' && window.selectedReportLineId && window.selectedReportLineId !== 'all' && repLineIds.includes(window.selectedReportLineId))
        ? window.selectedReportLineId
        : null;
      const lineName = (activeLineId && lineNameById.get(activeLineId))
        || lineNameById.get(rep.lineId)
        || repLineIds.map((id) => lineNameById.get(id)).find(Boolean)
        || rep.division
        || 'Unassigned';

      // Daily Visits Target (Defaults to company settings default or 8.0, with rep individual override)
      const rawRepDaily = (rep.dailyTarget !== undefined && rep.dailyTarget !== null && rep.dailyTarget !== '')
        ? Number(rep.dailyTarget)
        : ((rep.targetPerDay !== undefined && rep.targetPerDay !== null && rep.targetPerDay !== '') ? Number(rep.targetPerDay) : companyDefaultDaily);
      const dailyTarget = Number.isFinite(rawRepDaily) ? rawRepDaily : companyDefaultDaily;
      const userApprovedLeaves = leavesByRep.get(rep.id) || [];
      const userApprovedServices = servicesByRep.get(rep.id) || [];
      const userActivities = (window.store && window.store.activities && typeof window.store.activities.getAllForUser === 'function')
        ? window.store.activities.getAllForUser(rep.id)
        : ((window.MASTER_DATA && window.MASTER_DATA._activitiesByUser && window.MASTER_DATA._activitiesByUser[rep.id])
           || (window.MASTER_DATA && window.MASTER_DATA.activities && window.MASTER_DATA.activities[rep.id])
           || {});

      let totalRepWorkingDays = 0;
      let totalPeriodVacations = 0;
      let totalPeriodActivities = 0;
      let totalPeriodOfficeWork = 0;
      let totalPeriodNetWorkingDays = 0;
      let totalPeriodMonthlyTarget = 0;

      // Calculate parameters month by month, then sum
      const repHireDateStr = rep.hireDate ? String(rep.hireDate).slice(0, 10) : '';
      monthCalendars.forEach((mCal) => {
        const mPrefix = `${year}-${mCal.monthStr}`;
        const mStartStr = `${mPrefix}-01`;
        const mEndStr = `${mPrefix}-${String(mCal.daysInMonth).padStart(2, '0')}`;

        if (repHireDateStr && repHireDateStr > mEndStr) {
          return; // Rep not hired yet in this month
        }
        let monthStatutoryDays = mCal.statutoryWorkingDays;
        const effectiveStartStr = (repHireDateStr && repHireDateStr > mStartStr) ? repHireDateStr : mStartStr;
        if (effectiveStartStr > mStartStr) {
          monthStatutoryDays = 0;
          mCal.workingDateStrings.forEach((dStr) => {
            if (dStr >= effectiveStartStr) {
              monthStatutoryDays += (mCal.halfWorkingDates && mCal.halfWorkingDates.has(dStr)) ? 0.5 : 1;
            }
          });
        }

        // 1. Vacations in month
        let monthVacations = 0;
        const deductedVacationWeights = new Map();
        const repLeaves = userApprovedLeaves.filter((l) => {
          const sStr = String(l.startDate || '').slice(0, 10);
          const eStr = String(l.endDate || l.startDate || '').slice(0, 10);
          return sStr && eStr && sStr <= mEndStr && eStr >= effectiveStartStr;
        });

        repLeaves.forEach((leave) => {
          const sStr = String(leave.startDate || '').slice(0, 10);
          const eStr = String(leave.endDate || leave.startDate || '').slice(0, 10);
          const rawStart = sStr ? new Date(sStr + 'T12:00:00').getTime() : NaN;
          const rawEnd = eStr ? new Date(eStr + 'T12:00:00').getTime() : NaN;
          if (isNaN(rawStart) || isNaN(rawEnd)) return;
          const lStart = new Date(Math.max(rawStart, new Date(effectiveStartStr + 'T12:00:00').getTime()));
          const lEnd = new Date(Math.min(rawEnd, new Date(mEndStr + 'T12:00:00').getTime()));
          const isHalfLeave = leave.durationType === 'half' ||
            leave.dayDuration === 'half' ||
            leave.type === 'half_day' ||
            Number(leave.days) === 0.5;
          const curL = new Date(lStart);
          let iterCount = 0;
          while (curL <= lEnd && iterCount < 62) {
            iterCount++;
            const dayStr = `${curL.getFullYear()}-${String(curL.getMonth() + 1).padStart(2, '0')}-${String(curL.getDate()).padStart(2, '0')}`;
            if (mCal.workingDateStrings.has(dayStr) && dayStr >= effectiveStartStr) {
              const maxWeight = (mCal.halfWorkingDates && mCal.halfWorkingDates.has(dayStr)) ? 0.5 : 1;
              const prevWeight = deductedVacationWeights.get(dayStr) || 0;
              const reqWeight = isHalfLeave ? 0.5 : maxWeight;
              const addWeight = Math.min(maxWeight - prevWeight, reqWeight);
              if (addWeight > 0) {
                deductedVacationWeights.set(dayStr, prevWeight + addWeight);
                monthVacations += addWeight;
              }
            }
            curL.setDate(curL.getDate() + 1);
          }
        });

        // 2. Activities & Office work in month: AM/PM records weigh 0.5 each.
        let monthActivities = 0;
        let monthOffice = 0;
        try {
          const weights = computeSopsActivityWeights(userActivities, userApprovedServices, {
            monthPrefix: mPrefix,
            effectiveStartStr,
            workingDateStrings: mCal.workingDateStrings,
            halfWorkingDates: mCal.halfWorkingDates,
            halfWorkingOffParts: mCal.halfWorkingOffParts,
            deductedVacationWeights,
            leaves: repLeaves,
          });
          monthActivities = weights.activities;
          monthOffice = weights.officeWork;
        } catch (actErr) {
          console.warn('[SOPs Activities Warning]:', actErr);
        }

        // Net working days in this month
        const monthDeductions = monthVacations + monthOffice + monthActivities;
        const monthNetDays = Math.max(0, monthStatutoryDays - monthDeductions);
        const monthTarget = Math.round(monthNetDays * dailyTarget * 10) / 10;

        totalRepWorkingDays += monthStatutoryDays;
        totalPeriodVacations += monthVacations;
        totalPeriodActivities += monthActivities;
        totalPeriodOfficeWork += monthOffice;
        totalPeriodNetWorkingDays += monthNetDays;
        totalPeriodMonthlyTarget += monthTarget;
      });

      // Actual Executed Visits across all selected months
      // A visit on a rest day does not count, and on a half-day holiday only the
      // visits outside the half that is off do
      const sopsSettings = ((window.store && window.store.companySettings)
        ? window.store.companySettings.get()
        : (window.MASTER_DATA && window.MASTER_DATA.companySettings)) || {};
      let sopsHolidays = (window.store && window.store.publicHolidays)
        ? window.store.publicHolidays.getAll()
        : (window.MASTER_DATA && window.MASTER_DATA.publicHolidays) || [];
      if (!Array.isArray(sopsHolidays)) sopsHolidays = [];
      const countedVisits = (visitsByRep.get(rep.id) || []).filter(
        (v) => isSopsVisitCounted(v, sopsSettings, sopsHolidays)
          && !isSopsVisitInsideLeave(v, userApprovedLeaves)
      );
      const minPmRaw = sopsSettings.minPmVisitsPerDay;
      const minPmVisits = (minPmRaw === undefined || minPmRaw === null || minPmRaw === '')
        ? 4 : Number(minPmRaw);
      const pmActivityDates = new Set();
      const notePmActivity = (dateStr, period, record) => {
        const d = String(dateStr || '').slice(0, 10);
        if (!d) return;
        const normalized = normalizeSopsActivityPeriod(period);
        // A full-day activity/office record (no half named) covers the PM too.
        if (normalized === 'pm' || (!normalized && !(record && isSopsHalfRecord(record)))) {
          pmActivityDates.add(d);
        }
      };
      if (Array.isArray(userActivities)) {
        userActivities.forEach((act) => {
          if (act) notePmActivity(act.date || act.activityDate, getSopsRecordPeriod(act, null), act);
        });
      } else if (userActivities && typeof userActivities === 'object') {
        Object.keys(userActivities).forEach((dateStr) => {
          const periods = userActivities[dateStr];
          if (periods && typeof periods === 'object') {
            Object.keys(periods).forEach((periodKey) => notePmActivity(dateStr, periodKey));
          }
        });
      }
      userApprovedServices.forEach((srv) => {
        if (srv) notePmActivity(srv.date || srv.eventDate, getSopsRecordPeriod(srv, null), srv);
      });
      // Actual keeps every counted visit; the evening minimum only decides
      // whether the day itself is credited as a Daily Report Day.
      const actualVisits = countedVisits.length;
      const distinctReportDays = countSopsReportDays(countedVisits, minPmVisits, (dateStr) =>
        getSopsDayOffPart(dateStr, sopsSettings, sopsHolidays) === 'pm'
        || getSopsLeaveClosedHalves(userApprovedLeaves, dateStr).pm
        || pmActivityDates.has(dateStr));

      // SOPs Compliance %
      const sopsPercentage = totalPeriodMonthlyTarget > 0
        ? Math.round((actualVisits / totalPeriodMonthlyTarget) * 10000) / 100
        : 0;

      // Daily Productivity (Avg. Visits / Day)
      const avgVisitsPerDay = distinctReportDays > 0
        ? Math.round((actualVisits / distinctReportDays) * 100) / 100
        : 0;

      return {
        repId: rep.id,
        repName: rep.name,
        repCode: rep.employeeCode || rep.code || 'REP-' + String(rep.id || '').slice(-4),
        lineName,
        workingDays: totalRepWorkingDays,
        daysInMonth: totalPeriodCalendarDays,
        dailyVisitsTarget: dailyTarget,
        vacations: totalPeriodVacations,
        officeWork: totalPeriodOfficeWork,
        activities: totalPeriodActivities,
        netWorkingDays: totalPeriodNetWorkingDays,
        monthlyVisitsTarget: totalPeriodMonthlyTarget,
        actualVisits,
        sopsPercentage,
        dailyReportDays: distinctReportDays,
        avgVisitsPerDay
      };
    });

    return {
      periodInfo: {
        year,
        monthsArr,
        totalPeriodWorkingDays,
        totalPeriodCalendarDays,
        secDayPolicy
      },
      repRows
    };
  }

  /**
   * Render the SOPs Report into DOM (Triggered when user clicks 'Show')
   */
  function renderSopsReport() {
    const currentUser = (typeof checkAuth === 'function' ? checkAuth() : null);
    if (!currentUser || !currentUser.id) return;

    // 1. Hide Prompt Container & Show Results Container
    const promptContainer = document.getElementById('sopsPromptContainer');
    const resultsContainer = document.getElementById('sopsResultsContainer');
    if (promptContainer) promptContainer.style.display = 'none';
    if (resultsContainer) resultsContainer.style.display = 'block';

    const yearSelect = document.getElementById('sopsYearSelect');
    const now = getSafeSystemDate();
    const year = parseInt(yearSelect?.value || now.getFullYear(), 10);
    const selectedMonths = getSelectedSopsMonths();

    const { periodInfo, repRows } = buildSopsData(year, selectedMonths);
    currentSopsData = repRows;
    currentPeriodSummary = periodInfo;

    const tbody = document.getElementById('sopsReportTableBody');
    if (!tbody) return;
    tbody.replaceChildren();

    // Render KPI Summary Cards
    renderSopsKpis(repRows, periodInfo);

    // Format Period Title (e.g. "2026 Q4 (Oct - Dec) SOPs & Coverage")
    const headerBadge = document.getElementById('sopsHeaderMonthBadge');
    if (headerBadge) {
      let periodLabel = `${year} (${selectedMonths.length} Months)`;
      if (selectedMonths.length === 1) {
        const mObj = MONTHS_LIST.find((m) => m.value === selectedMonths[0]);
        periodLabel = `${year}-${selectedMonths[0]} (${mObj?.nameEn || selectedMonths[0]})`;
      } else if (selectedMonths.length === 3) {
        const sorted = selectedMonths.slice().sort().join(',');
        if (sorted === '01,02,03') periodLabel = `${year} Q1 (Jan - Mar)`;
        else if (sorted === '04,05,06') periodLabel = `${year} Q2 (Apr - Jun)`;
        else if (sorted === '07,08,09') periodLabel = `${year} Q3 (Jul - Sep)`;
        else if (sorted === '10,11,12') periodLabel = `${year} Q4 (Oct - Dec)`;
      } else if (selectedMonths.length === 12) {
        periodLabel = `${year} Full Year (Jan - Dec)`;
      }
      headerBadge.textContent = `${periodLabel} SOPs & Coverage`;
    }

    const weekendBadge = document.getElementById('sopsWeekendPolicyBadge');
    if (weekendBadge) {
      const restDayName = periodInfo.secDayPolicy === 'none'
        ? 'Friday Only'
        : (periodInfo.secDayPolicy === 'thursday' ? 'Thursday & Friday' : 'Friday & Saturday');
      weekendBadge.textContent = `${periodInfo.totalPeriodWorkingDays} Working Days (${restDayName})`;
    }

    if (repRows.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="12" class="text-center py-5 text-muted">
            <svg class="mb-2 opacity-50" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect width="18" height="18" x="3" y="4" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
            <div class="fw-semibold">No performance records found for selected criteria.</div>
          </td>
        </tr>
      `;
      return;
    }

    // Render Table Rows using a single DocumentFragment batch (Territory / Brick column REMOVED per user request)
    const frag = document.createDocumentFragment();
    repRows.forEach((r) => {
      const tr = document.createElement('tr');
      tr.className = 'sops-data-row';

      // SOPs % badge styling: >=90% Success, 75-89% Warning, <75% Danger
      let sopsBadgeClass = 'sops-pct-danger';
      if (r.sopsPercentage >= 90) sopsBadgeClass = 'sops-pct-success';
      else if (r.sopsPercentage >= 75) sopsBadgeClass = 'sops-pct-warning';

      tr.innerHTML = `
        <td class="text-start">
          <div class="fw-bold text-primary">${window.escapeHtml(r.repName)}</div>
          <small class="text-muted">${window.escapeHtml(r.repCode)} • ${window.escapeHtml(r.lineName)}</small>
        </td>
        <td class="text-center fw-semibold">${r.workingDays} <small class="text-muted">/ ${r.daysInMonth}</small></td>
        <td class="text-center fw-semibold text-secondary">${r.dailyVisitsTarget.toFixed(1)}</td>
        <td class="text-center ${r.vacations > 0 ? 'fw-bold text-danger' : 'text-muted'}">${r.vacations > 0 ? r.vacations : '—'}</td>
        <td class="text-center ${r.officeWork > 0 ? 'fw-bold text-info' : 'text-muted'}">${r.officeWork > 0 ? r.officeWork : '0'}</td>
        <td class="text-center ${r.activities > 0 ? 'fw-bold text-primary' : 'text-muted'}">${r.activities > 0 ? r.activities : '0'}</td>
        <td class="text-center fw-bold text-dark fs-6">${r.netWorkingDays}</td>
        <td class="text-center fw-bold text-dark fs-6">${r.monthlyVisitsTarget.toFixed(1)}</td>
        <td class="text-center">
          <span class="badge sops-actual-badge" data-action="view-sops-visits" data-rep-id="${window.escapeHtml(r.repId)}" role="button" tabindex="0" title="View actual visits details">
            ${r.actualVisits}
          </span>
        </td>
        <td class="text-center">
          <span class="badge sops-pct-badge ${sopsBadgeClass}">
            ${r.sopsPercentage.toFixed(2)}%
          </span>
        </td>
        <td class="text-center fw-semibold text-dark">${r.dailyReportDays}</td>
        <td class="text-center fw-bold text-primary">${r.avgVisitsPerDay.toFixed(2)}</td>
      `;
      frag.appendChild(tr);
    });

    // If Manager / Multiple Reps, render Team Summary Totals row
    if (repRows.length > 1) {
      const sumTarget = repRows.reduce((acc, cur) => acc + cur.monthlyVisitsTarget, 0);
      const sumActual = repRows.reduce((acc, cur) => acc + cur.actualVisits, 0);
      const avgSop = sumTarget > 0 ? Math.round((sumActual / sumTarget) * 10000) / 100 : 0;
      const sumReportDays = repRows.reduce((acc, cur) => acc + cur.dailyReportDays, 0);
      const avgVelocity = sumReportDays > 0 ? Math.round((sumActual / sumReportDays) * 100) / 100 : 0;

      const totalTr = document.createElement('tr');
      totalTr.className = 'sops-total-row';
      totalTr.innerHTML = `
        <td class="fw-bold text-start ps-3">Team Summary / Grand Total</td>
        <td class="text-center fw-bold">—</td>
        <td class="text-center fw-bold">—</td>
        <td class="text-center fw-bold text-danger">${repRows.reduce((a, b) => a + b.vacations, 0) || '—'}</td>
        <td class="text-center fw-bold">${repRows.reduce((a, b) => a + b.officeWork, 0)}</td>
        <td class="text-center fw-bold text-primary">${repRows.reduce((a, b) => a + b.activities, 0)}</td>
        <td class="text-center fw-bold">—</td>
        <td class="text-center fw-bold">${sumTarget.toFixed(1)}</td>
        <td class="text-center fw-bold text-success fs-6">${sumActual}</td>
        <td class="text-center fw-bold"><span class="badge sops-pct-badge ${avgSop >= 90 ? 'sops-pct-success' : (avgSop >= 75 ? 'sops-pct-warning' : 'sops-pct-danger')}">${avgSop.toFixed(2)}%</span></td>
        <td class="text-center fw-bold">${sumReportDays}</td>
        <td class="text-center fw-bold text-primary fs-6">${avgVelocity.toFixed(2)}</td>
      `;
      frag.appendChild(totalTr);
    }
    tbody.appendChild(frag);

    if (!tbody.dataset.sopsDelegated) {
      tbody.dataset.sopsDelegated = 'true';
      const triggerSopsDrilldown = (target) => {
        const badge = target && target.closest ? target.closest('[data-action="view-sops-visits"]') : null;
        if (!badge) return;
        const repId = badge.dataset.repId;
        if (repId && typeof window.viewSopsRepVisits === 'function') {
          window.viewSopsRepVisits(repId);
        }
      };
      tbody.addEventListener('click', (e) => triggerSopsDrilldown(e.target));
      tbody.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          const badge = e.target && e.target.closest ? e.target.closest('[data-action="view-sops-visits"]') : null;
          if (!badge) return;
          e.preventDefault();
          triggerSopsDrilldown(badge);
        }
      });
    }
  }

  /**
   * Render KPI summary blocks above the table
   */
  function renderSopsKpis(repRows, periodInfo) {
    const kpiWorkingDays = document.getElementById('kpiSopsWorkingDays');
    const kpiNetDays = document.getElementById('kpiSopsNetDays');
    const kpiTarget = document.getElementById('kpiSopsTotalTarget');
    const kpiActual = document.getElementById('kpiSopsTotalActual');
    const kpiSopsPct = document.getElementById('kpiSopsOverallPct');
    const kpiVelocity = document.getElementById('kpiSopsAvgVelocity');

    if (!repRows.length) {
      if (kpiWorkingDays) kpiWorkingDays.textContent = periodInfo.totalPeriodWorkingDays;
      if (kpiNetDays) kpiNetDays.textContent = '0';
      if (kpiTarget) kpiTarget.textContent = '0';
      if (kpiActual) kpiActual.textContent = '0';
      if (kpiSopsPct) kpiSopsPct.textContent = '0%';
      if (kpiVelocity) kpiVelocity.textContent = '0.0';
      return;
    }

    const totalTarget = repRows.reduce((acc, cur) => acc + cur.monthlyVisitsTarget, 0);
    const totalActual = repRows.reduce((acc, cur) => acc + cur.actualVisits, 0);
    const totalReportDays = repRows.reduce((acc, cur) => acc + cur.dailyReportDays, 0);
    const avgNetDays = Math.round((repRows.reduce((acc, cur) => acc + cur.netWorkingDays, 0) / repRows.length) * 10) / 10;
    // No target is not 0% achievement: say there is nothing to compare against
    const overallPct = totalTarget > 0 ? ((totalActual / totalTarget) * 100).toFixed(1) + '%' : '—';
    const overallVelocity = totalReportDays > 0 ? (totalActual / totalReportDays).toFixed(2) : '0.0';

    if (kpiWorkingDays) kpiWorkingDays.textContent = periodInfo.totalPeriodWorkingDays;
    if (kpiNetDays) kpiNetDays.textContent = repRows.length === 1 ? repRows[0].netWorkingDays : avgNetDays;
    // Beside two sums this number is an average, so its label has to say so
    const netDaysLabelEl = kpiNetDays && kpiNetDays.parentElement
      ? kpiNetDays.parentElement.querySelector('.sops-kpi-label')
      : null;
    if (netDaysLabelEl) {
      netDaysLabelEl.textContent = repRows.length === 1 ? 'Net Working Days' : 'Avg Net Days / Rep';
    }
    if (kpiTarget) kpiTarget.textContent = Math.round(totalTarget);
    if (kpiActual) kpiActual.textContent = totalActual;
    if (kpiSopsPct) kpiSopsPct.textContent = overallPct;
    if (kpiVelocity) kpiVelocity.textContent = overallVelocity;
  }

  /**
   * Drill-down: View visits list for clicked rep in Timeline tab
   */
  window.viewSopsRepVisits = function (repId) {
    if (typeof window.switchReportTab === 'function') {
      window.switchReportTab('timeline');
      const timelineLmSelect = document.getElementById('timelineLmSelect');
      const timelineDmSelect = document.getElementById('timelineDmSelect');
      if (timelineLmSelect && !timelineLmSelect.disabled) timelineLmSelect.value = 'all';
      if (timelineDmSelect && !timelineDmSelect.disabled) timelineDmSelect.value = 'all';
      if (typeof window.onReportLmChange === 'function') {
        window.onReportLmChange('timeline');
      } else if (typeof window.onTimelineLineChange === 'function') {
        window.onTimelineLineChange();
      } else if (typeof window.onReportDmChange === 'function') {
        window.onReportDmChange('timeline');
      } else if (typeof window.onTimelineDmChange === 'function') {
        window.onTimelineDmChange();
      }
      const timelineRepSelect = document.getElementById('timelineRepSelect');
      if (timelineRepSelect) {
        if (!Array.from(timelineRepSelect.options).some((o) => o.value === repId)) {
          const matchedRep = currentSopsData.find((r) => r.repId === repId);
          const opt = document.createElement('option');
          opt.value = repId;
          opt.textContent = (matchedRep && matchedRep.repName) || repId;
          timelineRepSelect.appendChild(opt);
        }
        timelineRepSelect.value = repId;
      }

      // Pre-set timeline date range to match SOPs selected period
      const yearSelect = document.getElementById('sopsYearSelect');
      const year = parseInt(yearSelect?.value || getSafeSystemDate().getFullYear(), 10);
      const selectedMonths = getSelectedSopsMonths();
      if (selectedMonths.length > 0) {
        const sortedMonths = selectedMonths.slice().sort();
        const startM = sortedMonths[0];
        const endM = sortedMonths[sortedMonths.length - 1];
        const lastDay = new Date(year, parseInt(endM, 10), 0).getDate();
        const fromInput = document.getElementById('timelineDateFrom');
        const toInput = document.getElementById('timelineDateTo');
        if (fromInput) fromInput.value = `${year}-${startM}-01`;
        if (toInput) toInput.value = `${year}-${endM}-${String(lastDay).padStart(2, '0')}`;
      }

      if (typeof window.renderDailyTimeline === 'function') {
        window.renderDailyTimeline();
      } else if (typeof window.renderTimelineReport === 'function') {
        window.renderTimelineReport();
      }
    }
  };

  /**
   * Export SOPs Report to standard CSV / Excel format
   */
  function exportSopsReport() {
    // Rebuild from current filters so file name and rows always match.
    if (typeof renderSopsReport === 'function') renderSopsReport();
    if (!currentSopsData || !currentSopsData.length) {
      if (typeof showToast === 'function') showToast('No data to export', 'warning');
      return;
    }

    const yearSelect = document.getElementById('sopsYearSelect');
    const now = getSafeSystemDate();
    const year = yearSelect?.value || now.getFullYear();
    const months = getSelectedSopsMonths().join('-');

    const headers = [
      'Employee Name',
      'Employee Code',
      'Division / Line',
      'Working Days',
      'Daily Target',
      'Vacations',
      'Office Work',
      'Activities',
      'Net Working Days',
      'Period Visits Target',
      'Actual Executed Visits',
      'SOPs Compliance %',
      'Daily Report Days',
      'Avg. Visits / Day'
    ];

    const dataRows = currentSopsData.map((r) => [
      r.repName || '',
      r.repCode || '',
      r.lineName || '',
      r.workingDays,
      Number(r.dailyVisitsTarget.toFixed(1)),
      r.vacations,
      r.officeWork,
      r.activities,
      r.netWorkingDays,
      Number(r.monthlyVisitsTarget.toFixed(1)),
      r.actualVisits,
      `${r.sopsPercentage.toFixed(2)}%`,
      r.dailyReportDays,
      Number(r.avgVisitsPerDay.toFixed(2))
    ]);

    const fileName = `PharmaCare_SOPs_Report_${year}_M${months}`;
    if (window.ExportService && typeof window.ExportService.downloadExcelOrCsv === 'function' && typeof window.downloadExcelOrCsv === 'function') {
      window.downloadExcelOrCsv(fileName, 'SOPs Report', dataRows, headers);
      return;
    }

    const escapeCsv = (val) => {
      let s = val === null || val === undefined ? '' : String(val);
      if (/^\s*[=+\-@\t\r]/.test(s)) {
        s = "'" + s;
      }
      return `"${s.replace(/"/g, '""')}"`;
    };

    let csv = '';
    csv += 'PharmaCare - Monthly Record Analysis (SOPs & Field Productivity)\n';
    csv += `Period: ${year} (Months: ${months}) | Statutory Working Days: ${currentPeriodSummary?.totalPeriodWorkingDays || 0}\n\n`;
    csv += headers.map(escapeCsv).join(',') + '\n';
    dataRows.forEach((row) => {
      csv += row.map((cell) => (typeof cell === 'number' ? cell : escapeCsv(cell))).join(',') + '\n';
    });

    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName}.csv`;
    if (document.body && typeof document.body.appendChild === 'function') document.body.appendChild(a);
    a.click();
    if (document.body && typeof document.body.removeChild === 'function') document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Global exposure
  window.initSopsReport = initSopsReport;
  window.renderSopsReport = renderSopsReport;

// A finished visits refresh repaints this report too, not just the visits page.
if (typeof window.onVisitsStoreChanged === "function") {
  window.onVisitsStoreChanged(function () {
    var box = document.getElementById("sopsResultsContainer");
    if (!box || box.style.display === "none") return;
    if (typeof window.renderSopsReport === "function") window.renderSopsReport();
  });
}// end visits listener

  window.exportSopsReport = exportSopsReport;
  window.buildSopsData = buildSopsData;
  window.computeMonthWorkingDays = computeMonthWorkingDays;

})();
