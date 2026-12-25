/**
 * @file activities-tab-budget.js
 * @description Tab 4: Sales Promo Budget Engine (BU Allocation to LMs & LM Distribution to DMs)
 */

(function (window) {
  "use strict";

  const Core = window.ActivitiesCore;
  if (!Core) return;

  function _shareMoneyState(srv, sh) {
    if (Core.getShareMoneyState) return Core.getShareMoneyState(srv, sh);
    const parentSt = String((srv && srv.status) || "").trim().toLowerCase();
    const shareSt = String((sh && sh.status) || "").trim().toLowerCase();
    if (
      parentSt === "rejected" ||
      parentSt === "cancelled" ||
      parentSt === "canceled" ||
      shareSt === "rejected" ||
      shareSt === "cancelled" ||
      shareSt === "canceled"
    ) {
      return "excluded";
    }
    return (shareSt === "approved" || shareSt === "accepted") ? "approved" : "pending";
  }

  function _getCurRole() {
    return Core.getNormalizedRole
      ? Core.getNormalizedRole(Core._state.currentUser)
      : String(Core._state.currentUser?.role || "").toLowerCase();
  }

  function _isGlobalBudgetRole(role) {
    return role === Core.ROLES.ADMIN || role === "admin";
  }

  function _isAuthorizedForLine(lineId) {
    if (_isGlobalBudgetRole(_getCurRole())) return true;
    const userLines = Core.getUserAssignedLines(Core._state.currentUser).map((l) => l.id);
    return userLines.includes(lineId);
  }

  function renderBudgetTab() {
    Core._state.currentUser = Core.getAuthUser();
    const curRole = _getCurRole();
    const isReadOnlyGm = curRole === Core.ROLES.GM || curRole === "general_manager" || curRole === "gm";
    const allLines = _isGlobalBudgetRole(curRole)
      ? Core.getAllProductLines()
      : Core.getUserAssignedLines(Core._state.currentUser);
    const buSelect = document.getElementById("buBudgetLineSelect") || document.getElementById("buProductLineSelect");
    if (buSelect) {
      const prevVal = buSelect.value;
      buSelect.innerHTML = allLines.map((l) => `<option value="${Core.escapeHTML(l.id)}">${Core.escapeHTML(l.name)}</option>`).join("");
      if (prevVal && allLines.some((l) => l.id === prevVal)) {
        buSelect.value = prevVal;
      } else if (allLines.length > 0) {
        buSelect.value = allLines[0].id;
      }
    }

    const lineId = buSelect?.value || (allLines[0] ? allLines[0].id : "");
    if (!lineId) {
      const tbodyEmpty = document.getElementById("buLmAllocationTableBody") || document.getElementById("buLmAllocTableBody");
      if (tbodyEmpty) {
        tbodyEmpty.innerHTML = `<tr><td colspan="5" class="budget-empty-cell">${Core.t("noLinesAssigned") || "No product lines in your hierarchy."}</td></tr>`;
      }
      return;
    }
    const budgets = Core.StoreAdapter.getBudgets();
    const lineBudget = budgets[lineId] || { totalBudget: 0, lmAllocations: {}, dmAllocations: {} };

    const totalInput = document.getElementById("buTotalBudgetInput") || document.getElementById("buTotalLineBudgetInput");
    if (totalInput) {
      totalInput.value = lineBudget.totalBudget || 0;
      totalInput.disabled = isReadOnlyGm;
    }

    const saveBuBtn = document.getElementById("saveBuBudgetBtn") || document.querySelector("[onclick*='saveBuBudgetAllocations']");
    if (saveBuBtn) saveBuBtn.style.display = isReadOnlyGm ? "none" : "";

    const isScopedBu = curRole === Core.ROLES.BU && typeof window.getAllSubordinates === "function";
    const subs = (isReadOnlyGm || isScopedBu)
      ? (typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(Core._state.currentUser.id) : [])
      : Core.getAllUsers();
    const normRole = (u) => (Core.getNormalizedRole ? Core.getNormalizedRole(u) : ((u && u.role) ? String(u.role).toLowerCase() : ""));
    const lmsForLine = subs.filter((u) => {
      if (normRole(u) !== Core.ROLES.LM) return false;
      if (typeof window.getUserLines === "function") {
        const dynLines = window.getUserLines(u.id);
        if (Array.isArray(dynLines) && dynLines.length > 0) return dynLines.some((l) => l && l.id === lineId);
      }
      return u.lineId === lineId || (Array.isArray(u.lineIds) && u.lineIds.includes(lineId));
    });

    const tbody = document.getElementById("buLmAllocationTableBody") || document.getElementById("buLmAllocTableBody");
    if (tbody) {
      if (lmsForLine.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="budget-empty-cell">${Core.t("noLmsForLine") || "No Line Managers found for this line."}</td></tr>`;
      } else {
        if (!tbody.dataset.listenerBound) {
          tbody.dataset.listenerBound = "true";
          tbody.addEventListener("click", (e) => {
            const btn = e.target.closest("[data-inspect-lmid]");
            if (btn) {
              const lmid = btn.dataset.inspectLmid;
              const lid = btn.dataset.inspectLineid;
              if (lmid && typeof openLmDetailModal === "function") {
                openLmDetailModal(lmid, lid);
              }
            }
          });
        }
        tbody.innerHTML = lmsForLine
          .map((lm) => {
            const alloc = (lineBudget.lmAllocations && lineBudget.lmAllocations[lm.id]) || 0;
            const dmsUnderLm = Core.getDmsUnderLmForLine(lm.id, lineId);
            const dmSum = dmsUnderLm.reduce(
              (sum, dm) => sum + ((lineBudget.dmAllocations && lineBudget.dmAllocations[dm.id]) || 0),
              0
            );

            return `
              <tr>
                <td>
                  <div class="budget-user-name">${Core.escapeHTML(Core.getUserDisplayName(lm.id))}</div>
                  <small class="budget-user-email">${Core.escapeHTML(lm.email || "")}</small>
                </td>
                <td><span class="badge budget-code-badge">${Core.escapeHTML(lm.employeeCode || lm.id)}</span></td>
                <td>
                  <input type="number" class="form-control bu-lm-input budget-alloc-input-bu" data-lmid="${Core.escapeHTML(lm.id)}" value="${Number(alloc) || 0}" min="0" step="1000" oninput="ActivitiesModule.calculateBuBudgetSummary()" ${isReadOnlyGm ? "disabled readonly" : ""} />
                </td>
                <td class="budget-sum-cell">${dmSum.toLocaleString("en-US")} ${Core.t("currency") || "EGP"}</td>
                <td>
                  <button type="button" class="btn btn-outline budget-inspect-btn" data-inspect-lmid="${Core.escapeHTML(lm.id)}" data-inspect-lineid="${Core.escapeHTML(lineId)}">
                    ${Core.t("inspectDms") || "Inspect DMs"}
                  </button>
                </td>
              </tr>
            `;
          })
          .join("");
      }
    }

    calculateBuBudgetSummary();
  }

  function calculateBuBudgetSummary() {
    const totalInput = document.getElementById("buTotalBudgetInput") || document.getElementById("buTotalLineBudgetInput");
    const rawTotal = parseFloat(totalInput?.value);
    const total = (Number.isFinite(rawTotal) && rawTotal >= 0) ? rawTotal : 0;

    let allocatedSum = 0;
    document.querySelectorAll(".bu-lm-input").forEach((inp) => {
      const val = parseFloat(inp.value);
      allocatedSum += (Number.isFinite(val) && val >= 0) ? val : 0;
    });

    const unallocated = total - allocatedSum;

    const totalDisplay = document.getElementById("buMetricTotal") || document.getElementById("buSummaryTotalDisplay");
    const allocDisplay = document.getElementById("buMetricAllocated") || document.getElementById("buSummaryAllocatedDisplay");
    const unallocDisplay = document.getElementById("buMetricRemaining") || document.getElementById("buSummaryUnallocatedDisplay");

    const curr = Core.t("currency") || "EGP";
    if (totalDisplay) totalDisplay.textContent = `${total.toLocaleString("en-US")} ${curr}`;
    if (allocDisplay) allocDisplay.textContent = `${allocatedSum.toLocaleString("en-US")} ${curr}`;
    if (unallocDisplay) {
      unallocDisplay.textContent = `${unallocated.toLocaleString("en-US")} ${curr}`;
      unallocDisplay.style.color = unallocated < 0 ? "var(--danger)" : "var(--primary)";
    }
  }

  function saveBuBudgetAllocations() {
    Core._state.currentUser = Core.getAuthUser();
    if (!Core.isActionAuthorized("allocate_bu_budget", null, Core._state.currentUser)) {
      Core.safeShowToast(Core.t("unauthorizedBudgetAction") || "You are not authorized to edit business unit budget.", "danger");
      return;
    }
    const buSelect = document.getElementById("buBudgetLineSelect") || document.getElementById("buProductLineSelect");
    const rawLineId = buSelect?.value;
    const allLines = Core.getAllProductLines();
    const validLine = allLines.find((l) => l.id === rawLineId);
    if (!rawLineId || rawLineId === "all" || !validLine) {
      Core.safeShowToast(Core.t("selectValidLineWarning") || "Please select a specific valid product line.", "warning");
      return;
    }
    if (!_isAuthorizedForLine(rawLineId)) {
      Core.safeShowToast(Core.t("unauthorizedLineAction") || "You are not authorized for this product line.", "danger");
      return;
    }
    const lineId = rawLineId;

    const totalInput = document.getElementById("buTotalBudgetInput") || document.getElementById("buTotalLineBudgetInput");
    const rawTotal = parseFloat(totalInput?.value);
    if (!Number.isFinite(rawTotal) || rawTotal < 0) {
      Core.safeShowToast(Core.t("invalidNumber") || "Please enter a valid positive number for total budget.", "warning");
      return;
    }
    const round2 = (v) => (Core.roundCurrency ? Core.roundCurrency(v) : Math.round((Number(v) || 0) * 100) / 100);
    const getShareAmt = (s, sh) => (Core.getShareCost ? Core.getShareCost(s, sh) : Number(sh.shareAmount || 0));
    const isShareRejected = (sh) => {
      const st = String(sh && sh.status || "").toLowerCase();
      return st === Core.REQUEST_STATUS.REJECTED || st === "rejected" || st === "cancelled";
    };
    const isPendingSt = (st) => String(st || "").toLowerCase().startsWith("pending");
    const total = round2(rawTotal);

    const budgets = JSON.parse(JSON.stringify(Core.StoreAdapter.getBudgets() || {}));
    if (!budgets[lineId]) budgets[lineId] = { totalBudget: 0, lmAllocations: {}, dmAllocations: {}, repAllocations: {}, auditLog: [] };
    if (!Array.isArray(budgets[lineId].auditLog)) budgets[lineId].auditLog = [];

    const allServices = Core.StoreAdapter.getServices();
    const allUsers = Core.getAllUsers();
    const isUserOnLine = (u) => {
      if (typeof window.getUserLines === "function") {
        const dynLines = window.getUserLines(u.id);
        if (Array.isArray(dynLines) && dynLines.length > 0) return dynLines.some((l) => l && l.id === lineId);
      }
      return u.lineId === lineId || (Array.isArray(u.lineIds) && u.lineIds.includes(lineId));
    };
    const validLmIds = new Set(allUsers.filter((u) => {
      const r = Core.getNormalizedRole ? Core.getNormalizedRole(u) : String(u.role || "").toLowerCase();
      return r === Core.ROLES.LM && isUserOnLine(u);
    }).map((u) => u.id));

    let totalLmAlloc = 0;
    const tempAllocations = {};
    let hasInvalidNumber = false;
    document.querySelectorAll(".bu-lm-input").forEach((inp) => {
      const lmId = inp.dataset.lmid;
      if (lmId && validLmIds.has(lmId)) {
        const val = parseFloat(inp.value);
        if (!Number.isFinite(val) || val < 0) {
          hasInvalidNumber = true;
          return;
        }
        const roundedVal = round2(val);
        tempAllocations[lmId] = roundedVal;
        totalLmAlloc = round2(totalLmAlloc + roundedVal);
      }
    });

    if (hasInvalidNumber) {
      Core.safeShowToast(Core.t("invalidNumber") || "Please enter valid positive numbers for all allocations.", "warning");
      return;
    }

    const isUserAssignedToLine = (uObj, targetLineId) => {
      if (!uObj || !targetLineId) return false;
      if (typeof window.getUserLines === "function") {
        const uLines = window.getUserLines(uObj.id) || [];
        if (uLines.some((l) => l.id === targetLineId)) return true;
      }
      return uObj.lineId === targetLineId || (Array.isArray(uObj.lineIds) && uObj.lineIds.includes(targetLineId));
    };

    // Hard constraint 1: Cannot allocate more than total line budget (including retained orphaned LM allocations)
    let retainedOrphanLmAlloc = 0;
    const orphanLmKeysToDelete = [];
    if (budgets[lineId].lmAllocations) {
      Object.keys(budgets[lineId].lmAllocations).forEach((existingLmId) => {
        if (Object.prototype.hasOwnProperty.call(tempAllocations, existingLmId)) return;
        const u = allUsers.find((usr) => usr.id === existingLmId);
        const uRole = u ? (Core.getNormalizedRole ? Core.getNormalizedRole(u) : String(u.role || "").toLowerCase()) : "";
        const stillAssigned = Boolean(u && uRole === Core.ROLES.LM && isUserAssignedToLine(u, lineId));
        const hasSpend = allServices.some((s) => {
          if (s.status === Core.REQUEST_STATUS.REJECTED || s.status === "rejected" || s.status === "cancelled") return false;
          if (s.isShared && Array.isArray(s.shares)) {
            return s.shares.some((sh) => _shareMoneyState(s, sh) !== "excluded" && sh.lineId === lineId && (sh.lmId === existingLmId || sh.repId === existingLmId));
          }
          return s.lineId === lineId && s.requesterId === existingLmId;
        });
        if (!stillAssigned && !hasSpend) {
          orphanLmKeysToDelete.push(existingLmId);
        } else {
          retainedOrphanLmAlloc = round2(retainedOrphanLmAlloc + Number(budgets[lineId].lmAllocations[existingLmId] || 0));
        }
      });
    }
    const effectiveTotalLmAlloc = round2(totalLmAlloc + retainedOrphanLmAlloc);
    if (effectiveTotalLmAlloc > total) {
      Core.safeShowToast(
        (Core.t("budgetOverAllocated") || "Total allocated exceeds available budget!") +
        ` (${effectiveTotalLmAlloc.toLocaleString("en-US")} / ${total.toLocaleString("en-US")} ${Core.t("currency") || "EGP"})`,
        "danger"
      );
      return;
    }

    // Hard constraint 2: Cannot reduce LM allocation below direct spend + max(sub allocations, sub spend)
    const userInLine = (u) => {
      if (!u) return false;
      if (typeof window.getUserLines === "function") {
        const dynLines = window.getUserLines(u.id);
        if (Array.isArray(dynLines) && dynLines.length > 0) return dynLines.some((l) => l && l.id === lineId);
      }
      return u.lineId === lineId || (Array.isArray(u.lineIds) && u.lineIds.includes(lineId));
    };
    for (const [lmId, val] of Object.entries(tempAllocations)) {
      const dmsUnderLm = Core.getDmsUnderLmForLine(lmId, lineId);
      const existingDmSum = round2(dmsUnderLm.reduce(
        (sum, dm) => sum + ((budgets[lineId].dmAllocations && Number(budgets[lineId].dmAllocations[dm.id])) || 0),
        0
      ));
      let lmDirectSpend = 0;
      let lmSubSpend = 0;
      const lmDmIds = new Set(dmsUnderLm.map(d => d.id));
      const lmReps = allUsers.filter(u => {
        const uRole = Core.getNormalizedRole ? Core.getNormalizedRole(u) : u.role;
        return (uRole === Core.ROLES.REP || uRole === Core.ROLES.REP_ALT) && ((u.managerId === lmId && userInLine(u)) || lmDmIds.has(u.managerId) || lmDmIds.has(u.dmId));
      });
      const lmSubIds = new Set([...lmDmIds, ...lmReps.map(r => r.id)]);

      allServices.forEach((s) => {
        if (s.status === Core.REQUEST_STATUS.REJECTED || s.status === "rejected" || s.status === "cancelled") return;
        if (s.isShared && Array.isArray(s.shares)) {
          s.shares.forEach((sh) => {
            if (sh.lineId !== lineId) return;
            const state = _shareMoneyState(s, sh);
            if (state !== "approved" && state !== "pending") return;
            const amt = getShareAmt(s, sh);
            const isDirectLm = sh.repId === lmId || (!sh.repId && !sh.dmId && (sh.lmId === lmId || (!sh.lmId && s.requesterId === lmId)));
            const isSub = (sh.repId && lmSubIds.has(sh.repId)) || (!sh.repId && sh.dmId && lmDmIds.has(sh.dmId));
            if (isDirectLm) lmDirectSpend = round2(lmDirectSpend + amt);
            else if (isSub) lmSubSpend = round2(lmSubSpend + amt);
          });
        } else if (s.lineId === lineId) {
          const committed = s.status === Core.REQUEST_STATUS.APPROVED || isPendingSt(s.status);
          if (!committed) return;
          if (s.requesterId === lmId) lmDirectSpend = round2(lmDirectSpend + Number(s.cost || 0));
          else if (lmSubIds.has(s.requesterId)) lmSubSpend = round2(lmSubSpend + Number(s.cost || 0));
        }
      });

      const directRepsUnderLm = allUsers.filter(u => {
        const r = Core.getNormalizedRole ? Core.getNormalizedRole(u) : (u.role || "").toLowerCase();
        return (r === Core.ROLES.REP || r === Core.ROLES.REP_ALT) && u.managerId === lmId && userInLine(u);
      });
      const existingDirectRepsAlloc = round2(directRepsUnderLm.reduce(
        (sum, r) => sum + ((budgets[lineId].repAllocations && Number(budgets[lineId].repAllocations[r.id])) || 0),
        0
      ));
      const lmFloor = round2(lmDirectSpend + Math.max(round2(existingDmSum + existingDirectRepsAlloc), lmSubSpend));
      if (val < lmFloor) {
        Core.safeShowToast(
          (Core.t("cannotReduceBelowUtilized") || "Cannot reduce allocation below already spent/utilized amount.") +
          ` (${Core.getUserDisplayName(lmId)}: required min ${lmFloor.toLocaleString("en-US")} ${Core.t("currency") || "EGP"}, proposed ${val.toLocaleString("en-US")})`,
          "danger"
        );
        return;
      }
    }

    const oldTotal = budgets[lineId].totalBudget || 0;
    if (oldTotal !== total) {
      budgets[lineId].auditLog.push({
        timestamp: new Date().toISOString(),
        actorId: Core._state.currentUser.id,
        targetId: lineId,
        targetType: "line_total",
        oldValue: oldTotal,
        newValue: total
      });
    }

    if (!budgets[lineId].lmAllocations) budgets[lineId].lmAllocations = {};
    const pendingNotifs = [];
    for (const [lmId, val] of Object.entries(tempAllocations)) {
      const oldVal = Number(budgets[lineId].lmAllocations[lmId] || 0);
      if (oldVal !== val) {
        budgets[lineId].auditLog.push({
          timestamp: new Date().toISOString(),
          actorId: Core._state.currentUser.id,
          targetId: lmId,
          targetType: "lm",
          oldValue: oldVal,
          newValue: val,
          lineId: lineId
        });
        pendingNotifs.push({
          userId: lmId,
          type: "budget_update",
          title: "Line Manager Budget Updated",
          message: `Your budget for line ${Core.getLineName ? Core.getLineName(lineId) : lineId} was updated from ${oldVal.toLocaleString("en-US")} to ${val.toLocaleString("en-US")} ${Core.t("currency") || "EGP"}.`,
          link: "activities.html#services",
          icon: "💰",
          badgeClass: "bg-info",
          actorName: Core.getUserDisplayName(Core._state.currentUser.id),
          action: "updated"
        });
      }
    }

    budgets[lineId].totalBudget = total;
    if (!budgets[lineId].lmAllocations) budgets[lineId].lmAllocations = {};
    // Remove orphaned LM allocations for users no longer assigned as LM on this line (if zero utilized/pending)
    orphanLmKeysToDelete.forEach((existingLmId) => {
      delete budgets[lineId].lmAllocations[existingLmId];
    });
    Object.assign(budgets[lineId].lmAllocations, tempAllocations);

    const savedBu = Core.StoreAdapter.saveBudgets(budgets);
    if (!savedBu) {
      Core.safeShowToast(Core.t("saveFailed") || "Failed to save budget allocations.", "danger");
      return;
    }
    pendingNotifs.forEach((n) => Core.dispatchWorkflowNotification(n));
    Core.safeShowToast(Core.t("savedBudgetMessage") || "Budget allocations saved successfully.", "success");
    renderBudgetTab();
  }

  function openLmDetailModal(lmId, lineId) {
    const lm = Core.getUserById(lmId);
    const budgets = Core.StoreAdapter.getBudgets();
    const lineBudget = budgets[lineId] || {};
    const dms = Core.getDmsUnderLmForLine(lmId, lineId);

    const lmName = lm ? Core.getUserDisplayName(lm.id) : lmId;
    const modal = document.getElementById("lmDetailModal");
    const titleEl = document.getElementById("lmDetailModalTitle");
    const bodyEl = document.getElementById("lmDetailModalBody");

    if (titleEl) {
      titleEl.textContent = `${Core.t("dmsUnderLm") || "District Managers under"} ${lmName}`;
    }

    if (dms.length === 0) {
      if (bodyEl) {
        bodyEl.innerHTML = `<div class="budget-modal-empty">
          ${Core.t("noDmsUnderLm") || "No District Managers found under this Line Manager for the selected line."}
        </div>`;
      }
    } else {
      let rows = "";
      let totalAlloc = 0;
      dms.forEach((dm) => {
        const alloc = (lineBudget.dmAllocations && lineBudget.dmAllocations[dm.id]) || 0;
        totalAlloc += alloc;
        rows += `
          <tr class="budget-detail-tr">
            <td class="budget-detail-td-name">${Core.escapeHTML(Core.getUserDisplayName(dm.id))}</td>
            <td class="budget-detail-td-code"><span class="badge budget-code-badge">${Core.escapeHTML(dm.employeeCode || dm.id)}</span></td>
            <td class="budget-detail-td-val">${(Number(alloc) || 0).toLocaleString("en-US")} ${Core.t("currency") || "EGP"}</td>
          </tr>
        `;
      });

      if (bodyEl) {
        bodyEl.innerHTML = `
          <div class="budget-modal-summary">
            ${Core.t("totalDmAllocation") || "Total allocated to DMs"}: <strong class="budget-modal-total">${totalAlloc.toLocaleString("en-US")} ${Core.t("currency") || "EGP"}</strong>
          </div>
          <div class="table-responsive">
            <table class="table budget-detail-table">
              <thead>
                <tr class="budget-detail-tr-head">
                  <th class="budget-detail-th">${Core.t("name") || "District Manager"}</th>
                  <th class="budget-detail-th">${Core.t("code") || "Code"}</th>
                  <th class="budget-detail-th text-end">${Core.t("allocation") || "Allocated"}</th>
                </tr>
              </thead>
              <tbody>
                ${rows}
              </tbody>
            </table>
          </div>
        `;
      }
    }

    if (modal) {
      modal.style.display = "flex";
      modal.classList.add("active");
    }
  }

  function closeLmDetailModal() {
    const modal = document.getElementById("lmDetailModal");
    if (modal) {
      modal.style.display = "none";
      modal.classList.remove("active");
    }
  }

  function onBuLineChange() {
    renderBudgetTab();
  }

  function renderLmDistributionSection(lineId, lmUser) {
    const sec = document.getElementById("lmDistributionSection");
    if (!sec) return;
    sec.style.display = "block";

    const budgets = Core.StoreAdapter.getBudgets();
    const lineBudget = budgets[lineId] || { totalBudget: 0, lmAllocations: {}, dmAllocations: {} };

    const dmsUnderLm = Core.getDmsUnderLmForLine(lmUser.id, lineId);

    const tbody = document.getElementById("lmDmAllocationTableBody") || document.getElementById("lmDmAllocTableBody");
    if (!tbody) return;

    if (dmsUnderLm.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" class="budget-empty-cell">${Core.t("noDmsUnderLm") || "No District Managers assigned to you in this line."}</td></tr>`;
      return;
    }

    const allUsers = Core.getAllUsers();
    const allServices = Core.StoreAdapter.getServices();
    tbody.innerHTML = dmsUnderLm
      .map((dm) => {
        const curAlloc = (lineBudget.dmAllocations && lineBudget.dmAllocations[dm.id]) || 0;
        const repsUnderDmIds = new Set(
          allUsers
            .filter((u) => (u.managerId === dm.id || u.dmId === dm.id) && (Core.getNormalizedRole ? Core.getNormalizedRole(u) === Core.ROLES.REP : (u.role === Core.ROLES.REP || u.role === Core.ROLES.REP_ALT)))
            .map((u) => u.id)
        );
        const round2 = (v) => (Core.roundCurrency ? Core.roundCurrency(v) : Math.round((Number(v) || 0) * 100) / 100);
        let dmUtilized = 0;
        let dmCommitted = 0;
        allServices.forEach((s) => {
          if (s.status === Core.REQUEST_STATUS.REJECTED || s.status === "rejected" || s.status === "cancelled") return;
          if (s.isShared && Array.isArray(s.shares)) {
            s.shares.forEach((sh) => {
              if (
                sh.lineId === lineId &&
                (sh.repId === dm.id || repsUnderDmIds.has(sh.repId) || (!sh.repId && (sh.dmId ? sh.dmId === dm.id : s.requesterId === dm.id)))
              ) {
                const state = _shareMoneyState(s, sh);
                if (state === "excluded") return;
                const amt = Core.getShareCost ? Core.getShareCost(s, sh) : Number(sh.shareAmount || 0);
                if (state === "approved") {
                  dmUtilized = round2(dmUtilized + amt);
                  dmCommitted = round2(dmCommitted + amt);
                } else if (state === "pending") {
                  dmCommitted = round2(dmCommitted + amt);
                }
              }
            });
          } else if (
            s.lineId === lineId &&
            (s.requesterId === dm.id || repsUnderDmIds.has(s.requesterId))
          ) {
            const st = String(s.status || "").toLowerCase();
            const amt = Number(s.cost || 0);
            if (st === Core.REQUEST_STATUS.APPROVED || st === "accepted") {
              dmUtilized = round2(dmUtilized + amt);
              dmCommitted = round2(dmCommitted + amt);
            } else if (st === "pending" || st.startsWith("pending_")) {
              dmCommitted = round2(dmCommitted + amt);
            }
          }
        });

        const usedLabel = Core.escapeHTML(Core.t("budgetUsedLabel") || "Used");
        const committedLabel = Core.escapeHTML(Core.t("budgetCommittedLabel") || "Committed");
        const currLabel = Core.escapeHTML(Core.t("currency") || "EGP");
        return `
          <tr>
            <td>
              <div class="budget-user-name">${Core.escapeHTML(Core.getUserDisplayName(dm.id))}</div>
              <small class="budget-user-email">${Core.escapeHTML(dm.email || "")}</small>
            </td>
            <td><span class="badge budget-code-badge">${Core.escapeHTML(dm.employeeCode || dm.id)}</span></td>
            <td>
              <input type="number" class="form-control lm-dm-alloc-input budget-alloc-input" data-dmid="${Core.escapeHTML(dm.id)}" value="${Number(curAlloc) || 0}" min="0" step="500" oninput="ActivitiesModule.calculateLmAllocationPreview()" />
            </td>
            <td class="budget-sum-cell">
              <div><small class="text-muted">${usedLabel}:</small> ${dmUtilized.toLocaleString("en-US")} ${currLabel}</div>
              <div><small class="text-muted">${committedLabel}:</small> ${dmCommitted.toLocaleString("en-US")} ${currLabel}</div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  function calculateLmAllocationPreview() {
    const lineSelect = document.getElementById("serviceBudgetLineSelect") || document.getElementById("servicesLineFilter");
    const lineId = lineSelect?.value || (Core.getAllProductLines()[0] ? Core.getAllProductLines()[0].id : "");
    const budgets = Core.StoreAdapter.getBudgets();
    const lineBudget = budgets[lineId] || { totalBudget: 0, lmAllocations: {}, dmAllocations: {}, repAllocations: {} };
    const curUserId = Core._state.currentUser?.id;
    const myLmAlloc = (lineBudget.lmAllocations && curUserId && Number(lineBudget.lmAllocations[curUserId])) || 0;

    let distributed = 0;
    document.querySelectorAll(".lm-dm-alloc-input").forEach((inp) => {
      const val = parseFloat(inp.value);
      if (Number.isFinite(val) && val >= 0) distributed += val;
    });

    // Calculate LM direct committed (approved + pending) for this line
    let directLmCommitted = 0;
    const allServices = Core.StoreAdapter.getServices();
    allServices.forEach((s) => {
      if (s.status === Core.REQUEST_STATUS.REJECTED || s.status === "rejected" || s.status === "cancelled") return;
      if (s.isShared && Array.isArray(s.shares)) {
        s.shares.forEach((sh) => {
          if (sh.lineId === lineId && curUserId && (sh.repId === curUserId || (!sh.repId && !sh.dmId && (sh.lmId ? sh.lmId === curUserId : s.requesterId === curUserId)))) {
            const state = _shareMoneyState(s, sh);
            if (state === "approved" || state === "pending") {
              directLmCommitted += Core.getShareCost ? Core.getShareCost(s, sh) : Number(sh.shareAmount || 0);
            }
          }
        });
      } else if (s.lineId === lineId && curUserId && s.requesterId === curUserId) {
        if (s.status === Core.REQUEST_STATUS.APPROVED || String(s.status || "").toLowerCase().startsWith("pending")) {
          directLmCommitted += Number(s.cost || 0);
        }
      }
    });

    // Account for direct reps under this LM (scoped to this line)
    const allUsers = Core.getAllUsers();
    const directRepsUnderLm = allUsers.filter((u) => {
      const r = Core.getNormalizedRole ? Core.getNormalizedRole(u) : (u.role || "").toLowerCase();
      let inLine = false;
      if (typeof window.getUserLines === "function") {
        const dynLines = window.getUserLines(u.id);
        if (Array.isArray(dynLines) && dynLines.length > 0) inLine = dynLines.some((l) => l && l.id === lineId);
      }
      if (!inLine) {
        inLine = u.lineId === lineId || (Array.isArray(u.lineIds) && u.lineIds.includes(lineId));
      }
      return (r === Core.ROLES.REP || r === Core.ROLES.REP_ALT) && curUserId && u.managerId === curUserId && inLine;
    }).map((r) => r.id);
    const existingDirectRepsAlloc = directRepsUnderLm.reduce(
      (sum, repId) => sum + ((lineBudget.repAllocations && Number(lineBudget.repAllocations[repId])) || 0),
      0
    );

    const committed = distributed + existingDirectRepsAlloc + directLmCommitted;
    const remaining = myLmAlloc - committed;
    const spentTitle = document.getElementById("srvMetricApprovedTitle");
    const spentEl = document.getElementById("srvMetricApproved");
    const remTitle = document.getElementById("srvMetricRemainingTitle");
    const remEl = document.getElementById("srvMetricRemaining");

    const curr = Core.t("currency") || "EGP";
    if (spentTitle) spentTitle.textContent = Core.t("distributedToDms") || "Distributed to DMs";
    if (spentEl) spentEl.textContent = `${distributed.toLocaleString("en-US")} ${curr}`;
    if (remTitle) remTitle.textContent = Core.t("unallocatedRemaining") || "Remaining Balance";
    if (remEl) {
      remEl.textContent = `${remaining.toLocaleString("en-US")} ${curr}`;
      remEl.style.color = remaining < 0 ? "var(--danger)" : "var(--success)";
    }
  }

  function renderDmDistributionSection(lineId, user) {
    const tbody = document.getElementById("dmRepAllocationTableBody");
    if (!tbody) return;

    const budgets = Core.StoreAdapter.getBudgets();
    const lineBudget = budgets[lineId] || { totalBudget: 0, lmAllocations: {}, dmAllocations: {}, repAllocations: {} };
    if (!lineBudget.repAllocations) lineBudget.repAllocations = {};

    const allUsers = Core.getAllUsers();
    const myReps = allUsers.filter((u) => {
      const isRep = Core.getNormalizedRole ? Core.getNormalizedRole(u) === Core.ROLES.REP : (u.role === Core.ROLES.REP || u.role === Core.ROLES.REP_ALT);
      const isMySub = u.managerId === user.id || u.dmId === user.id;
      let matchLine = false;
      if (typeof window.getUserLines === "function") {
        const dynLines = window.getUserLines(u.id);
        if (Array.isArray(dynLines) && dynLines.length > 0) matchLine = dynLines.some((l) => l && l.id === lineId);
      }
      if (!matchLine) {
        const uLines = Array.isArray(u.lineIds) && u.lineIds.length > 0 ? u.lineIds : (u.lineId ? [u.lineId] : []);
        matchLine = uLines.includes(lineId);
      }
      return isRep && isMySub && matchLine;
    });

    if (myReps.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="4" class="budget-empty-cell">
            ${Core.t("noRepsFound") || "No medical reps found assigned under your district for this product line."}
          </td>
        </tr>
      `;
      return;
    }

    const allServices = Core.StoreAdapter.getServices();
    tbody.innerHTML = myReps
      .map((rep) => {
        const curAlloc = (lineBudget.repAllocations && lineBudget.repAllocations[rep.id]) || 0;
        let repUtilized = 0;
        allServices.forEach((s) => {
          if (s.status === Core.REQUEST_STATUS.REJECTED || s.status === "rejected" || s.status === "cancelled") return;
          if (s.isShared && Array.isArray(s.shares)) {
            s.shares.forEach((sh) => {
              if (sh.lineId === lineId && sh.repId === rep.id && _shareMoneyState(s, sh) === "approved") {
                repUtilized += Core.getShareCost ? Core.getShareCost(s, sh) : Number(sh.shareAmount || 0);
              }
            });
          } else if (s.lineId === lineId && s.requesterId === rep.id && s.status === Core.REQUEST_STATUS.APPROVED) {
            repUtilized += Number(s.cost || 0);
          }
        });

        return `
          <tr>
            <td>
              <div class="budget-user-name">${Core.escapeHTML(Core.getUserDisplayName(rep.id))}</div>
              <small class="budget-user-email">${Core.escapeHTML(rep.email || "")}</small>
            </td>
            <td><span class="badge budget-code-badge">${Core.escapeHTML(rep.employeeCode || rep.id)}</span></td>
            <td>
              <input type="number" class="form-control dm-rep-alloc-input budget-alloc-input" data-repid="${Core.escapeHTML(rep.id)}" value="${Number(curAlloc) || 0}" min="0" step="500" oninput="ActivitiesModule.calculateDmAllocationPreview()" />
            </td>
            <td class="budget-sum-cell">${repUtilized.toLocaleString("en-US")} ${Core.t("currency") || "EGP"}</td>
          </tr>
        `;
      })
      .join("");
  }

  function calculateDmAllocationPreview() {
    const lineSelect = document.getElementById("serviceBudgetLineSelect") || document.getElementById("servicesLineFilter");
    const lineId = lineSelect?.value || (Core.getAllProductLines()[0] ? Core.getAllProductLines()[0].id : "");
    const budgets = Core.StoreAdapter.getBudgets();
    const lineBudget = budgets[lineId] || { totalBudget: 0, lmAllocations: {}, dmAllocations: {}, repAllocations: {} };
    const curUserId = Core._state.currentUser?.id;
    const curRole = Core.getNormalizedRole ? Core.getNormalizedRole(Core._state.currentUser) : (Core._state.currentUser?.role || "").toLowerCase();
    const isLm = curRole === Core.ROLES.LM || curRole === "lm" || curRole === "line_manager";
    const myDmAlloc = isLm
      ? ((lineBudget.lmAllocations && curUserId && Number(lineBudget.lmAllocations[curUserId])) || 0)
      : ((lineBudget.dmAllocations && curUserId && Number(lineBudget.dmAllocations[curUserId])) || 0);

    let distributed = 0;
    document.querySelectorAll(".dm-rep-alloc-input").forEach((inp) => {
      const val = parseFloat(inp.value);
      if (Number.isFinite(val) && val >= 0) distributed += val;
    });

    let existingSubDmsAlloc = 0;
    if (isLm) {
      const allUsers = Core.getAllUsers();
      const dmsUnderThisLm = allUsers.filter((u) => {
        const r = Core.getNormalizedRole ? Core.getNormalizedRole(u) : (u.role || "").toLowerCase();
        return (r === Core.ROLES.DM || r === "dm" || r === "district_manager") && curUserId && u.managerId === curUserId;
      }).map((d) => d.id);
      existingSubDmsAlloc = dmsUnderThisLm.reduce(
        (sum, dId) => sum + ((lineBudget.dmAllocations && Number(lineBudget.dmAllocations[dId])) || 0),
        0
      );
    }

    // Calculate DM direct committed (approved + pending) for this line
    let directDmCommitted = 0;
    const allServices = Core.StoreAdapter.getServices();
    allServices.forEach((s) => {
      if (s.status === Core.REQUEST_STATUS.REJECTED || s.status === "rejected" || s.status === "cancelled") return;
      if (s.isShared && Array.isArray(s.shares)) {
        s.shares.forEach((sh) => {
          if (sh.lineId === lineId && curUserId && (sh.repId === curUserId || (!sh.repId && !sh.dmId && (sh.lmId ? sh.lmId === curUserId : s.requesterId === curUserId)))) {
            const state = _shareMoneyState(s, sh);
            if (state === "approved" || state === "pending") {
              directDmCommitted += Core.getShareCost ? Core.getShareCost(s, sh) : Number(sh.shareAmount || 0);
            }
          }
        });
      } else if (s.lineId === lineId && curUserId && s.requesterId === curUserId) {
        if (s.status === Core.REQUEST_STATUS.APPROVED || (s.status && s.status.startsWith("pending"))) {
          directDmCommitted += Number(s.cost || 0);
        }
      }
    });

    const committed = distributed + existingSubDmsAlloc + directDmCommitted;
    const remaining = myDmAlloc - committed;
    const spentTitle = document.getElementById("srvMetricApprovedTitle");
    const spentEl = document.getElementById("srvMetricApproved");
    const remTitle = document.getElementById("srvMetricRemainingTitle");
    const remEl = document.getElementById("srvMetricRemaining");

    const curr = Core.t("currency") || "EGP";
    if (spentTitle) {
      spentTitle.textContent = isLm && existingSubDmsAlloc > 0
        ? `${Core.t("distributedToReps") || "Distributed"} (+DMs: ${existingSubDmsAlloc.toLocaleString("en-US")})`
        : (Core.t("distributedToReps") || "Distributed to Reps");
    }
    if (spentEl) spentEl.textContent = `${(distributed + existingSubDmsAlloc).toLocaleString("en-US")} ${curr}`;
    if (remTitle) remTitle.textContent = Core.t("unallocatedRemaining") || "Remaining Balance";
    if (remEl) {
      remEl.textContent = `${remaining.toLocaleString("en-US")} ${curr}`;
      remEl.style.color = remaining < 0 ? "var(--danger)" : "var(--success)";
    }
  }

  function saveDmRepAllocations() {
    Core._state.currentUser = Core.getAuthUser();
    if (!Core.isActionAuthorized("allocate_rep_budget", null, Core._state.currentUser)) {
      Core.safeShowToast(Core.t("unauthorizedRepBudgetAction") || "You are not authorized to edit representative allocations.", "danger");
      return;
    }
    const lineSelect = document.getElementById("serviceBudgetLineSelect") || document.getElementById("servicesLineFilter");
    const rawLineId = lineSelect?.value;
    const allLines = Core.getAllProductLines();
    const validLine = allLines.find((l) => l.id === rawLineId);
    if (!rawLineId || rawLineId === "all" || !validLine) {
      Core.safeShowToast(Core.t("selectValidLineWarning") || "Please select a specific valid product line.", "warning");
      return;
    }
    if (!_isAuthorizedForLine(rawLineId)) {
      Core.safeShowToast(Core.t("unauthorizedLineAction") || "You are not authorized for this product line.", "danger");
      return;
    }
    const lineId = rawLineId;

    const budgets = JSON.parse(JSON.stringify(Core.StoreAdapter.getBudgets() || {}));
    if (!budgets[lineId]) budgets[lineId] = { totalBudget: 0, lmAllocations: {}, dmAllocations: {}, repAllocations: {}, auditLog: [] };
    if (!budgets[lineId].repAllocations) budgets[lineId].repAllocations = {};
    if (!Array.isArray(budgets[lineId].auditLog)) budgets[lineId].auditLog = [];

    const allUsers = Core.getAllUsers();
    let myRepIds = [];
    const curRole = _getCurRole();
    if (curRole === Core.ROLES.DM) {
      myRepIds = allUsers.filter((u) => u.managerId === Core._state.currentUser?.id || u.dmId === Core._state.currentUser?.id).map((u) => u.id);
    } else if (curRole === Core.ROLES.LM) {
      const myDms = allUsers.filter((u) => (Core.getNormalizedRole ? Core.getNormalizedRole(u) === Core.ROLES.DM : (u.role === Core.ROLES.DM || u.role === "dm")) && u.managerId === Core._state.currentUser.id).map(d => d.id);
      myRepIds = allUsers.filter((u) => {
        const r = Core.getNormalizedRole ? Core.getNormalizedRole(u) : u.role;
        return (r === Core.ROLES.REP || r === Core.ROLES.REP_ALT) && (u.managerId === Core._state.currentUser.id || myDms.includes(u.managerId) || myDms.includes(u.dmId));
      }).map(r => r.id);
    } else if (curRole === Core.ROLES.BU || _isGlobalBudgetRole(curRole)) {
      myRepIds = allUsers.filter((u) => {
        const r = Core.getNormalizedRole ? Core.getNormalizedRole(u) : u.role;
        return r === Core.ROLES.REP || r === Core.ROLES.REP_ALT;
      }).map(r => r.id);
    }

    const round2 = (v) => (Core.roundCurrency ? Core.roundCurrency(v) : Math.round((Number(v) || 0) * 100) / 100);
    const getShareAmt = (s, sh) => (Core.getShareCost ? Core.getShareCost(s, sh) : Number(sh.shareAmount || 0));
    const isShareRejected = (sh) => {
      const st = String(sh && sh.status || "").toLowerCase();
      return st === Core.REQUEST_STATUS.REJECTED || st === "rejected" || st === "cancelled";
    };
    const isPendingSt = (st) => String(st || "").toLowerCase().startsWith("pending");

    const isRepOnLine = (u) => {
      if (typeof window.getUserLines === "function") {
        const dynLines = window.getUserLines(u.id);
        if (Array.isArray(dynLines) && dynLines.length > 0) return dynLines.some((l) => l && l.id === lineId);
      }
      return u.lineId === lineId || (Array.isArray(u.lineIds) && u.lineIds.includes(lineId));
    };
    const validRepIds = new Set(allUsers.filter((u) => {
      const r = Core.getNormalizedRole ? Core.getNormalizedRole(u) : String(u.role || "").toLowerCase();
      return (r === Core.ROLES.REP || r === Core.ROLES.REP_ALT) && isRepOnLine(u);
    }).map((u) => u.id));
    let totalAlloc = 0;
    const tempAlloc = {};
    let hasInvalidRepNumber = false;
    document.querySelectorAll(".dm-rep-alloc-input").forEach((inp) => {
      const repId = inp.dataset.repid;
      if (repId && validRepIds.has(repId) && (myRepIds.includes(repId) || _isGlobalBudgetRole(curRole))) {
        const val = parseFloat(inp.value);
        if (!Number.isFinite(val) || val < 0) {
          hasInvalidRepNumber = true;
          return;
        }
        const roundedVal = round2(val);
        tempAlloc[repId] = roundedVal;
        totalAlloc = round2(totalAlloc + roundedVal);
      }
    });

    if (hasInvalidRepNumber) {
      Core.safeShowToast(Core.t("invalidNumber") || "Please enter valid positive numbers for all allocations.", "warning");
      return;
    }

    // Hierarchical ceiling check: Group proposed rep allocations by their respective DM (managerId || dmId)
    const allocByDm = {};
    let unmanagedRepSum = 0;
    for (const [repId, val] of Object.entries(tempAlloc)) {
      const repObj = allUsers.find((u) => u.id === repId);
      const dmId = repObj ? (repObj.managerId || repObj.dmId) : null;
      if (dmId) {
        allocByDm[dmId] = round2((allocByDm[dmId] || 0) + val);
      } else {
        unmanagedRepSum = round2(unmanagedRepSum + val);
      }
    }

    const allServices = Core.StoreAdapter.getServices();
    for (const [dmId, repSum] of Object.entries(allocByDm)) {
      const mgrObj = allUsers.find((u) => u.id === dmId);
      const mgrRole = Core.getNormalizedRole ? Core.getNormalizedRole(mgrObj) : (mgrObj?.role || "").toLowerCase();
      const isMgrLm = mgrRole === Core.ROLES.LM || mgrRole === "lm" || mgrRole === "line_manager";
      const isMgrBu = mgrRole === Core.ROLES.BU || mgrRole === "bu" || mgrRole === "business_unit";
      const isMgrAdmin = _isGlobalBudgetRole(mgrRole) || mgrRole === "administrator";

      let dmAlloc = 0;
      let existingSubDmsAlloc = 0;
      if (isMgrLm) {
        dmAlloc = round2((budgets[lineId].lmAllocations && Number(budgets[lineId].lmAllocations[dmId])) || 0);
        const dmsUnderThisLm = allUsers.filter((u) => {
          const r = Core.getNormalizedRole ? Core.getNormalizedRole(u) : (u.role || "").toLowerCase();
          return (r === Core.ROLES.DM || r === "dm" || r === "district_manager") && u.managerId === dmId;
        }).map((d) => d.id);
        existingSubDmsAlloc = round2(dmsUnderThisLm.reduce(
          (sum, dId) => sum + ((budgets[lineId].dmAllocations && Number(budgets[lineId].dmAllocations[dId])) || 0),
          0
        ));
      } else if (isMgrBu) {
        const lmSum = round2(Object.values(budgets[lineId].lmAllocations || {}).reduce((sum, v) => sum + Number(v || 0), 0));
        const dmDirectUnderBu = allUsers.filter((u) => {
          const r = Core.getNormalizedRole ? Core.getNormalizedRole(u) : (u.role || "").toLowerCase();
          return (r === Core.ROLES.DM || r === "dm" || r === "district_manager") && (!u.managerId || u.managerId === dmId);
        }).map((d) => d.id);
        const dmSum = round2(dmDirectUnderBu.reduce((sum, dId) => sum + Number((budgets[lineId].dmAllocations && budgets[lineId].dmAllocations[dId]) || 0), 0));
        dmAlloc = round2(Math.max(0, Number(budgets[lineId].totalBudget || 0) - lmSum - dmSum));
      } else if (isMgrAdmin) {
        dmAlloc = round2(Number(budgets[lineId].totalBudget || 0));
      } else {
        dmAlloc = round2((budgets[lineId].dmAllocations && Number(budgets[lineId].dmAllocations[dmId])) || 0);
      }

      let directDmCommitted = 0;
      allServices.forEach((s) => {
        if (s.status === Core.REQUEST_STATUS.REJECTED || s.status === "rejected" || s.status === "cancelled") return;
        if (s.isShared && Array.isArray(s.shares)) {
          s.shares.forEach((sh) => {
            if (sh.lineId === lineId && (sh.repId === dmId || (!sh.repId && (sh.dmId ? sh.dmId === dmId : s.requesterId === dmId)))) {
              const state = _shareMoneyState(s, sh);
              if (state === "approved" || state === "pending") {
                directDmCommitted = round2(directDmCommitted + getShareAmt(s, sh));
              }
            }
          });
        } else if (s.lineId === lineId && s.requesterId === dmId) {
          if (s.status === Core.REQUEST_STATUS.APPROVED || isPendingSt(s.status)) {
            directDmCommitted = round2(directDmCommitted + Number(s.cost || 0));
          }
        }
      });

      if (round2(repSum + existingSubDmsAlloc + directDmCommitted) > dmAlloc) {
        const mgrLabel = isMgrBu ? "Business Unit" : (isMgrLm ? "Line Manager" : "District Manager");
        Core.safeShowToast(
          (Core.t("budgetOverAllocated") || "Total allocated to reps plus manager commitments exceeds territory budget.") +
          ` (${mgrLabel} ${Core.getUserDisplayName(dmId)}: reps ${repSum.toLocaleString("en-US")}${existingSubDmsAlloc ? " + DMs " + existingSubDmsAlloc.toLocaleString("en-US") : ""} + direct ${directDmCommitted.toLocaleString("en-US")} / ${dmAlloc.toLocaleString("en-US")} ${Core.t("currency") || "EGP"})`,
          "danger"
        );
        return; // Hard constraint: do not save!
      }
    }

    // Ceiling check for reps without an assigned manager (dmId === null) against unallocated line budget
    if (unmanagedRepSum > 0) {
      const lineTotal = round2(Number(budgets[lineId].totalBudget || 0));
      const lmTotal = round2(Object.values(budgets[lineId].lmAllocations || {}).reduce((sum, v) => sum + Number(v || 0), 0));
      const directDmTotal = round2(Object.entries(budgets[lineId].dmAllocations || {}).reduce((sum, [dmId, v]) => {
        const dmUser = allUsers.find((u) => u.id === dmId);
        const dmMgr = dmUser ? allUsers.find((u) => u.id === dmUser.managerId) : null;
        const dmMgrRole = dmMgr ? (Core.getNormalizedRole ? Core.getNormalizedRole(dmMgr) : String(dmMgr.role || "").toLowerCase()) : "";
        return (dmMgrRole === Core.ROLES.LM && Object.prototype.hasOwnProperty.call(budgets[lineId].lmAllocations || {}, dmMgr.id))
          ? sum
          : round2(sum + Number(v || 0));
      }, 0));
      const availableForUnmanaged = round2(Math.max(0, lineTotal - lmTotal - directDmTotal));
      if (unmanagedRepSum > availableForUnmanaged) {
        Core.safeShowToast(
          (Core.t("budgetOverAllocated") || "Total allocated to reps without an assigned manager exceeds available unallocated line budget.") +
          ` (${unmanagedRepSum.toLocaleString("en-US")} / ${availableForUnmanaged.toLocaleString("en-US")} ${Core.t("currency") || "EGP"})`,
          "danger"
        );
        return;
      }
    }

    // Sub-budget protection: Cannot reduce Rep budget below what they already utilized
    for (const [repId, val] of Object.entries(tempAlloc)) {
      let repUtilized = 0;
      let repPending = 0;
      allServices.forEach((s) => {
        if (s.status === Core.REQUEST_STATUS.REJECTED || s.status === "rejected" || s.status === "cancelled") return;
        if (s.isShared && Array.isArray(s.shares)) {
          s.shares.forEach((sh) => {
            if (sh.lineId === lineId && sh.repId === repId) {
              const state = _shareMoneyState(s, sh);
              if (state === "approved") {
                repUtilized = round2(repUtilized + getShareAmt(s, sh));
              } else if (state === "pending") {
                repPending = round2(repPending + getShareAmt(s, sh));
              }
            }
          });
        } else if (s.lineId === lineId && s.requesterId === repId) {
          if (s.status === Core.REQUEST_STATUS.APPROVED) {
            repUtilized = round2(repUtilized + Number(s.cost || 0));
          } else if (isPendingSt(s.status)) {
            repPending = round2(repPending + Number(s.cost || 0));
          }
        }
      });

      const repFloor = round2(repUtilized + repPending);
      if (val < repFloor) {
        Core.safeShowToast(
          (Core.t("cannotReduceBelowUtilized") || "Cannot reduce allocation below already spent/utilized amount.") +
          ` (${Core.getUserDisplayName(repId)}: required min ${repFloor.toLocaleString("en-US")} ${Core.t("currency") || "EGP"}, proposed ${val.toLocaleString("en-US")})`,
          "danger"
        );
        return;
      }
    }

    const pendingRepNotifs = [];
    for (const [repId, val] of Object.entries(tempAlloc)) {
      const oldVal = Number(budgets[lineId].repAllocations[repId] || 0);
      if (oldVal !== val) {
        budgets[lineId].auditLog.push({
          timestamp: new Date().toISOString(),
          actorId: Core._state.currentUser.id,
          targetId: repId,
          targetType: "rep",
          oldValue: oldVal,
          newValue: val,
          lineId: lineId
        });
        pendingRepNotifs.push({
          userId: repId,
          type: "budget_update",
          title: "Medical Representative Budget Updated",
          message: `Your budget for line ${Core.getLineName ? Core.getLineName(lineId) : lineId} was updated from ${oldVal.toLocaleString("en-US")} to ${val.toLocaleString("en-US")} ${Core.t("currency") || "EGP"}.`,
          link: "activities.html#services",
          icon: "💰",
          badgeClass: "bg-info",
          actorName: Core.getUserDisplayName(Core._state.currentUser.id),
          action: "updated"
        });
      }
    }

    // Prune orphaned rep allocations no longer assigned to this line (when zero utilized/pending)
    Object.keys(budgets[lineId].repAllocations).forEach((existingRepId) => {
      if (Object.prototype.hasOwnProperty.call(tempAlloc, existingRepId)) return;
      const u = allUsers.find((usr) => usr.id === existingRepId);
      const uRole = u ? (Core.getNormalizedRole ? Core.getNormalizedRole(u) : String(u.role || "").toLowerCase()) : "";
      const uInLine = u && ((typeof window.getUserLines === "function" && (window.getUserLines(u.id) || []).some((l) => l.id === lineId)) || u.lineId === lineId || (Array.isArray(u.lineIds) && u.lineIds.includes(lineId)));
      const stillInLine = Boolean(u && (uRole === Core.ROLES.REP || uRole === Core.ROLES.REP_ALT) && uInLine);
      if (!stillInLine) {
        const hasSpend = allServices.some((s) => {
          if (s.status === Core.REQUEST_STATUS.REJECTED || s.status === "rejected" || s.status === "cancelled") return false;
          if (s.isShared && Array.isArray(s.shares)) {
            return s.shares.some((sh) => _shareMoneyState(s, sh) !== "excluded" && sh.lineId === lineId && sh.repId === existingRepId);
          }
          return s.lineId === lineId && s.requesterId === existingRepId;
        });
        if (!hasSpend) delete budgets[lineId].repAllocations[existingRepId];
      }
    });

    Object.assign(budgets[lineId].repAllocations, tempAlloc);
    const savedRep = Core.StoreAdapter.saveBudgets(budgets);
    if (!savedRep) {
      Core.safeShowToast(Core.t("saveFailed") || "Failed to save rep allocations.", "danger");
      return;
    }
    pendingRepNotifs.forEach((n) => Core.dispatchWorkflowNotification(n));
    Core.safeShowToast(Core.t("savedRepBudgetMessage") || "Rep allocations saved successfully.", "success");
    if (window.ActivitiesServices && window.ActivitiesServices.renderServicesTab) {
      window.ActivitiesServices.renderServicesTab();
    }
  }

  function saveDmAllocations() {
    Core._state.currentUser = Core.getAuthUser();
    if ((Core.getNormalizedRole ? Core.getNormalizedRole(Core._state.currentUser) : Core._state.currentUser?.role) === Core.ROLES.DM) {
      Core.safeShowToast(Core.t("unauthorizedDmBudgetAction") || "You are not authorized to edit district manager allocations.", "danger");
      return;
    }
    if (!Core.isActionAuthorized("allocate_dm_budget", null, Core._state.currentUser)) {
      Core.safeShowToast(Core.t("unauthorizedDmBudgetAction") || "You are not authorized to edit district manager allocations.", "danger");
      return;
    }
    const lineSelect = document.getElementById("serviceBudgetLineSelect") || document.getElementById("servicesLineFilter");
    const rawLineId = lineSelect?.value;
    const allLines = Core.getAllProductLines();
    const validLine = allLines.find((l) => l.id === rawLineId);
    if (!rawLineId || rawLineId === "all" || !validLine) {
      Core.safeShowToast(Core.t("selectValidLineWarning") || "Please select a specific valid product line.", "warning");
      return;
    }
    if (!_isAuthorizedForLine(rawLineId)) {
      Core.safeShowToast(Core.t("unauthorizedLineAction") || "You are not authorized for this product line.", "danger");
      return;
    }
    const lineId = rawLineId;

    const budgets = JSON.parse(JSON.stringify(Core.StoreAdapter.getBudgets() || {}));
    if (!budgets[lineId]) budgets[lineId] = { totalBudget: 0, lmAllocations: {}, dmAllocations: {}, repAllocations: {}, auditLog: [] };
    if (!budgets[lineId].dmAllocations) budgets[lineId].dmAllocations = {};
    if (!Array.isArray(budgets[lineId].auditLog)) budgets[lineId].auditLog = [];

    const allUsers = Core.getAllUsers();
    const allServices = Core.StoreAdapter.getServices();
    const allowedDms = Core.getDmsUnderLmForLine(Core._state.currentUser.id, lineId).map((d) => d.id);

    const round2 = (v) => (Core.roundCurrency ? Core.roundCurrency(v) : Math.round((Number(v) || 0) * 100) / 100);
    const getShareAmt = (s, sh) => (Core.getShareCost ? Core.getShareCost(s, sh) : Number(sh.shareAmount || 0));
    const isShareRejected = (sh) => {
      const st = String(sh && sh.status || "").toLowerCase();
      return st === Core.REQUEST_STATUS.REJECTED || st === "rejected" || st === "cancelled";
    };
    const isPendingSt = (st) => String(st || "").toLowerCase().startsWith("pending");

    const isDmOnLine = (u) => {
      if (typeof window.getUserLines === "function") {
        const dynLines = window.getUserLines(u.id);
        if (Array.isArray(dynLines) && dynLines.length > 0) return dynLines.some((l) => l && l.id === lineId);
      }
      return u.lineId === lineId || (Array.isArray(u.lineIds) && u.lineIds.includes(lineId));
    };
    const validDmIds = new Set(allUsers.filter((u) => {
      const r = Core.getNormalizedRole ? Core.getNormalizedRole(u) : String(u.role || "").toLowerCase();
      return r === Core.ROLES.DM && isDmOnLine(u);
    }).map((u) => u.id));
    const curUserRole = _getCurRole();
    let totalAlloc = 0;
    const tempAlloc = {};
    let hasInvalidDmNumber = false;
    document.querySelectorAll(".lm-dm-alloc-input").forEach((inp) => {
      const dmId = inp.dataset.dmid;
      if (dmId && validDmIds.has(dmId) && (allowedDms.includes(dmId) || _isGlobalBudgetRole(curUserRole) || curUserRole === Core.ROLES.BU)) {
        const val = parseFloat(inp.value);
        if (!Number.isFinite(val) || val < 0) {
          hasInvalidDmNumber = true;
          return;
        }
        const roundedVal = round2(val);
        tempAlloc[dmId] = roundedVal;
        totalAlloc = round2(totalAlloc + roundedVal);
      }
    });

    if (hasInvalidDmNumber) {
      Core.safeShowToast(Core.t("invalidNumber") || "Please enter valid positive numbers for all allocations.", "warning");
      return;
    }

    const myLmAlloc = round2((budgets[lineId].lmAllocations && Number(budgets[lineId].lmAllocations[Core._state.currentUser.id])) || 0);
    if (curUserRole === Core.ROLES.LM) {
      let directLmCommitted = 0;
      allServices.forEach((s) => {
        if (s.status === Core.REQUEST_STATUS.REJECTED || s.status === "rejected" || s.status === "cancelled") return;
        if (s.isShared && Array.isArray(s.shares)) {
          s.shares.forEach((sh) => {
            const curLmId = Core._state.currentUser?.id;
            if (sh.lineId === lineId && curLmId && (sh.repId === curLmId || (!sh.repId && !sh.dmId && (sh.lmId ? sh.lmId === curLmId : s.requesterId === curLmId)))) {
              const state = _shareMoneyState(s, sh);
              if (state === "approved" || state === "pending") {
                directLmCommitted = round2(directLmCommitted + getShareAmt(s, sh));
              }
            }
          });
        } else if (s.lineId === lineId && s.requesterId === Core._state.currentUser.id) {
          if (s.status === Core.REQUEST_STATUS.APPROVED || isPendingSt(s.status)) {
            directLmCommitted = round2(directLmCommitted + Number(s.cost || 0));
          }
        }
      });

      const directRepsUnderLm = allUsers.filter((u) => {
        const r = Core.getNormalizedRole ? Core.getNormalizedRole(u) : (u.role || "").toLowerCase();
        const dynLines = typeof window.getUserLines === "function" ? window.getUserLines(u.id) : null;
        const inLine = (Array.isArray(dynLines) && dynLines.length > 0)
          ? dynLines.some((l) => l && l.id === lineId)
          : (u.lineId === lineId || (Array.isArray(u.lineIds) && u.lineIds.includes(lineId)));
        return (r === Core.ROLES.REP || r === Core.ROLES.REP_ALT) && u.managerId === Core._state.currentUser.id && inLine;
      }).map((r) => r.id);
      const existingDirectRepsAlloc = round2(directRepsUnderLm.reduce(
        (sum, repId) => sum + ((budgets[lineId].repAllocations && Number(budgets[lineId].repAllocations[repId])) || 0),
        0
      ));

      if (round2(totalAlloc + existingDirectRepsAlloc + directLmCommitted) > myLmAlloc) {
        Core.safeShowToast(
          (Core.t("budgetOverAllocated") || "Total allocated to district managers plus direct reps and commitments exceeds your available line budget.") +
          ` (DMs ${totalAlloc.toLocaleString("en-US")}${existingDirectRepsAlloc ? " + direct reps " + existingDirectRepsAlloc.toLocaleString("en-US") : ""} + direct ${directLmCommitted.toLocaleString("en-US")} / ${myLmAlloc.toLocaleString("en-US")} ${Core.t("currency") || "EGP"})`,
          "danger"
        );
        return; // Hard constraint: do not save!
      }
    } else if (curUserRole === Core.ROLES.BU || curUserRole === "bu" || curUserRole === "business_unit") {
      const lineTotal = round2(budgets[lineId].totalBudget || 0);
      if (totalAlloc > lineTotal) {
        Core.safeShowToast(
          (Core.t("budgetOverAllocated") || "Total allocated to district managers exceeds your available line budget.") +
          ` (${totalAlloc.toLocaleString("en-US")} / ${lineTotal.toLocaleString("en-US")} ${Core.t("currency") || "EGP"})`,
          "danger"
        );
        return;
      }
      // Also validate against each LM's explicit allocation cap (including 0 EGP cap)
      const lmTotals = {};
      for (const [dmId, val] of Object.entries(tempAlloc)) {
        const dmUser = allUsers.find((u) => u.id === dmId);
        const lmId = dmUser && dmUser.managerId;
        if (lmId && budgets[lineId].lmAllocations && Object.prototype.hasOwnProperty.call(budgets[lineId].lmAllocations, lmId)) {
          lmTotals[lmId] = round2((lmTotals[lmId] || 0) + val);
        }
      }
      for (const [lmId, lmSum] of Object.entries(lmTotals)) {
        const lmCap = round2(Number(budgets[lineId].lmAllocations[lmId]) || 0);
        if (lmSum > lmCap) {
          Core.safeShowToast(
            (Core.t("budgetOverAllocated") || "Total allocated to district managers exceeds LM budget.") +
            ` (${Core.getUserDisplayName(lmId)}: ${lmSum.toLocaleString("en-US")} / ${lmCap.toLocaleString("en-US")} ${Core.t("currency") || "EGP"})`,
            "danger"
          );
          return;
        }
      }
    }

    // Sub-budget protection: Cannot reduce DM budget below what they already allocated to Reps OR what DM utilized
    for (const [dmId, val] of Object.entries(tempAlloc)) {
      const repsUnderDm = allUsers.filter((u) => (u.managerId === dmId || u.dmId === dmId) && (Core.getNormalizedRole ? Core.getNormalizedRole(u) === Core.ROLES.REP : (u.role === Core.ROLES.REP || u.role === Core.ROLES.REP_ALT)));
      const repsUnderDmIds = new Set(repsUnderDm.map((u) => u.id));
      const existingRepSum = round2(repsUnderDm.reduce(
        (sum, r) => sum + ((budgets[lineId].repAllocations && Number(budgets[lineId].repAllocations[r.id])) || 0),
        0
      ));
      let dmDirectSpend = 0;
      let dmSubSpend = 0;
      allServices.forEach((s) => {
        if (s.status === Core.REQUEST_STATUS.REJECTED || s.status === "rejected" || s.status === "cancelled") return;
        if (s.isShared && Array.isArray(s.shares)) {
          s.shares.forEach((sh) => {
            if (sh.lineId !== lineId) return;
            const state = _shareMoneyState(s, sh);
            if (state !== "approved" && state !== "pending") return;
            const amt = getShareAmt(s, sh);
            const isDirectDm = sh.repId === dmId || (!sh.repId && (sh.dmId ? sh.dmId === dmId : s.requesterId === dmId));
            const isSubRep = sh.repId && repsUnderDmIds.has(sh.repId);
            if (isDirectDm) dmDirectSpend = round2(dmDirectSpend + amt);
            else if (isSubRep) dmSubSpend = round2(dmSubSpend + amt);
          });
        } else if (s.lineId === lineId) {
          const committed = s.status === Core.REQUEST_STATUS.APPROVED || isPendingSt(s.status);
          if (!committed) return;
          if (s.requesterId === dmId) dmDirectSpend = round2(dmDirectSpend + Number(s.cost || 0));
          else if (repsUnderDmIds.has(s.requesterId)) dmSubSpend = round2(dmSubSpend + Number(s.cost || 0));
        }
      });

      const dmFloor = round2(dmDirectSpend + Math.max(existingRepSum, dmSubSpend));
      if (val < dmFloor) {
        Core.safeShowToast(
          (Core.t("cannotReduceBelowUtilized") || "Cannot reduce allocation below already spent/utilized amount.") +
          ` (${Core.getUserDisplayName(dmId)}: required min ${dmFloor.toLocaleString("en-US")} ${Core.t("currency") || "EGP"}, proposed ${val.toLocaleString("en-US")})`,
          "danger"
        );
        return;
      }
    }

    const pendingDmNotifs = [];
    for (const [dmId, val] of Object.entries(tempAlloc)) {
      const oldVal = Number(budgets[lineId].dmAllocations[dmId] || 0);
      if (oldVal !== val) {
        budgets[lineId].auditLog.push({
          timestamp: new Date().toISOString(),
          actorId: Core._state.currentUser.id,
          targetId: dmId,
          targetType: "dm",
          oldValue: oldVal,
          newValue: val,
          lineId: lineId
        });
        pendingDmNotifs.push({
          userId: dmId,
          type: "budget_update",
          title: "District Manager Budget Updated",
          message: `Your budget for line ${Core.getLineName ? Core.getLineName(lineId) : lineId} was updated from ${oldVal.toLocaleString("en-US")} to ${val.toLocaleString("en-US")} ${Core.t("currency") || "EGP"}.`,
          link: "activities.html#services",
          icon: "💰",
          badgeClass: "bg-info",
          actorName: Core.getUserDisplayName(Core._state.currentUser.id),
          action: "updated"
        });
      }
    }

    // Prune orphaned DM allocations no longer assigned as DM on this line (when zero utilized/pending)
    Object.keys(budgets[lineId].dmAllocations).forEach((existingDmId) => {
      if (Object.prototype.hasOwnProperty.call(tempAlloc, existingDmId)) return;
      const u = allUsers.find((usr) => usr.id === existingDmId);
      const uRole = u ? (Core.getNormalizedRole ? Core.getNormalizedRole(u) : String(u.role || "").toLowerCase()) : "";
      const uInLine = u && ((typeof window.getUserLines === "function" && (window.getUserLines(u.id) || []).some((l) => l.id === lineId)) || u.lineId === lineId || (Array.isArray(u.lineIds) && u.lineIds.includes(lineId)));
      const stillInLine = Boolean(u && uRole === Core.ROLES.DM && uInLine);
      if (!stillInLine) {
        const hasSpend = allServices.some((s) => {
          if (s.status === Core.REQUEST_STATUS.REJECTED || s.status === "rejected" || s.status === "cancelled") return false;
          if (s.isShared && Array.isArray(s.shares)) {
            return s.shares.some((sh) => _shareMoneyState(s, sh) !== "excluded" && sh.lineId === lineId && (sh.dmId === existingDmId || sh.repId === existingDmId));
          }
          return s.lineId === lineId && s.requesterId === existingDmId;
        });
        if (!hasSpend) delete budgets[lineId].dmAllocations[existingDmId];
      }
    });

    Object.assign(budgets[lineId].dmAllocations, tempAlloc);
    const savedDm = Core.StoreAdapter.saveBudgets(budgets);
    if (!savedDm) {
      Core.safeShowToast(Core.t("saveFailed") || "Failed to save district manager allocations.", "danger");
      return;
    }
    pendingDmNotifs.forEach((n) => Core.dispatchWorkflowNotification(n));
    Core.safeShowToast(Core.t("savedDmBudgetMessage") || "District manager allocations saved successfully.", "success");
    if (window.ActivitiesServices && window.ActivitiesServices.renderServicesTab) {
      window.ActivitiesServices.renderServicesTab();
    }
  }

  function onServiceBudgetLineChange() {
    Core._state.currentUser = Core.getAuthUser();
    if (window.ActivitiesServices && window.ActivitiesServices.renderServicesTab) {
      window.ActivitiesServices.renderServicesTab();
    }
  }

  window.ActivitiesBudget = {
    renderBudgetTab,
    calculateBuBudgetSummary,
    saveBuBudgetAllocations,
    openLmDetailModal,
    closeLmDetailModal,
    onBuLineChange,
    renderLmDistributionSection,
    calculateLmAllocationPreview,
    saveDmAllocations,
    renderDmDistributionSection,
    calculateDmAllocationPreview,
    saveDmRepAllocations,
    onServiceBudgetLineChange,
  };
})(window);