/**
 * @file app.js
 * @description Core shared logic, synchronous theme execution, authentication, and universal topbar rendering across all pages.
 */

if (typeof window !== "undefined" && typeof window.DEMO_MODE === "undefined") {
  window.DEMO_MODE = Boolean(window.IS_DEMO_MODE);
}

// ============================================================================
// Immediate Synchronous Theme Engine (Eliminates Flash of Light Theme - FOUC)
// ============================================================================
(function () {
  try {
    const savedTheme = localStorage.getItem("pharmaTheme") || "light";
    document.documentElement.setAttribute("data-theme", savedTheme);
  document.documentElement.setAttribute("data-bs-theme", savedTheme);
  } catch (err) {}
})();

// ============================================================================
// Section 0: HTML Escaping Utility
// Use this whenever free-text a user typed (announcement body, visit comment,
// leave reason, etc.) is inserted into innerHTML, to prevent stored XSS.
// Safe to call on undefined/null - returns an empty string.
// ============================================================================
function escapeHtml(str) {
  if (str === undefined || str === null) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/`/g, "&#96;");
}
window.escapeHtml = escapeHtml;

/**
 * Enterprise XSS Sanitizer (best-effort only): strips executable tags, javascript: urls, and inline event handlers.
 * NOTE: Best-effort only — do NOT use for notification icons or any user-supplied text fields; rely on escapeHtml instead.
 * @param {string} html Raw user input or HTML markup.
 * @returns {string} Clean, safe markup.
 */
function sanitizeHtml(html) {
  if (html === null || html === undefined) return "";
  let clean = String(html);
  // Neutralize script tags and dangerous elements
  clean = clean.replace(/<\s*(script|iframe|object|embed|svg|math|link|style|meta|base)[^>]*>.*?<\s*\/\s*\1\s*>/gis, "");
  clean = clean.replace(/<\s*(script|iframe|object|embed|svg|math|link|style|meta|base)[^>]*\/?>/gis, "");
  // Neutralize all on* event handlers (e.g. onload, onerror, onclick)
  clean = clean.replace(/\son[a-z\-_]+\s*=\s*(?:'[^']*'|"[^"]*"|[^\s>]+)/gis, "");
  // Neutralize javascript: and vbscript: URIs
  clean = clean.replace(/(href|src|action|data)\s*=\s*(['"]?)\s*(?:javascript|vbscript|data\s*:[^,]*html):/gis, "$1=$2about:blank#blocked:");
  return clean;
}
window.sanitizeHtml = sanitizeHtml;

function genId(prefix = "") {
  const safePrefix = typeof prefix === "string" ? prefix : "";
  const rnd = (typeof window !== "undefined" && window.crypto && typeof window.crypto.randomUUID === "function")
    ? window.crypto.randomUUID().replace(/-/g, "").slice(0, 16)
    : (Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
  return safePrefix + rnd;
}
window.genId = genId;

// ============================================================================
// Section 0.4: Dual Anti-Timestamp Tampering Engine (Network Time Protocol)
// Primary: Current Host Origin (window.location.origin HEAD Date header - RFC 7231)
// Monotonic Guard: performance.now() tracks true elapsed time immune to device clock hacks
// ============================================================================
// ============================================================================
// ============================================================================
// Section 8: Theme Management
// ============================================================================
window.updateThemeUI = function (theme) {
  const t =
    theme || document.documentElement.getAttribute("data-theme") || "light";
  const lang = getCurrentLang();
  const isDark = t === "dark";
  const lightText = translations[lang]?.lightMode || "Light";
  const darkText = translations[lang]?.darkMode || "Dark";

  document.querySelectorAll("#themeIcon").forEach((el) => {
    el.innerHTML = isDark ? '<svg class="header-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>' : '<svg class="header-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
  });
  document.querySelectorAll("#themeText").forEach((el) => {
    el.textContent = isDark ? lightText : darkText;
  });
};

window.toggleTheme = function () {
  const currentTheme =
    document.documentElement.getAttribute("data-theme") || "light";
  const newTheme = currentTheme === "dark" ? "light" : "dark";
  
  // Smooth theme transition class
  document.documentElement.classList.add("theme-transitioning");

  document.documentElement.setAttribute("data-theme", newTheme);
  document.documentElement.setAttribute("data-bs-theme", newTheme);
  if (document.body) document.body.setAttribute("data-theme", newTheme);
  try {
    localStorage.setItem("pharmaTheme", newTheme);
  } catch (e) {}
  window.updateThemeUI(newTheme);
  document.dispatchEvent(new CustomEvent("themeChanged", { detail: newTheme }));

  setTimeout(() => {
    document.documentElement.classList.remove("theme-transitioning");
  }, 260);
};

window.initTheme = function () {
  const savedTheme = localStorage.getItem("pharmaTheme") || "light";
  document.documentElement.setAttribute("data-theme", savedTheme);
  if (document.body) document.body.setAttribute("data-theme", savedTheme);
  window.updateThemeUI(savedTheme);
};

// ============================================================================
// Section 8.5: Live Workflow Notification Center
// ============================================================================
window.formatWorkflowNotifTime = function (isoString, lang) {
  if (!isoString) return "";
  try {
    const d = new Date(isoString);
    const now = typeof getSystemDate === "function" ? getSystemDate() : new Date();
    const diffMs = Math.max(0, now - d);
    const diffMins = Math.floor(diffMs / (1000 * 60));
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMins < 1) return "Just now";
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays === 1) return "Yesterday";
    if (diffDays < 7) return `${diffDays}d ago`;
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  } catch (e) {
    return "";
  }
};

window.currentNotifFilter = "all";

const SAFE_NOTIF_LINK = /^[A-Za-z0-9_\-]+\.html(\?[\w=&%.\-]*)?(#[\w\-]*)?$/;
function safeNotifLink(l) {
  return typeof l === "string" && SAFE_NOTIF_LINK.test(l) ? l : "#";
}
window.safeNotifLink = safeNotifLink;

function resolveNotifIcon(item, defaultIconHtml) {
  const raw = item && item.icon;
  if (typeof raw !== "string" || !raw.trim()) return defaultIconHtml;
  if (raw.indexOf("<") !== -1) return defaultIconHtml;
  const trimmed = Array.from(raw.trim()).slice(0, 8).join("");
  return escapeHtml(trimmed);
}

function getSessionUserId() {
  let u = typeof window !== "undefined" && typeof window.checkAuth === "function" ? window.checkAuth() : null;
  if (!u && typeof window !== "undefined" && window.DEMO_MODE === true && window.MASTER_DATA) {
    u = window.MASTER_DATA.currentUser;
  }
  return u && u.id ? u.id : null;
}

window.updateWorkflowNotifUI = function () {
  const userId = getSessionUserId();

  const unread = !userId
    ? 0
    : (window.store && window.store.notifications)
      ? window.store.notifications.getUnreadCount(userId)
      : ((window.MASTER_DATA && window.MASTER_DATA.notifications) || []).filter(
          (n) => (n.userId === userId || n.userId === "all") && !n.read && !(Array.isArray(n.readBy) && n.readBy.includes(userId))
        ).length;

  document.querySelectorAll("#topbarNotifBadge").forEach((badgeEl) => {
    badgeEl.textContent = unread > 99 ? "99+" : unread;
    badgeEl.style.display = unread > 0 ? "inline-flex" : "none";
  });

  const dropdown = document.getElementById("workflowNotifDropdown");
  if (dropdown && dropdown.style.display === "block") {
    window.renderWorkflowNotifContent(window.currentNotifFilter || "all");
  }
};

window.toggleWorkflowNotifDropdown = function (event) {
  if (event) {
    event.stopPropagation();
    event.preventDefault();
  }
  const dropdown = document.getElementById("workflowNotifDropdown");
  if (!dropdown) return;

  const isHidden = dropdown.style.display === "none" || !dropdown.style.display;
  if (isHidden) {
    window.renderWorkflowNotifContent(window.currentNotifFilter || "all");
    dropdown.style.display = "block";
  } else {
    dropdown.style.display = "none";
  }
};

window.renderWorkflowNotifContent = function (filter = "all") {
  window.currentNotifFilter = filter;
  const container = document.getElementById("workflowNotifDropdown");
  if (!container) return;

  if (container.dataset && !container.dataset.notifBound && typeof container.addEventListener === "function") {
    container.dataset.notifBound = "true";
    container.addEventListener("click", function (e) {
      const target = e.target;
      if (!target || typeof target.closest !== "function") return;
      const deleteBtn = target.closest('[data-notif-action="delete"]');
      if (deleteBtn) {
        const itemEl = deleteBtn.closest("[data-notif-id]");
        const id = itemEl && itemEl.dataset ? itemEl.dataset.notifId : null;
        if (id) window.deleteWorkflowNotif(e, id);
        return;
      }
      const openEl = target.closest('[data-notif-action="open"]');
      if (openEl) {
        if (openEl.classList && openEl.classList.contains("notif-btn-open")) {
          e.stopPropagation();
        }
        const itemEl = openEl.closest("[data-notif-id]");
        const id = itemEl && itemEl.dataset ? itemEl.dataset.notifId : null;
        const link = itemEl && itemEl.dataset ? itemEl.dataset.notifLink : "#";
        if (id) window.handleWorkflowNotifClick(id, link);
      }
    });
  }

  const lang = window.getCurrentLang ? window.getCurrentLang() : "en";
  const userId = getSessionUserId();

  const allNotifs = !userId
    ? []
    : (window.store && window.store.notifications)
      ? window.store.notifications.getForUser(userId)
      : ((window.MASTER_DATA && window.MASTER_DATA.notifications) || []).filter(
          (n) => n.userId === userId || n.userId === "all"
        );

  const unreadNotifs = allNotifs.filter((n) => !n.read && !(userId && Array.isArray(n.readBy) && n.readBy.includes(userId)));
  const unreadCount = unreadNotifs.length;
  const totalCount = allNotifs.length;

  const displayList = filter === "unread" ? unreadNotifs : allNotifs;

  let itemsHtml = "";
  if (displayList.length === 0) {
    itemsHtml = `
      <div class="notif-empty-state">
        <div class="notif-empty-icon"><svg viewBox="0 0 24 24" width="32" height="32" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><line x1="2" y1="2" x2="22" y2="22"/></svg></div>
        <div class="fw-bold fs-6 mb-1">No notifications</div>
        <div class="text-muted small notif-empty-desc">
          Workflow approvals, rejections, and directives will appear here live.
        </div>
      </div>
    `;
  } else {
    itemsHtml = displayList
      .map((item) => {
        const isUnread = !item.read && !(userId && Array.isArray(item.readBy) && item.readBy.includes(userId));
        const title = item.titleEn || item.title || "Notification";
        const msg = item.messageEn || item.message || "";
        const timeStr = window.formatWorkflowNotifTime(item.createdAt, lang);
        const itemType = String(item.type || "");

        let typeIcon = '<svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>';
        let iconTypeClass = "type-default";

        if (itemType.includes("approval")) {
          iconTypeClass = "type-approval";
          typeIcon = '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><polyline points="20 6 9 17 4 12"/></svg>';
        } else if (
          itemType.includes("rejection") || itemType.includes("reject")
        ) {
          iconTypeClass = "type-rejection";
          typeIcon = '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
        } else if (itemType.includes("leave")) {
          iconTypeClass = "type-leave";
          typeIcon = '<svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>';
        } else if (itemType.includes("plan")) {
          iconTypeClass = "type-plan";
          typeIcon = '<svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>';
        }

        // Robust context-aware escaping for all dynamic text
        const _esc = (s) => (window.escapeHtml ? window.escapeHtml(s) : String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"));
        const safeTitle = _esc(title);
        const safeMsg = _esc(msg);
        const noteHtml = item.note
          ? `
          <div class="notif-note-callout">
            <strong>Directive Note:</strong> "${_esc(item.note)}"
          </div>
        `
          : "";
        const safeIcon = resolveNotifIcon(item, typeIcon);
        const safeLink = safeNotifLink(item.link);

        return `
          <div class="notif-item ${isUnread ? "unread" : "read"}" data-notif-id="${_esc(item.id)}" data-notif-link="${_esc(safeLink)}" data-notif-action="open">
            <div class="notif-item-icon ${iconTypeClass}">
              ${safeIcon}
            </div>
            <div class="notif-item-body">
              <div class="notif-item-top">
                <span class="notif-item-title">
                  ${isUnread ? '<span class="notif-unread-dot"></span>' : ""}
                  ${safeTitle}
                </span>
                <span class="notif-item-time">${timeStr}</span>
              </div>
              <div class="notif-item-msg">${safeMsg}</div>
              ${noteHtml}
              <div class="notif-item-actions">
                ${
                  safeLink !== "#"
                    ? `
                  <button type="button" class="notif-btn-open" data-notif-action="open">
                    View ↗
                  </button>
                `
                    : "<span></span>"
                }
                <button type="button" class="notif-btn-delete" title="Delete" data-notif-action="delete">
                  <svg viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                </button>
              </div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  container.innerHTML = `
    <div class="notif-dropdown-header">
      <h5>
        <span><svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg></span>
        <span>Notifications</span>
        <span class="badge ${unreadCount > 0 ? "bg-danger" : "bg-secondary"} rounded-pill notif-header-badge">
          ${unreadCount} New
        </span>
      </h5>
      <div class="notif-header-actions">
        ${
          unreadCount > 0
            ? `
          <button type="button" class="btn btn-sm btn-link text-decoration-none p-0 notif-mark-read-btn" onclick="window.markAllWorkflowNotifsRead(event)">
            Mark all read
          </button>
        `
            : ""
        }
      </div>
    </div>

    <div class="notif-filter-tabs">
      <button type="button" class="notif-filter-btn ${filter === "all" ? "active" : ""}" onclick="window.renderWorkflowNotifContent('all')">
        All (${totalCount})
      </button>
      <button type="button" class="notif-filter-btn ${filter === "unread" ? "active" : ""}" onclick="window.renderWorkflowNotifContent('unread')">
        Unread (${unreadCount})
      </button>
    </div>

    <div class="notif-list-container">
      ${itemsHtml}
    </div>

    ${
      totalCount > 0
        ? `
      <div class="notif-dropdown-footer">
        <span class="small text-muted">${totalCount} total</span>
        <button type="button" class="btn btn-sm btn-link text-danger text-decoration-none p-0 notif-clear-btn" onclick="window.clearAllWorkflowNotifs(event)">
          Clear all
        </button>
      </div>
    `
        : ""
    }
  `;
};

