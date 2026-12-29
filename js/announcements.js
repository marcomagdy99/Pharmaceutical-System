/**
 * @file announcements.js
 * @description Company announcements module: feed rendering, targeting,
 * priority badges, HR management, read tracking, and Firestore persistence.
 */
(function (window) {
  "use strict";
/* --- START DEMO DATA --- */
// Production mode: announcements are managed centrally in Firebase Firestore
const demoAnnouncements = [];
/* --- END DEMO DATA --- */
/* --- START TRANSLATIONS --- */
const announcementTranslations = {
  en: {
    announcements: "Announcements",
    newAnnouncement: "New Announcement",
    totalAnnouncements: "Total Announcements",
    active: "Active",
    highPriority: "High Priority",
    thisMonth: "This Month",
    priorityHigh: "High",
    priorityNormal: "Normal",
    priorityLow: "Low",
    postedBy: "Posted by",
    readBy: "Read by",
    edit: "Edit",
    delete: "Delete",
    markAsRead: "Mark as Read",
    new: "NEW",
    readMore: "Read More",
    readLess: "Read Less",
    filterAll: "All",
    filterHigh: "High Priority",
    filterNormal: "Normal Priority",
    filterLow: "Low Priority",
    filterUnread: "Unread Only",
    title: "Title",
    body: "Body",
    priority: "Priority",
    targetAudience: "Target Audience",
    publishNow: "Publish Immediately",
    save: "Save",
    cancel: "Cancel",
    deleteConfirmTitle: "Delete Announcement",
    deleteConfirmMsg: "Are you sure you want to delete this announcement?",
    allDepartments: "All Departments",
    salesMarketing: "Sales & Marketing",
    hrAdmin: "HR & Admin",
    targetAll: "All Company",
    targetLineTeam: "All Line Team (Reps, DMs, LMs, BU, PM)",
    targetDmLmBu: "District Manager, Line Manager & Business Unit Head",
    targetLmBu: "Line Manager & Business Unit Head",
    targetBu: "Business Unit Head Only",
    targetRep: "Medical Representative Only",
    targetHrAdmin: "Human Resources & Administration Only",
    targetLine: "Product Line Scope",
    allLines: "All Lines (Company-wide)",
    lineScopeBadge: "Line: {0}",
    pmLineNotice: "This announcement will only be visible to team members within your product line ({0}).",
    timeAgo: "{0} ago",
    justNow: "Just now",
    mins: "mins",
    hours: "hours",
    days: "days",
    createAnnouncement: "Create Announcement",
    editAnnouncement: "Edit Announcement",
    noAnnouncements: "No announcements found.",
    imageOptional: "Announcement Image (Optional)",
    uploadImage: "Upload Image",
    removeImage: "Remove Image",
    imageHint: "Click or drag & drop (JPG, PNG, WebP)",
  },
};
/* --- END TRANSLATIONS --- */
/* --- START SECURITY & SANITIZATION HELPERS --- */
const ALLOWED_PRIORITIES = ["high", "normal", "low"];
const ALLOWED_TARGETS = ["all", "line_team", "dm_lm_bu", "lm_bu", "bu", "rep", "sales", "hr_admin", "hr"];
const PM_ALLOWED_TARGETS = ["line_team", "dm_lm_bu", "lm_bu", "bu", "rep"];
const ALLOWED_IMAGE_MIME_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"];
const SAFE_IMAGE_SRC_RE = /^(data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+|https?:\/\/[^\s"'<>]+|\/(?!\/)[^\s"'<>]+|\.\/[^\s"'<>]+|images\/[^\s"'<>]+)$/i;

function _esc(str) {
  if (typeof window !== "undefined" && typeof window.escapeHtml === "function") {
    return window.escapeHtml(str);
  }
  if (str === undefined || str === null) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/`/g, "&#96;");
}

function safeImageUrl(src) {
  if (typeof src !== "string") return "";
  const trimmed = src.trim();
  if (!trimmed || trimmed.includes("..")) return "";
  return SAFE_IMAGE_SRC_RE.test(trimmed) ? trimmed : "";
}

function getAnnTranslations(lang) {
  return (lang && announcementTranslations[lang]) || announcementTranslations.en;
}

function getNormalizedRole(userOrRole) {
  const raw = typeof userOrRole === "object" && userOrRole !== null ? userOrRole.role : userOrRole;
  if (typeof window !== "undefined" && typeof window.normalizeRole === "function") {
    return window.normalizeRole(raw);
  }
  const r = String(raw || "").toLowerCase().trim();
  if (r === "pm" || r === "product manager") return "product_manager";
  if (r === "dm" || r === "district manager") return "district_manager";
  if (r === "lm" || r === "line manager") return "line_manager";
  if (r === "bu" || r === "business unit") return "business_unit";
  if (r === "rep" || r === "medical rep") return "medical_rep";
  if (r === "gm" || r === "general manager") return "general_manager";
  if (r === "administrator") return "admin";
  if (r === "human_resources" || r === "human resources") return "hr";
  return r;
}

function normalizeAnnouncementItem(a) {
  if (!a || typeof a !== "object") return null;
  return {
    ...a,
    priority: ALLOWED_PRIORITIES.includes(a.priority) ? a.priority : "normal",
    target: ALLOWED_TARGETS.includes(a.target) ? a.target : "all",
    readBy: Array.isArray(a.readBy) ? a.readBy : [],
    image: a.image ? safeImageUrl(a.image) || null : null,
  };
}
/* --- END SECURITY & SANITIZATION HELPERS --- */
/* --- START STORAGE HELPERS --- */
function loadAnnouncements() {
  // Prefer cloud-synced MASTER_DATA.announcements (including intentionally empty [] when synced) over localStorage
  try {
    if (typeof window !== "undefined" && window.MASTER_DATA && Array.isArray(window.MASTER_DATA.announcements) && (window.MASTER_DATA.announcements.length > 0 || window._pharmaCloudInitialSyncDone)) {
      const normalized = window.MASTER_DATA.announcements.map(normalizeAnnouncementItem).filter(Boolean);
      window.MASTER_DATA.announcements = normalized;
      try {
        localStorage.setItem("pharmaAnnouncements", JSON.stringify(normalized));
      } catch (e) {}
      return normalized;
    }
    const saved = localStorage.getItem("pharmaAnnouncements");
    if (saved !== null) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const normalized = parsed.map(normalizeAnnouncementItem).filter(Boolean);
        if (window.MASTER_DATA) window.MASTER_DATA.announcements = normalized;
        return normalized;
      }
    }
  } catch (e) {
    console.error("Failed to load announcements from storage:", e);
  }
  const fallback = demoAnnouncements.map(normalizeAnnouncementItem).filter(Boolean);
  if (window.MASTER_DATA && !Array.isArray(window.MASTER_DATA.announcements)) {
    window.MASTER_DATA.announcements = fallback;
  }
  return fallback;
}

function saveAnnouncementsToStorage() {
  try {
    localStorage.setItem("pharmaAnnouncements", JSON.stringify(announcements));
    if (window.MASTER_DATA) {
      window.MASTER_DATA.announcements = announcements;
    }
    if (typeof window.saveDataToStorage === "function") {
      window.saveDataToStorage();
    }
    return true;
  } catch (e) {
    console.error("Failed to save announcements to storage:", e);
    const errMsg = "Failed to save announcement (storage quota may be exceeded). Please try a smaller image or clear old items.";
    if (typeof showToast === "function") showToast(errMsg, "error");
    else if (typeof window.showToast === "function") window.showToast(errMsg, "error");
    return false;
  }
}
/* --- END STORAGE HELPERS --- */
/* --- START STATE --- */
let announcements = loadAnnouncements();
let currentFilter = "all"; // all, unread, high, normal, low
let currentAuthUser = null;
let currentUserRole = "medical_rep";
let currentUserId = "";
let currentUserName = "";
let currentUserLineIds = [];
let expandedCards = new Set();
let editAnnouncementId = null;
let currentAnnouncementImage = null;
let imageLoadSeq = 0;
let announcementsInitialized = false;
/* --- END STATE --- */
/* --- START LINE & ROLE HELPERS --- */
function isPMUser(user) {
  if (!user) return false;
  return getNormalizedRole(user) === "product_manager";
}
function isAdminOrHrUser(user) {
  if (!user) return false;
  const r = getNormalizedRole(user);
  return r === "admin" || r === "hr";
}
function isGMUser(user) {
  if (!user) return false;
  return getNormalizedRole(user) === "general_manager";
}
function canUserCreateAnnouncements(user) {
  return isAdminOrHrUser(user) || isPMUser(user);
}
function getAllProductLines() {
  if (window.store && window.store.productLines && typeof window.store.productLines.getAll === "function") {
    return window.store.productLines.getAll();
  }
  const demoLines = window.MASTER_DATA && (window.MASTER_DATA.productLines || window.MASTER_DATA.lines);
  if (Array.isArray(demoLines)) {
    return demoLines;
  }
  return [];
}
function getProductLineName(lineId) {
  if (!lineId) return "";
  const lines = getAllProductLines();
  const found = lines.find((l) => l.id === lineId);
  if (!found) return lineId;
  return found.name || lineId;
}
function getUserLineIds(user) {
  if (!user) return [];
  const lines = new Set();
  // Use centralized app.js getUserLines when available (handles BU -> LM hierarchy & lineManagerId)
  if (user.id && typeof window.getUserLines === "function") {
    try {
      const resolved = window.getUserLines(user.id);
      if (Array.isArray(resolved)) {
        resolved.forEach((l) => {
          if (l && l.id) lines.add(l.id);
        });
      }
    } catch (e) {}
  }
  if (Array.isArray(user.lineIds)) {
    user.lineIds.forEach((l) => { if (l) lines.add(l); });
  }
  if (user.lineId) lines.add(user.lineId);
  if (user.assignedLineId) lines.add(user.assignedLineId);
  // If rep or manager with assigned areas, check the lines linked to those areas
  const allAreas = (window.store && window.store.areas && typeof window.store.areas.getAll === "function")
    ? window.store.areas.getAll()
    : ((window.MASTER_DATA && window.MASTER_DATA.areas) || []);
  const areaIds = Array.isArray(user.areaIds) ? user.areaIds : (user.areaId ? [user.areaId] : []);
  areaIds.forEach((aId) => {
    const areaObj = allAreas.find((a) => a.id === aId);
    if (areaObj && areaObj.lineId) {
      lines.add(areaObj.lineId);
    }
  });
  // Fallback for GM when window.getUserLines is unavailable: resolve lines from subordinate hierarchy
  if (isGMUser(user) && lines.size === 0 && user.id) {
    const allUsers = (window.store && window.store.users && typeof window.store.users.getAll === "function")
      ? window.store.users.getAll()
      : ((window.MASTER_DATA && window.MASTER_DATA.users) || []);
    const subIds = new Set();
    const queue = [user.id];
    while (queue.length > 0) {
      const cur = queue.shift();
      allUsers.forEach((u) => {
        if ((u.managerId === cur || u.dmId === cur) && !subIds.has(u.id)) {
          subIds.add(u.id);
          queue.push(u.id);
          if (u.lineId) lines.add(u.lineId);
          if (Array.isArray(u.lineIds)) u.lineIds.forEach((l) => { if (l) lines.add(l); });
        }
      });
    }
    allAreas.forEach((a) => {
      if (a && a.lineId && (subIds.has(a.repId) || subIds.has(a.dmId) || subIds.has(a.buId))) {
        lines.add(a.lineId);
      }
    });
  }
  return Array.from(lines);
}
/* --- END LINE & ROLE HELPERS --- */
/* --- START INITIALIZATION --- */
/**
 * Initializes the Announcements page.
 */
function initAnnouncementsPage() {
  const authUser =
    typeof requireAuth === "function"
      ? requireAuth()
      : (window.requireAuth
        ? window.requireAuth()
        : (typeof checkAuth === "function" ? checkAuth() : (window.checkAuth ? window.checkAuth() : null)));
  if (!authUser) return;
  currentAuthUser = authUser;
  currentUserRole = getNormalizedRole(authUser) || "medical_rep";
  currentUserId = authUser.id || "";
  currentUserName = authUser.name || "";
  currentUserLineIds = getUserLineIds(authUser);
  announcements = loadAnnouncements();
  announcementsInitialized = true;
  if (window.i18n && window.i18n.translations) {
    window.i18n.translations.en = {
      ...(window.i18n.translations.en || {}),
      ...announcementTranslations.en,
    };
  }
  renderPage();
  if (window.i18n) window.i18n.updatePage();
}
/**
 * Calculates time ago string.
 * @param {string} dateString ISO date string
 * @returns {string} Time ago representation
 */
function timeAgo(dateString) {
  if (!dateString) return "";
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return "";
  const now = (window.getSystemDate && window.getSystemDate()) || new Date();
  const diffMs = Math.max(0, now - date);
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);
  const lang = window.i18n ? window.i18n.currentLang : "en";
  const t = getAnnTranslations(lang);
  if (diffMins < 1) return t.justNow;
  if (diffMins < 60) return t.timeAgo.replace("{0}", diffMins + " " + t.mins);
  if (diffHours < 24)
    return t.timeAgo.replace("{0}", diffHours + " " + t.hours);
  return t.timeAgo.replace("{0}", diffDays + " " + t.days);
}
/* --- END INITIALIZATION --- */
/* --- START RENDER FUNCTIONS --- */
/**
 * Renders the entire page content based on user role.
 */
function renderPage() {
  const content = document.getElementById("pageContent");
  if (!content) return;
  const userObj = currentAuthUser || { role: currentUserRole };
  const isHR = isAdminOrHrUser(userObj);
  const isPM = isPMUser(userObj);
  const canCreate = canUserCreateAnnouncements(userObj);
  let html = `
        <div class="announcements-header">
            <h1 data-i18n="announcements">Announcements</h1>
            ${canCreate ? `<button class="btn btn-primary btn-new-announcement" onclick="openAnnouncementModal()"><i class="fas fa-plus"></i> <span data-i18n="newAnnouncement">New Announcement</span></button>` : ""}
        </div>
    `;
  if (isHR || isPM) {
    html += renderUserStats(isPM);
  }
  html += `
        <div class="announcements-controls">
            <select class="filter-select" onchange="setFilter(this.value)">
                <option value="all" data-i18n="filterAll" ${currentFilter === "all" ? "selected" : ""}>All</option>
                ${!isHR ? `<option value="unread" data-i18n="filterUnread" ${currentFilter === "unread" ? "selected" : ""}>Unread Only</option>` : ""}
                <option value="high" data-i18n="filterHigh" ${currentFilter === "high" ? "selected" : ""}>High Priority</option>
                <option value="normal" data-i18n="filterNormal" ${currentFilter === "normal" ? "selected" : ""}>Normal Priority</option>
                <option value="low" data-i18n="filterLow" ${currentFilter === "low" ? "selected" : ""}>Low Priority</option>
            </select>
        </div>
        <div class="announcements-list">
            ${renderAnnouncementsList()}
        </div>
    `;
  const modalContainer = document.getElementById("modalContainer");
  const existingAnnModal = document.getElementById("announcementModal");
  const existingDelModal = document.getElementById("deleteModal");
  const existingLightbox = document.getElementById("imageLightboxModal");
  const anyModalOpen = Boolean(
    (existingAnnModal && existingAnnModal.classList.contains("active")) ||
    (existingDelModal && existingDelModal.classList.contains("active")) ||
    (existingLightbox && existingLightbox.classList.contains("active"))
  );
  // If #modalContainer is absent and a modal is currently open inside #pageContent, do not wipe it mid-edit
  if (!modalContainer && anyModalOpen) {
    const listEl = content.querySelector(".announcements-list");
    if (listEl) listEl.innerHTML = renderAnnouncementsList();
    return;
  }
  content.innerHTML = html;

  if (content.dataset && !content.dataset.annDelegated && typeof content.addEventListener === "function") {
    content.dataset.annDelegated = "true";
    content.addEventListener("click", (e) => {
      const target = e.target;
      if (!target || typeof target.closest !== "function") return;
      const actionEl = target.closest("[data-ann-action]");
      if (!actionEl) return;
      const action = actionEl.dataset.annAction;
      const annId = actionEl.dataset.annId;
      if (!annId) return;
      if (action === "edit") {
        openAnnouncementModal(annId);
      } else if (action === "delete") {
        openDeleteModal(annId);
      } else if (action === "lightbox") {
        openImageLightbox(annId);
      } else if (action === "toggle-expand") {
        toggleExpand(annId);
      } else if (action === "mark-read") {
        markAsRead(annId);
      }
    });
  }

  const hasAnnModal = Boolean(document.getElementById("announcementModal"));
  if (!hasAnnModal || (!anyModalOpen && modalContainer)) {
    let modalsHtml = renderLightboxModal();
    if (canCreate) {
      modalsHtml += renderModals();
    }
    if (modalContainer) {
      modalContainer.innerHTML = modalsHtml;
    } else if (!hasAnnModal) {
      content.insertAdjacentHTML("beforeend", modalsHtml);
    }
  }
}
/**
 * Renders Statistics cards for HR or PM.
 * @param {boolean} isPM
 * @returns {string} HTML string for stats
 */
function renderUserStats(isPM = false) {
  const visible = getVisibleAnnouncements();
  const total = visible.length;
  const highPriority = visible.filter((a) => a.priority === "high").length;
  const now = (window.getSystemDate && window.getSystemDate()) || new Date();
  const thisMonth = visible.filter((a) => {
    const d = new Date(a.createdAt);
    return (
      !isNaN(d.getTime()) &&
      d.getMonth() === now.getMonth() &&
      d.getFullYear() === now.getFullYear()
    );
  }).length;
  return `
        <div class="stats-grid">
            <div class="stat-card">
                <div class="stat-value">${total}</div>
                <div class="stat-label" data-i18n="totalAnnouncements">Total Announcements</div>
            </div>
            <div class="stat-card">
                <div class="stat-value">${highPriority}</div>
                <div class="stat-label" data-i18n="highPriority">High Priority</div>
            </div>
            <div class="stat-card">
                <div class="stat-value">${thisMonth}</div>
                <div class="stat-label" data-i18n="thisMonth">This Month</div>
            </div>
        </div>
    `;
}
/**
 * Backwards compatibility for renderHRStats
 */
function renderHRStats() {
  return renderUserStats(false);
}
/**
 * Evaluates whether a given user role is included in the announcement target scope.
 * @param {string} annTarget Target audience identifier
 * @param {string} userRole Current user's role
 * @returns {boolean} True if the user can view the announcement based on role
 */
function isUserInTargetAudience(annTarget, userRole) {
  if (!annTarget || annTarget === "all" || annTarget === "line_team") return true;
  const r = getNormalizedRole(userRole);
  const isHR = r === "hr";
  const isAdmin = r === "admin";
  const isGM = r === "general_manager";
  if (annTarget === "hr_admin" || annTarget === "hr") {
    return isHR || isAdmin;
  }
  if (isHR || isAdmin || isGM) return true;
  const isRep = r === "medical_rep";
  const isDM = r === "district_manager";
  const isLM = r === "line_manager";
  const isBU = r === "business_unit";
  if (annTarget === "dm_lm_bu") {
    return isDM || isLM || isBU;
  }
  if (annTarget === "lm_bu") {
    return isLM || isBU;
  }
  if (annTarget === "bu") {
    return isBU;
  }
  if (annTarget === "rep" || annTarget === "sales") {
    return isRep;
  }
  return annTarget === r;
}
/**
 * Checks whether an announcement is visible to the given user,
 * taking into account publication status, line scoping, and role target.
 * @param {Object} ann Announcement object
 * @param {Object} user User object
 * @returns {boolean}
 */
function isAnnouncementVisibleToUser(ann, user) {
  if (!ann || !user) return false;
  const role = getNormalizedRole(user);
  const isAdmin = role === "admin";
  const isHR = role === "hr";
  const isAuthor = Boolean(ann.createdBy && ann.createdBy === user.id);
  // Draft check: only author or Admin/HR can see unpublished announcements
  if (!ann.published && !isAuthor && !isAdmin && !isHR) {
    return false;
  }
  // 1. Line Scoping Check:
  // If announcement is scoped to a specific product line (targetLineId):
  if (ann.targetLineId) {
    // Admin and HR have global oversight; GM is scoped to subordinates' product lines
    if (!isAdmin && !isHR && !isAuthor) {
      const uLines = getUserLineIds(user);
      // Strictly hidden if the user does NOT belong to this product line
      if (!uLines.includes(ann.targetLineId)) {
        return false;
      }
    }
  }
  // 2. Target Audience Check (Reps, DMs, LMs, BU, GM, HR, etc.)
  if (!isAdmin && !isHR && !isAuthor) {
    if (!isUserInTargetAudience(ann.target, role)) {
      return false;
    }
  }
  return true;
}
/**
 * Returns all announcements visible to currentAuthUser.
 * @returns {Array}
 */
function getVisibleAnnouncements() {
  const user = currentAuthUser || { id: currentUserId, role: currentUserRole, name: currentUserName };
  return announcements.filter((a) => isAnnouncementVisibleToUser(a, user));
}
/**
 * Renders the list of announcements.
 * @returns {string} HTML string for announcement list
 */
function renderAnnouncementsList() {
  const visible = getVisibleAnnouncements();
  let filtered = visible.filter((a) => {
    const readList = Array.isArray(a.readBy) ? a.readBy : [];
    if (currentFilter === "unread") return a.createdBy !== currentUserId && !readList.includes(currentUserId);
    if (
      currentFilter === "high" ||
      currentFilter === "normal" ||
      currentFilter === "low"
    ) {
      return a.priority === currentFilter;
    }
    return true;
  });
  filtered.sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
  if (filtered.length === 0) {
    return `<div class="empty-state" data-i18n="noAnnouncements">No announcements found.</div>`;
  }
  return filtered.map((ann) => renderAnnouncementCard(ann)).join("");
}
/**
 * Renders a single announcement card.
 * @param {Object} ann Announcement object
 * @returns {string} HTML string for the card
 */
function renderAnnouncementCard(ann) {
  const isHR = isAdminOrHrUser(currentAuthUser || { role: currentUserRole });
  const isAuthor = Boolean(ann.createdBy && ann.createdBy === currentUserId);
  const isPM = isPMUser(currentAuthUser || { role: currentUserRole });
  const canManageCard = isHR || (isPM && isAuthor);
  const safeId = _esc(ann.id || "");
  const rawPriority = ALLOWED_PRIORITIES.includes(ann.priority) ? ann.priority : "normal";
  const safePriority = _esc(rawPriority);
  const readBy = Array.isArray(ann.readBy) ? ann.readBy : [];
  const isRead = Boolean(currentUserId && readBy.includes(currentUserId));
  const isExpanded = expandedCards.has(ann.id);
  const lang = window.i18n ? window.i18n.currentLang : "en";
  const t = getAnnTranslations(lang);
  const title = _esc(ann.title || ann.titleAr || "");
  const body = _esc(ann.body || ann.bodyAr || "");
  const authorObj = (ann.createdBy && window.store && window.store.users && typeof window.store.users.getById === "function")
    ? window.store.users.getById(ann.createdBy)
    : null;
  const authorName = _esc((authorObj && authorObj.name) || ann.createdByName || "HR Department");
  const validatedImg = safeImageUrl(ann.image);
  const safeImage = validatedImg ? _esc(validatedImg) : "";
  const priorityClass = `priority-${safePriority}`;
  const unreadClass = !isRead && !isHR && !isAuthor ? "unread" : "";
  const priorityIcon =
    rawPriority === "high"
      ? "exclamation-circle"
      : rawPriority === "normal"
        ? "info-circle"
        : "circle";
  const priorityKey = "priority" + rawPriority.charAt(0).toUpperCase() + rawPriority.slice(1);
  const priorityLabel = _esc(t[priorityKey] || rawPriority);
  const targetKeyMap = {
    all: "targetAll",
    line_team: "targetLineTeam",
    dm_lm_bu: "targetDmLmBu",
    lm_bu: "targetLmBu",
    bu: "targetBu",
    rep: "targetRep",
    sales: "targetRep",
    hr_admin: "targetHrAdmin",
    hr: "targetHrAdmin"
  };
  const targetKey = targetKeyMap[ann.target] || "targetAll";
  const targetLabel = _esc(t[targetKey] || announcementTranslations.en[targetKey] || "All Company");
  let lineBadgeHtml = "";
  if (ann.targetLineId) {
    const lineName = getProductLineName(ann.targetLineId);
    const scopeTpl = t.lineScopeBadge || "Line: {0}";
    lineBadgeHtml = `<span class="badge badge-line"><i class="fas fa-layer-group"></i> ${scopeTpl.replace("{0}", _esc(lineName))}</span>`;
  }
  return `
        <div class="announcement-card ${priorityClass} ${unreadClass}" id="card-${safeId}">
            <div class="card-header">
                <div class="badges">
                    <span class="badge badge-${safePriority}">
                        <i class="fas fa-${priorityIcon}"></i> <span data-i18n="${priorityKey}">${priorityLabel}</span>
                    </span>
                    ${lineBadgeHtml}
                    <span class="badge badge-target">
                        <i class="fas fa-bullseye"></i> ${targetLabel}
                    </span>
                    ${!ann.published ? `<span class="badge bg-warning text-dark border border-warning-subtle"><i class="fas fa-file-alt"></i> Draft</span>` : ""}
                    ${!isRead && !isHR && !isAuthor ? `<span class="badge badge-new" data-i18n="new">NEW</span>` : ""}
                </div>
                ${
                  canManageCard
                    ? `
                <div class="actions">
                    <button type="button" class="btn-icon" data-ann-action="edit" data-ann-id="${safeId}" title="Edit"><i class="fas fa-edit"></i></button>
                    <button type="button" class="btn-icon text-danger" data-ann-action="delete" data-ann-id="${safeId}" title="Delete"><i class="fas fa-trash"></i></button>
                </div>
                `
                    : ""
                }
            </div>
            <h3 class="card-title">${title}</h3>
            <div class="card-meta">
                <span><i class="fas fa-user"></i> ${authorName}</span>
                <span><i class="fas fa-clock"></i> ${timeAgo(ann.createdAt)}</span>
                ${canManageCard ? `<span title="Read by"><i class="fas fa-eye"></i> ${readBy.length}</span>` : ""}
            </div>
            ${
              safeImage
                ? `
            <div class="announcement-image-box" data-ann-action="lightbox" data-ann-id="${safeId}" title="Click to view image">
                <img src="${safeImage}" alt="${title}" class="announcement-image" loading="lazy" />
            </div>
            `
                : ""
            }
            <div class="card-body ${isExpanded ? "expanded" : "collapsed"}" style="white-space: pre-line;">${body}</div>
            <div class="card-footer">
                <button type="button" class="btn btn-text" data-ann-action="toggle-expand" data-ann-id="${safeId}">
                    <span data-i18n="${isExpanded ? "readLess" : "readMore"}">${isExpanded ? "Read Less" : "Read More"}</span>
                    <i class="fas fa-chevron-${isExpanded ? "up" : "down"}"></i>
                </button>
                ${!isRead && !isHR && !isAuthor ? `<button type="button" class="btn btn-outline-primary btn-sm" data-ann-action="mark-read" data-ann-id="${safeId}" data-i18n="markAsRead">Mark as Read</button>` : ""}
            </div>
        </div>
    `;
}
/**
 * Renders modals (Create/Edit and Delete).
 * @returns {string} HTML string for modals
 */
function renderModals() {
  return `
        <!-- Create/Edit Modal -->
        <div class="modal-overlay" id="announcementModal" onclick="if(event.target === this) closeModal('announcementModal')">
            <div class="modal-content large">
                <div class="modal-header">
                    <h2 id="modalTitle" data-i18n="createAnnouncement">Create Announcement</h2>
                    <button class="btn-close" onclick="closeModal('announcementModal')" aria-label="Close"><i class="fas fa-times"></i></button>
                </div>
                <div class="modal-body">
                    <form id="announcementForm">
                        <div class="form-group">
                            <label data-i18n="title">Title</label>
                            <input type="text" id="annTitle" class="form-control" required placeholder="Enter announcement title">
                        </div>
                        <div class="form-group">
                            <label data-i18n="body">Body</label>
                            <textarea id="annBody" class="form-control" rows="4" required placeholder="Enter announcement details"></textarea>
                        </div>
                        <div class="form-row">
                            <div class="form-group">
                                <label data-i18n="priority">Priority</label>
                                <select id="annPriority" class="form-control">
                                    <option value="high" data-i18n="priorityHigh">High</option>
                                    <option value="normal" data-i18n="priorityNormal" selected>Normal</option>
                                    <option value="low" data-i18n="priorityLow">Low</option>
                                </select>
                            </div>
                            <div class="form-group">
                                <label data-i18n="targetAudience">Target Audience</label>
                                <select id="annTarget" class="form-control">
                                    <option value="all" data-i18n="targetAll">All Company</option>
                                    <option value="line_team" data-i18n="targetLineTeam">All Line Team (Reps, DMs, LMs, BU, PM)</option>
                                    <option value="dm_lm_bu" data-i18n="targetDmLmBu">District Manager, Line Manager & Business Unit Head</option>
                                    <option value="lm_bu" data-i18n="targetLmBu">Line Manager & Business Unit Head</option>
                                    <option value="bu" data-i18n="targetBu">Business Unit Head Only</option>
                                    <option value="rep" data-i18n="targetRep">Medical Representative Only</option>
                                    <option value="hr_admin" data-i18n="targetHrAdmin">Human Resources & Administration Only</option>
                                </select>
                            </div>
                        </div>
                        <div class="form-group" id="annLineGroup">
                            <label data-i18n="targetLine">Product Line Scope</label>
                            <select id="annTargetLine" class="form-control">
                                <option value="" data-i18n="allLines">All Lines (Company-wide)</option>
                            </select>
                            <small class="form-text text-muted" id="annLineHint" style="display:block; margin-top:4px; font-size:0.8rem;"></small>
                        </div>
                        <div class="form-group">
                            <label data-i18n="imageOptional">Announcement Image (Optional)</label>
                            <input type="file" id="annImageInput" accept="image/jpeg,image/png,image/webp,image/gif" class="hidden-file-input" onchange="handleImageSelect(event)">
                            <div class="image-upload-dropzone" id="annImageUploadDropzone" onclick="document.getElementById('annImageInput').click()">
                                <i class="fas fa-cloud-upload-alt upload-icon"></i>
                                <span class="upload-text" data-i18n="uploadImage">Upload Image</span>
                                <span class="upload-hint" data-i18n="imageHint">Click or drag & drop (JPG, PNG, WebP)</span>
                            </div>
                            <div class="image-preview-container d-none" id="annImagePreviewContainer">
                                <img id="annImagePreview" src="" alt="Preview" class="image-preview-img">
                                <div class="preview-actions">
                                    <button type="button" class="btn-change-image" onclick="document.getElementById('annImageInput').click()" data-i18n="uploadImage">Change</button>
                                    <button type="button" class="btn-remove-image" onclick="removeAnnouncementImage()" data-i18n="removeImage">Remove</button>
                                </div>
                            </div>
                        </div>
                        <div class="form-group checkbox-group">
                            <input type="checkbox" id="annPublish" checked>
                            <label for="annPublish" data-i18n="publishNow">Publish Immediately</label>
                        </div>
                    </form>
                </div>
                <div class="modal-footer">
                    <button class="btn btn-secondary" onclick="closeModal('announcementModal')" data-i18n="cancel">Cancel</button>
                    <button class="btn btn-primary" id="btnSaveAnnouncement" onclick="saveAnnouncement()" data-i18n="save">Save</button>
                </div>
            </div>
        </div>
        <!-- Delete Modal -->
        <div class="modal-overlay" id="deleteModal" onclick="if(event.target === this) closeModal('deleteModal')">
            <div class="modal-content">
                <div class="modal-header">
                    <h2 data-i18n="deleteConfirmTitle">Delete Announcement</h2>
                    <button class="btn-close" onclick="closeModal('deleteModal')" aria-label="Close"><i class="fas fa-times"></i></button>
                </div>
                <div class="modal-body">
                    <p data-i18n="deleteConfirmMsg">Are you sure you want to delete this announcement?</p>
                </div>
                <div class="modal-footer">
                    <button class="btn btn-secondary" onclick="closeModal('deleteModal')" data-i18n="cancel">Cancel</button>
                    <button class="btn btn-danger" onclick="confirmDelete()" data-i18n="delete">Delete</button>
                </div>
            </div>
        </div>
    `;
}
/**
 * Renders the lightbox modal for full-size image viewing.
 * @returns {string} HTML string for lightbox modal
 */
function renderLightboxModal() {
  return `
        <!-- Image Lightbox Modal -->
        <div class="modal-overlay lightbox-overlay" id="imageLightboxModal" onclick="if(event.target === this) closeImageLightbox()">
            <div class="lightbox-content">
                <button class="btn-close lightbox-close" onclick="closeImageLightbox()" aria-label="Close"><i class="fas fa-times"></i></button>
                <img id="lightboxImage" src="" alt="Announcement Image" class="lightbox-img" />
            </div>
        </div>
    `;
}
/* --- END RENDER FUNCTIONS --- */
/* --- START ACTION FUNCTIONS --- */
/**
 * Sets the current filter and re-renders.
 * @param {string} val Filter value
 */
function setFilter(val) {
  const allowedFilters = ["all", "unread", "high", "normal", "low"];
  currentFilter = allowedFilters.includes(val) ? val : "all";
  renderPage();
  if (window.i18n) window.i18n.updatePage();
}
/**
 * Toggles expanded state of a card.
 * @param {string} id Announcement ID
 */
function toggleExpand(id) {
  if (expandedCards.has(id)) {
    expandedCards.delete(id);
  } else {
    expandedCards.add(id);
  }
  renderPage();
  if (window.i18n) window.i18n.updatePage();
}
/**
 * Marks an announcement as read.
 * @param {string} id Announcement ID
 */
function markAsRead(id) {
  if (!currentUserId) return;
  const ann = announcements.find((a) => a.id === id);
  if (!ann) return;
  const userObj = currentAuthUser || { id: currentUserId, role: currentUserRole };
  if (!isAnnouncementVisibleToUser(ann, userObj)) return;
  if (!Array.isArray(ann.readBy)) ann.readBy = [];
  if (!ann.readBy.includes(currentUserId)) {
    const prevReadBy = ann.readBy.slice();
    ann.readBy.push(currentUserId);
    if (saveAnnouncementsToStorage() === false) {
      ann.readBy = prevReadBy;
      try { localStorage.setItem("pharmaAnnouncements", JSON.stringify(announcements)); } catch (e) {}
      return;
    }
    renderPage();
    if (window.i18n) window.i18n.updatePage();
  }
}
/**
 * Opens Create/Edit modal.
 * @param {string|null} id Announcement ID to edit, or null for new
 */
function openAnnouncementModal(id = null) {
  const userObj = currentAuthUser || { id: currentUserId, role: currentUserRole };
  const isHR = isAdminOrHrUser(userObj);
  const isPM = isPMUser(userObj);
  if (!isHR && !isPM) {
    if (typeof showToast === "function") showToast("Permission Denied: HR/Admin or Product Manager only.", "error");
    return;
  }
  // Refresh PM lines dynamically; Fail-Closed if PM has no assigned product lines
  if (isPM && !isHR) {
    currentUserLineIds = getUserLineIds(userObj);
    if (currentUserLineIds.length === 0) {
      if (typeof showToast === "function") {
        showToast("Cannot create announcement: No product line is assigned to your Product Manager account.", "error");
      }
      return;
    }
  }
  // If editing, check if user is allowed to edit this announcement
  let existingAnn = null;
  if (id) {
    existingAnn = announcements.find((a) => a.id === id);
    if (!existingAnn) return;
    const isAuthor = Boolean(existingAnn.createdBy && existingAnn.createdBy === currentUserId);
    if (!isHR && !isAuthor) {
      if (typeof showToast === "function") showToast("Permission Denied: You can only edit your own announcements.", "error");
      return;
    }
  }
  editAnnouncementId = id;
  imageLoadSeq++;
  const saveBtn = document.getElementById("btnSaveAnnouncement");
  if (saveBtn) saveBtn.disabled = false;
  const modal = document.getElementById("announcementModal");
  const titleEl = document.getElementById("modalTitle");
  const lineSelect = document.getElementById("annTargetLine");
  const targetSelect = document.getElementById("annTarget");
  const lineHint = document.getElementById("annLineHint");
  const allLines = getAllProductLines();
  const lang = window.i18n ? window.i18n.currentLang : "en";
  const t = getAnnTranslations(lang);

  // Enforce target audience options (PM cannot target Company-wide "all" or "hr_admin")
  if (targetSelect) {
    const allowedTargetsForUser = (isPM && !isHR)
      ? [
          { v: "line_team", k: "targetLineTeam" },
          { v: "dm_lm_bu", k: "targetDmLmBu" },
          { v: "lm_bu", k: "targetLmBu" },
          { v: "bu", k: "targetBu" },
          { v: "rep", k: "targetRep" },
        ]
      : [
          { v: "all", k: "targetAll" },
          { v: "line_team", k: "targetLineTeam" },
          { v: "dm_lm_bu", k: "targetDmLmBu" },
          { v: "lm_bu", k: "targetLmBu" },
          { v: "bu", k: "targetBu" },
          { v: "rep", k: "targetRep" },
          { v: "hr_admin", k: "targetHrAdmin" },
        ];
    targetSelect.innerHTML = allowedTargetsForUser
      .map((opt) => `<option value="${_esc(opt.v)}" data-i18n="${opt.k}">${_esc(t[opt.k] || opt.v)}</option>`)
      .join("");
  }

  // Enforce PM line scoping rules:
  if (isPM && !isHR) {
    const pmLines = allLines.filter((l) => currentUserLineIds.includes(l.id));
    const pmLineOptions = pmLines.length > 0
      ? pmLines.map((l) => `<option value="${_esc(l.id)}">${_esc(l.name)}</option>`).join("")
      : currentUserLineIds.map((lid) => `<option value="${_esc(lid)}">${_esc(getProductLineName(lid))}</option>`).join("");
    if (lineSelect) {
      lineSelect.innerHTML = pmLineOptions;
      const defaultPmLine = (existingAnn && existingAnn.targetLineId && currentUserLineIds.includes(existingAnn.targetLineId))
        ? existingAnn.targetLineId
        : currentUserLineIds[0];
      lineSelect.value = defaultPmLine;
      lineSelect.disabled = currentUserLineIds.length <= 1;
    }
    if (lineHint) {
      const pmLineNames = currentUserLineIds.map((lid) => getProductLineName(lid) || lid).join(", ");
      const pmNotice = t.pmLineNotice || "This announcement will only be visible to team members within your product line ({0}).";
      lineHint.textContent = pmNotice.replace("{0}", pmLineNames);
      lineHint.style.color = "var(--primary, #0d6efd)";
    }
  } else {
    // HR / Admin can choose any line or company-wide
    if (lineSelect) {
      const allLinesLabel = _esc(t.allLines || "All Lines (Company-wide)");
      lineSelect.innerHTML = `<option value="">${allLinesLabel}</option>` +
        allLines.map((l) => `<option value="${_esc(l.id)}">${_esc(l.name)}</option>`).join("");
      lineSelect.disabled = false;
    }
    if (lineHint) {
      lineHint.textContent = "";
    }
  }

  if (existingAnn) {
    document.getElementById("annTitle").value = existingAnn.title || existingAnn.titleAr || "";
    document.getElementById("annBody").value = existingAnn.body || existingAnn.bodyAr || "";
    document.getElementById("annPriority").value = ALLOWED_PRIORITIES.includes(existingAnn.priority) ? existingAnn.priority : "normal";
    if (targetSelect) {
      const normalizedLegacyTarget = existingAnn.target === "hr" ? "hr_admin" : (existingAnn.target === "sales" ? "rep" : (existingAnn.target || "all"));
      const existingTarget = (isPM && !isHR && !PM_ALLOWED_TARGETS.includes(normalizedLegacyTarget)) ? "line_team" : normalizedLegacyTarget;
      targetSelect.value = existingTarget;
    }
    if (lineSelect && !isPM) {
      const targetLid = existingAnn.targetLineId || "";
      if (targetLid && !Array.from(lineSelect.options || []).some((o) => o.value === targetLid)) {
        const opt = document.createElement("option");
        opt.value = targetLid;
        opt.textContent = getProductLineName(targetLid) || targetLid;
        lineSelect.appendChild(opt);
      }
      lineSelect.value = targetLid;
    }
    document.getElementById("annPublish").checked = existingAnn.published !== false;
    currentAnnouncementImage = existingAnn.image ? safeImageUrl(existingAnn.image) || null : null;
    if (titleEl) {
      titleEl.setAttribute("data-i18n", "editAnnouncement");
      titleEl.textContent = t.editAnnouncement;
    }
  } else {
    const form = document.getElementById("announcementForm");
    if (form) form.reset();
    currentAnnouncementImage = null;
    if (isPM && !isHR && lineSelect) {
      lineSelect.value = currentUserLineIds[0] || "";
    }
    if (isPM && !isHR && targetSelect) {
      targetSelect.value = "line_team";
    }
    if (titleEl) {
      titleEl.setAttribute("data-i18n", "createAnnouncement");
      titleEl.textContent = t.createAnnouncement;
    }
  }
  const fileInput = document.getElementById("annImageInput");
  if (fileInput) fileInput.value = "";
  renderImagePreview();
  setupDragAndDrop();
  if (modal) {
    modal.classList.add("active");
    modal.style.display = "flex";
    modal.scrollTop = 0;
    const modalBody = modal.querySelector(".modal-body");
    if (modalBody) modalBody.scrollTop = 0;
  }
  document.body.style.overflow = "hidden";
}
/**
 * Handles image selection from file input.
 * @param {Event} event File input change event
 */
function handleImageSelect(event) {
  const file = event && event.target && event.target.files && event.target.files[0];
  if (!file) return;
  const mime = String(file.type || "").toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(mime)) {
    const msg = "Please select a valid JPG, PNG, WebP, or GIF image file.";
    if (typeof showToast === "function") showToast(msg, "warning");
    else if (typeof window.showToast === "function") window.showToast(msg, "warning");
    if (event.target) event.target.value = "";
    return;
  }
  // File size guard (max 2MB)
  const MAX_IMAGE_SIZE = 2 * 1024 * 1024;
  if (file.size > MAX_IMAGE_SIZE) {
    const sizeMsg = "Image file size exceeds 2MB limit. Please select a smaller image.";
    if (typeof showToast === "function") showToast(sizeMsg, "warning");
    else if (typeof window.showToast === "function") window.showToast(sizeMsg, "warning");
    if (event.target) event.target.value = "";
    return;
  }

  const saveBtn = document.getElementById("btnSaveAnnouncement");
  if (saveBtn) saveBtn.disabled = true;

  const seq = ++imageLoadSeq;
  const reader = new FileReader();
  reader.onerror = function () {
    if (seq !== imageLoadSeq) return;
    if (saveBtn) saveBtn.disabled = false;
  };
  reader.onload = function (e) {
    if (seq !== imageLoadSeq) return;
    const rawDataUrl = e.target.result;
    const img = new Image();
    img.onload = function () {
      if (seq !== imageLoadSeq) return;
      const maxDim = 700;
      let width = img.width;
      let height = img.height;
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      currentAnnouncementImage = safeImageUrl(canvas.toDataURL("image/jpeg", 0.70)) || null;
      renderImagePreview();
      if (saveBtn) saveBtn.disabled = false;
    };
    img.onerror = function () {
      if (seq !== imageLoadSeq) return;
      const errMsg = "Could not load selected image. Please choose a valid image file.";
      if (typeof showToast === "function") showToast(errMsg, "warning");
      else if (typeof window.showToast === "function") window.showToast(errMsg, "warning");
      if (event.target) event.target.value = "";
      if (saveBtn) saveBtn.disabled = false;
    };
    img.src = rawDataUrl;
  };
  reader.readAsDataURL(file);
}
/**
 * Removes the selected image from the announcement form.
 */
function removeAnnouncementImage() {
  imageLoadSeq++;
  currentAnnouncementImage = null;
  const input = document.getElementById("annImageInput");
  if (input) input.value = "";
  const saveBtn = document.getElementById("btnSaveAnnouncement");
  if (saveBtn) saveBtn.disabled = false;
  renderImagePreview();
}
/**
 * Updates the image preview UI in the form modal.
 */
function renderImagePreview() {
  const previewContainer = document.getElementById("annImagePreviewContainer");
  const dropzone = document.getElementById("annImageUploadDropzone");
  const previewImg = document.getElementById("annImagePreview");
  const safeSrc = safeImageUrl(currentAnnouncementImage);
  if (safeSrc) {
    if (previewImg) previewImg.src = safeSrc;
    if (previewContainer) {
      previewContainer.classList.remove("d-none");
      previewContainer.style.display = "block";
    }
    if (dropzone) {
      dropzone.classList.add("d-none");
      dropzone.style.display = "none";
    }
  } else {
    if (previewImg) previewImg.src = "";
    if (previewContainer) {
      previewContainer.classList.add("d-none");
      previewContainer.style.display = "none";
    }
    if (dropzone) {
      dropzone.classList.remove("d-none");
      dropzone.style.display = "flex";
    }
  }
}
/**
 * Sets up drag-and-drop support for the image upload area (bound once).
 */
function setupDragAndDrop() {
  const dropzone = document.getElementById("annImageUploadDropzone");
  if (!dropzone) return;
  if (dropzone.dataset && dropzone.dataset.dndBound === "true") return;
  if (dropzone.dataset) dropzone.dataset.dndBound = "true";
  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropzone.classList.add("dragover");
  });
  dropzone.addEventListener("dragleave", () => {
    dropzone.classList.remove("dragover");
  });
  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("dragover");
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleImageSelect({ target: { files: e.dataTransfer.files } });
    }
  });
}
/**
 * Opens image lightbox for viewing full-size announcement image.
 * @param {string} idOrSrc Image source URL / DataURL or Announcement ID
 */
function openImageLightbox(idOrSrc) {
  const lightbox = document.getElementById("imageLightboxModal");
  const lightboxImg = document.getElementById("lightboxImage");
  if (lightbox && lightboxImg) {
    let resolvedSrc = "";
    if (typeof idOrSrc === "string") {
      const byId = announcements.find((a) => a.id === idOrSrc);
      if (byId) {
        const userObj = currentAuthUser || { id: currentUserId, role: currentUserRole };
        if (!isAnnouncementVisibleToUser(byId, userObj)) return;
        resolvedSrc = byId.image || "";
      } else {
        resolvedSrc = idOrSrc;
      }
    }
    const safeSrc = safeImageUrl(resolvedSrc);
    if (!safeSrc) return;
    lightboxImg.src = safeSrc;
    lightbox.classList.add("active");
    lightbox.style.display = "flex";
    document.body.style.overflow = "hidden";
  }
}
/**
 * Closes image lightbox modal.
 */
function closeImageLightbox() {
  const lightbox = document.getElementById("imageLightboxModal");
  const lightboxImg = document.getElementById("lightboxImage");
  if (lightbox) {
    lightbox.classList.remove("active");
    lightbox.classList.remove("show");
    lightbox.style.display = "none";
  }
  if (lightboxImg) lightboxImg.src = "";
  document.body.style.overflow = "";
}
/**
 * Closes a modal.
 * @param {string} modalId ID of the modal
 */
function closeModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) {
    modal.classList.remove("active");
    modal.classList.remove("show");
    modal.style.display = "none";
  }
  if (modalId === "announcementModal" || modalId === "deleteModal") {
    editAnnouncementId = null;
  }
  if (modalId === "announcementModal") {
    imageLoadSeq++;
    const saveBtn = document.getElementById("btnSaveAnnouncement");
    if (saveBtn) saveBtn.disabled = false;
  }
  document.body.style.overflow = "";
}
/**
 * Saves announcement (create or update).
 */
function saveAnnouncement() {
  const saveBtn = document.getElementById("btnSaveAnnouncement") || document.querySelector("#announcementModal .btn-primary");
  if (saveBtn && saveBtn.disabled) return;
  const userObj = currentAuthUser || { id: currentUserId, role: currentUserRole };
  const isHR = isAdminOrHrUser(userObj);
  const isPM = isPMUser(userObj);
  if (!isHR && !isPM) {
    if (typeof showToast === "function") showToast("Permission Denied: HR/Admin or Product Manager only.", "error");
    return;
  }
  const title = (document.getElementById("annTitle")?.value || "").trim();
  const body = (document.getElementById("annBody")?.value || "").trim();
  if (title.length > 200) {
    const msg = "Title cannot exceed 200 characters.";
    if (typeof showToast === "function") showToast(msg, "warning");
    else if (typeof window.showToast === "function") window.showToast(msg, "warning");
    return;
  }
  if (body.length > 5000) {
    const msg = "Announcement body cannot exceed 5000 characters.";
    if (typeof showToast === "function") showToast(msg, "warning");
    else if (typeof window.showToast === "function") window.showToast(msg, "warning");
    return;
  }
  if (saveBtn) saveBtn.disabled = true;
  try {
    const rawPriority = document.getElementById("annPriority")?.value;
  const rawTarget = document.getElementById("annTarget")?.value;
  const published = Boolean(document.getElementById("annPublish")?.checked);

  const priority = ALLOWED_PRIORITIES.includes(rawPriority) ? rawPriority : "normal";
  let target = ALLOWED_TARGETS.includes(rawTarget) ? rawTarget : "all";
  let targetLineId = null;

  if (isPM && !isHR) {
    // PM announcements are STRICTLY scoped to their assigned product line(s) — Fail-Closed!
    currentUserLineIds = getUserLineIds(userObj);
    if (currentUserLineIds.length === 0) {
      if (typeof showToast === "function") {
        showToast("Permission Denied: No product line is assigned to your Product Manager account.", "error");
      }
      return;
    }
    const selectedLine = document.getElementById("annTargetLine") ? document.getElementById("annTargetLine").value : "";
    targetLineId = (selectedLine && currentUserLineIds.includes(selectedLine)) ? selectedLine : currentUserLineIds[0];
    if (!targetLineId) {
      if (typeof showToast === "function") showToast("Permission Denied: Valid product line is required.", "error");
      return;
    }
    if (!PM_ALLOWED_TARGETS.includes(target)) {
      target = "line_team";
    }
  } else {
    // HR / Admin can target a specific line or leave null for all lines
    const lineVal = document.getElementById("annTargetLine") ? document.getElementById("annTargetLine").value : "";
    targetLineId = lineVal || null;
  }

  if (!title || !body) {
    const msg = "Please fill all required fields.";
    if (typeof showToast === "function") showToast(msg, "warning");
    else if (typeof window.showToast === "function") window.showToast(msg, "warning");
    return;
  }

  const safeImg = currentAnnouncementImage ? (safeImageUrl(currentAnnouncementImage) || null) : null;
  const prevAnnouncements = announcements.slice();
  let savedAnnouncement = null;
  let wasPublishedBefore = false;

  if (editAnnouncementId) {
    const index = announcements.findIndex((a) => a.id === editAnnouncementId);
    if (index === -1) {
      const missingMsg = "This announcement no longer exists.";
      if (typeof showToast === "function") showToast(missingMsg, "warning");
      else if (typeof window.showToast === "function") window.showToast(missingMsg, "warning");
      closeModal("announcementModal");
      renderPage();
      return;
    }
    const existing = announcements[index];
    const isAuthor = Boolean(existing.createdBy && existing.createdBy === currentUserId);
    if (!isHR && !isAuthor) {
      if (typeof showToast === "function") showToast("Permission Denied: You cannot modify this announcement.", "error");
      return;
    }
    wasPublishedBefore = Boolean(existing.published);
    announcements[index] = {
      ...existing,
      title,
      titleAr: title,
      body,
      bodyAr: body,
      priority,
      target,
      targetLineId: isPM && !isHR ? targetLineId : (targetLineId || null),
      published,
      image: safeImg,
    };
    savedAnnouncement = announcements[index];
  } else {
    const newId = (typeof window.genId === "function")
      ? window.genId("ann_")
      : ("ann_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8));
    const newAnn = {
      id: newId,
      title,
      titleAr: title,
      body,
      bodyAr: body,
      priority,
      target,
      targetLineId: targetLineId,
      published,
      image: safeImg,
      createdBy: currentUserId,
      createdByName: currentUserName || "HR Department",
      createdByRole: currentUserRole,
      createdAt: new Date().toISOString(),
      readBy: currentUserId ? [currentUserId] : [],
    };
    announcements = [newAnn, ...announcements];
    savedAnnouncement = newAnn;
  }

  if (!saveAnnouncementsToStorage()) {
    announcements = prevAnnouncements;
    if (window.MASTER_DATA) window.MASTER_DATA.announcements = prevAnnouncements;
    try { localStorage.setItem("pharmaAnnouncements", JSON.stringify(prevAnnouncements)); } catch (e) {}
    return;
  }
  // Notify only on first publish: a brand-new published announcement, or a
  // draft being published. Plain edits do not re-notify everyone.
  if (savedAnnouncement && savedAnnouncement.published && !wasPublishedBefore) {
    notifyAnnouncementAudience(savedAnnouncement);
  }
  editAnnouncementId = null;
  closeModal("announcementModal");
  renderPage();
  if (window.i18n) window.i18n.updatePage();
  } finally {
    if (saveBtn) saveBtn.disabled = false;
  }
}

/**
 * Sends a bell notification to every user this announcement targets,
 * so people learn about it without opening the announcements page.
 */
function notifyAnnouncementAudience(ann) {
  if (!ann || !ann.published) return;
  if (typeof window.addWorkflowNotification !== "function") return;
  const allUsers = (window.store && window.store.users && typeof window.store.users.getAll === "function")
    ? window.store.users.getAll()
    : ((window.MASTER_DATA && window.MASTER_DATA.users) || []);
  allUsers.forEach((u) => {
    if (!u || !u.id || u.id === currentUserId) return;
    if (String(u.status || "Active").toLowerCase() === "inactive") return;
    if (!isAnnouncementVisibleToUser(ann, u)) return;
    window.addWorkflowNotification({
      userId: u.id,
      type: "announcement",
      title: "New Announcement",
      message: ann.title,
      link: "announcements.html",
      icon: "📢",
      badgeClass: "bg-primary",
      actorName: currentUserName || null,
    });
  });
}
/**
 * Opens delete confirmation modal.
 * @param {string} id Announcement ID
 */
function openDeleteModal(id) {
  const userObj = currentAuthUser || { id: currentUserId, role: currentUserRole };
  const isHR = isAdminOrHrUser(userObj);
  const isPM = isPMUser(userObj);
  if (!isHR && !isPM) {
    if (typeof showToast === "function") showToast("Permission Denied: HR/Admin or Product Manager only.", "error");
    return;
  }
  const ann = announcements.find((a) => a.id === id);
  if (!ann) return;
  const isAuthor = Boolean(ann.createdBy && ann.createdBy === currentUserId);
  if (!isHR && !isAuthor) {
    if (typeof showToast === "function") showToast("Permission Denied: You can only delete your own announcements.", "error");
    return;
  }
  editAnnouncementId = id;
  const modal = document.getElementById("deleteModal");
  if (modal) {
    modal.classList.add("active");
    modal.style.display = "flex";
    modal.scrollTop = 0;
  }
  document.body.style.overflow = "hidden";
}
/**
 * Confirms deletion of announcement.
 */
function confirmDelete() {
  const userObj = currentAuthUser || { id: currentUserId, role: currentUserRole };
  const isHR = isAdminOrHrUser(userObj);
  const isPM = isPMUser(userObj);
  if (!isHR && !isPM) return;
  if (editAnnouncementId) {
    const ann = announcements.find((a) => a.id === editAnnouncementId);
    const isAuthor = Boolean(ann && ann.createdBy && ann.createdBy === currentUserId);
    if (!isHR && !isAuthor) return;
    const prevAnnouncements = announcements.slice();
    announcements = announcements.filter((a) => a.id !== editAnnouncementId);
    if (!saveAnnouncementsToStorage()) {
      announcements = prevAnnouncements;
      if (window.MASTER_DATA) window.MASTER_DATA.announcements = prevAnnouncements;
      try { localStorage.setItem("pharmaAnnouncements", JSON.stringify(prevAnnouncements)); } catch (e) {}
      return;
    }
    editAnnouncementId = null;
    closeModal("deleteModal");
    renderPage();
    if (window.i18n) window.i18n.updatePage();
  }
}
/* --- END ACTION FUNCTIONS --- */
document.addEventListener("pharma:storage:synced", () => {
  if (!announcementsInitialized) return;
  if (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.announcements)) {
    announcements = window.MASTER_DATA.announcements.map(normalizeAnnouncementItem).filter(Boolean);
    try {
      localStorage.setItem("pharmaAnnouncements", JSON.stringify(announcements));
    } catch (e) {}
  } else {
    announcements = loadAnnouncements();
  }
  renderPage();
  if (window.i18n) window.i18n.updatePage();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (document.getElementById("announcementModal")?.classList.contains("active")) closeModal("announcementModal");
    if (document.getElementById("deleteModal")?.classList.contains("active")) closeModal("deleteModal");
    if (document.getElementById("imageLightboxModal")?.classList.contains("active")) closeImageLightbox();
  }
});
document.addEventListener("DOMContentLoaded", initAnnouncementsPage);

// Explicit public exports for inline HTML handlers
window.initAnnouncementsPage = initAnnouncementsPage;
window.openAnnouncementModal = openAnnouncementModal;
window.closeModal = closeModal;
window.setFilter = setFilter;
window.saveAnnouncement = saveAnnouncement;
window.handleImageSelect = handleImageSelect;
window.removeAnnouncementImage = removeAnnouncementImage;
window.openDeleteModal = openDeleteModal;
window.confirmDelete = confirmDelete;
window.openImageLightbox = openImageLightbox;
window.closeImageLightbox = closeImageLightbox;
window.toggleExpand = toggleExpand;
window.markAsRead = markAsRead;
})(window);
