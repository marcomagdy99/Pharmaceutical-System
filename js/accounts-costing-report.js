/**
 * @file accounts-costing-report.js
 * @description Accounts Costing Report & Investment Ledger Engine
 * Integrates approved doctor services, event activities, and direct clinic support
 * with strict organizational role hierarchy (Rep -> DM -> LM -> Admin),
 * dynamic category columns, cascading filters, and Excel export.
 */

(function (window) {
  "use strict";

  // Self-contained, robust HTML escaper to guarantee zero crashing and anti-XSS safety
  function safeEscapeHTML(str) {
    if (str === null || str === undefined) return "";
    if (typeof window.escapeHtml === "function" && window.escapeHtml !== safeEscapeHTML) {
      return window.escapeHtml(String(str));
    }
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  if (typeof window.escapeHtml !== "function") {
    window.escapeHtml = safeEscapeHTML;
  }

  function readStoreList(storeTable, demoKey) {
    const fromStore = window.store && window.store[storeTable] && typeof window.store[storeTable].getAll === "function"
      ? window.store[storeTable].getAll()
      : null;
    if (Array.isArray(fromStore) && fromStore.length > 0) return fromStore;
    if (window.IS_DEMO_MODE === true && window.MASTER_DATA && Array.isArray(window.MASTER_DATA[demoKey])) {
      return window.MASTER_DATA[demoKey];
    }
    return Array.isArray(fromStore) ? fromStore : [];
  }

  // State container
  const CostingState = {
    initialized: false,
    currentRows: [],
    filteredRows: [],
    dynamicCategories: [],
    searchTerm: "",
    selectedDoctorForBreakdown: null,
  };

  if (typeof window.translations !== "undefined" && window.translations.en) {
    window.translations.en.tabAccountsCosting = "Accounts Costing";
  }

  /**
   * Safe helper to retrieve current authenticated user with full profile data
   */
  function getCurrentUser() {
    let authUser = null;
    if (typeof window.checkAuth === "function") {
      authUser = window.checkAuth();
    } else if (window.store && window.store.users && window.store.users.getCurrentUser) {
      authUser = window.store.users.getCurrentUser();
    } else {
      try {
        const raw = sessionStorage.getItem("pharmaUser") || localStorage.getItem("pharmaUser");
        if (raw) authUser = JSON.parse(raw);
      } catch (e) {
        console.warn("[AccountsCosting] Failed to parse pharmaUser session from storage:", e);
      }
    }

    if (!authUser) {
      const savedId = localStorage.getItem("userId");
      if (!savedId) return null;
      authUser = { id: savedId, role: localStorage.getItem("userRole") || "medical_rep" };
    }

    // Always merge with full database user record to guarantee managerId, areaId, lineId exist
    // Database record (fullUser) takes precedence over client-side authUser (fail-closed authorization)
    const allUsers = readStoreList("users", "users");
    const fullUser = allUsers.find((u) => u.id === authUser.id || (authUser.email && u.email === authUser.email));
    if (fullUser) {
      return { ...authUser, ...fullUser };
    }
    return null;
  }

  /**
   * Safe helper to normalize user role (delegates to shared ActivitiesCore when available)
   */
  function getNormalizedRole(user) {
    if (!user) return "unknown";
    if (window.ActivitiesCore && typeof window.ActivitiesCore.getNormalizedRole === "function") {
      return window.ActivitiesCore.getNormalizedRole(user) || "unknown";
    }
    if (typeof window.normalizeRole === "function") {
      return window.normalizeRole(user.role);
    }
    const r = String(user.role || "").toLowerCase().trim();
    if (r === "dm" || r === "district_manager" || r === "district manager") return "district_manager";
    if (r === "lm" || r === "line_manager" || r === "line manager") return "line_manager";
    if (r === "bu" || r === "business_unit" || r === "business unit") return "business_unit";
    if (r === "rep" || r === "medical_rep" || r === "medical rep") return "medical_rep";
    if (r === "pm" || r === "product_manager" || r === "product manager") return "product_manager";
    if (r === "gm" || r === "general_manager" || r === "general manager") return "general_manager";
    if (r === "admin" || r === "administrator") return "admin";
    if (r === "hr") return "hr";
    return r;
  }


  /**
   * Formats numbers into localized currency string (EGP)
   */
  function formatEGP(amount) {
    const val = Number(amount) || 0;
    return val.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }

  /**
   * Resolves the strict organizational hierarchy permissions and scope for the logged-in user
   */
  function resolveUserCostingScope(user) {
    if (!user) {
      return {
        role: "unknown",
        isAdmin: false,
        isLM: false,
        isDM: false,
        isRep: false,
        allowedLines: [],
        allowedLineIds: new Set(),
        allowedDMs: [],
        allowedReps: [],
        allowedRepIds: new Set(),
        allowedAreaIds: new Set(),
        allowedDoctorIds: new Set(),
        allowedAreas: [],
      };
    }
    const role = getNormalizedRole(user);
    const allUsers = readStoreList("users", "users");
    const allLines = readStoreList("productLines", "productLines");
    const allAreas = readStoreList("areas", "areas");
    const allDoctors = readStoreList("doctors", "doctors");

    const isAdmin = role === "admin" || role === "administrator";
    const isGM = role === "general_manager" || role === "gm";
    const isBU = role === "business_unit";
    const isLM = role === "line_manager";
    const isDM = role === "district_manager";
    const isHR = role === "hr";
    const isPM = role === "product_manager";
    const isRep = role === "medical_rep" || role === "rep";

    // 1. Admin Scope: Unrestricted
    if (isAdmin) {
      return {
        role,
        isAdmin: true,
        isLM: false,
        isDM: false,
        isRep: false,
        allowedLines: allLines,
        allowedLineIds: new Set(allLines.map((l) => l.id)),
        allowedDMs: allUsers.filter((u) => getNormalizedRole(u) === "district_manager"),
        allowedReps: allUsers.filter((u) => getNormalizedRole(u) === "medical_rep"),
        allowedRepIds: new Set(allUsers.filter((u) => getNormalizedRole(u) === "medical_rep").map((u) => u.id)),
        allowedAreas: allAreas,
        allowedAreaIds: new Set(allAreas.map((a) => a.id)),
        allowedDoctorIds: new Set(allDoctors.map((d) => String(d.id))),
      };
    }

    // 1b. HR Scope: View-only organization reference, strictly non-admin
    if (isHR) {
      return {
        role,
        isAdmin: false,
        isHR: true,
        isLM: false,
        isDM: false,
        isRep: false,
        allowedLines: allLines,
        allowedLineIds: new Set(allLines.map((l) => l.id)),
        allowedDMs: allUsers.filter((u) => getNormalizedRole(u) === "district_manager"),
        allowedReps: allUsers.filter((u) => getNormalizedRole(u) === "medical_rep"),
        allowedRepIds: new Set(allUsers.filter((u) => getNormalizedRole(u) === "medical_rep").map((u) => u.id)),
        allowedAreas: allAreas,
        allowedAreaIds: new Set(allAreas.map((a) => a.id)),
        allowedDoctorIds: new Set(allDoctors.map((d) => String(d.id))),
      };
    }

    // 2. Medical Representative Scope: strictly own lines, areas, and doctors
    if (isRep) {
      // Resolve Rep's assigned line(s)
      const repLines = typeof window.getUserLines === "function" ? window.getUserLines(user.id) : [];
      let myLines = repLines.length > 0 ? repLines : allLines.filter((l) =>
        l.id === user.lineId || (user.lineIds && user.lineIds.includes(l.id))
      );
      if (user.lineId && !myLines.some((l) => l.id === user.lineId)) {
        const directLine = allLines.find((l) => l.id === user.lineId);
        if (directLine) myLines.unshift(directLine);
      }
      // If no lines assigned, fail-closed: do not grant arbitrary lines
      const myLineIds = new Set(myLines.map((l) => l.id));

      // Resolve Rep's assigned areas
      const repAreaIdSet = new Set(user.areaIds || []);
      if (user.areaId) repAreaIdSet.add(user.areaId);

      let myAreas = allAreas.filter((a) =>
        a.repId === user.id || repAreaIdSet.has(a.id)
      );
      const activeAreaIds = new Set(myAreas.map((a) => a.id));
      const historicalAreaRanges = new Map();

      // Check territory history for active or date-range overlapping assignments
      if (window.store && window.store.territoryHistory && typeof window.store.territoryHistory.getByUser === "function") {
        const hist = window.store.territoryHistory.getByUser(user.id) || [];
        const fromDateVal = document.getElementById("accountsCostingDateFrom")?.value || "";
        const toDateVal = document.getElementById("accountsCostingDateTo")?.value || "";
        hist.forEach((h) => {
          const hStart = h.startDate ? String(h.startDate).slice(0, 10) : "2000-01-01";
          const hEnd = h.endDate ? String(h.endDate).slice(0, 10) : "2099-12-31";
          const overlapsRange = (!fromDateVal || hEnd >= fromDateVal) && (!toDateVal || hStart <= toDateVal);
          if (!h.endDate || overlapsRange) {
            const matchA = allAreas.find((a) => a.id === h.areaId);
            if (matchA) {
              if (!myAreas.some((a) => a.id === matchA.id)) {
                myAreas.push(matchA);
              }
              if (!activeAreaIds.has(matchA.id)) {
                if (!historicalAreaRanges.has(matchA.id)) historicalAreaRanges.set(matchA.id, []);
                historicalAreaRanges.get(matchA.id).push({ start: hStart, end: hEnd });
              }
            }
          }
        });
      }

      const myAreaIds = new Set(myAreas.map((a) => a.id));

      // Resolve Rep's assigned Doctors strictly (fail-closed)
      let myDoctors = allDoctors.filter((d) =>
        d.repId === user.id || (d.areaId && myAreaIds.has(d.areaId))
      );
      const myDoctorIds = new Set(myDoctors.map((d) => String(d.id)));

      // Resolve Rep's District Manager (DM)
      let myDM = null;
      if (user.managerId) {
        myDM = allUsers.find((u) => u.id === user.managerId);
      }
      if (!myDM && user.dmId) {
        myDM = allUsers.find((u) => u.id === user.dmId);
      }
      if (!myDM) {
        for (const a of myAreas) {
          if (a.dmId) {
            myDM = allUsers.find((u) => u.id === a.dmId);
            if (myDM) break;
          }
          const mgrId = typeof window.getAreaManagerId === "function" ? window.getAreaManagerId(a, allUsers) : null;
          if (mgrId) {
            myDM = allUsers.find((u) => u.id === mgrId);
            if (myDM) break;
          }
        }
      }
      if (!myDM && user.lineId) {
        // Find DM operating in the rep's line
        myDM = allUsers.find((u) =>
          getNormalizedRole(u) === "district_manager" &&
          (u.lineId === user.lineId || (u.lineIds && u.lineIds.includes(user.lineId)))
        );
      }

      return {
        role: "medical_rep",
        isAdmin: false,
        isLM: false,
        isDM: false,
        isRep: true,
        allowedLines: myLines,
        allowedLineIds: myLineIds,
        allowedDMs: myDM ? [myDM] : [],
        allowedReps: [user],
        allowedRepIds: new Set([user.id]),
        allowedAreas: myAreas,
        allowedAreaIds: myAreaIds,
        activeAreaIds,
        historicalAreaRanges,
        allowedDoctorIds: myDoctorIds,
      };
    }

    // 3. District Manager Scope: strictly own district reps, areas, and doctors
    if (isDM) {
      const subUsers = typeof window.getAllSubordinates === "function"
        ? window.getAllSubordinates(user.id)
        : allUsers.filter((u) => u.dmId === user.id || u.managerId === user.id);

      const districtReps = subUsers.filter((u) => getNormalizedRole(u) === "medical_rep");
      const districtRepIds = new Set([user.id, ...districtReps.map((r) => r.id)]);

      const dmLines = typeof window.getUserLines === "function" ? window.getUserLines(user.id) : [];
      const districtLineIds = new Set(dmLines.map((l) => l.id));
      if (user.lineId) districtLineIds.add(user.lineId);
      if (Array.isArray(user.lineIds)) user.lineIds.forEach((lid) => districtLineIds.add(lid));
      // Own lines only: same area exists per line, dmId/name matching leaks.
      const districtAreas = allAreas.filter((a) =>
        a.lineId && districtLineIds.has(a.lineId) &&
        (a.dmId === user.id || a.managerId === user.id || districtRepIds.has(a.repId))
      );
      const districtAreaIds = new Set(districtAreas.map((a) => a.id));

      const allowedLines = allLines.filter((l) => districtLineIds.has(l.id));

      const districtDoctors = allDoctors.filter((d) =>
        districtRepIds.has(d.repId) || districtAreaIds.has(d.areaId)
      );
      const districtDoctorIds = new Set(districtDoctors.map((d) => String(d.id)));

      return {
        role,
        isAdmin: false,
        isLM: false,
        isDM: true,
        isRep: false,
        allowedLines: allowedLines,
        allowedLineIds: districtLineIds,
        allowedDMs: [user],
        allowedReps: districtReps,
        allowedRepIds: districtRepIds,
        allowedAreas: districtAreas,
        allowedAreaIds: districtAreaIds,
        allowedDoctorIds: districtDoctorIds,
      };
    }

    // 4. Line Manager & Business Unit Scope: strictly own lines, subordinate LMs/DMs/Reps
    if (isLM || isBU) {
      const lmLines = typeof window.getUserLines === "function" ? window.getUserLines(user.id) : [];
      let myLines = lmLines.length > 0 ? lmLines : allLines.filter((l) =>
        l.lineManagerId === user.id || (user.lineIds && user.lineIds.includes(l.id)) || user.lineId === l.id
      );
      // Fail-closed: if Line Manager / BU has no assigned lines, do not open all lines
      if (myLines.length === 0) myLines = [];
      const myLineIds = new Set(myLines.map((l) => l.id));

      let subUsers = typeof window.getAllSubordinates === "function"
        ? window.getAllSubordinates(user.id)
        : null;
      if (!Array.isArray(subUsers)) {
        // Full multi-level BFS traversal (BU -> LM -> DM -> Rep)
        const subSet = new Set();
        const q = [user.id];
        while (q.length > 0) {
          const cur = q.shift();
          allUsers.forEach((u) => {
            if ((u.managerId === cur || u.dmId === cur) && !subSet.has(u.id)) {
              subSet.add(u.id);
              q.push(u.id);
            }
          });
        }
        subUsers = allUsers.filter((u) => subSet.has(u.id));
      }

      const lmSubLMs = subUsers.filter((u) => getNormalizedRole(u) === "line_manager");
      const lmDMs = subUsers.filter((u) => getNormalizedRole(u) === "district_manager");
      const lmDmIds = new Set(lmDMs.map((d) => d.id));
      const lmReps = subUsers.filter((u) => getNormalizedRole(u) === "medical_rep");
      const lmRepIds = new Set([user.id, ...lmSubLMs.map((l) => l.id), ...lmDmIds, ...lmReps.map((r) => r.id)]);

      // Flexible Single-LM vs Multi-LM dynamic detection (only count actual line_manager roles, not business_unit):
      const multiLmLines = isBU ? new Set() : new Set(myLines.filter((l) => {
        const lineLms = allUsers.filter((u) => {
          const ur = getNormalizedRole(u);
          return ur === "line_manager" && ((u.lineIds && u.lineIds.includes(l.id)) || u.lineId === l.id);
        });
        return lineLms.length > 1;
      }).map((l) => l.id));

      const lmAreas = allAreas.filter((a) => {
        if (!a.lineId || !myLineIds.has(a.lineId)) return false; // own lines only
        const isMulti = multiLmLines.has(a.lineId);
        if (isMulti) {
          const mgrId = typeof window.getAreaManagerId === "function" ? window.getAreaManagerId(a, allUsers) : (a.dmId || a.managerId);
          return lmRepIds.has(a.repId) || (mgrId && (lmDmIds.has(mgrId) || mgrId === user.id));
        }
        return myLineIds.has(a.lineId) || lmRepIds.has(a.repId) || (isBU && a.buId === user.id);
      });
      const lmAreaIds = new Set(lmAreas.map((a) => a.id));

      const lmDoctors = allDoctors.filter((d) => {
        const isMulti = multiLmLines.has(d.lineId);
        if (isMulti) {
          return lmAreaIds.has(d.areaId) || lmRepIds.has(d.repId);
        }
        return myLineIds.has(d.lineId) || lmAreaIds.has(d.areaId) || lmRepIds.has(d.repId);
      });
      const lmDoctorIds = new Set(lmDoctors.map((d) => String(d.id)));

      return {
        role,
        isAdmin: false,
        isBU: isBU,
        isLM: true,
        isDM: false,
        isRep: false,
        allowedLines: myLines,
        allowedLineIds: myLineIds,
        allowedDMs: lmDMs,
        allowedReps: lmReps,
        allowedRepIds: lmRepIds,
        allowedAreas: lmAreas,
        allowedAreaIds: lmAreaIds,
        allowedDoctorIds: lmDoctorIds,
      };
    }

    // 4b. General Manager Scope: strictly own reporting subtree (view-only, sales only)
    if (isGM) {
      let subUsers = typeof window.getAllSubordinates === "function"
        ? window.getAllSubordinates(user.id)
        : null;
      if (!Array.isArray(subUsers)) {
        const subSet = new Set();
        const q = [user.id];
        while (q.length > 0) {
          const cur = q.shift();
          allUsers.forEach((u) => {
            if ((u.managerId === cur || u.dmId === cur) && !subSet.has(u.id)) {
              subSet.add(u.id);
              q.push(u.id);
            }
          });
        }
        subUsers = allUsers.filter((u) => subSet.has(u.id));
      }
      const subIds = new Set([user.id, ...subUsers.map((u) => u.id)]);
      const gmBUs = subUsers.filter((u) => getNormalizedRole(u) === "business_unit");
      const gmBuIds = new Set(gmBUs.map((b) => b.id));
      const gmLMs = subUsers.filter((u) => getNormalizedRole(u) === "line_manager");
      const gmLmIds = new Set(gmLMs.map((l) => l.id));
      const gmDMs = subUsers.filter((u) => getNormalizedRole(u) === "district_manager");
      const gmDmIds = new Set(gmDMs.map((d) => d.id));
      const gmReps = subUsers.filter((u) => getNormalizedRole(u) === "medical_rep");
      const gmRepIds = new Set([user.id, ...gmBuIds, ...gmLmIds, ...gmDmIds, ...gmReps.map((r) => r.id)]);

      const gmLineIds = new Set();
      (typeof window.getUserLines === "function" ? window.getUserLines(user.id) : []).forEach((l) => gmLineIds.add(l.id));
      // Own lines only, like BU: never derive lines from leaked areas.
      const gmAreas = allAreas.filter((a) => {
        if (!a.lineId || !gmLineIds.has(a.lineId)) return false;
        const mgrId = typeof window.getAreaManagerId === "function" ? window.getAreaManagerId(a, allUsers) : (a.dmId || a.managerId);
        return gmRepIds.has(a.repId) || subIds.has(a.buId) || (mgrId && (gmDmIds.has(mgrId) || subIds.has(mgrId)));
      });
      const gmAreaIds = new Set(gmAreas.map((a) => a.id));
      const gmLines = allLines.filter((l) => gmLineIds.has(l.id));
      const gmDoctorIds = new Set(
        allDoctors.filter((d) => gmAreaIds.has(d.areaId) || gmRepIds.has(d.repId)).map((d) => String(d.id))
      );

      return {
        role,
        isAdmin: false,
        isLM: false,
        isDM: false,
        isRep: false,
        isSalesOnly: true,
        allowedLines: gmLines,
        allowedLineIds: gmLineIds,
        allowedDMs: gmDMs,
        allowedReps: gmReps,
        allowedRepIds: gmRepIds,
        allowedAreas: gmAreas,
        allowedAreaIds: gmAreaIds,
        allowedDoctorIds: gmDoctorIds,
      };
    }

    // 4c. Product Manager Scope: strictly marketing requests/activities on own assigned lines
    if (isPM) {
      const pmLines = typeof window.getUserLines === "function" ? window.getUserLines(user.id) : [];
      const myLines = pmLines.length > 0
        ? pmLines
        : allLines.filter((l) => l.id === user.lineId || (Array.isArray(user.lineIds) && user.lineIds.includes(l.id)));
      const myLineIds = new Set(myLines.map((l) => l.id));
      const pmAreas = myLineIds.size > 0 ? allAreas.filter((a) => a.lineId && myLineIds.has(a.lineId)) : [];
      const pmAreaIds = new Set(pmAreas.map((a) => a.id));
      const pmReps = myLineIds.size > 0
        ? allUsers.filter((u) => {
            if (getNormalizedRole(u) !== "medical_rep") return false;
            const uLines = typeof window.getUserLines === "function" ? window.getUserLines(u.id).map((l) => l.id) : (u.lineIds || (u.lineId ? [u.lineId] : []));
            return uLines.some((lid) => myLineIds.has(lid));
          })
        : [];
      const pmDMs = myLineIds.size > 0
        ? allUsers.filter((u) => {
            if (getNormalizedRole(u) !== "district_manager") return false;
            const uLines = typeof window.getUserLines === "function" ? window.getUserLines(u.id).map((l) => l.id) : (u.lineIds || (u.lineId ? [u.lineId] : []));
            return uLines.some((lid) => myLineIds.has(lid));
          })
        : [];
      const pmDoctors = myLineIds.size > 0
        ? allDoctors.filter((d) => myLineIds.has(d.lineId) || pmAreaIds.has(d.areaId))
        : [];
      return {
        role,
        isAdmin: false,
        isLM: false,
        isDM: false,
        isRep: false,
        isPM: true,
        isMarketingOnly: true,
        allowedLines: myLines,
        allowedLineIds: myLineIds,
        allowedDMs: pmDMs,
        allowedReps: pmReps,
        allowedRepIds: new Set(pmReps.map((r) => r.id)),
        allowedAreas: pmAreas,
        allowedAreaIds: pmAreaIds,
        allowedDoctorIds: new Set(pmDoctors.map((d) => String(d.id))),
      };
    }

    // 5. Default Fallback for Unrecognized / Unassigned Roles: strictly fail-closed
    return {
      role: role || "unknown",
      isAdmin: false,
      isLM: false,
      isDM: false,
      isRep: false,
      allowedLines: [],
      allowedLineIds: new Set(),
      allowedDMs: [],
      allowedReps: [],
      allowedRepIds: new Set(),
      allowedAreas: [],
      allowedAreaIds: new Set(),
      allowedDoctorIds: new Set(),
    };
  }

  /**
   * Initialize Accounts Costing Tab
   */
  function initAccountsCostingTab() {
    const currentUser = getCurrentUser();
    setDefaultCostingDates();
    populateCostingFilters(currentUser);
    CostingState.initialized = true;
  }

  /**
   * Sets default date range (Current Month)
   */
  function setDefaultCostingDates(force = false) {
    const fromInput = document.getElementById("accountsCostingDateFrom");
    const toInput = document.getElementById("accountsCostingDateTo");
    if (!fromInput || !toInput) return;

    if (force || !fromInput.value || !toInput.value) {
      const now = (window.getSystemDate && window.getSystemDate()) || new Date();
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
      const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);

      fromInput.value = formatDateForInput(firstDay);
      toInput.value = formatDateForInput(lastDay);
    }
  }

  /**
   * Format Date strictly as ISO YYYY-MM-DD for date inputs and comparisons
   */
  function formatDateForInput(date) {
    const d = date instanceof Date ? date : new Date(date);
    if (isNaN(d.getTime())) return "";
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  /**
   * Sets Quick Period Presets
   */
  function setAccountsCostingPeriodPreset(presetKey) {
    const fromInput = document.getElementById("accountsCostingDateFrom");
    const toInput = document.getElementById("accountsCostingDateTo");
    if (!fromInput || !toInput) return;

    const now = (window.getSystemDate && window.getSystemDate()) || new Date();
    if (presetKey === "thisMonth") {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
      const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      fromInput.value = formatDateForInput(firstDay);
      toInput.value = formatDateForInput(lastDay);
    } else if (presetKey === "lastMonth") {
      const firstDay = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const lastDay = new Date(now.getFullYear(), now.getMonth(), 0);
      fromInput.value = formatDateForInput(firstDay);
      toInput.value = formatDateForInput(lastDay);
    } else if (presetKey === "thisYear") {
      const firstDay = new Date(now.getFullYear(), 0, 1);
      const lastDay = new Date(now.getFullYear(), 11, 31);
      fromInput.value = formatDateForInput(firstDay);
      toInput.value = formatDateForInput(lastDay);
    } else if (presetKey === "allTime") {
      fromInput.value = "";
      toInput.value = "";
    }
    // Preset updated; rendered strictly on Show button click
  }

  /**
   * Populates cascading filters strictly respecting the user's role and hierarchy
   */
  function populateCostingFilters(user) {
    const scope = resolveUserCostingScope(user);
    const _fromV = document.getElementById("accountsCostingDateFrom")?.value;
    const _toV = document.getElementById("accountsCostingDateTo")?.value;
    if (_fromV && _toV && _fromV > _toV) {
      if (typeof window.showToast === "function") window.showToast("Date From is after Date To.", "warning");
      return;
    }

    // 1. Line Select
    const lineSelect = document.getElementById("accountsCostingLineSelect");
    if (lineSelect) {
      if (scope.isRep) {
        // Medical rep: strictly show their assigned line(s)
        if (scope.allowedLines.length === 1) {
          lineSelect.innerHTML = `<option value="${safeEscapeHTML(scope.allowedLines[0].id)}">${safeEscapeHTML(scope.allowedLines[0].name)}</option>`;
          lineSelect.value = scope.allowedLines[0].id;
          lineSelect.disabled = true;
        } else if (scope.allowedLines.length > 1) {
          lineSelect.innerHTML = `<option value="all">All My Lines</option>` +
            scope.allowedLines.map((l) => `<option value="${safeEscapeHTML(l.id)}">${safeEscapeHTML(l.name)}</option>`).join("");
          lineSelect.value = "all";
          lineSelect.disabled = false;
        } else {
          lineSelect.innerHTML = `<option value="">No Assigned Lines</option>`;
          lineSelect.value = "";
          lineSelect.disabled = true;
        }
      } else {
        // Admin, LM, or DM
        let optionsHtml = `<option value="all">All Lines</option>` +
          scope.allowedLines.map((l) => `<option value="${safeEscapeHTML(l.id)}">${safeEscapeHTML(l.name)}</option>`).join("");
        lineSelect.innerHTML = optionsHtml;

        if (typeof window.selectedReportLineId === "string" && (window.selectedReportLineId === "" || (window.selectedReportLineId !== "all" && scope.allowedLineIds.has(window.selectedReportLineId)))) {
          lineSelect.value = window.selectedReportLineId;
        } else {
          lineSelect.value = "all";
        }
        lineSelect.disabled = false;
      }
    }

    const currentLineVal = lineSelect?.value || window.selectedReportLineId || "all";

    // 2. Populate Unified LM, DM, Rep Hierarchy
    if (typeof window.populateTabHierarchyFilters === "function") {
      window.populateTabHierarchyFilters("accounts-costing", user, currentLineVal);
    } else {
      populateCostingRepOptions();
    }

    // 3. Territory / Area Select
    populateCostingAreaOptions();

    // 4. Specialty Select (Never empty - loaded from master specialties catalog)
    populateCostingSpecialtyOptions();
  }

  /**
   * Populates Rep options based on selected Line, LM & DM within user's allowed scope
   */
  function populateCostingRepOptions() {
    const user = getCurrentUser();
    const lineVal = document.getElementById("accountsCostingLineSelect")?.value || window.selectedReportLineId || "all";
    if (typeof window.populateTabRepOptions === "function") {
      window.populateTabRepOptions("accounts-costing", user, lineVal);
      return;
    }
    const scope = resolveUserCostingScope(user);
    const dmSelect = document.getElementById("accountsCostingDmSelect");
    if (dmSelect && scope.isRep) {
      const myDm = scope.allowedDMs && scope.allowedDMs[0];
      if (myDm) {
        dmSelect.innerHTML = `<option value="${safeEscapeHTML(myDm.id)}">${safeEscapeHTML(myDm.name || myDm.username || myDm.id)}</option>`;
        dmSelect.value = myDm.id;
      } else {
        dmSelect.innerHTML = `<option value="">N/A</option>`;
        dmSelect.value = "";
      }
      dmSelect.disabled = true;
    }

    const repSelect = document.getElementById("accountsCostingRepSelect");
    if (!repSelect) return;

    if (scope.isRep && user) {
      repSelect.innerHTML = `<option value="${safeEscapeHTML(user.id)}">${safeEscapeHTML(user.name || user.username || user.id)}</option>`;
      repSelect.value = user.id;
      repSelect.disabled = true;
      return;
    }

    let reps = scope.allowedReps;
    const dmVal = document.getElementById("accountsCostingDmSelect")?.value;

    if (lineVal && lineVal !== "all") {
      reps = reps.filter((r) => {
        const uLines = typeof window.getUserLines === "function" ? window.getUserLines(r.id).map((l) => l.id) : (r.lineIds || (r.lineId ? [r.lineId] : []));
        return uLines.includes(lineVal);
      });
    }
    if (dmVal && dmVal !== "all") {
      reps = reps.filter((r) => r.dmId === dmVal || r.managerId === dmVal);
    }

    const allLabel = scope.isDM ? "All District Reps" : "All Medical Reps";
    repSelect.innerHTML = `<option value="all">${allLabel}</option>` +
      reps.map((r) => `<option value="${safeEscapeHTML(r.id)}">${safeEscapeHTML(r.name || r.username)}</option>`).join("");
    repSelect.disabled = false;
    repSelect.value = "all";
  }

  /**
   * Populates Area options based on selected Line, LM, DM & Rep within user's allowed scope
   */
  function populateCostingAreaOptions() {
    const user = getCurrentUser();
    const areaSelect = document.getElementById("accountsCostingAreaSelect");
    if (!areaSelect) return;
    if (!user) {
      areaSelect.innerHTML = `<option value="all">No Access</option>`;
      areaSelect.disabled = true;
      return;
    }
    const scope = resolveUserCostingScope(user);

    if (scope.isRep) {
      // Rep strictly sees only their own areas
      if (scope.allowedAreas.length === 1) {
        areaSelect.innerHTML = `<option value="${safeEscapeHTML(scope.allowedAreas[0].id)}">${safeEscapeHTML(scope.allowedAreas[0].name)}</option>`;
        areaSelect.value = scope.allowedAreas[0].id;
        areaSelect.disabled = true;
      } else if (scope.allowedAreas.length > 1) {
        areaSelect.innerHTML = `<option value="all">All My Areas</option>` +
          scope.allowedAreas.map((a) => `<option value="${safeEscapeHTML(a.id)}">${safeEscapeHTML(a.name)}</option>`).join("");
        areaSelect.value = "all";
        areaSelect.disabled = false;
      } else {
        areaSelect.innerHTML = `<option value="all">Assigned Territory</option>`;
        areaSelect.value = "all";
        areaSelect.disabled = true;
      }
      return;
    }

    // For Managers & Admin
    let areas = scope.allowedAreas;
    const lineVal = document.getElementById("accountsCostingLineSelect")?.value;
    const lmVal = document.getElementById("accountsCostingLmSelect")?.value;
    const dmVal = document.getElementById("accountsCostingDmSelect")?.value;
    const repVal = document.getElementById("accountsCostingRepSelect")?.value;

    if (lineVal && lineVal !== "all") {
      areas = areas.filter((a) => a.lineId === lineVal);
    }
    if (repVal && repVal !== "all") {
      const allUsers = readStoreList("users", "users");
      const repUser = allUsers.find((u) => u.id === repVal);
      const repAreaIds = repVal.startsWith("vacant:") ? new Set([repVal.split(":")[1]]) : new Set(repUser ? (repUser.areaIds || (repUser.areaId ? [repUser.areaId] : [])) : []);
      areas = areas.filter((a) => a.repId === repVal || repAreaIds.has(a.id));
    } else if (dmVal && dmVal !== "all") {
      const allUsers = readStoreList("users", "users");
      const dmSubUsers = typeof window.getAllSubordinates === "function"
        ? window.getAllSubordinates(dmVal)
        : allUsers.filter((u) => u.dmId === dmVal || u.managerId === dmVal || u.id === dmVal);
      const dmRepIds = new Set(dmSubUsers.map((u) => u.id));
      areas = areas.filter((a) => a.dmId === dmVal || (a.repId && dmRepIds.has(a.repId)));
    } else if (lmVal && lmVal !== "all") {
      const allUsers = readStoreList("users", "users");
      const lmSubUsers = typeof window.getAllSubordinates === "function"
        ? window.getAllSubordinates(lmVal)
        : (() => {
            const directSubs = allUsers.filter((u) => u.managerId === lmVal);
            const dmIds = new Set(directSubs.map((u) => u.id));
            const secondLevel = allUsers.filter((u) => dmIds.has(u.managerId) || dmIds.has(u.dmId));
            return [...directSubs, ...secondLevel];
          })();
      const lmRepIds = new Set([lmVal, ...lmSubUsers.map((u) => u.id)]);
      const lmUser = allUsers.find((u) => u.id === lmVal);
      const getLinesForU = (uObj) => {
        if (!uObj) return [];
        const dyn = typeof window.getUserLines === "function" ? (window.getUserLines(uObj.id) || []) : [];
        if (dyn.length > 0) return dyn.map((l) => l && l.id).filter(Boolean);
        return Array.isArray(uObj.lineIds) && uObj.lineIds.length > 0 ? uObj.lineIds : (uObj.lineId ? [uObj.lineId] : []);
      };
      const lmLineIds = getLinesForU(lmUser);
      const multiLmLines = new Set(lmLineIds.filter((lId) => {
        const lmsOnLine = allUsers.filter((u) => getNormalizedRole(u) === "line_manager" && getLinesForU(u).includes(lId));
        return lmsOnLine.length > 1;
      }));
      areas = areas.filter((a) => (a.repId && lmRepIds.has(a.repId)) || (!a.repId && a.lineId && lmLineIds.includes(a.lineId) && !multiLmLines.has(a.lineId)));
    }

    const allLabel = scope.isDM ? "All District Areas" : "All Territories / Areas";
    areaSelect.innerHTML = `<option value="all">${allLabel}</option>` +
      areas.map((a) => `<option value="${safeEscapeHTML(a.id)}">${safeEscapeHTML(a.name)}</option>`).join("");
    areaSelect.disabled = false;
    areaSelect.value = "all";
  }

  /**
   * Populates Specialty options guaranteed from master specialties catalog
   */
  function populateCostingSpecialtyOptions() {
    const specialtySelect = document.getElementById("accountsCostingSpecialtySelect");
    if (!specialtySelect) return;

    const allSpecs = readStoreList("specialties", "specialties");
    const allDoctors = readStoreList("doctors", "doctors");

    const specSet = new Set();
    allSpecs.forEach((s) => {
      if (s && s.name) specSet.add(s.name);
    });
    allDoctors.forEach((d) => {
      if (d && d.specialty) specSet.add(d.specialty);
    });

    // Fallback baseline specialties if none in storage
    if (specSet.size === 0) {
      ["IM", "CARD", "DIAB", "GIT", "NEPH", "CHEST", "NEURO", "ORTH", "PED", "GYN", "URO", "ENT", "OPHTH", "DERMA", "RHEUM", "HEM", "ONC", "SURG", "VAS", "PLS", "PSYCH", "DENT", "GP", "ICU", "NUT", "PT", "OTHER"].forEach((s) => specSet.add(s));
    }

    const sorted = Array.from(specSet).sort();
    specialtySelect.innerHTML = `<option value="all">All Specialties</option>` +
      sorted.map((sp) => `<option value="${safeEscapeHTML(sp)}">${safeEscapeHTML(sp)}</option>`).join("");
    specialtySelect.value = "all";
  }

  /**
   * Event handlers for cascading filter changes
   */
  function onAccountsCostingLineChange() {
    const user = getCurrentUser();
    const lineVal = document.getElementById("accountsCostingLineSelect")?.value || "all";
    if (typeof window.populateTabHierarchyFilters === "function") {
      window.populateTabHierarchyFilters("accounts-costing", user, lineVal);
    } else {
      populateCostingRepOptions();
    }
    populateCostingAreaOptions();
  }

  function onAccountsCostingLmChange() {
    const user = getCurrentUser();
    const lineVal = document.getElementById("accountsCostingLineSelect")?.value || "all";
    if (typeof window.populateTabDmOptions === "function") {
      window.populateTabDmOptions("accounts-costing", user, lineVal);
    }
    if (typeof window.populateTabRepOptions === "function") {
      window.populateTabRepOptions("accounts-costing", user, lineVal);
    } else {
      populateCostingRepOptions();
    }
    populateCostingAreaOptions();
  }

  function onAccountsCostingDmChange() {
    const user = getCurrentUser();
    const lineVal = document.getElementById("accountsCostingLineSelect")?.value || "all";
    if (typeof window.populateTabRepOptions === "function") {
      window.populateTabRepOptions("accounts-costing", user, lineVal);
    } else {
      populateCostingRepOptions();
    }
    populateCostingAreaOptions();
  }

  function onAccountsCostingRepChange() {
    populateCostingAreaOptions();
  }

  function onAccountsCostingSearchInput(val) {
    CostingState.searchTerm = (val || "").trim().toLowerCase();
    filterAndDisplayCostingRows();
  }

  function resetAccountsCostingFilters() {
    setDefaultCostingDates(true);
    const user = getCurrentUser();
    populateCostingFilters(user);

    const searchInp = document.getElementById("accountsCostingSearchInput");
    if (searchInp) searchInp.value = "";
    CostingState.searchTerm = "";

    const classSel = document.getElementById("accountsCostingClassSelect");
    if (classSel) classSel.value = "all";

    const specSel = document.getElementById("accountsCostingSpecialtySelect");
    if (specSel) specSel.value = "all";

    const expCheck = document.getElementById("accountsCostingOnlyWithExpenses");
    if (expCheck) expCheck.checked = false;

    renderAccountsCostingReport();
  }

  function isTxInScope(scope, { doctorId, repId, areaId, lineId, department, isShared, txDate }) {
    if (!scope) return false;
    const dept = String(department || "").toLowerCase();
    if (scope.isSalesOnly && dept === "marketing") return false;
    if (scope.isMarketingOnly) {
      if (dept !== "marketing") return false;
      if (!lineId || !scope.allowedLineIds.has(lineId)) return false;
      return true;
    }
    if (scope.isAdmin || scope.isHR) return true;
    if (lineId && (!scope.allowedLineIds || !scope.allowedLineIds.has(lineId))) {
      return false;
    }
    const matchesDoc = doctorId && scope.allowedDoctorIds.has(String(doctorId));
    const matchesRep = repId && scope.allowedRepIds.has(repId);
    const matchesArea = areaId && scope.allowedAreaIds.has(areaId);
    if (scope.isRep && !matchesRep && areaId && scope.historicalAreaRanges && scope.historicalAreaRanges.has(areaId) && (!scope.activeAreaIds || !scope.activeAreaIds.has(areaId))) {
      const cleanDate = txDate ? String(txDate).slice(0, 10) : "";
      const ranges = scope.historicalAreaRanges.get(areaId) || [];
      const inHistWindow = Boolean(cleanDate && ranges.some((r) => cleanDate >= r.start && cleanDate <= r.end));
      if (!inHistWindow) return false;
    }
    if (isShared) {
      return Boolean(matchesRep || matchesArea);
    }
    return Boolean(matchesDoc || matchesRep || matchesArea);
  }

  /**
   * Collects all approved services and activities data strictly restricted to user's hierarchy scope
   */
  function fetchRawCostingTransactions(scope) {
    const rawServices = readStoreList("services", "services");
    const allDoctors = readStoreList("doctors", "doctors");
    const allHospitals = readStoreList("hospitals", "hospitals");
    const doctorMap = new Map(allDoctors.map((d) => [String(d.id), d]));
    const hospitalMap = new Map(allHospitals.map((h) => [String(h.id), h]));

    const safeDateSub = (val) => {
      if (!val) return "";
      if (val instanceof Date) return formatDateForInput(val);
      const str = String(val).trim();
      if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.substring(0, 10);
      const parsed = new Date(str);
      return isNaN(parsed.getTime()) ? "" : formatDateForInput(parsed);
    };

    const transactions = [];

    // Map approved services and unpack shared service allocations
    rawServices.forEach((s) => {
      const isShared = s.isShared === true && Array.isArray(s.shares) && s.shares.length > 0;
      const isHospitalTarget = String(s.targetType || "").toLowerCase() === "hospital";
      const matchedDoc = s.targetId
        ? (isHospitalTarget ? (hospitalMap.get(String(s.targetId)) || doctorMap.get(String(s.targetId))) : (doctorMap.get(String(s.targetId)) || hospitalMap.get(String(s.targetId))))
        : null;
      const sDate = safeDateSub(s.date || s.serviceDate || s.executionDate || s.createdAt || (s.history && s.history[0]?.at) || "");

      if (isShared) {
        // Iterate through each share allocation independently using unified getShareMoneyState
        s.shares.forEach((sh, shIdx) => {
          const moneyState = (window.ActivitiesCore && typeof window.ActivitiesCore.getShareMoneyState === "function")
            ? window.ActivitiesCore.getShareMoneyState(s, sh)
            : (() => {
                const pSt = String(s.status || "").toLowerCase();
                const shSt = String(sh && sh.status || "").toLowerCase();
                if (pSt === "rejected" || pSt === "cancelled" || pSt === "canceled" || shSt === "rejected" || shSt === "cancelled" || shSt === "canceled") return "excluded";
                return (shSt === "approved" || shSt === "accepted") ? "approved" : "pending";
              })();
          if (moneyState !== "approved") return;

          const shareCost = (window.ActivitiesCore && typeof window.ActivitiesCore.getShareCost === "function")
            ? window.ActivitiesCore.getShareCost(s, sh)
            : Math.round(((sh.shareAmount !== undefined && sh.shareAmount !== null)
                ? Number(sh.shareAmount)
                : (sh.sharePercent ? (Number(s.cost || s.amount || 0) * Number(sh.sharePercent)) / 100 : Number(sh.cost || 0))) * 100) / 100;
          if (shareCost <= 0) return;

          const shareRepId = sh.repId || null;
          const shareLineId = sh.lineId || s.lineId || (matchedDoc ? matchedDoc.lineId : null);
          const shareAreaId = sh.areaId || s.areaId || (matchedDoc ? matchedDoc.areaId : null);

          if (!isTxInScope(scope, { doctorId: s.targetId, repId: shareRepId, areaId: shareAreaId, lineId: shareLineId, department: s.department, isShared: true, txDate: sDate })) {
            return;
          }

          const categoryName = determineCategoryName(s.category || s.title || s.type || "Other Requests");
          const splitLabel = sh.sharePercent ? ` (Shared: ${sh.sharePercent}%)` : " (Shared)";
          transactions.push({
            id: `${s.id}_sh_${shIdx}`,
            serviceId: s.id,
            source: "service",
            date: sDate,
            targetId: s.targetId || null,
            targetName: s.targetName || "",
            targetType: s.targetType || "doctor",
            category: categoryName,
            title: (s.title || s.notes || "Service") + splitLabel,
            cost: shareCost,
            repId: shareRepId,
            lineId: shareLineId,
            areaId: shareAreaId,
            notes: s.notes || "",
            attachmentBase64: s.attachmentBase64 || null,
            status: "approved",
            isShared: true,
            sharePercent: sh.sharePercent,
            shareAmount: shareCost,
          });
        });
        return;
      }

      // Standard non-shared service
      const st = String(s.status || "").toLowerCase();
      if (st !== "approved" && st !== "accepted") return;

      const cost = Math.round(Number(s.cost || s.amount || 0) * 100) / 100;
      if (cost <= 0) return;

      const sLineId = s.lineId || (matchedDoc ? matchedDoc.lineId : null);
      const sAreaId = s.areaId || (matchedDoc ? matchedDoc.areaId : null);
      const sRepId = s.requesterId || s.repId || null;

      if (!isTxInScope(scope, { doctorId: s.targetId, repId: sRepId, areaId: sAreaId, lineId: sLineId, department: s.department, txDate: sDate })) {
        return;
      }

      const categoryName = determineCategoryName(s.category || s.title || s.type || "Other Requests");

      transactions.push({
        id: s.id,
        serviceId: s.id,
        source: "service",
        date: sDate,
        targetId: s.targetId || null,
        targetName: s.targetName || "",
        targetType: s.targetType || "doctor",
        category: categoryName,
        title: s.title || s.notes || "Service",
        cost: cost,
        repId: sRepId,
        lineId: sLineId,
        areaId: sAreaId,
        notes: s.notes || "",
        attachmentBase64: s.attachmentBase64 || null,
        status: s.status || "approved",
        isShared: false,
      });
    });

    // Also scan activities for approved event activities with cost and attended doctors
    if (window.store && window.store.activities && typeof window.store.activities.getAllForUser === "function") {
      const allUsers = readStoreList("users", "users");
      const relevantUsers = (scope.isAdmin || scope.isHR)
        ? allUsers
        : allUsers.filter((u) => {
            if (scope.allowedRepIds.has(u.id)) return true;
            if (scope.isMarketingOnly) {
              const uDyn = typeof window.getUserLines === "function" ? (window.getUserLines(u.id) || []).map((l) => l && l.id).filter(Boolean) : [];
              const uLines = uDyn.length > 0 ? uDyn : (Array.isArray(u.lineIds) && u.lineIds.length > 0 ? u.lineIds : (u.lineId ? [u.lineId] : []));
              return uLines.some((lid) => scope.allowedLineIds.has(lid));
            }
            return false;
          });

      relevantUsers.forEach((u) => {
        const userActivities = window.store.activities.getAllForUser(u.id) || {};
        Object.keys(userActivities).forEach((dateStr) => {
          const dayData = userActivities[dateStr];
          if (!dayData) return;
          ["AM", "PM"].forEach((shift) => {
            const act = dayData[shift] || dayData[shift.toLowerCase()];
            if (!act) return;
            const actStatus = String(act.status || "").toLowerCase();
            if (actStatus !== "approved" && actStatus !== "accepted") return;
            if (Number(act.cost) > 0 && Array.isArray(act.doctors) && act.doctors.length > 0) {
              const seenActDocIds = new Set();
              const uniqueDoctors = act.doctors.filter((docRef) => {
                const dId = String(typeof docRef === "object" && docRef !== null ? (docRef.id || "") : (docRef || ""));
                if (!dId || seenActDocIds.has(dId)) return false;
                seenActDocIds.add(dId);
                return true;
              });
              if (uniqueDoctors.length === 0) return;
              const totalActCost = Math.round(Number(act.cost) * 100) / 100;
              const perDoctorCost = Math.round((totalActCost / uniqueDoctors.length) * 100) / 100;
              const catName = determineCategoryName(act.activityType || act.type || "Event");
              const uDynLines = typeof window.getUserLines === "function" ? (window.getUserLines(u.id) || []) : [];
              const actLineId = act.lineId
                || u.lineId
                || (Array.isArray(u.lineIds) && u.lineIds.length === 1 ? u.lineIds[0] : null)
                || (uDynLines.length === 1 && uDynLines[0] ? uDynLines[0].id : null);
              const actAreaId = act.areaId || u.areaId || null;
              const normDate = safeDateSub(dateStr);
              let sumBeforeLast = 0;
              uniqueDoctors.forEach((docRef, docIdx) => {
                const docCost = docIdx === uniqueDoctors.length - 1
                  ? Math.round((totalActCost - sumBeforeLast) * 100) / 100
                  : perDoctorCost;
                sumBeforeLast = Math.round((sumBeforeLast + docCost) * 100) / 100;
                const docId = typeof docRef === "object" ? docRef.id : docRef;
                const docName = typeof docRef === "object" ? docRef.name : "";

                if (!isTxInScope(scope, { doctorId: docId, repId: u.id, areaId: actAreaId, lineId: actLineId, department: act.department, txDate: normDate })) {
                  return;
                }

                transactions.push({
                  id: `act_${u.id}_${dateStr}_${shift}_${docId}`,
                  source: "activity",
                  date: normDate,
                  targetId: docId,
                  targetName: docName,
                  targetType: "doctor",
                  category: catName,
                  title: act.notes || act.title || catName,
                  cost: docCost,
                  repId: u.id,
                  lineId: actLineId,
                  areaId: actAreaId,
                  notes: act.notes || "",
                  status: act.status || "approved",
                });
              });
            }
          });
        });
      });
    }

    return transactions;
  }

  /**
   * Normalizes category names into standardized headers using word-boundary matching
   */
  function determineCategoryName(raw) {
    if (!raw) return "Other Requests";
    const str = String(raw).trim();
    const lower = str.toLowerCase();

    if (str === "Round Table Discussion" || /\b(round[\s-]?table|rtd)\b/i.test(lower)) {
      return "Round Table Discussion";
    }
    if (str === "Medical Conference" || /\b(conference|congress|symposium)\b/i.test(lower)) {
      return "Medical Conference";
    }
    if (str === "Group Meeting" || /\b(group[\s-]?meeting|meeting)\b/i.test(lower)) {
      return "Group Meeting";
    }
    if (str === "Local Event" || /\b(local[\s-]?event|event|seminar)\b/i.test(lower)) {
      return "Local Event";
    }
    if (str === "Clinical Workshop" || /\b(training|workshop)\b/i.test(lower)) {
      return "Clinical Workshop";
    }
    if (str === "Clinic Equipment" || /\b(equipment|device|supplies)\b/i.test(lower)) {
      return "Clinic Equipment";
    }
    if (str === "Patient Materials" || /\b(flyer|booklet|print|brochure|patient)\b/i.test(lower)) {
      return "Patient Materials";
    }
    if (str === "Audio-visual (AV)" || /\b(av|audio[\s-]?visual|webinar)\b/i.test(lower)) {
      return "Audio-visual (AV)";
    }
    if (str === "Scientific Subscriptions" || /\b(subscription|journal)\b/i.test(lower)) {
      return "Scientific Subscriptions";
    }
    if (str === "Other Requests" || str === "Requests" || /\b(request|requests|other|sample|samples)\b/i.test(lower)) {
      return "Other Requests";
    }

    return str.length > 25 ? str.substring(0, 22) + "..." : str;
  }

  /**
   * Main builder: aggregates transactions per doctor/account and builds the matrix
   */
  function renderAccountsCostingReport() {
    const promptEl = document.getElementById("accountsCostingPromptContainer");
    const resultsEl = document.getElementById("accountsCostingResultsContainer");
    const user = getCurrentUser();
    if (!user) {
      if (promptEl) {
        promptEl.style.display = "block";
        const promptText = (window.ActivitiesCore?.t ? window.ActivitiesCore.t("signInCostingPrompt") : null) || "Please sign in with an authorized account to view costing data.";
        promptEl.innerHTML = `<div style="text-align: center; padding: 40px; color: var(--text-muted);"><p>${safeEscapeHTML(promptText)}</p></div>`;
      }
      if (resultsEl) resultsEl.style.display = "none";
      return;
    }
    if (promptEl) promptEl.style.display = "none";
    if (resultsEl) resultsEl.style.display = "block";
    const scope = resolveUserCostingScope(user);

    const fromVal = document.getElementById("accountsCostingDateFrom")?.value;
    const toVal = document.getElementById("accountsCostingDateTo")?.value;
    const lineVal = document.getElementById("accountsCostingLineSelect")?.value;
    const lmVal = document.getElementById("accountsCostingLmSelect")?.value;
    const dmVal = document.getElementById("accountsCostingDmSelect")?.value;
    const repVal = document.getElementById("accountsCostingRepSelect")?.value;
    const areaVal = document.getElementById("accountsCostingAreaSelect")?.value;
    const classVal = document.getElementById("accountsCostingClassSelect")?.value;
    const specVal = document.getElementById("accountsCostingSpecialtySelect")?.value;
    const onlyWithExpenses = document.getElementById("accountsCostingOnlyWithExpenses")?.checked;

    // Get all master doctors & hospitals
    const allDoctors = readStoreList("doctors", "doctors");
    const allAreas = readStoreList("areas", "areas");
    const allLines = readStoreList("productLines", "productLines");
    const allUsers = readStoreList("users", "users");

    const areaMap = {};
    allAreas.forEach((a) => { areaMap[a.id] = a.name; });

    const lineMap = {};
    allLines.forEach((l) => { lineMap[l.id] = l.name; });

    const userMap = {};
    allUsers.forEach((u) => { userMap[u.id] = u.name || u.username; });

    // Determine LM filtered subordinates and areas if LM filter is applied
    let allowedLmRepIds = null;
    let allowedLmAreaIds = null;
    if (lmVal && lmVal !== "all" && (!scope.isLM || scope.isBU) && !scope.isDM && !scope.isRep) {
      const lmSubUsers = typeof window.getAllSubordinates === "function"
        ? window.getAllSubordinates(lmVal)
        : (() => {
            const directSubs = allUsers.filter((u) => u.managerId === lmVal);
            const dmIds = new Set(directSubs.map((u) => u.id));
            const secondLevel = allUsers.filter((u) => dmIds.has(u.managerId) || dmIds.has(u.dmId));
            return [...directSubs, ...secondLevel];
          })();
      allowedLmRepIds = new Set([lmVal, ...lmSubUsers.map((u) => u.id)]);
      const lmUser = allUsers.find((u) => u.id === lmVal);
      const getLinesForU = (uObj) => {
        if (!uObj) return [];
        const dyn = typeof window.getUserLines === "function" ? (window.getUserLines(uObj.id) || []) : [];
        if (dyn.length > 0) return dyn.map((l) => l && l.id).filter(Boolean);
        return Array.isArray(uObj.lineIds) && uObj.lineIds.length > 0 ? uObj.lineIds : (uObj.lineId ? [uObj.lineId] : []);
      };
      const lmUserLineIds = getLinesForU(lmUser);
      const multiLmLines = new Set(lmUserLineIds.filter((lId) => {
        const lmsOnLine = allUsers.filter((u) => getNormalizedRole(u) === "line_manager" && getLinesForU(u).includes(lId));
        return lmsOnLine.length > 1;
      }));
      allowedLmAreaIds = new Set(allAreas.filter((a) => (a.repId && allowedLmRepIds.has(a.repId)) || (!a.repId && a.lineId && lmUserLineIds.includes(a.lineId) && !multiLmLines.has(a.lineId))).map((a) => a.id));
    }

    // Determine DM filtered subordinates and areas if DM filter is applied
    let allowedDmRepIds = null;
    let allowedDmAreaIds = null;
    if (dmVal && dmVal !== "all" && !scope.isDM && !scope.isRep) {
      const dmSubUsers = typeof window.getAllSubordinates === "function"
        ? window.getAllSubordinates(dmVal)
        : allUsers.filter((u) => u.dmId === dmVal || u.managerId === dmVal || u.id === dmVal);
      allowedDmRepIds = new Set([dmVal, ...dmSubUsers.map((u) => u.id)]);
      const dmUser = allUsers.find((u) => u.id === dmVal);
      const dmUserAreaIds = dmUser ? (dmUser.areaIds || (dmUser.areaId ? [dmUser.areaId] : [])) : [];
      allowedDmAreaIds = new Set(allAreas.filter((a) => (a.repId && allowedDmRepIds.has(a.repId)) || dmUserAreaIds.includes(a.id) || a.dmId === dmVal).map((a) => a.id));
    }

    let repAreaIdsForTx = null;
    if (repVal && repVal !== "all") {
      const repUser = allUsers.find((u) => u.id === repVal);
      const repUserAreas = repUser ? (repUser.areaIds || (repUser.areaId ? [repUser.areaId] : [])) : [];
      repAreaIdsForTx = repVal.startsWith("vacant:") ? new Set([repVal.split(":")[1]]) : new Set(allAreas.filter((a) => a.repId === repVal || repUserAreas.includes(a.id)).map((a) => a.id));
    }

    // Fetch and filter raw transactions strictly within role scope
    const rawTransactions = fetchRawCostingTransactions(scope);
    const filteredTransactions = rawTransactions.filter((tx) => {
      if (fromVal && (!tx.date || tx.date < fromVal)) return false;
      if (toVal && (!tx.date || tx.date > toVal)) return false;
      if (lineVal === "") return false;
      if (lineVal && lineVal !== "all" && (!tx.lineId || tx.lineId !== lineVal)) return false;
      if (repVal && repVal !== "all" && (!tx.repId || tx.repId !== repVal) && (!tx.areaId || !repAreaIdsForTx || !repAreaIdsForTx.has(tx.areaId))) return false;
      if (allowedDmRepIds && (!tx.repId || !allowedDmRepIds.has(tx.repId)) && (!tx.areaId || !allowedDmAreaIds || !allowedDmAreaIds.has(tx.areaId))) return false;
      if (allowedLmRepIds && (!tx.repId || !allowedLmRepIds.has(tx.repId)) && (!tx.areaId || !allowedLmAreaIds || !allowedLmAreaIds.has(tx.areaId))) return false;
      if (areaVal && areaVal !== "all" && (!tx.areaId || tx.areaId !== areaVal)) return false;
      return true;
    });

    // Filter master doctors strictly by user's role scope first, plus any accounts with approved transactions in scope
    // NOTE: Always clone with [...allDoctors] to avoid in-memory store array mutation when pushing synthesized accounts
    let scopedDoctors = [...allDoctors];
    if (!scope.isAdmin) {
      const txDocIds = new Set(filteredTransactions.map((tx) => tx.targetId).filter((id) => id !== null && id !== undefined && id !== "").map(String));
      scopedDoctors = allDoctors.filter((doc) => scope.allowedDoctorIds.has(String(doc.id)) || scope.allowedDoctorIds.has(doc.id) || txDocIds.has(String(doc.id)));
    }

    // Ensure any active transaction target not yet registered in master doctors is synthesized
    const allHospitalsList = readStoreList("hospitals", "hospitals");
    const hospitalLookup = new Map(allHospitalsList.map((h) => [String(h.id), h]));
    const knownDocIds = new Set(scopedDoctors.map((d) => String(d.id)));
    filteredTransactions.forEach((tx) => {
      const tId = String(tx.targetId || "").trim();
      if (tId && !knownDocIds.has(tId)) {
        knownDocIds.add(tId);
        const isHosp = String(tx.targetType || "").toLowerCase() === "hospital" || hospitalLookup.has(tId);
        const hospObj = hospitalLookup.get(tId);
        scopedDoctors.push({
          id: tId,
          name: (hospObj && hospObj.name) || tx.targetName || (isHosp ? `Hospital #${tId}` : `Account #${tId}`),
          clinicName: isHosp ? ((hospObj && hospObj.name) || tx.targetName || `Hospital #${tId}`) : `Account - ${tx.targetName || tId}`,
          class: isHosp ? "Hospital" : "A",
          specialty: isHosp ? "Institutional" : "General",
          lineId: (hospObj && hospObj.lineId) || tx.lineId || "",
          areaId: (hospObj && hospObj.areaId) || tx.areaId || "",
          repId: (hospObj && hospObj.repId) || tx.repId || "",
        });
      }
    });

    // Ensure standard baseline categories exist FIRST to keep column ordering stable
    const defaultBaseline = [
      "Medical Conference",
      "Round Table Discussion",
      "Group Meeting",
      "Local Event",
      "Clinical Workshop",
      "Clinic Equipment",
      "Patient Materials",
      "Audio-visual (AV)",
      "Scientific Subscriptions",
      "Other Requests",
    ];

    const stableCategorySet = new Set(defaultBaseline);
    filteredTransactions.forEach((tx) => {
      if (tx.category) stableCategorySet.add(tx.category);
    });
    CostingState.dynamicCategories = Array.from(stableCategorySet);

    // Group transactions strictly by Doctor ID, only indexing by Name when targetId is completely absent
    const txByTargetId = {};
    const txByTargetName = {};
    filteredTransactions.forEach((tx) => {
      const tId = String(tx.targetId || "").trim();
      if (tId) {
        if (!txByTargetId[tId]) txByTargetId[tId] = [];
        txByTargetId[tId].push(tx);
      } else {
        const rawName = String(tx.targetName || "").trim().toLowerCase();
        const tName = rawName || `unknown||${tx.areaId || ""}||${tx.repId || ""}`;
        if (!txByTargetName[tName]) txByTargetName[tName] = [];
        txByTargetName[tName].push(tx);
      }
    });

    // Build Account Rows from Scoped Doctors
    let accountRows = scopedDoctors.map((doc) => {
      const docAreaName = doc.area || areaMap[doc.areaId] || "Unassigned";
      const docLineName = lineMap[doc.lineId] || "All Lines";
      const docRepName = userMap[doc.repId] || "-";

      // Match strictly by doctor ID first. Only fallback to name if transactions lack an ID
      const matchedTx = [...(txByTargetId[String(doc.id)] || [])];
      const docNameKey = String(doc.name || "").trim().toLowerCase();
      if (txByTargetName[docNameKey] && txByTargetName[docNameKey].length > 0) {
        const remainingSameNameDocs = scopedDoctors.filter((d) => String(d.name || "").trim().toLowerCase() === docNameKey && String(d.id) !== String(doc.id));
        if (remainingSameNameDocs.length > 0) {
          // Disambiguate identical doctor names deterministically by areaId and repId only (never lineId)
          const matched = [];
          const remaining = [];
          txByTargetName[docNameKey].forEach((tx) => {
            const matchArea = doc.areaId && tx.areaId && String(tx.areaId) === String(doc.areaId);
            const matchRep = doc.repId && tx.repId && String(tx.repId) === String(doc.repId);
            const areaCompatible = !doc.areaId || !tx.areaId || matchArea;
            const repCompatible = !doc.repId || !tx.repId || matchRep;
            if (areaCompatible && repCompatible && (matchArea || matchRep)) {
              matched.push(tx);
            } else {
              remaining.push(tx);
            }
          });
          matchedTx.push(...matched);
          txByTargetName[docNameKey] = remaining;
        } else {
          // Single or last doctor with this name: still enforce areaId/repId compatibility so cross-area transactions are not misattributed
          const matched = [];
          const remaining = [];
          txByTargetName[docNameKey].forEach((tx) => {
            const areaCompatible = !doc.areaId || !tx.areaId || String(tx.areaId) === String(doc.areaId);
            const repCompatible = !doc.repId || !tx.repId || String(tx.repId) === String(doc.repId);
            if (areaCompatible && repCompatible) {
              matched.push(tx);
            } else {
              remaining.push(tx);
            }
          });
          matchedTx.push(...matched);
          if (remaining.length > 0) {
            txByTargetName[docNameKey] = remaining;
          } else {
            delete txByTargetName[docNameKey];
          }
        }
      }

      // Calculate totals per dynamic category with financial cent rounding
      const categoryTotals = {};
      CostingState.dynamicCategories.forEach((cat) => { categoryTotals[cat] = 0; });

      let grandTotal = 0;
      matchedTx.forEach((tx) => {
        const cat = tx.category || "Other Requests";
        const txCost = Math.round(Number(tx.cost || 0) * 100) / 100;
        if (categoryTotals[cat] === undefined) categoryTotals[cat] = 0;
        categoryTotals[cat] = Math.round((categoryTotals[cat] + txCost) * 100) / 100;
        grandTotal = Math.round((grandTotal + txCost) * 100) / 100;
      });

      return {
        id: doc.id,
        targetType: doc.targetType || (doc.class === "Hospital" ? "hospital" : "doctor"),
        doctorName: doc.name || "Doctor",
        clinicName: doc.clinicName || doc.workplace || `Clinic - ${doc.name}`,
        classification: doc.class || doc.classification || "A",
        specialty: doc.specialty || "General",
        areaId: doc.areaId || "",
        areaName: docAreaName,
        lineId: doc.lineId || "",
        lineName: docLineName,
        repId: doc.repId || "",
        repName: docRepName,
        categoryTotals: categoryTotals,
        grandTotal: grandTotal,
        transactions: matchedTx,
      };
    });

    // Capture unlinked/general transactions in txByTargetName (e.g. clinics, hospitals, general activities without a doctor profile)
    Object.keys(txByTargetName).forEach((nameKey) => {
      const unlinkedTxs = txByTargetName[nameKey];
      if (!unlinkedTxs || unlinkedTxs.length === 0) return;
      const firstTx = unlinkedTxs[0];
      const categoryTotals = {};
      CostingState.dynamicCategories.forEach((cat) => { categoryTotals[cat] = 0; });
      let grandTotal = 0;
      unlinkedTxs.forEach((tx) => {
        const cat = tx.category || "Other Requests";
        if (categoryTotals[cat] === undefined) categoryTotals[cat] = 0;
        categoryTotals[cat] = Math.round((categoryTotals[cat] + tx.cost) * 100) / 100;
        grandTotal = Math.round((grandTotal + tx.cost) * 100) / 100;
      });
      accountRows.push({
        id: `unlinked_${nameKey}`,
        targetType: firstTx.targetType || "general",
        doctorName: firstTx.targetName || "General / Institutional Account",
        clinicName: firstTx.targetName || "Institutional Account",
        classification: "General",
        specialty: "Institutional",
        areaId: firstTx.areaId || "",
        areaName: firstTx.areaId ? (areaMap[firstTx.areaId] || firstTx.areaId) : "General Territory",
        lineId: firstTx.lineId || "",
        lineName: firstTx.lineId ? (lineMap[firstTx.lineId] || firstTx.lineId) : "General Line",
        repId: firstTx.repId || "",
        repName: firstTx.repId ? (userMap[firstTx.repId] || firstTx.repId) : "-",
        categoryTotals: categoryTotals,
        grandTotal: grandTotal,
        transactions: unlinkedTxs,
      });
    });

    // Apply Filter Bar conditions on accounts
    if (lineVal === "") {
      accountRows = [];
    } else if (lineVal && lineVal !== "all") {
      accountRows = accountRows.filter((r) =>
        r.lineId === lineVal ||
        (r.transactions && r.transactions.some((t) => t.lineId === lineVal))
      );
    }
    if (areaVal && areaVal !== "all") {
      accountRows = accountRows.filter((r) =>
        r.areaId === areaVal ||
        (r.transactions && r.transactions.some((t) => t.areaId === areaVal))
      );
    }
    if (repVal && repVal !== "all") {
      const repUser = allUsers.find((u) => u.id === repVal);
      const repUserAreaIds = repUser ? (repUser.areaIds || (repUser.areaId ? [repUser.areaId] : [])) : [];
      const repAreaIds = repVal.startsWith("vacant:") ? new Set([repVal.split(":")[1]]) : new Set(allAreas.filter((a) => a.repId === repVal || repUserAreaIds.includes(a.id)).map((a) => a.id));
      accountRows = accountRows.filter((r) =>
        r.repId === repVal ||
        (r.areaId && repAreaIds.has(r.areaId)) ||
        (r.transactions && r.transactions.some((t) => t.repId === repVal || (t.areaId && repAreaIds.has(t.areaId))))
      );
    }
    if (dmVal && dmVal !== "all" && !scope.isDM && !scope.isRep) {
      const dmSubUsers = typeof window.getAllSubordinates === "function"
        ? window.getAllSubordinates(dmVal)
        : allUsers.filter((u) => u.dmId === dmVal || u.managerId === dmVal || u.id === dmVal);
      const dmRepIds = new Set([dmVal, ...dmSubUsers.map((u) => u.id)]);
      const dmUser = allUsers.find((u) => u.id === dmVal);
      const dmUserAreaIds = dmUser ? (dmUser.areaIds || (dmUser.areaId ? [dmUser.areaId] : [])) : [];
      const dmAreaIds = new Set(allAreas.filter((a) => (a.repId && dmRepIds.has(a.repId)) || dmUserAreaIds.includes(a.id) || a.dmId === dmVal).map((a) => a.id));
      accountRows = accountRows.filter((r) =>
        dmRepIds.has(r.repId) ||
        (r.areaId && dmAreaIds.has(r.areaId)) ||
        (r.transactions && r.transactions.some((t) => dmRepIds.has(t.repId) || (t.areaId && dmAreaIds.has(t.areaId))))
      );
    }
    if (lmVal && lmVal !== "all" && (!scope.isLM || scope.isBU) && !scope.isDM && !scope.isRep) {
      const lmRepIds = allowedLmRepIds || new Set([lmVal]);
      const lmAreaIds = allowedLmAreaIds || new Set();
      accountRows = accountRows.filter((r) =>
        lmRepIds.has(r.repId) ||
        (r.areaId && lmAreaIds.has(r.areaId)) ||
        (r.transactions && r.transactions.some((t) => lmRepIds.has(t.repId) || (t.areaId && lmAreaIds.has(t.areaId))))
      );
    }
    if (classVal && classVal !== "all") {
      accountRows = accountRows.filter((r) => String(r.classification).toUpperCase() === classVal.toUpperCase());
    }
    if (specVal && specVal !== "all") {
      const specLower = String(specVal).toLowerCase();
      accountRows = accountRows.filter((r) => String(r.specialty || "").toLowerCase() === specLower);
    }
    if (onlyWithExpenses) {
      accountRows = accountRows.filter((r) => r.grandTotal > 0);
    }

    // Save in state
    CostingState.currentRows = accountRows;

    // Filter by search & render table
    filterAndDisplayCostingRows();
  }

  /**
   * Filters by instant search input and renders <thead>, <tbody>, and <tfoot>
   */
  function filterAndDisplayCostingRows() {
    let rows = CostingState.currentRows;
    const term = CostingState.searchTerm;

    if (term) {
      rows = rows.filter((r) =>
        String(r.doctorName || "").toLowerCase().includes(term) ||
        String(r.clinicName || "").toLowerCase().includes(term) ||
        String(r.areaName || "").toLowerCase().includes(term) ||
        String(r.specialty || "").toLowerCase().includes(term)
      );
    }

    CostingState.filteredRows = rows;
    renderCostingTableHeader(CostingState.dynamicCategories);
    renderCostingTableBody(rows, CostingState.dynamicCategories);
    renderCostingTableFooter(rows, CostingState.dynamicCategories);
  }

  /**
   * Renders the dynamic <thead>
   */
  function renderCostingTableHeader(categories) {
    const thead = document.getElementById("accountsCostingThead");
    if (!thead) return;

    const dynamicColsHtml = categories
      .map((cat) => `<th class="costing-th-category">${safeEscapeHTML(cat)}</th>`)
      .join("");

    thead.innerHTML = `
      <tr>
        <th style="width: 45px; text-align: center;">#</th>
        <th style="min-width: 170px;">Clinics / Account Name</th>
        <th style="min-width: 170px;">Doctor Name</th>
        <th style="width: 70px; text-align: center;">Class</th>
        <th style="min-width: 120px;">Specialty</th>
        <th style="min-width: 120px;">Territory / Area</th>
        ${dynamicColsHtml}
        <th class="costing-th-total">Total (EGP)</th>
        <th style="width: 80px; text-align: center;">Details</th>
      </tr>
    `;
  }

  /**
   * Renders the dynamic <tbody>
   */
  function renderCostingTableBody(rows, categories) {
    const tbody = document.getElementById("accountsCostingTbody");
    if (!tbody) return;

    if (!rows || rows.length === 0) {
      const colSpan = 8 + categories.length;
      tbody.innerHTML = `
        <tr>
          <td colspan="${colSpan}" style="text-align: center; padding: 40px; color: var(--text-muted, #6c757d);">
            <div style="font-size: 2rem; margin-bottom: 8px;"><svg style="width:40px;height:40px;stroke:currentColor;fill:none;stroke-width:1.85;" viewBox="0 0 24 24"><rect width="20" height="14" x="2" y="7" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg></div>
            <div style="font-weight: 600; font-size: 1.05rem;">No Accounts Costing Data Found</div>
            <div style="font-size: 0.85rem; margin-top: 4px;">Try adjusting the date range or filters above.</div>
          </td>
        </tr>
      `;
      return;
    }

    const html = rows.map((row, idx) => {
      const dynamicCells = categories.map((cat) => {
        const val = row.categoryTotals[cat] || 0;
        if (val > 0) {
          return `<td class="costing-cell-amount">${formatEGP(val)}</td>`;
        }
        return `<td class="costing-cell-zero">0</td>`;
      }).join("");

      const classBadge = `<span class="badge" style="background: rgba(148, 163, 184, 0.2); color: inherit; font-weight: 700; padding: 3px 8px; border-radius: 4px;">${safeEscapeHTML(row.classification)}</span>`;
      const specBadge = `<span style="color: #10b981; font-weight: 600;">${safeEscapeHTML(row.specialty)}</span>`;
      const totalCell = row.grandTotal > 0
        ? `<strong class="costing-cell-total">${formatEGP(row.grandTotal)}</strong>`
        : `<span class="costing-cell-zero">0</span>`;

      const safeIdAttr = safeEscapeHTML(String(row.id || ""));
      return `
        <tr style="transition: background 0.15s ease;">
          <td style="text-align: center; color: var(--text-muted); font-size: 0.85rem;">${idx + 1}</td>
          <td>
            <div class="costing-clinic-name">${safeEscapeHTML(row.clinicName)}</div>
          </td>
          <td>
            <a href="javascript:void(0)" data-costing-row-id="${safeIdAttr}" class="costing-doctor-link" title="View breakdown ledger">
              ${safeEscapeHTML(row.doctorName)}
            </a>
          </td>
          <td style="text-align: center;">${classBadge}</td>
          <td>${specBadge}</td>
          <td style="color: var(--text-muted); font-size: 0.85rem;">${safeEscapeHTML(row.areaName)}</td>
          ${dynamicCells}
          <td>${totalCell}</td>
          <td style="text-align: center;">
            <button type="button" class="btn btn-sm btn-outline" data-costing-row-id="${safeIdAttr}" style="padding: 3px 8px; font-size: 0.78rem;" title="View Transactions">
              <svg class="btn-svg-icon" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg> Details
            </button>
          </td>
        </tr>
      `;
    }).join("");

    tbody.innerHTML = html;

    if (tbody && typeof tbody.addEventListener === "function" && !tbody._hasCostingDelegation) {
      tbody.addEventListener("click", (e) => {
        const trigger = e.target.closest ? e.target.closest("[data-costing-row-id]") : null;
        if (trigger) {
          e.preventDefault();
          const rowId = trigger.getAttribute("data-costing-row-id");
          if (rowId && typeof window.openAccountsCostingBreakdown === "function") {
            window.openAccountsCostingBreakdown(rowId);
          }
        }
      });
      tbody._hasCostingDelegation = true;
    }
  }

  /**
   * Renders the dynamic <tfoot> summary totals row
   */
  function renderCostingTableFooter(rows, categories) {
    const tfoot = document.getElementById("accountsCostingTfoot");
    if (!tfoot) return;

    if (!rows || rows.length === 0) {
      tfoot.innerHTML = "";
      return;
    }

    // Compute sums per dynamic category
    const categorySums = {};
    categories.forEach((cat) => { categorySums[cat] = 0; });

    let grandOverall = 0;
    rows.forEach((r) => {
      categories.forEach((cat) => {
        categorySums[cat] = Math.round((categorySums[cat] + (r.categoryTotals[cat] || 0)) * 100) / 100;
      });
      grandOverall = Math.round((grandOverall + (r.grandTotal || 0)) * 100) / 100;
    });

    const dynamicFooterCells = categories.map((cat) => {
      const sumVal = categorySums[cat];
      return `<th class="costing-tfoot-category">${formatEGP(sumVal)}</th>`;
    }).join("");

    tfoot.innerHTML = `
      <tr class="costing-tfoot-row">
        <th colspan="6" style="text-align: end; font-size: 0.95rem;">
          Total Summary (${rows.length} Accounts):
        </th>
        ${dynamicFooterCells}
        <th class="costing-tfoot-total">
          ${formatEGP(grandOverall)}
        </th>
        <th></th>
      </tr>
    `;
  }

  /**
   * Opens Breakdown Modal for selected doctor
   */
  function openAccountsCostingBreakdown(doctorId) {
    if (!doctorId) return;
    const row = CostingState.currentRows.find((r) => String(r.id) === String(doctorId));
    if (!row) return;

    CostingState.selectedDoctorForBreakdown = row;

    const modal = document.getElementById("accountsCostingBreakdownModal");
    const nameEl = document.getElementById("modalCostingAccountName");
    const subEl = document.getElementById("modalCostingAccountSub");
    const countEl = document.getElementById("modalCostingCountText");
    const totalEl = document.getElementById("modalCostingTotalText");
    const tbody = document.getElementById("modalCostingTbody");

    if (nameEl) nameEl.textContent = row.doctorName;
    if (subEl) subEl.textContent = `${row.clinicName} • Class ${row.classification} • ${row.specialty} • ${row.areaName}`;
    if (countEl) countEl.textContent = `Total Transactions: ${row.transactions.length}`;
    if (totalEl) totalEl.textContent = `Total Invested: ${formatEGP(row.grandTotal)} EGP`;

    if (tbody) {
      if (row.transactions.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="7" style="text-align: center; padding: 30px; color: var(--text-muted);">
              No transactions recorded for this account in the selected period.
            </td>
          </tr>
        `;
      } else {
        const users = readStoreList("users", "users");
        const uMap = {};
        users.forEach((u) => { uMap[u.id] = u.name || u.username; });

        tbody.innerHTML = row.transactions.map((tx, idx) => {
          const repName = uMap[tx.repId] || tx.repId || "-";
          const isRecorded = String(tx.status || "").toLowerCase() === "recorded";
          const statusLabel = isRecorded ? "Recorded" : "Approved";
          const statusStyle = isRecorded ? "background: #e2e8f0; color: #334155;" : "background: #d4edda; color: #155724;";
          return `
            <tr>
              <td style="text-align: center; font-size: 0.8rem; color: var(--text-muted);">${idx + 1}</td>
              <td>${safeEscapeHTML(tx.date || "-")}</td>
              <td><span class="badge" style="background: #e7f1ff; color: #0c63e4;">${safeEscapeHTML(tx.category)}</span></td>
              <td>
                <div style="font-weight: 600;">${safeEscapeHTML(tx.title)}</div>
                ${tx.notes ? `<small class="text-muted">${safeEscapeHTML(tx.notes)}</small>` : ""}
              </td>
              <td style="text-align: end; font-weight: 700; color: #004085;">${formatEGP(tx.cost)}</td>
              <td>${safeEscapeHTML(repName)}</td>
              <td style="text-align: center;">
                <span class="badge" style="${statusStyle}">${statusLabel}</span>
                ${tx.attachmentBase64 ? `<button type="button" class="btn btn-sm btn-outline-primary" data-receipt-tx-idx="${idx}" style="padding: 1px 7px; font-size: 0.72rem; margin-inline-start: 6px; border-radius: 4px;" title="View Attachment">📄 Receipt</button>` : ""}
              </td>
            </tr>
          `;
        }).join("");

        if (tbody && typeof tbody.addEventListener === "function" && !tbody._hasReceiptDelegation) {
          tbody.addEventListener("click", function (e) {
            const btn = e.target.closest ? e.target.closest("[data-receipt-tx-idx]") : null;
            if (btn) {
              e.preventDefault();
              const idxStr = btn.getAttribute("data-receipt-tx-idx");
              const txIdx = parseInt(idxStr, 10);
              const curRow = CostingState.selectedDoctorForBreakdown;
              const curTx = curRow && curRow.transactions ? curRow.transactions[txIdx] : null;
              if (curTx && curTx.attachmentBase64) {
                const previewFn = window.ActivitiesExpenses?.openReceiptPreviewModal || window.ActivitiesDecisions?.openReceiptPreviewModal;
                if (typeof previewFn === "function") {
                  previewFn(curTx.attachmentBase64, curTx.title || "Receipt Preview");
                } else {
                  const safeUrl = String(curTx.attachmentBase64 || "").trim();
                  const isSafeUrl = /^(data:image\/(jpeg|jpg|png|webp);base64,|data:application\/pdf;base64,|https?:\/\/|\/|\.\/)/i.test(safeUrl);
                  if (!isSafeUrl || /^\s*javascript:/i.test(safeUrl)) {
                    if (typeof window.showToast === "function") {
                      window.showToast("Invalid or unsupported receipt attachment.", "warning");
                    }
                    return;
                  }
                  const resolvedUrl = /^data:/i.test(safeUrl)
                    ? safeUrl
                    : (() => { try { return new URL(safeUrl, window.location.href).href; } catch (e) { return safeUrl; } })();
                  const isPdfUrl = safeUrl.toLowerCase().startsWith("data:application/pdf") || /\.pdf(\?.*)?$/i.test(safeUrl);
                  const isTrustedPdfSrc = (() => {
                    if (safeUrl.toLowerCase().startsWith("data:application/pdf;base64,")) return true;
                    try {
                      const parsed = new URL(resolvedUrl, window.location.href);
                      if (parsed.origin === window.location.origin) return true;
                      if (window.PHARMA_API_BASE) {
                        try { if (parsed.origin === new URL(window.PHARMA_API_BASE).origin) return true; } catch (_e) {}
                      }
                      if (parsed.protocol === "https:" && /\.supabase\.co$/i.test(parsed.hostname)) return true;
                    } catch (_e) {}
                    return false;
                  })();
                  if (isPdfUrl && !isTrustedPdfSrc) {
                    const extWin = window.open(resolvedUrl, "_blank", "noopener,noreferrer");
                    if (!extWin && typeof window.showToast === "function") {
                      window.showToast("Popup blocked by browser. Please allow popups to preview this receipt.", "warning");
                    }
                    return;
                  }
                  if (isPdfUrl && /^data:application\/pdf;base64,/i.test(safeUrl)) {
                    try {
                      const b64 = safeUrl.slice(safeUrl.indexOf(",") + 1);
                      const bin = atob(b64);
                      const bytes = new Uint8Array(bin.length);
                      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                      const blobUrl = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
                      const blobWin = window.open(blobUrl, "_blank", "noopener,noreferrer");
                      setTimeout(() => { try { URL.revokeObjectURL(blobUrl); } catch (_e) {} }, 60000);
                      if (!blobWin && typeof window.showToast === "function") {
                        window.showToast("Popup blocked by browser. Please allow popups to preview this receipt.", "warning");
                      }
                      return;
                    } catch (_e) {}
                  }
                  const win = window.open("", "_blank");
                  if (win) {
                    win.opener = null;
                    win.document.open();
                    win.document.write("<!doctype html><html><head><title>Receipt Preview</title></head><body style='margin:0;'></body></html>");
                    const docBody = win.document.body;
                    if (isPdfUrl) {
                      const iframe = win.document.createElement("iframe");
                      iframe.src = resolvedUrl;
                      iframe.style.width = "100%";
                      iframe.style.height = "100vh";
                      iframe.style.border = "0";
                      docBody.appendChild(iframe);
                    } else {
                      const img = win.document.createElement("img");
                      img.src = resolvedUrl;
                      img.style.maxWidth = "100%";
                      img.style.height = "auto";
                      img.style.display = "block";
                      img.style.margin = "20px auto";
                      docBody.appendChild(img);
                    }
                    win.document.close();
                  } else if (typeof window.showToast === "function") {
                    window.showToast("Popup blocked by browser. Please allow popups to preview this receipt.", "warning");
                  }
                }
              }
            }
          });
          tbody._hasReceiptDelegation = true;
        }
      }
    }

    if (modal) modal.style.display = "flex";
  }

  function closeAccountsCostingBreakdownModal() {
    const modal = document.getElementById("accountsCostingBreakdownModal");
    if (modal) modal.style.display = "none";
  }

  // Accessibility & Dismissal: Close breakdown modal on Escape key or backdrop click
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" || e.keyCode === 27) {
        closeAccountsCostingBreakdownModal();
      }
    });
    document.addEventListener("click", function (e) {
      const modalEl = document.getElementById("accountsCostingBreakdownModal");
      if (modalEl && e.target === modalEl) {
        closeAccountsCostingBreakdownModal();
      }
    });
  }

  /**
   * Exports full dynamic matrix to Excel (.xlsx) using SheetJS
   */
  async function exportAccountsCostingToExcel() {
    if (typeof window.XLSX === "undefined" && window.PharmLazy && window.PharmLazy.loadXLSX) {
      try { await window.PharmLazy.loadXLSX(); } catch (e) {}
    }
    if (typeof window.XLSX === "undefined") {
      if (typeof window.showToast === "function") window.showToast("Excel export library failed to load. Check connection and try again.", "error");
      return;
    }

    const rows = CostingState.filteredRows || CostingState.currentRows;
    const categories = CostingState.dynamicCategories;

    if (!rows || rows.length === 0) {
      if (typeof window.showToast === "function") {
        const msg = (window.ActivitiesCore?.t ? window.ActivitiesCore.t("noDataToExport") : null) || "No data to export.";
        window.showToast(msg, "info");
      }
      return;
    }

    // Sanitize string cells to prevent CSV/Excel Formula Injection (DDE)
    const sanitizeExcelField = (val) => {
      let s = String(val ?? "");
      if (/^[\s]*[=+\-@\t\r]/.test(s)) {
        s = "'" + s;
      }
      return s;
    };

    // Build headers (sanitize dynamic category headers too)
    const headers = [
      "#",
      "Clinic / Account Name",
      "Doctor Name",
      "Class",
      "Specialty",
      "Territory / Area",
      ...categories.map(sanitizeExcelField),
      "Total Cost (EGP)",
    ];

    const data = [headers];

    // Data rows
    rows.forEach((r, idx) => {
      const rowArr = [
        idx + 1,
        sanitizeExcelField(r.clinicName),
        sanitizeExcelField(r.doctorName),
        sanitizeExcelField(r.classification),
        sanitizeExcelField(r.specialty),
        sanitizeExcelField(r.areaName),
      ];
      categories.forEach((cat) => {
        rowArr.push(r.categoryTotals[cat] || 0);
      });
      rowArr.push(r.grandTotal || 0);
      data.push(rowArr);
    });

    // Summary totals row
    const totalsRow = ["TOTAL", "", "", "", "", "Summary"];
    let grandOverall = 0;
    categories.forEach((cat) => {
      let sum = 0;
      rows.forEach((r) => { sum += (r.categoryTotals[cat] || 0); });
      sum = Math.round(sum * 100) / 100;
      totalsRow.push(sum);
      grandOverall = Math.round((grandOverall + sum) * 100) / 100;
    });
    totalsRow.push(grandOverall);
    data.push(totalsRow);

    // Create Sheet and Workbook
    const ws = window.XLSX.utils.aoa_to_sheet(data);
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws, "Accounts_Costing");

    const fromVal = document.getElementById("accountsCostingDateFrom")?.value || "All";
    const toVal = document.getElementById("accountsCostingDateTo")?.value || "All";
    const fileName = `Accounts_Costing_Report_${fromVal}_to_${toVal}.xlsx`;

    window.XLSX.writeFile(wb, fileName);
  }

  // Expose global methods
  window.initAccountsCostingTab = initAccountsCostingTab;
  window.renderAccountsCostingReport = renderAccountsCostingReport;
  window.setAccountsCostingPeriodPreset = setAccountsCostingPeriodPreset;
  window.onAccountsCostingLineChange = onAccountsCostingLineChange;
  window.onAccountsCostingLmChange = onAccountsCostingLmChange;
  window.onAccountsCostingDmChange = onAccountsCostingDmChange;
  window.onAccountsCostingRepChange = onAccountsCostingRepChange;
  window.onAccountsCostingSearchInput = onAccountsCostingSearchInput;
  window.filterAndDisplayCostingRows = filterAndDisplayCostingRows;
  window.resetAccountsCostingFilters = resetAccountsCostingFilters;
  window.openAccountsCostingBreakdown = openAccountsCostingBreakdown;
  window.closeAccountsCostingBreakdownModal = closeAccountsCostingBreakdownModal;
  window.exportAccountsCostingToExcel = exportAccountsCostingToExcel;
  window.CostingState = CostingState;

})(window);
