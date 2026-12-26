/**
 * @file dashboard.js
 * @description Comprehensive role-adaptive dashboard engine for PharmaCare.
 * Includes: Team planned visits visibility for DMs with 7-day auto-expiry & double visit linking, LM hierarchy, and dynamic KPIs.
 */

function renderDashboard() {
  const container = document.getElementById("pageContent");
  if (!container) return;

  const user = window.checkAuth ? window.checkAuth() : null;
  if (!user) {
    if (typeof showToast === "function") {
      showToast("Session expired or unauthorized. Please log in.", "warning");
    }
    window.location.replace("login.html");
    return;
  }
  const role = window.normalizeRole ? window.normalizeRole(user.role) : String(user.role || "").toLowerCase();
  if (!role) {
    window.location.replace("login.html");
    return;
  }
  const userName = user.name || "User";
  if (typeof window.destroyAllCharts === "function") {
    window.destroyAllCharts();
  }

  container.replaceChildren();

  try {
    if (role === "medical_rep" || role === "rep") {
      container.innerHTML = renderRepDashboard(userName, user);
    } else if (role === "district_manager" || role === "dm") {
      container.innerHTML = renderDMDashboard(userName, user);
    } else if (role === "line_manager" || role === "lm") {
      container.innerHTML = renderLMDashboard(userName, user);
    } else if (role === "product_manager" || role === "pm") {
      container.innerHTML = renderPMDashboard(userName, user);
    } else if (role === "business_unit" || role === "bu" || role === "general_manager" || role === "gm") {
      container.innerHTML = renderBUDashboard(userName, user);
    } else if (role === "hr") {
      container.innerHTML = renderHRDashboard(userName);
    } else if (role === "admin") {
      container.innerHTML = renderAdminDashboard(userName, user);
    } else {
      container.innerHTML = renderRepDashboard(userName, user);
    }

    attachDashboardModal();
    animateCounters();
    if (window.applyTranslations) window.applyTranslations();
    setTimeout(() => {
      initDashboardCharts(user);
    }, 50);
  } catch (renderErr) {
    console.error("Dashboard render failed:", renderErr);
    container.innerHTML = `
      <div class="card dash-fallback-card">
        <div class="dash-fallback-icon"><svg viewBox="0 0 24 24" width="28" height="28" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg></div>
        <h3 class="dash-fallback-title">New App Update Available</h3>
        <p class="dash-fallback-msg">
          A new update has been released. Please refresh your browser cache to apply changes.
        </p>
        <button data-dash-action="reload-cache" class="btn btn-primary dash-fallback-btn">
          <svg class="btn-svg-icon" viewBox="0 0 24 24"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg> Refresh & Clear Cache
        </button>
      </div>
    `;
  }
}

/**
 * Renders the Representative Dashboard.
 */