window.handleWorkflowNotifClick = function (notifId, link) {
  const userId = getSessionUserId();
  if (userId && window.store && window.store.notifications) {
    const canRead = typeof window.store.notifications.getForUser === "function"
      ? window.store.notifications.getForUser(userId).some((n) => n.id === notifId)
      : true;
    if (canRead) {
      window.store.notifications.markAsRead(notifId);
    }
  } else if (userId && window.MASTER_DATA && window.MASTER_DATA.notifications) {
    const n = window.MASTER_DATA.notifications.find(
      (item) => item.id === notifId && (item.userId === userId || item.userId === "all")
    );
    if (n) {
      if (n.userId === "all") {
        if (!Array.isArray(n.readBy)) n.readBy = [];
        if (!n.readBy.includes(userId)) n.readBy.push(userId);
      } else {
        n.read = true;
      }
      if (typeof window.saveDataToStorage === "function") window.saveDataToStorage();
    }
  }
  window.updateWorkflowNotifUI();

  const safe = safeNotifLink(link);
  const dd = document.getElementById("workflowNotifDropdown");
  if (dd) dd.style.display = "none";
  if (safe !== "#") {
    const currentPath = window.location.pathname.split("/").pop() || "index.html";
    if (currentPath !== safe) {
      window.location.href = safe;
    }
  }
};

