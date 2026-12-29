/**
 * @file core-nav.js
 * @description Localization dictionary, sidebar controls, icon registry, and
 * navigation generators. Extracted verbatim from app.js; loaded before app.js.
 */

// Section 4: Localization Dictionary
// ============================================================================
const translations = {
  en: {
    brandName: "PharmaCare",
    brandSub: "Excellence in Healthcare",
    navMain: "Main Menu",
    navHome: "Home",
    navVisits: "Visits",
    navCalendar: "Calendar",
    navRequests: "Requests",
    navVacations: "Vacations",
    navNotifications: "Notifications",
    navChat: "Team Chat",
    navSettings: "Settings",
    navReports: "Reports",
    navDoctors: "Doctors",
    navPharmacies: "Pharmacies",
    navPlan: "My Plan",
    navCoverage: "Coverage",
    navActivities: "Activities",
    navLeaves: "Leaves",
    navSales: "Sales",
    navQuizzes: "Quizzes",
    navProducts: "Products",
    navAreas: "Areas",
    navDistributors: "Distributors",
    navUsers: "Users",
    navProfile: "Profile",
    navHelp: "Help",
    roleAdmin: "System Admin",
    roleBusinessUnit: "BU Head",
    roleLineManager: "Line Manager",
    roleDistrictManager: "District Manager",
    roleMedicalRep: "Medical Representative",
    save: "Save",
    cancel: "Cancel",
    delete: "Delete",
    edit: "Edit",
    add: "Add",
    search: "Search...",
    filter: "Filter",
    submit: "Submit",
    approve: "Approve",
    reject: "Reject",
    pending: "Pending",
    completed: "Completed",
    cancelled: "Cancelled",
    viewAll: "View All",
    loading: "Loading...",
    noData: "No data available",
    welcome: "Welcome",
    logout: "Logout",
    roleHR: "HR Manager",
    navAnnouncements: "Announcements",
    logActualVisit: "Log Actual Visit",
    plannedVisit: "Planned Visit",
    actualVisit: "Actual Visit (Direct)",
    officeWork: "Office Work",
    training: "Training",
    meeting: "Meeting",
    conference: "Conference",
    periodAM: "AM",
    periodPM: "PM",
    periodFullDay: "Full Day",
    darkMode: "Dark Mode",
    lightMode: "Light Mode",
    btnShow: "Show",
    userCodeLabel: "Code:",
    selectRep: "Viewing Schedule For:",
    browseOrgTree: "Browse Org Hierarchy",
    viewAllTeam: "View All Team",
    selectAllTeam: "Select Entire Team",
    orgTreeTitle: "Select Team Member / Branch",
    orgTreeSubtitle: "Pick any Level (BU, LM, DM, or Rep) or search directly",
    navPlansReview: "Plans Review",
    close: "Close",
    leaveAllocationTitle: "Leave Balance Allocation (Days)",
    leaveAllocationSub: "Set initial annual, casual, and sick days",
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
    notifCenterTitle: "Notifications",
    notifMarkAllRead: "Mark all as read",
    notifClearAll: "Clear all",
    notifEmptyTitle: "No notifications",
    notifEmptyDesc: "Workflow approvals, rejections, and directives will appear here live.",
    notifTabAll: "All",
    notifTabUnread: "Unread",
    notifNew: "New",
    notifViewDetails: "View Details",
    teamFilterLabel: "Employee Filter:",
    notifDirectiveLabel: "Directive / Note:",
  }

};

window.translations = translations;
translations.ar = translations.en; // Safe fallback alias to guarantee zero runtime exceptions

function getCurrentLang() {
  return "en";
}
window.getCurrentLang = getCurrentLang;

try {
  localStorage.setItem("pharmaLang", "en");
  localStorage.setItem("lang", "en");
  if (document.documentElement) {
    document.documentElement.dir = "ltr";
    document.documentElement.lang = "en";
  }
} catch (e) {}

function applyTranslations(lang) {
  const current = "en";
  const dict = translations[current];
  if (!dict) return;

  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (dict[key]) el.textContent = dict[key];
  });

  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    const key = el.getAttribute("data-i18n-placeholder");
    if (dict[key]) el.placeholder = dict[key];
  });
}

// ============================================================================
// Section 5: Mobile Sidebar Drawer Controls
// ============================================================================
window.toggleMobileSidebar = function () {
  const sidebar = document.getElementById("sidebar");
  if (!sidebar) return;

  let backdrop = document.getElementById("sidebarBackdrop");
  if (!backdrop) {
    backdrop = document.createElement("div");
    backdrop.id = "sidebarBackdrop";
    backdrop.className = "sidebar-backdrop";
    backdrop.onclick = window.closeMobileSidebar;
    document.body.appendChild(backdrop);
  }

  sidebar.classList.toggle("open");
  if (sidebar.classList.contains("open")) {
    backdrop.classList.add("active");
    document.body.style.overflow = "hidden";
  } else {
    backdrop.classList.remove("active");
    document.body.style.overflow = "";
  }
};

window.closeMobileSidebar = function () {
  const sidebar = document.getElementById("sidebar");
  const backdrop = document.getElementById("sidebarBackdrop");
  if (sidebar) sidebar.classList.remove("open");
  if (backdrop) backdrop.classList.remove("active");
  document.body.style.overflow = "";
};

