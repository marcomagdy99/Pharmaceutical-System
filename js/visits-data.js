/**
 * @file visits-data.js
 * @description Visits data state, persistence, bulk planning delegation, deletion rules.
 * Extracted verbatim from visits.js; loaded before visits.js.
 */

// Section 5: Visits Data State with Local Persistence
// ============================================================================
let demoVisits = (window.MASTER_DATA && window.MASTER_DATA.visits) || [];

function getLiveVisits() {
  if (window.store && window.store.visits && typeof window.store.visits.getAll === "function") {
    demoVisits = window.store.visits.getAll();
  } else if (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.visits)) {
    demoVisits = window.MASTER_DATA.visits;
  }
  return demoVisits;
}

function persistVisits() {
  if (window.MASTER_DATA) {
    window.MASTER_DATA.visits = demoVisits;
    if (typeof window.saveDataToStorage === "function") {
      window.saveDataToStorage();
    }
    if (typeof CustomEvent !== "undefined" && typeof document !== "undefined" && typeof document.dispatchEvent === "function") {
      document.dispatchEvent(
        new CustomEvent("pharma:store:changed", {
          detail: { entity: "visits", action: "update", payload: demoVisits },
        })
      );
    }
  }
}

window.addEventListener("storage", (e) => {
  if (e.key === "pharma_master_data") {
    if (typeof window.loadDataFromStorage === "function") {
      window.loadDataFromStorage();
    }
    getLiveVisits();
    if (typeof renderVisitsTimeline === "function" && hasLoadedTimelineOnce) renderVisitsTimeline(true);
  }
});

document.addEventListener("pharma:store:changed", (e) => {
  if (e.detail && e.detail.entity === "visits") {
    getLiveVisits();
    // The server set arrived: repaint the timeline if the user is looking at it, instead
    // of leaving yesterday's rows on screen until the next click.
    if (hasLoadedTimelineOnce && typeof renderVisitsTimeline === "function") {
      renderVisitsTimeline(true);
    }
  }
});

/**
 * Plan status for a visit: a visit that came from a plan and was executed is
 * "Planned & Executed", not "Actual without Plan".
 */
function getPlanStatusLabel(v) {
  const visit = v || {};
  const fromPlan = Boolean(visit.planId) || visit.source === "plan" || visit.source === "planned";
  const status = String(visit.status || "").toLowerCase();
  if (status === "pending_approval" || status === "pending" || status === "pending_admin") return "Pending Approval";
  if (status === "rejected") return "Rejected";
  if (status === "missed") return "Missed";
  if (status === "approved") return "Approved";
  if (status === "planned") return "Planned";
  if (status === "completed") return fromPlan ? "Planned & Executed" : "Actual without Plan";
  if (fromPlan) return "Planned";
  return "Actual without Plan";
}

let currentEditVisitId = null;
const _padZ = (n) => String(n).padStart(2, "0");
// Computed on every call: a page left open overnight used to keep yesterday's date
// and stamp new visits with it.
function getTodayStr() {
  if (typeof window.getSystemTodayStr === "function") return window.getSystemTodayStr();
  const _nowDate = (window.getSystemDate && window.getSystemDate()) || new Date();
  return `${_nowDate.getFullYear()}-${_padZ(_nowDate.getMonth() + 1)}-${_padZ(_nowDate.getDate())}`;
}

function getTwoDaysAgoStr() {
  if (typeof window.getVisitBacklogMinDateStr === "function") {
    return window.getVisitBacklogMinDateStr();
  }
  const d = (window.getSystemDate && window.getSystemDate()) || new Date();
  d.setDate(d.getDate() - 2);
  return `${d.getFullYear()}-${_padZ(d.getMonth() + 1)}-${_padZ(d.getDate())}`;
}

const getSysLang = () => (window.getCurrentLang && window.getCurrentLang()) || "en";

let hasLoadedTimelineOnce = false;
window.hasLoadedTimelineOnce = false;

/**
 * Clears loaded timeline results and waits for an explicit Show button click.
 */
function resetTimelineToPrompt() {
  hasLoadedTimelineOnce = false;
  window.hasLoadedTimelineOnce = false;
  if (typeof renderVisitsTimeline === "function") {
    renderVisitsTimeline(false);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const urlParams = new URLSearchParams(window.location.search);
  const paramDate = urlParams.get("date");
  let savedTimelineDate = null;
  try {
    savedTimelineDate = sessionStorage.getItem("pharma_timeline_selected_date");
  } catch (e) {}

  const effectiveDate = (paramDate && /^\d{4}-\d{2}-\d{2}$/.test(paramDate))
    ? paramDate
    : (savedTimelineDate && /^\d{4}-\d{2}-\d{2}$/.test(savedTimelineDate))
      ? savedTimelineDate
      : getTodayStr();

  const dateInput = document.getElementById("visitDate");
  if (dateInput) dateInput.value = effectiveDate;

  const timelineDatePicker = document.getElementById("timelineDatePicker");
  if (timelineDatePicker) {
    timelineDatePicker.value = effectiveDate;
    timelineDatePicker.addEventListener("change", (e) => {
      if (e.target.value) {
        try {
          sessionStorage.setItem("pharma_timeline_selected_date", e.target.value);
        } catch (err) {}
      }
      resetTimelineToPrompt();
    });
    timelineDatePicker.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        renderVisitsTimeline(true);
      }
    });
  }

  // Changing any timeline filter resets the view until the user clicks "Show"
  ["timelineAreaFilter", "timelinePeriodFilter", "timelineStatusFilter"].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", () => {
      resetTimelineToPrompt();
    });
  });

  ["timelineEventsContainer", "timelinePharmacyEventsContainer"].forEach((cid) => {
    const cont = document.getElementById(cid);
    if (!cont) return;
    cont.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action]");
      if (!btn) return;
      const action = btn.dataset.action;
      const vid = btn.dataset.visitId || "";
      if (action === "showTimeline") {
        window._visitsRenderLimit = 100;
        window._visitsRenderLimitMedical = 100;
        window._visitsRenderLimitPharmacy = 100;
        renderVisitsTimeline(true);
      } else if (action === "openCompleteModal" && vid) {
        openCompleteModal(vid);
      } else if (action === "openRescheduleModal" && vid && typeof openRescheduleModal === "function") {
        openRescheduleModal(vid);
      } else if (action === "confirmDeleteVisit" && vid) {
        confirmDeleteVisit(vid);
      }
    });
  });

  setupRoleBasedView();
  populateAreaFilters();
  renderVisitsTimeline(false);
  setupModalTargetFilter();
  updateTargetOptions();
});

