/**
 * @file activities-tab-daily.js
 * @description Tab 1: Daily Field Activities & Weekly Sat-Fri Calendar Grid
 */

(function (window) {
  "use strict";
  const Core = window.ActivitiesCore;
  if (!Core) return;

  const ACTIVITY_ICONS = {
    "Visit": '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><circle cx="12" cy="4" r="2"/><path d="m9 20 3-6 3 6"/><path d="m6 12 6-3 6 3"/></svg>',
    "Office Work": '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><rect x="4" y="2" width="16" height="20" rx="2" ry="2"/><line x1="9" y1="22" x2="9" y2="22.01"/><line x1="15" y1="22" x2="15" y2="22.01"/><line x1="9" y1="6" x2="9" y2="6.01"/><line x1="15" y1="6" x2="15" y2="6.01"/><line x1="9" y1="10" x2="9" y2="10.01"/><line x1="15" y1="10" x2="15" y2="10.01"/></svg>',
    "Training": '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
    "Meeting": '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    "Conference": '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>',
  };


  let selectedDailyUserId = null;

  function getDailyViewableUsers(currentUser) {
    if (!currentUser) return [];
    const role = Core.getNormalizedRole ? Core.getNormalizedRole(currentUser) : String(currentUser.role || "").toLowerCase();
    let subs = [];
    if ([Core.ROLES.DM, Core.ROLES.LM, Core.ROLES.BU, Core.ROLES.GM].includes(role) && typeof window.getAllSubordinates === "function") {
      subs = window.getAllSubordinates(currentUser.id) || [];
    } else if (typeof Core.getSubordinatesForUser === "function") {
      subs = Core.getSubordinatesForUser(currentUser) || [];
    }
    const byId = new Map();
    subs.forEach((u) => {
      if (!u || !u.id || u.id === currentUser.id) return;
      if (String(u.status || "Active").toLowerCase() !== "active") return;
      byId.set(String(u.id), u);
    });
    const rank = { business_unit: 1, general_manager: 1, line_manager: 2, product_manager: 2, district_manager: 3, medical_rep: 4, hr: 5 };
    return Array.from(byId.values()).sort((a, b) => {
      const ra = rank[Core.getNormalizedRole ? Core.getNormalizedRole(a) : a.role] || 9;
      const rb = rank[Core.getNormalizedRole ? Core.getNormalizedRole(b) : b.role] || 9;
      return ra - rb || String(a.name || a.id).localeCompare(String(b.name || b.id));
    });
  }

  function resolveDailyViewUser(currentUser) {
    const subs = getDailyViewableUsers(currentUser);
    const wrap = document.getElementById("dailyEmployeeFilterWrap");
    const select = document.getElementById("dailyEmployeeSelect");
    if (!selectedDailyUserId || (selectedDailyUserId !== currentUser.id && !subs.some((u) => String(u.id) === String(selectedDailyUserId)))) {
      selectedDailyUserId = currentUser.id;
    }
    if (wrap && select) {
      if (subs.length === 0) {
        wrap.style.display = "none";
      } else {
        wrap.style.display = "";
        const options = [currentUser, ...subs];
        const sig = options.map((u) => u.id).join("|");
        if (select.dataset.optionsSig !== sig) {
          select.dataset.optionsSig = sig;
          select.innerHTML = options.map((u) => {
            const label = u.id === currentUser.id
              ? `${Core.getUserDisplayName(u.id)} (You)`
              : `${Core.getUserDisplayName(u.id)} - ${Core.getUserRoleLabel(u.role)}`;
            return `<option value="${Core.escapeHTML(u.id)}">${Core.escapeHTML(label)}</option>`;
          }).join("");
        }
        select.value = selectedDailyUserId;
      }
    }
    const isSelf = String(selectedDailyUserId) === String(currentUser.id);
    document.querySelectorAll("#pane-activities .log-btn").forEach((btn) => {
      btn.style.display = isSelf ? "" : "none";
    });
    return selectedDailyUserId;
  }

  function onDailyEmployeeChange(userId) {
    selectedDailyUserId = userId || null;
    renderActivitiesView();
  }

  function renderDailyActivities() {
    renderActivitiesView();
  }

  function renderActivitiesView() {
    if (!Core._state.currentDate || isNaN(new Date(Core._state.currentDate).getTime())) {
      Core._state.currentDate = (window.getSystemDate && window.getSystemDate()) || new Date();
    }
    if (!Core._state.currentUser) {
      Core._state.currentUser = Core.getAuthUser();
    }
    const curDate = Core._state.currentDate;
    const curDateStr = Core.formatDate(curDate);
    const userId = Core._state.currentUser ? resolveDailyViewUser(Core._state.currentUser) : null;

    const dateDisp = document.getElementById("currentDateDisplay");
    if (dateDisp) {
      dateDisp.textContent = curDateStr;
    }

    if (!userId) {
      const amContent = document.getElementById("amContent");
      const pmContent = document.getElementById("pmContent");
      if (amContent) amContent.innerHTML = `<div class="empty-period-state"><p class="empty-period-text">${Core.t("sessionExpired") || "Please sign in to view activities."}</p></div>`;
      if (pmContent) pmContent.innerHTML = `<div class="empty-period-state"><p class="empty-period-text">${Core.t("sessionExpired") || "Please sign in to view activities."}</p></div>`;
      return;
    }

    const dayActivities = Core.StoreAdapter.getActivities(userId, curDateStr) || {};
    renderPeriodCard(Core.PERIODS.AM, dayActivities[Core.PERIODS.AM] || dayActivities.am);
    renderPeriodCard(Core.PERIODS.PM, dayActivities[Core.PERIODS.PM] || dayActivities.pm);
    renderWeeklyOverview();
  }

  function renderPeriodCard(period, activity) {
    const isAm = period === Core.PERIODS.AM;
    const contentBox = document.getElementById(isAm ? "amContent" : "pmContent");
    const badge = document.getElementById(isAm ? "amStatusBadge" : "pmStatusBadge");
    if (!contentBox || !badge) return;

    if (!activity || !activity.type) {
      let curD;
      if (Core._state.currentDate instanceof Date) {
        curD = Core._state.currentDate;
      } else if (typeof Core._state.currentDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(Core._state.currentDate)) {
        const [cy, cm, cd] = Core._state.currentDate.slice(0, 10).split("-").map(Number);
        curD = new Date(cy, cm - 1, cd);
      } else {
        curD = new Date(Core._state.currentDate || ((window.getSystemDate && window.getSystemDate()) || new Date()));
      }
      const dow = !isNaN(curD.getTime()) ? curD.getDay() : -1;
      const companySettings = ((window.store && window.store.companySettings && typeof window.store.companySettings.get === "function")
        ? window.store.companySettings.get()
        : (window.MASTER_DATA && window.MASTER_DATA.companySettings)) || {};
      const secDay = companySettings.secondaryWeekendDay || (companySettings.isThursdayWeekend ? "thursday" : "none");
      const secMode = companySettings.secondaryWeekendMode || "full_day";
      const isSecondaryDay = (secDay === "saturday" && dow === 6) || (secDay === "thursday" && dow === 4);
      const isShiftOff = dow === 5 || (isSecondaryDay && secMode === "full_day") || (isSecondaryDay && secMode === "pm_only" && !isAm);

      if (isShiftOff) {
        const offLabel = Core.t("dayOff") || "Day Off";
        badge.textContent = `🏖️ ${offLabel}`;
        badge.className = "badge status-day-off";
        contentBox.innerHTML = `
          <div class="empty-period-state day-off-notice">
            <p class="empty-period-text">${Core.escapeHTML(isAm ? (Core.t("weekendHolidayNotice") || "Official weekend / day off — activities cannot be logged.") : (Core.t("weekendPmNotice") || "Weekend / half-day off — evening activities cannot be logged."))}</p>
          </div>
        `;
        return;
      }

      badge.textContent = `⏳ ${Core.t("statusNotLogged")}`;
      badge.className = "badge status-not-logged";
      contentBox.innerHTML = `
        <div class="empty-period-state">
          <p class="empty-period-text">${Core.t("noActivityLogged")}</p>
        </div>
      `;
      return;
    }

    badge.textContent = `✓ ${Core.t("statusLogged")}`;
    badge.className = "badge status-logged";

    const actIcon = ACTIVITY_ICONS[activity.type] || '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>';
    let extraLink = "";
    if (activity.type === Core.ACTIVITY_TYPES.VISIT) {
      extraLink = `
        <div style="margin-top: 10px;">
          <a href="visits.html" class="btn btn-outline btn-sm visit-action-link" style="display:inline-flex; align-items:center; gap:6px; font-weight:700;">
            <span><svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><circle cx="12" cy="4" r="2"/><path d="m9 20 3-6 3 6"/><path d="m6 12 6-3 6 3"/></svg></span> <span>${Core.t("goToVisits")}</span>
          </a>
        </div>
      `;
    }

    contentBox.innerHTML = `
      <div class="logged-activity-card">
        <div class="activity-type-title">
          <span style="font-size:1.3rem;">${actIcon}</span>
          <strong style="font-size:1.05rem;">${Core.escapeHTML(activity.type)}</strong>
        </div>
        ${activity.notes ? `<div class="activity-notes-text"><svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg> ${Core.escapeHTML(activity.notes)}</div>` : ""}
        ${extraLink}
      </div>
    `;
  }

  function renderWeeklyOverview() {
    const grid = document.getElementById("weeklyGrid");
    if (!grid) return;
    grid.innerHTML = "";

    if (!Core._state.currentDate || isNaN(new Date(Core._state.currentDate).getTime())) {
      Core._state.currentDate = (window.getSystemDate && window.getSystemDate()) || new Date();
    }
    if (!Core._state.currentUser) {
      Core._state.currentUser = Core.getAuthUser();
    }

    const weekStart = Core.getWeekStart(Core._state.currentDate);
    const curDateStr = Core.formatDate(Core._state.currentDate);
    const userId = Core._state.currentUser ? resolveDailyViewUser(Core._state.currentUser) : null;
    if (!userId) return;

    const companySettings = ((window.store && window.store.companySettings && typeof window.store.companySettings.get === "function")
      ? window.store.companySettings.get()
      : (window.MASTER_DATA && window.MASTER_DATA.companySettings)) || {};
    const secDay = companySettings.secondaryWeekendDay || (companySettings.isThursdayWeekend ? "thursday" : "none");
    const secMode = companySettings.secondaryWeekendMode || "full_day";

    for (let i = 0; i < 7; i++) {
      const dayDate = Core.addDays(weekStart, i);
      const dayStr = Core.formatDate(dayDate);
      const isSelected = dayStr === curDateStr;
      const dayKey = Core.WEEK_DAY_KEYS[i]; // 0: sat, 1: sun, ..., 5: thu, 6: fri
      
      const isFriday = i === 6;
      const isSecondary = (secDay === "saturday" && i === 0) || (secDay === "thursday" && i === 5);
      const isDayOff = isFriday || (isSecondary && secMode === "full_day");
      const isHalfDayOff = isSecondary && secMode === "pm_only";
      const acts = Core.StoreAdapter.getActivities(userId, dayStr) || {};

      const amAct = acts[Core.PERIODS.AM] || acts.am;
      const pmAct = acts[Core.PERIODS.PM] || acts.pm;
      const hasAm = !!(amAct && amAct.type);
      const hasPm = !!(pmAct && pmAct.type);

      const card = document.createElement("div");
      let cardClass = "week-card";
      if (isSelected) cardClass += " selected";
      if (isDayOff) cardClass += " day-off";
      card.className = cardClass;

      const dayName = Core.t(dayKey);
      const dateShort = Core.formatDateShort(dayDate);

      card.setAttribute("role", "button");
      card.setAttribute("tabindex", "0");
      card.setAttribute("aria-label", `${dayName} ${dateShort}`);

      card.onclick = () => {
        Core._state.currentDate = dayDate;
        renderActivitiesView();
      };

      card.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          Core._state.currentDate = dayDate;
          renderActivitiesView();
        }
      };

      card.innerHTML = `
        <div class="week-card-inner">
          <div class="week-card-day-name">
            <span>${dayName}</span>
          </div>
          <div class="week-card-date-sub">${dateShort}</div>
          ${
            isDayOff
              ? `<div class="week-card-off-notice">${Core.t("dayOff")}</div>`
              : `<div class="week-card-shift-badges">
                  <span class="shift-badge ${hasAm ? "logged" : "not-logged"}">${hasAm ? "✓ AM" : "○ AM"}</span>
                  ${isHalfDayOff
                    ? `<span class="shift-badge day-off-half" title="${Core.t("dayOff")}">${Core.t("dayOff")} PM</span>`
                    : `<span class="shift-badge ${hasPm ? "logged" : "not-logged"}">${hasPm ? "✓ PM" : "○ PM"}</span>`}
                 </div>`
          }
        </div>
      `;

      grid.appendChild(card);
    }
  }

  function openActivityModal(period, date) {
    Core._state.currentUser = Core.getAuthUser();
    if (!Core._state.currentUser) {
      Core.safeShowToast(Core.t("sessionExpired") || "Session expired. Please sign in.", "danger");
      return;
    }
    const modal = document.getElementById("activityModal");
    if (!modal) return;
    const p = period || Core.PERIODS.AM;
    const d = date || Core.formatDate(Core._state.currentDate);
    Core._state.pendingActivityDate = d;
    const userId = Core._state.currentUser?.id;
    const dayActs = Core.StoreAdapter.getActivities(userId, d) || {};
    const existing = dayActs[p] || dayActs[String(p).toLowerCase()] || {};

    const periodSel = document.getElementById("activityPeriod");
    if (periodSel) {
      periodSel.value = p;
      if (!periodSel.dataset.shiftSwitchBound) {
        periodSel.dataset.shiftSwitchBound = "true";
        periodSel.addEventListener("change", () => {
          const curD = Core._state.pendingActivityDate || d;
          const newP = periodSel.value;
          const curUserId = Core._state.currentUser?.id;
          const prevActs = Core.StoreAdapter.getActivities(curUserId, curD) || {};
          const prevAct = prevActs[newP] || prevActs[String(newP).toLowerCase()] || {};
          const tSel = document.getElementById("activityType");
          const nInp = document.getElementById("activityNotes");
          const dBtn = document.getElementById("btnDeleteActivity");
          if (tSel) tSel.value = prevAct.type || "";
          if (nInp) nInp.value = prevAct.notes || "";
          if (dBtn) dBtn.style.display = prevAct.type ? "inline-flex" : "none";
          if (prevAct.type) {
            Core.safeShowToast(Core.t("loadedExistingShiftNotice") || `Loaded existing ${newP} activity for this date.`, "info");
          }
        });
      }
    }
    const typeSel = document.getElementById("activityType");
    if (typeSel) typeSel.value = existing.type || "";
    const notesInp = document.getElementById("activityNotes");
    if (notesInp) notesInp.value = existing.notes || "";

    const delBtn = document.getElementById("btnDeleteActivity");
    if (delBtn) delBtn.style.display = existing.type ? "inline-flex" : "none";

    modal.style.display = "flex";
    modal.classList.add("active");
  }

  function closeActivityModal() {
    const modal = document.getElementById("activityModal");
    if (modal) {
      modal.style.display = "none";
      modal.classList.remove("active");
    }
    Core._state.pendingActivityDate = null;
  }

  function handleActivitySubmit(e) {
    e.preventDefault();
    Core._state.currentUser = Core.getAuthUser();
    if (!Core._state.currentUser) {
      Core.safeShowToast(Core.t("sessionExpired") || "Session expired. Please sign in.", "danger");
      return;
    }
    const period = document.getElementById("activityPeriod")?.value || Core.PERIODS.AM;
    const type = document.getElementById("activityType")?.value;
    const notes = (document.getElementById("activityNotes")?.value || "").trim();

    const validTypes = Object.values(Core.ACTIVITY_TYPES || {});
    if (!type || (validTypes.length > 0 && !validTypes.includes(type))) {
      Core.safeShowToast(Core.t("selectActivityTypeWarning") || "Please select a valid activity type.", "warning");
      return;
    }

    if (notes.length > 1000) {
      Core.safeShowToast(Core.t("notesTooLong") || "Notes cannot exceed 1000 characters.", "warning");
      return;
    }

    const curDateStr = Core._state.pendingActivityDate || Core.formatDate(Core._state.currentDate);
    const userId = Core._state.currentUser?.id;
    if (!userId) {
      Core.safeShowToast(Core.t("sessionExpired") || "Session expired. Please sign in.", "danger");
      return;
    }

    // 1. Friday official weekend check (local date parsing avoids UTC midnight offset shifts)
    const [y, m, d] = (curDateStr || "").split("-").map(Number);
    const actDate = new Date(y, m - 1, d);
    if (!y || !m || !d || isNaN(actDate.getTime()) || actDate.getFullYear() !== y || actDate.getMonth() !== m - 1 || actDate.getDate() !== d) {
      Core.safeShowToast(Core.t("invalidDate", "Invalid activity date."), "warning");
      return;
    }
    if (actDate.getDay() === 5) {
      Core.safeShowToast(Core.t("fridayHolidayNotice", "Activities cannot be logged on Friday (official company weekend)."), "warning");
      return;
    }

    // 2. Company secondary weekend check
    const companySettings = ((window.store && window.store.companySettings && typeof window.store.companySettings.get === "function")
      ? window.store.companySettings.get()
      : (window.MASTER_DATA && window.MASTER_DATA.companySettings)) || {};
    const secDay = companySettings.secondaryWeekendDay || (companySettings.isThursdayWeekend ? "thursday" : "none");
    const secMode = companySettings.secondaryWeekendMode || "full_day";
    const dayOfWeek = actDate.getDay(); // 0: Sun, 1: Mon, ..., 4: Thu, 5: Fri, 6: Sat

    const isSecondaryDay = (secDay === "saturday" && dayOfWeek === 6) || (secDay === "thursday" && dayOfWeek === 4);
    if (isSecondaryDay) {
      if (secMode === "full_day") {
        Core.safeShowToast(Core.t("weekendHolidayNotice", "Activities cannot be logged on company weekend / day off."), "warning");
        return;
      }
      if (secMode === "pm_only" && period === Core.PERIODS.PM) {
        Core.safeShowToast(Core.t("weekendPmNotice", "Evening activities cannot be logged on company half-day off."), "warning");
        return;
      }
    }

    const savedAct = Core.StoreAdapter.saveActivity(userId, curDateStr, period, {
      type,
      notes,
      updatedAt: new Date().toISOString(),
    });
    if (!savedAct) {
      Core.safeShowToast(Core.t("saveFailed", "Failed to save activity. Please try again."), "danger");
      return;
    }

    closeActivityModal();
    renderActivitiesView();
    Core.safeShowToast(Core.t("successAction"), "success");
  }

  function deleteCurrentActivity() {
    const curDateStr = Core._state.pendingActivityDate || Core.formatDate(Core._state.currentDate);
    if (window.ActivitiesDecisions && typeof window.ActivitiesDecisions.openDecisionModal === "function") {
      window.ActivitiesDecisions.openDecisionModal("activity", curDateStr, "delete");
    } else {
      const period = document.getElementById("activityPeriod")?.value || Core.PERIODS.AM;
      const userId = Core._state.currentUser?.id;
      if (!userId) return;
      const deleted = Core.StoreAdapter.deleteActivity(userId, curDateStr, period);
      if (!deleted) {
        Core.safeShowToast(Core.t("deleteFailed", "Failed to delete activity. Please try again."), "danger");
        return;
      }
      closeActivityModal();
      renderActivitiesView();
      Core.safeShowToast(Core.t("activityDeleted"), "info");
    }
  }

  window.ActivitiesDaily = {
    renderDailyActivities,
    renderActivitiesView,
    renderPeriodCard,
    renderWeeklyOverview,
    openActivityModal,
    closeActivityModal,
    handleActivitySubmit,
    deleteCurrentActivity,
    onDailyEmployeeChange,
    getDailyViewableUsers,
  };
})(window);