function attachDashboardModal() {
  if (document.getElementById("dashCompleteModal")) return;

  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const t = dashboardTranslations[lang] || dashboardTranslations.en;

  const modalHtml = `
    <div class="modal-overlay dash-complete-modal-overlay" id="dashCompleteModal">
      <div class="modal-box dash-complete-modal-box" id="dashModalCard">
        <div class="dash-complete-header">
          <h4 id="dashModalTitle" class="dash-complete-title">${t.convert_to_actual}</h4>
          <button type="button" data-dash-action="close-complete-modal" class="dash-complete-close-btn">&times;</button>
        </div>
        <form id="dashCompleteForm" onsubmit="handleDashCompleteSubmit(event)">
          <div class="row g-2 mb-3">
            <div class="col-6 form-group">
              <label class="form-label fw-bold small" id="lblDashDate">Visit Day</label>
              <input type="date" id="dashVisitDate" class="form-control" required onchange="updateDashModalDayDisplay()">
              <div id="dashModalDayDisplay" class="mt-1 small fw-bold text-primary"></div>
            </div>
            <div class="col-6 form-group">
              <label class="form-label fw-bold small" id="lblDashTime">Visit Time (HH:MM)</label>
              <input type="time" id="dashVisitTime" class="form-control" required>
            </div>
          </div>
          <div id="dashInsertionMetaContainer" class="dash-meta-box">
            <div>
              <strong>Insertion Date:</strong>
              <span id="dashInsertionDateDisplay" class="dash-meta-value">-</span>
            </div>
            <div>
              <strong>Insertion Time:</strong>
              <span id="dashInsertionTimeDisplay" class="dash-meta-value">-</span>
            </div>
          </div>

          <div id="dashLockedDoubleBadge" class="dash-locked-double-badge">
            <span class="fs-5"><svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="m11 17 2 2a1 1 0 0 0 1.4 0l4.3-4.3a1 1 0 0 0 0-1.4l-3-3a1 1 0 0 0-1.4 0l-1.3 1.3"/><path d="m14.7 6.3 3.6 3.6a2 2 0 0 1 0 2.8l-1.6 1.6"/><path d="m3 14 3.7-3.7a2 2 0 0 1 2.8 0l1.5 1.5"/><path d="m7 18 2 2a1 1 0 0 0 1.4 0l1.3-1.3"/></svg></span>
            <span id="dashLockedDoubleText">Accompanied Double Visit</span>
          </div>

          <div class="form-group mb-3" id="dashVisitTypeContainer">
            <label class="form-label fw-bold small" id="lblDashType">${t.visit_type}</label>
            <div class="d-flex gap-3 align-items-center small">
              <label class="d-inline-flex align-items-center gap-1 cursor-pointer">
                <input type="radio" name="dashVisitType" value="single" checked onchange="toggleDashDoubleVisit()">
                <span id="lblDashSingle">${t.single_visit}</span>
              </label>
              <label class="d-inline-flex align-items-center gap-1 cursor-pointer">
                <input type="radio" name="dashVisitType" value="double" onchange="toggleDashDoubleVisit()">
                <span id="lblDashDouble">${t.double_visit}</span>
              </label>
            </div>
          </div>

          <div class="form-group mb-3" id="dashDoubleSection" style="display: none;">
            <label class="form-label fw-bold small" id="lblDashAccompanied">${t.accompanied_by}</label>
            <div id="dashCompanionsContainer" class="d-flex flex-wrap gap-2">
            </div>
          </div>

          <div class="form-group mb-3">
            <label class="form-label fw-bold small" id="lblDashProducts">${t.products_discussed}</label>
            <div id="dashProdContainer" class="dash-prod-container">
            </div>
          </div>

          <div class="form-group mb-3">
            <label class="form-label fw-bold small" id="lblDashFeedback">${t.visit_feedback}</label>
            <textarea id="dashVisitComment" class="form-control" rows="2" placeholder="Enter visit feedback..."></textarea>
          </div>

          <div class="dash-complete-footer">
            <button type="button" class="btn btn-secondary px-3" data-dash-action="close-complete-modal">${t.cancel}</button>
            <button type="submit" class="btn btn-primary px-3 fw-bold" id="btnDashSubmit">${t.confirm_actual_visit}</button>
          </div>
        </form>
      </div>
    </div>
  `;
  document.body.insertAdjacentHTML("beforeend", modalHtml);
}

function toggleDashDoubleVisit() {

  const checked = document.querySelector('input[name="dashVisitType"]:checked');
  const section = document.getElementById("dashDoubleSection");
  if (section && checked) {
    section.style.display = checked.value === "double" ? "block" : "none";
  }
};

function populateDashCompanions(repId) {
  const container = document.getElementById("dashCompanionsContainer");
  if (!container) return;
  container.replaceChildren();

  const users = getDashboardUsers();
  const normRole = (u) => (window.normalizeRole ? window.normalizeRole(u && u.role) : String((u && u.role) || "").toLowerCase());
  const managerRoles = ["district_manager", "line_manager", "business_unit", "product_manager"];
  let managers = [];

  if (repId) {
    let chain = [];
    if (typeof window.getManagerChain === "function") {
      chain = window.getManagerChain(repId);
    } else {
      let curr = users.find((u) => u.id === repId);
      while (curr && curr.managerId) {
        curr = users.find((u) => u.id === curr.managerId);
        if (curr) chain.push(curr);
      }
    }
    const repLines = typeof window.getUserLines === "function" ? window.getUserLines(repId).map((l) => l.id) : [];
    const linePMs = repLines.length > 0
      ? users.filter((u) => {
          if (u.id === repId || u.status === "Inactive" || normRole(u) !== "product_manager") return false;
          const uLines = typeof window.getUserLines === "function" ? window.getUserLines(u.id).map((l) => l.id) : _dashUserLineIds(u);
          return uLines.some((lid) => repLines.includes(lid));
        })
      : [];
    const seenIds = new Set();
    managers = [...chain, ...linePMs].filter((u) => {
      if (!u || !u.id || u.id === repId || seenIds.has(u.id)) return false;
      if (!managerRoles.includes(normRole(u)) || u.status === "Inactive") return false;
      seenIds.add(u.id);
      return true;
    });
  }

  const roleTags = {
    district_manager: "DM",
    line_manager: "LM",
    business_unit: "BU",
    product_manager: "PM",
  };

  managers.forEach((m) => {
    const tag = roleTags[normRole(m)] || "Mgr";
    const val = `${m.name} (${tag})`;
    const lbl = document.createElement("label");
    lbl.className = "pill-item";
    lbl.style.cssText =
      "display: inline-flex; align-items: center; gap: 6px; cursor: pointer; padding: 6px 12px; border: 1px solid var(--gray-300); border-radius: 8px; font-size: 0.82rem;";
    lbl.innerHTML = `<input type="checkbox" name="dashDoubleCompanion" value="${window.escapeHtml(val)}" data-user-id="${window.escapeHtml(m.id)}"> ${window.escapeHtml(val)}`;
    container.appendChild(lbl);
  });
}