// Master data can arrive after first paint (cloud sync): rebuild role/area
// filters then, keeping whatever the user already picked.
let _visitsSyncRebuildQueued = false;
function _rebuildVisitsFiltersOnSync() {
  if (_visitsSyncRebuildQueued) return;
  _visitsSyncRebuildQueued = true;
  setTimeout(() => {
    _visitsSyncRebuildQueued = false;
    if (typeof currentUser === "undefined" || !currentUser || !currentUser.id) return;
    const lineEl = document.getElementById("filterLine");
    const repEl = document.getElementById("filterRep");
    const areaEl = document.getElementById("timelineAreaFilter");
    const saved = {
      line: lineEl ? lineEl.value : "",
      rep: repEl ? repEl.value : "",
      area: areaEl ? areaEl.value : "",
    };
    setupRoleBasedView();
    if (lineEl && saved.line && Array.from(lineEl.options).some((o) => o.value === saved.line)) {
      lineEl.value = saved.line;
      populateManagerRepDropdown(saved.line);
    }
    if (repEl && saved.rep && Array.from(repEl.options).some((o) => o.value === saved.rep)) {
      repEl.value = saved.rep;
    }
    populateAreaFilters();
    if (areaEl && saved.area && Array.from(areaEl.options).some((o) => o.value === saved.area)) {
      areaEl.value = saved.area;
    }
  }, 0);
}
document.addEventListener("pharma:storage:synced", _rebuildVisitsFiltersOnSync);
document.addEventListener("pharma:cloud:ready", _rebuildVisitsFiltersOnSync);

function setupRoleBasedView() {
  updateAdminGpsButton();

  const filterBar = document.getElementById("managerFilterBar");
  const filterLine = document.getElementById("filterLine");
  const lineContainer = document.getElementById("managerLineFilterContainer");
  const filterContainer = document.getElementById("managerRepFilterContainer");
  const filterRep = document.getElementById("filterRep");
  const planVisitBtn = document.getElementById("planVisitBtn");
  const addActualVisitBtn = document.getElementById("addActualVisitBtn");
  const titleSpan = document.getElementById("visitsPageTitle");
  if (titleSpan) {
    titleSpan.setAttribute("data-i18n", "tabDailyTimeline");
    titleSpan.textContent = "Daily Visits Timeline";
  }

  // Always initialize the Line Filter for all authenticated users
  populateVisitsLineFilter();

  if (isManager) {
    if (filterBar) filterBar.style.display = "flex";
    if (lineContainer) lineContainer.style.display = "flex";
    if (filterContainer) filterContainer.style.display = "flex";
    if (filterRep) {
      filterRep.style.display = "inline-block";
      const curLine = filterLine ? filterLine.value : "";
      populateManagerRepDropdown(curLine);
    }
    populateAreaFilters();
    const canLogVisits =
      currentUserRole === "admin" ||
      currentUserRole === "district_manager" ||
      currentUserRole === "line_manager" ||
      currentUserRole === "business_unit";
    if (planVisitBtn) planVisitBtn.style.display = canLogVisits ? "inline-flex" : "none";
    if (addActualVisitBtn) addActualVisitBtn.style.display = canLogVisits ? "inline-flex" : "none";
  } else {
    // Medical Rep view: Line filter is shown as single/fixed, team selector is hidden
    if (filterBar) filterBar.style.display = "flex";
    if (lineContainer) lineContainer.style.display = "flex";
    if (filterContainer) filterContainer.style.display = "none";
    if (filterRep) filterRep.style.display = "none";
    if (planVisitBtn) planVisitBtn.style.display = "inline-flex";
    if (addActualVisitBtn) addActualVisitBtn.style.display = "inline-flex";
    populateAreaFilters();
  }
}

/**
 * Populates the Product Line filter based on the current user's role and assigned lines.
 */
function populateVisitsLineFilter() {
  const filterLine = document.getElementById("filterLine");
  if (!filterLine) return;

  const isInitialized = filterLine.dataset.initialized === "true";
  const curVal = isInitialized ? filterLine.value : "";
  filterLine.dataset.initialized = "true";
  const isFullAdmin = currentUserRole === "admin" || currentUserRole === "hr";

  filterLine.replaceChildren();

  if (isFullAdmin) {
    const allLines = window.store && window.store.productLines
      ? window.store.productLines.getAll().filter((l) => (l.status || "Active") === "Active")
      : (window.MASTER_DATA && window.MASTER_DATA.productLines) || [];

    const optPrompt = document.createElement("option");
    optPrompt.value = "";
    optPrompt.textContent = "Select Product Line first...";
    filterLine.appendChild(optPrompt);

    const optAll = document.createElement("option");
    optAll.value = "all";
    optAll.textContent = "All Product Lines";
    filterLine.appendChild(optAll);

    allLines.forEach((l) => {
      const opt = document.createElement("option");
      opt.value = l.id;
      opt.textContent = l.name;
      filterLine.appendChild(opt);
    });
    filterLine.disabled = false;
  } else if (currentUser && currentUser.id) {
    const userLines = window.getUserLines ? window.getUserLines(currentUser.id) : [];

    if (userLines.length > 1) {
      const optPrompt = document.createElement("option");
      optPrompt.value = "";
      optPrompt.textContent = "Select Product Line first...";
      filterLine.appendChild(optPrompt);

      const optAll = document.createElement("option");
      optAll.value = "all";
      optAll.textContent = "All My Lines";
      filterLine.appendChild(optAll);

      userLines.forEach((l) => {
        const opt = document.createElement("option");
        opt.value = l.id;
        opt.textContent = l.name;
        filterLine.appendChild(opt);
      });
      filterLine.disabled = false;
    } else if (userLines.length === 1) {
      const l = userLines[0];
      const opt = document.createElement("option");
      opt.value = l.id;
      opt.textContent = l.name;
      filterLine.appendChild(opt);
      filterLine.value = l.id;
      filterLine.disabled = true;
    } else {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "No Line Assigned";
      filterLine.appendChild(opt);
      filterLine.disabled = true;
    }
  } else {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "No Line Assigned";
    filterLine.appendChild(opt);
    filterLine.disabled = true;
  }

  if (curVal && Array.from(filterLine.options).some((o) => o.value === curVal)) {
    filterLine.value = curVal;
  } else if (!filterLine.disabled) {
    filterLine.value = "";
  }
}

/**
 * Determines the manager ID (typically DM) responsible for an area (delegated to app.js).
 */
