/**
 * @file dashboard-core.js
 * @description Dashboard translations, data getters, charts setup, campaign banner.
 * Extracted verbatim from dashboard.js; loaded before dashboard.js.
 */

const dashboardTranslations = {
  en: {
    welcome_back: "Welcome back",
    target_progress: "Target Progress",
    total_doctors: "Total Doctors",
    visits_month: "Visits This Month",
    target_achievement: "Target Achievement",
    active_planned: "Active Planned",
    todays_plan: "Planned Doctors & Hospitals",
    plan_expiry_note: "Auto-expires after 7 days if not executed",
    am_hospitals: "AM Planned Hospitals",
    pm_doctors: "PM Planned Doctors",
    pharm_planned: "Planned Pharmacies",
    filter_today: "Today",
    filter_tomorrow: "Tomorrow",
    filter_upcoming: "Upcoming",
    filter_all_planned: "All Planned",
    specific_date: "Specific Date",
    convert_to_actual: "Convert to Actual",
    no_planned_visits: "No active planned visits for this period.",
    recent_visits: "Recent Completed Visits",
    view_all_visits: "View All Visits",
    target_doctor: "Target / Doctor",
    date_time: "Date & Time",
    entry_type: "Entry Type",
    status: "Status",
    completed: "Completed",
    direct_actual: "Direct Actual",
    from_plan: "From Plan",
    quick_actions: "Quick Actions",
    new_visit: "New Visit",
    log_activity: "Log Activity",
    request_leave: "Request Leave",
    reports: "Reports",
    overall_coverage: "Overall Coverage",
    coverage_rule: "Class A: 4 visits/quarter | Class B: 3 visits/quarter",
    sales_achievement: "Sales Achievement (YTD)",
    visits_achievement: "Visits Achievement",
    visits_target: "Monthly Visits Target",
    visit_type: "Visit Type",
    single_visit: "Single",
    double_visit: "Double",
    accompanied_by: "Accompanied By (Select Companion(s))",
    visit_day: "Visit Day",
    visit_time: "Visit Time (HH:MM)",
    insertion_date: "Insertion Date",
    insertion_time: "Insertion Time",
    products_discussed: "Products Discussed",
    visit_feedback: "Visit Feedback",
    confirm_actual_visit: "Confirm Actual Visit",
    cancel: "Cancel",

    // District Manager
    team_stats: "Team Stats Overview",
    total_reps: "Total Reps",
    team_visits: "Team Visits",
    avg_coverage: "Avg Coverage",
    pending_leaves: "Pending Leaves",
    pending_actions: "Pending Actions",
    leave_requests: "Leave requests to approve",
    plans_review: "Plans to review",
    team_performance: "Team Performance",
    rep_name: "Rep Name",
    achievement: "Achievement",
    team_field_plan: "Today's & Weekly Team Field Plan",
    team_field_plan_desc:
      "Scheduled planned visits by your medical reps in the field",
    join_double_visit: "Join Double Visit",
    no_team_planned:
      "No planned visits scheduled by your reps for this period.",

    // Line Manager
    line_overview: "Line Overview & Team Structure",
    total_dms: "District Managers (DMs)",
    total_line_reps: "Total Reps in Line",
    line_visits: "Line Visits (This Month)",
    dm_name: "District Manager (DM)",
    reps_under_dm: "Assigned Reps",
    line_sales: "Line Monthly Sales",

    // Business Unit Head
    bu_overview: "Business Unit Overview & Full Team Hierarchy",
    total_lines: "Product Lines",
    total_lms: "Line Managers (LMs)",
    total_bu_dms: "District Managers (DMs)",
    total_bu_reps: "Field Medical Reps",
    line_name: "Product Line",
    assigned_lm: "Line Manager (LM)",
    dms_in_line: "District Managers",
    reps_in_line: "Medical Reps",
    bu_sales: "BU Aggregated Sales",

    // HR
    hr_overview: "Personnel & Announcements Portal",
    total_employees: "Total Employees",
    published_announcements: "Announcements",
    departments: "Departments",

    // Admin
    system_overview: "System Administration Overview",
    total_users: "Total Users",
    total_areas: "Total Areas",
    product_lines: "Product Lines",
    monthly_sales: "Monthly Sales",
    quick_links: "Quick Management Links",
    manage_users: "Manage Users",
    manage_areas: "Manage Areas",
    upload_sales: "Upload Sales",
    manage_products: "Manage Products",
    recent_activity: "Recent System Activity",
  },
};

if (window.translations) {
  window.translations.en = {
    ...window.translations.en,
    ...dashboardTranslations.en,
  };
} else {
  window.translations = dashboardTranslations;
}

// Dashboard expiry follows the Cairo calendar (_dashNow), not device time.
var isPlannedVisitExpired = function (dateStr) {
  if (!dateStr) return false;
  const expiryDays = (typeof window.getPlannedVisitExpiryDays === "function")
    ? window.getPlannedVisitExpiryDays() : 7;
  const parts = String(dateStr).split("T")[0].split("-").map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return false;
  const plan = new Date(parts[0], parts[1] - 1, parts[2]);
  const cairo = _dashNow();
  const today = new Date(cairo.getFullYear(), cairo.getMonth(), cairo.getDate());
  return (today - plan) / 86400000 > expiryDays;
};