// ============================================================================
// Section 6.0: Enterprise SVG Line Icons Registry (Zero Network Dependency)
// ============================================================================
const NAV_ICONS = {
  home: '<svg class="nav-svg-icon" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/></svg>',
  visits: '<svg class="nav-svg-icon" viewBox="0 0 24 24"><path d="M12 2a7.5 7.5 0 0 0-7.5 7.5c0 5.25 7.5 12.5 7.5 12.5s7.5-7.25 7.5-12.5A7.5 7.5 0 0 0 12 2z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  calendar: '<svg class="nav-svg-icon" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><circle cx="8" cy="14" r="0.75" fill="currentColor"/><circle cx="12" cy="14" r="0.75" fill="currentColor"/><circle cx="16" cy="14" r="0.75" fill="currentColor"/></svg>',
  "plans-review": '<svg class="nav-svg-icon" viewBox="0 0 24 24"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/><path d="m9 14 2 2 4-4"/></svg>',
  activities: '<svg class="nav-svg-icon" viewBox="0 0 24 24"><path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/><path d="m9 15 2 2 4-4"/></svg>',
  areas: '<svg class="nav-svg-icon" viewBox="0 0 24 24"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/></svg>',
  products: '<svg class="nav-svg-icon" viewBox="0 0 24 24"><circle cx="7" cy="16" r="3"/><circle cx="17" cy="16" r="3"/><circle cx="12" cy="7" r="3"/><line x1="9.6" y1="14.8" x2="14.4" y2="14.8"/><line x1="8.5" y1="13.5" x2="10.8" y2="9.5"/><line x1="15.5" y1="13.5" x2="13.2" y2="9.5"/></svg>',
  users: '<svg class="nav-svg-icon" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  distributors: '<svg class="nav-svg-icon" viewBox="0 0 24 24"><rect x="1" y="3" width="14" height="13" rx="1"/><polygon points="15 8 19 8 22 11 22 16 15 16 15 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="17.5" cy="18.5" r="2.5"/></svg>',
  reports: '<svg class="nav-svg-icon" viewBox="0 0 24 24"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/><line x1="2" y1="20" x2="22" y2="20"/></svg>',
  leaves: '<svg class="nav-svg-icon" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="3" y1="4" x2="21" y2="22"/></svg>',
  announcements: '<svg class="nav-svg-icon" viewBox="0 0 24 24"><path d="m3 11 18-5v12L3 13v-2z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/><path d="M8 8V6a2 2 0 0 1 2-2h4"/></svg>',
  quizzes: '<svg class="nav-svg-icon" viewBox="0 0 24 24"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>',
  profile: '<svg class="nav-svg-icon" viewBox="0 0 24 24"><circle cx="12" cy="7" r="4"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/></svg>',
  doctors: '<svg class="nav-svg-icon" viewBox="0 0 24 24"><path d="M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3"/><path d="M8 15v1a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6v-4"/><circle cx="20" cy="10" r="2"/></svg>',
  pharmacies: '<svg class="nav-svg-icon" viewBox="0 0 24 24"><path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/></svg>',
  sales: '<svg class="nav-svg-icon" viewBox="0 0 24 24"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>',
  plan: '<svg class="nav-svg-icon" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="m9 16 2 2 4-4"/></svg>',
  coverage: '<svg class="nav-svg-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>',
  chat: '<svg class="nav-svg-icon" viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
};
window.NAV_ICONS = NAV_ICONS;

// Section 6: Unified Declarative Navigation Registry
// ============================================================================
const NAV_CONFIG = [
  // Primary Navigation
  { id: "home", file: "index.html", icon: NAV_ICONS.home, i18n: "navHome", section: "primary" },
  { id: "users", file: "users.html", icon: NAV_ICONS.users, i18n: "navUsers", section: "management", roles: ["admin"] },
  { id: "visits", file: "visits.html", icon: NAV_ICONS.visits, i18n: "navVisits", section: "primary" },
  { id: "calendar", file: "calendar.html", icon: NAV_ICONS.calendar, i18n: "navCalendar", section: "primary" },
  { id: "activities", file: "activities.html", icon: NAV_ICONS.activities, i18n: "navRequests", section: "primary" },
  { id: "leaves", file: "leaves.html", icon: NAV_ICONS.leaves, i18n: "navVacations", section: "primary" },
  { id: "chat", file: "chat.html", icon: NAV_ICONS.chat, i18n: "navChat", section: "primary" },
  { id: "announcements", file: "announcements.html", icon: NAV_ICONS.announcements, i18n: "navNotifications", section: "primary" },
  { id: "reports", file: "reports.html", icon: NAV_ICONS.reports, i18n: "navReports", section: "primary" },
  { id: "profile", file: "profile.html", icon: NAV_ICONS.profile, i18n: "navSettings", section: "primary" },

  // Management & Operations Navigation
  { id: "plans-review", file: "plans-review.html", icon: NAV_ICONS["plans-review"], i18n: "navPlansReview", section: "management", roles: ["district_manager", "line_manager", "business_unit", "general_manager"] },
  { id: "distributors", file: "distributors.html", icon: NAV_ICONS.distributors, i18n: "navDistributors", section: "management", roles: ["admin"] },
  { id: "areas", file: "areas.html", icon: NAV_ICONS.areas, i18n: "navAreas", section: "management", roles: ["admin"] },
  { id: "products", file: "products.html", icon: NAV_ICONS.products, i18n: "navProducts", section: "management", roles: ["admin"] },
  { id: "quizzes", file: "quizzes.html", icon: NAV_ICONS.quizzes, i18n: "navQuizzes", section: "management", roles: ["all"], excludeRoles: ["hr"] },
];
window.NAV_CONFIG = NAV_CONFIG;