window.openCompletePlanModal = function (visitId, isJoinDouble = false) {
  targetVisitToCompleteId = visitId;
  isCurrentActionJoinDouble = !!isJoinDouble;

  const modal = document.getElementById("dashCompleteModal");
  if (!modal) return;

  const visits = getDashboardVisits();
  const target = visits.find((v) => v.id === visitId);

  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const t = dashboardTranslations[lang] || dashboardTranslations.en;
  const users = getDashboardUsers();

  const titleEl = document.getElementById("dashModalTitle");
  const typeContainer = document.getElementById("dashVisitTypeContainer");
  const lockedBadge = document.getElementById("dashLockedDoubleBadge");
  const lockedText = document.getElementById("dashLockedDoubleText");
  const doubleSection = document.getElementById("dashDoubleSection");

  if (isCurrentActionJoinDouble) {
    const rep = users.find((u) => u.id === (target && target.repId));
    const repName = rep ? rep.name : "Medical Rep";
    if (titleEl) titleEl.innerHTML = `<svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg> ${t.join_double_visit} - ${window.escapeHtml(repName)}`;
    if (typeContainer) typeContainer.style.display = "none";
    if (lockedBadge) lockedBadge.style.display = "flex";
    if (lockedText) {
      lockedText.innerText = `Double Visit with Rep: ${repName}`;
    }
    if (doubleSection) doubleSection.style.display = "none";
  } else {
    if (titleEl) titleEl.innerText = t.convert_to_actual;
    if (typeContainer) typeContainer.style.display = "block";
    if (lockedBadge) lockedBadge.style.display = "none";

    const isDouble = target && target.visitType === "double";
    const singleRadio = document.querySelector(
      'input[name="dashVisitType"][value="single"]',
    );
    const doubleRadio = document.querySelector(
      'input[name="dashVisitType"][value="double"]',
    );
    if (isDouble && doubleRadio) {
      doubleRadio.checked = true;
    } else if (singleRadio) {
      singleRadio.checked = true;
    }

    const authUser = (window.checkAuth && window.checkAuth()) || (window.DEMO_MODE && window.MASTER_DATA && window.MASTER_DATA.currentUser) || null;
    const activeRepId =
      (target && target.repId) ||
      (authUser ? authUser.id : "") ||
      "";
    populateDashCompanions(activeRepId);
    toggleDashDoubleVisit();

    if (target && target.doubleWithUserName) {
      document
        .querySelectorAll('input[name="dashDoubleCompanion"]')
        .forEach((cb) => {
          if (target.doubleWithUserName.includes(cb.value)) cb.checked = true;
        });
    }
  }

  const lblTime = document.getElementById("lblDashTime");
  if (lblTime) lblTime.innerText = t.visit_time;
  const lblType = document.getElementById("lblDashType");
  if (lblType) lblType.innerText = t.visit_type;
  const lblSingle = document.getElementById("lblDashSingle");
  if (lblSingle) lblSingle.innerText = t.single_visit;
  const lblDouble =
    document.getElementById("lblDashDouble") ||
    document.getElementById("lblDouble");
  if (lblDouble) lblDouble.innerText = t.double_visit;
  const lblAccompanied = document.getElementById("lblDashAccompanied");
  if (lblAccompanied) lblAccompanied.innerText = t.accompanied_by;
  const lblProducts = document.getElementById("lblDashProducts");
  if (lblProducts) lblProducts.innerText = t.products_discussed;
  const lblFeedback = document.getElementById("lblDashFeedback");
  if (lblFeedback) lblFeedback.innerText = t.visit_feedback;

  const now = (window.getSystemDate && window.getSystemDate()) || new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const todayISO = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const twoDaysAgo = new Date(now);
  twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);
  const twoDaysAgoISO = `${twoDaysAgo.getFullYear()}-${pad(twoDaysAgo.getMonth() + 1)}-${pad(twoDaysAgo.getDate())}`;

  const minAllowedBacklog = (typeof window.getVisitBacklogMinDateStr === "function")
    ? window.getVisitBacklogMinDateStr()
    : twoDaysAgoISO;

  const dateInput = document.getElementById("dashVisitDate");
  if (dateInput) {
    dateInput.max = todayISO;
    dateInput.min = minAllowedBacklog;
    if (target && target.date && target.date >= minAllowedBacklog && target.date <= todayISO) {
      dateInput.value = target.date;
    } else {
      dateInput.value = todayISO;
    }
    updateDashModalDayDisplay();
  }
  const timeStr = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  document.getElementById("dashVisitTime").value = timeStr;

  const dashInsDateEl = document.getElementById("dashInsertionDateDisplay");
  const dashInsTimeEl = document.getElementById("dashInsertionTimeDisplay");
  if (dashInsDateEl) dashInsDateEl.innerText = `${todayISO} (Auto on Complete)`;
  if (dashInsTimeEl) dashInsTimeEl.innerText = `${timeStr} (Auto on Complete)`;

  const lblDate = document.getElementById("lblDashDate");
  if (lblDate) lblDate.innerText = t.visit_day || "Visit Day";

  document.getElementById("dashVisitComment").value =
    (target && target.comment) || "";
  const giveawayInput = document.getElementById("dashVisitGiveawaySamples");
  if (giveawayInput) {
    giveawayInput.value = (target && target.giveawaySamples) || "";
  }

  const container = document.getElementById("dashProdContainer");
  if (container) {
    container.replaceChildren();
    const modalAuth = (window.checkAuth && window.checkAuth()) || (window.DEMO_MODE && window.MASTER_DATA && window.MASTER_DATA.currentUser) || null;
    const effectiveRepId = (target && target.repId) || (modalAuth && modalAuth.id) || "";
    const repLines = (effectiveRepId && typeof window.getUserLines === "function")
      ? window.getUserLines(effectiveRepId)
      : [];
    const repLineIds = repLines.map((l) => l.id);
    const allLines = (window.store && window.store.productLines ? window.store.productLines.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.productLines) || [];

    let linesToShow = allLines;
    if (repLines.length > 0) {
      linesToShow = allLines.filter((l) => repLineIds.includes(l.id));
    }
    let productsToShow = [];
    linesToShow.forEach((line) => {
      if (line.products) productsToShow.push(...line.products);
    });

    if (productsToShow.length === 0) {
      container.innerHTML =
        '<span class="text-muted small">No products available.</span>';
    } else {
      const selectedProds = (target && (target.productIds && target.productIds.length ? target.productIds : target.products)) || [];
      productsToShow.forEach((prod) => {
        const displayName =
          prod.dosage &&
          !prod.name.toLowerCase().includes(prod.dosage.toLowerCase())
            ? `${prod.name} ${prod.dosage}`
            : prod.name;
        const isChecked =
          selectedProds.includes(prod.id) ||
          selectedProds.includes(displayName) ||
          selectedProds.includes(prod.name);
        const lbl = document.createElement("label");
        lbl.className = "pill-item";
        lbl.style.cssText =
          "display: inline-flex; align-items: center; gap: 6px; cursor: pointer; padding: 4px 8px; border-radius: 6px; font-size: 0.82rem;";
        lbl.innerHTML = `<input type="checkbox" name="dashProd" value="${window.escapeHtml(prod.id)}" data-name="${window.escapeHtml(displayName)}" ${isChecked ? "checked" : ""}> ${window.escapeHtml(displayName)}`;
        container.appendChild(lbl);
      });
    }
  }

  modal.style.display = "flex";
  modal.classList.add("active");
};

