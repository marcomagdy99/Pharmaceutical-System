/**
 * @file plans-review.js
 * @description Medical Representative Plan Review & Approval Workflow for District Managers and Line Managers.
 */

// ============================================================================
// Section 1: Localization Dictionary
// ============================================================================
const plansReviewTranslations = {
  en: {
    pageTitle: "Plans to Review - PharmaCare",
    plansReviewTitle: "Plans to Review & Approvals",
    plansReviewSubtitle:
      "Review and approve planned visit schedules submitted by your Medical Representatives",
    btnGoToVisits: "Go to Visits",
    btnApproveAll: "Approve All Plans",
    btnApproveAllForRep: "Approve All for",
    btnRejectAllForRep: "Reject All",
    btnApprove: "Approve",
    btnReject: "Reject",
    statPendingVisits: "Pending Visits to Review",
    statPendingReps: "Representatives Awaiting Approval",
    statApprovedToday: "Approved Plans Active",
    allTeamReps: "All Team Representatives",
    colDoctor: "Doctor / Hospital",
    colDatePeriod: "Date & Period",
    colSpecialty: "Specialty / Class",
    colProducts: "Products",
    colActions: "Actions",
    noPendingPlans:
      "All submitted plans have been reviewed and approved! No pending plans waiting.",
    noMatchingPlansTitle: "No pending plans match your search or filter",
    noMatchingPlansDesc: "Try adjusting your search query, representative, or line filter.",
    toastApprovedSingle:
      "Visit approved successfully and added to active schedule!",
    toastApprovedAllRep:
      "All pending visits for representative approved successfully!",
    toastApprovedAllGlobal: "All team plans approved successfully!",
    toastRejected: "Visit rejected and representative notified with feedback.",
    modalRejectTitle: "Reject / Request Plan Edit",
    modalRejectSubtitle:
      "Please provide a reason or modification guidance for the representative.",
    modalRejectReasonLabel: "Rejection Reason / Guidance:",
    btnCancel: "Cancel",
    btnConfirmReject: "Confirm Rejection",
    btnAccompany: "Accompany",
    btnAccompanyDay: "Accompany Full Day",
    badgeAccompaniedLocked: "Accompanied (Locked)",
    badgeBookedOtherRep: "Booked with another rep",
    toastAccompanyDaySuccess:
      "Full-day field accompaniment confirmed and visits approved as planned!",
    toastAlreadyBooked:
      "You already have field accompaniment scheduled on this date with another rep.",
    btnApproveDay: "Approve Day",
    colPeriodOnly: "Period",
    toastAccompanySuccess:
      "Visit approved and set as joint field accompaniment on your Home dashboard!",
    badgePending: "Pending Approval",
    badgeHospital: "Hospital",
    badgeDoctor: "Doctor",
    badgeActingDm: "Acting DM (DM Vacant/Inactive)",
    badgeSupervisory: "Supervisory View (Awaiting DM)",
    actorTitleActingDm: "Line Manager (Acting DM)",
    actorTitleAdmin: "Administrator",
    actorTitleDm: "District Manager",
  },
};

// ============================================================================
// Section 2: State Management & Scoping
// ============================================================================
let activeRejectTarget = { visitId: null, repId: null };

function readDmAccompanimentsMap() {
  let localMap = {};
  try {
    const raw = localStorage.getItem("pharma_dm_accompaniments");
    if (raw) localMap = JSON.parse(raw) || {};
  } catch (e) {}
  const cloudMap = (window.MASTER_DATA && window.MASTER_DATA.dmAccompaniments && typeof window.MASTER_DATA.dmAccompaniments === "object")
    ? window.MASTER_DATA.dmAccompaniments
    : {};
  const merged = Object.assign({}, localMap);
  Object.keys(cloudMap).forEach((dmId) => {
    merged[dmId] = Object.assign({}, merged[dmId] || {}, cloudMap[dmId] || {});
  });
  return merged;
}

function saveDmAccompanimentsMap(map) {
  try {
    localStorage.setItem("pharma_dm_accompaniments", JSON.stringify(map || {}));
  } catch (e) {}
  if (window.MASTER_DATA) {
    window.MASTER_DATA.dmAccompaniments = map || {};
    if (typeof window.saveDataToStorage === "function") {
      window.saveDataToStorage();
    }
  }
}

var getDmAccompanimentSchedule = (typeof window !== "undefined" && window.getDmAccompanimentSchedule) || function (dmId) {
  const all = readDmAccompanimentsMap();
  return (all && all[dmId]) ? all[dmId] : {};
};

function getAuthenticatedPlanUser() {
  const user = (window.requireAuth ? window.requireAuth() : (window.checkAuth && window.checkAuth())) || null;
  if (!user || !user.id) return null;
  return user;
}

function getPlanStoreUsers() {
  return (window.store && window.store.users ? window.store.users.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];
}

function getPlanStoreAreas() {
  return (window.store && window.store.areas ? window.store.areas.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.areas) || [];
}

function getPlanStoreDoctors() {
  return (window.store && window.store.doctors ? window.store.doctors.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.doctors) || [];
}

function escapePlanHtml(val) {
  if (typeof window.escapeHtml === "function") return window.escapeHtml(val);
  return String(val === null || val === undefined ? "" : val)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getMasterVisits() {
  if (window.store && window.store.visits && typeof window.store.visits.getAll === "function") {
    return window.store.visits.getAll();
  }
  if (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.visits)) {
    return window.MASTER_DATA.visits;
  }
  try {
    const cached = localStorage.getItem("pharma_master_data");
    if (cached) {
      const data = JSON.parse(cached);
      if (data && Array.isArray(data.visits)) return data.visits;
    }
  } catch (e) {}
  return [];
}

function saveMasterVisits(visits, modifiedVisits = []) {
  const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;
  if (isOffline && Array.isArray(modifiedVisits)) {
    const nowIso = _getPlanNowIso();
    modifiedVisits.forEach((v) => {
      if (v) {
        v.isOffline = true;
        v.syncedToCloud = false;
        if (!v.offlineLoggedAt) v.offlineLoggedAt = nowIso;
      }
    });
  }
  if (window.MASTER_DATA) {
    window.MASTER_DATA.visits = visits;
  }
  if (window.store && window.store.visits && typeof window.store.visits.update === "function" && Array.isArray(modifiedVisits) && modifiedVisits.length > 0) {
    modifiedVisits.forEach((v) => {
      if (v && v.id) {
        window.store.visits.update(v.id, v);
      }
    });
    return;
  }
  if (typeof window.saveDataToStorage === "function") {
    window.saveDataToStorage();
  } else {
    try {
      const cached = localStorage.getItem("pharma_master_data");
      const data = cached ? JSON.parse(cached) : {};
      data.visits = visits;
      localStorage.setItem("pharma_master_data", JSON.stringify(data));
    } catch (e) {}
  }
  if (typeof window.syncVisitToCloud === "function" && Array.isArray(modifiedVisits)) {
    modifiedVisits.forEach((v) => {
      if (v && v.id) window.syncVisitToCloud("update", v);
    });
  }
  if (typeof document !== "undefined" && typeof CustomEvent === "function") {
    document.dispatchEvent(new CustomEvent("pharma:store:changed", {
      detail: { entity: "visits", action: "update", payload: modifiedVisits }
    }));
  }
}

function getScopedSubordinateReps(currentUser) {
  if (!currentUser || !currentUser.id) return [];
  const allUsers = getPlanStoreUsers();
  const role = window.normalizeRole
    ? window.normalizeRole(currentUser.role)
    : (currentUser.role || "").toLowerCase();

  const isRepUser = (u) => typeof window.isRepRole === "function"
    ? window.isRepRole(u)
    : ((window.normalizeRole ? window.normalizeRole(u.role) : (u.role || "").toLowerCase()) === "medical_rep");

  // Plan owners in scope: reps plus managers whose own plans smart-skip to
  // the next stage (DM plan -> LM, LM plan -> BU, BU plan -> Admin). PM/HR
  // never own plans.
  const isPlanOwner = (u) => {
    const r = window.normalizeRole ? window.normalizeRole(u.role) : (u.role || "").toLowerCase();
    return ["medical_rep", "district_manager", "line_manager", "business_unit"].includes(r);
  };
  if (role === "admin") {
    return allUsers.filter(isPlanOwner);
  }

  if (role === "general_manager" || role === "gm" || role === "business_unit" || role === "bu" || role === "line_manager" || role === "lm") {
    const subordinates = typeof window.getAllSubordinates === "function"
      ? window.getAllSubordinates(currentUser.id)
      : [];
    const subIds = new Set(subordinates.map((s) => s.id));
    return allUsers.filter((u) => isPlanOwner(u) && subIds.has(u.id));
  }

  if (role === "district_manager" || role === "dm") {
    return allUsers.filter(
      (u) =>
        (u.managerId === currentUser.id || u.dmId === currentUser.id) &&
        isRepUser(u),
    );
  }

  return [];
}