function getAreaManagerId(area, allUsers = []) {
  const fn = (typeof window !== "undefined" && window.__appGetAreaManagerId);
  return (typeof fn === "function") ? fn(area, allUsers) : null;
}


/**
 * Populates Team Filter (#filterRep) cascading strictly from the selected product line.
 */
function populateManagerRepDropdown(selectedLineId = "") {
  const filterRep = document.getElementById("filterRep");
  if (!filterRep) return;
  if (!currentUser || !currentUser.id) {
    filterRep.replaceChildren();
    filterRep.disabled = true;
    return;
  }

  if (!selectedLineId) {
    filterRep.innerHTML = `<option value="">Select Product Line first...</option>`;
    filterRep.value = "";
    filterRep.disabled = true;
    return;
  }
  filterRep.disabled = false;

  const allUsers = (window.store && window.store.users ? window.store.users.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];
  const scopedTeam = window.getScopedTeamForLine
    ? window.getScopedTeamForLine(selectedLineId, currentUser)
    : [currentUser];

  filterRep.replaceChildren();

  const isDM = currentUserRole === "district_manager" || currentUserRole === "dm";
  const isAdmin = currentUserRole === "admin" || currentUserRole === "hr";

  // Option: All Team in this line
  const optAll = document.createElement("option");
  optAll.value = "all";
  optAll.textContent = "All Team in Line";
  filterRep.appendChild(optAll);

  // Self Option
  if (isManager && !isAdmin && currentUserRole !== "general_manager") {
    const optSelf = document.createElement("option");
    optSelf.value = currentUser.id;
    optSelf.textContent = `${currentUser.name} (My Visits)`;
    filterRep.appendChild(optSelf);
  }

  // Vacant Areas for managers and admin
  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
  let vacantAreas = allAreas.filter((a) => !a.repId && _isVacantAreaAuthorized(a, currentUser, currentUserRole, allUsers));
  if (selectedLineId !== "all") {
    vacantAreas = vacantAreas.filter((a) => a.lineId === selectedLineId);
  }
  // Same area exists per line; on All Lines name the line in the label.
  const vacantLineNameById = new Map(
    (((window.store && window.store.productLines ? window.store.productLines.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.productLines) || []))
      .filter((l) => l && l.id).map((l) => [l.id, l.name])
  );
  const vacantLineSuffix = (a) =>
    (!selectedLineId || selectedLineId === "all") && vacantLineNameById.get(a.lineId)
      ? ` - ${vacantLineNameById.get(a.lineId)}` : "";
  vacantAreas.sort((x, y) =>
    String(vacantLineNameById.get(x.lineId) || "").localeCompare(String(vacantLineNameById.get(y.lineId) || "")) ||
    String(x.name || "").localeCompare(String(y.name || "")));

  if (isDM) {
    // DM only supervises Medical Reps and their assigned vacant areas
    const reps = scopedTeam.filter(
      (u) => u.id !== currentUser.id && (window.isRepRole ? window.isRepRole(u) : (u.role === "medical_rep" || u.role === "rep"))
    );
    const myVacantAreas = vacantAreas.filter((a) => {
      if (typeof window.isAreaManagedByDm === "function") {
        return window.isAreaManagedByDm(a, currentUser.id, allUsers);
      }
      const mgrId = typeof getAreaManagerId === "function" ? getAreaManagerId(a, allUsers) : null;
      if (mgrId === currentUser.id || a.dmId === currentUser.id || a.districtManagerId === currentUser.id) return true;
      if (currentUser.areaIds && currentUser.areaIds.includes(a.id)) return true;
      if (currentUser.areaId && currentUser.areaId === a.id) return true;
      return false;
    });

    if (reps.length > 0 || myVacantAreas.length > 0) {
      const repGroup = document.createElement("optgroup");
      repGroup.label = "Team Reps & Vacant Areas";
      reps.forEach((rep) => {
        const opt = document.createElement("option");
        opt.value = rep.id;
        opt.className = "filter-opt-rep";
        opt.textContent = `🩺 ${rep.name} (${rep.employeeCode || rep.code || "Rep"})`;
        repGroup.appendChild(opt);
      });
      myVacantAreas.forEach((area) => {
        const opt = document.createElement("option");
        opt.value = `vacant:${area.id}`;
        opt.className = "filter-opt-vacant";
        const areaName = area.name;
        opt.textContent = `[Vacant] ${areaName}${area.code ? ' (' + area.code + ')' : ''}${vacantLineSuffix(area)}`;
        repGroup.appendChild(opt);
      });
      filterRep.appendChild(repGroup);
    }
  } else {
    // For LM, BU, Admin: Group DMs first, then Reps and Vacant Areas under each DM
    const normR = (u) => (window.normalizeRole ? window.normalizeRole(u && u.role) : String((u && u.role) || "").toLowerCase());
    const dms = scopedTeam.filter(
      (u) => u.id !== currentUser.id && normR(u) === "district_manager"
    );
    const reps = scopedTeam.filter(
      (u) => u.id !== currentUser.id && (window.isRepRole ? window.isRepRole(u) : normR(u) === "medical_rep")
    );

    if (dms.length > 0) {
      const dmGroup = document.createElement("optgroup");
      dmGroup.label = "District Managers (DMs)";
      dms.forEach((dm) => {
        const opt = document.createElement("option");
        opt.value = dm.id;
        opt.className = "filter-opt-dm";
        opt.textContent = dm.name || "DM";
        dmGroup.appendChild(opt);
      });
      filterRep.appendChild(dmGroup);
    }

    const assignedVacantIds = new Set();
    const MAX_VACANT_TEAM_OPTS = 50;
    const dmVacantMap = new Map();
    const useDmAreaIndex = selectedLineId !== "all";
    if (dms.length > 0 && useDmAreaIndex) {
      const dmIdSet = new Set(dms.map((d) => d.id));
      vacantAreas.forEach((a) => {
        let mgrId = a.dmId || a.districtManagerId || null;
        if (!mgrId && typeof getAreaManagerId === "function") mgrId = getAreaManagerId(a, allUsers);
        if (mgrId && dmIdSet.has(mgrId)) {
          assignedVacantIds.add(a.id);
          if (!dmVacantMap.has(mgrId)) dmVacantMap.set(mgrId, []);
          dmVacantMap.get(mgrId).push(a);
        }
      });
    }

    if (dms.length > 0) {
      dms.forEach((dm) => {
        const dmReps = reps.filter((r) => r.managerId === dm.id || r.dmId === dm.id);
        const dmVacantAreas = useDmAreaIndex ? (dmVacantMap.get(dm.id) || []) : [];

        if (dmReps.length > 0 || dmVacantAreas.length > 0) {
          const group = document.createElement("optgroup");
          group.label = `Team ${dm.name} (Reps)`;
          dmReps.forEach((rep) => {
            const opt = document.createElement("option");
            opt.value = rep.id;
            opt.className = "filter-opt-rep";
            opt.textContent = `🩺 ${rep.name || "Rep"}`;
            group.appendChild(opt);
          });
          dmVacantAreas.slice(0, MAX_VACANT_TEAM_OPTS).forEach((area) => {
            const opt = document.createElement("option");
            opt.value = `vacant:${area.id}`;
            opt.className = "filter-opt-vacant";
            const areaName = area.name;
            opt.textContent = `[Vacant] ${areaName}${area.code ? ' (' + area.code + ')' : ''}${vacantLineSuffix(area)}`;
            group.appendChild(opt);
          });
          filterRep.appendChild(group);
        }
      });

      // Reps or vacant areas without matching DM in this line
      const dmIdSet = new Set(dms.map((d) => d.id));
      const directOrOtherReps = reps.filter((r) => !dmIdSet.has(r.managerId) && !dmIdSet.has(r.dmId));
      const unassignedVacant = useDmAreaIndex ? vacantAreas.filter((a) => !assignedVacantIds.has(a.id)) : [];
      if (directOrOtherReps.length > 0 || unassignedVacant.length > 0) {
        const group = document.createElement("optgroup");
        group.label = "Other Reps & Vacant Areas";
        directOrOtherReps.forEach((rep) => {
          const opt = document.createElement("option");
          opt.value = rep.id;
          opt.className = "filter-opt-rep";
          opt.textContent = `🩺 ${rep.name} (${rep.employeeCode || "Rep"})`;
          group.appendChild(opt);
        });
        unassignedVacant.slice(0, MAX_VACANT_TEAM_OPTS).forEach((area) => {
          const opt = document.createElement("option");
          opt.value = `vacant:${area.id}`;
          opt.className = "filter-opt-vacant";
          const areaName = area.name;
          opt.textContent = `[Vacant] ${areaName}${area.code ? ' (' + area.code + ')' : ''}${vacantLineSuffix(area)}`;
          group.appendChild(opt);
        });
        if (unassignedVacant.length > MAX_VACANT_TEAM_OPTS) {
          const hint = document.createElement("option");
          hint.value = "";
          hint.disabled = true;
          hint.textContent = `(+${unassignedVacant.length - MAX_VACANT_TEAM_OPTS} more vacant — pick Area filter)`;
          group.appendChild(hint);
        }
        filterRep.appendChild(group);
      }
      if (!useDmAreaIndex && vacantAreas.length > 0) {
        const vacantHint = document.createElement("option");
        vacantHint.value = "";
        vacantHint.disabled = true;
        vacantHint.textContent = "Select a Product Line to view vacant areas";
        filterRep.appendChild(vacantHint);
      }
    } else {
      const repGroup = document.createElement("optgroup");
      repGroup.label = "Medical Representatives & Vacant Areas";
      reps.forEach((rep) => {
        const opt = document.createElement("option");
        opt.value = rep.id;
        opt.className = "filter-opt-rep";
        opt.textContent = `🩺 ${rep.name} (${rep.employeeCode || "Rep"})`;
        repGroup.appendChild(opt);
      });
      vacantAreas.forEach((area) => {
        const opt = document.createElement("option");
        opt.value = `vacant:${area.id}`;
        opt.className = "filter-opt-vacant";
        const areaName = area.name;
        opt.textContent = `[Vacant] ${areaName}${area.code ? ' (' + area.code + ')' : ''}${vacantLineSuffix(area)}`;
        repGroup.appendChild(opt);
      });
      filterRep.appendChild(repGroup);
    }
  }
}