function updateDashModalDayDisplay() {
  const dateInput = document.getElementById("dashVisitDate");
  const displayEl = document.getElementById("dashModalDayDisplay");
  if (!dateInput || !displayEl) return;
  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const dt =
    typeof window.formatVisitDateTime === "function"
      ? window.formatVisitDateTime(dateInput.value, null, lang)
      : { dayName: "" };
  displayEl.textContent = dt.dayName ? dt.dayName : "";
}

window.updateDashModalDayDisplay = updateDashModalDayDisplay;

if (typeof document !== "undefined") {
  document.addEventListener("click", (e) => {
    const m = document.getElementById("dashCompleteModal");
    if (m && e.target === m) closeDashCompleteModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" || e.keyCode === 27) {
      const m = document.getElementById("dashCompleteModal");
      if (m && (m.classList.contains("active") || m.style.display === "flex")) {
        closeDashCompleteModal();
      }
    }
  });
}

function closeDashCompleteModal() {

  const modal = document.getElementById("dashCompleteModal");
  if (modal) {
    modal.style.display = "none";
    modal.classList.remove("active");
  }
  const submitBtn = document.getElementById("btnDashSubmit");
  if (submitBtn) {
    submitBtn.disabled = false;
    if (submitBtn.dataset.originalText) submitBtn.innerText = submitBtn.dataset.originalText;
  }
  targetVisitToCompleteId = null;
  isCurrentActionJoinDouble = false;
};