function resolveActivePage() {
  const path = (window.location.pathname.split("/").pop() || "index.html").split("?")[0].toLowerCase();
  const found = NAV_CONFIG.find((item) => item.file === path);
  return found ? found.id : "home";
}

// ============================================================================
// Section 7: Navigation Generators (Topbar & Mobile Sidebar)
// ============================================================================
function getIconSymbol(id) {
  if (NAV_ICONS[id]) return NAV_ICONS[id];
  const found = NAV_CONFIG.find((item) => item.id === id);
  if (found && found.icon) return found.icon;
  return NAV_ICONS.home;
}

function getRoleBadge(role, lang = "en") {
  const norm = normalizeRole(role);
  if (translations && translations[lang] && translations[lang][norm]) {
    return translations[lang][norm];
  }
  const roleNames = {
    admin: "Admin",
    business_unit: "BU Head",
    line_manager: "Line Manager",
    district_manager: "District Manager",
    medical_rep: "Medical Rep",
    product_manager: "Product Manager",
    hr: "HR Manager",
    general_manager: "General Manager",
  };
  return roleNames[norm] || roleNames[role] || role;
}

function getNavItemsForRole(role) {
  const norm = normalizeRole(role);
  const primaryNavItems = [];
  const managementNavItems = [];

  NAV_CONFIG.forEach((item) => {
    if (item.excludeRoles && item.excludeRoles.includes(norm)) return;

    if (norm === "hr" && item.hrPrimary) {
      primaryNavItems.push({ id: item.id, i18n: item.i18n, link: item.file });
      return;
    }

    if (item.section === "primary") {
      primaryNavItems.push({ id: item.id, i18n: item.i18n, link: item.file });
    } else if (item.section === "management") {
      const allowed = !item.roles || item.roles.includes("all") || item.roles.includes(norm);
      if (allowed) {
        managementNavItems.push({ id: item.id, i18n: item.i18n, link: item.file });
      }
    }
  });

  return { primaryNavItems, managementNavItems };
}


function getRequestsPendingCount(user) {
  if (!user || !user.id) return 0;
  const role = normalizeRole(user.role);
  if (role === "medical_rep" || role === "general_manager") return 0;
  const data = window.MASTER_DATA || {};
  const users = (window.store && window.store.users && typeof window.store.users.getAll === "function"
    ? window.store.users.getAll() : data.users) || [];
  const userById = new Map(users.filter((u) => u && u.id != null).map((u) => [String(u.id), u]));
  const expenses = (window.store && window.store.expenses && typeof window.store.expenses.getAll === "function"
    ? window.store.expenses.getAll() : data.expenses) || [];
  const services = (window.store && window.store.services && typeof window.store.services.getAll === "function"
    ? window.store.services.getAll() : data.services) || [];
  const locations = (window.store && window.store.accountLocationRequests && typeof window.store.accountLocationRequests.getAll === "function"
    ? window.store.accountLocationRequests.getAll() : data.accountLocationRequests) || [];
  const myLines = (() => {
    if (typeof window.getUserLines === "function") {
      const lines = window.getUserLines(user.id);
      if (Array.isArray(lines) && lines.length > 0) return lines.map((l) => String(l && l.id ? l.id : l)).filter(Boolean);
    }
    if (Array.isArray(user.lineIds) && user.lineIds.length > 0) return user.lineIds.map(String);
    return user.lineId ? [String(user.lineId)] : [];
  })();
  const isPending = (st) => st === "pending" || String(st || "").startsWith("pending_");
  const ownerOf = (item) => String((item && (item.requesterId || item.repId || item.userId)) || "");
  const isAncestorOf = (ownerId) => {
    if (!ownerId || ownerId === String(user.id)) return false;
    const seen = new Set();
    const queue = [String(ownerId)];
    while (queue.length > 0) {
      const current = userById.get(queue.shift());
      if (!current) continue;
      for (const parentId of [current.managerId, current.dmId]) {
        if (!parentId) continue;
        const pid = String(parentId);
        if (pid === String(user.id)) return true;
        if (!seen.has(pid)) { seen.add(pid); queue.push(pid); }
      }
    }
    return false;
  };
  const stepRole = { pending_dm: "district_manager", pending_lm: "line_manager", pending_bu: "business_unit", pending_pm: "product_manager", pending_hr: "hr", pending_admin: "admin" };
  let count = 0;

  for (const exp of expenses) {
    if (!exp || !isPending(String(exp.status || "").toLowerCase())) continue;
    const ownerId = ownerOf(exp);
    if (!ownerId || ownerId === String(user.id)) continue;
    const st = String(exp.status).toLowerCase();
    if (role === "admin") { count++; continue; }
    if (stepRole[st] !== role) continue;
    if (role === "hr") { count++; continue; }
    if (String(exp.nextApproverId || "") === String(user.id) || isAncestorOf(ownerId)) count++;
  }

  for (const srv of services) {
    if (!srv) continue;
    const parentStatus = String(srv.status || "").toLowerCase();
    if (["approved", "accepted", "rejected", "cancelled", "canceled", "disbursed"].includes(parentStatus)) continue;
    const ownerId = ownerOf(srv);
    const isSelfRequester = ownerId === String(user.id);
    if (srv.isShared && Array.isArray(srv.shares) && srv.shares.length > 0) {
      const mine = srv.shares.some((sh) => {
        if (!sh || !isPending(String(sh.status || "").toLowerCase())) return false;
        const st = String(sh.status).toLowerCase();
        if (role === "admin") return !isSelfRequester;
        if (role === "district_manager") return !isSelfRequester && st === "pending_dm" && String(sh.dmId || "") === String(user.id);
        if (role === "line_manager") return st === "pending_lm" && String(sh.lmId || "") === String(user.id) && String(sh.repId || "") !== String(user.id) && (!isSelfRequester || Boolean(sh.dmId && String(sh.dmId) !== String(user.id)));
        if (role === "business_unit") return st === "pending_bu" && myLines.includes(String(sh.lineId || "")) && String(sh.repId || "") !== String(user.id) && (!isSelfRequester || Boolean(sh.lmId || sh.dmId));
        if (role === "product_manager") return !isSelfRequester && String(srv.department || "").toLowerCase() === "marketing" && st === "pending_pm" && myLines.includes(String(sh.lineId || "")) && String(sh.repId || "") !== String(user.id);
        return false;
      });
      if (mine) count++;
      continue;
    }
    if (!isPending(parentStatus) || !ownerId || isSelfRequester) continue;
    if (role === "admin") { count++; continue; }
    if (stepRole[parentStatus] !== role) continue;
    if (role === "product_manager") {
      if (String(srv.department || "").toLowerCase() === "marketing" && myLines.includes(String(srv.lineId || ""))) count++;
    } else if (String(srv.nextApproverId || "") === String(user.id) || isAncestorOf(ownerId)) {
      count++;
    }
  }

  const relocationCfg = (data.companySettings && data.companySettings.approvalWorkflows && data.companySettings.approvalWorkflows.relocation) || {};
  for (const req of locations) {
    if (!req) continue;
    const st = String(req.status || "pending").toLowerCase();
    if (!isPending(st)) continue;
    const ownerId = ownerOf(req);
    if (!ownerId || ownerId === String(user.id)) continue;
    if (role === "admin") { count++; continue; }
    if (!isAncestorOf(ownerId)) continue;
    if (role === "district_manager" && (st === "pending" || st === "pending_dm")) count++;
    else if (role === "line_manager" && st === "pending_lm") count++;
    else if (role === "line_manager" && (st === "pending" || st === "pending_dm")) {
      if (relocationCfg.requireDm === false || relocationCfg.requireDM === false) count++;
      else {
        const owner = userById.get(ownerId);
        const dmId = owner && (owner.dmId || owner.managerId);
        const dmUser = dmId ? userById.get(String(dmId)) : null;
        const hasActiveDm = Boolean(dmUser && normalizeRole(dmUser.role) === "district_manager" && String(dmUser.status || "Active").toLowerCase() === "active");
        if (!hasActiveDm) count++;
      }
    }
    else if (role === "business_unit" && st === "pending_bu") count++;
  }

  return count;
}
window.getRequestsPendingCount = getRequestsPendingCount;