window.deleteWorkflowNotif = function (event, notifId) {
  if (event) {
    event.stopPropagation();
    event.preventDefault();
  }
  const userId = getSessionUserId();
  if (!userId) return;
  const curUser = typeof window.checkAuth === "function" ? window.checkAuth() : null;
  const isAdm = Boolean(curUser && normalizeRole(curUser.role) === "admin");

  if (window.store && window.store.notifications) {
    const target = typeof window.store.notifications.getForUser === "function"
      ? window.store.notifications.getForUser(userId).find((n) => n.id === notifId)
      : null;
    if (target && (target.userId === userId || (isAdm && target.userId === "all"))) {
      window.store.notifications.remove(notifId);
    }
  } else if (window.MASTER_DATA && window.MASTER_DATA.notifications) {
    window.MASTER_DATA.notifications = window.MASTER_DATA.notifications.filter(
      (n) => !(n.id === notifId && (n.userId === userId || (isAdm && n.userId === "all")))
    );
    if (typeof window.saveDataToStorage === "function") window.saveDataToStorage();
    window.updateWorkflowNotifUI();
  }
};

window.markAllWorkflowNotifsRead = function (event) {
  if (event) {
    event.stopPropagation();
    event.preventDefault();
  }
  const userId = getSessionUserId();
  if (!userId) return;

  if (window.store && window.store.notifications) {
    window.store.notifications.markAllAsRead(userId);
  } else if (window.MASTER_DATA && window.MASTER_DATA.notifications) {
    window.MASTER_DATA.notifications.forEach((n) => {
      if (n.userId === userId) {
        n.read = true;
      } else if (n.userId === "all") {
        if (!Array.isArray(n.readBy)) n.readBy = [];
        if (!n.readBy.includes(userId)) n.readBy.push(userId);
      }
    });
    if (typeof window.saveDataToStorage === "function") window.saveDataToStorage();
    window.updateWorkflowNotifUI();
  }
};

window.clearAllWorkflowNotifs = function (event) {
  if (event) {
    event.stopPropagation();
    event.preventDefault();
  }
  const userId = getSessionUserId();
  if (!userId) return;
  const curUser = typeof window.checkAuth === "function" ? window.checkAuth() : null;
  const isAdm = Boolean(curUser && normalizeRole(curUser.role) === "admin");

  if (window.store && window.store.notifications) {
    window.store.notifications.clearAll(userId);
  } else if (window.MASTER_DATA && window.MASTER_DATA.notifications) {
    window.MASTER_DATA.notifications = window.MASTER_DATA.notifications.filter(
      (n) => n.userId !== userId && !(isAdm && n.userId === "all")
    );
    if (typeof window.saveDataToStorage === "function") window.saveDataToStorage();
    window.updateWorkflowNotifUI();
  }
};