window.onVisitsLineFilterChange = function (selectedLineId) {
  populateManagerRepDropdown(selectedLineId);
  populateAreaFilters();
  resetTimelineToPrompt();
};

window.onVisitsRepFilterChange = function (selectedRepId) {
  populateAreaFilters();
  resetTimelineToPrompt();
};

function getAvailableAreas() {
  const activeUser =
    (typeof checkAuth === "function" ? checkAuth() : null) ||
    (window.checkAuth && window.checkAuth()) ||
    currentUser ||
    {};
  const activeRole = window.normalizeRole
    ? window.normalizeRole(activeUser.role)
    : (activeUser.role || currentUserRole || "").toLowerCase();
  const isMgr =
    (window.isManagerRole
      ? window.isManagerRole(activeUser)
      : activeRole !== "medical_rep" && activeRole !== "rep") ||
    activeRole === "hr";

  const allAreas =
    (window.store && window.store.areas
      ? window.store.areas.getAll()
      : (window.MASTER_DATA && window.MASTER_DATA.areas)) || [];
  const allUsers =
    (window.store && window.store.users
      ? window.store.users.getAll()
      : null) ||
    (window.MASTER_DATA && window.MASTER_DATA.users) ||
    [];

  function getRepAssignedAreas(repId) {
    if (!repId) return [];
    const repUser = allUsers.find((u) => u.id === repId);
    let rAreas =
      window.store && window.store.areas
        ? window.store.areas.getByRep(repId)
        : [];
    if (!rAreas || rAreas.length === 0) {
      rAreas = allAreas.filter((a) => a.repId === repId);
    }
    if (repUser) {
      if (
        repUser.areaIds &&
        Array.isArray(repUser.areaIds) &&
        repUser.areaIds.length > 0
      ) {
        const byIds = allAreas.filter((a) => repUser.areaIds.includes(a.id));
        rAreas = [...rAreas, ...byIds];
      }
      if (repUser.areaId) {
        const byId = allAreas.find((a) => a.id === repUser.areaId);
        if (byId) rAreas.push(byId);
      }
      if (repUser.area) {
        const names = repUser.area
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);
        const byName = allAreas.filter((a) =>
          names.includes((a.name || "").trim().toLowerCase()),
        );
        rAreas = [...rAreas, ...byName];
      }
    }
    if (!rAreas || rAreas.length === 0) {
      const myDocs = (typeof getMockDoctors === "function" ? getMockDoctors() : []).filter(
        (d) => d.repId === repId,
      );
      const docAreaIds = [...new Set(myDocs.map((d) => d.areaId).filter(Boolean))];
      const docAreaNames = [
        ...new Set(myDocs.map((d) => (d.area || "").trim().toLowerCase()).filter(Boolean)),
      ];
      rAreas = allAreas.filter(
        (a) =>
          docAreaIds.includes(a.id) ||
          docAreaNames.includes((a.name || "").trim().toLowerCase()),
      );
    }
    const seen = new Set();
    return rAreas.filter((a) => {
      if (!a || !a.id || seen.has(a.id)) return false;
      seen.add(a.id);
      return true;
    });
  }

  if (!isMgr) {
    const repLineIds = _getUserEffectiveLineIds(activeUser);
    let repAreas = getRepAssignedAreas(activeUser.id);

    // STRICT ISOLATION: If the rep has NO assigned area or doctors, return empty array
    if (!repAreas || repAreas.length === 0) {
      return [];
    }

    // STRICT LINE ISOLATION: Scope strictly to the rep's assigned product line(s)
    if (repLineIds.length > 0) {
      repAreas = repAreas.filter((a) => !a.lineId || repLineIds.includes(a.lineId));
    }

    const filterLineVal = document.getElementById("filterLine")?.value || "all";
    if (filterLineVal !== "all") {
      repAreas = repAreas.filter((a) => !a.lineId || a.lineId === filterLineVal);
    }

    return repAreas;
  }

  let finalAreas = allAreas;
  const filterRepVal = document.getElementById("filterRep")?.value || "all";

  if (filterRepVal.startsWith("vacant:")) {
    const vAreaId = filterRepVal.split(":")[1];
    finalAreas = allAreas.filter((a) => a.id === vAreaId && _isVacantAreaAuthorized(a, activeUser, activeRole, allUsers));
  } else if (filterRepVal !== "all" && !filterRepVal.startsWith("all_")) {
    if (filterRepVal === activeUser.id) {
      let myDirectAreas = getRepAssignedAreas(activeUser.id);
      if (myDirectAreas.length === 0) {
        const teamSubs = allUsers.filter((u) => u.managerId === activeUser.id);
        teamSubs.forEach((sub) => {
          myDirectAreas.push(...getRepAssignedAreas(sub.id));
        });
      }
      finalAreas = myDirectAreas;
    } else {
      finalAreas = getRepAssignedAreas(filterRepVal);
    }
  } else {
    // All Team in Line view (or all_reps / all_dms / all_lms)
    if (activeRole === "admin" || activeRole === "hr") {
      finalAreas = allAreas;
    } else if (activeRole === "district_manager" || activeRole === "dm") {
      const myReps = allUsers.filter((u) => u.managerId === activeUser.id || u.dmId === activeUser.id);
      let dmAreas = [];
      myReps.forEach((r) => {
        dmAreas.push(...getRepAssignedAreas(r.id));
      });
      const directDmAreas = allAreas.filter(
        (a) =>
          a.repId === activeUser.id ||
          a.dmId === activeUser.id ||
          a.districtManagerId === activeUser.id ||
          (activeUser.areaIds && activeUser.areaIds.includes(a.id)) ||
          (activeUser.areaId && activeUser.areaId === a.id),
      );
      dmAreas.push(...directDmAreas);

      const vacantAreas = allAreas.filter((a) => !a.repId && _isVacantAreaAuthorized(a, activeUser, "district_manager", allUsers));
      dmAreas.push(...vacantAreas);
      finalAreas = dmAreas;
    } else if (activeRole === "line_manager" || activeRole === "lm") {
      const { dmIds: myDmIds, repIds: myRepIds } = _getLmTeamIds(activeUser.id, allUsers);
      const myDMs = allUsers.filter((u) => myDmIds.includes(u.id));
      const myReps = allUsers.filter((u) => myRepIds.includes(u.id));
      let lmAreas = [];
      [...myDMs, ...myReps].forEach((u) => {
        lmAreas.push(...getRepAssignedAreas(u.id));
      });
      const directLmAreas = allAreas.filter(
        (a) =>
          a.repId === activeUser.id ||
          (activeUser.areaIds && activeUser.areaIds.includes(a.id)) ||
          (activeUser.areaId && activeUser.areaId === a.id),
      );
      lmAreas.push(...directLmAreas);

      const vacantAreas = allAreas.filter((a) => !a.repId && _isVacantAreaAuthorized(a, activeUser, "line_manager", allUsers));
      lmAreas.push(...vacantAreas);
      finalAreas = lmAreas;
    } else if (activeRole === "business_unit" || activeRole === "bu" || activeRole === "general_manager" || activeRole === "gm") {
      const subordinates = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(activeUser.id) : [];
      let buAreas = [];
      subordinates.forEach((sub) => {
        buAreas.push(...getRepAssignedAreas(sub.id));
      });
      const vacantAreas = allAreas.filter((a) => !a.repId && _isVacantAreaAuthorized(a, activeUser, activeRole === "general_manager" || activeRole === "gm" ? "general_manager" : "business_unit", allUsers));
      buAreas.push(...vacantAreas);
      finalAreas = buAreas;
    } else if (activeRole === "product_manager" || activeRole === "pm") {
      const pmLineIds = _getUserEffectiveLineIds(activeUser);
      finalAreas = pmLineIds.length > 0
        ? allAreas.filter((a) => a.lineId && pmLineIds.includes(a.lineId))
        : [];
    } else {
      finalAreas = [];
    }
  }

  // Own lines only (admin/HR full view): team areas are gathered partly by
  // area name, which pulls in copies from other lines.
  if (activeRole !== "admin" && activeRole !== "hr") {
    const ownLineIds = _getUserEffectiveLineIds(activeUser);
    finalAreas = finalAreas.filter((a) => a.lineId && ownLineIds.includes(a.lineId));
  }

  // Filter by selected Line in the Line Filter dropdown
  const filterLineVal = document.getElementById("filterLine")?.value || "all";
  if (filterLineVal !== "all") {
    finalAreas = finalAreas.filter((a) => a.lineId === filterLineVal);
  }

  // Deduplicate by area ID
  const seenAreaIds = new Set();
  return finalAreas.filter((a) => {
    if (!a || !a.id || seenAreaIds.has(a.id)) return false;
    seenAreaIds.add(a.id);
    return true;
  });
}