function updateRequestsNavBadge(user) {
  const currentUser = user || (typeof checkAuth === "function" ? checkAuth() : null);
  if (!currentUser || typeof document === "undefined") return;
  const total = getRequestsPendingCount(currentUser);
  document.querySelectorAll('a[href="activities.html"]').forEach((link) => {
    let el = link.querySelector(".nav-pending-badge");
    if (total > 0) {
      if (!el) {
        el = document.createElement("span");
        el.className = link.classList.contains("sidebar-nav-link")
          ? "badge bg-danger rounded-pill nav-pending-badge sidebar-pending-badge ms-auto"
          : "nav-pending-badge";
        link.appendChild(el);
      }
      el.textContent = total > 99 ? "99+" : String(total);
      el.style.display = "";
    } else if (el) {
      el.remove();
    }
  });
}
window.updateRequestsNavBadge = updateRequestsNavBadge;

function getNavPendingCount(itemId, user) {
  if (!user) return 0;
  const role = normalizeRole(user.role);

  if (itemId === "activities") {
    try { return getRequestsPendingCount(user); } catch (e) { return 0; }
  }

  if (itemId === "chat") {
    // Chat unread lives on the Team Chat tab, never in the bell.
    if (window.ChatService && typeof window.ChatService.getTotalUnreadCount === "function") {
      try { return window.ChatService.getTotalUnreadCount(user); } catch (e) { return 0; }
    }
    try {
      const msgs = JSON.parse(localStorage.getItem("pharma_chat_messages_v1") || "[]");
      return msgs.filter((m) => m && m.senderId !== user.id &&
        !(Array.isArray(m.readBy) && m.readBy.includes(user.id))).length;
    } catch (e) { return 0; }
  }

  if (itemId === "plans-review") {
    if (role !== "district_manager" && role !== "line_manager" && role !== "business_unit" && role !== "admin") return 0;
    const allVisits = (window.store && window.store.visits && typeof window.store.visits.getAll === "function"
      ? window.store.visits.getAll()
      : (window.MASTER_DATA && window.MASTER_DATA.visits)) || [];
    if (role === "admin") {
      return allVisits.filter((v) => v.status === "pending_approval").length;
    }
    const allUsers = (window.store && window.store.users && typeof window.store.users.getAll === "function"
      ? window.store.users.getAll()
      : (window.MASTER_DATA && window.MASTER_DATA.users)) || [];
    let subRepIds = [];
    if (role === "line_manager" || role === "business_unit") {
      const subs = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(user.id) : [];
      const subReps = subs.filter((s) => normalizeRole(s.role) === "medical_rep");
      const plansWf = (window.WorkflowEngine && typeof window.WorkflowEngine.getWorkflows === "function" && window.WorkflowEngine.getWorkflows().plans)
        || (window.store && window.store.companySettings && typeof window.store.companySettings.get === "function" && window.store.companySettings.get()?.approvalWorkflows?.plans)
        || (window.MASTER_DATA && window.MASTER_DATA.companySettings && window.MASTER_DATA.companySettings.approvalWorkflows?.plans)
        || {};
      const stageActive = role === "line_manager" ? Boolean(plansWf.requireLm) : Boolean(plansWf.requireBu);

      const repsWithVacantDm = new Set(
        subReps
          .filter((rep) => {
            const directMgrId = rep.dmId || rep.managerId;
            if (!directMgrId) return true;
            const directMgr = allUsers.find((u) => {
              if (u.id !== directMgrId) return false;
              const nr = normalizeRole(u.role);
              return nr === "district_manager" || nr === "dm" || nr === "line_manager" || nr === "lm";
            });
            if (!directMgr) return true;
            return (directMgr.status || "Active").toLowerCase() !== "active";
          })
          .map((s) => s.id)
      );
      const allSubRepIds = new Set(subReps.map((s) => s.id));
      return allVisits.filter((v) => {
        if (v.status !== "pending_approval" || !allSubRepIds.has(v.repId)) return false;
        if (repsWithVacantDm.has(v.repId)) return true;
        if (!stageActive) return false;
        if (role === "line_manager") {
          return (!v.approvals || !v.approvals.dm || v.approvals.dm.status === "approved") &&
            (!v.approvals || !v.approvals.lm || v.approvals.lm.status === "pending");
        }
        return (!v.approvals || !v.approvals.lm || v.approvals.lm.status === "approved") &&
          (!v.approvals || !v.approvals.bu || v.approvals.bu.status === "pending");
      }).length;
    } else {
      const subordinateReps = allUsers.filter(
        (u) =>
          normalizeRole(u.role) === "medical_rep" &&
          (u.dmId === user.id || u.districtManagerId === user.id || u.managerId === user.id),
      );
      subRepIds = subordinateReps.map((r) => r.id);
    }
    return allVisits.filter(
      (v) => v.status === "pending_approval" && subRepIds.includes(v.repId),
    ).length;
  }

  if (itemId === "leaves") {
    const allLeaves =
      (window.store && window.store.leaves
        ? window.store.leaves.getAll()
        : (window.MASTER_DATA && window.MASTER_DATA.leaves)) || [];

    if (role === "admin" || role === "hr") {
      return allLeaves.filter(
        (l) =>
          l.status === "pending" &&
          (!l.approvals || !l.approvals.dm || l.approvals.dm.status === "approved") &&
          (!l.approvals || !l.approvals.lm || l.approvals.lm.status === "approved") &&
          (!l.approvals || !l.approvals.bu || l.approvals.bu.status === "approved") &&
          (!l.approvals || !l.approvals.hr || l.approvals.hr.status === "pending"),
      ).length;
    }

    if (role === "district_manager") {
      const allUsers = (window.store && window.store.users && typeof window.store.users.getAll === "function"
        ? window.store.users.getAll()
        : (window.MASTER_DATA && window.MASTER_DATA.users)) || [];
      const subReps = allUsers.filter(
        (u) =>
          normalizeRole(u.role) === "medical_rep" &&
          (u.dmId === user.id || u.districtManagerId === user.id || u.managerId === user.id),
      );
      const subRepIds = subReps.map((r) => r.id);
      return allLeaves.filter(
        (l) =>
          l.status === "pending" &&
          subRepIds.includes(l.userId) &&
          (!l.approvals || !l.approvals.dm || l.approvals.dm.status === "pending"),
      ).length;
    }

    if (role === "line_manager") {
      const allUsers = (window.store && window.store.users && typeof window.store.users.getAll === "function"
        ? window.store.users.getAll()
        : (window.MASTER_DATA && window.MASTER_DATA.users)) || [];
      let subIds = [];
      if (typeof window.getAllSubordinates === "function") {
        subIds = window.getAllSubordinates(user.id).map((u) => u.id);
      } else {
        const myDms = allUsers.filter((u) => u.managerId === user.id || u.dmId === user.id).map((d) => d.id);
        const myReps = allUsers.filter((u) => myDms.includes(u.managerId) || myDms.includes(u.dmId) || u.managerId === user.id || u.dmId === user.id).map((r) => r.id);
        subIds = [...new Set([...myDms, ...myReps])];
      }

      return allLeaves.filter(
        (l) =>
          l.status === "pending" &&
          subIds.includes(l.userId) &&
          l.approvals &&
          (!l.approvals.dm || l.approvals.dm.status === "approved") &&
          l.approvals.lm &&
          l.approvals.lm.status === "pending",
      ).length;
    }

    if (role === "business_unit") {
      const subIds = typeof window.getAllSubordinates === "function"
        ? window.getAllSubordinates(user.id).map((u) => u.id)
        : [];
      return allLeaves.filter(
        (l) =>
          l.status === "pending" &&
          subIds.includes(l.userId) &&
          l.approvals &&
          (!l.approvals.dm || l.approvals.dm.status === "approved") &&
          (!l.approvals.lm || l.approvals.lm.status === "approved") &&
          l.approvals.bu &&
          l.approvals.bu.status === "pending",
      ).length;
    }

    return 0;
  }

  return 0;
}