window.addWorkflowNotification = function (notif) {
  if (!notif || typeof notif.userId !== "string" || !notif.userId.trim()) {
    console.warn("[Notification] Refused to store notification without a valid non-empty userId.");
    return null;
  }

  const sanitizedIcon = (typeof notif.icon === "string" && notif.icon.indexOf("<") !== -1)
    ? ""
    : (typeof notif.icon === "string" ? notif.icon : "");
  const safeNotif = Object.assign({}, notif, {
    userId: notif.userId.trim(),
    link: safeNotifLink(notif.link),
    icon: sanitizedIcon
  });

  let created = null;
  if (window.store && window.store.notifications) {
    created = window.store.notifications.add(safeNotif);
  } else if (window.MASTER_DATA) {
    if (!window.MASTER_DATA.notifications) window.MASTER_DATA.notifications = [];
    created = {
      id: genId("notif_"),
      createdAt: (typeof getSystemDate === "function" ? getSystemDate() : new Date()).toISOString(),
      read: false,
      userId: safeNotif.userId,
      type: safeNotif.type || "system",
      title: safeNotif.title || safeNotif.titleEn || "New Notification",
      message: safeNotif.message || safeNotif.messageEn || "",
      note: safeNotif.note || null,
      link: safeNotif.link,
      icon: safeNotif.icon,
      badgeClass: safeNotif.badgeClass || "bg-primary",
      actorName: safeNotif.actorName || null,
      action: safeNotif.action || null,
    };
    window.MASTER_DATA.notifications.unshift(created);
    if (typeof window.saveDataToStorage === "function") window.saveDataToStorage();
  }

  if (typeof window.updateWorkflowNotifUI === "function") {
    window.updateWorkflowNotifUI();
  }

  // Live Toast feedback if recipient matches current active user
  const currentUid = getSessionUserId();
  if (currentUid && (safeNotif.userId === currentUid || safeNotif.userId === "all")) {
    const toastMsg = safeNotif.title || safeNotif.titleEn || safeNotif.message || safeNotif.messageEn || "Notification";
    if (typeof window.showToast === "function") {
      window.showToast(toastMsg, "info");
    }
  }

  return created;
};

// Global click outside and ESC listeners for notification dropdown
if (!window._workflowNotifListenersAttached) {
  window._workflowNotifListenersAttached = true;
  document.addEventListener("click", function (event) {
    const dropdown = document.getElementById("workflowNotifDropdown");
    const bellBtn = document.getElementById("notifBellBtn");
    if (dropdown && dropdown.style.display === "block") {
      if (!dropdown.contains(event.target) && (!bellBtn || !bellBtn.contains(event.target))) {
        dropdown.style.display = "none";
      }
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      const dropdown = document.getElementById("workflowNotifDropdown");
      if (dropdown && dropdown.style.display === "block") {
        dropdown.style.display = "none";
      }
    }
  });
}

// ============================================================================
// Section 9: Authentication & Session Guard (UX Fallback; Boundary is state.js)
// ============================================================================
const DEFAULT_DEMO_PASSWORD_HASH = "9e3fb73091725b6689773b1bda8abe9e3db91c52a8c343fa074aaf8990e44f0f";

function getRegisteredUsers() {
  if (typeof MASTER_DATA !== "undefined" && Array.isArray(MASTER_DATA.users) && MASTER_DATA.users.length > 0) {
    return MASTER_DATA.users;
  }
  if (typeof window !== "undefined" && window.MASTER_DATA && Array.isArray(window.MASTER_DATA.users) && window.MASTER_DATA.users.length > 0) {
    return window.MASTER_DATA.users;
  }
  if (typeof window !== "undefined" && window.store && window.store.users && typeof window.store.users.getAll === "function") {
    const storeUsers = window.store.users.getAll();
    if (Array.isArray(storeUsers)) return storeUsers;
  }
  return [];
}

function isUserInactive(user) {
  if (!user || !user.status) return false;
  const st = String(user.status).trim().toLowerCase();
  return st === "inactive" || st === "suspended" || st === "disabled";
}

function getCurrentPageName() {
  if (typeof window === "undefined" || !window.location) return "";
  const rawPath = String(window.location.pathname || "").split("?")[0].split("#")[0];
  return (rawPath.split("/").pop() || "index.html").toLowerCase();
}

function validateImpersonationRecord(raw) {
  if (!raw || typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.id) return null;
    const registeredUsers = getRegisteredUsers();
    const reg = registeredUsers.find((u) => u && u.id === parsed.id);
    if (!reg) return null;
    const regRole = typeof window !== "undefined" && typeof window.normalizeRole === "function"
      ? window.normalizeRole(reg.role)
      : String(reg.role || "").toLowerCase().trim();
    if (regRole !== "admin") return null;
    if (isUserInactive(reg)) return null;
    if (parsed.email && reg.email && String(parsed.email).toLowerCase().trim() !== String(reg.email).toLowerCase().trim()) {
      return null;
    }
    return reg;
  } catch (e) {
    return null;
  }
}

function computeSessionSignature() {
  return undefined;
}
window.computeSessionSignature = computeSessionSignature;