window.handleDashCompleteSubmit = function (e) {
  e.preventDefault();
  if (!targetVisitToCompleteId) return;

  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const submitBtn = document.getElementById("btnDashSubmit");
  if (submitBtn) {
    if (submitBtn.disabled) return;
    submitBtn.disabled = true;
    submitBtn.dataset.originalText = submitBtn.innerText;
    submitBtn.innerText = "Saving... ⏳";
  }

  const resetSubmitBtn = () => {
    if (submitBtn) {
      submitBtn.disabled = false;
      if (submitBtn.dataset.originalText) submitBtn.innerText = submitBtn.dataset.originalText;
    }
  };

  try {
    _handleDashCompleteSubmitInner(lang, resetSubmitBtn);
  } catch (err) {
    console.error("Error completing dashboard visit:", err);
    resetSubmitBtn();
    if (typeof showToast === "function") showToast("Failed to save visit. Please try again.", "error");
  }
};

function _handleDashCompleteSubmitInner(lang, resetSubmitBtn) {

  const dateInput = document.getElementById("dashVisitDate");
  const now = (window.getSystemDate && window.getSystemDate()) || new Date();
  const todayISO = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const dateVal = dateInput && dateInput.value ? dateInput.value : todayISO;
  const twoDaysAgo = new Date(now);
  twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);
  const twoDaysAgoISO = `${twoDaysAgo.getFullYear()}-${String(twoDaysAgo.getMonth() + 1).padStart(2, "0")}-${String(twoDaysAgo.getDate()).padStart(2, "0")}`;

  const minAllowedBacklog = (typeof window.getVisitBacklogMinDateStr === "function")
    ? window.getVisitBacklogMinDateStr()
    : twoDaysAgoISO;
  const limitDays = (typeof window.getVisitBacklogLimitDays === "function")
    ? window.getVisitBacklogLimitDays()
    : 2;

  if (dateVal > todayISO) {
    resetSubmitBtn();
    const msg = "Cannot log an actual visit in a future date.";
    showToast(msg, "warning");
    return;
  }
  if (dateVal < minAllowedBacklog) {
    resetSubmitBtn();
    const msg = limitDays === 0
      ? "Company policy requires same-day visit logging only."
      : `Company policy does not allow logging visits older than ${limitDays} day(s).`;
    showToast(msg, "warning");
    return;
  }
  const timeVal =
    document.getElementById("dashVisitTime").value ||
    `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const commentVal = document.getElementById("dashVisitComment").value;
  const giveawayVal = (document.getElementById("dashVisitGiveawaySamples")?.value || "").trim();
  const checkedProductInputs = Array.from(
    document.querySelectorAll('input[name="dashProd"]:checked'),
  );
  const selectedProductIds = checkedProductInputs.map((c) => c.value);
  const selectedProductNames = checkedProductInputs.map((c) => c.dataset.name || c.value);

  let visitType = "single";
  let doubleWithUserName = "";
  let doubleWithUserId = null;
  let doubleWithUserIds = [];

  if (isCurrentActionJoinDouble) {
    visitType = "double";
    const authUser =
      (window.checkAuth && window.checkAuth()) ||
      (window.DEMO_MODE && window.MASTER_DATA && window.MASTER_DATA.currentUser) ||
      {};
    const joinRole = window.normalizeRole ? window.normalizeRole(authUser.role) : String(authUser.role || "").toLowerCase();
    const joinTagMap = {
      district_manager: "DM",
      line_manager: "LM",
      business_unit: "BU",
      product_manager: "PM",
      admin: "Admin",
    };
    const joinTag = joinTagMap[joinRole] || "Mgr";
    const joinName = authUser.name || "Manager";
    doubleWithUserName = `${joinName} (${joinTag})`;
    doubleWithUserId = authUser.id || null;
    if (doubleWithUserId) doubleWithUserIds = [doubleWithUserId];
  } else {
    const typeChecked = document.querySelector(
      'input[name="dashVisitType"]:checked',
    );
    visitType = typeChecked ? typeChecked.value : "single";
    if (visitType === "double") {
      const checkedCompanions = Array.from(
        document.querySelectorAll('input[name="dashDoubleCompanion"]:checked'),
      );
      const companions = checkedCompanions.map((c) => c.value);
      if (companions.length === 0) {
        resetSubmitBtn();
        const msg = "Please select at least one companion for the double visit.";
        showToast(msg, "warning");
        return;
      }
      doubleWithUserName = companions.join(", ");
      doubleWithUserIds = checkedCompanions
        .map((c) => c.dataset.userId || "")
        .filter(Boolean);
      if (doubleWithUserIds.length > 0) {
        doubleWithUserId = doubleWithUserIds[0];
      } else {
        const allUsers = getDashboardUsers();
        const matchedMgr = allUsers.find((u) =>
          companions.some((compStr) => compStr.startsWith(`${u.name} (`) || compStr === u.name),
        );
        if (matchedMgr) {
          doubleWithUserId = matchedMgr.id;
          doubleWithUserIds = [matchedMgr.id];
        }
      }
    }
  }

  const visits = getDashboardVisits();
  const target = visits.find((v) => v.id === targetVisitToCompleteId);
  if (!target) {
    resetSubmitBtn();
    return;
  }

  const authUser =
    (window.checkAuth && window.checkAuth()) ||
    (window.DEMO_MODE && window.MASTER_DATA && window.MASTER_DATA.currentUser) ||
    null;
  if (!authUser || !authUser.id) {
    resetSubmitBtn();
    if (typeof showToast === "function") {
      showToast("Unauthorized: An active login session is required to submit visits.", "error");
    }
    return;
  }
  const targetRepId = target.repId || authUser.id;

  // Authorization Guard: Verify ownership or managerial permissions (GM is view-only oversight)
  const normAuthRole = window.normalizeRole ? window.normalizeRole(authUser.role) : String(authUser.role || "").toLowerCase();
  const isAdmin = normAuthRole === "admin";
  const isGM = normAuthRole === "general_manager" || normAuthRole === "gm";
  const canManage = (!isGM && authUser && target.repId && typeof window.canApproveFor === "function")
    ? window.canApproveFor(target.repId)
    : false;

  if (isCurrentActionJoinDouble) {
    // Only authorized managers (or admin) can join visits as a double visit accompaniment
    if (!isAdmin && !canManage) {
      resetSubmitBtn();
      if (typeof showToast === "function") {
        showToast("Unauthorized: Only authorized managers can join visits as a double visit accompaniment.", "error");
      }
      return;
    }
    if (target.status !== "planned") {
      resetSubmitBtn();
      if (typeof showToast === "function") {
        showToast("Cannot complete a visit that is still pending approval.", "warning");
      }
      return;
    }
  } else {
    // Standard completion: must be the assigned rep, authorized manager, or admin (never GM)
    if (isGM) {
      resetSubmitBtn();
      if (typeof showToast === "function") {
        showToast("Unauthorized: General Manager has view-only oversight and cannot complete visits.", "error");
      }
      return;
    }
    const isOwner = authUser && authUser.id && target.repId && (authUser.id === target.repId);
    if (!isOwner && !isAdmin && !canManage) {
      resetSubmitBtn();
      if (typeof showToast === "function") {
        showToast("Unauthorized: You cannot complete visits assigned to another representative.", "error");
      }
      return;
    }
    if (String(target.status || "").toLowerCase() !== "planned") {
      resetSubmitBtn();
      if (typeof showToast === "function") {
        showToast("Only approved planned visits can be marked as completed.", "warning");
      }
      return;
    }
  }

  // SFE Audit Check: Validate public holiday and leave
  if (typeof window.checkVisitDateAllowed === "function") {
    const dateCheck = window.checkVisitDateAllowed(dateVal, targetRepId, lang);
    if (!dateCheck.allowed) {
      resetSubmitBtn();
      showToast(dateCheck.message, "warning");
      return;
    }
  }

  // SFE Audit Check: Prevent duplicate visit for the same doctor on the new date
  if (dateVal !== target.date && target.doctorId && typeof window.isDoctorAlreadyVisitedToday === "function") {
    if (window.isDoctorAlreadyVisitedToday(target.doctorId, dateVal, targetRepId, target.id)) {
      resetSubmitBtn();
      showToast("A visit for this account already exists on the selected date.", "warning");
      return;
    }
  }

  // SFE Audit Check: Validate minimum 10-minute buffer and no overlapping visits
  if (typeof window.checkVisitTimeConflict === "function") {
    const timeConflict = window.checkVisitTimeConflict(targetRepId, dateVal, timeVal, target.id);
    if (timeConflict.hasConflict) {
      resetSubmitBtn();
      const conflictingTarget = timeConflict.conflictingVisit.doctorName || timeConflict.conflictingVisit.doctorId || "";
      const conflictingTime = timeConflict.conflictingVisit.time || timeVal;
      const msg = timeConflict.exactMatch
        ? `Another visit is already recorded at the exact same time (${conflictingTime}) for (${conflictingTarget}).`
        : `Minimum time between visits must be at least ${timeConflict.minRequired} minutes when location tracking is active. Another visit exists at (${conflictingTime}) for (${conflictingTarget}).`;
      showToast(msg, "warning");
      return;
    }
  }

  if (target) {
    target.status = "completed";
    target.date = dateVal;
    target.time = timeVal;
    const nowStamp = (window.getSystemDate && window.getSystemDate()) || new Date();
    const localTodayStr = (typeof window.getSystemTodayStr === "function") ? window.getSystemTodayStr() : `${nowStamp.getFullYear()}-${String(nowStamp.getMonth() + 1).padStart(2, "0")}-${String(nowStamp.getDate()).padStart(2, "0")}`;
    target.insertionDate = localTodayStr;
    target.insertionTime = `${String(nowStamp.getHours()).padStart(2, "0")}:${String(nowStamp.getMinutes()).padStart(2, "0")}`;
    target.completedAt = nowStamp.toISOString();
    if (!target.createdAt) target.createdAt = nowStamp.toISOString();
    target.entryDate = target.insertionDate;
    target.comment = commentVal;
    if (document.getElementById("dashVisitGiveawaySamples")) {
      target.giveawaySamples = giveawayVal;
    }
    target.productIds = selectedProductIds;
    target.products = selectedProductNames;
    target.visitType = visitType;
    target.doubleWithUserName = doubleWithUserName;
    if (doubleWithUserId) {
      target.doubleWithUserId = doubleWithUserId;
      target.doubleWithUserIds = doubleWithUserIds.length > 0 ? doubleWithUserIds : [doubleWithUserId];
    } else if (visitType === "single") {
      delete target.doubleWithUserId;
      delete target.doubleWithUserIds;
    }
    target.source = "plan";

    const isCurrentlyOffline = typeof navigator !== "undefined" && !navigator.onLine;
    if (isCurrentlyOffline) {
      target.isOffline = true;
      if (!target.offlineLoggedAt) target.offlineLoggedAt = nowStamp.toISOString();
      target.syncedToCloud = false;
    } else {
      target.syncedToCloud = true;
    }

    if (window.store && window.store.visits && typeof window.store.visits.update === "function") {
      window.store.visits.update(target.id, target);
    } else if (window.saveDataToStorage) {
      window.saveDataToStorage();
    }
  }

  closeDashCompleteModal();
  renderDashboard();
  if (typeof showToast === "function") {
    const isCurrentlyOffline = typeof navigator !== "undefined" && !navigator.onLine;
    const msg = isCurrentlyOffline
      ? "Visit converted offline. It will automatically sync once online."
      : "Visit converted to actual successfully.";
    showToast(msg, isCurrentlyOffline ? "info" : "success");
  }
};

function animateCounters() {
  document.querySelectorAll(".counter").forEach((counter) => {
    const target = parseFloat(counter.getAttribute("data-target")) || 0;
    counter.innerText = target;
  });
}



window.currentRepPlanTab = window.currentRepPlanTab || "auto";
window.currentRepPlanDate = window.currentRepPlanDate || null;

window.switchRepPlanTab = function (tab) {
  window.currentRepPlanTab = tab;
  window.currentRepPlanDate = null;
  renderDashboard();
};

window.switchRepPlanDate = function (dateStr) {
  if (dateStr) {
    window.currentRepPlanTab = "date";
    window.currentRepPlanDate = dateStr;
  } else {
    window.currentRepPlanTab = "today";
    window.currentRepPlanDate = null;
  }
  renderDashboard();
};

window.addEventListener("storage", (e) => {
  if (e.key === "pharma_master_data") {
    renderDashboard();
  }
});

document.addEventListener("pharma:storage:synced", () => {
  renderDashboard();
});

document.addEventListener("DOMContentLoaded", () => {
  const user =
    (window.requireAuth && window.requireAuth()) ||
    (window.checkAuth && window.checkAuth());
  if (!user) return;
  window.currentUser = user;
  if (window.initPage) window.initPage("home");
  renderDashboard();
});


// Defensive fallback for openRescheduleModal if reschedule.js has not finished loading
if (typeof window.openRescheduleModal !== "function") {
  window.openRescheduleModal = function (id) {
    if (typeof showToast === "function") {
      showToast("Redirecting to calendar for visit rescheduling...", "info");
    }
    window.location.href = "calendar.html";
  };
}


// Secure Event Delegation Handler for all dashboard actions (eliminates inline onclick & prevents attribute XSS)
document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-dash-action]");
  if (!btn) return;
  const action = btn.dataset.dashAction;
  if (action === "dismiss-banner") {
    btn.closest(".cycle-campaign-banner")?.remove();
  } else if (action === "reload-cache") {
    if (window.forceClearCacheAndReload) {
      window.forceClearCacheAndReload();
    } else {
      window.location.reload(true);
    }
  } else if (action === "complete-plan") {
    const visitId = btn.dataset.visitId;
    const isJoin = btn.dataset.joinDouble === "true";
    if (typeof window.openCompletePlanModal === "function") {
      window.openCompletePlanModal(visitId, isJoin);
    }
  } else if (action === "reschedule") {
    const visitId = btn.dataset.visitId;
    if (typeof window.openRescheduleModal === "function") {
      window.openRescheduleModal(visitId);
    }
  } else if (action === "close-complete-modal") {
    if (typeof window.closeDashCompleteModal === "function") {
      window.closeDashCompleteModal();
    }
  } else if (action === "open-dm-team") {
    if (typeof window.openDmTeamModal === "function") {
      window.openDmTeamModal(btn.dataset.dmId);
    }
  } else if (action === "close-dm-team") {
    if (typeof window.closeDmTeamModal === "function") {
      window.closeDmTeamModal();
    }
  } else if (action === "switch-rep-plan-tab") {
    if (typeof window.switchRepPlanTab === "function") {
      window.switchRepPlanTab(btn.dataset.tab);
    }
  } else if (action === "change-dm-date") {
    if (typeof window.onDmChangeDate === "function") {
      window.onDmChangeDate(btn.dataset.date);
    }
  } else if (action === "switch-dm-schedule-tab") {
    if (typeof window.switchDmScheduleTab === "function") {
      window.switchDmScheduleTab(btn.dataset.tab);
    }
  } else if (action === "switch-dm-followup-filter") {
    if (typeof window.switchDmFollowUpFilter === "function") {
      window.switchDmFollowUpFilter(btn.dataset.mode);
    }
  } else if (action === "switch-line-filter") {
    const scope = btn.dataset.lineScope;
    const lineId = btn.dataset.lineId;
    if (scope === "dm" && typeof window.switchDmLineFilter === "function") {
      window.switchDmLineFilter(lineId);
    } else if (scope === "lm" && typeof window.switchLmLineFilter === "function") {
      window.switchLmLineFilter(lineId);
    } else if (scope === "bu" && typeof window.switchBuLineFilter === "function") {
      window.switchBuLineFilter(lineId);
    }
  }
});