function renderSidebarNavList(items, resolved, user, lang) {
  return items.map((item) => {
    const activeClass = item.id === resolved ? "active" : "";
    const pendingCount = getNavPendingCount(item.id, user);
    const badgeHtml = pendingCount > 0
      ? `<span class="badge bg-danger rounded-pill nav-pending-badge sidebar-pending-badge ms-auto">${pendingCount}</span>`
      : "";
    const label = (translations[lang] && translations[lang][item.i18n]) || (translations.en && translations.en[item.i18n]) || item.id;
    return `
      <li class="nav-item">
        <a href="${item.link}" onclick="closeMobileSidebar()" class="nav-link sidebar-nav-link ${activeClass}">
          <span class="sidebar-nav-icon">${getIconSymbol(item.id)}</span>
          <span data-i18n="${item.i18n}">${label}</span>
          ${badgeHtml}
        </a>
      </li>
    `;
  }).join("");
}

function renderSidebar(activePage) {
  const resolved = activePage || resolveActivePage();
  window.currentActivePage = resolved;
  const user = checkAuth();
  if (!user) return;

  const lang = getCurrentLang();
  const { primaryNavItems, managementNavItems } = getNavItemsForRole(user.role);

  const primaryHtml = renderSidebarNavList(primaryNavItems, resolved, user, lang);
  const managementHtml = managementNavItems.length > 0 ? `
    <li class="nav-header" role="presentation">
      <div class="sidebar-section-title sidebar-section-title-mt">
        Management & Data
      </div>
    </li>
    ${renderSidebarNavList(managementNavItems, resolved, user, lang)}
  ` : "";

  const userInitials = (user.name || "U")
    .split(" ")
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase() || "U";

  const html = `
    <div class="sidebar-header">
      <div class="sidebar-brand-box">
        <div class="company-logo-badge">P</div>
        <div class="sidebar-brand-titles">
          <h2 class="sidebar-brand-h2">PharmaCare</h2>
        </div>
      </div>
      <button class="sidebar-close-btn" onclick="closeMobileSidebar()" aria-label="Close Sidebar">
        &times;
      </button>
    </div>

    <div class="sidebar-user-header-card">
      <div class="sidebar-user-avatar">
        ${window.escapeHtml(userInitials)}
      </div>
      <div class="sidebar-user-details">
        <div class="sidebar-user-name">
          ${window.escapeHtml(user.name)}
        </div>
        <div class="sidebar-user-role">
          ${window.escapeHtml(getRoleBadge(user.role))}
        </div>
      </div>
    </div>
    
    <div class="sidebar-nav">
      <ul class="sidebar-nav-list">
        ${primaryHtml}
        ${managementHtml}
      </ul>
    </div>

    <div class="sidebar-footer-text">
      PharmaCare CRM &copy; ${(typeof getSystemDate === "function" ? getSystemDate() : new Date()).getFullYear()}
    </div>
  `;

  const sidebarEl = document.getElementById("sidebar");
  if (sidebarEl) sidebarEl.innerHTML = html;
}