function isPlanVisitAlreadyCompleted(planVisit, allVisits) {
  if (!planVisit) return false;
  if (planVisit.status === "completed") return true;
  if (!Array.isArray(allVisits)) return false;
  return allVisits.some((cv) => {
    if (cv.status !== "completed") return false;
    if (cv.date !== planVisit.date) return false;
    if (cv.id === planVisit.id) return true;
    if (cv.repId && planVisit.repId && cv.repId !== planVisit.repId) return false;
    // doctorId only: a same-named doctor/pharmacy of another rep must not
    // mark this plan completed.
    return Boolean(
      cv.doctorId && planVisit.doctorId && cv.doctorId === planVisit.doctorId,
    );
  });
}

var getDmAccompanimentSchedule = (typeof window !== "undefined" && window.getDmAccompanimentSchedule) || function (dmId) {
  try {
    const raw = localStorage.getItem("pharma_dm_accompaniments");
    if (raw) {
      const data = JSON.parse(raw);
      if (data && data[dmId]) return data[dmId];
    }
  } catch (e) {}
  return {};
};


function _dmSelectedDateKey() {
  const authUser = (window.checkAuth && window.checkAuth()) || window.currentUser || null;
  return "pharma_dm_selected_date_" + ((authUser && authUser.id) || "anon");
}

function getDmSelectedDate() {
  if (window.currentDmSelectedDate) return window.currentDmSelectedDate;
  try {
    const savedDate = localStorage.getItem(_dmSelectedDateKey());
    if (savedDate) return savedDate;
  } catch (e) {}
  const now = _dashNow();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

window.onDmChangeDate = function (newDate) {
  window.currentDmSelectedDate = newDate || null;
  try {
    if (newDate) {
      localStorage.setItem(_dmSelectedDateKey(), newDate);
    } else {
      localStorage.removeItem(_dmSelectedDateKey());
    }
  } catch (e) {}
  window.currentDmConfirmedDate = null;
  window.currentDmConfirmedRepId = null;
  window.currentDmSelectedRepId = "";
  renderDashboard();
};

window.switchDmScheduleTab = function (tab) {
  window.dmScheduleActiveTab = tab;
  renderDashboard();
};

window.dmFollowUpFilter = window.dmFollowUpFilter || "all";
window.switchDmFollowUpFilter = function (filterMode) {
  window.dmFollowUpFilter = filterMode;
  renderDashboard();
};

window.buActiveLineFilter = window.buActiveLineFilter || "all";
window.switchBuLineFilter = function (lineId) {
  window.buActiveLineFilter = lineId;
  renderDashboard();
};

window.lmActiveLineFilter = window.lmActiveLineFilter || "all";
window.switchLmLineFilter = function (lineId) {
  window.lmActiveLineFilter = lineId;
  renderDashboard();
};

window.dmActiveLineFilter = window.dmActiveLineFilter || "all";
window.switchDmLineFilter = function (lineId) {
  window.dmActiveLineFilter = lineId;
  renderDashboard();
};

/**
 * Opens a modal displaying all field representatives assigned to a specific District Manager.
 * Accurately queries live users, roles, manager assignments, and line filters.
 * @param {string} dmId
 */
function _dashUserLineIds(u) {
  if (!u) return [];
  if (Array.isArray(u.lineIds) && u.lineIds.length > 0) return u.lineIds;
  return u.lineId ? [u.lineId] : [];
}

function _dashIsActiveUser(u) {
  return String((u && u.status) || "Active").toLowerCase() !== "inactive";
}

// Achievement % or null when there is no target denominator (Reports shows
// an em dash then, never 100% for target 0 + sales). Guards Infinity/NaN.
function _dashAchPct(actual, target) {
  const a = parseFloat(actual) || 0;
  const t = parseFloat(target) || 0;
  if (!(t > 0) || !Number.isFinite(a) || !Number.isFinite(t)) return null;
  const pct = Math.round((a / t) * 100);
  return Number.isFinite(pct) ? pct : null;
}

function _dashAchLabel(actual, target) {
  const pct = _dashAchPct(actual, target);
  return pct === null ? "\u2014" : pct + "%";
}

// One badge scale for LM/BU/PM (colors live in dashboard.css, dark-safe).
function _dashAchBadgeClass(actual, target) {
  const pct = _dashAchPct(actual, target);
  if (pct === null) return "ach-none";
  if (pct >= 100) return "ach-good";
  if (pct >= 80) return "ach-mid";
  return "ach-low";
}

// Marco 2026-12-30: Dashboard calendar is fixed to Africa/Cairo, whatever
// timezone the device is in. Returns a wall-clock Date (local getters read
// as Cairo Y/M/D) for calendar math only; real timestamps keep the instant.
function _dashNow(instant) {
  const src = instant || ((window.getSystemDate && window.getSystemDate()) || new Date());
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
    }).formatToParts(src);
    const get = (type) => Number((parts.find((p) => p.type === type) || {}).value);
    const y = get("year"), m = get("month"), d = get("day");
    if (y && m && d) return new Date(y, m - 1, d, get("hour") % 24, get("minute"), get("second"));
  } catch (e) {}
  return new Date(src.getFullYear(), src.getMonth(), src.getDate());
}

function _dashDateStr(date) {
  const ref = date || _dashNow();
  return ref.getFullYear() + "-" + String(ref.getMonth() + 1).padStart(2, "0") + "-" + String(ref.getDate()).padStart(2, "0");
}

