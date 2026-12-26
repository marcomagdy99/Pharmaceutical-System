/**
 * @file leaves-core.js
 * @description Leaves translations, overlap/balance helpers, formatting.
 * Extracted verbatim from leaves.js; loaded before leaves.js.
 */

function _leaveUserLineIds(u) {
  if (!u) return [];
  if (Array.isArray(u.lineIds) && u.lineIds.length > 0) return u.lineIds;
  return u.lineId ? [u.lineId] : [];
}

function resolveLeaveUserName(userId, fallback) {
  if (typeof window !== "undefined" && window.store && window.store.users && userId) {
    if (typeof window.store.users.getById === "function") {
      const u = window.store.users.getById(userId);
      if (u && u.name) return u.name;
    } else if (typeof window.store.users.getAll === "function") {
      const u = window.store.users.getAll().find(x => x && x.id === userId);
      if (u && u.name) return u.name;
    }
  }
  if (typeof window !== "undefined" && window.MASTER_DATA && window.MASTER_DATA.users && userId) {
    const u = window.MASTER_DATA.users.find(x => x && x.id === userId);
    if (u && u.name) return u.name;
  }
  return fallback;
}

function getLeaveApplicantName(leave) {
  if (!leave) return "Employee";
  if (leave.userId) {
    const name = resolveLeaveUserName(leave.userId, null);
    if (name) return name;
  }
  return leave.userName || "Employee";
}

function _getLeavesUsers() {
  if (typeof window !== "undefined" && window.store && window.store.users && typeof window.store.users.getAll === "function") {
    const list = window.store.users.getAll();
    if (Array.isArray(list) && list.length > 0) return list;
  }
  return (typeof window !== "undefined" && window.MASTER_DATA && Array.isArray(window.MASTER_DATA.users))
    ? window.MASTER_DATA.users
    : [];
}

function _getAllLeavesFresh() {
  if (typeof window !== "undefined" && window.store && window.store.leaves && typeof window.store.leaves.getAll === "function") {
    return window.store.leaves.getAll() || [];
  }
  if (typeof window !== "undefined" && window.MASTER_DATA && Array.isArray(window.MASTER_DATA.leaves)) {
    return window.MASTER_DATA.leaves;
  }
  return Array.isArray(demoLeaves) ? demoLeaves : [];
}

function _isActiveLeaveUser(u) {
  if (!u) return false;
  if (u.isActive === false) return false;
  return String(u.status || "Active").trim().toLowerCase() === "active";
}

function _renderLeaveAttachmentHtml(l) {
  const name = l && l.attachmentName ? window.escapeHtml(l.attachmentName) : "";
  const rawUrl = l && l.attachmentUrl ? String(l.attachmentUrl).trim() : "";
  const isSafeUrl = /^(https?:\/\/|data:image\/(jpeg|jpg|png|webp);base64,|data:application\/pdf;base64,)/i.test(rawUrl);
  if (!name && !isSafeUrl) return '<span class="text-muted small">None</span>';
  const label = name || "Attachment";
  const iconSvg = `<svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>`;
  if (isSafeUrl) {
    return `<a href="${window.escapeHtml(rawUrl)}" target="_blank" rel="noopener noreferrer" class="badge bg-primary-subtle text-primary border attachment-badge-tag text-decoration-none" title="Open attachment">${iconSvg} ${label}</a>`;
  }
  return `<span class="badge bg-primary-subtle text-primary border attachment-badge-tag">${iconSvg} ${label}</span>`;
}

// Production & Cloud-synced leaves list (no hardcoded mock leave records)
let demoLeaves = (window.store && window.store.leaves
  ? window.store.leaves.getAll()
  : (window.MASTER_DATA && window.MASTER_DATA.leaves)) || [];

const HR_ARCHIVE_PAGE_SIZE = 50;
let hrArchiveCurrentPage = 1;
let hrArchiveShown = false;