const MAX_AREA_OPTIONS = 100;
let _timelineAreaSource = [];

function renderTimelineAreaOptions(filterEl, uniqueAreas, curVal, searchQuery) {
  const useRichOptions = uniqueAreas.length <= 200;
  const triggerHead = `<button type="button"><selectedcontent></selectedcontent></button>`;
  if (uniqueAreas.length === 0) {
    filterEl.innerHTML = `<button type="button"><span class="area-opt-name">No Assigned Areas</span></button><option value="" selected><span class="area-opt-name">No Assigned Areas</span></option>`;
    return;
  }
  const q = String(searchQuery || "").trim().toLowerCase();
  let matched = uniqueAreas;
  if (!useRichOptions && q) {
    matched = uniqueAreas.filter((a) => {
      const n = String(a.name || "").toLowerCase();
      const c = String(a.code || "").toLowerCase();
      return n.includes(q) || c.includes(q);
    });
  }
  const capped = !useRichOptions && matched.length > MAX_AREA_OPTIONS ? matched.slice(0, MAX_AREA_OPTIONS) : matched;
  // Keep currently selected area visible even if outside the first 100
  if (!useRichOptions && curVal && curVal !== "all" && !capped.some((a) => a.id === curVal || a.name === curVal)) {
    const selectedObj = uniqueAreas.find((a) => a.id === curVal || a.name === curVal);
    if (selectedObj) capped.unshift(selectedObj);
  }
  const parts = [useRichOptions
    ? `${triggerHead}<option value="all"><span class="area-opt-name">All Areas</span></option>`
    : `<option value="all">All Areas</option>`];
  for (let i = 0; i < capped.length; i++) {
    const a = capped[i];
    const isSelected = (curVal === a.id || curVal === a.name) ? " selected" : "";
    const escapedId = window.escapeHtml(a.id);
    const escapedName = window.escapeHtml(a.name);
    const codeTag = a.code ? ` (${window.escapeHtml(a.code)})` : "";
    if (useRichOptions) {
      const labelHtml = `<span class="area-opt-name">${escapedName}${codeTag}</span>`;
      const vacantHtml = !a.repId
        ? `<span class="area-opt-spacer" aria-hidden="true"> </span><span class="area-opt-vacant">Vacant</span>`
        : "";
      parts.push(`<option value="${escapedId}" data-name="${escapedName}"${isSelected}>${labelHtml}${vacantHtml}</option>`);
    } else {
      const vacantTag = !a.repId ? " - Vacant" : "";
      parts.push(`<option value="${escapedId}" data-name="${escapedName}"${isSelected}>${escapedName}${codeTag}${vacantTag}</option>`);
    }
  }
  if (!useRichOptions && matched.length > MAX_AREA_OPTIONS) {
    parts.push(`<option value="" disabled>Showing ${MAX_AREA_OPTIONS} of ${matched.length} — type to filter</option>`);
  }
  filterEl.innerHTML = parts.join("");
}