function getRepDirectDm(rep, allUsers) {
  if (!rep) return null;
  const users = allUsers || (window.store && window.store.users ? window.store.users.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];
  const dmId = rep.dmId || rep.managerId;
  if (!dmId) return null;
  return users.find((u) => {
    if (u.id !== dmId) return false;
    const r = window.normalizeRole ? window.normalizeRole(u.role) : (u.role || "").toLowerCase();
    return r === "district_manager" || r === "dm";
  }) || null;
}

function isRepDmActive(rep, allUsers) {
  const dm = getRepDirectDm(rep, allUsers);
  if (!dm || dm.isActive === false) return false;
  const status = (dm.status || "Active").toLowerCase();
  return status === "active";
}

function _getPlanNowIso() {
  return ((window.getSystemDate && window.getSystemDate()) || new Date()).toISOString();
}

function _resolvePlanActorTitle(role, t, rep, allUsers) {
  if (role === "admin") return t.actorTitleAdmin;
  if (role === "district_manager" || role === "dm") return t.actorTitleDm;
  const dmActive = rep ? isRepDmActive(rep, allUsers) : true;
  if (role === "business_unit" || role === "bu") {
    return !dmActive ? "Business Unit Manager (Acting DM)" : "Business Unit Manager";
  }
  if (role === "line_manager" || role === "lm") {
    return !dmActive ? t.actorTitleActingDm : "Line Manager";
  }
  return t.actorTitleDm;
}

function getPlansWfConfig() {
  return (
    (window.WorkflowEngine && typeof window.WorkflowEngine.getWorkflows === "function" && window.WorkflowEngine.getWorkflows().plans) ||
    (window.store && window.store.companySettings && typeof window.store.companySettings.get === "function" && (window.store.companySettings.get().approvalWorkflows || {}).plans) || {
      requireDm: true,
      requireLm: false,
      requireBu: false
    }
  );
}

function getEffectivePlanStage(visit) {
  if (visit && visit.planStage) return visit.planStage;
  if (visit && Array.isArray(visit.planChain)) return visit.planChain[0] || "admin";
  const wf = getPlansWfConfig();
  if (wf.requireDm !== false) return "dm";
  if (wf.requireLm) return "lm";
  if (wf.requireBu) return "bu";
  return "final";
}

function advancePlanVisitStep(visit, currentUser) {
  const wf = getPlansWfConfig();
  const role = window.normalizeRole
    ? window.normalizeRole(currentUser.role)
    : (currentUser.role || "").toLowerCase();
  const stage = getEffectivePlanStage(visit);

  // Next stage from Settings after the current one; Admin decides finally.
  // An acting LM/BU at the DM stage consumes only the DM step.
  let nextPlanStage = null;
  if (role !== "admin") {
    const order = ["dm", "lm", "bu"];
    // Frozen chain from creation wins over current Settings (Marco 2026-12-30).
    const enabled = Array.isArray(visit.planChain)
      ? { dm: visit.planChain.includes("dm"), lm: visit.planChain.includes("lm"), bu: visit.planChain.includes("bu") }
      : { dm: wf.requireDm !== false, lm: Boolean(wf.requireLm), bu: Boolean(wf.requireBu) };
    nextPlanStage = order.slice(order.indexOf(stage) + 1).find((x) => enabled[x]) || null;
  }
  const nextStatus = nextPlanStage ? "pending_approval" : "planned";

  const nowIso = _getPlanNowIso();
  if (!visit.planApprovals) visit.planApprovals = {};
  visit.planApprovals[stage] = {
    by: currentUser.id,
    name: currentUser.name,
    role,
    at: nowIso
  };
  visit.approvedBy = currentUser.id;
  visit.approvedByName = currentUser.name;
  visit.approvedAt = nowIso;
  visit.status = nextStatus;
  if (nextPlanStage) {
    visit.planStage = nextPlanStage;
  } else {
    delete visit.planStage;
  }
  return nextStatus;
}

function canUserApproveForRep(currentUser, rep, allUsers, visit = null) {
  if (!currentUser || !rep) return false;
  const role = window.normalizeRole
    ? window.normalizeRole(currentUser.role)
    : (currentUser.role || "").toLowerCase();

  // 1. Admin has full approval authority; General Manager is strictly view-only
  if (role === "admin") return true;
  if (role === "general_manager" || role === "gm") return false;

  // 2. Medical Reps never have approval authority
  if (role === "medical_rep" || role === "rep") return false;

  const users = allUsers || (window.store && window.store.users ? window.store.users.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];
  const plansWf = getPlansWfConfig();
  const stage = visit ? getEffectivePlanStage(visit) : null;

  // 3. District Manager: allowed only for reps directly reporting to them when DM stage is enabled
  if (role === "district_manager" || role === "dm") {
    if (stage && stage !== "dm") return false;
    if (!stage && plansWf.requireDm === false) return false;
    return rep.managerId === currentUser.id || rep.dmId === currentUser.id;
  }

  // 4. Line Manager / Business Unit: sequential tier check + Acting DM fallback
  if (role === "line_manager" || role === "lm" || role === "business_unit" || role === "bu") {
    const isBuRole = role === "business_unit" || role === "bu";
    const scopedReps = getScopedSubordinateReps(currentUser);
    if (!scopedReps.some((r) => r.id === rep.id)) return false;

    if (stage) {
      if (stage === "lm") return !isBuRole;
      if (stage === "bu") return isBuRole;
      if (stage === "dm") {
        const dmActive = isRepDmActive(rep, users);
        if (!dmActive) return !isBuRole || !(visit && Array.isArray(visit.planChain) ? visit.planChain.includes("lm") : plansWf.requireLm);
        return false;
      }
      return false;
    }

    if (isBuRole && plansWf.requireBu) return true;
    if (!isBuRole && plansWf.requireLm) return true;
    const dmActive = isRepDmActive(rep, users);
    if (!dmActive) return true;
    return false;
  }

  return false;
}

// ============================================================================
// Section 3: Initialization & Rendering
// ============================================================================
document.addEventListener("DOMContentLoaded", () => {
  if (window.initPage) {
    window.initPage("plans-review");
  }

  const currentUser = getAuthenticatedPlanUser();
  if (!currentUser) return;

  const userRole = window.normalizeRole
    ? window.normalizeRole(currentUser.role)
    : (currentUser.role || "").toLowerCase();

  if (userRole === "medical_rep" || userRole === "rep") {
    window.location.href = "calendar.html";
    return;
  }

  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  applyPlansReviewTranslations(lang);
  populatePlansLineFilter(currentUser);
  populateRepFilter(currentUser, window.selectedPlansLineId);
  renderPlansReview(currentUser);
});

document.addEventListener("languageChanged", () => {
  const currentUser = getAuthenticatedPlanUser();
  if (!currentUser) return;

  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  applyPlansReviewTranslations(lang);
  populatePlansLineFilter(currentUser);
  populateRepFilter(currentUser, window.selectedPlansLineId);
  renderPlansReview(currentUser);
});

function applyPlansReviewTranslations(lang) {
  const t = plansReviewTranslations[lang] || plansReviewTranslations.en;
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (t[key]) {
      if (el.tagName === "INPUT" && el.hasAttribute("placeholder")) {
        el.placeholder = t[key];
      } else {
        el.textContent = t[key];
      }
    }
  });
}

function populatePlansLineFilter(currentUser) {
  const lineSelect = document.getElementById("plansLineFilter");
  if (!lineSelect) return;

  const role = window.normalizeRole
    ? window.normalizeRole(currentUser.role)
    : (currentUser.role || "").toLowerCase();
  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const isFullAdmin = role === "admin" || role === "hr";
  const allActiveLines = window.store && window.store.productLines
    ? window.store.productLines.getAll().filter((l) => (l.status || "Active") === "Active")
    : ((window.MASTER_DATA && window.MASTER_DATA.productLines) || []);
  const userLines = isFullAdmin
    ? allActiveLines
    : (window.getUserLines ? window.getUserLines(currentUser.id) : []);
  const curVal = lineSelect.value;

  lineSelect.replaceChildren();

  if (isFullAdmin || userLines.length > 1) {
    const optAll = document.createElement("option");
    optAll.value = "all";
    optAll.textContent = "All Product Lines";
    lineSelect.appendChild(optAll);
  }

  userLines.forEach((l) => {
    const opt = document.createElement("option");
    opt.value = l.id;
    opt.textContent = `${l.name || l.nameAr}`;
    lineSelect.appendChild(opt);
  });

  if (curVal && Array.from(lineSelect.options).some((o) => o.value === curVal)) {
    lineSelect.value = curVal;
  } else {
    lineSelect.value = lineSelect.options[0]?.value || "all";
  }
  window.selectedPlansLineId = lineSelect.value;
}

