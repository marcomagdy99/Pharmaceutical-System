/**
 * @file visits-bulk-planner.js
 * @description Bulk Multi-Doctor Planning Engine for Visits page.
 * Provides target list filtering, multi-checkbox selection, quota validation,
 * and bulk planned visit generation.
 */

(function (window) {
  "use strict";

  const ALLOWED_BULK_PLAN_ROLES = new Set([
    "admin",
    "business_unit",
    "line_manager",
    "district_manager",
    "medical_rep",
  ]);

  function _escapeHtml(str) {
    if (typeof window.escapeHtml === "function") return window.escapeHtml(str);
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function _getNowDate() {
    if (typeof window.getSystemDate === "function") {
      const sysD = window.getSystemDate();
      if (sysD instanceof Date && !isNaN(sysD.getTime())) return sysD;
    }
    return new Date();
  }

  function _getTodayStr() {
    if (typeof window.getLocalTodayStr === "function") return window.getLocalTodayStr();
    if (typeof window.getSystemTodayStr === "function") return window.getSystemTodayStr();
    const d = _getNowDate();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function _getNormRole(user) {
    if (!user || !user.role) return "";
    return window.normalizeRole
      ? window.normalizeRole(user.role)
      : String(user.role).toLowerCase().trim();
  }

  function _canCreateBulkPlans(user) {
    if (!user || !user.id) return false;
    return ALLOWED_BULK_PLAN_ROLES.has(_getNormRole(user));
  }

  function _getManagerLineIds(user) {
    if (!user || !user.id) return new Set();
    const ids = new Set();
    if (typeof window.getUserLines === "function") {
      (window.getUserLines(user.id) || []).forEach((l) => {
        if (l && l.id) ids.add(l.id);
      });
    }
    if (Array.isArray(user.lineIds)) user.lineIds.forEach((lid) => { if (lid) ids.add(lid); });
    if (user.lineId) ids.add(user.lineId);
    return ids;
  }

  function _getScopedBulkTargets(sourceList, currentUser, role, allUsers, allAreas) {
    if (!_canCreateBulkPlans(currentUser)) return [];

    if (role === "admin") {
      return sourceList.slice();
    }

    if (role === "medical_rep") {
      const repAreas = window.store && window.store.areas
        ? window.store.areas.getByRep(currentUser.id)
        : allAreas.filter((a) => a.repId === currentUser.id);
      const repAreaIds = repAreas.map((a) => a.id);
      const repAreaNames = repAreas.map((a) => (a.name || "").toLowerCase().trim());
      return sourceList.filter(
        (d) =>
          d.repId === currentUser.id ||
          (d.areaId && repAreaIds.includes(d.areaId)) ||
          (!d.areaId && d.area && repAreaNames.includes(d.area.toLowerCase().trim()))
      );
    }

    let allowedUsers = [currentUser.id];
    if (role === "district_manager") {
      const myReps = allUsers.filter((u) => u.managerId === currentUser.id || u.dmId === currentUser.id).map((u) => u.id);
      allowedUsers = [currentUser.id, ...myReps];
    } else if (role === "line_manager") {
      const myDms = allUsers.filter((u) => {
        return u.managerId === currentUser.id && _getNormRole(u) === "district_manager";
      }).map((u) => u.id);
      const directReps = allUsers.filter((u) => u.managerId === currentUser.id && !myDms.includes(u.id)).map((u) => u.id);
      const dmReps = allUsers.filter((u) => myDms.includes(u.managerId) || myDms.includes(u.dmId)).map((u) => u.id);
      allowedUsers = [currentUser.id, ...myDms, ...directReps, ...dmReps];
    } else if (role === "business_unit") {
      const downstream = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(currentUser.id) : [];
      allowedUsers = [currentUser.id, ...downstream.map((u) => u.id)];
    }

    const allowedUserSet = new Set(allowedUsers);
    const allowedLineSet = _getManagerLineIds(currentUser);
    const isSingleLmInLine = (lineId) => {
      if (!lineId) return false;
      const lmsInLine = allUsers.filter((u) => _getNormRole(u) === "line_manager" && _getManagerLineIds(u).has(lineId));
      return lmsInLine.length <= 1;
    };
    const allowedAreaSet = new Set(
      allAreas
        .filter((a) => {
          if (a.repId && allowedUserSet.has(a.repId)) return true;
          const mgrId = typeof window.getAreaManagerId === "function" ? window.getAreaManagerId(a, allUsers) : (a.dmId || a.districtManagerId || a.managerId || null);
          if (role === "district_manager") {
            if (typeof window.isAreaManagedByDm === "function") return window.isAreaManagedByDm(a, currentUser.id, allUsers);
            return mgrId === currentUser.id || a.dmId === currentUser.id || a.districtManagerId === currentUser.id;
          }
          if (role === "line_manager") {
            if (a.lmId === currentUser.id || a.managerId === currentUser.id || (mgrId && allowedUserSet.has(mgrId))) return true;
            return !a.repId && !mgrId && a.lineId && allowedLineSet.has(a.lineId) && isSingleLmInLine(a.lineId);
          }
          if (role === "business_unit") {
            if (a.buId === currentUser.id || (mgrId && allowedUserSet.has(mgrId))) return true;
            return !a.repId && a.lineId && allowedLineSet.has(a.lineId);
          }
          return false;
        })
        .map((a) => a.id)
    );

    return sourceList.filter((d) => {
      if (d.repId) return allowedUserSet.has(d.repId);
      // Unassigned target: must belong strictly to an authorized area (or single-LM/BU line if no areaId)
      if (d.areaId) return allowedAreaSet.has(d.areaId);
      if (role === "business_unit" && d.lineId && allowedLineSet.has(d.lineId)) return true;
      if (role === "line_manager" && d.lineId && allowedLineSet.has(d.lineId) && isSingleLmInLine(d.lineId)) return true;
      return false;
    });
  }

  // Selections survive search/filter re-renders; cleared on open and period switch.
  const _bulkSelectedIds = new Set();
  let _bulkPeriod = null;

  const VisitsBulkPlanner = {
    openBulkPlanModal() {
      const currentUser = typeof window.checkAuth === "function" ? window.checkAuth() : null;
      if (!_canCreateBulkPlans(currentUser)) {
        if (typeof window.showToast === "function") {
          window.showToast("Unauthorized: You do not have permission to create bulk visit plans.", "error");
        }
        return;
      }

      const modal = document.getElementById("bulkPlanModal");
      if (!modal) return;

      if (typeof window.populateAreaFilters === "function") {
        window.populateAreaFilters(true);
      }

      const todayStr = _getTodayStr();
      const timelinePicker = document.getElementById("timelineDatePicker");
      const activeTimelineDate =
        timelinePicker && timelinePicker.value && timelinePicker.value >= todayStr
          ? timelinePicker.value
          : todayStr;

      const bulkDateInput = document.getElementById("bulkPlanDate");
      if (bulkDateInput) {
        bulkDateInput.min = todayStr;
        bulkDateInput.value = activeTimelineDate;
        if (!bulkDateInput.dataset.boundChange) {
          bulkDateInput.dataset.boundChange = "true";
          bulkDateInput.addEventListener("change", () => {
            this.renderBulkTargetsList();
          });
        }
      }
      const searchInput = document.getElementById("bulkSearchInput");
      if (searchInput) searchInput.value = "";
      const classSel = document.getElementById("bulkClassFilter");
      if (classSel) classSel.value = "all";
      const areaSel = document.getElementById("bulkAreaFilter");
      if (areaSel) areaSel.value = "all";

      const pmRadio = document.querySelector('input[name="bulkPeriod"][value="pm"]');
      if (pmRadio) pmRadio.checked = true;
      _bulkSelectedIds.clear();
      _bulkPeriod = "pm";

      this.renderBulkTargetsList();
      modal.style.display = "flex";
      modal.classList.add("active");
    },

    closeBulkPlanModal() {
      const modal = document.getElementById("bulkPlanModal");
      if (modal) {
        modal.style.display = "none";
        modal.classList.remove("active");
      }
    },

    renderBulkTargetsList() {
      const container = document.getElementById("bulkTargetsContainer");
      if (!container) return;

      if (!container.dataset.changeBound) {
        container.dataset.changeBound = "true";
        container.addEventListener("change", (e) => {
          if (e.target && e.target.classList && e.target.classList.contains("bulk-target-cb")) {
            if (e.target.checked) _bulkSelectedIds.add(String(e.target.value));
            else _bulkSelectedIds.delete(String(e.target.value));
            this.updateBulkCounter();
          }
        });
      }

      const todayStr = _getTodayStr();
      const period = document.querySelector('input[name="bulkPeriod"]:checked')?.value || "pm";
      if (_bulkPeriod !== null && _bulkPeriod !== period) _bulkSelectedIds.clear();
      _bulkPeriod = period;
      const searchTerm = (document.getElementById("bulkSearchInput")?.value || "").toLowerCase().trim();
      const classFilter = document.getElementById("bulkClassFilter")?.value || "all";
      const areaFilter = document.getElementById("bulkAreaFilter")?.value || "all";
      const selectAllCb = document.getElementById("bulkSelectAllToggle");
      if (selectAllCb) selectAllCb.checked = false;

      container.replaceChildren();

      const currentUser = typeof window.checkAuth === "function" ? window.checkAuth() : null;
      if (!_canCreateBulkPlans(currentUser)) {
        container.innerHTML = `<div class="bulk-targets-empty">Access Restricted: Not authorized to plan visits.</div>`;
        this.updateBulkCounter();
        return;
      }

      const role = _getNormRole(currentUser);
      const isHospital = period.toLowerCase() === "am";
      const rawSource = isHospital
        ? (typeof window.getMockHospitals === "function" ? window.getMockHospitals() : [])
        : (typeof window.getMockDoctors === "function" ? window.getMockDoctors() : []);

      const allUsers = (window.store && window.store.users
        ? window.store.users.getAll()
        : (window.MASTER_DATA && window.MASTER_DATA.users) || []);
      const allAreas = (window.store && window.store.areas
        ? window.store.areas.getAll()
        : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);

      let sourceList = _getScopedBulkTargets(rawSource, currentUser, role, allUsers, allAreas);

      const activeLineId = document.getElementById("filterLine")?.value || "all";
      if (activeLineId !== "all" && typeof window.doctorMatchesLine === "function") {
        sourceList = sourceList.filter((d) => window.doctorMatchesLine(d, activeLineId, allAreas));
      }

      const selectedAreaObj = allAreas.find((a) => a.id === areaFilter || a.name === areaFilter);
      const selectedAreaName = selectedAreaObj
        ? selectedAreaObj.name.toLowerCase().trim()
        : areaFilter.toLowerCase().trim();

      const filtered = sourceList.filter((item) => {
        const nameMatch =
          (item.name || "").toLowerCase().includes(searchTerm) ||
          (item.nameAr || "").toLowerCase().includes(searchTerm);
        const specMatch = item.specialty
          ? item.specialty.toLowerCase().includes(searchTerm)
          : false;
        const addrMatch =
          (item.address && item.address.toLowerCase().includes(searchTerm)) ||
          (item.clinicAddress && item.clinicAddress.toLowerCase().includes(searchTerm));
        const classMatch =
          classFilter === "all" || isHospital ? true : item.class === classFilter;

        let areaMatch = true;
        if (areaFilter !== "all") {
          const matchId = item.areaId && item.areaId === areaFilter;
          let matchName = item.area && item.area.toLowerCase().trim() === selectedAreaName;
          if (matchName && selectedAreaObj && selectedAreaObj.lineId && typeof window.doctorMatchesLine === "function") {
            matchName = window.doctorMatchesLine(item, selectedAreaObj.lineId, allAreas);
          }
          areaMatch = matchId || matchName;
        }

        return (nameMatch || specMatch || addrMatch) && classMatch && areaMatch;
      });

      filtered.sort(window.sortBilingualByName || ((a, b) => (a.name || "").localeCompare(b.name || "")));

      if (filtered.length === 0) {
        container.innerHTML = `<div class="bulk-targets-empty">No matching targets found.</div>`;
        this.updateBulkCounter();
        return;
      }

      const planDateInput = document.getElementById("bulkPlanDate");
      const currentPlanDate = (planDateInput && planDateInput.value) || todayStr;
      const areaByIdMap = new Map(allAreas.map((a) => [a.id, a]));

      filtered.forEach((target) => {
        let targetArea = target.area;
        let resolvedAreaRepId = target.repId || null;
        if (target.areaId) {
          const fa = areaByIdMap.get(target.areaId);
          if (fa) {
            if (!targetArea) targetArea = fa.name;
            if (!resolvedAreaRepId && fa.repId) resolvedAreaRepId = fa.repId;
          }
        }
        const effTargetRepId = resolvedAreaRepId || currentUser.id;
        const areaBadge = targetArea
          ? `<span class="badge bulk-target-area-badge"><svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg> ${_escapeHtml(targetArea)}</span>`
          : "";

        const isAlready = typeof window.isDoctorAlreadyVisitedToday === "function"
          ? window.isDoctorAlreadyVisitedToday(target.id, currentPlanDate, effTargetRepId)
          : false;

        const scheduledBadge = isAlready
          ? `<span class="badge bulk-target-already-badge">✓ Already Scheduled</span>`
          : "";

        const safeTargetId = _escapeHtml(target.id);
        const safeTargetName = _escapeHtml(target.name);
        const safeMeta = isHospital ? _escapeHtml(target.address || "Hospital") : `${_escapeHtml(target.specialty || "General")} • Class ${_escapeHtml(target.class || "A")}`;
        const safeClass = _escapeHtml(target.class || "A");

        const itemDiv = document.createElement("label");
        itemDiv.className = `bulk-target-item${isAlready ? " bulk-target-already-scheduled" : ""}`;
        itemDiv.innerHTML = `
          <input type="checkbox" class="bulk-target-cb" value="${safeTargetId}" data-name="${safeTargetName}" ${isAlready ? "disabled" : ""} ${_bulkSelectedIds.has(String(target.id)) && !isAlready ? "checked" : ""} title="${isAlready ? 'Already scheduled today' : ''}">
          <div class="bulk-target-info">
            <div class="bulk-target-name">${safeTargetName}${areaBadge}${scheduledBadge}</div>
            <div class="bulk-target-meta">
              ${safeMeta}
            </div>
          </div>
          <span class="badge ${isHospital ? "bulk-target-badge-hosp" : "bulk-target-badge-class"}">
            ${isHospital ? "Hospital" : `Class ${safeClass}`}
          </span>
        `;
        container.appendChild(itemDiv);
      });

      this.updateBulkCounter();
    },

    filterBulkTargetsList() {
      this.renderBulkTargetsList();
    },

    toggleBulkSelectAll(isChecked) {
      document.querySelectorAll(".bulk-target-cb:not(:disabled)").forEach((cb) => {
        cb.checked = isChecked;
        if (isChecked) _bulkSelectedIds.add(String(cb.value));
        else _bulkSelectedIds.delete(String(cb.value));
      });
      this.updateBulkCounter();
    },

    updateBulkCounter() {
      const allCheckboxes = document.querySelectorAll(".bulk-target-cb:not(:disabled)");
      const checkedBoxes = document.querySelectorAll(".bulk-target-cb:checked:not(:disabled)");
      const counterEl = document.getElementById("bulkSelectionCounter");
      const saveBtn = document.getElementById("btnSaveBulkPlan");
      const selectAllCb = document.getElementById("bulkSelectAllToggle");

      const count = _bulkSelectedIds.size;
      if (counterEl) {
        counterEl.textContent = `Selected: ${count} Targets`;
      }
      if (saveBtn) {
        saveBtn.textContent = count > 0 ? `Save ${count} Planned Visits` : "Save Planned Visits";
      }
      if (selectAllCb && allCheckboxes.length > 0) {
        selectAllCb.checked = Array.from(allCheckboxes).every((cb) => _bulkSelectedIds.has(String(cb.value)));
      }
    },

    saveBulkPlanVisits() {
      const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
      const todayStr = _getTodayStr();
      const saveBtn = document.getElementById("btnSaveBulkPlan");
      if (saveBtn && saveBtn.disabled) return;
      const originalBtnText = saveBtn ? saveBtn.textContent : "";
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = "Saving... ⏳";
      }

      const resetSaveBtn = () => {
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.textContent = originalBtnText || "Save Planned Visits";
        }
      };

      try {
        this._saveBulkPlanVisitsInner(lang, todayStr, resetSaveBtn);
      } catch (err) {
        console.error("Error saving bulk plan visits:", err);
        resetSaveBtn();
        if (typeof window.showToast === "function") {
          window.showToast("Failed to save planned visits. Please try again.", "error");
        }
      }
    },

    _saveBulkPlanVisitsInner(lang, todayStr, resetSaveBtn) {

      const currentUser = typeof window.checkAuth === "function" ? window.checkAuth() : null;
      if (!_canCreateBulkPlans(currentUser)) {
        resetSaveBtn();
        if (typeof window.showToast === "function") {
          window.showToast("Unauthorized: You do not have permission to save bulk visit plans.", "error");
        }
        return;
      }

      const _domChecked = Array.from(document.querySelectorAll(".bulk-target-cb:checked"));
      _domChecked.forEach((cb) => _bulkSelectedIds.add(String(cb.value)));
      const checkedBoxes = Array.from(_bulkSelectedIds).map((id) => ({ value: id, getAttribute: () => null }));
      if (checkedBoxes.length === 0) {
        resetSaveBtn();
        if (typeof window.showToast === "function") {
          window.showToast("Please select at least one doctor or hospital.", "warning");
        }
        return;
      }

      const planDate = document.getElementById("bulkPlanDate")?.value || todayStr;
      if (planDate < todayStr) {
        resetSaveBtn();
        if (typeof window.showToast === "function") {
          window.showToast("Cannot plan visits in the past. Please select today or a future date.", "warning");
        }
        return;
      }

      const role = _getNormRole(currentUser);
      const period = document.querySelector('input[name="bulkPeriod"]:checked')?.value || "pm";
      const isHospital = period.toLowerCase() === "am";
      const allUsers = (window.store && window.store.users
        ? window.store.users.getAll()
        : (window.MASTER_DATA && window.MASTER_DATA.users) || []);
      const allAreas = (window.store && window.store.areas
        ? window.store.areas.getAll()
        : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
      const allDocs = typeof window.getMockDoctors === "function" ? window.getMockDoctors() : [];
      const allHosps = typeof window.getMockHospitals === "function" ? window.getMockHospitals() : [];
      const rawPool = isHospital ? allHosps : allDocs;
      const authorizedPool = _getScopedBulkTargets(rawPool, currentUser, role, allUsers, allAreas);
      const authorizedTargetMap = new Map(authorizedPool.map((t) => [String(t.id), t]));
      const areaRepMap = new Map(allAreas.map((a) => [a.id, a.repId || null]));
      const resolveItemRepId = (tObj) => (tObj && (tObj.repId || (tObj.areaId && areaRepMap.get(tObj.areaId)))) || currentUser.id;

      // 1. Duplicate, date-allowance & authorization scope check (per target rep)
      const duplicateTargets = [];
      const validItems = [];
      const checkedDateReps = new Set();
      for (const cb of checkedBoxes) {
        const targetId = String(cb.value || "");
        const targetObj = authorizedTargetMap.get(targetId);
        if (!targetObj) continue;
        const itemRepId = resolveItemRepId(targetObj);
        if (typeof window.checkVisitDateAllowed === "function" && !checkedDateReps.has(itemRepId)) {
          checkedDateReps.add(itemRepId);
          const dateCheck = window.checkVisitDateAllowed(planDate, itemRepId, lang);
          if (!dateCheck.allowed) {
            resetSaveBtn();
            if (typeof window.showToast === "function") window.showToast(dateCheck.message, "warning");
            return;
          }
        }
        const targetName = targetObj.name || cb.getAttribute("data-name") || "Doctor";
        if (typeof window.isDoctorAlreadyVisitedToday === "function" && window.isDoctorAlreadyVisitedToday(targetId, planDate, itemRepId)) {
          duplicateTargets.push(targetName);
        } else {
          validItems.push({ cb, targetObj, itemRepId, targetName });
        }
      }

      if (validItems.length === 0) {
        resetSaveBtn();
        if (duplicateTargets.length > 0) {
          const msg = `Selected targets are already scheduled/visited today: (${duplicateTargets.join(", ")}). Duplicate visits on the same day are not permitted.`;
          if (typeof window.showToast === "function") window.showToast(msg, "warning");
        } else if (typeof window.showToast === "function") {
          window.showToast("Unauthorized or invalid targets selected.", "warning");
        }
        return;
      }

      // 2. Minimum PM visits check (evaluate per unique repId in validItems)
      let pmReminder = "";
      if (period.toLowerCase() === "pm" && typeof window.isWorkdayExemptFromMinVisits === "function") {
        const companySettings = (window.store && window.store.companySettings)
          ? window.store.companySettings.get()
          : { minPmVisitsPerDay: 4 };
        const minPmRequired = (companySettings && companySettings.minPmVisitsPerDay !== undefined && companySettings.minPmVisitsPerDay !== null)
          ? Number(companySettings.minPmVisitsPerDay)
          : 4;
        const visitsList = (window.store && window.store.visits && typeof window.store.visits.getAll === "function")
          ? window.store.visits.getAll()
          : (window.demoVisits || []);
        const uniqueRepIds = Array.from(new Set(validItems.map((it) => it.itemRepId).filter(Boolean)));
        const underTarget = [];
        uniqueRepIds.forEach((rId) => {
          const exemption = window.isWorkdayExemptFromMinVisits(planDate, rId);
          if (exemption && exemption.exempt) return;
          const existingPmCount = visitsList.filter(
            (v) => {
              const st = String((v && v.status) || "").toLowerCase();
              return (
                v.repId === rId &&
                v.date === planDate &&
                (v.period || "").toLowerCase() === "pm" &&
                v.targetType !== "pharmacy" &&
                !(v.doctorId && String(v.doctorId).startsWith("pharm")) &&
                st !== "rejected" &&
                st !== "cancelled" &&
                st !== "canceled"
              );
            }
          ).length;
          const addedForRep = validItems.filter((it) => it.itemRepId === rId).length;
          const totalPm = existingPmCount + addedForRep;
          if (totalPm < minPmRequired) {
            underTarget.push({ repId: rId, totalPm });
          }
        });
        if (underTarget.length === 1 && uniqueRepIds.length === 1) {
          pmReminder = ` (Note: Daily target is ${minPmRequired} PM visits, ${underTarget[0].totalPm} planned so far)`;
        } else if (underTarget.length > 0) {
          pmReminder = ` (Note: ${underTarget.length} rep(s) still below daily target of ${minPmRequired} PM visits)`;
        }
      }

      const isPmPeriod = period.toLowerCase() === "pm";
      const defaultTimes = isPmPeriod
        ? ["17:00", "17:30", "18:00", "18:30", "19:00", "19:30", "20:00", "20:30", "21:00", "21:30"]
        : ["09:30", "10:15", "11:00", "11:45", "12:30", "13:15", "14:00", "14:45", "15:30", "16:15"];

      if (typeof window.getLiveVisits === "function") {
        window.getLiveVisits();
      }

      const nowStamp = _getNowDate();
      const baseTs = Date.now();
      const insTime = `${String(nowStamp.getHours()).padStart(2, "0")}:${String(nowStamp.getMinutes()).padStart(2, "0")}`;
      const visitsTarget = window.demoVisits || [];
      const useCentralStore = Boolean(window.store && window.store.visits && typeof window.store.visits.add === "function");
      const allSourceVisits = (useCentralStore && typeof window.store.visits.getAll === "function" ? window.store.visits.getAll() : visitsTarget);
      const usedTimesByRep = new Map();
      const getUsedSetForRep = (repId) => {
        if (!usedTimesByRep.has(repId)) {
          const s = new Set(allSourceVisits.filter((v) => {
            const st = String((v && v.status) || "").toLowerCase();
            return v && v.repId === repId && v.date === planDate && st !== "rejected" && st !== "cancelled" && st !== "canceled";
          }).map((v) => v.time).filter(Boolean));
          usedTimesByRep.set(repId, s);
        }
        return usedTimesByRep.get(repId);
      };
      const pickNextSlotTime = (repId, idx) => {
        const usedTimes = getUsedSetForRep(repId);
        for (let k = 0; k < defaultTimes.length; k++) {
          const cand = defaultTimes[(idx + k) % defaultTimes.length];
          if (!usedTimes.has(cand) && (typeof window.checkVisitTimeConflict !== "function" || !window.checkVisitTimeConflict(repId, planDate, cand)?.hasConflict)) {
            usedTimes.add(cand);
            return cand;
          }
        }
        const startMins = isPmPeriod ? 17 * 60 : 9 * 60;
        for (let step = 0; step < 36; step++) {
          const totalMins = startMins + ((idx * 15 + step * 15) % (7 * 60));
          const hh = String(Math.min(23, Math.floor(totalMins / 60))).padStart(2, "0");
          const mm = String(totalMins % 60).padStart(2, "0");
          const cand = `${hh}:${mm}`;
          if (!usedTimes.has(cand) && (typeof window.checkVisitTimeConflict !== "function" || !window.checkVisitTimeConflict(repId, planDate, cand)?.hasConflict)) {
            usedTimes.add(cand);
            return cand;
          }
        }
        const fallback = defaultTimes[idx % defaultTimes.length];
        usedTimes.add(fallback);
        return fallback;
      };

      const plansWf = (window.WorkflowEngine && typeof window.WorkflowEngine.getWorkflows === "function")
        ? window.WorkflowEngine.getWorkflows().plans
        : (window.store && window.store.companySettings && typeof window.store.companySettings.get === "function"
          ? (window.store.companySettings.get().approvalWorkflows || {}).plans
          : null);
      // Chain from admin Settings, smart-skip the plan owner's own step; an
      // empty chain waits on the admin instead of auto-approving.
      const planStateFor = (ownerId) => {
        const owner = allUsers.find((u) => u.id === ownerId);
        const ownerRole = owner ? _getNormRole(owner) : role;
        if (ownerRole === "admin" || role === "admin") return { status: "planned", planStage: null, planChain: [] };
        let chain = [];
        if (!plansWf || plansWf.requireDm !== false) chain.push("dm");
        if (plansWf && plansWf.requireLm) chain.push("lm");
        if (plansWf && plansWf.requireBu) chain.push("bu");
        if (ownerRole === "district_manager") chain = chain.filter((s) => s !== "dm");
        else if (ownerRole === "line_manager") chain = chain.filter((s) => s !== "dm" && s !== "lm");
        else if (ownerRole === "business_unit") chain = [];
        return { status: "pending_approval", planStage: chain[0] || "admin", planChain: chain };
      };
      const isCurrentlyOffline = typeof navigator !== "undefined" && navigator.onLine === false;

      const areaByIdForSave = new Map(allAreas.map((a) => [a.id, a]));
      const createdVisits = [];
      validItems.forEach(({ cb, targetObj, itemRepId, targetName }, index) => {
        const targetId = cb.value;
        const assignedTime = pickNextSlotTime(itemRepId, index);
        const repLines = typeof window.getUserLines === "function" ? window.getUserLines(itemRepId) : [];
        const targetAreaObj = (targetObj && targetObj.areaId) ? areaByIdForSave.get(targetObj.areaId) : null;
        const visitLineId = (targetObj && targetObj.lineId) || (targetAreaObj && targetAreaObj.lineId) || (repLines.length > 0 ? repLines[0].id : undefined);
        const visitAreaName = (targetObj && (targetObj.area || targetObj.clinicAddress || targetObj.address)) || (targetAreaObj && targetAreaObj.name) || undefined;

        const planUniqueId = typeof window.genId === "function" ? window.genId("plan_") : `plan_${baseTs}_${index}`;
        const visitUniqueId = typeof window.genId === "function" ? window.genId("v_bulk_") : `v_bulk_${baseTs}_${index}`;
        const newVisit = {
          id: visitUniqueId,
          planId: planUniqueId,
          repId: itemRepId,
          lineId: visitLineId,
          areaId: (targetObj && targetObj.areaId) || undefined,
          area: visitAreaName,
          targetType: isHospital ? "hospital" : "doctor",
          doctorId: targetId,
          doctorName: targetName,
          date: planDate,
          time: assignedTime,
          period: period,
          visitType: "single",
          products: [],
          comment: "",
          status: planStateFor(itemRepId).status,
          planStage: planStateFor(itemRepId).planStage,
          planChain: planStateFor(itemRepId).planChain,
          source: "plan",
          createdAt: nowStamp.toISOString(),
          insertionDate: todayStr,
          insertionTime: insTime,
          entryDate: todayStr,
          isOffline: isCurrentlyOffline,
          ...(isCurrentlyOffline ? { offlineLoggedAt: nowStamp.toISOString(), syncedToCloud: false } : { syncedToCloud: true }),
        };
        createdVisits.push(newVisit);
      });

      if (useCentralStore) {
        createdVisits.forEach((v) => {
          window.store.visits.add(v);
        });
        if (typeof window.getLiveVisits === "function") window.getLiveVisits();
      } else {
        visitsTarget.unshift(...createdVisits.slice().reverse());
        if (typeof window.persistVisits === "function") window.persistVisits();
        if (typeof window.syncVisitToCloud === "function") {
          createdVisits.forEach((v) => {
            try { window.syncVisitToCloud("create", v); } catch (e) {}
          });
        }
      }
      if (window.notifyPlanApprover) {
        const _seenNotify = new Set();
        createdVisits.forEach((v) => {
          const k = v.repId + "_" + (v.planStage || "");
          if (_seenNotify.has(k)) return;
          _seenNotify.add(k);
          window.notifyPlanApprover(v, currentUser);
        });
      }
      resetSaveBtn();
      _bulkSelectedIds.clear();
      this.closeBulkPlanModal();

      const datePicker = document.getElementById("timelineDatePicker");
      if (datePicker && planDate) {
        datePicker.value = planDate;
        try {
          sessionStorage.setItem("pharma_timeline_selected_date", planDate);
        } catch (e) {}
      }

      if (typeof window.renderVisits === "function") {
        window.renderVisits(true);
      }

      let successMsg = isCurrentlyOffline
        ? `✓ Saved ${validItems.length} planned visit(s) locally offline. Will sync once online.`
        : (createdVisits.some((v) => v.status === "pending_approval")
          ? `✓ Successfully saved ${validItems.length} planned visit(s) for approval!`
          : `✓ Successfully saved ${validItems.length} planned visit(s)!`);
      if (pmReminder) successMsg += pmReminder;
      if (duplicateTargets.length > 0) successMsg += ` (Skipped duplicate targets: ${duplicateTargets.join(", ")})`;

      if (typeof window.showToast === "function") {
        window.showToast(successMsg, isCurrentlyOffline ? "info" : "success");
      }
    }
  };

  // Expose as visitsApp and global functions for backward compatibility
  window.VisitsBulkPlanner = VisitsBulkPlanner;
  window.visitsApp = Object.assign(window.visitsApp || {}, VisitsBulkPlanner);
  window.openBulkPlanModal = VisitsBulkPlanner.openBulkPlanModal.bind(VisitsBulkPlanner);
  window.closeBulkPlanModal = VisitsBulkPlanner.closeBulkPlanModal.bind(VisitsBulkPlanner);
  window.renderBulkTargetsList = VisitsBulkPlanner.renderBulkTargetsList.bind(VisitsBulkPlanner);
  window.filterBulkTargetsList = VisitsBulkPlanner.filterBulkTargetsList.bind(VisitsBulkPlanner);
  window.toggleBulkSelectAll = VisitsBulkPlanner.toggleBulkSelectAll.bind(VisitsBulkPlanner);
  window.updateBulkCounter = VisitsBulkPlanner.updateBulkCounter.bind(VisitsBulkPlanner);
  window.saveBulkPlanVisits = VisitsBulkPlanner.saveBulkPlanVisits.bind(VisitsBulkPlanner);

  if (typeof module !== "undefined" && module.exports) {
    module.exports = VisitsBulkPlanner;
  }
})(typeof window !== "undefined" ? window : global);