function populateAreaFilters(includeBulk = false) {
  const areas = getAvailableAreas();

  // Deduplicate by normalized area name + brick code so bricks sharing a CRM name stay distinct
  const seenKeys = new Set();
  const uniqueAreas = [];
  areas.forEach((a) => {
    const nameKey = (a.name || "").trim().toLowerCase();
    const codeKey = (a.code || "").trim().toLowerCase();
    const key = `${nameKey}::${codeKey}`;
    if (nameKey && !seenKeys.has(key)) {
      seenKeys.add(key);
      uniqueAreas.push(a);
    }
  });
  _timelineAreaSource = uniqueAreas;

  const useRichOptions = uniqueAreas.length <= 200;
  const searchEl = document.getElementById("timelineAreaSearch");
  const bulkSearchEl = document.getElementById("bulkAreaSearch");
  const bindAreaSearch = (inputEl, selectId) => {
    if (!inputEl) return;
    if (!useRichOptions) {
      inputEl.style.display = "block";
      inputEl.placeholder = `Search ${uniqueAreas.length.toLocaleString()} areas...`;
      if (!inputEl.dataset.boundAreaSearch) {
        inputEl.dataset.boundAreaSearch = "true";
        inputEl.addEventListener("input", () => {
          const el = document.getElementById(selectId);
          if (!el) return;
          const prev = el.value || "all";
          renderTimelineAreaOptions(el, _timelineAreaSource, prev, inputEl.value);
          el.value = prev;
        });
      }
    } else {
      inputEl.style.display = "none";
      inputEl.value = "";
    }
  };
  bindAreaSearch(searchEl, "timelineAreaFilter");
  if (includeBulk) bindAreaSearch(bulkSearchEl, "bulkAreaFilter");

  const filterLineEl = document.getElementById("filterLine");
  const timelineLineLocked = Boolean(filterLineEl && !filterLineEl.disabled && !filterLineEl.value);
  const bulkModal = document.getElementById("bulkPlanModal");
  const bulkOpen = Boolean(includeBulk || (bulkModal && (bulkModal.classList.contains("show") || bulkModal.style.display === "block" || bulkModal.style.display === "flex")));
  const targets = [document.getElementById("timelineAreaFilter")];
  if (bulkOpen) targets.push(document.getElementById("bulkAreaFilter"));

  targets.forEach((filterEl) => {
    if (!filterEl) return;
    filterEl.classList.toggle("area-brick-select", useRichOptions);
    if (filterEl.id === "timelineAreaFilter" && timelineLineLocked) {
      filterEl.innerHTML = `<button type="button"><span class="area-opt-name">Select Product Line first...</span></button><option value="" selected><span class="area-opt-name">Select Product Line first...</span></option>`;
      filterEl.value = "";
      filterEl.disabled = true;
      return;
    }
    const curVal = filterEl.value || "all";
    const activeSearchEl = filterEl.id === "bulkAreaFilter" ? bulkSearchEl : searchEl;
    const q = (activeSearchEl && !useRichOptions) ? activeSearchEl.value : "";
    renderTimelineAreaOptions(filterEl, uniqueAreas, curVal, q);
    if (uniqueAreas.length === 0) {
      filterEl.disabled = true;
      filterEl.value = "";
    } else {
      filterEl.disabled = false;
      if (curVal && curVal !== "all" && !uniqueAreas.some((a) => a.id === curVal || a.name === curVal)) {
        filterEl.value = "all";
      } else if (curVal) {
        filterEl.value = curVal;
      }
    }
  });
}

window.populateAreaFilters = populateAreaFilters;
window.getAvailableAreas = getAvailableAreas;