window.onPlansLineFilterChange = function (selectedLineId) {
  window.selectedPlansLineId = selectedLineId;
  const currentUser = getAuthenticatedPlanUser();
  if (!currentUser) return;
  populateRepFilter(currentUser, selectedLineId);
  renderPlansReview(currentUser);
};

function populateRepFilter(currentUser, selectedLineId) {
  const select = document.getElementById("plansRepFilter");
  if (!select) return;

  const effectiveLineId = selectedLineId || window.selectedPlansLineId || document.getElementById("plansLineFilter")?.value || "all";
  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const t = plansReviewTranslations[lang] || plansReviewTranslations.en;
  let reps = getScopedSubordinateReps(currentUser);

  if (effectiveLineId !== "all") {
    reps = reps.filter((r) => {
      const rLines = window.getUserLines ? window.getUserLines(r.id) : [];
      return rLines.some((l) => l.id === effectiveLineId);
    });
  }

  const prevVal = select.value;
  select.replaceChildren();

  const optAll = document.createElement("option");
  optAll.value = "all";
  optAll.textContent = t.allTeamReps;
  select.appendChild(optAll);

  reps.forEach((r) => {
    const opt = document.createElement("option");
    opt.value = r.id;
    opt.textContent = `${r.name} (${r.employeeCode || "Rep"})`;
    select.appendChild(opt);
  });

  if (prevVal && Array.from(select.options).some((o) => o.value === prevVal)) {
    select.value = prevVal;
  }
}