function getImpersonationInfo() {
  try {
    const raw = sessionStorage.getItem("impersonating_admin") || localStorage.getItem("impersonating_admin");
    const originalAdmin = validateImpersonationRecord(raw);
    const currentUser = typeof checkAuth === "function" ? checkAuth() : null;
    const isImpersonating = Boolean(originalAdmin && currentUser && currentUser.id && currentUser.id !== originalAdmin.id);
    return {
      isImpersonating: isImpersonating,
      originalAdmin: isImpersonating ? originalAdmin : null
    };
  } catch (e) {
    return { isImpersonating: false, originalAdmin: null };
  }
}
window.getImpersonationInfo = getImpersonationInfo;

function renderTopbar(force = false) {
  const topbarEl = document.getElementById("topbar");
  if (!topbarEl) return;

  let user = checkAuth();
  if (!user) {
    return;
  }
  updateRequestsNavBadge(user);
  const lang = "en";
  const activePage = window.currentActivePage || resolveActivePage();
  const theme = document.documentElement.getAttribute("data-theme") || "light";

  const { isImpersonating, originalAdmin } = getImpersonationInfo();
  const originalAdminName = originalAdmin ? (originalAdmin.name || "Admin") : "";

  const pendingBadgeSig = `${getNavPendingCount("plans-review", user)}_${getNavPendingCount("leaves", user)}_${getNavPendingCount("chat", user)}_${getNavPendingCount("activities", user)}`;
  const renderStateKey = `${user.id}_${user.name || ""}_${user.role}_${lang}_${activePage}_${theme}_${isImpersonating ? "imp" : "norm"}_${pendingBadgeSig}`;
  if (!force && topbarEl.dataset.renderedState === renderStateKey && topbarEl.querySelector(".pharma-topbar-top-row")) {
    if (typeof window.updateWorkflowNotifUI === "function") {
      window.updateWorkflowNotifUI();
    }
    return;
  }
  topbarEl.dataset.renderedState = renderStateKey;

  const userName = user.name || "User";
  const userCode = user.employeeCode || user.code || "REP-001";
  const roleBadge = getRoleBadge(user.role, lang);
  const codeLabel =
    "Code:";
  const avatarChar = user.name ? user.name.charAt(0) : "U";
  const safeUserName = escapeHtml(userName);
  const safeUserCode = escapeHtml(userCode);
  const safeRoleBadge = escapeHtml(roleBadge);
  const safeAvatarChar = escapeHtml(avatarChar);
  const safeOriginalAdminName = escapeHtml(originalAdminName);

  const { primaryNavItems, managementNavItems } = getNavItemsForRole(user.role);
  const allTopNavItems = primaryNavItems.concat(managementNavItems);

  const unreadNotifCount = (window.store && window.store.notifications)
    ? window.store.notifications.getUnreadCount(user.id)
    : ((window.MASTER_DATA && window.MASTER_DATA.notifications) || []).filter(
        (n) => (n.userId === user.id || n.userId === "all") && !n.read && !(Array.isArray(n.readBy) && n.readBy.includes(user.id))
      ).length;

  const topRow = topbarEl.querySelector(".pharma-topbar-top-row");
  const navStrip = topbarEl.querySelector(".pharma-navbar-strip");

  if (topRow && navStrip) {
    // Incremental impersonation banner update
    let bannerEl = topbarEl.querySelector("#pharmaImpersonationBanner");
    if (isImpersonating) {
      if (!bannerEl) {
        bannerEl = document.createElement("div");
        bannerEl.id = "pharmaImpersonationBanner";
        topbarEl.insertBefore(bannerEl, topbarEl.firstChild);
      }
      bannerEl.className = "pharma-impersonation-top-alert";
      bannerEl.innerHTML = `
        <div class="pharma-impersonation-content">
          <span class="pharma-impersonation-icon"><svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></span>
          <span class="pharma-impersonation-text">
            <strong>Impersonation Mode (Log in as):</strong> You are currently viewing as <strong>${safeUserName}</strong> (${safeRoleBadge}) — logged in by Admin <strong>${safeOriginalAdminName}</strong>
          </span>
        </div>
        <button type="button" class="pharma-impersonation-btn" onclick="window.exitImpersonation()">
          <span>↩️</span>
          <span>Exit & Return to Admin</span>
        </button>
      `;
    } else if (bannerEl) {
      bannerEl.remove();
    }

    topbarEl.querySelectorAll(".user-display-name").forEach((el) => {
      if (el.textContent !== userName) el.textContent = userName;
    });
    topbarEl.querySelectorAll(".user-display-code").forEach((el) => {
      const codeHtml = `${codeLabel} <strong>${safeUserCode}</strong>`;
      if (el.innerHTML !== codeHtml) el.innerHTML = codeHtml;
    });
    topbarEl.querySelectorAll(".user-role-tag").forEach((el) => {
      if (el.textContent !== roleBadge) el.textContent = roleBadge;
    });
    topbarEl.querySelectorAll(".user-avatar-mini").forEach((el) => {
      if (el.textContent !== avatarChar) el.textContent = avatarChar;
    });

    const langLabelEl = topbarEl.querySelector("#langLabel");
    if (langLabelEl) {
      const targetLangText = "English";
      if (langLabelEl.textContent !== targetLangText) langLabelEl.textContent = targetLangText;
    }

    const theme = document.documentElement.getAttribute("data-theme") || "light";
    const themeIconEl = topbarEl.querySelector("#themeIcon");
    const themeTextEl = topbarEl.querySelector("#themeText");
    if (themeIconEl) themeIconEl.innerHTML = theme === "dark" ? '<svg class="header-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>' : '<svg class="header-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
    if (themeTextEl) {
      themeTextEl.textContent = theme === "dark" 
        ? (translations[lang]?.lightMode || "Light") 
        : (translations[lang]?.darkMode || "Dark");
    }

    // Ensure notification bell container exists in incremental update
    if (!topbarEl.querySelector("#pharmaNotifWrapper")) {
      const actionsGroup = topbarEl.querySelector(".pharma-actions-group");
      if (actionsGroup) {
        const notifWrapper = document.createElement("div");
        notifWrapper.className = "pharma-notif-wrapper";
        notifWrapper.id = "pharmaNotifWrapper";
        notifWrapper.innerHTML = `
          <button class="pharma-action-btn pharma-notif-bell-btn" id="notifBellBtn" onclick="window.toggleWorkflowNotifDropdown(event)" title="Notifications" aria-label="Notifications">
            <span class="notif-bell-icon"><svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg></span>
            <span class="notif-unread-count-badge ${unreadNotifCount > 0 ? '' : 'd-none'}" id="topbarNotifBadge">${unreadNotifCount > 99 ? '99+' : unreadNotifCount}</span>
          </button>
          <div class="pharma-notif-dropdown" id="workflowNotifDropdown" onclick="event.stopPropagation()"></div>
        `;
        actionsGroup.insertBefore(notifWrapper, actionsGroup.firstChild);
      }
    }
    if (typeof window.updateWorkflowNotifUI === "function") {
      window.updateWorkflowNotifUI();
    }

    const currentNavLinks = navStrip.querySelectorAll(".pharma-nav-item");
    const needsFullNavRebuild = currentNavLinks.length !== allTopNavItems.length;

    if (!needsFullNavRebuild) {
      currentNavLinks.forEach((linkEl, idx) => {
        const item = allTopNavItems[idx];
        if (item) {
          if (linkEl.getAttribute("href") !== item.link) linkEl.setAttribute("href", item.link);
          const isAct = item.id === activePage;
          if (isAct && !linkEl.classList.contains("active")) linkEl.classList.add("active");
          if (!isAct && linkEl.classList.contains("active")) linkEl.classList.remove("active");
          const expectedText = translations[lang]?.[item.i18n] || item.id;
          const textEl = linkEl.querySelector(".nav-item-text");
          if (textEl && textEl.textContent !== expectedText) {
            textEl.textContent = expectedText;
          }
          const pCount = getNavPendingCount(item.id, user);
          let badgeEl = linkEl.querySelector(".nav-pending-badge");
          if (pCount > 0) {
            if (!badgeEl) {
              badgeEl = document.createElement("span");
              badgeEl.className = "nav-pending-badge";
              linkEl.appendChild(badgeEl);
            }
            if (badgeEl.textContent !== String(pCount)) {
              badgeEl.textContent = String(pCount);
            }
          } else if (badgeEl) {
            badgeEl.remove();
          }
        }
      });
    } else {
      let topNavLinksHtml = "";
      allTopNavItems.forEach((item) => {
        const isAct = item.id === activePage;
        const pCount = getNavPendingCount(item.id, user);
        topNavLinksHtml += `
          <a href="${item.link}" class="pharma-nav-item ${isAct ? "active" : ""}">
            <span class="nav-item-icon">${getIconSymbol(item.id)}</span>
            <span class="nav-item-text">${translations[lang]?.[item.i18n] || item.id}</span>
            ${pCount > 0 ? `<span class="nav-pending-badge">${pCount}</span>` : ""}
          </a>
        `;
      });
      navStrip.innerHTML = topNavLinksHtml;
    }
    return;
  }

  let topNavLinksHtml = '<div class="pharma-navbar-strip">';
  allTopNavItems.forEach((item) => {
    const isAct = item.id === activePage;
    const pCount = getNavPendingCount(item.id, user);
    topNavLinksHtml += `
      <a href="${item.link}" class="pharma-nav-item ${isAct ? "active" : ""}">
        <span class="nav-item-icon">${getIconSymbol(item.id)}</span>
        <span class="nav-item-text">${translations[lang]?.[item.i18n] || item.id}</span>
        ${pCount > 0 ? `<span class="nav-pending-badge">${pCount}</span>` : ""}
      </a>
    `;
  });
  topNavLinksHtml += "</div>";

  const impersonationBannerHtml = isImpersonating ? `
    <div id="pharmaImpersonationBanner" class="pharma-impersonation-top-alert">
      <div class="pharma-impersonation-content">
        <span class="pharma-impersonation-icon"><svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></span>
        <span class="pharma-impersonation-text">
          <strong>Impersonation Mode (Log in as):</strong> You are currently viewing as <strong>${safeUserName}</strong> (${safeRoleBadge}) — logged in by Admin <strong>${safeOriginalAdminName}</strong>
        </span>
      </div>
      <button type="button" class="pharma-impersonation-btn" onclick="window.exitImpersonation()">
        <span>↩️</span>
        <span>Exit & Return to Admin</span>
      </button>
    </div>
  ` : "";

  let html = `
    ${impersonationBannerHtml}
    <div class="pharma-topbar-top-row">
      <div class="pharma-brand-group">
        <button class="pharma-mobile-btn" onclick="toggleMobileSidebar()" title="Toggle Menu">
          &#9776;
        </button>
        <a href="index.html" class="pharma-brand-link">
          <img src="images/pharma-icon-192.png" alt="PharmaCare Logo" class="pharma-brand-img" width="34" height="34">
          <span class="pharma-brand-title">PharmaCare</span>
        </a>
      </div>

      <div class="pharma-user-status-pill pharma-user-desktop-pill">
        <div class="user-avatar-mini">${safeAvatarChar}</div>
        <div class="user-info-text">
          <span class="user-display-name">${safeUserName}</span>
          <span class="user-display-code">${codeLabel} <strong>${safeUserCode}</strong></span>
        </div>
        <span class="user-role-tag">${safeRoleBadge}</span>
      </div>
      
      <div id="cloudSyncStatus" class="cloud-sync-status-wrap">
        <span class="cloud-sync-live-pill" title="Realtime Cloud Sync Active">
          <span class="cloud-sync-dot">●</span> Cloud Live
        </span>
      </div>

      <div class="pharma-actions-group">
        <!-- Live Workflow Notification Center Bell & Dropdown -->
        <div class="pharma-notif-wrapper" id="pharmaNotifWrapper">
          <button class="pharma-action-btn pharma-notif-bell-btn" id="notifBellBtn" onclick="window.toggleWorkflowNotifDropdown(event)" title="Notifications" aria-label="Notifications">
            <span class="notif-bell-icon"><svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg></span>
            <span class="notif-unread-count-badge ${unreadNotifCount > 0 ? '' : 'd-none'}" id="topbarNotifBadge">${unreadNotifCount > 99 ? '99+' : unreadNotifCount}</span>
          </button>
          
          <div class="pharma-notif-dropdown" id="workflowNotifDropdown" onclick="event.stopPropagation()"></div>
        </div>
        
        <button class="pharma-action-btn" id="themeToggleBtn" onclick="toggleTheme()" title="Theme">
          <span id="themeIcon">${document.documentElement.getAttribute("data-theme") === "dark" ? '<svg class="header-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>' : '<svg class="header-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>'}</span>
          <span id="themeText">${document.documentElement.getAttribute("data-theme") === "dark" ? translations[lang]?.lightMode || "Light" : translations[lang]?.darkMode || "Dark"}</span>
        </button>

        <button class="pharma-action-btn pharma-logout-btn" onclick="logout()" title="${translations[lang]?.logout || "Logout"}">
          <span class="logout-icon">&#10140;</span>
          <span class="logout-text">${translations[lang]?.logout || "Logout"}</span>
        </button>
      </div>
    </div>

    <div class="pharma-user-mobile-row">
      <div class="pharma-user-status-pill">
        <div class="user-avatar-mini">${safeAvatarChar}</div>
        <div class="user-info-text">
          <span class="user-display-name">${safeUserName}</span>
          <span class="user-display-code">${codeLabel} <strong>${safeUserCode}</strong></span>
        </div>
        <span class="user-role-tag">${safeRoleBadge}</span>
      </div>
    </div>

    <div class="pharma-nav-center">
      ${topNavLinksHtml}
    </div>
  `;

  topbarEl.innerHTML = html;
}

// ============================================================================