function getScopedVisits() {
  if (!currentUser || !currentUser.id) return [];
  let list = getLiveVisits();
  const _allVisitsForCompanion = list;
  const allUsers = (window.store && window.store.users ? window.store.users.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];
  const normRoleFn = (u) => (window.normalizeRole ? window.normalizeRole(u && u.role) : String((u && u.role) || "").toLowerCase());
  const isRepUser = window.isRepRole ? window.isRepRole(currentUser) : currentUserRole === "medical_rep";
  const hasComp = (v, uid) => v.doubleWithUserId === uid || (Array.isArray(v.doubleWithUserIds) && v.doubleWithUserIds.includes(uid));
  const hasAnyComp = (v, idArr) => idArr.includes(v.doubleWithUserId) || (Array.isArray(v.doubleWithUserIds) && v.doubleWithUserIds.some((cid) => idArr.includes(cid)));

  if (!isManager || isRepUser) {
    list = list.filter(
      (v) => v.repId === currentUser.id || hasComp(v, currentUser.id),
    );
  } else if (document.getElementById("filterRep")?.value?.startsWith("vacant:")) {
    const vAreaId = document.getElementById("filterRep").value.split(":")[1];
    const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
    const vArea = allAreas.find((a) => a.id === vAreaId);
    if (!vArea || !_isVacantAreaAuthorized(vArea, currentUser, currentUserRole, allUsers)) {
      list = [];
    } else {
      const vNameLower = vArea && vArea.name ? vArea.name.toLowerCase().trim() : null;
      list = list.filter((v) => {
        if (v.areaId) return v.areaId === vAreaId;
        if (vNameLower && v.area && v.area.toLowerCase().trim() === vNameLower) {
          if (vArea && vArea.lineId && v.lineId) return v.lineId === vArea.lineId;
          return true;
        }
        return false;
      });
    }
  } else if (currentUserRole === "admin" || currentUserRole === "hr") {
    const selectedRepFilter =
      document.getElementById("filterRep")?.value || "all";
    if (selectedRepFilter === "all") {
      // Keep all
    } else if (selectedRepFilter === "all_lms") {
      const lmIds = allUsers
        .filter((u) => normRoleFn(u) === "line_manager")
        .map((u) => u.id);
      list = list.filter(
        (v) => lmIds.includes(v.repId) || hasAnyComp(v, lmIds),
      );
    } else if (selectedRepFilter === "all_dms") {
      const dmIds = allUsers
        .filter((u) => normRoleFn(u) === "district_manager")
        .map((u) => u.id);
      list = list.filter(
        (v) => dmIds.includes(v.repId) || hasAnyComp(v, dmIds),
      );
    } else if (selectedRepFilter === "all_reps") {
      const repIds = allUsers
        .filter((u) => window.isRepRole ? window.isRepRole(u) : normRoleFn(u) === "medical_rep")
        .map((u) => u.id);
      list = list.filter((v) => repIds.includes(v.repId));
    } else {
      list = list.filter(
        (v) =>
          v.repId === selectedRepFilter ||
          hasComp(v, selectedRepFilter),
      );
    }
  } else if (currentUserRole === "business_unit" || currentUserRole === "general_manager") {
    const myDownstream = window.getAllSubordinates
      ? window.getAllSubordinates(currentUser.id)
      : [];
    const lmIds = myDownstream
      .filter((u) => normRoleFn(u) === "line_manager")
      .map((u) => u.id);
    const dmIds = myDownstream
      .filter((u) => normRoleFn(u) === "district_manager")
      .map((u) => u.id);
    const repIds = myDownstream
      .filter((u) => window.isRepRole ? window.isRepRole(u) : normRoleFn(u) === "medical_rep")
      .map((u) => u.id);
    const allAllowedSubordinateIds = Array.from(new Set([currentUser.id, ...lmIds, ...dmIds, ...repIds, ...myDownstream.map((u) => u.id)]));

    const selectedRepFilter =
      document.getElementById("filterRep")?.value || "all";

    if (selectedRepFilter === "all") {
      list = list.filter(
        (v) =>
          allAllowedSubordinateIds.includes(v.repId) ||
          hasAnyComp(v, allAllowedSubordinateIds),
      );
    } else if (selectedRepFilter === "all_lms") {
      list = list.filter(
        (v) => lmIds.includes(v.repId) || hasAnyComp(v, lmIds),
      );
    } else if (selectedRepFilter === "all_dms") {
      list = list.filter(
        (v) => dmIds.includes(v.repId) || hasAnyComp(v, dmIds),
      );
    } else if (selectedRepFilter === "all_reps") {
      list = list.filter((v) => repIds.includes(v.repId));
    } else if (allAllowedSubordinateIds.includes(selectedRepFilter)) {
      list = list.filter(
        (v) =>
          (v.repId === selectedRepFilter || hasComp(v, selectedRepFilter)) &&
          (allAllowedSubordinateIds.includes(v.repId) || hasAnyComp(v, allAllowedSubordinateIds)),
      );
    } else {
      list = [];
    }
  } else if (currentUserRole === "line_manager") {
    const { dmIds, repIds, allIds: allowedLmFilter } = _getLmTeamIds(currentUser.id, allUsers);

    const selectedFilter = document.getElementById("filterRep")?.value || "all";

    if (selectedFilter === "all") {
      list = list.filter(
        (v) =>
          allowedLmFilter.includes(v.repId) ||
          hasAnyComp(v, allowedLmFilter),
      );
    } else if (selectedFilter === "all_dms") {
      list = list.filter(
        (v) => dmIds.includes(v.repId) || hasAnyComp(v, dmIds),
      );
    } else if (selectedFilter === "all_reps") {
      list = list.filter((v) => repIds.includes(v.repId));
    } else if (allowedLmFilter.includes(selectedFilter)) {
      list = list.filter(
        (v) => v.repId === selectedFilter || hasComp(v, selectedFilter),
      );
    } else {
      list = [];
    }
  } else if (currentUserRole === "product_manager") {
    const pmLineIds = _getUserEffectiveLineIds(currentUser);
    // Marco 2026-12-30: a Joint Visit naming the PM as companion shows for
    // the PM as if he did it, even outside his lines (he still cannot log).
    if (pmLineIds.length === 0) {
      list = list.filter((v) => hasComp(v, currentUser.id));
    } else {
      const lineUsers = allUsers.filter((u) => {
        const uLineIds = _getUserEffectiveLineIds(u);
        return uLineIds.some((lid) => pmLineIds.includes(lid));
      });
      const lineUserIds = Array.from(new Set([...lineUsers.map((u) => u.id), currentUser.id]));

      const selectedRepFilter = document.getElementById("filterRep")?.value || "all";
      if (selectedRepFilter === "all") {
        list = list.filter(
          (v) => hasComp(v, currentUser.id) ||
            ((lineUserIds.includes(v.repId) || hasAnyComp(v, lineUserIds)) &&
             (!v.lineId || pmLineIds.includes(v.lineId))),
        );
      } else if (selectedRepFilter === currentUser.id) {
        // "My Visits" for a PM = Joint Visits he accompanied.
        list = list.filter((v) => hasComp(v, currentUser.id));
      } else if (lineUserIds.includes(selectedRepFilter)) {
        list = list.filter(
          (v) => (v.repId === selectedRepFilter || hasComp(v, selectedRepFilter)) &&
                 (!v.lineId || pmLineIds.includes(v.lineId)),
        );
      } else {
        list = [];
      }
    }
  } else if (currentUserRole === "district_manager") {
    const myRepsIds = getReportingReps().map((r) => r.id);
    const allowedDmFilter = [...myRepsIds, currentUser.id];
    const selectedRepFilter =
      document.getElementById("filterRep")?.value || "all";

    if (selectedRepFilter === "all") {
      list = list.filter(
        (v) =>
          myRepsIds.includes(v.repId) ||
          v.repId === currentUser.id ||
          hasComp(v, currentUser.id),
      );
    } else if (selectedRepFilter === currentUser.id) {
      list = list.filter(
        (v) =>
          v.repId === currentUser.id || hasComp(v, currentUser.id),
      );
    } else if (allowedDmFilter.includes(selectedRepFilter)) {
      list = list.filter(
        (v) =>
          v.repId === selectedRepFilter ||
          hasComp(v, selectedRepFilter),
      );
    } else {
      list = [];
    }
  } else {
    // Unknown role: Fail-Closed
    list = [];
  }

  // Filter visits strictly by the selected Product Line if specific line is selected
  const filterLineVal = document.getElementById("filterLine")?.value || "all";
  if (filterLineVal !== "all") {
    const scopedUserIds = window.getScopedTeamForLine
      ? window.getScopedTeamForLine(filterLineVal, currentUser).map((u) => u.id)
      : [];
    const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
    const allDocs = getMockDoctors();
    const allHosps = getMockHospitals();
    const allPharms = getMockPharmacies();

    list = list.filter((v) => {
      if (v.lineId) {
        return v.lineId === filterLineVal;
      }
      const target = allDocs.find((d) => d.id === v.doctorId) || allHosps.find((h) => h.id === v.doctorId) || allPharms.find((p) => p.id === v.doctorId);
      if (target && typeof doctorMatchesLine === "function") {
        return doctorMatchesLine(target, filterLineVal, allAreas);
      }
      if (v.areaId) {
        const a = allAreas.find((x) => x.id === v.areaId);
        if (a && a.lineId) return a.lineId === filterLineVal;
      }
      return !!(v.repId && scopedUserIds.includes(v.repId));
    });
  }

  // Marco 2026-12-30: ANY Joint/Double partner (DM/LM/BU/PM/GM/rep) sees
  // the visit in their own list, whatever the role scope above decided.
  const _filterRepVal = document.getElementById("filterRep")?.value || "all";
  if (_filterRepVal === "all" || _filterRepVal === "" || _filterRepVal === currentUser.id) {
    const _seen = new Set(list.map((v) => v.id));
    _allVisitsForCompanion.forEach((v) => {
      if (hasComp(v, currentUser.id) && !_seen.has(v.id)) list.push(v);
    });
  }

  return list.filter((v) => {
    const st = String(v.status || "").toLowerCase();
    if (st === "cancelled" || st === "canceled") return false;
    return st === "completed" || !isPlannedVisitExpired(v.date);
  });
}