function renderPlansReview(currentUser) {
  const container = document.getElementById("plansContainer");
  if (!container) return;

  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const t = plansReviewTranslations[lang] || plansReviewTranslations.en;

  const role = window.normalizeRole
    ? window.normalizeRole(currentUser.role)
    : (currentUser.role || "").toLowerCase();

  // Enforce business rule: Medical Reps are redirected to calendar
  if (role === "medical_rep" || role === "rep") {
    window.location.href = "calendar.html";
    return;
  }


  const effectiveLineId = window.selectedPlansLineId || document.getElementById("plansLineFilter")?.value || "all";
  let scopedReps = getScopedSubordinateReps(currentUser);
  if (effectiveLineId !== "all") {
    scopedReps = scopedReps.filter((r) => {
      const rLines = window.getUserLines ? window.getUserLines(r.id) : [];
      return rLines.some((l) => l.id === effectiveLineId);
    });
  }
  const scopedRepIds = scopedReps.map((r) => r.id);
  const allVisits = getMasterVisits();

  // Scoped pending visits matching the viewer's stage (Admins/GMs see all scoped pending visits)
  const allUsersForStage = getPlanStoreUsers();
  const viewerRoleLower = window.normalizeRole ? window.normalizeRole(currentUser.role) : (currentUser.role || "").toLowerCase();
  const pendingVisits = allVisits.filter((v) => {
    if (!scopedRepIds.includes(v.repId) || (v.status !== "pending_approval" && v.status !== "pending")) return false;
    if (effectiveLineId !== "all" && v.lineId && v.lineId !== effectiveLineId) return false;
    if (viewerRoleLower === "admin" || viewerRoleLower === "general_manager" || viewerRoleLower === "gm") return true;
    const repObj = scopedReps.find((r) => r.id === v.repId);
    return repObj && canUserApproveForRep(currentUser, repObj, allUsersForStage, v);
  });

  // Scoped approved visits
  const todayStr = ((window.getSystemDate && window.getSystemDate()) || new Date()).toISOString().slice(0, 10);
  const approvedVisits = allVisits.filter(
    (v) => scopedRepIds.includes(v.repId) && v.status === "planned" && v.approvedBy &&
      (!v.date || v.date >= todayStr) &&
      (effectiveLineId === "all" || !v.lineId || v.lineId === effectiveLineId),
  );

  // Update KPI counters
  const statPending = document.getElementById("statPendingCount");
  const statPendingReps = document.getElementById("statPendingRepsCount");
  const statApproved = document.getElementById("statApprovedCount");

  const distinctPendingRepIds = [...new Set(pendingVisits.map((v) => v.repId))];

  if (statPending) statPending.innerText = pendingVisits.length;
  if (statPendingReps) statPendingReps.innerText = distinctPendingRepIds.length;
  if (statApproved) statApproved.innerText = approvedVisits.length;

  const btnApproveAll = document.getElementById("btnApproveAllGlobal");
  if (btnApproveAll) {
    const allUsers = getPlanStoreUsers();
    const canApproveAny = pendingVisits.some((v) => {
      const rep = scopedReps.find((r) => r.id === v.repId);
      return rep && canUserApproveForRep(currentUser, rep, allUsers, v);
    });
    btnApproveAll.style.display =
      (canApproveAny && pendingVisits.length > 0) ? "inline-flex" : "none";
  }

  // Filter criteria
  const selectedRepId =
    document.getElementById("plansRepFilter")?.value || "all";
  const searchKeyword = (
    document.getElementById("plansSearchInput")?.value || ""
  )
    .toLowerCase()
    .trim();

  let displayedVisits = pendingVisits;
  if (selectedRepId !== "all") {
    displayedVisits = displayedVisits.filter((v) => v.repId === selectedRepId);
  }

  if (searchKeyword) {
    displayedVisits = displayedVisits.filter((v) => {
      const rep = scopedReps.find((r) => r.id === v.repId);
      return (
        (v.doctorName && v.doctorName.toLowerCase().includes(searchKeyword)) ||
        (rep && rep.name.toLowerCase().includes(searchKeyword)) ||
        (v.comment && v.comment.toLowerCase().includes(searchKeyword))
      );
    });
  }

  if (displayedVisits.length === 0) {
    const isFiltered = Boolean(searchKeyword || (selectedRepId && selectedRepId !== 'all') || (effectiveLineId && effectiveLineId !== 'all'));
    if (isFiltered) {
      container.innerHTML = `
        <div class="card border-0 shadow-sm rounded-4 p-5 text-center">
          <div style="margin-bottom: 12px; color: var(--text-muted);"><svg viewBox="0 0 24 24" width="48" height="48" stroke="currentColor" stroke-width="1.85" fill="none"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg></div>
          <h4 class="fw-bold rep-title mb-2">${t.noMatchingPlansTitle || 'No pending plans match your search'}</h4>
          <p class="text-muted small mb-0">${t.noMatchingPlansDesc || 'Try adjusting your search query, rep, or product line filter.'}</p>
        </div>
      `;
    } else {
      container.innerHTML = `
        <div class="card border-0 shadow-sm rounded-4 p-5 text-center">
          <div style="margin-bottom: 12px; color: #10b981;"><svg viewBox="0 0 24 24" width="48" height="48" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M5.8 11.3 2 22l10.7-3.79"/><path d="M4 3h.01"/><path d="M22 8h.01"/><path d="M15 2h.01"/><path d="M22 20h.01"/><circle cx="12" cy="12" r="3"/></svg></div>
          <h4 class="fw-bold rep-title mb-2">${t.noPendingPlans}</h4>
          <p class="text-muted small mb-3">All visit plans have been approved and are active in team schedules.</p>
          <div>
            <a href="visits.html" class="btn btn-primary btn-sm"><svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg> ${t.btnGoToVisits}</a>
          </div>
        </div>
      `;
    }
    return;
  }

  // Group visits by representative
  const grouped = {};
  displayedVisits.forEach((v) => {
    if (!grouped[v.repId]) grouped[v.repId] = [];
    grouped[v.repId].push(v);
  });

  const allAreas = getPlanStoreAreas();
  const allUsers = getPlanStoreUsers();
  const dmSchedule = getDmAccompanimentSchedule(currentUser.id);

  let html = "";
  Object.keys(grouped).forEach((repId) => {
    const rep = scopedReps.find((r) => r.id === repId) || {
      name: repId,
      employeeCode: "Rep",
    };
    const area = allAreas.find((a) => a.repId === repId || a.id === rep.areaId);
    const dm = allUsers.find((u) => u.id === (rep.dmId || rep.managerId));
    const repVisits = grouped[repId];

    // Check if the current user can approve for this specific rep (including stage & Acting DM logic)
    const canApproveRep = repVisits.some((v) => canUserApproveForRep(currentUser, rep, allUsers, v));
    const hasActiveDm = isRepDmActive(rep, allUsers);
    const isActingAsDm = !hasActiveDm && canApproveRep && (role === "line_manager" || role === "lm" || role === "business_unit" || role === "bu");

    // Group rep visits by date
    const dateGroups = {};
    repVisits.forEach((v) => {
      const d = v.date || "Unknown Date";
      if (!dateGroups[d]) dateGroups[d] = [];
      dateGroups[d].push(v);
    });

    const sortedDates = Object.keys(dateGroups).sort();

    let daysHtml = "";
    sortedDates.forEach((dateStr) => {
      const dayVisits = dateGroups[dateStr];

      // Sort visits so AM appears strictly above PM
      dayVisits.sort((a, b) => {
        const pA = (a.period || "").toLowerCase();
        const pB = (b.period || "").toLowerCase();
        if (pA === "am" && pB !== "am") return -1;
        if (pA !== "am" && pB === "am") return 1;
        return 0;
      });

      const dt =
        typeof window.formatVisitDateTime === "function"
          ? window.formatVisitDateTime(dateStr, null, lang)
          : { dayName: "" };

      const bookedRepId = dmSchedule[dateStr];
      const isAccompaniedWithThisRep = bookedRepId === repId;
      const isBookedWithAnotherRep = bookedRepId && bookedRepId !== repId;

      let accompanyBadgeOrButton = "";
      // Marco 2026-12-30: Accompany is DM only.
      if (canApproveRep && role === "district_manager") {
        if (isAccompaniedWithThisRep) {
          accompanyBadgeOrButton = `
            <span class="badge bg-success-subtle text-success border border-success fw-bold px-3 py-2" style="font-size: 0.85rem;" title="${escapePlanHtml(t.badgeAccompaniedLocked)}">
              ${escapePlanHtml(t.badgeAccompaniedLocked)}
            </span>
          `;
        } else if (isBookedWithAnotherRep) {
          const otherRep = allUsers.find((u) => u.id === bookedRepId);
          accompanyBadgeOrButton = `
            <span class="badge bg-secondary-subtle text-muted border fw-bold px-3 py-2" style="font-size: 0.82rem;" title="${escapePlanHtml(t.toastAlreadyBooked)}">
              ${escapePlanHtml(t.badgeBookedOtherRep)} (${escapePlanHtml(otherRep ? otherRep.name : bookedRepId)})
            </span>
          `;
        } else {
          accompanyBadgeOrButton = `
            <button type="button" class="btn btn-sm btn-primary fw-bold" data-plan-action="accompany-day" data-rep-id="${escapePlanHtml(repId)}" data-date="${escapePlanHtml(dateStr)}">
              ${escapePlanHtml(t.btnAccompanyDay)}
            </button>
          `;
        }
      }

      const dayActionsHtml = canApproveRep
        ? `
          <div class="d-flex align-items-center gap-2 day-plan-actions">
            ${accompanyBadgeOrButton}
            <button type="button" class="btn btn-sm btn-outline-success" data-plan-action="approve-day" data-rep-id="${escapePlanHtml(repId)}" data-date="${escapePlanHtml(dateStr)}">
              <svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg> ${escapePlanHtml(t.btnApproveDay)}
            </button>
          </div>
        `
        : "";

      daysHtml += `
        <div class="day-plan-block mb-3 border rounded-3 overflow-hidden">
          <div class="d-flex justify-content-between align-items-center p-3 flex-wrap gap-2 day-plan-header">
            <div class="d-flex align-items-center gap-2">
              <svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
              <strong style="font-size: 0.95rem;">${dt.dayName ? escapePlanHtml(dt.dayName) + " • " : ""}${escapePlanHtml(dateStr)}</strong>
              <span class="badge plans-count-badge ms-1" style="font-size: 0.78rem;">${dayVisits.length} visits</span>
            </div>
            ${dayActionsHtml}
          </div>

          <div class="table-responsive">
            <table class="table table-hover align-middle mb-0 plans-day-table" style="font-size: 0.9rem;">
              <thead class="plans-table-head" style="font-size: 0.8rem; text-transform: uppercase;">
                <tr>
                  <th class="plans-col-doctor">${t.colDoctor}</th>
                  <th class="plans-col-period">${t.colPeriodOnly || "Period"}</th>
                  <th class="plans-col-products">${t.colProducts}</th>
                  <th class="text-end plans-col-actions">${canApproveRep ? t.colActions : "Status"}</th>
                </tr>
              </thead>
              <tbody>
                ${dayVisits
                  .map((v) => {
                    const isPharm =
                      v.targetType === "pharmacy" ||
                      (v.period || "").toLowerCase() === "pharmacy" ||
                      (v.doctorId && String(v.doctorId).startsWith("pharm"));
                    const isHospital =
                      !isPharm && (v.period || "").toLowerCase() === "am";
                    const targetTypeBadge = isPharm
                      ? `<span class="badge bg-success-subtle text-success fw-bold target-badge" style="font-size: 0.7rem;">Pharmacy</span>`
                      : isHospital
                        ? `<span class="badge bg-info-subtle text-info fw-bold target-badge" style="font-size: 0.7rem;">${t.badgeHospital}</span>`
                        : `<span class="badge bg-primary-subtle text-primary fw-bold target-badge" style="font-size: 0.7rem;">${t.badgeDoctor}</span>`;

                    const periodBadge = isPharm
                      ? `<span class="badge bg-success-subtle text-success fw-bold px-2 py-1" style="font-size: 0.75rem;"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/></svg> PHARM</span>`
                      : (v.period || "").toLowerCase() === "am"
                        ? `<span class="badge bg-warning-subtle text-warning fw-bold px-2 py-1" style="font-size: 0.75rem;">AM</span>`
                        : `<span class="badge bg-primary-subtle text-primary fw-bold px-2 py-1" style="font-size: 0.75rem;">PM</span>`;

                    const actionsCellHtml = canApproveRep
                      ? `
                        <div class="d-inline-flex gap-2">
                          <button type="button" class="btn btn-sm btn-outline-danger btn-action-reject" data-plan-action="reject-single" data-visit-id="${escapePlanHtml(v.id)}" title="${escapePlanHtml(t.btnReject)}">
                            <svg class="btn-svg-icon" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                          </button>
                          ${role === "district_manager" ? `<button type="button" class="btn btn-sm btn-primary text-white px-2 btn-action-accompany" data-plan-action="accompany-single" data-visit-id="${escapePlanHtml(v.id)}" title="${escapePlanHtml(t.btnAccompany)}"><svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg> ${escapePlanHtml(t.btnAccompany)}</button>` : ""}
                          <button type="button" class="btn btn-sm btn-success text-white px-3 btn-action-approve" data-plan-action="approve-single" data-visit-id="${escapePlanHtml(v.id)}">
                            <svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg> ${escapePlanHtml(t.btnApprove)}
                          </button>
                        </div>
                      `
                      : `
                        <span class="badge bg-warning-subtle text-warning-emphasis border px-2 py-1" style="font-size: 0.78rem;">
                          <i class="fas fa-hourglass-half me-1"></i>Pending ${escapePlanHtml(String(v.planStage || "dm").toUpperCase())} Approval
                        </span>
                      `;

                    return `
                      <tr class="visit-row">
                        <td class="plans-col-doctor">
                          <div class="d-flex align-items-center gap-2">
                            <strong class="visit-doctor-title">${escapePlanHtml(v.doctorName)}</strong>
                            ${targetTypeBadge}
                          </div>
                        </td>
                        <td class="plans-col-period">
                          ${periodBadge}
                        </td>
                        <td class="plans-col-products">
                          ${
                            (() => {
                              const prods = window.getVisitDisplayProducts ? window.getVisitDisplayProducts(v) : (v.products || []);
                              return prods.length
                                ? `<span class="badge bg-secondary-subtle text-secondary" style="font-size: 0.75rem;"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg> ${escapePlanHtml(prods.join(", "))}</span>`
                                : `<span class="text-muted small">-</span>`;
                            })()
                          }
                        </td>
                        <td class="text-end plans-col-actions">
                          ${actionsCellHtml}
                        </td>
                      </tr>
                    `;
                  })
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      `;
    });

    const repHeaderActions = canApproveRep
      ? `
        <div class="d-flex align-items-center gap-2 flex-wrap">
          ${
            isActingAsDm
              ? `<span class="badge bg-warning text-dark border border-warning px-2 py-1 fw-semibold" style="font-size: 0.78rem;"><i class="fas fa-shield-halved me-1"></i>${escapePlanHtml(t.badgeActingDm)}</span>`
              : ""
          }
          <button type="button" class="btn btn-sm btn-outline-danger" data-plan-action="reject-rep" data-rep-id="${escapePlanHtml(repId)}">
            <svg class="btn-svg-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg> ${escapePlanHtml(t.btnRejectAllForRep)}
          </button>
          <button type="button" class="btn btn-sm btn-success text-white" data-plan-action="approve-rep" data-rep-id="${escapePlanHtml(repId)}">
            <svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg> ${escapePlanHtml(t.btnApproveAllForRep)} ${escapePlanHtml((rep.name || "").split(" ")[0])}
          </button>
        </div>
      `
      : `
        <div class="d-flex align-items-center gap-2">
          <span class="badge bg-info-subtle text-info-emphasis border px-3 py-2 fw-semibold" style="font-size: 0.82rem;">
            <i class="fas fa-eye me-1"></i>${escapePlanHtml(t.badgeSupervisory)}
          </span>
        </div>
      `;

    html += `
      <div class="plans-rep-card">
        <div class="plans-rep-header">
          <div class="d-flex align-items-center gap-3">
            <div style="width: 44px; height: 44px; border-radius: 50%; background: linear-gradient(135deg, #0d6efd, #0b5ed7); display: flex; align-items: center; justify-content: center; color: white; font-weight: bold; font-size: 1.1rem;">
              ${escapePlanHtml((rep.name || "R").trim().charAt(0).toUpperCase())}
            </div>
            <div>
              <div class="d-flex align-items-center gap-2">
                <h5 class="fw-bold mb-0 rep-title">${escapePlanHtml(rep.name)}</h5>
                <span class="badge-count">${repVisits.length} Pending</span>
              </div>
              <div class="text-muted small rep-meta-text" style="margin-top: 2px;">
                Code: <strong>${escapePlanHtml(rep.employeeCode || rep.code || "—")}</strong> 
                ${area ? ` • Area: <strong>${escapePlanHtml(area.name)}</strong>` : ""}
                • DM: <strong>${
                  !dm
                    ? `<span class="badge bg-warning text-dark">Vacant</span>`
                    : ((dm.status || "").toLowerCase() === "inactive" || dm.isActive === false
                        ? `<span class="badge bg-warning text-dark">Vacant</span> <span class="text-muted small">(Former: ${escapePlanHtml(dm.name)})</span>`
                        : (window.normalizeRole ? window.normalizeRole(dm.role) : (dm.role || "").toLowerCase()) !== "district_manager"
                          ? `<span class="badge bg-warning text-dark">Vacant</span> <span class="text-muted small">(Supervised by LM: ${escapePlanHtml(dm.name)})</span>`
                          : escapePlanHtml(dm.name))
                }</strong>
              </div>
            </div>
          </div>
          ${repHeaderActions}
        </div>

        <div class="p-3">
          ${daysHtml}
        </div>
      </div>
    `;
  });

  container.innerHTML = html;

  if (!container.dataset) container.dataset = {};
  if (!container.dataset.planEventsBound && typeof container.addEventListener === "function") {
    container.dataset.planEventsBound = "true";
    container.addEventListener("click", (e) => {
      const btn = e.target && e.target.closest ? e.target.closest("[data-plan-action]") : null;
      if (!btn) return;
      const action = btn.getAttribute("data-plan-action");
      const repId = btn.getAttribute("data-rep-id");
      const dateStr = btn.getAttribute("data-date");
      const visitId = btn.getAttribute("data-visit-id");
      if (action === "accompany-day") plansReview.accompanyEntireDay(repId, dateStr);
      else if (action === "approve-day") plansReview.approveEntireDay(repId, dateStr);
      else if (action === "reject-single") plansReview.openRejectSingleModal(visitId);
      else if (action === "accompany-single") plansReview.accompanySingleVisit(visitId);
      else if (action === "approve-single") plansReview.approveSingleVisit(visitId);
      else if (action === "reject-rep") plansReview.openRejectAllForRep(repId);
      else if (action === "approve-rep") plansReview.approveAllForRep(repId);
    });
  }
}