function purgeTamperedSession(reason) {
  if (typeof window !== "undefined" && window.AuthService && typeof window.AuthService.purgeTamperedSession === "function") {
    return window.AuthService.purgeTamperedSession(reason);
  }
  console.warn("[Security Guard] Tampered or invalid session terminated:", reason);
  try {
    sessionStorage.removeItem("pharmaUser");
    sessionStorage.removeItem("pharma_jwt");
    sessionStorage.removeItem("impersonating_admin");
    localStorage.removeItem("pharmaUser");
    localStorage.removeItem("pharma_jwt");
    localStorage.removeItem("userRole");
    localStorage.removeItem("userId");
    localStorage.removeItem("impersonating_admin");
    localStorage.removeItem("impersonating_admin_jwt");
    try { sessionStorage.removeItem("impersonating_admin_jwt"); } catch (e) {}
    localStorage.removeItem("pharma_master_updated_at");
    localStorage.removeItem("pharma_master_data");
    localStorage.removeItem("pharma_sales_data");
    localStorage.removeItem("pharma_distributor_sales");
    localStorage.removeItem("pharma_chat_messages_v1");
    if (typeof PharmaIDB !== "undefined" && PharmaIDB && typeof PharmaIDB.set === "function") {
      try { PharmaIDB.set("distributor_sales_v1", null); } catch (e) {}
    }
  } catch (e) {}
  if (typeof window !== "undefined") {
    window.currentUser = null;
    if (window.location && typeof window.location.replace === "function") {
      if (getCurrentPageName() !== "login.html") {
        window.location.replace("login.html");
      }
    }
  }
}
window.purgeTamperedSession = purgeTamperedSession;

function checkAuth() {
  if (typeof window !== "undefined" && window.AuthService && typeof window.AuthService.checkAuth === "function") {
    return window.AuthService.checkAuth();
  }
  const sessionStr = sessionStorage.getItem("pharmaUser");
  const localStr = localStorage.getItem("pharmaUser");
  const userStr = sessionStr || localStr;
  if (!userStr) return null;

  try {
    const parsed = JSON.parse(userStr);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !parsed.id || !String(parsed.id).trim()) {
      purgeTamperedSession("Missing user ID");
      return null;
    }

    // Authority Binding: Lookup against genuine company database (MASTER_DATA or store.users)
    const registeredUsers = getRegisteredUsers();

    // If user store has not loaded yet, do NOT treat session as verified or elevate
    // privileges: grant no role until the directory confirms one.
    if (registeredUsers.length === 0) {
      parsed._unverified = true;
      parsed.role = "";
      parsed.title = "";
      parsed.titleCode = "";
      return parsed;
    }

    // Lookup strictly by ID (never id OR email)
    const registered = registeredUsers.find((u) => u && u.id === parsed.id);

    if (!registered) {
      const hasMasterStorage = typeof localStorage !== "undefined" && Boolean(localStorage.getItem("pharma_master_data"));
      const isCloudBackend = typeof window !== "undefined" && window.USE_SUPABASE_BACKEND === true;
      const hasJwt = Boolean(
        (typeof sessionStorage !== "undefined" && sessionStorage.getItem("pharma_jwt")) ||
        (typeof localStorage !== "undefined" && localStorage.getItem("pharma_jwt"))
      );
      if (!hasMasterStorage && isCloudBackend && (hasJwt || parsed._sig)) {
        parsed._pendingCloudUsers = true;
      } else {
        purgeTamperedSession("Unknown user identity");
        return null;
      }
    } else {
      delete parsed._pendingCloudUsers;
      // Active account guard: immediately revoke sessions of deactivated/suspended users
      if (isUserInactive(registered)) {
        purgeTamperedSession("Account is inactive or suspended");
        return null;
      }

      // Email/ID consistency guard
      if (parsed.email && registered.email && String(parsed.email).toLowerCase().trim() !== String(registered.email).toLowerCase().trim()) {
        purgeTamperedSession("Email/ID mismatch");
        return null;
      }

      // Role Tamper Guard: Never allow client-side role elevation via localStorage!
      // Always bind role strictly to the authoritative registered role
      if (registered.role && parsed.role !== registered.role) {
        console.warn("[Security Alert] Role escalation detected! Reverting to registered role:", registered.role);
        parsed.role = registered.role;
      }

      // Synchronize authoritative organizational hierarchy, security flags, and profile details from registered user
      if (registered.dept !== undefined) {
        parsed.dept = registered.dept;
      }
      if (registered.email) {
      parsed.email = registered.email;
    }
    if (registered.status !== undefined) {
      parsed.status = registered.status;
    }
    if (registered.mustChangePassword !== undefined) {
      parsed.mustChangePassword = Boolean(registered.mustChangePassword);
    }
    if (registered.managerId !== undefined) {
      parsed.managerId = registered.managerId;
    }
    if (registered.dmId !== undefined) {
      parsed.dmId = registered.dmId;
    }
    if (registered.lineId !== undefined) {
      parsed.lineId = registered.lineId;
    }
    if (Array.isArray(registered.lineIds)) {
      parsed.lineIds = registered.lineIds;
    }
    if (Array.isArray(registered.areaIds)) {
      parsed.areaIds = registered.areaIds;
    }
    if (Array.isArray(registered.productIds)) {
      parsed.productIds = registered.productIds;
    }
    if (registered.areaId !== undefined) {
      parsed.areaId = registered.areaId;
    }
    if (registered.employeeCode || registered.code) {
      parsed.employeeCode = registered.employeeCode || registered.code;
    }
    if (registered.name) {
      parsed.name = registered.name;
    }
    if (registered.nameAr !== undefined) {
      parsed.nameAr = registered.nameAr;
    }
    if (registered.hireDate !== undefined) {
      parsed.hireDate = registered.hireDate;
    }
      if (registered.phone !== undefined) {
        parsed.phone = registered.phone;
      }
      if (parsed._unverified) {
        delete parsed._unverified;
      }
    }

    delete parsed._sig;

    // Sync verified session back only if serialized content or role/id keys changed
    const nextSerialized = JSON.stringify(parsed);
    if (nextSerialized !== sessionStr) {
      sessionStorage.setItem("pharmaUser", nextSerialized);
    }
    if (localStr && nextSerialized !== localStr) {
      localStorage.setItem("pharmaUser", nextSerialized);
    }
    if (parsed.role && localStorage.getItem("userRole") !== parsed.role) {
      localStorage.setItem("userRole", parsed.role);
    }
    if (localStorage.getItem("userId") !== parsed.id) {
      localStorage.setItem("userId", parsed.id);
    }
    return parsed;
  } catch (err) {
    purgeTamperedSession("Corrupted session JSON");
    return null;
  }
}