// ============================================================================
// Section 6: Bulk Multi-Doctor Planning Engine (Delegated to js/visits-bulk-planner.js)
// ============================================================================
// The bulk multi-doctor planning modal engine is now modularized in js/visits-bulk-planner.js.
// All global handlers (openBulkPlanModal, closeBulkPlanModal, etc.) are bound on window.

function _callFormatVisitDateTime(dateStr, timeStr, lang) {
  const appFn = (typeof window !== "undefined" && typeof window.formatVisitDateTime === "function" && window.formatVisitDateTime !== _callFormatVisitDateTime)
    ? window.formatVisitDateTime
    : null;
  if (appFn) {
    return appFn(dateStr, timeStr, lang);
  }
  const d = dateStr ? new Date(String(dateStr).slice(0, 10) + "T00:00:00") : null;
  const dayNamesEn = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const dayNamesAr = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
  const dayName = d && !isNaN(d.getTime()) ? ((lang === "ar" ? dayNamesAr : dayNamesEn)[d.getDay()] || "") : "";
  return { dayName, date: dateStr || "", time: timeStr || "10:00", displayWithDay: dateStr || "", dayAndTime: timeStr || "" };
}

function updateVisitModalDayDisplay() {
  const dateInput = document.getElementById("visitDate");
  const displayEl = document.getElementById("visitModalDayName");
  if (!dateInput || !displayEl) return;
  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const dt = _callFormatVisitDateTime(dateInput.value, null, lang);
  displayEl.textContent = dt.dayName ? dt.dayName : "";
}

window.updateVisitModalDayDisplay = updateVisitModalDayDisplay;

// ============================================================================
// Section 7: Visit Deletion & Role-Based Authorization
// ============================================================================
function isSameDayVisit(v) {
  if (!v) return false;

  const now = (window.getSystemDate && window.getSystemDate()) || new Date();
  const realToday = _getLocalDateStr(now);
  const currentSysDate =
    (typeof window.getSystemTodayStr === "function" && window.getSystemTodayStr()) ||
    (getTodayStr() || realToday);

  let visitEntryDate = v.entryDate || "";
  if (!visitEntryDate && v.createdAt) {
    visitEntryDate = v.createdAt.slice(0, 10);
  }
  if (!visitEntryDate) {
    visitEntryDate = v.date || "";
  }

  return visitEntryDate === currentSysDate || visitEntryDate === realToday;
}

window.isSameDayVisit = isSameDayVisit;

function isPlanApproved(v) {
  if (!v) return false;
  if (v.approvedBy || v.approvedAt) return true;
  if (
    (v.source === "plan" || v.source === "planned") &&
    (v.status === "planned" || v.status === "completed")
  ) {
    return true;
  }
  return false;
}

function canDeleteVisit(v) {
  // Marco (2026-12-30): plans stay locked for their owner and completed
  // visits cannot be edited; deleting any visit is admin-only.
  if (!v || !currentUser || !currentUser.id) return false;
  return currentUserRole === "admin";
}

window.canDeleteVisit = canDeleteVisit;

function confirmDeleteVisit(visitId) {
  if (typeof executeDeleteVisit === "function") {
    executeDeleteVisit(visitId);
  } else if (window.visitsApp && typeof window.visitsApp.confirmDeleteVisit === "function") {
    window.visitsApp.confirmDeleteVisit(visitId);
  }
}

// ============================================================================