// Marco 2026-12-30: Approve All acts on the visible (filtered) plans only.
function getVisiblePendingPlanVisits(currentUser) {
  const effectiveLineId = window.selectedPlansLineId || document.getElementById("plansLineFilter")?.value || "all";
  let scopedReps = getScopedSubordinateReps(currentUser);
  if (effectiveLineId !== "all") {
    scopedReps = scopedReps.filter((r) => {
      const rLines = window.getUserLines ? window.getUserLines(r.id) : [];
      return rLines.some((l) => l.id === effectiveLineId);
    });
  }
  const scopedRepIds = scopedReps.map((r) => r.id);
  const allUsers = getPlanStoreUsers();
  const role = window.normalizeRole ? window.normalizeRole(currentUser.role) : (currentUser.role || "").toLowerCase();
  let displayed = getMasterVisits().filter((v) => {
    if (!scopedRepIds.includes(v.repId) || (v.status !== "pending_approval" && v.status !== "pending")) return false;
    if (effectiveLineId !== "all" && v.lineId && v.lineId !== effectiveLineId) return false;
    if (role === "admin") return true;
    const repObj = scopedReps.find((r) => r.id === v.repId);
    return repObj && canUserApproveForRep(currentUser, repObj, allUsers, v);
  });
  const selectedRepId = document.getElementById("plansRepFilter")?.value || "all";
  if (selectedRepId !== "all") displayed = displayed.filter((v) => v.repId === selectedRepId);
  const searchKeyword = (document.getElementById("plansSearchInput")?.value || "").toLowerCase().trim();
  if (searchKeyword) {
    displayed = displayed.filter((v) => {
      const rep = scopedReps.find((r) => r.id === v.repId);
      return (v.doctorName && v.doctorName.toLowerCase().includes(searchKeyword)) ||
        (rep && rep.name.toLowerCase().includes(searchKeyword)) ||
        (v.comment && v.comment.toLowerCase().includes(searchKeyword));
    });
  }
  return displayed;
}

async function confirmApproveAllCount(count) {
  if (typeof window.pharmaConfirm !== "function") return true;
  return window.pharmaConfirm(`Approve ${count} visible plan${count === 1 ? "" : "s"}?`, {
    title: "Approve All Plans?", confirmText: `Approve ${count}`, cancelText: "Cancel"
  });
}