function enforcePageRoleSecurity(precheckedUser) {
  if (typeof window !== "undefined" && window.AuthService && typeof window.AuthService.enforcePageRoleSecurity === "function") {
    return window.AuthService.enforcePageRoleSecurity(precheckedUser);
  }
  const user = precheckedUser || checkAuth();
  if (!user) return false;
  const path = getCurrentPageName();
  const role = window.normalizeRole ? window.normalizeRole(user.role) : (user.role || "").toLowerCase();

  const restrictions = {
    "users.html": ["admin", "hr"],
    "distributors.html": ["admin"],
    "areas.html": ["admin", "hr", "business_unit"],
    "products.html": ["admin", "product_manager"],
    "plans-review.html": ["admin", "general_manager", "district_manager", "line_manager", "business_unit"],
    "quizzes.html": ["admin", "general_manager", "business_unit", "line_manager", "district_manager", "medical_rep", "rep", "product_manager"],
    "reports.html": ["admin", "hr", "general_manager", "business_unit", "line_manager", "district_manager", "medical_rep", "rep", "product_manager"],
  };

  if (restrictions[path] && (user._unverified === true || !restrictions[path].includes(role))) {
    console.warn(`[RBAC] Access denied: role '${role}' (unverified=${Boolean(user._unverified)}) cannot access '${path}'. Redirecting.`);
    try {
      sessionStorage.setItem("pharma_rbac_denied", "true");
    } catch (e) {}
    const targetRedirect = !user._unverified && role === "hr" ? "users.html" : "index.html";
    if (typeof window !== "undefined" && window.location && typeof window.location.replace === "function") {
      window.location.replace(targetRedirect);
    }
    return false;
  }
  return true;
}
window.enforcePageRoleSecurity = enforcePageRoleSecurity;

function requireAuth() {
  if (typeof window !== "undefined" && window.AuthService && typeof window.AuthService.requireAuth === "function") {
    return window.AuthService.requireAuth();
  }
  const user = checkAuth();
  if (!user) {
    if (typeof window !== "undefined" && window.location && getCurrentPageName() !== "login.html") {
      if (typeof window.location.replace === "function") {
        window.location.replace("login.html");
      }
    }
    return null;
  }
  if (!enforcePageRoleSecurity(user)) {
    return null;
  }
  return user;
}

window.checkAuth = checkAuth;
window.requireAuth = requireAuth;

// Eager Global Authentication Guard: Runs synchronously when app.js parses
(function enforceGlobalAuthImmediately() {
  if (typeof window === "undefined" || !window.location) return;
  const path = getCurrentPageName();
  if (path !== "login.html") {
    requireAuth();
  }
})();

/**
 * Run a handler when the visits store says the server set changed. Reports keep their
 * own render entry, so this is the one place that knows which event to listen for.
 */
window.onVisitsStoreChanged = function onVisitsStoreChanged(handler) {
  if (typeof document === "undefined" || typeof document.addEventListener !== "function") return;
  if (typeof handler !== "function") return;
  document.addEventListener("pharma:store:changed", function (e) {
    if (!e || !e.detail || e.detail.entity !== "visits") return;
    try {
      handler(e.detail);
    } catch (err) {
      console.warn("[Store] visits change handler failed:", err && err.message ? err.message : err);
    }
  });
};

function logout() {
  if (typeof window !== "undefined" && window.AuthService && typeof window.AuthService.logout === "function") {
    return window.AuthService.logout();
  }
  sessionStorage.clear();
  localStorage.removeItem("pharmaUser");
  localStorage.removeItem("pharma_jwt");
  localStorage.removeItem("userRole");
  localStorage.removeItem("userId");
  localStorage.removeItem("impersonating_admin");
  localStorage.removeItem("impersonating_admin_jwt");
  try { sessionStorage.removeItem("impersonating_admin_jwt"); } catch (e) {}
  localStorage.removeItem("pharma_master_updated_at");
  localStorage.removeItem("pharma_master_data");
  localStorage.removeItem("pharma_sales_data");
  localStorage.removeItem("pharma_distributor_sales");
  localStorage.removeItem("pharma_chat_messages_v1");
  if (typeof PharmaIDB !== "undefined" && PharmaIDB && typeof PharmaIDB.set === "function") {
    try { PharmaIDB.set("distributor_sales_v1", null); } catch (e) {}
  }
  sessionStorage.setItem("pharma_logged_out", "true");
  if (typeof window !== "undefined") window.currentUser = null;
  window.location.replace("login.html");
}

function showToast(message, type = "info") {
  let container = document.getElementById("toast-container");
  if (!container) {
    container = document.createElement("div");
    container.id = "toast-container";
    container.className = "toast-container";
    document.body.appendChild(container);
  }
  const toast = document.createElement("div");
  const normalizedType = type === "error" ? "danger" : type;
  toast.className = `toast toast-${normalizedType} show`;
  
  const icons = {
    success: "✓ ",
    warning: "",
    danger: "✕ ",
    error: "✕ ",
    info: "ℹ "
  };
  const icon = icons[type] || "";
  toast.textContent = `${icon}${message}`;
  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add("fade-out");
    setTimeout(() => toast.remove(), 350);
  }, 4000);
}
window.showToast = showToast;

function getVisitDisplayProducts(visit) {
  if (!visit) return [];
  if (Array.isArray(visit.productIds) && visit.productIds.length > 0) {
    const allLines = (window.store && window.store.productLines ? window.store.productLines.getAll() : (window.MASTER_DATA && window.MASTER_DATA.productLines) || []);
    const productMap = {};
    allLines.forEach((l) => {
      (l.products || []).forEach((p) => {
        const displayName = p.dosage && !p.name.toLowerCase().includes(p.dosage.toLowerCase())
          ? `${p.name} ${p.dosage}`
          : p.name;
        productMap[p.id] = displayName;
      });
    });
    const resolved = visit.productIds.map((id) => productMap[id] || id);
    if (resolved.length > 0) return resolved;
  }
  if (Array.isArray(visit.products) && visit.products.length > 0) {
    return visit.products;
  }
  return [];
}
window.getVisitDisplayProducts = getVisitDisplayProducts;

function initPage(pageName) {
  requireAuth();
  document.documentElement.dir = "ltr";
  document.documentElement.lang = "en";
  try {
    localStorage.setItem("pharmaLang", "en");
    localStorage.setItem("lang", "en");
  } catch (e) {}
  renderSidebar(pageName);
  renderTopbar();
  applyTranslations("en");
}