const leaveTranslations = {
  en: {
    pageTitle: "Leaves Management",
    pageSubtitle: "Submit, track multi-level approvals, and manage balances",
    annualLeave: "Annual Leave",
    casualLeave: "Casual Vacation",
    sickLeave: "Sick Leave",
    emergencyLeave: "Emergency Leave",
    compensatoryLeave: "Compensatory Leave",
    funeralLeave: "Funeral Vacation",
    militaryLeave: "Calling for Army",
    unpaidLeave: "Unpaid Leave",
    maternityPaternity: "Maternity/Paternity",
    used: "Used",
    remaining: "Remaining",
    days: "Days",
    submitRequest: "Submit Leave Request",
    leaveType: "Leave Type",
    selectType: "Select Leave Type",
    startDate: "Start Date",
    endDate: "End Date",
    daysCount: "Days Count",
    reason: "Comment",
    leaveComment: "Comment",
    leaveCommentPlaceholder: "Comment...",
    submit: "Submit",
    myHistory: "My Leave History",
    status: "Status",
    pending: "Pending",
    approved: "Approved",
    rejected: "Rejected",
    managerSection: "Manager Approvals Inbox",
    pendingApprovals: "Pending Requests Requiring Decision",
    approve: "Approve",
    reject: "Reject",
    modalRejectLeaveTitle: "Reject Leave Request",
    modalRejectLeaveSubtitle: "You can provide an optional rejection reason or guidance for the employee.",
    modalRejectLeaveReasonLabel: "Rejection Reason / Guidance (Optional):",
    btnConfirmRejectLeave: "Confirm Rejection",
    rejectionReasonLabel: "Reason:",
    noPending: "No pending leave requests.",
    noHistory: "No leave history recorded.",
    hrGovernanceTitle: "HR Governance: Leave Balances & Public Holidays",
    employeeBalanceControl: "Employee Leave Balance Allocation",
    employeeBalanceControlSub:
      "Customize annual, casual, and sick days per employee",
    selectEmployee: "Select Employee",
    chooseEmployee: "Choose an employee...",
    annualDaysLabel: "Annual (Days)",
    casualDaysLabel: "Casual (Days)",
    sickDaysLabel: "Sick (Days)",
    saveEmployeeBalance: "Save Employee Balance",
    declarePublicHoliday: "Declare Official Public Holiday",
    declarePublicHolidaySub: "Company-wide calendar, zero balance deduction",
    holidayDateLabel: "Holiday Date",
    holidayTitleLabel: "Holiday Title",
    addHolidayBtn: "Add Official Public Holiday",
    currentHolidays: "Currently Declared Public Holidays:",
    totalDays: "Total",
    holidayDurationLabel: "Holiday Duration",
    fullDay: "Full Day",
    halfDay: "Half Day",
    allEmployeesLeavesTitle: "All Employees Leave Records",
    allEmployeesLeavesSub:
      "Audit and track leave requests across all company staff",
    companyLeaveArchive: "Company Leave Archive",
    filterByYear: "Year",
    allYears: "All Years",
    filterByMonth: "Month",
    allMonths: "All Months",
    filterByEmployee: "Employee",
    allEmployees: "All Employees",
    filterByType: "Leave Type",
    allTypes: "All Types",
    filterByStatus: "Status",
    allStatuses: "All Statuses",
    searchLeavesPlaceholder: "Search by name, role, reason...",
    employee: "Employee",
    leaveDuration: "Leave Duration",
    noMatchingRecords: "No matching leave records found.",
  },
};

if (window.translations) {
  if (window.translations.en)
    Object.assign(window.translations.en, leaveTranslations.en);
}

let currentUser = (window.requireAuth ? window.requireAuth() : (window.checkAuth && window.checkAuth())) || {};