// ============================================================================
// Section 4: Approval & Rejection Logic (plansReview Namespace)
// ============================================================================
const plansReview = {
  activeRejectTarget: { visitId: null, repId: null },

  _ensureCanApprove(currentUser, targetRepId = null, targetVisit = null) {
    if (!currentUser || !currentUser.id) {
      if (typeof window.showToast === "function") window.showToast("Authentication required.", "error");
      return false;
    }
    const role = window.normalizeRole
      ? window.normalizeRole(currentUser.role)
      : (currentUser.role || "").toLowerCase();

    // 1. Reps can never approve
    if (role === "medical_rep" || role === "rep") {
      const msg = "Notice: Medical Representatives do not have plan approval permissions.";
      if (typeof window.showToast === "function") window.showToast(msg, "warning");
      return false;
    }

    // 2. Admin has full approval authority; General Manager is strictly view-only
    if (role === "admin") return true;
    if (role === "general_manager" || role === "gm") {
      const msg = "Notice: General Manager has view-only oversight and does not approve or reject plans.";
      if (typeof window.showToast === "function") window.showToast(msg, "warning");
      return false;
    }

    const allUsers = getPlanStoreUsers();

    // 3. District Manager: allowed only for direct reports and authorized stage
    if (role === "district_manager" || role === "dm") {
      if (targetRepId) {
        const rep = allUsers.find((u) => u.id === targetRepId);
        if (!rep || !canUserApproveForRep(currentUser, rep, allUsers, targetVisit)) {
          const msg = "Notice: You can only approve plans for representatives in your direct district at the DM review stage.";
          if (typeof window.showToast === "function") window.showToast(msg, "warning");
          return false;
        }
        return true;
      }
      if (getPlansWfConfig().requireDm === false) {
        if (typeof window.showToast === "function") window.showToast("Notice: DM stage is not enabled in the current plan approval workflow.", "warning");
        return false;
      }
      return true;
    }

    // 4. Line Manager / Business Unit: allowed as Acting DM ONLY if rep has no active DM
    if (role === "line_manager" || role === "lm" || role === "business_unit" || role === "bu") {
      if (targetRepId) {
        const rep = allUsers.find((u) => u.id === targetRepId);
        if (rep && canUserApproveForRep(currentUser, rep, allUsers, targetVisit)) {
          return true;
        }
        const msg = "Notice: Field plan approvals are restricted to the direct District Manager (DM).";
        if (typeof window.showToast === "function") window.showToast(msg, "warning");
        return false;
      }
      const scopedReps = getScopedSubordinateReps(currentUser);
      const canApproveAny = scopedReps.some((r) => canUserApproveForRep(currentUser, r, allUsers));
      if (canApproveAny) return true;

      const msg = "Notice: Field plan approvals are restricted to the direct District Manager (DM).";
      if (typeof window.showToast === "function") window.showToast(msg, "warning");
      return false;
    }

    return false;
  },

  filterPlansView() {
    const currentUser = getAuthenticatedPlanUser();
    if (!currentUser) return;
    renderPlansReview(currentUser);
  },

  accompanyEntireDay(repId, dateStr) {
    // Marco 2026-12-30: Accompany is DM only.
    {
      const _u = getAuthenticatedPlanUser();
      const _r = _u && (window.normalizeRole ? window.normalizeRole(_u.role) : String(_u.role || "").toLowerCase());
      if (_r !== "district_manager") {
        if (typeof window.showToast === "function") window.showToast("Notice: Accompany is for the District Manager (DM) only.", "warning");
        return;
      }
    }
    const currentUser = getAuthenticatedPlanUser();
    if (!currentUser) return;
    if (!this._ensureCanApprove(currentUser, repId)) return;
    const visits = getMasterVisits();
    const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
    const t = plansReviewTranslations[lang] || plansReviewTranslations.en;

    const allUsers = getPlanStoreUsers();
    const repObj = allUsers.find((u) => u.id === repId);
    const role = window.normalizeRole ? window.normalizeRole(currentUser.role) : (currentUser.role || "").toLowerCase();
    const eligibleVisits = visits.filter(
      (v) =>
        v.repId === repId &&
        v.date === dateStr &&
        (v.status === "pending_approval" || v.status === "pending" || v.status === "planned") &&
        (v.status === "planned" || role === "admin" || (repObj && canUserApproveForRep(currentUser, repObj, allUsers, v)))
    );

    if (eligibleVisits.length === 0) {
      const msg = "No pending or planned visits available for accompaniment on this day.";
      if (typeof window.showToast === "function") window.showToast(msg, "warning");
      return;
    }

    // Safety check: verify if date is already booked with another rep
    let cachedSchedule = readDmAccompanimentsMap();
    if (!cachedSchedule[currentUser.id]) cachedSchedule[currentUser.id] = {};

    const existingRepId = cachedSchedule[currentUser.id][dateStr];
    if (existingRepId && existingRepId !== repId) {
      if (typeof window.showToast === "function")
        window.showToast(t.toastAlreadyBooked, "warning");
      return;
    }

    // Lock date with this rep
    cachedSchedule[currentUser.id][dateStr] = repId;
    saveDmAccompanimentsMap(cachedSchedule);

    // Adopt only eligible visits for accompaniment itinerary
    let count = 0;
    eligibleVisits.forEach((v) => {
      if (v.status === "pending_approval" || v.status === "pending") {
        advancePlanVisitStep(v, currentUser);
      } else {
        v.status = "planned";
        v.approvedBy = currentUser.id;
        v.approvedByName = currentUser.name;
        v.approvedAt = _getPlanNowIso();
      }
      v.visitType = "double";
      v.doubleWithUserId = currentUser.id;
      v.doubleWithUserIds = [currentUser.id];
      v.doubleWithUserName = currentUser.name;
      count++;
    });

    saveMasterVisits(visits, eligibleVisits);
    if (typeof window.addWorkflowNotification === "function") {
      window.addWorkflowNotification({
        userId: repId, type: "plan_approval", title: "Accompaniment Confirmed",
        message: `${currentUser.name} will accompany you on ${dateStr} (${count} visits approved as planned).`,
        link: "calendar.html", badgeClass: "bg-success", actorName: currentUser.name, action: "approved",
      });
    }
    eligibleVisits.forEach((v) => { if (window.notifyPlanApprover) window.notifyPlanApprover(v, currentUser); });

    if (typeof window.showToast === "function") {
      window.showToast(`${t.toastAccompanyDaySuccess} (${count})`, "success");
    }

    renderPlansReview(currentUser);
  },

  approveEntireDay(repId, dateStr) {
    const currentUser = getAuthenticatedPlanUser();
    if (!currentUser) return;
    if (!this._ensureCanApprove(currentUser, repId)) return;
    const visits = getMasterVisits();
    const allUsers = getPlanStoreUsers();
    const repObj = allUsers.find((u) => u.id === repId);
    const role = window.normalizeRole ? window.normalizeRole(currentUser.role) : (currentUser.role || "").toLowerCase();
    const modifiedVisits = [];
    visits.forEach((v) => {
      if (
        v.repId === repId &&
        v.date === dateStr &&
        (v.status === "pending_approval" || v.status === "pending") &&
        (role === "admin" || (repObj && canUserApproveForRep(currentUser, repObj, allUsers, v)))
      ) {
        if (advancePlanVisitStep(v, currentUser)) {
          modifiedVisits.push(v);
        }
      }
    });

    if (modifiedVisits.length === 0) return;
    saveMasterVisits(visits, modifiedVisits);
    if (typeof window.addWorkflowNotification === "function") {
      window.addWorkflowNotification({
        userId: repId, type: "plan_approval", title: "Field Plan Day Approved",
        message: `${currentUser.name} approved your plan for ${dateStr} (${modifiedVisits.length} visits).`,
        link: "calendar.html", badgeClass: "bg-success", actorName: currentUser.name, action: "approved",
      });
    }
    modifiedVisits.forEach((v) => { if (window.notifyPlanApprover) window.notifyPlanApprover(v, currentUser); });

    const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
    const t = plansReviewTranslations[lang] || plansReviewTranslations.en;
    if (typeof window.showToast === "function")
      window.showToast(`${t.toastApprovedAllRep} (${modifiedVisits.length})`, "success");

    renderPlansReview(currentUser);
  },

  accompanySingleVisit(visitId) {
    // Marco 2026-12-30: Accompany is DM only.
    {
      const _u = getAuthenticatedPlanUser();
      const _r = _u && (window.normalizeRole ? window.normalizeRole(_u.role) : String(_u.role || "").toLowerCase());
      if (_r !== "district_manager") {
        if (typeof window.showToast === "function") window.showToast("Notice: Accompany is for the District Manager (DM) only.", "warning");
        return;
      }
    }
    const currentUser = getAuthenticatedPlanUser();
    if (!currentUser) return;
    const visits = getMasterVisits();
    const visit = visits.find((v) => v.id === visitId);
    if (!visit) return;
    if (!this._ensureCanApprove(currentUser, visit.repId, visit)) return;

    if (["completed", "rejected", "missed", "cancelled"].includes(visit.status)) {
      const msg = "Cannot accompany a visit that is already completed, rejected, or missed.";
      if (typeof window.showToast === "function") window.showToast(msg, "warning");
      return;
    }

    const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
    const t = plansReviewTranslations[lang] || plansReviewTranslations.en;

    // Prevent double-booking DM on the same date with a different rep
    let cachedSchedule = readDmAccompanimentsMap();
    if (!cachedSchedule[currentUser.id]) cachedSchedule[currentUser.id] = {};

    const existingRepId = cachedSchedule[currentUser.id][visit.date];
    if (existingRepId && existingRepId !== visit.repId) {
      if (typeof window.showToast === "function") {
        window.showToast(t.toastAlreadyBooked, "warning");
      }
      return;
    }

    if (visit.status === "pending_approval" || visit.status === "pending") {
      advancePlanVisitStep(visit, currentUser);
    } else {
      visit.status = "planned";
      visit.approvedBy = currentUser.id;
      visit.approvedByName = currentUser.name;
      visit.approvedAt = _getPlanNowIso();
    }
    visit.visitType = "double";
    visit.doubleWithUserId = currentUser.id;
    visit.doubleWithUserIds = [currentUser.id];
    visit.doubleWithUserName = currentUser.name;

    // Register accompaniment schedule for this date and rep
    try {
      cachedSchedule[currentUser.id][visit.date] = visit.repId;
      saveDmAccompanimentsMap(cachedSchedule);
    } catch (e) {
      console.error("Error saving accompaniment schedule:", e);
    }

    saveMasterVisits(visits, [visit]);
    if (typeof window.addWorkflowNotification === "function") {
      window.addWorkflowNotification({
        userId: visit.repId, type: "plan_approval", title: "Accompaniment Confirmed",
        message: `${currentUser.name} approved and will accompany your visit to ${visit.doctorName || "the doctor"} on ${visit.date}.`,
        link: "calendar.html", badgeClass: "bg-success", actorName: currentUser.name, action: "approved",
      });
    }
    if (window.notifyPlanApprover) window.notifyPlanApprover(visit, currentUser);

    if (typeof window.showToast === "function")
      window.showToast(t.toastAccompanySuccess, "success");

    renderPlansReview(currentUser);
  },

  approveSingleVisit(visitId) {
    const currentUser = getAuthenticatedPlanUser();
    if (!currentUser) return;
    const visits = getMasterVisits();
    const visit = visits.find((v) => v.id === visitId);
    if (!visit) return;
    if (!this._ensureCanApprove(currentUser, visit.repId, visit)) return;

    if (visit.status !== "pending_approval" && visit.status !== "pending") {
      if (typeof window.showToast === "function") {
        window.showToast("Only pending visits can be approved.", "warning");
      }
      return;
    }

    const finalStatus = advancePlanVisitStep(visit, currentUser);
    if (!finalStatus) {
      if (typeof window.showToast === "function") window.showToast("Unable to advance this visit stage.", "warning");
      return;
    }
    saveMasterVisits(visits, [visit]);

    const doc = getPlanStoreDoctors().find((d) => d.id === visit.doctorId);
    const docName = doc ? doc.name : (visit.doctorName || "Medical Visit");
    const role = window.normalizeRole ? window.normalizeRole(currentUser.role) : (currentUser.role || "").toLowerCase();
    const allUsersNotif = getPlanStoreUsers();
    const repObjNotif = allUsersNotif.find((u) => u.id === visit.repId);
    const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
    const t = plansReviewTranslations[lang] || plansReviewTranslations.en;
    const actorTitle = _resolvePlanActorTitle(role, t, repObjNotif, allUsersNotif);

    if (typeof window.addWorkflowNotification === "function") {
      const isFinalApproved = finalStatus === "planned";
      window.addWorkflowNotification({
        userId: visit.repId,
        type: "plan_approval",
        title: isFinalApproved ? "Planned Visit Approved" : "Plan Stage Approved",
        message: isFinalApproved
          ? `${actorTitle} (${currentUser.name}) approved your visit to (${doc ? doc.name : docName}) on ${visit.date}.`
          : `${actorTitle} (${currentUser.name}) approved your visit to (${doc ? doc.name : docName}) on ${visit.date} (forwarded to ${(visit.planStage || "next").toUpperCase()} review).`,
        link: "calendar.html",
        icon: '<svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
        badgeClass: isFinalApproved ? "bg-success" : "bg-info",
        actorName: currentUser.name,
        action: isFinalApproved ? "approved" : "stage_approved",
      });
    }

    if (window.notifyPlanApprover) window.notifyPlanApprover(visit, currentUser);
    if (typeof window.showToast === "function") {
      const msg = finalStatus === "planned"
        ? t.toastApprovedSingle
        : `Stage approved! Plan forwarded to ${(visit.planStage || "next").toUpperCase()} review.`;
      window.showToast(msg, "success");
    }

    renderPlansReview(currentUser);
  },

  async approveAllForRep(repId) {
    const currentUser = getAuthenticatedPlanUser();
    if (!currentUser) return;
    if (!this._ensureCanApprove(currentUser, repId)) return;
    const visits = getMasterVisits();
    const allUsers = getPlanStoreUsers();
    const repObj = allUsers.find((u) => u.id === repId);

    const visible = getVisiblePendingPlanVisits(currentUser).filter((v) => v.repId === repId);
    if (visible.length === 0) return;
    if (!(await confirmApproveAllCount(visible.length))) return;
    const modifiedVisits = [];
    const approvedDates = new Set();
    visible.forEach((v) => {
      if (advancePlanVisitStep(v, currentUser)) {
        if (v.date) approvedDates.add(v.date);
        modifiedVisits.push(v);
      }
    });

    if (modifiedVisits.length === 0) return;
    const count = modifiedVisits.length;
    saveMasterVisits(visits, modifiedVisits);

    const role = window.normalizeRole ? window.normalizeRole(currentUser.role) : (currentUser.role || "").toLowerCase();
    const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
    const t = plansReviewTranslations[lang] || plansReviewTranslations.en;
    const actorTitle = _resolvePlanActorTitle(role, t, repObj, allUsers);

    const sortedDates = Array.from(approvedDates).sort();
    let dateTextEn = "";
    if (sortedDates.length === 0) {
      dateTextEn = "new";
    } else if (sortedDates.length === 1) {
      dateTextEn = `for ${sortedDates[0]}`;
    } else {
      dateTextEn = `for the period (${sortedDates[0]} to ${sortedDates[sortedDates.length - 1]})`;
    }

    if (typeof window.addWorkflowNotification === "function") {
      const allFinalApproved = modifiedVisits.every((v) => v.status === "planned");
      const nextStageLabel = (!allFinalApproved && modifiedVisits[0] && modifiedVisits[0].planStage)
        ? modifiedVisits[0].planStage.toUpperCase()
        : "next";
      window.addWorkflowNotification({
        userId: repId,
        type: "plan_approval",
        title: allFinalApproved ? "Field Plan Approved" : "Field Plan Stage Approved",
        message: allFinalApproved
          ? `${actorTitle} (${currentUser.name}) approved your field plan ${dateTextEn} (${count} visits total).`
          : `${actorTitle} (${currentUser.name}) approved your field plan ${dateTextEn} (${count} visits forwarded to ${nextStageLabel} review).`,
        link: "calendar.html",
        icon: '<svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
        badgeClass: allFinalApproved ? "bg-success" : "bg-info",
        actorName: currentUser.name,
        action: allFinalApproved ? "approved" : "stage_approved",
      });
    }

    if (typeof window.showToast === "function")
      window.showToast(`${t.toastApprovedAllRep} (${count} visits)`, "success");

    renderPlansReview(currentUser);
  },

  async approveAllPendingAcrossTeam() {
    const currentUser = getAuthenticatedPlanUser();
    if (!currentUser) return;
    if (!this._ensureCanApprove(currentUser)) return;
    const visits = getMasterVisits();
    const allUsers = getPlanStoreUsers();

    const visible = getVisiblePendingPlanVisits(currentUser);
    if (visible.length === 0) return;
    if (!(await confirmApproveAllCount(visible.length))) return;
    const modifiedVisits = [];
    const repCounts = {};
    visible.forEach((v) => {
      if (advancePlanVisitStep(v, currentUser)) {
        repCounts[v.repId] = (repCounts[v.repId] || 0) + 1;
        modifiedVisits.push(v);
      }
    });

    if (modifiedVisits.length === 0) return;
    const count = modifiedVisits.length;
    saveMasterVisits(visits, modifiedVisits);

    const role = window.normalizeRole ? window.normalizeRole(currentUser.role) : (currentUser.role || "").toLowerCase();
    const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
    const t = plansReviewTranslations[lang] || plansReviewTranslations.en;

    if (typeof window.addWorkflowNotification === "function") {
      Object.keys(repCounts).forEach((rId) => {
        const repForTitle = allUsers.find((u) => u.id === rId);
        const actorTitle = _resolvePlanActorTitle(role, t, repForTitle, allUsers);
        const repModVisits = modifiedVisits.filter((mv) => mv.repId === rId);
        const allRepFinal = repModVisits.every((mv) => mv.status === "planned");
        const repNextStage = (!allRepFinal && repModVisits[0] && repModVisits[0].planStage)
          ? repModVisits[0].planStage.toUpperCase()
          : "next";
        window.addWorkflowNotification({
          userId: rId,
          type: "plan_approval",
          title: allRepFinal ? "Field Plan Approved" : "Field Plan Stage Approved",
          message: allRepFinal
            ? `${actorTitle} (${currentUser.name}) approved your full field plan (${repCounts[rId]} visits).`
            : `${actorTitle} (${currentUser.name}) approved your field plan (${repCounts[rId]} visits forwarded to ${repNextStage} review).`,
          link: "calendar.html",
          icon: '<svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
          badgeClass: allRepFinal ? "bg-success" : "bg-info",
          actorName: currentUser.name,
          action: allRepFinal ? "approved" : "stage_approved",
        });
      });
    }

    if (typeof window.showToast === "function")
      window.showToast(
        `${t.toastApprovedAllGlobal} (${count} visits)`,
        "success",
      );

    renderPlansReview(currentUser);
  },

  openRejectSingleModal(visitId) {
    const currentUser = getAuthenticatedPlanUser();
    if (!currentUser) return;
    const visits = getMasterVisits();
    const visit = visits.find((v) => v.id === visitId);
    if (!visit) return;
    if (!this._ensureCanApprove(currentUser, visit.repId, visit)) return;
    this.activeRejectTarget = { visitId: visitId, repId: visit.repId };
    const modal = document.getElementById("rejectPlanModal");
    if (!modal) return;
    const txt = document.getElementById("rejectReasonText");
    if (txt) txt.value = "";
    modal.style.display = "flex";
  },

  openRejectAllForRep(repId) {
    const currentUser = getAuthenticatedPlanUser();
    if (!currentUser) return;
    if (!this._ensureCanApprove(currentUser, repId)) return;
    this.activeRejectTarget = { visitId: null, repId: repId };
    const modal = document.getElementById("rejectPlanModal");
    if (!modal) return;
    const txt = document.getElementById("rejectReasonText");
    if (txt) txt.value = "";
    modal.style.display = "flex";
  },

  closeRejectModal() {
    const modal = document.getElementById("rejectPlanModal");
    if (modal) modal.style.display = "none";
    this.activeRejectTarget = { visitId: null, repId: null };
  },

  confirmRejectPlan() {
    const currentUser = getAuthenticatedPlanUser();
    if (!currentUser) return;
    const visits = getMasterVisits();
    const targetVisitObj = this.activeRejectTarget.visitId ? visits.find((v) => v.id === this.activeRejectTarget.visitId) : null;
    const targetRepId = this.activeRejectTarget.repId || (targetVisitObj ? targetVisitObj.repId : null);
    if (!targetRepId) return;
    if (!this._ensureCanApprove(currentUser, targetRepId, targetVisitObj)) return;
    // Marco 2026-12-30: rejection reason is optional.
    const reason = document.getElementById("rejectReasonText")?.value.trim() || null;

    const role = window.normalizeRole ? window.normalizeRole(currentUser.role) : (currentUser.role || "").toLowerCase();
    const allUsersRej = getPlanStoreUsers();
    const repObjRej = allUsersRej.find((u) => u.id === targetRepId);
    const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
    const t = plansReviewTranslations[lang] || plansReviewTranslations.en;
    const actorTitle = _resolvePlanActorTitle(role, t, repObjRej, allUsersRej);

    const affectedDates = new Set();
    const modifiedVisits = [];

    if (this.activeRejectTarget.visitId) {
      const v = visits.find(
        (item) => item.id === this.activeRejectTarget.visitId,
      );
      if (v) {
        if (v.status !== "pending_approval" && v.status !== "pending") {
          if (typeof window.showToast === "function") {
            window.showToast("Only pending visits can be rejected.", "warning");
          }
          this.closeRejectModal();
          return;
        }
        if (v.date) affectedDates.add(v.date);
        v.status = "rejected";
        v.rejectionReason = reason;
        v.rejectedBy = currentUser.id;
        delete v.planStage;
        v.approvedBy = null;
        modifiedVisits.push(v);

        const doc = getPlanStoreDoctors().find((d) => d.id === v.doctorId);
        const docName = doc ? (doc.name || doc.nameAr) : (v.doctorName || "Medical Visit");
        if (typeof window.addWorkflowNotification === "function") {
          window.addWorkflowNotification({
            userId: v.repId,
            type: "visit_rejection",
            title: "Visit Directive / Rejection",
            message: `Visit for ${doc ? doc.name : docName} rejected by ${actorTitle}${reason ? ` with note: ${reason}` : ""}`,
            note: reason,
            link: "visits.html",
            icon: '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
            badgeClass: "bg-danger",
            actorName: currentUser.name,
            action: "rejected",
          });
        }
      }
    } else if (this.activeRejectTarget.repId) {
      const effLineId = (document.getElementById("plansLineFilter")?.value) || window.selectedPlansLineId || "all";
      visits.forEach((v) => {
        if (
          v.repId === this.activeRejectTarget.repId &&
          (v.status === "pending_approval" || v.status === "pending") &&
          (!effLineId || effLineId === "all" || !v.lineId || v.lineId === effLineId) &&
          (role === "admin" || (repObjRej && canUserApproveForRep(currentUser, repObjRej, allUsersRej, v)))
        ) {
          if (v.date) affectedDates.add(v.date);
          v.status = "rejected";
          v.rejectionReason = reason;
          v.rejectedBy = currentUser.id;
          delete v.planStage;
          v.approvedBy = null;
          modifiedVisits.push(v);
        }
      });

      if (modifiedVisits.length > 0 && typeof window.addWorkflowNotification === "function") {
        window.addWorkflowNotification({
          userId: this.activeRejectTarget.repId,
          type: "plan_rejection",
          title: "Field Plan Returned with Notes",
          message: reason ? `${actorTitle} (${currentUser.name}) requested plan modifications: ${reason}` : `${actorTitle} (${currentUser.name}) rejected your field plan.`,
          note: reason,
          link: "calendar.html",
          icon: '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
          badgeClass: "bg-danger",
          actorName: currentUser.name,
          action: "rejected",
        });
      }
    }

    if (modifiedVisits.length === 0) {
      this.closeRejectModal();
      return;
    }

    // Release accompaniment schedule for dates where no active double visits remain
    try {
      const cached = readDmAccompanimentsMap();
      if (cached && cached[currentUser.id]) {
        affectedDates.forEach((dateStr) => {
          const bookedRepId = cached[currentUser.id][dateStr];
          if (bookedRepId) {
            const hasActiveDouble = visits.some(
              (v) =>
                v.date === dateStr &&
                v.repId === bookedRepId &&
                v.status !== "rejected" &&
                (v.doubleWithUserId === currentUser.id || (Array.isArray(v.doubleWithUserIds) && v.doubleWithUserIds.includes(currentUser.id))),
            );
            if (!hasActiveDouble) {
              delete cached[currentUser.id][dateStr];
              if (Object.keys(cached[currentUser.id]).length === 0) {
                delete cached[currentUser.id];
              }
            }
          }
        });
        saveDmAccompanimentsMap(cached);
      }
    } catch (e) {
      console.error("Error updating accompaniment schedule on rejection:", e);
    }

    saveMasterVisits(visits, modifiedVisits);
    this.closeRejectModal();

    if (typeof window.showToast === "function")
      window.showToast(t.toastRejected, "warning");

    renderPlansReview(currentUser);
  },
};