// ============================================================================
// Section: Asynchronous Excel Import Progress Engine (Anti-Freezing & UI Smoothness)
// ============================================================================
function createExcelProgressModal() {
  let modalEl = document.getElementById("excelImportProgressModal");
  if (!modalEl) {
    modalEl = document.createElement("div");
    modalEl.id = "excelImportProgressModal";
    modalEl.className = "modal-overlay excel-progress-overlay";
    modalEl.innerHTML = `
      <div class="excel-progress-card">
        <div class="excel-progress-icon" id="excelProgressIcon"><svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg></div>
        <h5 class="excel-progress-title" id="excelProgressTitle">Processing Sales Import</h5>
        <div class="excel-progress-file" id="excelProgressFileName">-</div>
        
        <div class="excel-progress-track">
          <div id="excelProgressBar" class="excel-progress-bar"></div>
        </div>

        <div class="excel-progress-stats">
          <span id="excelProgressPercent">0%</span>
          <span id="excelProgressCount">0 / 0</span>
        </div>

        <div class="excel-progress-status" id="excelProgressStatus">Preparing file...</div>
      </div>
    `;
    document.body.appendChild(modalEl);
  }
  return modalEl;
}

function openExcelImportProgress(options = {}) {
  const modalEl = createExcelProgressModal();
  modalEl.style.display = "flex";

  const titleEl = document.getElementById("excelProgressTitle");
  const fileEl = document.getElementById("excelProgressFileName");
  const barEl = document.getElementById("excelProgressBar");
  const percentEl = document.getElementById("excelProgressPercent");
  const countEl = document.getElementById("excelProgressCount");
  const statusEl = document.getElementById("excelProgressStatus");
  const iconEl = document.getElementById("excelProgressIcon");

  titleEl.textContent = options.title || "Processing Sales Import";
  fileEl.textContent = options.fileName || "";
  barEl.style.width = "0%";
  barEl.style.background = "linear-gradient(90deg, #3b82f6, #10b981)";
  percentEl.textContent = "0%";
  countEl.textContent = "0 / " + (options.totalRows ? options.totalRows.toLocaleString() : "0");
  statusEl.textContent = options.status || "Parsing sheet data...";
  iconEl.innerHTML = '<svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>';

  return {
    update(current, total, customStatus) {
      const pct = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;
      barEl.style.width = pct + "%";
      percentEl.textContent = pct + "%";
      countEl.textContent = `${current.toLocaleString()} / ${total.toLocaleString()}`;
      if (customStatus) {
        statusEl.textContent = customStatus;
      } else {
        statusEl.textContent = `Processed ${current.toLocaleString()} of ${total.toLocaleString()} records...`;
      }
    },
    finish(successMsg) {
      barEl.style.width = "100%";
      percentEl.textContent = "100%";
      statusEl.textContent = successMsg || "Import completed successfully!";
      iconEl.innerHTML = '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><polyline points="20 6 9 17 4 12"/></svg>';
      setTimeout(() => {
        modalEl.style.display = "none";
      }, 700);
    },
    close() {
      modalEl.style.display = "none";
    }
  };
}
window.openExcelImportProgress = openExcelImportProgress;

// ============================================================================
// Section: User Impersonation Engine ("Log in as")
// ============================================================================
function checkAndRenderImpersonationBanner() {
  const { isImpersonating, originalAdmin } = getImpersonationInfo();
  if (!isImpersonating || !originalAdmin) {
    const existing = document.getElementById("pharmaImpersonationBanner");
    if (existing) existing.remove();
    return;
  }

  const topbar = document.getElementById("topbar");
  if (topbar) {
    if (!document.getElementById("pharmaImpersonationBanner")) {
      renderTopbar(true);
    }
    return;
  }

  if (document.getElementById("pharmaImpersonationBanner")) return;

  const currentUser = (typeof checkAuth === "function" ? checkAuth() : null) || {};
  const roleLabel = (currentUser.role || "").toUpperCase();
  const userName = currentUser.name || currentUser.nameAr || currentUser.email || "";
  const adminName = originalAdmin.name || "Admin";

  const banner = document.createElement("div");
  banner.id = "pharmaImpersonationBanner";
  banner.className = "pharma-impersonation-top-alert pharma-impersonation-standalone";

  banner.innerHTML = `
    <div class="pharma-impersonation-content">
      <span class="pharma-impersonation-icon"><svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></span>
      <span class="pharma-impersonation-text">
        <strong>Impersonation Mode (Log in as):</strong> You are currently viewing as <strong>${escapeHtml(userName)}</strong> (${escapeHtml(roleLabel)}) — logged in by Admin <strong>${escapeHtml(adminName)}</strong>
      </span>
    </div>
    <button type="button" class="pharma-impersonation-btn" onclick="window.exitImpersonation()">
      <span>↩️</span>
      <span>Exit & Return to Admin</span>
    </button>
  `;

  const mainContent = document.querySelector(".main-content");
  if (mainContent) {
    mainContent.prepend(banner);
  } else {
    document.body.prepend(banner);
  }
}