// YTD means January..current month of the current year, nothing later.
function _dashIsYtdMonth(monthStr, now) {
  if (!monthStr || typeof monthStr !== "string") return false;
  const ref = now || _dashNow();
  const cur = ref.getFullYear() + "-" + String(ref.getMonth() + 1).padStart(2, "0");
  return monthStr >= ref.getFullYear() + "-01" && monthStr <= cur;
}

function _dashTodayStr(now) {
  return _dashDateStr(now || _dashNow());
}

function _dashBacklogMinDateStr() {
  const days = (typeof window.getVisitBacklogLimitDays === "function")
    ? window.getVisitBacklogLimitDays() : 2;
  const d = _dashNow();
  d.setDate(d.getDate() - days);
  return _dashDateStr(d);
}

// Marco 2026-12-30: PM own line; several active PMs on one line each see
// only their assigned products (user.productIds). Null = all line products
// (sole PM, none assigned); empty Set = fail closed until Admin assigns.
function _dashPmProductScope(user, allUsers) {
  const assigned = Array.isArray(user && user.productIds) ? user.productIds.filter(Boolean) : [];
  if (assigned.length > 0) return new Set(assigned.map(String));
  const ownRecord = (allUsers || []).find((u) => u && String(u.id) === String(user && user.id));
  const recordAssigned = Array.isArray(ownRecord && ownRecord.productIds)
    ? ownRecord.productIds.filter(Boolean) : [];
  if (recordAssigned.length > 0) return new Set(recordAssigned.map(String));
  const myLineIds = typeof window.getUserLines === "function"
    ? window.getUserLines(user.id).map((l) => String(l.id))
    : _dashUserLineIds(user).map(String);
  if (myLineIds.length === 0) return new Set();
  const peers = (allUsers || []).filter((u) => {
    if (!u || !_dashIsActiveUser(u)) return false;
    const role = window.normalizeRole ? window.normalizeRole(u.role) : String(u.role || "").toLowerCase();
    if (role !== "product_manager" && role !== "pm") return false;
    const uLines = typeof window.getUserLines === "function"
      ? window.getUserLines(u.id).map((l) => String(l.id))
      : _dashUserLineIds(u).map(String);
    return uLines.some((lid) => myLineIds.includes(lid));
  });
  return peers.length > 1 ? new Set() : null;
}

// Marco 2026-12-30: GM sees only the people below him. His Dashboard lines
// come from subordinates (their lines + lines they manage), never from
// lines assigned to the GM record itself.
function _dashSubtreeLines(user, allUsers, allLines) {
  let subs = [];
  if (typeof window.getAllSubordinates === "function") {
    subs = window.getAllSubordinates(user.id) || [];
  } else {
    const visited = new Set([user.id]);
    const queue = [user.id];
    while (queue.length > 0) {
      const mgrId = queue.shift();
      (allUsers || []).forEach((u) => {
        if (u && (u.managerId === mgrId || u.dmId === mgrId) && !visited.has(u.id)) {
          visited.add(u.id);
          queue.push(u.id);
          subs.push(u);
        }
      });
    }
  }
  const subIds = new Set(subs.map((u) => u.id));
  const lineIds = new Set();
  subs.forEach((u) => _dashUserLineIds(u).forEach((lid) => lineIds.add(String(lid))));
  return (allLines || []).filter((l) =>
    lineIds.has(String(l.id)) || (l.lineManagerId && subIds.has(l.lineManagerId)));
}

// A completed visit credits its rep and any joint/double partner (Coverage rule).
function _dashVisitCreditedTo(v, userId) {
  if (!v || !userId) return false;
  if (v.repId === userId) return true;
  if (v.doubleWithUserId === userId) return true;
  return Array.isArray(v.doubleWithUserIds) && v.doubleWithUserIds.includes(userId);
}

function _dashIsPharmacyVisit(v) {
  return Boolean(v) && (v.targetType === "pharmacy" ||
    (v.period || "").toLowerCase() === "pharmacy" ||
    (v.doctorId && String(v.doctorId).startsWith("pharm")));
}

// Validate a stored line filter against the lines this user actually has.
function _dashValidLineFilter(filterValue, userLines) {
  if (!filterValue || filterValue === "all") return "all";
  return (userLines || []).some((l) => l && l.id === filterValue) ? filterValue : "all";
}