// Expose plansReview Namespace
window.plansReview = plansReview;

// Backward-compatible bindings for inline onclick attributes
window.filterPlansView = function () {
  plansReview.filterPlansView();
};
window.accompanyEntireDay = function (repId, dateStr) {
  plansReview.accompanyEntireDay(repId, dateStr);
};
window.approveEntireDay = function (repId, dateStr) {
  plansReview.approveEntireDay(repId, dateStr);
};
window.accompanySingleVisit = function (visitId) {
  plansReview.accompanySingleVisit(visitId);
};
window.approveSingleVisit = function (visitId) {
  plansReview.approveSingleVisit(visitId);
};
window.approveAllForRep = function (repId) {
  plansReview.approveAllForRep(repId);
};
window.approveAllPendingAcrossTeam = function () {
  plansReview.approveAllPendingAcrossTeam();
};
window.openRejectSingleModal = function (visitId) {
  plansReview.openRejectSingleModal(visitId);
};
window.openRejectAllForRep = function (repId) {
  plansReview.openRejectAllForRep(repId);
};
window.closeRejectModal = function () {
  plansReview.closeRejectModal();
};
window.confirmRejectPlan = function () {
  plansReview.confirmRejectPlan();
};
window.populatePlansLineFilter = populatePlansLineFilter;
plansReview.populatePlansLineFilter = populatePlansLineFilter;
plansReview.onPlansLineFilterChange = window.onPlansLineFilterChange;

document.addEventListener("pharma:storage:synced", (e) => {
  if (e.detail && (e.detail.key === "pharma_master_data" || e.detail.key === "pharma_visits_data")) {
    const u = getAuthenticatedPlanUser();
    if (u) {
      populatePlansLineFilter(u);
      populateRepFilter(u, window.selectedPlansLineId);
      renderPlansReview(u);
    }
  }
});
document.addEventListener("pharma:store:changed", (e) => {
  if (e.detail && (e.detail.entity === "visits" || e.detail.entity === "all")) {
    const u = getAuthenticatedPlanUser();
    if (u) renderPlansReview(u);
  }
});