window.exitImpersonation = function () {
  if (typeof window !== "undefined" && window.AuthService && typeof window.AuthService.exitImpersonation === "function") {
    return window.AuthService.exitImpersonation();
  }
  const impersonatingAdminStr = sessionStorage.getItem("impersonating_admin") || localStorage.getItem("impersonating_admin");
  if (!impersonatingAdminStr) {
    const cur = checkAuth();
    if (!cur) {
      window.location.replace("login.html");
      return;
    }
    const curRole = window.normalizeRole ? window.normalizeRole(cur.role) : String(cur.role || "").toLowerCase();
    window.location.replace(curRole === "admin" || curRole === "hr" ? "users.html" : "index.html");
    return;
  }

  const admin = validateImpersonationRecord(impersonatingAdminStr);
  if (!admin) {
    try {
      sessionStorage.removeItem("impersonating_admin");
      localStorage.removeItem("impersonating_admin");
  localStorage.removeItem("impersonating_admin_jwt");
  try { sessionStorage.removeItem("impersonating_admin_jwt"); } catch (e) {}
    } catch (e) {}
    purgeTamperedSession("Invalid impersonation record");
    return;
  }

  const savedAdminJwt = sessionStorage.getItem("impersonating_admin_jwt") || localStorage.getItem("impersonating_admin_jwt");
  if (typeof window !== "undefined" && window.USE_SUPABASE_BACKEND === true && !savedAdminJwt) {
    purgeTamperedSession("Missing admin JWT during impersonation exit");
    return;
  }

  const restoredSession = {
    id: admin.id,
    email: admin.email || "",
    name: admin.name || "",
    nameAr: admin.nameAr || "",
    role: admin.role,
    dept: admin.dept || "",
    status: admin.status || "Active",
    mustChangePassword: Boolean(admin.mustChangePassword),
    employeeCode: admin.employeeCode || admin.code || "",
    code: admin.code || admin.employeeCode || "",
    managerId: admin.managerId !== undefined ? admin.managerId : null,
    dmId: admin.dmId !== undefined ? admin.dmId : null,
    lineId: admin.lineId !== undefined ? admin.lineId : "",
    lineIds: Array.isArray(admin.lineIds) ? admin.lineIds : [],
    areaId: admin.areaId !== undefined ? admin.areaId : "",
    areaIds: Array.isArray(admin.areaIds) ? admin.areaIds : [],
    hireDate: admin.hireDate || "",
    phone: admin.phone || ""
  };
  restoredSession._sig = computeSessionSignature(admin);

  const serialized = JSON.stringify(restoredSession);
  sessionStorage.setItem("pharmaUser", serialized);
  localStorage.setItem("pharmaUser", serialized);
  if (savedAdminJwt) {
    localStorage.setItem("pharma_jwt", savedAdminJwt);
    try { sessionStorage.setItem("pharma_jwt", savedAdminJwt); } catch (e) {}
  }
  localStorage.setItem("userRole", admin.role);
  localStorage.setItem("userId", admin.id);
  window.currentUser = restoredSession;

  sessionStorage.removeItem("impersonating_admin");
  localStorage.removeItem("impersonating_admin");
  localStorage.removeItem("impersonating_admin_jwt");
  try { sessionStorage.removeItem("impersonating_admin_jwt"); } catch (e) {}
  if (window.PHARMA_COOKIE_MODE && window.PHARMA_API_BASE) {
    fetch(`${window.PHARMA_API_BASE}/api/auth/stop-impersonation`, { method: "POST" })
      .catch(() => {})
      .finally(() => window.location.replace("users.html"));
  } else {
    window.location.replace("users.html");
  }
};

// T9: Warn once on load if non-DEMO_MODE accounts still use the default demo password hash
(function warnDefaultDemoPasswordsOnLoad() {
  if (typeof window !== "undefined" && window.DEMO_MODE !== true && window.USE_SUPABASE_BACKEND !== true) {
    try {
      const users = getRegisteredUsers();
      const count = users.filter((u) => u && u.passwordHash === DEFAULT_DEMO_PASSWORD_HASH).length;
      if (count > 0) {
        console.warn("[Security] " + count + " registered account(s) still use the default demo password hash while DEMO_MODE is disabled.");
      }
    } catch (e) {}
  }
})();

document.addEventListener("DOMContentLoaded", () => {
  const currentPath = (window.location.pathname.split("/").pop() || "index.html").split("?")[0].toLowerCase();
  if (currentPath !== "login.html") {
    if (typeof requireAuth === "function") {
      const authUser = requireAuth();
      if (!authUser) return;
    }
  }

  window.initTheme();
  checkAndRenderImpersonationBanner();

  const topbar = document.getElementById("topbar");
  if (topbar) {
    renderTopbar();
  }

  if (sessionStorage.getItem("pharma_rbac_denied") === "true") {
    sessionStorage.removeItem("pharma_rbac_denied");
    setTimeout(() => {
      if (typeof showToast === "function") {
        showToast("Access Denied: You do not have permission to view this page.", "error");
      }
    }, 200);
  }

  const sidebar = document.getElementById("sidebar");
  if (sidebar) {
    renderSidebar(window.currentActivePage || resolveActivePage());
  }

  if (
    "serviceWorker" in navigator &&
    window.location.protocol.startsWith("http")
  ) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (refreshing) return;
      const activeTag = document.activeElement && document.activeElement.tagName;
      const isEditing = ["INPUT", "TEXTAREA", "SELECT"].includes(activeTag) ||
        Boolean(document.querySelector(".modal.show, .modal.active, .modal-overlay.active"));
      if (isEditing) {
        if (typeof window.showToast === "function") {
          window.showToast("New app version available. Please refresh when you finish editing.", "info");
        }
        return;
      }
      refreshing = true;
      window.location.reload();
    });

    window.addEventListener("load", () => {
      navigator.serviceWorker
        .register("./sw.js")
        .then((reg) => {
          if (reg) {
            reg.update().catch(() => {});
          }
        })
        .catch((err) => {
          console.warn("SW registration skipped:", err);
        });
    });
  }
});

// Automatically ensure Chat Engine & Styles are available enterprise-wide
(function ensureChatEngineLoaded() {
  if (typeof document === "undefined" || typeof document.querySelector !== "function") return;
  let v = "v338";
  try {
    const scriptEl = document.querySelector('script[src*="cache-bust.js"]') || document.querySelector('script[src*="app.js"]');
    const src = scriptEl && scriptEl.getAttribute ? scriptEl.getAttribute("src") : "";
    const match = src && src.match(/[?&]v=([A-Za-z0-9._-]+)/);
    if (match && match[1]) v = match[1];
    else if (window.EXPECTED_SW) v = window.EXPECTED_SW;
  } catch(e) {}

  if (!document.querySelector('link[href*="css/chat.css"]')) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "css/chat.css?v=" + v;
    if (document.head) document.head.appendChild(link);
  }
  if (!window.ChatService && !document.querySelector('script[src*="js/chat-service.js"]')) {
    const script = document.createElement("script");
    script.src = "js/chat-service.js?v=" + v;
    script.defer = true;
    if (document.body) document.body.appendChild(script);
    else if (document.head) document.head.appendChild(script);
  }
})();