const getSysLang = () => (window.getCurrentLang && window.getCurrentLang()) || "en";
const getSysToday = () => {
  if (window.getSystemTodayStr) return window.getSystemTodayStr();
  const d = (window.getSystemDate && window.getSystemDate()) || new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/**
 * Which half a half-day leave takes off: 'am' or 'pm'. The rule, including the company
 * halfDayPart fallback, lives in js/app.js with the other leave rules.
 */
function leaveHalfDaySide(l) {
  return window.PharmaLeaveRules.halfDaySide(l);
}

/**
 * The leave an incoming request clashes with, or null.
 * Two half days on one date are not a clash when they are different halves: together
 * they are a full day off. The same half twice, or a full day, still clashes.
 */
function findLeaveOverlap(request, leaves, userId) {
  const start = String((request && request.startDate) || "").slice(0, 10);
  const end = String((request && (request.endDate || request.startDate)) || "").slice(0, 10);
  if (!start || !end) return null;
  const isHalfDayRequest = Boolean(request && request.isHalfDay);
  const requestedSide = request && request.halfDaySide;
  return (Array.isArray(leaves) ? leaves : []).find((l) => {
    if (!l) return false;
    if (userId && l.userId !== userId) return false;
    if (l.status === "rejected" || l.status === "cancelled") return false;
    const lStart = String(l.startDate || l.endDate || "").slice(0, 10);
    const lEnd = String(l.endDate || l.startDate || "").slice(0, 10);
    if (!lStart || !lEnd) return false;
    if (!(start <= lEnd && end >= lStart)) return false;
    if (isHalfDayRequest) {
      const otherIsHalfDay =
        l.dayDuration === "half" || l.durationType === "half" || l.type === "half_day" || Number(l.days) === 0.5;
      const otherIsSameSingleDate = lStart === lEnd && lStart === start && end === start;
      if (otherIsHalfDay && otherIsSameSingleDate && leaveHalfDaySide(l) !== requestedSide) return false;
    }
    return true;
  }) || null;
}

function formatLeaveDurationText(l, lang) {
  if (l.dayDuration === "half" || l.durationType === "half" || l.type === "half_day") {
    return leaveHalfDaySide(l) === "am" ? "AM Half-Day" : "PM Half-Day";
  }
  const count = parseFloat(l.days) || 1;
  return count === 1 ? "1 Day" : `${count} Days`;
}


function formatLeaveDateDisplay(startDate, endDate, lang) {
  if (!startDate) return "";
  const esc = typeof window.escapeHtml === "function" ? window.escapeHtml : (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const safeStart = esc(startDate);
  const safeEnd = esc(endDate);
  if (!endDate || startDate === endDate) {
    return `<div class="leave-date-single">
      <span class="leave-date-value">${safeStart}</span>
    </div>`;
  }
  const fromLabel = "From:";
  const toLabel = "To:";
  return `<div class="leave-date-range-block">
    <div class="leave-date-row">
      <span class="leave-date-prefix">${fromLabel}</span>
      <span class="leave-date-value">${safeStart}</span>
    </div>
    <div class="leave-date-row">
      <span class="leave-date-prefix">${toLabel}</span>
      <span class="leave-date-value">${safeEnd}</span>
    </div>
  </div>`;
}

function formatLeaveUserRole(role, lang) {
  const r = window.normalizeRole ? window.normalizeRole(role) : (role || "").toLowerCase();
  if (r === "medical_rep" || r === "rep") return "Medical Rep";
  if (r === "district_manager" || r === "dm") return "District Manager";
  if (r === "line_manager" || r === "lm") return "Line Manager";
  if (r === "business_unit" || r === "bu") return "Business Unit Head";
  if (r === "general_manager" || r === "gm") return "General Manager";
  if (r === "product_manager" || r === "pm") return "Product Manager";
  if (r === "admin" || r === "hr") return "HR / Admin";
  return role || "Staff";
}

let activeRejectLeaveId = null;

function openRejectLeaveModal(leaveId) {
  activeRejectLeaveId = leaveId;
  const modal = document.getElementById("rejectLeaveModal");
  if (modal) {
    const reasonInput = document.getElementById("rejectLeaveReasonText");
    if (reasonInput) reasonInput.value = "";
    modal.classList.add("active");
    if (!modal.dataset.closeBound) {
      modal.dataset.closeBound = "1";
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeRejectLeaveModal();
      });
      document.addEventListener("keydown", (e) => {
        if ((e.key === "Escape" || e.keyCode === 27) && modal.classList.contains("active")) {
          closeRejectLeaveModal();
        }
      });
    }
  }
}

function closeRejectLeaveModal() {
  activeRejectLeaveId = null;
  const modal = document.getElementById("rejectLeaveModal");
  if (modal) {
    modal.classList.remove("active");
  }
}

function confirmRejectLeave() {
  if (!activeRejectLeaveId) return;
  const reasonInput = document.getElementById("rejectLeaveReasonText");
  const rejectionReason = reasonInput ? reasonInput.value.trim() : "";
  const leaveIdToReject = activeRejectLeaveId;
  closeRejectLeaveModal();
  handleDecisionStep(leaveIdToReject, "rejected", rejectionReason);
}

window.openRejectLeaveModal = openRejectLeaveModal;
window.closeRejectLeaveModal = closeRejectLeaveModal;
window.confirmRejectLeave = confirmRejectLeave;

