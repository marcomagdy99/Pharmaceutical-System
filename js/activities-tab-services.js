/**
 * @file activities-tab-services.js
 * @description Tab 3: Doctor & Hospital Services, Dynamic Multi-Line & Intra-Line Shared Services Engine
 */

(function (window) {
  "use strict";
  const Core = window.ActivitiesCore;
  if (!Core) return;

  function populateServiceFilters() {
    Core._state.currentUser = Core.getAuthUser();
    const user = Core._state.currentUser;

    // 1. Line select in budget strip
    const currentUserId = user?.id || "";
    const lineSelect = document.getElementById("serviceBudgetLineSelect");
    if (lineSelect && (lineSelect.children.length === 0 || lineSelect.dataset.lastUser !== currentUserId)) {
      const assignedLines = Core.getUserAssignedLines(user);
      if (assignedLines.length > 0) {
        lineSelect.innerHTML = assignedLines.map((l) => `<option value="${Core.escapeHTML(l.id)}">${Core.escapeHTML(l.name)}</option>`).join("");
        lineSelect.value = assignedLines[0].id;
      } else {
        lineSelect.innerHTML = "";
      }
      lineSelect.dataset.lastUser = currentUserId;
    }

    // 2. Employee filter in table controls
    const empSelect = document.getElementById("serviceFilterEmployee");
    if (empSelect) {
      const role = Core.getNormalizedRole ? Core.getNormalizedRole(user) : (user?.role || "").toLowerCase();
      if (role === Core.ROLES.REP || role === Core.ROLES.REP_ALT) {
        empSelect.style.display = "none";
      } else {
        empSelect.style.display = "inline-block";
        const selectedLine = lineSelect?.value || "all";
        const subs = Core.getSubordinatesForUser(user, selectedLine);
        const curVal = empSelect.value;
        empSelect.innerHTML = `
          <option value="all">${Core.t("allEmployees")}</option>
          <option value="${Core.escapeHTML(user?.id || "")}">${Core.t("myRequestsOnly")}</option>
          ${subs
            .map(
              (s) =>
                `<option value="${Core.escapeHTML(s.id)}">${Core.escapeHTML(Core.getUserDisplayName(s.id))} (${Core.escapeHTML(
                  Core.getUserRoleLabel(s.role)
                )})</option>`
            )
            .join("")}
        `;
        if (curVal && Array.from(empSelect.options).some((opt) => opt.value === curVal)) {
          empSelect.value = curVal;
        } else {
          empSelect.value = "all";
        }
      }
    }
  }

  function renderServicesTab() {
    populateServiceFilters();
    filterServices();
    renderServicesBudgetStrip();
  }

  function getBudgetMetricsForUser(arg1, arg2) {
    const lineId = typeof arg1 === "string" ? arg1 : (typeof arg2 === "string" ? arg2 : "");
    const user = (arg1 && typeof arg1 === "object") ? arg1 : (arg2 && typeof arg2 === "object" ? arg2 : Core._state.currentUser);
    if (!user) return { allocated: 0, distributed: 0, utilized: 0, pending: 0, remaining: 0 };
    const budgets = Core.StoreAdapter.getBudgets();
    const lineBudget = budgets[lineId] || { totalBudget: 0, lmAllocations: {}, dmAllocations: {}, repAllocations: {} };
    const allServices = Core.StoreAdapter.getServices();

    let allocated = 0;
    let distributed = 0;
    let utilized = 0;
    let pending = 0;
    let remaining = 0;

    function getLineSharesList(s) {
      if (s.status === Core.REQUEST_STATUS.REJECTED || s.status === "rejected" || s.status === "cancelled") {
        return [];
      }
      if (s.isShared && Array.isArray(s.shares) && s.shares.length > 0) {
        return s.shares
          .filter((sh) => {
            if (!sh || sh.lineId !== lineId) return false;
            const state = Core.getShareMoneyState ? Core.getShareMoneyState(s, sh) : (() => {
              const st = String(sh.status || "").toLowerCase();
              return (st === "rejected" || st === "cancelled") ? "excluded" : ((st === "approved" || st === "accepted") ? "approved" : "pending");
            })();
            return state !== "excluded";
          })
          .map((sh) => {
            const state = Core.getShareMoneyState ? Core.getShareMoneyState(s, sh) : ((sh.status === "approved" || sh.status === "accepted") ? "approved" : "pending");
            return {
              cost: Core.getShareCost ? Core.getShareCost(s, sh) : Number(sh.shareAmount || 0),
              status: state === "approved" ? Core.REQUEST_STATUS.APPROVED : "pending_shared",
              repId: sh.repId || null,
              dmId: sh.dmId || null,
              lmId: sh.lmId || null
            };
          });
      }
      if (s.lineId === lineId) {
        return [{
          cost: Number(s.cost || 0),
          status: s.status,
          repId: s.requesterId,
          dmId: null,
          lmId: null
        }];
      }
      return [];
    }

    const role = Core.getNormalizedRole ? Core.getNormalizedRole(user) : ((user && user.role) ? user.role.toLowerCase() : "");

    if (role === Core.ROLES.LM) {
      allocated = (lineBudget.lmAllocations && Number(lineBudget.lmAllocations[user.id])) || 0;
      const dms = Core.getDmsUnderLmForLine(user.id, lineId);
      const dmIds = new Set(dms.map(d => d.id));
      distributed = dms.reduce((sum, dm) => sum + ((lineBudget.dmAllocations && Number(lineBudget.dmAllocations[dm.id])) || 0), 0);

      const allUsers = Core.getAllUsers();
      const inLine = (u) => {
        if (!u) return false;
        if (typeof window.getUserLines === "function") {
          const uLines = window.getUserLines(u.id);
          if (Array.isArray(uLines) && uLines.length > 0) return uLines.some((l) => l && l.id === lineId);
        }
        return u.lineId === lineId || (Array.isArray(u.lineIds) && u.lineIds.includes(lineId));
      };
      const directRepsUnderLm = allUsers.filter(u => {
        const r = Core.getNormalizedRole ? Core.getNormalizedRole(u) : (u.role || "").toLowerCase();
        return (r === Core.ROLES.REP || r === Core.ROLES.REP_ALT) && u.managerId === user.id && inLine(u);
      });
      const directRepsAlloc = directRepsUnderLm.reduce((sum, rep) => sum + ((lineBudget.repAllocations && Number(lineBudget.repAllocations[rep.id])) || 0), 0);
      distributed += directRepsAlloc;

      // Flexible Single-LM vs Multi-LM team scoping:
      // In single LM lines, myTeamUserIds covers the entire line team.
      // In multi LM lines, myTeamUserIds isolates this LM's team from other LMs on the same line.
      const myReps = allUsers.filter((u) => {
        const r = Core.getNormalizedRole ? Core.getNormalizedRole(u) : (u.role || "").toLowerCase();
        return (r === Core.ROLES.REP || r === Core.ROLES.REP_ALT) && (
          (u.managerId === user.id && inLine(u)) ||
          dmIds.has(u.managerId) ||
          dmIds.has(u.dmId)
        );
      });
      const myTeamUserIds = new Set([user.id, ...dmIds, ...myReps.map(r => r.id)]);

      const round2 = (v) => (Core.roundCurrency ? Core.roundCurrency(v) : Math.round((Number(v) || 0) * 100) / 100);
      const isPendingStatus = (st) => String(st || "").toLowerCase().startsWith("pending");
      let directUtilized = 0;
      let directPending = 0;
      allServices.forEach((s) => {
        const items = getLineSharesList(s);
        items.forEach((item) => {
          const isDirect = item.repId === user.id || (!item.repId && !item.dmId && item.lmId === user.id);
          if (isDirect) {
            if (item.status === Core.REQUEST_STATUS.APPROVED) directUtilized += item.cost;
            if (isPendingStatus(item.status)) directPending += item.cost;
          }
          const isTeamItem =
            (item.repId && myTeamUserIds.has(item.repId)) ||
            (!item.repId && ((item.dmId && dmIds.has(item.dmId)) || item.lmId === user.id)) ||
            (!s.isShared && myTeamUserIds.has(s.requesterId));
          if (isTeamItem) {
            if (item.status === Core.REQUEST_STATUS.APPROVED) utilized += item.cost;
            if (isPendingStatus(item.status)) pending += item.cost;
          }
        });
      });
      // For LM: Remaining is unallocated reserve minus LM direct requests (allow negative to highlight over-allocation)
      remaining = round2((allocated - distributed) - (directUtilized + directPending));
    } else if (role === Core.ROLES.DM) {
      const round2 = (v) => (Core.roundCurrency ? Core.roundCurrency(v) : Math.round((Number(v) || 0) * 100) / 100);
      const isPendingStatus = (st) => String(st || "").toLowerCase().startsWith("pending");
      allocated = (lineBudget.dmAllocations && Number(lineBudget.dmAllocations[user.id])) || 0;
      const allUsers = Core.getAllUsers();
      const myReps = allUsers.filter((u) => {
        const r = Core.getNormalizedRole ? Core.getNormalizedRole(u) : (u.role || "").toLowerCase();
        const isRep = r === Core.ROLES.REP || r === Core.ROLES.REP_ALT;
        const isSub = u.managerId === user.id || u.dmId === user.id;
        if (typeof window.getUserLines === "function") {
          const dynLines = window.getUserLines(u.id);
          if (Array.isArray(dynLines) && dynLines.length > 0) return isRep && isSub && dynLines.some((l) => l && l.id === lineId);
        }
        const uLines = Array.isArray(u.lineIds) && u.lineIds.length > 0 ? u.lineIds : (u.lineId ? [u.lineId] : []);
        return isRep && isSub && uLines.includes(lineId);
      });
      distributed = round2(myReps.reduce((sum, rep) => sum + ((lineBudget.repAllocations && Number(lineBudget.repAllocations[rep.id])) || 0), 0));

      let directUtilized = 0;
      let directPending = 0;
      allServices.forEach((s) => {
        const items = getLineSharesList(s);
        items.forEach((item) => {
          const isDirect = item.repId === user.id || (!item.repId && item.dmId === user.id);
          const rep = item.repId ? Core.getUserById(item.repId) : null;
          if (isDirect) {
            if (item.status === Core.REQUEST_STATUS.APPROVED) directUtilized += item.cost;
            if (isPendingStatus(item.status)) directPending += item.cost;
          }
          if (isDirect || (rep && (rep.managerId === user.id || rep.dmId === user.id))) {
            if (item.status === Core.REQUEST_STATUS.APPROVED) utilized += item.cost;
            if (isPendingStatus(item.status)) pending += item.cost;
          }
        });
      });
      // For DM: Remaining is unallocated reserve minus DM direct requests (allow negative to highlight over-allocation)
      remaining = round2((allocated - distributed) - (directUtilized + directPending));
    } else if (role === Core.ROLES.REP || role === Core.ROLES.REP_ALT) {
      const round2 = (v) => (Core.roundCurrency ? Core.roundCurrency(v) : Math.round((Number(v) || 0) * 100) / 100);
      const isPendingStatus = (st) => String(st || "").toLowerCase().startsWith("pending");
      allocated = (lineBudget.repAllocations && Number(lineBudget.repAllocations[user.id])) || 0;
      allServices.forEach((s) => {
        const items = getLineSharesList(s);
        items.forEach((item) => {
          if (item.repId === user.id) {
            if (item.status === Core.REQUEST_STATUS.APPROVED) utilized += item.cost;
            if (isPendingStatus(item.status)) pending += item.cost;
          }
        });
      });
      // For Rep: Remaining deducts both approved utilized and pending requests to prevent over-commitment
      remaining = round2(allocated - (utilized + pending));
    } else {
      // BU / Admin
      const round2 = (v) => (Core.roundCurrency ? Core.roundCurrency(v) : Math.round((Number(v) || 0) * 100) / 100);
      const isPendingStatus = (st) => String(st || "").toLowerCase().startsWith("pending");
      allocated = Number(lineBudget.totalBudget) || 0;
      if (lineBudget.lmAllocations) {
        distributed = round2(Object.values(lineBudget.lmAllocations).reduce((sum, v) => sum + Number(v || 0), 0));
      }
      let directUtilized = 0;
      let directPending = 0;
      allServices.forEach((s) => {
        const items = getLineSharesList(s);
        items.forEach((item) => {
          const itemActor = item.repId ? Core.getUserById(item.repId) : null;
          const itemActorRole = itemActor ? (Core.getNormalizedRole ? Core.getNormalizedRole(itemActor) : String(itemActor.role || "").toLowerCase()) : "";
          const isDirectBuOrAdmin = item.repId === user.id || itemActorRole === Core.ROLES.BU || itemActorRole === Core.ROLES.PM || (Core.isAdminRole && Core.isAdminRole(itemActorRole));
          if (isDirectBuOrAdmin) {
            if (item.status === Core.REQUEST_STATUS.APPROVED) directUtilized += item.cost;
            if (isPendingStatus(item.status)) directPending += item.cost;
          }
          if (item.status === Core.REQUEST_STATUS.APPROVED) utilized += item.cost;
          if (isPendingStatus(item.status)) pending += item.cost;
        });
      });
      remaining = round2((allocated - distributed) - (directUtilized + directPending));
    }

    const roundFinal = (v) => (Core.roundCurrency ? Core.roundCurrency(v) : Math.round((Number(v) || 0) * 100) / 100);
    return {
      allocated: roundFinal(allocated),
      distributed: roundFinal(distributed),
      utilized: roundFinal(utilized),
      pending: roundFinal(pending),
      remaining: roundFinal(remaining),
    };
  }

  function renderServicesBudgetStrip() {
    const user = Core._state.currentUser;
    const lineSelect = document.getElementById("serviceBudgetLineSelect");
    if (!lineSelect) return;

    const assignedLines = Core.getUserAssignedLines(user);
    if (assignedLines.length === 0) {
      const curr = Core.t("currency") || "EGP";
      ["srvMetricTotal", "srvMetricApproved", "srvMetricPending", "srvMetricRemaining"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
          el.textContent = `0 ${curr}`;
          if (id === "srvMetricRemaining") el.style.color = "";
        }
      });
      ["lmDistributionSection", "dmDistributionSection"].forEach((id) => {
        const sec = document.getElementById(id);
        if (sec) sec.style.display = "none";
      });
      return;
    }

    if (!lineSelect.value || !assignedLines.some((l) => l.id === lineSelect.value)) {
      lineSelect.innerHTML = assignedLines.map((l) => `<option value="${Core.escapeHTML(l.id)}">${Core.escapeHTML(l.name)}</option>`).join("");
      lineSelect.value = assignedLines[0].id;
    }

    const lineId = lineSelect.value;
    const metrics = getBudgetMetricsForUser(lineId, user);
    const role = Core.getNormalizedRole ? Core.getNormalizedRole(user) : ((user && user.role) ? user.role.toLowerCase() : "");
    const curr = Core.t("currency") || "EGP";

    const aTitle = document.getElementById("srvMetricTotalTitle");
    const aEl = document.getElementById("srvMetricTotal");
    const uTitle = document.getElementById("srvMetricApprovedTitle");
    const uEl = document.getElementById("srvMetricApproved");
    const pTitle = document.getElementById("srvMetricPendingTitle");
    const pEl = document.getElementById("srvMetricPending");
    const rTitle = document.getElementById("srvMetricRemainingTitle");
    const rEl = document.getElementById("srvMetricRemaining");

    if (role === Core.ROLES.LM) {
      if (aTitle) aTitle.textContent = Core.t("totalAllocatedBudget") || "Total Line Budget";
      if (aEl) aEl.textContent = `${metrics.allocated.toLocaleString()} ${curr}`;

      if (uTitle) uTitle.textContent = Core.t("distributedToDms") || "Distributed to DMs";
      if (uEl) uEl.textContent = `${metrics.distributed.toLocaleString()} ${curr}`;

      if (pTitle) pTitle.textContent = Core.t("pendingInRequests") || "Pending in Requests";
      if (pEl) pEl.textContent = `${metrics.pending.toLocaleString()} ${curr}`;

      if (rTitle) rTitle.textContent = Core.t("unallocatedRemaining") || "Remaining Balance";
      if (rEl) {
        rEl.textContent = `${metrics.remaining.toLocaleString()} ${curr}`;
        rEl.style.color = metrics.remaining < 0 ? "var(--danger)" : "var(--success)";
      }
    } else if (role === Core.ROLES.DM) {
      if (aTitle) aTitle.textContent = Core.t("districtBudget") || "District Budget";
      if (aEl) aEl.textContent = `${metrics.allocated.toLocaleString()} ${curr}`;

      if (uTitle) uTitle.textContent = Core.t("distributedToReps") || "Distributed to Reps";
      if (uEl) uEl.textContent = `${metrics.distributed.toLocaleString()} ${curr}`;

      if (pTitle) pTitle.textContent = Core.t("pendingInRequests") || "Pending in Requests";
      if (pEl) pEl.textContent = `${metrics.pending.toLocaleString()} ${curr}`;

      if (rTitle) rTitle.textContent = Core.t("unallocatedRemaining") || "Remaining Balance";
      if (rEl) {
        rEl.textContent = `${metrics.remaining.toLocaleString()} ${curr}`;
        rEl.style.color = metrics.remaining < 0 ? "var(--danger)" : "var(--success)";
      }
    } else if (role === Core.ROLES.REP || role === Core.ROLES.REP_ALT) {
      if (aTitle) aTitle.textContent = Core.t("myAllocatedBudget") || "My Allocated Budget";
      if (aEl) aEl.textContent = `${metrics.allocated.toLocaleString()} ${curr}`;

      if (uTitle) uTitle.textContent = Core.t("approvedSpent") || "Approved & Utilized";
      if (uEl) uEl.textContent = `${metrics.utilized.toLocaleString()} ${curr}`;

      if (pTitle) pTitle.textContent = Core.t("pendingInRequests") || "Pending in Requests";
      if (pEl) pEl.textContent = `${metrics.pending.toLocaleString()} ${curr}`;

      if (rTitle) rTitle.textContent = Core.t("remainingBudget") || "Remaining Balance";
      if (rEl) {
        rEl.textContent = `${metrics.remaining.toLocaleString()} ${curr}`;
        rEl.style.color = metrics.remaining < 0 ? "var(--danger)" : "var(--success)";
      }
    } else {
      if (aTitle) aTitle.textContent = Core.t("totalAllocatedBudget") || "Total Line Budget";
      if (aEl) aEl.textContent = `${metrics.allocated.toLocaleString()} ${curr}`;

      if (uTitle) uTitle.textContent = Core.t("allocatedToLms") || "Allocated to LMs";
      if (uEl) uEl.textContent = `${metrics.distributed.toLocaleString()} ${curr}`;

      if (pTitle) pTitle.textContent = Core.t("pendingInRequests") || "Pending in Requests";
      if (pEl) pEl.textContent = `${metrics.pending.toLocaleString()} ${curr}`;

      if (rTitle) rTitle.textContent = Core.t("unallocatedRemaining") || "Remaining Balance";
      if (rEl) {
        rEl.textContent = `${metrics.remaining.toLocaleString()} ${curr}`;
        rEl.style.color = metrics.remaining < 0 ? "var(--danger)" : "var(--success)";
      }
    }

    const lmSection = document.getElementById("lmDistributionSection");
    const dmSection = document.getElementById("dmDistributionSection");

    if (role === Core.ROLES.LM) {
      if (lmSection) lmSection.style.display = "block";
      if (dmSection) dmSection.style.display = "none";
      if (window.ActivitiesBudget?.renderLmDistributionSection) {
        window.ActivitiesBudget.renderLmDistributionSection(lineId, user);
      }
    } else if (role === Core.ROLES.DM) {
      if (lmSection) lmSection.style.display = "none";
      if (dmSection) dmSection.style.display = "block";
      if (window.ActivitiesBudget?.renderDmDistributionSection) {
        window.ActivitiesBudget.renderDmDistributionSection(lineId, user);
      }
    } else {
      if (lmSection) lmSection.style.display = "none";
      if (dmSection) dmSection.style.display = "none";
    }
  }

  function canUserViewService(srv, user) {
    if (!user) return false;
    const role = Core.getNormalizedRole ? Core.getNormalizedRole(user) : (user.role || "").toLowerCase();
    if (role === Core.ROLES.ADMIN || role === Core.ROLES.HR) return true;
    if (srv.requesterId === user.id) return true;
    if (srv.nextApproverId === user.id) return true;

    if (role === Core.ROLES.GM || role === "general_manager" || role === "gm") {
      const subs = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(user.id) : [];
      const subIds = new Set(subs.map((s) => s.id));
      const directSub = subIds.has(srv.requesterId);
      const sharedSub = srv.isShared && Array.isArray(srv.shares) && srv.shares.some((sh) => subIds.has(sh.repId));
      return directSub || sharedSub;
    }

    if (role === Core.ROLES.BU) {
      const uLines = typeof window.getUserLines === "function" ? window.getUserLines(user.id).map((l) => l.id) : (Array.isArray(user.lineIds) && user.lineIds.length > 0 ? user.lineIds : (user.lineId ? [user.lineId] : []));
      const inSubordinates = typeof window.canApproveFor === "function" ? window.canApproveFor(srv.requesterId) : false;
      const matchesSingleLine = srv.lineId && uLines.includes(srv.lineId);
      const matchesSharedLine = srv.isShared && Array.isArray(srv.shares) && srv.shares.some((sh) => uLines.includes(sh.lineId));
      return inSubordinates || matchesSingleLine || matchesSharedLine;
    }

    if (srv.isShared && Array.isArray(srv.shares)) {
      if (srv.shares.some((sh) => sh.repId === user.id)) return true;
      if (role === Core.ROLES.DM && srv.shares.some((sh) => sh.dmId === user.id)) return true;
      if (role === Core.ROLES.LM && srv.shares.some((sh) => sh.lmId === user.id)) return true;
    }

    if (role === Core.ROLES.DM) {
      const requester = Core.getUserById(srv.requesterId);
      return requester && (requester.managerId === user.id || requester.dmId === user.id);
    }
    if (role === Core.ROLES.LM) {
      const requester = Core.getUserById(srv.requesterId);
      if (!requester) return false;
      const directMgrId = requester.managerId || requester.dmId;
      if (directMgrId === user.id) return true;
      const directMgr = directMgrId ? Core.getUserById(directMgrId) : null;
      return Boolean(directMgr && directMgr.managerId === user.id);
    }
    if (role === Core.ROLES.PM) {
      if (String(srv.department || "").toLowerCase() !== "marketing") return false;
      const userLines = Core.getUserAssignedLines ? Core.getUserAssignedLines(user).map((l) => l.id) : (Array.isArray(user.lineIds) && user.lineIds.length > 0 ? user.lineIds : (user.lineId ? [user.lineId] : []));
      if (userLines.includes(srv.lineId)) return true;
      if (srv.isShared && Array.isArray(srv.shares) && srv.shares.some((sh) => userLines.includes(sh.lineId))) return true;
    }
    return false;
  }

  function filterServices() {
    Core._state.currentUser = Core.getAuthUser();
    const allSrv = Core.StoreAdapter.getServices();
    const statusFilter = document.getElementById("serviceFilterStatus")?.value || "all";
    const deptFilter = document.getElementById("serviceFilterDept")?.value || "all";
    const empFilter = document.getElementById("serviceFilterEmployee")?.value || "all";
    const stateLine = Core._state.serviceFilter && Core._state.serviceFilter.lineId;
    const lineFilter =
      document.getElementById("serviceFilterLine")?.value ||
      (stateLine && stateLine !== "all" ? stateLine : null) ||
      document.getElementById("serviceBudgetLineSelect")?.value ||
      "all";

    const filtered = allSrv.filter((s) => {
      if (!canUserViewService(s, Core._state.currentUser)) return false;
      const matchLine =
        !lineFilter ||
        lineFilter === "all" ||
        s.lineId === lineFilter ||
        (s.isShared && Array.isArray(s.shares) && s.shares.some((sh) => sh.lineId === lineFilter));
      const matchStatus = statusFilter === "all" || s.status === statusFilter || (statusFilter === "pending" && String(s.status || "").toLowerCase().startsWith("pending"));
      const matchDept = deptFilter === "all" || s.department === deptFilter;
      const matchEmp = empFilter === "all" || s.requesterId === empFilter || (s.isShared && Array.isArray(s.shares) && s.shares.some(sh => sh.repId === empFilter));
      return matchLine && matchStatus && matchDept && matchEmp;
    });

    renderServicesTable(filtered);
  }

  function formatPendingLabel(prefixKey, fallbackPrefix, approverId) {
    const rawPrefix = (Core.t(prefixKey) || fallbackPrefix || "Pending").trim();
    const approverName = approverId ? Core.getUserDisplayName(approverId) : "";
    const hasName = Boolean(approverName && approverName !== "-" && approverName !== "Unknown User");
    const cleanPrefix = rawPrefix.replace(/[:\s]+$/, "");
    return hasName ? `${cleanPrefix}: ${Core.escapeHTML(approverName)}` : cleanPrefix;
  }

  function renderServicesTable(list) {
    const tbody = document.getElementById("servicesTableBody");
    if (!tbody) return;
    tbody.innerHTML = "";

    const countBadge = document.getElementById("servicesCountBadge");
    if (countBadge) {
      const lang = (typeof window.getCurrentLang === "function" && window.getCurrentLang()) || "en";
      const label = lang === "ar" ? "طلب" : (list.length === 1 ? "Request" : "Requests");
      countBadge.textContent = `${list.length} ${label}`;
    }

    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="table-empty-row">${Core.t("noServicesFound")}</td></tr>`;
      return;
    }

    const pinSvg = `<svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>`;

    tbody.innerHTML = list
      .map((srv) => {
        let reqName = Core.getUserDisplayName(srv.requesterId);
        if (!reqName || reqName === "-" || reqName === "Unknown User") {
          if (srv.requesterName) reqName = srv.requesterName;
          else if (srv.shares && srv.shares[0] && srv.shares[0].repId) reqName = Core.getUserDisplayName(srv.shares[0].repId);
          else reqName = Core.t("unknownUser") || "Unknown";
        }

        const actionsHtml = getServiceActionButtons(srv, Core._state.currentUser);
        const deptBadge = srv.department === "marketing"
          ? `<span class="svc-dept-pill marketing">Marketing</span>`
          : `<span class="svc-dept-pill sales">Sales</span>`;

        let territoryHtml = `<div class="svc-meta-row"><span class="svc-meta-line">${Core.escapeHTML(Core.getLineName(srv.lineId))}</span><span class="svc-meta-sep">&bull;</span><span class="svc-meta-area">${pinSvg} ${Core.escapeHTML(Core.getAreaName(srv.areaId))}</span></div>`;
        if (srv.isShared && Array.isArray(srv.shares) && srv.shares.length > 0) {
          const uniqueLines = Array.from(new Set(srv.shares.map(sh => sh.lineId)));
          const isIntraLine = uniqueLines.length === 1;
          const badgeSvg = isIntraLine
            ? `<svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="m11 17 2 2a1 1 0 0 0 1.4 0l4.3-4.3a1 1 0 0 0 0-1.4l-3-3a1 1 0 0 0-1.4 0l-1.3 1.3"/><path d="m14.7 6.3 3.6 3.6a2 2 0 0 1 0 2.8l-1.6 1.6"/><path d="m3 14 3.7-3.7a2 2 0 0 1 2.8 0l1.5 1.5"/><path d="m7 18 2 2a1 1 0 0 0 1.4 0l1.3-1.3"/></svg>`
            : `<svg class="badge-svg-icon" viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`;
          const badgeLabel = isIntraLine
            ? (Core.t("intraLineSplit") || "Intra-Line")
            : `${srv.shares.length} ${Core.t("multiLineSplit") || "Lines Split"}`;
          const linesText = srv.shares.map(sh => Core.escapeHTML(Core.getLineName(sh.lineId))).join(" + ");
          const uniqueAreas = Array.from(new Set(srv.shares.map(sh => Core.getAreaName(sh.areaId))));
          territoryHtml = `
            <div class="svc-meta-row">
              <span class="svc-split-tag ${isIntraLine ? 'intra' : 'multi'}">${badgeSvg} ${Core.escapeHTML(badgeLabel)}</span>
              <span class="svc-meta-line">${linesText}</span>
            </div>
            <div class="svc-meta-row"><span class="svc-meta-area">${pinSvg} ${Core.escapeHTML(uniqueAreas.join(" / "))}</span></div>
          `;
        }

        const requesterCell = `
          <div class="svc-requester-cell">
            <div class="svc-requester-top">
              <span class="svc-requester-name">${Core.escapeHTML(reqName)}</span>
              <span class="svc-date-muted">${Core.escapeHTML(srv.date || '-')}</span>
            </div>
            ${territoryHtml}
          </div>
        `;

        let targetName = srv.targetName;
        if (!targetName || targetName === srv.targetId || String(targetName).startsWith("doc_") || String(targetName).startsWith("hosp_")) {
          const docObj = (window.store && window.store.doctors && window.store.doctors.getById && window.store.doctors.getById(srv.targetId)) ||
                         (window.MASTER_DATA && window.MASTER_DATA.doctors && window.MASTER_DATA.doctors.find && window.MASTER_DATA.doctors.find(d => d.id === srv.targetId));
          if (docObj) {
            targetName = docObj.name;
          } else {
            const hospObj = (window.store && window.store.hospitals && window.store.hospitals.getById && window.store.hospitals.getById(srv.targetId)) ||
                            (window.MASTER_DATA && window.MASTER_DATA.hospitals && window.MASTER_DATA.hospitals.find && window.MASTER_DATA.hospitals.find(h => h.id === srv.targetId));
            if (hospObj) targetName = hospObj.name;
          }
        }
        if (!targetName || String(targetName).startsWith("doc_") || String(targetName).startsWith("hosp_")) {
          targetName = Core.t("unassignedAccount", "Account / Facility");
        }

        const isAM = srv.shift === Core.PERIODS.AM;
        const isHospitalTarget = srv.targetType ? srv.targetType === "hospital" : isAM;
        const targetCell = `
          <div class="svc-target-cell">
            <div class="svc-target-name">${Core.escapeHTML(targetName)}</div>
            <div class="svc-target-type">
              <span class="svc-shift-badge ${isAM ? 'am' : 'pm'}">${isAM ? 'AM' : 'PM'}</span>
              <span class="svc-type-text">${isHospitalTarget ? 'Hospital' : 'Doctor'}</span>
            </div>
          </div>
        `;

        const curr = Core.t("currency") || "EGP";
        let costCell = `
          <div class="svc-cost-container">
            <div class="svc-cost-grand-total">${Number(srv.cost).toLocaleString()} <span class="svc-curr">${curr}</span></div>
          </div>
        `;
        if (srv.isShared && Array.isArray(srv.shares) && srv.shares.length > 0) {
          const splitsHtml = srv.shares.map(sh => `
            <div class="svc-cost-split-item">
              <span class="svc-split-line-name">${Core.escapeHTML(Core.getLineName(sh.lineId))}</span>
              <span class="svc-split-share-pct">${Number(sh.sharePercent) || 0}%</span>
              <span class="svc-split-share-amt">${Number(sh.shareAmount).toLocaleString()} ${curr}</span>
            </div>
          `).join("");
          costCell = `
            <div class="svc-cost-container">
              <div class="svc-cost-grand-total">${Number(srv.cost).toLocaleString()} <span class="svc-curr">${curr}</span></div>
              <div class="svc-cost-splits-box">${splitsHtml}</div>
            </div>
          `;
        }

        let attachmentHtml = "";
        if (srv.attachmentBase64) {
          attachmentHtml = `
            <button type="button" class="btn btn-sm btn-outline preview-srv-attachment-btn" data-service-id="${Core.escapeHTML(srv.id)}" title="${Core.escapeHTML(Core.t("viewAttachment") || "View Attachment")}">
              <svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg> ${Core.escapeHTML(Core.t("attachmentLabel") || "Attachment")}
            </button>
          `;
        }

        const catBadge = srv.category ? `<span class="svc-cat-badge">${Core.escapeHTML(srv.category)}</span>` : "";
        const supplierSvg = `<svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>`;
        const supplierMeta = (srv.supplierName || srv.invoiceRefNo)
          ? `<div class="svc-supplier-sub">${supplierSvg}${srv.supplierName ? `<span><strong>Supplier:</strong> ${Core.escapeHTML(srv.supplierName)}</span>` : ""}${srv.supplierName && srv.invoiceRefNo ? `<span class="svc-meta-sep">&bull;</span>` : ""}${srv.invoiceRefNo ? `<span><strong>Ref:</strong> <code>${Core.escapeHTML(srv.invoiceRefNo)}</code></span>` : ""}</div>`
          : "";

        return `
          <tr>
            <td>${requesterCell}</td>
            <td>
              <div class="svc-title-cell">
                <div class="svc-service-head">${deptBadge}${catBadge}${attachmentHtml}</div>
                <div class="svc-title-text">${Core.escapeHTML(srv.title)}</div>
                ${srv.notes ? `<div class="svc-notes-sub">${Core.escapeHTML(srv.notes)}</div>` : ""}
                ${supplierMeta}
              </div>
            </td>
            <td>${targetCell}</td>
            <td class="table-amount-cell">${costCell}</td>
            <td class="svc-status-td">${renderServiceStatusBadge(srv)}</td>
            <td class="table-actions-cell"><div class="svc-actions-wrap">${actionsHtml}</div></td>
          </tr>
        `;
      })
      .join("");
    setupServicesDelegation();
  }

  function setupServicesDelegation() {
    const tbody = document.getElementById("servicesTableBody");
    if (!tbody || tbody._delegated) return;
    tbody._delegated = true;
    tbody.addEventListener("click", (e) => {
      const btn = e.target.closest(".preview-srv-attachment-btn");
      if (btn) {
        const srvId = btn.dataset.serviceId;
        if (!srvId) return;
        const allSrv = Core.StoreAdapter.getServices();
        const srv = allSrv.find((s) => String(s.id) === String(srvId));
        if (srv && srv.attachmentBase64) {
          const previewFn = window.ActivitiesExpenses?.openReceiptPreviewModal || window.ActivitiesModule?.openReceiptPreviewModal;
          if (typeof previewFn === "function") {
            previewFn(srv.attachmentBase64);
          }
        }
        return;
      }
      const actionBtn = e.target.closest("[data-service-action]");
      if (actionBtn) {
        const action = actionBtn.dataset.serviceAction;
        const srvId = actionBtn.dataset.serviceId;
        if (action && srvId) {
          window.ActivitiesDecisions?.openDecisionModal?.("service", srvId, action);
        }
      }
    });
  }

  function renderServiceStatusBadge(srv) {
    if (srv.isShared && Array.isArray(srv.shares) && srv.shares.length > 0) {
      if (srv.status === Core.REQUEST_STATUS.APPROVED) {
        return `<div class="svc-status-pill approved"><span class="status-icon"><svg class="badge-svg-icon" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg></span> <span>${Core.t("approvedLabel")}</span></div>`;
      }
      if (srv.status === "cancelled" || srv.status === "canceled") {
        return `<div class="svc-status-pill cancelled"><span class="status-icon"><svg class="badge-svg-icon" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></span> <span>${Core.t("statusCancelled") || "Cancelled"}</span></div>`;
      }
      if (srv.status === Core.REQUEST_STATUS.REJECTED) {
        const rejectorLabel = srv.rejectedByName ? ` <small class="opacity-75">(by ${Core.escapeHTML(srv.rejectedByName)})</small>` : "";
        return `<div class="svc-status-pill rejected"><span class="status-icon"><svg class="badge-svg-icon" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></span> <span>${Core.t("rejectedLabel")}${rejectorLabel}</span></div>`;
      }
      const sharesBadges = srv.shares.map((sh) => {
        const lineName = Core.getLineName(sh.lineId);
        let sTxt = "Pending";
        let sClass = "pending";
        let sIcon = "⏳";
        if (sh.status === Core.REQUEST_STATUS.APPROVED) {
          sTxt = "Approved";
          sClass = "approved";
          sIcon = "✓";
        } else if (sh.status === "cancelled" || sh.status === "canceled") {
          sTxt = "Cancelled";
          sClass = "cancelled";
          sIcon = "✕";
        } else if (sh.status === Core.REQUEST_STATUS.REJECTED) {
          sTxt = "Rejected";
          sClass = "rejected";
          sIcon = "✕";
        } else if (sh.status === Core.REQUEST_STATUS.PENDING_DM) {
          sTxt = "Pending DM";
          sClass = "pending";
          sIcon = "⏳";
        } else if (sh.status === Core.REQUEST_STATUS.PENDING_LM) {
          sTxt = "Pending LM";
          sClass = "pending";
          sIcon = "⏳";
        } else if (sh.status === Core.REQUEST_STATUS.PENDING_BU || sh.status === "pending_bu") {
          sTxt = "Pending BU";
          sClass = "pending";
          sIcon = "⏳";
        } else if (sh.status === Core.REQUEST_STATUS.PENDING_PM || sh.status === "pending_pm") {
          sTxt = "Pending PM";
          sClass = "pending";
          sIcon = "⏳";
        } else if (sh.status === Core.REQUEST_STATUS.PENDING_ADMIN || sh.status === "pending_admin") {
          sTxt = "Pending Admin";
          sClass = "pending";
          sIcon = "⏳";
        }
        return `
          <div class="svc-share-status-card ${sClass}">
            <span class="svc-share-line-lbl">${Core.escapeHTML(lineName)} (${Number(sh.sharePercent) || 0}%)</span>
            <span class="svc-share-status-tag ${sClass}">${sIcon} ${sTxt}</span>
          </div>
        `;
      }).join("");
      return `<div class="svc-shared-status-group">${sharesBadges}</div>`;
    }

    const s = srv.status || "pending";
    let label = Core.t("statusPending");
    let css = "pending";
    let icon = '<svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22"/><path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"/></svg>';

    const clockSvg = '<svg class="badge-svg-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>';

    if (s === Core.REQUEST_STATUS.PENDING_DM) {
      label = formatPendingLabel("waitingDmPrefix", "Pending DM", srv.nextApproverId);
      css = "pending";
      icon = clockSvg;
    } else if (s === Core.REQUEST_STATUS.PENDING_LM) {
      label = formatPendingLabel("waitingLmPrefix", "Pending LM", srv.nextApproverId);
      css = "pending";
      icon = clockSvg;
    } else if (s === Core.REQUEST_STATUS.PENDING_BU || s === "pending_bu") {
      label = formatPendingLabel("waitingBuPrefix", "Pending BU", srv.nextApproverId);
      css = "pending pending-bu";
      icon = '<svg class="badge-svg-icon" viewBox="0 0 24 24"><rect width="16" height="20" x="4" y="2" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="8" y1="10" x2="16" y2="10"/><line x1="8" y1="14" x2="16" y2="14"/><line x1="8" y1="18" x2="16" y2="18"/></svg>';
    } else if (s === Core.REQUEST_STATUS.PENDING_PM || s === "pending_pm") {
      label = formatPendingLabel("waitingPmPrefix", "Pending PM", srv.nextApproverId);
      css = "pending pending-pm";
      icon = '<svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>';
    } else if (s === Core.REQUEST_STATUS.PENDING_GM || s === "pending_gm") {
      label = formatPendingLabel("waitingGmPrefix", "Pending GM", srv.nextApproverId);
      css = "pending pending-gm";
      icon = '<svg class="badge-svg-icon" viewBox="0 0 24 24"><circle cx="12" cy="8" r="6"/><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11"/></svg>';
    } else if (s === Core.REQUEST_STATUS.PENDING_ADMIN || s === "pending_admin") {
      label = formatPendingLabel("waitingAdminPrefix", "Pending Admin", srv.nextApproverId);
      css = "pending";
      icon = clockSvg;
    } else if (s === Core.REQUEST_STATUS.APPROVED) {
      label = Core.t("approvedLabel");
      css = "approved";
      icon = '<svg class="badge-svg-icon" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>';
    } else if (s === Core.REQUEST_STATUS.REJECTED) {
      label = Core.t("rejectedLabel");
      css = "rejected";
      icon = '<svg class="badge-svg-icon" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    } else if (s === "cancelled" || s === "canceled") {
      label = Core.t("statusCancelled") || "Cancelled";
      css = "cancelled";
      icon = '<svg class="badge-svg-icon" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    }

    return `<div class="svc-status-pill ${css}"><span class="status-icon">${icon}</span> <span>${label}</span></div>`;
  }

  function getServiceActionButtons(srv, user) {
    if (!user) return "&mdash;";
    const canApprove = Core.isActionAuthorized("approve_service", srv, user);
    const canReject = Core.isActionAuthorized("reject_service", srv, user);
    const canCancel = Core.isActionAuthorized("cancel_service", srv, user);

    let buttons = "";
    if (canApprove) {
      buttons += `
        <button type="button" class="action-btn-success" data-service-action="approve" data-service-id="${Core.escapeHTML(srv.id)}" title="${Core.escapeHTML(Core.t("btnApprove") || "Approve")}" aria-label="${Core.escapeHTML(Core.t("btnApprove") || "Approve")}">
          <svg class="btn-svg-icon" aria-hidden="true" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>
        </button>
      `;
    }
    if (canReject) {
      buttons += `
        <button type="button" class="action-btn-danger" data-service-action="reject" data-service-id="${Core.escapeHTML(srv.id)}" title="${Core.escapeHTML(Core.t("btnReject") || "Reject")}" aria-label="${Core.escapeHTML(Core.t("btnReject") || "Reject")}">
          <svg class="btn-svg-icon" aria-hidden="true" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      `;
    }
    if (canCancel) {
      buttons += `
        <button type="button" class="action-btn-cancel" data-service-action="cancel" data-service-id="${Core.escapeHTML(srv.id)}" title="${Core.escapeHTML(Core.t("btnCancelRequest") || "Cancel Request")}" aria-label="${Core.escapeHTML(Core.t("btnCancelRequest") || "Cancel Request")}">${Core.escapeHTML(Core.t("btnCancelRequest") || "Cancel")}</button>
      `;
    }
    return buttons || "&mdash;";
  }

  function openServiceModal() {
    Core._state.currentUser = Core.getAuthUser();
    if (!Core._state.currentUser) {
      Core.safeShowToast(Core.t("sessionExpired") || "Session expired. Please sign in again.", "danger");
      return;
    }
    const modal = document.getElementById("serviceModal");
    if (!modal) return;
    document.getElementById("serviceForm")?.reset();

    Core._state.sharedLines = [];
    Core._state.currentServiceFileBase64 = null;
    const catSelect = document.getElementById("serviceFormCategorySelect");
    if (catSelect) catSelect.selectedIndex = 0;
    const supInp = document.getElementById("serviceFormSupplierInput");
    if (supInp) supInp.value = "";
    const invInp = document.getElementById("serviceFormInvoiceRefInput");
    if (invInp) invInp.value = "";
    const fileInp = document.getElementById("serviceFormFileInput");
    if (fileInp) fileInp.value = "";
    const submitBtn = document.getElementById("btnSubmitService");
    if (submitBtn) submitBtn.disabled = false;
    const sharedToggle = document.getElementById("serviceFormSharedToggle");
    if (sharedToggle) sharedToggle.checked = false;
    const sharedSection = document.getElementById("sharedServiceSection");
    if (sharedSection) sharedSection.style.display = "none";
    const primaryInput = document.getElementById("sharedPrimaryPercentInput");
    if (primaryInput) primaryInput.value = "50";
    const partContainer = document.getElementById("sharedParticipatingLinesContainer");
    if (partContainer) partContainer.innerHTML = "";

    const userLines = Core.getUserAssignedLines(Core._state.currentUser);
    const lineSelect = document.getElementById("serviceFormLineSelect");
    if (lineSelect) {
      lineSelect.innerHTML = userLines.map((l) => `<option value="${Core.escapeHTML(l.id)}">${Core.escapeHTML(l.name)}</option>`).join("");
      const activeBudgetLine = document.getElementById("serviceBudgetLineSelect")?.value;
      if (activeBudgetLine && userLines.some((l) => l.id === activeBudgetLine)) {
        lineSelect.value = activeBudgetLine;
      } else if (userLines.length > 0) {
        lineSelect.value = userLines[0].id;
      }
    }

    const dateInp = document.getElementById("serviceFormDateInput");
    if (dateInp) dateInp.value = Core.formatDate((window.getSystemDate && window.getSystemDate()) || new Date());

    onServiceFormLineChange();
    onServiceFormShiftChange();

    const costInp = document.getElementById("serviceFormCostInput");
    if (costInp && !costInp.dataset.hasSharedListener) {
      costInp.dataset.hasSharedListener = "true";
      costInp.addEventListener("input", () => {
        if (Core._state.sharedLines.length > 0) recalculateSharedBalances();
      });
    }

    modal.style.display = "flex";
    modal.classList.add("active");
  }

  let serviceUploadSeq = 0;
  let isServiceFileUploading = false;

  function closeServiceModal() {
    serviceUploadSeq++;
    isServiceFileUploading = false;
    Core._state.currentServiceFileBase64 = null;
    const modal = document.getElementById("serviceModal");
    if (modal) {
      modal.style.display = "none";
      modal.classList.remove("active");
    }
    const submitBtn = document.getElementById("btnSubmitService");
    if (submitBtn) submitBtn.disabled = false;
  }

  function onServiceFormLineChange() {
    const lineSelect = document.getElementById("serviceFormLineSelect");
    const areaSelect = document.getElementById("serviceFormAreaSelect");
    if (!lineSelect || !areaSelect) return;

    const lineId = lineSelect.value;
    const areas = Core.getAreasForLine(lineId, Core._state.currentUser);
    if (!areas || areas.length === 0) {
      areaSelect.innerHTML = `<option value="" disabled selected>No areas assigned to you for this line</option>`;
      areaSelect.value = "";
    } else {
      areaSelect.innerHTML = areas.map((a) => `<option value="${Core.escapeHTML(a.id)}">${Core.escapeHTML(a.name)} (${Core.escapeHTML(a.code || a.id)})</option>`).join("");
      if (Core._state.currentUser.areaId && areas.some((a) => a.id === Core._state.currentUser.areaId)) {
        areaSelect.value = Core._state.currentUser.areaId;
      } else {
        areaSelect.value = areas[0].id;
      }
    }

    onServiceFormShiftChange();
    updatePrimaryShareDisplay();
  }

  function onServiceFormAreaChange() {
    onServiceFormShiftChange();
    updatePrimaryShareDisplay();
  }

  function onServiceFormShiftChange() {
    const lineId = document.getElementById("serviceFormLineSelect")?.value;
    const areaId = document.getElementById("serviceFormAreaSelect")?.value;
    const shift = document.getElementById("serviceFormShiftSelect")?.value;

    const hospGroup = document.getElementById("serviceHospitalGroup");
    const docGroup = document.getElementById("serviceDoctorGroup");
    const hospSelect = document.getElementById("serviceFormHospitalSelect");
    const docSelect = document.getElementById("serviceFormDoctorSelect");

    const hospitals = (window.store && window.store.hospitals && window.store.hospitals.getAll()) || (window.MASTER_DATA && window.MASTER_DATA.hospitals) || [];
    const doctors = (window.store && window.store.doctors && window.store.doctors.getAll()) || (window.MASTER_DATA && window.MASTER_DATA.doctors) || [];

    if (hospSelect) {
      if (!areaId) {
        hospSelect.innerHTML = `<option value="" disabled selected>No hospitals available</option>`;
      } else {
        const filteredHosp = hospitals.filter((h) => (!lineId || !h.lineId || h.lineId === lineId) && (!h.areaId || h.areaId === areaId));
        if (filteredHosp.length === 0) {
          hospSelect.innerHTML = `<option value="" disabled selected>No hospitals available</option>`;
        } else {
          hospSelect.innerHTML = filteredHosp.map((h) => `<option value="${Core.escapeHTML(h.id)}">${Core.escapeHTML(h.name)}</option>`).join("");
        }
      }
    }

    if (docSelect) {
      if (!areaId) {
        docSelect.innerHTML = `<option value="" disabled selected>No doctors available</option>`;
      } else {
        const filteredDoc = doctors.filter((d) => (!lineId || !d.lineId || d.lineId === lineId) && (!d.areaId || d.areaId === areaId));
        filteredDoc.sort(window.sortBilingualByName || ((a, b) => (a.name || "").localeCompare(b.name || "")));
        if (filteredDoc.length === 0) {
          docSelect.innerHTML = `<option value="" disabled selected>No doctors available</option>`;
        } else {
          docSelect.innerHTML = filteredDoc.map((d) => {
            const docName = d.name || d.nameAr || "";
            return `<option value="${Core.escapeHTML(d.id)}" data-name="${Core.escapeHTML(docName)}">${Core.escapeHTML(docName)} (${Core.escapeHTML(d.specialty || "-")})</option>`;
          }).join("");
        }
      }
    }

    if (shift === Core.PERIODS.AM) {
      if (hospGroup) hospGroup.style.display = "block";
      if (docGroup) docGroup.style.display = "none";
      if (hospSelect) hospSelect.required = true;
      if (docSelect) docSelect.required = false;
    } else {
      if (hospGroup) hospGroup.style.display = "none";
      if (docGroup) docGroup.style.display = "block";
      if (hospSelect) hospSelect.required = false;
      if (docSelect) docSelect.required = true;
    }
  }

  function handleServiceFileSelect(event) {
    const input = event.target;
    const file = input?.files?.[0];
    const submitBtn = document.getElementById("btnSubmitService");
    const seq = ++serviceUploadSeq;

    if (!file) {
      isServiceFileUploading = false;
      Core._state.currentServiceFileBase64 = null;
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    // Disable submit button while converting/compressing to prevent async race condition
    isServiceFileUploading = true;
    if (submitBtn) submitBtn.disabled = true;

    const useStorageApi = Boolean(window.USE_SUPABASE_BACKEND && window.PHARMA_API_BASE);
    const hasCloudJwt = Boolean(
      (typeof sessionStorage !== "undefined" && sessionStorage.getItem("pharma_jwt")) ||
      (typeof localStorage !== "undefined" && localStorage.getItem("pharma_jwt"))
    );
    const canUseCloudStorage = useStorageApi && navigator.onLine !== false && hasCloudJwt;
    const MAX_FILE_SIZE = canUseCloudStorage ? (5 * 1024 * 1024) : (800 * 1024);
    if (file.size > MAX_FILE_SIZE) {
      isServiceFileUploading = false;
      Core.safeShowToast(Core.t("fileTooLarge") || (canUseCloudStorage ? "Receipt file is too large. Maximum size is 5MB." : "Receipt file is too large. Maximum size is 800KB."), "warning");
      Core._state.currentServiceFileBase64 = null;
      if (input) input.value = "";
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    const allowedMimes = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
    const allowedExts = /\.(jpg|jpeg|png|webp|pdf)$/i;
    const isMimeValid = allowedMimes.includes(file.type);
    const isExtValid = allowedExts.test(file.name || "");

    // Must satisfy BOTH MIME type and extension check to prevent spoofing
    if (!isMimeValid || !isExtValid) {
      isServiceFileUploading = false;
      Core.safeShowToast("Unsupported file type. Please upload a valid JPG, PNG, WEBP, or PDF file.", "warning");
      Core._state.currentServiceFileBase64 = null;
      if (input) input.value = "";
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    const isPdf = file.type === "application/pdf" || (file.name && file.name.toLowerCase().endsWith(".pdf"));

    if (useStorageApi && navigator.onLine !== false) {
      const jwt = (typeof sessionStorage !== "undefined" && sessionStorage.getItem("pharma_jwt")) ||
        (typeof localStorage !== "undefined" && localStorage.getItem("pharma_jwt"));
      if (jwt) {
        const fd = new FormData();
        fd.append("file", file);
        fetch(`${window.PHARMA_API_BASE}/api/uploads/receipts`, {
          method: "POST",
          headers: { Authorization: `Bearer ${jwt}` },
          body: fd
        })
          .then((r) => r.json().then((d) => ({ ok: r.ok, data: d })))
          .then(({ ok, data }) => {
            if (seq !== serviceUploadSeq) return;
            if (!ok || !data.url) {
              Core._state.currentServiceFileBase64 = null;
              Core.safeShowToast((data && data.error) || "Cloud receipt upload failed.", "danger");
              if (input) input.value = "";
              return;
            }
            Core._state.currentServiceFileBase64 = data.url;
            Core.safeShowToast("Attachment uploaded securely to cloud storage.", "success");
          })
          .catch(() => {
            if (seq !== serviceUploadSeq) return;
            Core._state.currentServiceFileBase64 = null;
            Core.safeShowToast("Network error while uploading attachment.", "danger");
            if (input) input.value = "";
          })
          .finally(() => {
            if (seq !== serviceUploadSeq) return;
            isServiceFileUploading = false;
            if (submitBtn) submitBtn.disabled = false;
          });
        return;
      }
    }

    const reader = new FileReader();
    reader.onerror = function () {
      if (seq !== serviceUploadSeq) return;
      isServiceFileUploading = false;
      Core._state.currentServiceFileBase64 = null;
      Core.safeShowToast("Failed to read file.", "warning");
      if (submitBtn) submitBtn.disabled = false;
    };

    reader.onload = function (e) {
      if (seq !== serviceUploadSeq) return;
      if (isPdf) {
        isServiceFileUploading = false;
        Core._state.currentServiceFileBase64 = e.target.result;
        if (submitBtn) submitBtn.disabled = false;
        return;
      }
      const img = new Image();
      img.onerror = function () {
        if (seq !== serviceUploadSeq) return;
        isServiceFileUploading = false;
        Core._state.currentServiceFileBase64 = null;
        Core.safeShowToast("Failed to load image file.", "warning");
        if (submitBtn) submitBtn.disabled = false;
      };
      img.onload = function () {
        if (seq !== serviceUploadSeq) return;
        isServiceFileUploading = false;
        const canvas = document.createElement("canvas");
        const MAX_WIDTH = 800;
        let width = img.width;
        let height = img.height;
        if (width > MAX_WIDTH) {
          height = Math.round((height * MAX_WIDTH) / width);
          width = MAX_WIDTH;
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        Core._state.currentServiceFileBase64 = canvas.toDataURL("image/jpeg", 0.6);
        if (submitBtn) submitBtn.disabled = false;
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }

  function onSharedServiceToggle(checked) {
    const toggleEl = document.getElementById("serviceFormSharedToggle");
    const isChecked = typeof checked === "boolean" ? checked : (toggleEl ? toggleEl.checked : false);
    const section = document.getElementById("sharedServiceSection");
    if (!section) return;

    if (isChecked) {
      section.style.display = "block";
      updatePrimaryShareDisplay();
      if (Core._state.sharedLines.length === 0) {
        addSharedLineRow(50);
        const primaryInput = document.getElementById("sharedPrimaryPercentInput");
        if (primaryInput) primaryInput.value = "50";
      }
      recalculateSharedBalances();
    } else {
      section.style.display = "none";
      Core._state.sharedLines = [];
      const partContainer = document.getElementById("sharedParticipatingLinesContainer");
      if (partContainer) partContainer.innerHTML = "";
      const submitBtn = document.getElementById("btnSubmitService");
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  function updatePrimaryShareDisplay() {
    const lineSelect = document.getElementById("serviceFormLineSelect");
    const areaSelect = document.getElementById("serviceFormAreaSelect");
    const primaryInfo = document.getElementById("sharedPrimaryInfoText");
    if (!primaryInfo) return;

    const lineName = lineSelect?.options[lineSelect.selectedIndex]?.text || Core.getLineName(lineSelect?.value);
    const areaName = areaSelect?.options[areaSelect.selectedIndex]?.text || Core.getAreaName(areaSelect?.value);
    const repName = Core.getUserDisplayName(Core._state.currentUser?.id);

    primaryInfo.innerHTML = `<span>${Core.escapeHTML(lineName)}</span> &mdash; <span>${Core.escapeHTML(areaName)}</span> <span class="shared-rep-badge"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg> ${Core.escapeHTML(repName)}</span>`;
    recalculateSharedBalances();
  }

  function addSharedLineRow(defaultPercent = 0) {
    const allLines = Core.getAllProductLines();
    const primaryLineId = document.getElementById("serviceFormLineSelect")?.value;
    const primaryAreaId = document.getElementById("serviceFormAreaSelect")?.value;

    const initialLine = allLines.find(l => l.id !== primaryLineId) || allLines[0];
    const initialLineId = initialLine ? initialLine.id : "";

    const allAreas = (window.store && window.store.areas && window.store.areas.getAll()) || (window.MASTER_DATA && window.MASTER_DATA.areas) || [];
    const areasForLine = allAreas.filter(a => !initialLineId || a.lineId === initialLineId);
    let initialAreaId = "";
    if (initialLineId === primaryLineId && areasForLine.length > 1) {
      const altArea = areasForLine.find(a => a.id !== primaryAreaId);
      initialAreaId = altArea ? altArea.id : (areasForLine[0] ? areasForLine[0].id : "");
    } else {
      initialAreaId = areasForLine[0] ? areasForLine[0].id : "";
    }

    const rowObj = {
      lineId: initialLineId,
      areaId: initialAreaId,
      sharePercent: defaultPercent || 0,
      shareAmount: 0
    };

    Core._state.sharedLines.push(rowObj);
    renderSharedLinesRows();
    recalculateSharedBalances();
  }

  function removeSharedLineRow(index) {
    if (index >= 0 && index < Core._state.sharedLines.length) {
      Core._state.sharedLines.splice(index, 1);
      renderSharedLinesRows();
      recalculateSharedBalances();
    }
  }

  function renderSharedLinesRows() {
    const container = document.getElementById("sharedParticipatingLinesContainer");
    if (!container) return;

    if (!container.dataset.listenerBound) {
      container.dataset.listenerBound = "true";
      container.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-shared-action='remove']");
        if (btn) {
          const idx = Number(btn.dataset.sharedIdx);
          if (Number.isFinite(idx)) removeSharedLineRow(idx);
        }
      });
      container.addEventListener("change", (e) => {
        const lineSel = e.target.closest("[data-shared-field='line']");
        if (lineSel) {
          const idx = Number(lineSel.dataset.sharedIdx);
          if (Number.isFinite(idx)) onSharedLineChange(idx, lineSel.value);
          return;
        }
        const areaSel = e.target.closest("[data-shared-field='area']");
        if (areaSel) {
          const idx = Number(areaSel.dataset.sharedIdx);
          if (Number.isFinite(idx)) onSharedAreaChange(idx, areaSel.value);
          return;
        }
      });
      container.addEventListener("input", (e) => {
        const pctInp = e.target.closest("[data-shared-field='percent']");
        if (pctInp) {
          const idx = Number(pctInp.dataset.sharedIdx);
          if (Number.isFinite(idx)) onSharedLinePercentInput(idx, pctInp.value);
        }
      });
    }

    container.innerHTML = "";

    const allLines = Core.getAllProductLines();
    const allAreas = (window.store && window.store.areas && window.store.areas.getAll()) || (window.MASTER_DATA && window.MASTER_DATA.areas) || [];

    Core._state.sharedLines.forEach((row, idx) => {
      const rowDiv = document.createElement("div");
      rowDiv.className = "shared-line-row-card";

      const areasForLine = allAreas.filter(a => !row.lineId || a.lineId === row.lineId);
      if (!row.areaId && areasForLine.length > 0) row.areaId = areasForLine[0].id;

      const liveRep = Core.getLiveRepForArea(row.areaId);
      const repLabel = liveRep
        ? `${Core.getUserDisplayName(liveRep.id)} (${liveRep.employeeCode || liveRep.id})`
        : Core.t("sharedNoRepAssigned");
      const repIcon = liveRep ? '<svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>' : '<svg class="badge-svg-icon text-warning" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';

      const linesOptions = allLines.map(l => `<option value="${Core.escapeHTML(l.id)}" ${l.id === row.lineId ? "selected" : ""}>${Core.escapeHTML(l.name)}</option>`).join("");
      const areasOptions = areasForLine.map(a => `<option value="${Core.escapeHTML(a.id)}" ${a.id === row.areaId ? "selected" : ""}>${Core.escapeHTML(a.name)} (${Core.escapeHTML(a.code || a.id)})</option>`).join("");

      rowDiv.innerHTML = `
        <div class="shared-row-header">
          <span class="shared-row-title"><svg class="badge-svg-icon" viewBox="0 0 24 24"><polygon points="12 2 19 21 12 17 5 21 12 2"/></svg> ${Core.t("sharedParticipatingTitle")} #${idx + 1}</span>
          <button type="button" class="shared-remove-btn" data-shared-action="remove" data-shared-idx="${idx}" title="Remove"><svg class="badge-svg-icon" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
        </div>
        <div class="shared-row-fields">
          <div class="shared-field-group">
            <label>${Core.t("sharedLineLabel")}</label>
            <select id="sharedLineSelect_${idx}" class="form-control" data-shared-field="line" data-shared-idx="${idx}">
              ${linesOptions}
            </select>
          </div>
          <div class="shared-field-group">
            <label>${Core.t("sharedAreaLabel")}</label>
            <select id="sharedAreaSelect_${idx}" class="form-control" data-shared-field="area" data-shared-idx="${idx}">
              ${areasOptions}
            </select>
          </div>
        </div>
        <div class="shared-row-footer">
          <span id="sharedRepBadge_${idx}" class="shared-rep-badge">${repIcon} ${Core.escapeHTML(repLabel)}</span>
          <div class="shared-percent-control">
            <label>${Core.t("sharedShare")}:</label>
            <div class="shared-percent-input-wrapper">
              <input type="number" class="shared-percent-input" min="1" max="100" value="${row.sharePercent || 0}" data-shared-field="percent" data-shared-idx="${idx}">
              <span class="shared-percent-suffix">%</span>
            </div>
            <span id="sharedRowAmountBadge_${idx}" class="shared-amount-badge">${Number(row.shareAmount || 0).toLocaleString()} EGP</span>
          </div>
        </div>
      `;

      container.appendChild(rowDiv);
    });
  }

  function onSharedLineChange(index, lineId) {
    if (!Core._state.sharedLines[index]) return;
    Core._state.sharedLines[index].lineId = lineId;
    const allAreas = (window.store && window.store.areas && window.store.areas.getAll()) || (window.MASTER_DATA && window.MASTER_DATA.areas) || [];
    const areasForLine = allAreas.filter(a => !lineId || a.lineId === lineId);
    const newAreaId = areasForLine[0] ? areasForLine[0].id : "";
    Core._state.sharedLines[index].areaId = newAreaId;

    const areaSelect = document.getElementById(`sharedAreaSelect_${index}`);
    const badgeEl = document.getElementById(`sharedRepBadge_${index}`);

    if (areaSelect) {
      areaSelect.innerHTML = areasForLine.map(a => `<option value="${Core.escapeHTML(a.id)}" ${a.id === newAreaId ? "selected" : ""}>${Core.escapeHTML(a.name)} (${Core.escapeHTML(a.code || a.id)})</option>`).join("");
      if (badgeEl) {
        const liveRep = Core.getLiveRepForArea(newAreaId);
        const repLabel = liveRep
          ? `${Core.getUserDisplayName(liveRep.id)} (${liveRep.employeeCode || liveRep.id})`
          : Core.t("sharedNoRepAssigned");
        const repIcon = liveRep ? '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>' : '<svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
        badgeEl.innerHTML = `${repIcon} ${Core.escapeHTML(repLabel)}`;
      }
    } else {
      renderSharedLinesRows();
    }
    recalculateSharedBalances();
  }

  function onSharedAreaChange(index, areaId) {
    if (!Core._state.sharedLines[index]) return;
    Core._state.sharedLines[index].areaId = areaId;

    const badgeEl = document.getElementById(`sharedRepBadge_${index}`);
    if (badgeEl) {
      const liveRep = Core.getLiveRepForArea(areaId);
      const repLabel = liveRep
        ? `${Core.getUserDisplayName(liveRep.id)} (${liveRep.employeeCode || liveRep.id})`
        : Core.t("sharedNoRepAssigned");
      const repIcon = liveRep ? '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>' : '<svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
      badgeEl.innerHTML = `${repIcon} ${Core.escapeHTML(repLabel)}`;
    } else {
      renderSharedLinesRows();
    }
    recalculateSharedBalances();
  }

  function onPrimarySharePercentInput(val) {
    if (val !== undefined) {
      const primaryInput = document.getElementById("sharedPrimaryPercentInput");
      if (primaryInput && primaryInput.value !== val) primaryInput.value = val;
    }
    recalculateSharedBalances();
  }

  function onSharedLinePercentInput(index, val) {
    if (!Core._state.sharedLines[index]) return;
    const num = val !== undefined ? parseFloat(val) : 0;
    Core._state.sharedLines[index].sharePercent = num || 0;
    recalculateSharedBalances();
  }

  function recalculateSharedBalances() {
    const isShared = !!document.getElementById("serviceFormSharedToggle")?.checked;
    const submitBtn = document.getElementById("btnSubmitService");
    if (!isShared) {
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    const round2 = (v) => (Core.roundCurrency ? Core.roundCurrency(v) : Math.round((Number(v) || 0) * 100) / 100);
    const costInp = document.getElementById("serviceFormCostInput");
    const totalCost = round2(parseFloat(costInp?.value) || 0);
    const primaryInput = document.getElementById("sharedPrimaryPercentInput");
    const primaryPercent = parseFloat(primaryInput?.value) || 0;

    let partPercentSum = 0;
    let allPercentsValid = Number.isFinite(primaryPercent) && primaryPercent > 0 && primaryPercent <= 100;
    Core._state.sharedLines.forEach((row, idx) => {
      const p = parseFloat(row.sharePercent) || 0;
      if (!Number.isFinite(p) || p <= 0 || p > 100) allPercentsValid = false;
      partPercentSum += p;
      row.shareAmount = round2((totalCost * p) / 100);
      const rowBadge = document.getElementById(`sharedRowAmountBadge_${idx}`);
      if (rowBadge) rowBadge.textContent = `${Number(row.shareAmount || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })} EGP`;
    });

    const primaryAmount = round2((totalCost * primaryPercent) / 100);
    const primaryBadge = document.getElementById("sharedPrimaryAmountBadge");
    if (primaryBadge) primaryBadge.textContent = `${primaryAmount.toLocaleString("en-US", { maximumFractionDigits: 2 })} EGP`;

    const totalAllocatedPercent = round2(primaryPercent + partPercentSum);

    // Absorb rounding discrepancy if 100% allocated so preview matches exact totalCost
    if (Math.abs(totalAllocatedPercent - 100) < 0.01 && Core._state.sharedLines.length > 0) {
      let allocatedBeforeLast = primaryAmount;
      for (let i = 0; i < Core._state.sharedLines.length - 1; i++) {
        allocatedBeforeLast = round2(allocatedBeforeLast + (Core._state.sharedLines[i].shareAmount || 0));
      }
      const lastIdx = Core._state.sharedLines.length - 1;
      const absorbedShare = round2(totalCost - allocatedBeforeLast);
      Core._state.sharedLines[lastIdx].shareAmount = absorbedShare;
      const lastBadge = document.getElementById(`sharedRowAmountBadge_${lastIdx}`);
      if (lastBadge) lastBadge.textContent = `${Number(absorbedShare || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })} EGP`;
    }

    const totalAllocatedAmount = round2(primaryAmount + Core._state.sharedLines.reduce((s, r) => s + (r.shareAmount || 0), 0));

    const costText = document.getElementById("sharedValidatorTotalCost");
    if (costText) costText.textContent = `${totalCost.toLocaleString("en-US", { maximumFractionDigits: 2 })} EGP`;

    const allocText = document.getElementById("sharedValidatorAllocated");
    if (allocText) allocText.textContent = `${totalAllocatedPercent}% (${totalAllocatedAmount.toLocaleString("en-US", { maximumFractionDigits: 2 })} EGP)`;

    const badgeContainer = document.getElementById("sharedValidatorStatusBadge");

    if (badgeContainer) {
      if (Math.abs(totalAllocatedPercent - 100) < 0.01 && allPercentsValid && Core._state.sharedLines.length > 0) {
        badgeContainer.innerHTML = `<span class="shared-status-pill success"><svg class="badge-svg-icon" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg> ${Core.t("sharedValidationComplete")}</span>`;
        if (submitBtn) submitBtn.disabled = false;
      } else {
        const rem = round2(100 - totalAllocatedPercent);
        const msg = Core.t("sharedValidationIncomplete").replace("{pct}", totalAllocatedPercent).replace("{rem}", rem);
        badgeContainer.innerHTML = `<span class="shared-status-pill warning"><svg class="badge-svg-icon text-warning" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg> ${msg}</span>`;
        if (submitBtn) submitBtn.disabled = true;
      }
    }
  }

  function handleServiceSubmit(e) {
    e.preventDefault();
    Core._state.currentUser = Core.getAuthUser();
    if (!Core._state.currentUser) {
      Core.safeShowToast("Session expired. Please log in again.", "danger");
      return;
    }

    const submitBtn = document.getElementById("btnSubmitService") || e.target?.querySelector("button[type='submit']");
    if (submitBtn) {
      if (submitBtn.disabled) {
        if (isServiceFileUploading) {
          Core.safeShowToast("Attachment is still uploading. Please wait a moment.", "info");
        } else if (document.getElementById("serviceFormSharedToggle")?.checked) {
          Core.safeShowToast("Shared service percentages must total exactly 100% before submitting.", "warning");
        }
        return;
      }
      submitBtn.disabled = true;
    }

    try {
    const lineSelect = document.getElementById("serviceFormLineSelect");
    const deptSelect = document.getElementById("serviceFormDeptSelect");
    const areaSelect = document.getElementById("serviceFormAreaSelect");
    const shiftSelect = document.getElementById("serviceFormShiftSelect");
    const docSelect = document.getElementById("serviceFormDoctorSelect");
    const hospSelect = document.getElementById("serviceFormHospitalSelect");
    const categorySelect = document.getElementById("serviceFormCategorySelect");
    const titleInput = document.getElementById("serviceFormTitleInput");
    const costInput = document.getElementById("serviceFormCostInput");
    const dateInput = document.getElementById("serviceFormDateInput");
    const notesInput = document.getElementById("serviceFormNotesInput");

    const lineId = lineSelect.value;
    const department = deptSelect.value;
    const areaId = areaSelect.value;
    if (!areaId) {
      Core.safeShowToast("Please select a valid territory / area.", "warning");
      if (submitBtn) submitBtn.disabled = false;
      return;
    }
    const shift = shiftSelect.value;
    const category = categorySelect ? categorySelect.value : "";
    const title = titleInput.value.trim();
    const cost = parseFloat(costInput.value);
    const date = dateInput.value;
    const notes = notesInput.value.trim();
    const supplierName = (document.getElementById("serviceFormSupplierInput")?.value || "").trim();
    const invoiceRefNo = (document.getElementById("serviceFormInvoiceRefInput")?.value || "").trim();

    if (!title || title.length > 200) {
      Core.safeShowToast(Core.t("serviceTitleRequired") || "Please enter a valid service title (up to 200 characters).", "warning");
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    if (!category) {
      Core.safeShowToast("Please select a service category.", "warning");
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    if (!Number.isFinite(cost) || cost <= 0 || cost > 1000000) {
      Core.safeShowToast(Core.t("invalidServiceCost") || "Please enter a valid service cost between 1 and 1,000,000 EGP.", "warning");
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    if (notes.length > 1000) {
      Core.safeShowToast(Core.t("notesMaxLimit") || "Notes cannot exceed 1000 characters.", "warning");
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    if (supplierName.length > 200 || invoiceRefNo.length > 100) {
      Core.safeShowToast("Supplier name or invoice reference is too long.", "warning");
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    const [sy, sm, sd] = (date || "").split("-").map(Number);
    const srvDate = new Date(sy, sm - 1, sd);
    const isExactCalendarDate = Number.isInteger(sy) && Number.isInteger(sm) && Number.isInteger(sd) &&
      srvDate.getFullYear() === sy && srvDate.getMonth() === (sm - 1) && srvDate.getDate() === sd;
    const now = (window.getSystemDate && window.getSystemDate()) || new Date();
    const ninetyDaysAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 90, 0, 0, 0, 0);
    const futureLimit = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 30, 23, 59, 59, 999);

    if (!date || !isExactCalendarDate || isNaN(srvDate.getTime()) || srvDate < ninetyDaysAgo || srvDate > futureLimit) {
      Core.safeShowToast(Core.t("invalidServiceDate") || "Service date must be a valid calendar date within the last 90 days and not in the distant future.", "warning");
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    const assignedLines = Core.getUserAssignedLines(Core._state.currentUser).map(l => l.id);
    const submitterRoleNorm = Core.getNormalizedRole ? Core.getNormalizedRole(Core._state.currentUser) : (Core._state.currentUser.role || "").toLowerCase();
    if (submitterRoleNorm !== Core.ROLES.ADMIN && (assignedLines.length === 0 || !assignedLines.includes(lineId))) {
      Core.safeShowToast(Core.t("unauthorizedLineAction") || "You are not authorized for this product line.", "danger");
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    let targetType = "doctor";
    let targetId = "";
    let targetName = "";

    if (shift === Core.PERIODS.AM) {
      targetType = "hospital";
      targetId = hospSelect.value;
      const opt = hospSelect.options[hospSelect.selectedIndex];
      targetName = opt ? opt.text : targetId;
    } else {
      targetType = "doctor";
      targetId = docSelect.value;
      const opt = docSelect.options[docSelect.selectedIndex];
      targetName = opt ? ((opt.dataset && opt.dataset.name) || opt.text) : targetId;
    }

    if (!targetId) {
      Core.safeShowToast("Please select a target doctor or hospital.", "warning");
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    const isShared = document.getElementById("serviceFormSharedToggle")?.checked || false;
    let shares = [];

    let primaryPercent = 100;
    if (isShared) {
      if (Core._state.sharedLines.length === 0) {
        Core.safeShowToast("Please add at least one shared line or area.", "warning");
        if (submitBtn) submitBtn.disabled = false;
        return;
      }

      const primaryInput = document.getElementById("sharedPrimaryPercentInput");
      primaryPercent = parseFloat(primaryInput?.value) || 0;
      if (!Number.isFinite(primaryPercent) || primaryPercent <= 0 || primaryPercent > 100) {
        Core.safeShowToast("Primary share percentage must be between 1% and 100%.", "warning");
        if (submitBtn) submitBtn.disabled = false;
        return;
      }

      let hasInvalidShare = false;
      const seenKeys = new Set([lineId + "_" + areaId]);

      for (const r of Core._state.sharedLines) {
        const p = parseFloat(r.sharePercent);
        if (!Number.isFinite(p) || p <= 0 || p > 100) {
          hasInvalidShare = true;
          break;
        }
        const key = r.lineId + "_" + r.areaId;
        if (seenKeys.has(key)) {
          Core.safeShowToast("Duplicate line and area combination detected in shared request.", "warning");
          if (submitBtn) submitBtn.disabled = false;
          return;
        }
        seenKeys.add(key);
      }

      if (hasInvalidShare) {
        Core.safeShowToast("All participating share percentages must be between 1% and 100%.", "warning");
        if (submitBtn) submitBtn.disabled = false;
        return;
      }

      const partSum = Core._state.sharedLines.reduce((s, r) => s + (parseFloat(r.sharePercent) || 0), 0);
      const totalPct = primaryPercent + partSum;

      // Handle floating point precision safely
      if (Math.abs(totalPct - 100) > 0.01) {
        Core.safeShowToast(Core.t("sharedExceedsNotice") || "Total share percentages must equal exactly 100%.", "warning");
        if (submitBtn) submitBtn.disabled = false;
        return;
      }
    }

    // Budget validation for primary budget owner (matches shares[0].repId on shared services)
    const round2 = (v) => (Core.roundCurrency ? Core.roundCurrency(v) : Math.round((Number(v) || 0) * 100) / 100);
    const roundedCost = round2(cost);
    const userRole = Core.getNormalizedRole ? Core.getNormalizedRole(Core._state.currentUser) : (Core._state.currentUser?.role || "").toLowerCase();
    const myShareCost = isShared ? round2((roundedCost * primaryPercent) / 100) : roundedCost;

    const primaryHierarchy = isShared ? Core.getLiveHierarchyForArea(areaId, Core._state.currentUser.id) : null;
    const resolvedPrimaryUser = (isShared && primaryHierarchy && primaryHierarchy.repId && primaryHierarchy.repId !== Core._state.currentUser.id)
      ? Core.getUserById(primaryHierarchy.repId)
      : null;
    const primaryOwnerUser = resolvedPrimaryUser || Core._state.currentUser;
    const primaryOwnerRole = Core.getNormalizedRole ? Core.getNormalizedRole(primaryOwnerUser) : (primaryOwnerUser?.role || "").toLowerCase();

    if (primaryOwnerRole !== Core.ROLES.ADMIN) {
      const budgetMetrics = getBudgetMetricsForUser(lineId, primaryOwnerUser);
      const isDifferentOwner = primaryOwnerUser.id !== Core._state.currentUser.id;
      const ownerLabel = isDifferentOwner
        ? `${Core.getUserRoleLabel ? Core.getUserRoleLabel(primaryOwnerUser.role) : "User"} ${Core.getUserDisplayName(primaryOwnerUser.id)}`
        : null;
      if (budgetMetrics.allocated <= 0) {
        Core.safeShowToast(
          isDifferentOwner
            ? `Doctor services budget has not been allocated for line "${Core.getLineName(lineId)}" for ${ownerLabel}.`
            : (Core.t("noBudgetAllocated") || "Doctor services budget has not been allocated for this product line yet. Please consult your manager."),
          "warning"
        );
        if (submitBtn) submitBtn.disabled = false;
        return;
      }
      if (myShareCost > budgetMetrics.remaining) {
        const errMsg = isDifferentOwner
          ? `Requested cost (${myShareCost.toLocaleString("en-US", { maximumFractionDigits: 2 })} EGP) exceeds available promotional budget for ${ownerLabel} (${Math.max(0, budgetMetrics.remaining).toLocaleString("en-US", { maximumFractionDigits: 2 })} EGP).`
          : `Requested cost (${myShareCost.toLocaleString("en-US", { maximumFractionDigits: 2 })} EGP) exceeds your available promotional budget (${budgetMetrics.remaining.toLocaleString("en-US", { maximumFractionDigits: 2 })} EGP).`;
        Core.safeShowToast(errMsg, "danger");
        if (submitBtn) submitBtn.disabled = false;
        return;
      }
    }

    if (isShared) {
      const primaryRepId = primaryOwnerUser.id;
      const primaryDmId = primaryHierarchy.dmId || null;
      const primaryLmId = primaryHierarchy.lmId || null;

      let primaryShareStatus = Core.REQUEST_STATUS.PENDING_DM;
      if (primaryDmId) {
        primaryShareStatus = Core.REQUEST_STATUS.PENDING_DM;
      } else if (primaryLmId) {
        // Direct rep to LM (no DM on this line)
        primaryShareStatus = Core.REQUEST_STATUS.PENDING_LM;
      }
      let primaryNextApproverId = null;
      const resolveLineBuId = (targetLineId) => {
        const buUser = Core.getAllUsers().find((u) => {
          const r = Core.getNormalizedRole ? Core.getNormalizedRole(u) : String(u.role || "").toLowerCase();
          if (r !== Core.ROLES.BU) return false;
          const uLines = Core.getUserAssignedLines ? Core.getUserAssignedLines(u).map((l) => l.id) : (Array.isArray(u.lineIds) && u.lineIds.length > 0 ? u.lineIds : (u.lineId ? [u.lineId] : []));
          return !targetLineId || uLines.includes(targetLineId);
        });
        return buUser ? buUser.id : null;
      };
      const resolveAdminId = () => {
        const adm = Core.getAllUsers().find((u) => Core.isAdminRole ? Core.isAdminRole(u) : String(u.role || "").toLowerCase() === Core.ROLES.ADMIN);
        return adm ? adm.id : null;
      };
      if (userRole === Core.ROLES.ADMIN) {
        primaryShareStatus = Core.REQUEST_STATUS.APPROVED;
      } else if (window.WorkflowEngine && typeof window.WorkflowEngine.resolveInitialServiceStatus === "function") {
        const isPrimaryLmDirectNoDm = userRole === Core.ROLES.LM && primaryLmId === Core._state.currentUser.id && (!primaryDmId || primaryDmId === Core._state.currentUser.id);
        const isPrimaryOwnDm = userRole === Core.ROLES.DM && primaryDmId === Core._state.currentUser.id;
        const primaryActor =
          (isPrimaryLmDirectNoDm || isPrimaryOwnDm || primaryOwnerUser.id === Core._state.currentUser.id)
            ? Core._state.currentUser
            : primaryOwnerUser;
        const initRes = window.WorkflowEngine.resolveInitialServiceStatus({
          department: department,
          cost: myShareCost,
          lineId: lineId,
          areaId: areaId
        }, primaryActor);
        primaryShareStatus = initRes.status;
        primaryNextApproverId = initRes.nextApproverId || null;
      } else if (userRole === Core.ROLES.DM && primaryDmId === Core._state.currentUser.id) {
        if (primaryLmId) {
          primaryShareStatus = Core.REQUEST_STATUS.PENDING_LM;
          primaryNextApproverId = primaryLmId;
        } else {
          primaryShareStatus = Core.REQUEST_STATUS.PENDING_BU;
          primaryNextApproverId = resolveLineBuId(lineId);
        }
      } else if (userRole === Core.ROLES.LM && primaryLmId === Core._state.currentUser.id && (!primaryDmId || primaryDmId === Core._state.currentUser.id)) {
        primaryShareStatus = Core.REQUEST_STATUS.PENDING_BU;
        primaryNextApproverId = resolveLineBuId(lineId);
      } else if (userRole === Core.ROLES.BU && !primaryDmId && !primaryLmId) {
        primaryShareStatus = Core.REQUEST_STATUS.PENDING_ADMIN || "pending_admin";
        primaryNextApproverId = resolveAdminId();
      }

      if (primaryShareStatus === Core.REQUEST_STATUS.PENDING_DM && !primaryNextApproverId) primaryNextApproverId = primaryDmId;
      else if (primaryShareStatus === Core.REQUEST_STATUS.PENDING_LM && !primaryNextApproverId) primaryNextApproverId = primaryLmId;

      if (String(primaryShareStatus || "").startsWith("pending_") && !primaryNextApproverId) {
        Core.safeShowToast(Core.t("noApproverConfigured") || "Cannot submit shared service: Primary line has no approver configured. Please contact administrator.", "danger");
        if (submitBtn) submitBtn.disabled = false;
        return;
      }

      shares.push({
        lineId: lineId,
        areaId: areaId,
        repId: primaryRepId,
        dmId: primaryDmId,
        lmId: primaryLmId,
        sharePercent: primaryPercent,
        shareAmount: myShareCost,
        status: primaryShareStatus,
        nextApproverId: primaryNextApproverId,
        approvedBy: primaryShareStatus === Core.REQUEST_STATUS.APPROVED ? [Core._state.currentUser.id] : []
      });

      for (let rowIdx = 0; rowIdx < Core._state.sharedLines.length; rowIdx++) {
        const row = Core._state.sharedLines[rowIdx];
        if (!row.areaId) {
          Core.safeShowToast("Please select the area for each shared line.", "warning");
          if (submitBtn) submitBtn.disabled = false;
          return;
        }
        const rowHierarchy = Core.getLiveHierarchyForArea(row.areaId);
        const rowRepId = rowHierarchy.repId;
        const rowDmId = rowHierarchy.dmId;
        const rowLmId = rowHierarchy.lmId;

        // Exact 2-decimal rounding: the last share absorbs rounding difference so sum equals exact roundedCost
        let shareAmt = round2((roundedCost * row.sharePercent) / 100);
        if (rowIdx === Core._state.sharedLines.length - 1) {
          const prevSum = round2(shares.reduce((sum, s) => sum + Number(s.shareAmount || 0), 0));
          shareAmt = round2(roundedCost - prevSum);
        }

        let rowShareStatus = Core.REQUEST_STATUS.PENDING_DM;
        if (rowDmId) {
          rowShareStatus = Core.REQUEST_STATUS.PENDING_DM;
        } else if (rowLmId) {
          rowShareStatus = Core.REQUEST_STATUS.PENDING_LM;
        }
        let rowNextApproverId = null;
        if (userRole === Core.ROLES.ADMIN) {
          rowShareStatus = Core.REQUEST_STATUS.APPROVED;
        } else if (window.WorkflowEngine && typeof window.WorkflowEngine.resolveInitialServiceStatus === "function") {
          const isLmDirectNoDm = userRole === Core.ROLES.LM && rowLmId === Core._state.currentUser.id && (!rowDmId || rowDmId === Core._state.currentUser.id);
          const isOwnDmRow = userRole === Core.ROLES.DM && rowDmId === Core._state.currentUser.id;
          const shareActor =
            (isLmDirectNoDm || isOwnDmRow)
              ? Core._state.currentUser
              : (rowRepId ? Core.getUserById(rowRepId) : null) ||
                (rowDmId ? { id: null, role: Core.ROLES.REP, dmId: rowDmId, managerId: rowDmId, lineId: row.lineId, areaId: row.areaId } : null) ||
                Core._state.currentUser;
          const initRow = window.WorkflowEngine.resolveInitialServiceStatus({
            department: department,
            cost: shareAmt,
            lineId: row.lineId,
            areaId: row.areaId
          }, shareActor);
          rowShareStatus = initRow.status;
          rowNextApproverId = initRow.nextApproverId || null;
        } else if (userRole === Core.ROLES.DM && rowDmId === Core._state.currentUser.id) {
          if (rowLmId) {
            rowShareStatus = Core.REQUEST_STATUS.PENDING_LM;
            rowNextApproverId = rowLmId;
          } else {
            rowShareStatus = Core.REQUEST_STATUS.PENDING_BU;
            rowNextApproverId = resolveLineBuId(row.lineId);
          }
        } else if (userRole === Core.ROLES.LM && rowLmId === Core._state.currentUser.id && (!rowDmId || rowDmId === Core._state.currentUser.id)) {
          rowShareStatus = Core.REQUEST_STATUS.PENDING_BU;
          rowNextApproverId = resolveLineBuId(row.lineId);
        } else if (userRole === Core.ROLES.BU && !rowDmId && !rowLmId) {
          rowShareStatus = Core.REQUEST_STATUS.PENDING_ADMIN || "pending_admin";
          rowNextApproverId = resolveAdminId();
        }

        if (rowShareStatus === Core.REQUEST_STATUS.PENDING_DM && !rowNextApproverId) rowNextApproverId = rowDmId;
        else if (rowShareStatus === Core.REQUEST_STATUS.PENDING_LM && !rowNextApproverId) rowNextApproverId = rowLmId;

        if (String(rowShareStatus || "").startsWith("pending_") && !rowNextApproverId) {
          Core.safeShowToast(Core.t("noApproverConfigured") || "Cannot submit shared service: One of the shared lines has no approver assigned. Please contact administrator.", "danger");
          if (submitBtn) submitBtn.disabled = false;
          return;
        }

        // Budget check for partner (including vacant territory fallback to DM/LM)
        if (shareAmt > 0) {
          const budgetOwnerId = rowRepId || rowDmId || rowLmId || null;
          if (!budgetOwnerId) {
            const lineName = Core.getLineName(row.lineId);
            Core.safeShowToast(`Cannot add share: Vacant territory on line "${lineName}" has no assigned DM or LM budget owner.`, "danger");
            if (submitBtn) submitBtn.disabled = false;
            return;
          }
          const partnerUser = Core.getUserById(budgetOwnerId);
          const partnerRole = Core.getNormalizedRole ? Core.getNormalizedRole(partnerUser) : (partnerUser?.role || "");
          if (!partnerUser) {
            Core.safeShowToast("Cannot add share: Budget owner user record not found.", "danger");
            if (submitBtn) submitBtn.disabled = false;
            return;
          }
          if (partnerRole !== Core.ROLES.ADMIN) {
            const partnerMetrics = getBudgetMetricsForUser(row.lineId, partnerUser);
            const roleName = Core.getUserRoleLabel ? Core.getUserRoleLabel(partnerUser.role) : "Participant";
            if (partnerMetrics.allocated <= 0) {
              const lineName = Core.getLineName(row.lineId);
              Core.safeShowToast(
                `Cannot add share: Doctor services budget has not been allocated for line "${lineName}" for ${roleName} ${Core.getUserDisplayName(budgetOwnerId)}.`,
                "danger"
              );
              if (submitBtn) submitBtn.disabled = false;
              return;
            }
            const cumulativeSameLineShareAmt = round2(
              shares
                .filter((s) => s.lineId === row.lineId && (s.repId || s.dmId || s.lmId) === budgetOwnerId)
                .reduce((sum, s) => sum + Number(s.shareAmount || 0), 0) + shareAmt
            );
            if (cumulativeSameLineShareAmt > partnerMetrics.remaining) {
              Core.safeShowToast(
                `Requested share (${cumulativeSameLineShareAmt.toLocaleString("en-US", { maximumFractionDigits: 2 })} EGP) exceeds available budget for ${roleName} ${Core.getUserDisplayName(budgetOwnerId)} (${Math.max(0, partnerMetrics.remaining).toLocaleString("en-US", { maximumFractionDigits: 2 })} EGP remaining).`,
                "danger"
              );
              if (submitBtn) submitBtn.disabled = false;
              return;
            }
          }
        }

        shares.push({
          lineId: row.lineId,
          areaId: row.areaId,
          repId: rowRepId,
          dmId: rowDmId,
          lmId: rowLmId,
          sharePercent: row.sharePercent,
          shareAmount: shareAmt,
          status: rowShareStatus,
          nextApproverId: rowNextApproverId,
          approvedBy: rowShareStatus === Core.REQUEST_STATUS.APPROVED ? [Core._state.currentUser.id] : []
        });
      }
    }

    let globalStatus = Core.REQUEST_STATUS.PENDING_DM;
    let nextApprover = null;

    if (isShared) {
      const allApproved = shares.every(s => s.status === Core.REQUEST_STATUS.APPROVED);
      globalStatus = allApproved ? Core.REQUEST_STATUS.APPROVED : Core.REQUEST_STATUS.PENDING_SHARED;
      nextApprover = null;
    } else {
      if (window.WorkflowEngine && typeof window.WorkflowEngine.resolveInitialServiceStatus === "function") {
        const initRes = window.WorkflowEngine.resolveInitialServiceStatus({
          department,
          lineId,
          areaId,
          cost: roundedCost,
        }, Core._state.currentUser);
        globalStatus = initRes.status;
        nextApprover = initRes.nextApproverId;
      } else {
        if (userRole === Core.ROLES.REP || userRole === Core.ROLES.REP_ALT) {
          const directMgrId = Core._state.currentUser.managerId || Core._state.currentUser.dmId || null;
          const directMgr = directMgrId ? Core.getUserById(directMgrId) : null;
          const directMgrRole = directMgr ? (Core.getNormalizedRole ? Core.getNormalizedRole(directMgr) : (directMgr.role || "").toLowerCase()) : "";
          if (directMgrRole === Core.ROLES.LM || directMgrRole === "lm" || directMgrRole === "line_manager") {
            globalStatus = Core.REQUEST_STATUS.PENDING_LM;
          } else {
            globalStatus = Core.REQUEST_STATUS.PENDING_DM;
          }
          nextApprover = directMgrId;
        } else if (userRole === Core.ROLES.DM) {
          const dmMgrId = Core._state.currentUser.managerId || null;
          const dmMgr = dmMgrId ? Core.getUserById(dmMgrId) : null;
          const dmMgrRole = dmMgr ? (Core.getNormalizedRole ? Core.getNormalizedRole(dmMgr) : (dmMgr.role || "").toLowerCase()) : "";
          globalStatus = (dmMgrRole === Core.ROLES.BU) ? Core.REQUEST_STATUS.PENDING_BU : Core.REQUEST_STATUS.PENDING_LM;
          nextApprover = dmMgrId;
        } else if (userRole === Core.ROLES.LM) {
          globalStatus = Core.REQUEST_STATUS.PENDING_BU;
          const buUser = Core.getAllUsers().find((u) => {
            if ((Core.getNormalizedRole ? Core.getNormalizedRole(u) : (u.role || "").toLowerCase()) !== Core.ROLES.BU) return false;
            const uLines = Core.getUserAssignedLines ? Core.getUserAssignedLines(u).map((l) => l.id) : (Array.isArray(u.lineIds) && u.lineIds.length > 0 ? u.lineIds : (u.lineId ? [u.lineId] : []));
            return uLines.includes(lineId);
          });
          nextApprover = buUser ? buUser.id : (Core._state.currentUser.managerId || null);
        } else if (userRole === Core.ROLES.ADMIN) {
          globalStatus = Core.REQUEST_STATUS.APPROVED;
          nextApprover = null;
        } else {
          // Non-Admin roles (BU, PM, HR, GM) fail-closed if no distinct Admin approver exists
          const adminUser = Core.getAllUsers().find((u) => (Core.getNormalizedRole ? Core.getNormalizedRole(u) : u.role) === Core.ROLES.ADMIN);
          if (!adminUser || adminUser.id === Core._state.currentUser.id) {
            Core.safeShowToast(Core.t("noApproverConfigured") || "Cannot submit service request: No administrator approver configured.", "danger");
            if (submitBtn) submitBtn.disabled = false;
            return;
          }
          globalStatus = "pending_admin";
          nextApprover = adminUser.id;
        }
      }

      if (String(globalStatus || "").startsWith("pending_") && !nextApprover) {
        Core.safeShowToast(Core.t("noApproverConfigured") || "Cannot submit service request: No direct manager assigned to approve this request. Please contact administrator.", "danger");
        if (submitBtn) submitBtn.disabled = false;
        return;
      }
    }

    const newService = {
      id: "srv_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7),
      requesterId: Core._state.currentUser.id,
      requesterRole: Core._state.currentUser.role,
      lineId: lineId,
      department: department,
      areaId: areaId,
      shift: shift,
      targetType: targetType,
      targetId: targetId,
      targetName: targetName,
      category: category,
      title: title,
      cost: roundedCost,
      date: date,
      notes: notes,
      supplierName: supplierName || null,
      invoiceRefNo: invoiceRefNo || null,
      isShared: isShared,
      shares: isShared ? shares : [],
      attachmentBase64: Core._state.currentServiceFileBase64 || null,
      status: globalStatus,
      nextApproverId: nextApprover,
      history: [
        {
          action: "submitted",
          at: new Date().toISOString(),
          by: Core._state.currentUser.id,
          role: Core._state.currentUser.role,
        },
      ],
    };

    let savedService = null;
    try {
      savedService = Core.StoreAdapter.saveService(newService);
    } catch (saveErr) {
      console.error("[ActivitiesServices] Failed to save service:", saveErr);
    }
    if (!savedService) {
      Core.safeShowToast(Core.t("saveFailed") || "Failed to save service request. Please try again.", "danger");
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    const creatorName = Core.getUserDisplayName(Core._state.currentUser.id);
    if (isShared) {
      const notifiedReps = new Set();
      shares.forEach((sh) => {
        if (sh.repId && sh.repId !== Core._state.currentUser.id && !notifiedReps.has(sh.repId)) {
          notifiedReps.add(sh.repId);
          Core.dispatchWorkflowNotification({
            userId: sh.repId,
            type: "shared_service_request",
            title: `New Shared Service Request (${Number(sh.sharePercent) || 0}%)`,
            message: `You have been included in a shared service request (${newService.title}) with a ${Number(sh.sharePercent) || 0}% share (${sh.shareAmount.toLocaleString()} EGP) by ${creatorName}.`,
            link: "activities.html",
            icon: '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
            badgeClass: "bg-info",
            actorName: creatorName,
            action: "shared_service",
          });
        }
      });

      const notifiedApprovers = new Set();
      shares.forEach((sh) => {
        if (sh.nextApproverId && sh.nextApproverId !== Core._state.currentUser.id && !notifiedApprovers.has(sh.nextApproverId)) {
          notifiedApprovers.add(sh.nextApproverId);
          Core.dispatchWorkflowNotification({
            id: `notif_req_service_${newService.id}_${sh.status}_${sh.nextApproverId}`,
            userId: sh.nextApproverId,
            type: "shared_service_approval",
            title: "Shared Service Request Pending Approval",
            message: `A shared service request (${newService.title}) totaling ${Number(newService.cost || 0).toLocaleString("en-US")} EGP is awaiting your approval.`,
            link: "activities.html",
            icon: "⏳",
            badgeClass: "bg-warning",
            actorName: creatorName,
            action: "pending_approval",
          });
        }
      });
    } else {
      if (newService.nextApproverId && newService.nextApproverId !== Core._state.currentUser.id) {
        Core.dispatchWorkflowNotification({
          id: `notif_req_service_${newService.id}_${newService.status}_${newService.nextApproverId}`,
          userId: newService.nextApproverId,
          type: "service_approval",
          title: "Service Request Pending Approval",
          message: `${creatorName} submitted a service request (${newService.title}) for ${Number(newService.cost || 0).toLocaleString("en-US")} EGP awaiting your approval.`,
          link: "activities.html",
          icon: "📋",
          badgeClass: "bg-warning",
          actorName: creatorName,
          action: "pending_approval",
        });
      }
    }

    closeServiceModal();
    renderServicesTab();
    Core.safeShowToast(Core.t("successAction"), "success");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  window.ActivitiesServices = {
    populateServiceFilters,
    renderServicesTab,
    filterServices,
    renderServicesBudgetStrip,
    getBudgetMetricsForUser,
    renderServicesTable,
    renderServiceStatusBadge,
    getServiceActionButtons,
    openServiceModal,
    closeServiceModal,
    onServiceFormLineChange,
    onServiceFormShiftChange,
    onServiceFormAreaChange,
    handleServiceFileSelect,
    onSharedServiceToggle,
    updatePrimaryShareDisplay,
    addSharedLineRow,
    removeSharedLineRow,
    renderSharedLinesRows,
    onSharedLineChange,
    onSharedAreaChange,
    onPrimarySharePercentInput,
    onSharedLinePercentInput,
    recalculateSharedBalances,
    handleServiceSubmit,
    canUserViewService,
  };
})(window);