window.openDmTeamModal = function (dmId) {
  const authUser = (window.checkAuth && window.checkAuth()) || (window.DEMO_MODE && window.MASTER_DATA && window.MASTER_DATA.currentUser) || null;
  if (!authUser) return;

  const allUsers = getDashboardUsers();

  const dm = allUsers.find((u) => u.id === dmId);
  if (!dm) return;

  // Authorization: Admins, HR, direct/indirect manager (hierarchy), or PM on their assigned lines
  const userRole = window.normalizeRole ? window.normalizeRole(authUser.role) : (authUser.role || "").toLowerCase();
  const isExecutive = ["admin", "hr"].includes(userRole);
  const inSubordinates = typeof window.getAllSubordinates === "function" && window.getAllSubordinates(authUser.id).some((u) => u.id === dmId);
  if (!isExecutive && authUser.id !== dmId && !inSubordinates) {
    const reportsToMe = dm.managerId === authUser.id;
    let isAuthorizedPm = false;
    if (userRole === "product_manager" || userRole === "pm") {
      const dmLines = _dashUserLineIds(dm);
      const userLines = typeof window.getUserLines === "function"
        ? window.getUserLines(authUser.id).map((l) => l.id)
        : _dashUserLineIds(authUser);
      isAuthorizedPm = dmLines.some((lid) => userLines.includes(lid));
    }
    if (!reportsToMe && !isAuthorizedPm) {
      if (typeof showToast === "function") showToast("Unauthorized to view this team.", "error");
      return;
    }
  }

  const allLines =
    (window.store && window.store.productLines
      ? window.store.productLines.getAll()
      : window.MASTER_DATA && window.MASTER_DATA.productLines) || [];

  const allAreas =
    (window.store && window.store.areas
      ? window.store.areas.getAll()
      : window.MASTER_DATA && window.MASTER_DATA.areas) || [];

  const activeLmLine = window.lmActiveLineFilter || "all";

  const reps = allUsers.filter((r) => {
    const role = (r.role || "").toLowerCase();
    const isRep = role === "medical_rep" || role === "rep";
    if (!isRep) return false;
    if (r.managerId !== dm.id && r.dmId !== dm.id) return false;
    if (activeLmLine !== "all") {
      const rLines = _dashUserLineIds(r);
      if (!rLines.includes(activeLmLine)) return false;
    }
    return true;
  });

  let overlay = document.getElementById("dmTeamModalOverlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "dmTeamModalOverlay";
    overlay.className = "dm-team-modal-overlay";
    overlay.onclick = function (e) {
      if (e.target === overlay) window.closeDmTeamModal();
    };
    document.body.appendChild(overlay);
  }

  const dmLines = _dashUserLineIds(dm)
    .map((lid) => {
      const l = allLines.find((x) => x.id === lid);
      return l ? l.name : lid;
    })
    .filter(Boolean);

  const dmLineText =
    dmLines.length > 0
      ? dmLines.join(" • ")
      : "No Line Assigned";
  const dmCode = dm.employeeCode || dm.code || "DM";

  const getInitials = (name) => {
    if (!name) return "RP";
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return parts[0].substring(0, 2).toUpperCase();
  };

  const repsCountText = `${reps.length} ${
    reps.length === 1
      ? "Field Rep"
      : "Field Reps"
  }`;

  const repsHtml =
    reps.length > 0
      ? reps
          .map((r) => {
            let areaName = r.area;
            if (!areaName && r.areaId) {
              const a = allAreas.find((x) => x.id === r.areaId);
              if (a) areaName = a.name;
            }
            if (!areaName && r.areaIds && r.areaIds.length > 0) {
              const areaNames = r.areaIds.map((aid) => {
                const a = allAreas.find((x) => x.id === aid);
                return a ? a.name : aid;
              });
              areaName = areaNames.join(", ");
            }
            if (!areaName) areaName = "Unassigned";

            const repCode = window.escapeHtml(r.employeeCode || r.code || "REP");
            const repName = window.escapeHtml(r.name);
            const safeAreaName = window.escapeHtml(areaName);
            const initials = window.escapeHtml(getInitials(r.name));
            const isActive = (r.status || "Active").toLowerCase() === "active";

            return `
              <div class="dm-team-rep-card">
                <div class="dm-team-rep-avatar">${initials}</div>
                <div class="dm-team-rep-info">
                  <div class="dm-team-rep-header">
                    <div class="dm-team-rep-name">${repName}</div>
                    <span class="badge ${isActive ? "bg-success-subtle text-success" : "bg-secondary-subtle text-secondary"} dm-team-rep-badge">
                      ${isActive ? "Active" : "Inactive"}
                    </span>
                  </div>
                  <div class="dm-team-rep-meta">
                    <span class="dm-team-rep-tag">ID: ${repCode}</span>
                    <span class="dm-team-rep-tag"><svg class="header-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg> ${safeAreaName}</span>
                    ${r.phone ? `<span class="dm-team-rep-tag" title="${window.escapeHtml(r.phone)}"><svg class="header-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg> <span dir="ltr">${window.escapeHtml(r.phone)}</span></span>` : ""}
                    ${r.email ? `<span class="dm-team-rep-tag" title="${window.escapeHtml(r.email)}"><svg class="header-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg> ${window.escapeHtml(r.email)}</span>` : ""}
                  </div>
                </div>
              </div>
            `;
          })
          .join("")
      : `
        <div class="dm-team-empty">
          <div class="dm-team-empty-icon"><svg viewBox="0 0 24 24" width="22" height="22" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></div>
          <div class="dm-team-empty-text">No representatives assigned under this manager yet</div>
        </div>
      `;

  overlay.innerHTML = `
    <div class="dm-team-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="dmTeamModalTitle">
      <div class="dm-team-modal-header">
        <div class="dm-team-modal-header-info">
          <h3 class="dm-team-modal-title" id="dmTeamModalTitle">
            <span><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></span>
            <span>${window.escapeHtml(dm.name)}</span>
          </h3>
          <div class="dm-team-modal-subtitle">
            <span>ID: ${window.escapeHtml(dmCode)}</span>
            <span>•</span>
            <span><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"/><circle cx="7" cy="7" r=".5" fill="currentColor"/></svg> ${window.escapeHtml(dmLineText)}</span>
            <span>•</span>
            <span class="dm-team-count-highlight">${window.escapeHtml(repsCountText)}</span>
          </div>
        </div>
        <button type="button" class="dm-team-modal-close" data-dash-action="close-dm-team" aria-label="Close" title="Close">✕</button>
      </div>
      <div class="dm-team-modal-body">
        ${repsHtml}
      </div>
      <div class="dm-team-modal-footer">
        <button type="button" class="btn btn-secondary dm-team-modal-btn" data-dash-action="close-dm-team">
          Close
        </button>
      </div>
    </div>
  `;

  overlay.classList.add("show");
  document.body.style.overflow = "hidden";
};

window.closeDmTeamModal = function () {
  const overlay = document.getElementById("dmTeamModalOverlay");
  if (overlay) {
    overlay.classList.remove("show");
  }
  document.body.style.overflow = "";
};

if (!window._dmTeamModalEscListenerAttached) {
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      const overlay = document.getElementById("dmTeamModalOverlay");
      if (overlay && overlay.classList.contains("show")) {
        window.closeDmTeamModal();
      }
    }
  });
  window._dmTeamModalEscListenerAttached = true;
}

/**
 * Generates the HTML markup for interactive dashboard charts.
 * @param {string} lang
 */
function renderDashboardChartsMarkup() {
  return `
    <div class="dashboard-card dash-analytics-card">
      <div class="dash-analytics-header">
        <div>
          <h3 class="card-title dash-analytics-title">
            <svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg> Interactive Analytics & KPI Trends
          </h3>
          <small class="dash-analytics-subtitle">
            Real-time trends for sales achievement, doctor coverage and category breakdown
          </small>
        </div>
      </div>
      <div class="dash-charts-grid">
        <div class="dash-chart-box">
          <h4 class="dash-chart-title">
            <svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg> Monthly Sales vs Target Trend (${(_dashNow()).getFullYear()})
          </h4>
          <div class="dash-chart-canvas-wrapper">
            <canvas id="dashSalesTrendChart"></canvas>
          </div>
        </div>
        <div class="dash-chart-box text-center">
          <h4 class="dash-chart-title">
            <svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg> Doctor Reach Gauge (This Month)
          </h4>
          <div class="dash-gauge-canvas-wrapper">
            <canvas id="dashCoverageGaugeChart"></canvas>
          </div>
          <div id="dashCoverageGaugeLabel" class="dash-gauge-label"></div>
        </div>
        <div class="dash-chart-box text-center">
          <h4 class="dash-chart-title">
            <svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg> Doctor Classes & Hospitals
          </h4>
          <div class="dash-gauge-canvas-wrapper">
            <canvas id="dashDoctorClassesChart"></canvas>
          </div>
        </div>
      </div>
    </div>
  `;
}

/**
 * Resolves real distributor sales and targets from the central store,
 * synthesizing them into unified sales records for dashboard widgets and charts.
 * Falls back to MASTER_DATA.sales if no real records exist yet.
 */
function getDashboardSalesData() {
  const storeTargets = (window.store && window.store.targets) ? window.store.targets.getAll() : [];
  const storeSales = (window.store && window.store.distributorSales) ? window.store.distributorSales.getAll() : [];
  const allLines = (window.store && window.store.productLines) ? window.store.productLines.getAll() : [];
  const allUsers = (window.store && window.store.users) ? window.store.users.getAll() : [];
  const allAreas = (window.store && window.store.areas) ? window.store.areas.getAll() : [];
  const areaById = new Map(allAreas.filter((a) => a && a.id).map((a) => [a.id, a]));

  // Effective line comes from the product catalogue, never the stored
  // lineId, which can disagree after a product moves lines.
  const productLineById = new Map();
  allLines.forEach((l) => {
    (Array.isArray(l.products) ? l.products : []).forEach((prod) => {
      if (prod && prod.id) productLineById.set(prod.id, l.id);
    });
  });
  const hasCatalogue = productLineById.size > 0;

  if (storeSales.length > 0 || storeTargets.length > 0) {
    const map = {};
    const rowFor = (repId, areaId, productId, month, lineId) => {
      const key = [repId || "", areaId || "", productId || "", month, lineId || ""].join("||");
      if (!map[key]) {
        const rep = repId ? allUsers.find((u) => u.id === repId) : null;
        map[key] = {
          id: "synth_" + key,
          repId: repId || null,
          repName: rep ? rep.name : (repId || "Vacant"),
          areaId: areaId || null,
          productId: productId || null,
          month,
          lineId: lineId || null,
          target: 0,
          actual: 0,
          amount: 0,
        };
      }
      return map[key];
    };

    // 1. Ingest targets. Vacant/unassigned targets (no repId) stay in, keyed
    // by area, so per-line totals match Achievements instead of dropping them.
    storeTargets.forEach((t) => {
      if (!t.month || !t.productId) return;
      if (hasCatalogue && !productLineById.has(t.productId)) return;
      const area = t.areaId ? areaById.get(t.areaId) : null;
      const repId = t.repId || (area ? area.repId : null) || null;
      if (!repId && !t.areaId) return;
      const targetVal = t.target != null
        ? (parseFloat(t.target) || 0)
        : ((parseFloat(t.targetUnits) || 0) * (parseFloat(t.unitPrice) || 0));
      const lineId = productLineById.get(t.productId) || t.lineId || (area && area.lineId) || "";
      rowFor(repId, t.areaId || null, t.productId, t.month, lineId).target += targetVal;
    });

    // 2. Ingest distributor actual sales. Unmapped (no productId),
    // unknown-product and zeroedByBulk rows are excluded, like Reports.
    storeSales.forEach((s) => {
      if (!s.productId || s.zeroedByBulk) return;
      if (hasCatalogue && !productLineById.has(s.productId)) return;
      const mKey = s.month || (s.date ? s.date.slice(0, 7) : null);
      if (!mKey) return;
      const area = s.areaId ? areaById.get(s.areaId) : null;
      const repId = s.repId || (area ? area.repId : null) || null;
      if (!repId && !s.areaId) return;
      const val = parseFloat(s.value) || 0;
      const lineId = productLineById.get(s.productId) || s.lineId || (area && area.lineId) || "";
      const row = rowFor(repId, s.areaId || null, s.productId, mKey, lineId);
      row.actual += val;
      row.amount += val;
    });

    const synthesized = Object.values(map);
    if (synthesized.length > 0) return synthesized;
  }

  // Graceful fallback to demo data
  return (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.sales) && window.MASTER_DATA.sales.length > 0)
    ? window.MASTER_DATA.sales
    : (window.REPORTS_DATA && window.REPORTS_DATA.sales) || [];
}

/**
 * Unified central store resolution helpers for Dashboard widgets.
 * Guaranteed Single Source of Truth with seamless MASTER_DATA fallback.
 */
function getDashboardVisits() {
  return (window.store && window.store.visits && typeof window.store.visits.getAll === "function")
    ? window.store.visits.getAll()
    : (window.getVisits() || []);
}

function getDashboardUsers() {
  return (window.store && window.store.users && typeof window.store.users.getAll === "function")
    ? window.store.users.getAll()
    : ((window.MASTER_DATA && window.MASTER_DATA.users) || []);
}

function getDashboardLeaves() {
  return (window.store && window.store.leaves && typeof window.store.leaves.getAll === "function")
    ? window.store.leaves.getAll()
    : ((window.MASTER_DATA && window.MASTER_DATA.leaves) || []);
}

function getDashboardAnnouncements() {
  return (window.store && window.store.announcements && typeof window.store.announcements.getAll === "function")
    ? window.store.announcements.getAll()
    : ((window.MASTER_DATA && window.MASTER_DATA.announcements) || []);
}

function getDashboardDoctors() {
  return (window.store && window.store.doctors && typeof window.store.doctors.getAll === "function")
    ? window.store.doctors.getAll()
    : ((window.MASTER_DATA && window.MASTER_DATA.doctors) || []);
}

function getDashboardHospitals() {
  return (window.store && window.store.hospitals && typeof window.store.hospitals.getAll === "function")
    ? window.store.hospitals.getAll()
    : ((window.MASTER_DATA && window.MASTER_DATA.hospitals) || []);
}

window.getDashboardVisits = getDashboardVisits;
window.getDashboardUsers = getDashboardUsers;
window.getDashboardLeaves = getDashboardLeaves;
window.getDashboardAnnouncements = getDashboardAnnouncements;
window.getDashboardDoctors = getDashboardDoctors;
window.getDashboardHospitals = getDashboardHospitals;

/**
 * Initializes and updates Chart.js charts on the active dashboard.
 * @param {Object} user 
 */
function initDashboardCharts(user) {
  if (typeof window.renderSalesTargetTrendChart !== "function") return;

  const currentUserId = user?.id || "";
  if (!currentUserId) return;
  const role = window.normalizeRole ? window.normalizeRole(user?.role) : (user?.role || "").toLowerCase();
  const allSales = getDashboardSalesData();
  const allUsers = getDashboardUsers();
  const allDoctors = getDashboardDoctors();
  const allHospitals = getDashboardHospitals();
  const allVisits = getDashboardVisits();
  const allAreas = (window.store && window.store.areas && window.store.areas.getAll()) || (window.MASTER_DATA && window.MASTER_DATA.areas) || [];
  const areaById = new Map(allAreas.filter((a) => a && a.id).map((a) => [a.id, a]));
  const now = _dashNow();
  const todayStr = _dashTodayStr(now);
  const currentYear = String(now.getFullYear());
  const allLines = (window.store && window.store.productLines && window.store.productLines.getAll()) || (window.MASTER_DATA && window.MASTER_DATA.productLines) || [];
  const userLines = (role === "general_manager" || role === "gm")
    ? _dashSubtreeLines(user, allUsers, allLines)
    : (typeof window.getUserLines === "function" ? window.getUserLines(currentUserId) : []);
  const userLineIds = userLines.map((l) => l.id);

  // Scope: only Admin is company-wide. Unknown roles and a missing PM team
  // helper fail closed (empty), never fall through to company totals.
  let scopedRepIds = [];
  let isAdminScope = false;
  if (role === "admin") {
    isAdminScope = true;
    scopedRepIds = null;
  } else if (role === "medical_rep" || role === "rep") {
    scopedRepIds = [currentUserId];
  } else if (["district_manager", "dm", "line_manager", "lm", "business_unit", "bu", "general_manager", "gm"].includes(role)) {
    if (typeof window.getAllSubordinates === "function") {
      scopedRepIds = window.getAllSubordinates(currentUserId)
        .filter((u) => (window.isRepRole ? window.isRepRole(u) : (u.role === "medical_rep" || u.role === "rep")))
        .map((u) => u.id);
    } else {
      const frontier = [currentUserId];
      const visited = new Set(frontier);
      const reps = [];
      while (frontier.length > 0) {
        const mgrId = frontier.shift();
        allUsers.forEach((u) => {
          if (u && (u.managerId === mgrId || u.dmId === mgrId) && !visited.has(u.id)) {
            visited.add(u.id);
            frontier.push(u.id);
            if (window.isRepRole ? window.isRepRole(u) : (u.role === "medical_rep" || u.role === "rep")) reps.push(u.id);
          }
        });
      }
      scopedRepIds = reps;
    }
  } else if (role === "product_manager" || role === "pm") {
    if (typeof window.getScopedTeamForLine === "function") {
      scopedRepIds = window.getScopedTeamForLine(user).reps.map((u) => u.id);
    } else {
      scopedRepIds = null; // missing helper: fail closed below
    }
  }
  const scopeFailClosed = (!isAdminScope && scopedRepIds === null) ||
    !["admin", "medical_rep", "rep", "district_manager", "dm", "line_manager", "lm",
      "business_unit", "bu", "general_manager", "gm", "product_manager", "pm"].includes(role);
  const scopedRepSet = scopedRepIds ? new Set(scopedRepIds) : (isAdminScope ? null : new Set());

  // General charts intersect the active line filter; PM is bound to own
  // lines + assigned productIds.
  const lineFilterByRole = {
    district_manager: window.dmActiveLineFilter, dm: window.dmActiveLineFilter,
    line_manager: window.lmActiveLineFilter, lm: window.lmActiveLineFilter,
    business_unit: window.buActiveLineFilter, bu: window.buActiveLineFilter,
    general_manager: window.buActiveLineFilter, gm: window.buActiveLineFilter,
  };
  const activeLineFilter = _dashValidLineFilter(lineFilterByRole[role] || "all", userLines);
  const pmProductIds = (role === "product_manager" || role === "pm")
    ? _dashPmProductScope(user, allUsers) : null;

  const vacantAreaInScope = (area) => {
    if (!area || area.repId) return false;
    if (isAdminScope) return true;
    if (role === "product_manager" || role === "pm") return userLineIds.includes(area.lineId);
    if ((role === "general_manager" || role === "gm") && !userLineIds.includes(area.lineId)) return false;
    const owners = [area.dmId, area.lmId, area.buId, area.managerId, area.districtManagerId].filter(Boolean);
    if (owners.some((id) => id === currentUserId || (scopedRepSet && scopedRepSet.has(id)))) return true;
    // Managers above the DM (LM/BU/GM) own the vacant area through their
    // subtree DMs, who are not in scopedRepSet (reps only).
    if (typeof window.getAllSubordinates === "function" && owners.length > 0) {
      const subIds = new Set(window.getAllSubordinates(currentUserId).map((u) => u.id));
      if (owners.some((id) => subIds.has(id))) return true;
    }
    return false;
  };

  const salesRowInScope = (s) => {
    if (scopeFailClosed) return false;
    if (pmProductIds && !pmProductIds.has(String(s.productId || ""))) return false;
    if ((role === "product_manager" || role === "pm") && !userLineIds.includes(s.lineId)) return false;
    if (activeLineFilter !== "all" && s.lineId !== activeLineFilter) return false;
    if (isAdminScope) return true;
    if (s.repId) return scopedRepSet.has(s.repId);
    // Vacant/unassigned rows roll into line totals for managers/PM/Admin.
    if (role === "medical_rep" || role === "rep") return false;
    if (!s.areaId || s.areaId === "area_unassigned") return role === "product_manager" || role === "pm";
    return vacantAreaInScope(areaById.get(s.areaId));
  };

  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const buildTrend = (rows) => {
    const targets = new Array(12).fill(0);
    const actuals = new Array(12).fill(0);
    let hasData = false;
    rows.forEach((s) => {
      if (!_dashIsYtdMonth(s.month, now)) return;
      const idx = parseInt(s.month.slice(5, 7), 10) - 1;
      if (idx < 0 || idx > 11) return;
      targets[idx] += parseFloat(s.target) || 0;
      actuals[idx] += parseFloat(s.actual) || parseFloat(s.amount) || 0;
      hasData = true;
    });
    // Future months are gaps, not zeros.
    for (let i = now.getMonth() + 1; i < 12; i++) { targets[i] = null; actuals[i] = null; }
    return { labels: monthNames, targets, actuals, noData: !hasData };
  };

  // 1. Sales vs Target Trend: same year as the cards, Jan..current month.
  if (document.getElementById("dashSalesTrendChart")) {
    window.renderSalesTargetTrendChart("dashSalesTrendChart", buildTrend(allSales.filter(salesRowInScope)));
  }

  // 2. Doctor Classes & Hospitals: strict repId; area fallback only for
  // unassigned records in a scoped area on a scoped line.
  const scopedAreaIds = new Set(allAreas
    .filter((a) => (a.repId && scopedRepSet && scopedRepSet.has(a.repId)) || vacantAreaInScope(a))
    .map((a) => a.id));
  const directoryInScope = (d) => {
    if (scopeFailClosed) return false;
    if (isAdminScope) return true;
    if (d.repId) return scopedRepSet.has(d.repId);
    if (!d.areaId || !scopedAreaIds.has(d.areaId)) return false;
    const area = areaById.get(d.areaId);
    const lineId = d.lineId || (area && area.lineId);
    return !lineId || userLineIds.length === 0 || userLineIds.includes(lineId);
  };
  const scopedDoctors = allDoctors.filter(directoryInScope);
  const scopedHospitals = allHospitals.filter(directoryInScope);
  if (document.getElementById("dashDoctorClassesChart")) {
    window.renderDoctorClassesChart(
      "dashDoctorClassesChart",
      scopedDoctors.filter((d) => d.class === "A").length,
      scopedDoctors.filter((d) => d.class === "B").length,
      scopedHospitals.length + scopedDoctors.filter((d) => d.type === "hospital" || d.class === "hospital").length
    );
  }

  // 3. Doctor Reach Gauge (current month, joint partner credited, doctorId
  // only, pharmacy visits never count as a doctor, no future-dated visits).
  const currentMonthStr = todayStr.slice(0, 7);
  const coveredDoctorIds = new Set();
  allVisits.forEach((v) => {
    if (v.status !== "completed" || !v.date || !v.date.startsWith(currentMonthStr) || v.date > todayStr) return;
    if (_dashIsPharmacyVisit(v) || !v.doctorId) return;
    const credited = isAdminScope || (scopedRepSet && (
      scopedRepSet.has(v.repId) ||
      (v.doubleWithUserId && scopedRepSet.has(v.doubleWithUserId)) ||
      (Array.isArray(v.doubleWithUserIds) && v.doubleWithUserIds.some((id) => scopedRepSet.has(id)))
    ));
    if (credited) coveredDoctorIds.add(v.doctorId);
  });
  const totalDocs = scopedDoctors.length;
  const coveredDocs = scopedDoctors.filter((d) => coveredDoctorIds.has(d.id)).length;
  const coveragePct = totalDocs > 0 ? Math.round((coveredDocs / totalDocs) * 100) : 0;
  if (document.getElementById("dashCoverageGaugeChart")) {
    window.renderCoverageGaugeChart("dashCoverageGaugeChart", "dashCoverageGaugeLabel", coveragePct);
  }

  // 4. Per-Line Sales Trend Charts (LM, BU, GM & PM dashboards)
  if (userLines.length > 0 && ["line_manager", "lm", "business_unit", "bu", "general_manager", "gm", "product_manager", "pm"].includes(role)) {
    userLines.forEach(function (line) {
      const canvasId = "dashLineTrend_" + line.id;
      if (!document.getElementById(canvasId)) return;
      const lineRows = allSales.filter((s) => s.lineId === line.id && salesRowInScope(s));
      window.renderSalesTargetTrendChart(canvasId, buildTrend(lineRows));
    });
  }
}
window.initDashboardCharts = initDashboardCharts;

function getActiveCycleCampaignBanner(user, lang) {
  if (!user) return "";
  const role = window.normalizeRole ? window.normalizeRole(user.role) : String(user.role || "").toLowerCase();
  let lines = typeof window.getUserLines === "function" ? window.getUserLines(user.id) : [];
  if (role === "general_manager" || role === "gm") {
    lines = _dashSubtreeLines(user, getDashboardUsers(), lines);
  }
  if (!lines || lines.length === 0) return "";
  const pmScope = (role === "product_manager" || role === "pm")
    ? _dashPmProductScope(user, getDashboardUsers()) : null;

  const focusedLines = lines.filter(
    (l) => l.cycleCampaignFocus && l.cycleCampaignFocus.active && l.cycleCampaignFocus.focusMessage &&
      (!pmScope || !l.cycleCampaignFocus.targetProductId ||
        pmScope.has(String(l.cycleCampaignFocus.targetProductId)))
  );
  if (focusedLines.length === 0) return "";

  return focusedLines
    .map((line) => {
      const focus = line.cycleCampaignFocus;
      let prodName = "";
      if (focus.targetProductId && Array.isArray(line.products)) {
        const prod = line.products.find((p) => p.id === focus.targetProductId);
        if (prod) prodName = prod.name;
      }
      const lineDisplayName = line.name;

      return `
        <div class="cycle-campaign-banner mb-3 shadow-sm">
          <div class="d-flex align-items-start gap-3">
            <div class="cycle-campaign-icon"><svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg></div>
            <div>
              <div class="d-flex align-items-center gap-2 flex-wrap">
                <span class="badge bg-primary fw-bold">${window.escapeHtml(lineDisplayName)}</span>
                <strong class="cycle-campaign-title">Current Cycle Campaign Focus</strong>
                ${prodName ? `<span class="badge bg-success"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg> ${window.escapeHtml(prodName)}</span>` : ""}
              </div>
              <div class="cycle-campaign-msg">
                ${window.escapeHtml(focus.focusMessage)}
              </div>
              ${focus.updatedBy ? `<small class="text-muted cycle-campaign-meta"><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg> Set by: ${window.escapeHtml(focus.updatedBy)}</small>` : ""}
            </div>
          </div>
          <button type="button" class="btn-close opacity-75" data-dash-action="dismiss-banner" title="Dismiss"></button>
        </div>
      `;
    })
    .join("");
}
window.getActiveCycleCampaignBanner = getActiveCycleCampaignBanner;

