/**
 * @file workflow-engine.js
 * @description Centralized Enterprise Approval Workflow & Authorization Engine for PharmaCare
 */

(function (window) {
  "use strict";

  const DEFAULT_WORKFLOWS = Object.freeze({
    commercialServices: {
      requireDm: true,
      requireLm: true,
      requireBu: true,
      requireGm: false,
      buThresholdMode: "all",
      buThresholdAmount: 5000,
      autoSkipSubmitterRole: true,
    },
    marketingServices: {
      requirePm: true,
      requireDm: false,
      requireLm: false,
      requireBu: true,
      buThresholdMode: "all",
      buThresholdAmount: 10000,
      autoSkipSubmitterRole: true,
    },
    expenses: {
      requireDm: true,
      requireLm: true,
      requireBu: false,
      requireHr: true,
      requireDisbursement: true,
      requireBuThreshold: false,
      buThresholdAmount: 10000,
      autoSkipSubmitterRole: true,
    },
    leaves: {
      requireDm: true,
      requireLm: true,
      requireBu: false,
      requireHr: true,
      autoSkipSubmitterRole: true,
    },
    plans: {
      requireDm: true,
      requireLm: false,
      requireBu: false,
    },
    relocation: {
      requireDm: true,
      requireLm: false,
      requireBu: false,
    },
  });

  function _getUserLineIds(user) {
    if (!user) return [];
    if (typeof window.getUserLines === "function" && user.id) {
      const derived = window.getUserLines(user.id);
      if (Array.isArray(derived) && derived.length > 0) {
        return derived.map((l) => l && l.id).filter(Boolean);
      }
    }
    if (Array.isArray(user.lineIds) && user.lineIds.length > 0) return user.lineIds.filter(Boolean);
    return user.lineId ? [user.lineId] : [];
  }

  function _isUserActive(user) {
    if (!user) return false;
    return String(user.status || "Active").trim().toLowerCase() === "active";
  }

  const WorkflowEngine = {
    /**
     * Resolves the canonical base role for a user (accounting for custom titles & role codes).
     */
    getUserBaseRole(user) {
      if (!user) return "";
      const rawRole = (user.role || "").toLowerCase();
      if (window.normalizeRole) return window.normalizeRole(rawRole);

      const map = {
        admin: "admin",
        gm: "general_manager",
        general_manager: "general_manager",
        bu: "business_unit",
        business_unit: "business_unit",
        pm: "product_manager",
        product_manager: "product_manager",
        lm: "line_manager",
        line_manager: "line_manager",
        dm: "district_manager",
        district_manager: "district_manager",
        hr: "hr",
        rep: "medical_rep",
        medical_rep: "medical_rep",
      };
      return map[rawRole] || rawRole;
    },

    /**
     * Resolves hierarchy rank level (1 to 5) for any user.
     */
    getUserLevel(user) {
      if (!user) return 1;
      const base = this.getUserBaseRole(user);
      const levelMap = {
        admin: 5,
        general_manager: 5,
        business_unit: 4,
        hr: 4,
        line_manager: 3,
        product_manager: 3,
        district_manager: 2,
        medical_rep: 1,
      };
      return levelMap[base] || 1;
    },

    /**
     * Checks if a user fulfills a specific tier (e.g. "dm", "lm", "bu", "pm", "hr").
     */
    userMatchesTier(user, tier) {
      if (!user) return false;
      const base = this.getUserBaseRole(user);
      switch (tier) {
        case "dm":
          return base === "district_manager";
        case "lm":
          return base === "line_manager";
        case "bu":
          return base === "business_unit";
        case "pm":
          return base === "product_manager";
        case "hr":
          return base === "hr";
        case "gm":
          return base === "general_manager";
        default:
          return base === tier;
      }
    },

    /**
     * Retrieves the active company approval workflows configuration with fallback defaults.
     */
    getWorkflows() {
      try {
        if (window.store && window.store.companySettings) {
          const settings = window.store.companySettings.get();
          if (settings && settings.approvalWorkflows) {
            const raw = settings.approvalWorkflows;
            const canonical = (defaults, cfg) => {
              const out = { ...defaults, ...(cfg || {}) };
              const aliases = {
                requireDM: "requireDm", requireLM: "requireLm", requireBU: "requireBu",
                requirePM: "requirePm", requireHR: "requireHr", requireGM: "requireGm",
                buThreshold: "buThresholdAmount", buRule: "buThresholdMode",
                buThresholdEnabled: "requireBuThreshold", smartSkip: "autoSkipSubmitterRole",
              };
              for (const [from, to] of Object.entries(aliases)) {
                if (cfg && cfg[from] !== undefined && cfg[to] === undefined) out[to] = cfg[from];
              }
              return out;
            };
            return {
              commercialServices: canonical(DEFAULT_WORKFLOWS.commercialServices, raw.commercialServices),
              marketingServices: canonical(DEFAULT_WORKFLOWS.marketingServices, raw.marketingServices),
              expenses: canonical(DEFAULT_WORKFLOWS.expenses, raw.expenses),
              leaves: canonical(DEFAULT_WORKFLOWS.leaves, raw.leaves),
              plans: canonical(DEFAULT_WORKFLOWS.plans, raw.plans),
              relocation: canonical(DEFAULT_WORKFLOWS.relocation, raw.relocation),
            };
          }
        }
      } catch (e) {}
      return DEFAULT_WORKFLOWS;
    },

    _isInHierarchyChain(approverUser, targetUserId) {
      if (!approverUser || !approverUser.id || !targetUserId) return false;
      const allUsers = (window.store && window.store.users && window.store.users.getAll()) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];
      const visited = new Set();
      let curr = allUsers.find((u) => u && u.id === targetUserId);
      while (curr) {
        const nextMgrId = curr.managerId || curr.dmId || null;
        if (!nextMgrId || visited.has(nextMgrId)) break;
        visited.add(nextMgrId);
        if (nextMgrId === approverUser.id) return true;
        curr = allUsers.find((u) => u && u.id === nextMgrId);
      }
      return false;
    },

    /**
     * Resolves hierarchy users (rep, dm, lm, bu, pm) for a specific line, area, and rep.
     */
    resolveHierarchy(lineId, areaId, repId) {
      const allUsers = (window.store && window.store.users && window.store.users.getAll()) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];
      const allAreas = (window.store && window.store.areas && typeof window.store.areas.getAll === "function" ? window.store.areas.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.areas) || [];
      const rep = repId ? allUsers.find((u) => u.id === repId) : null;

      let dmUser = null;
      let lmUser = null;
      let buUser = null;
      let pmUser = null;

      // 1. Resolve DM (direct manager/dmId, vacant area manager, or unambiguous single DM on line)
      const repDirectMgrId = rep ? (rep.managerId || rep.dmId || null) : null;
      if (rep) {
        if (this.userMatchesTier(rep, "dm")) {
          dmUser = rep;
        } else if (rep.dmId) {
          // managerId may point at the LM while dmId names the DM.
          dmUser = allUsers.find((u) => u.id === rep.dmId && this.userMatchesTier(u, "dm") && _isUserActive(u)) || null;
        }
        if (!dmUser && repDirectMgrId) {
          dmUser = allUsers.find((u) => u.id === repDirectMgrId && this.userMatchesTier(u, "dm") && _isUserActive(u)) || null;
        }
      }
      if (!dmUser && areaId) {
        const areaObj = allAreas.find((a) => a && a.id === areaId);
        if (areaObj) {
          const areaMgrId = (typeof window.getAreaManagerId === "function" ? window.getAreaManagerId(areaObj, allUsers) : null) || areaObj.dmId || areaObj.districtManagerId || areaObj.managerId;
          if (areaMgrId) {
            dmUser = allUsers.find((u) => u.id === areaMgrId && this.userMatchesTier(u, "dm") && _isUserActive(u)) || null;
          }
        }
      }
      if (!dmUser && lineId && (!rep || !repDirectMgrId)) {
        const lineDms = allUsers.filter((u) => this.userMatchesTier(u, "dm") && _isUserActive(u) && _getUserLineIds(u).includes(lineId));
        if (lineDms.length === 1) dmUser = lineDms[0];
      }

      // 2. Resolve LM (next managerial escalation, or unambiguous single LM on line)
      if (dmUser && dmUser.managerId) {
        lmUser = allUsers.find((u) => u.id === dmUser.managerId && this.userMatchesTier(u, "lm") && _isUserActive(u)) || null;
      }
      if (!lmUser && rep && repDirectMgrId) {
        lmUser = allUsers.find((u) => u.id === repDirectMgrId && this.userMatchesTier(u, "lm") && _isUserActive(u)) || null;
      }
      if (!lmUser && rep && this.userMatchesTier(rep, "lm")) {
        lmUser = rep;
      }
      const hasDirectHigherMgr = Boolean((dmUser && dmUser.managerId && !lmUser) || (!dmUser && rep && repDirectMgrId && !lmUser));
      if (!lmUser && lineId && !hasDirectHigherMgr) {
        const lineLms = allUsers.filter((u) => this.userMatchesTier(u, "lm") && _isUserActive(u) && _getUserLineIds(u).includes(lineId));
        if (lineLms.length === 1) lmUser = lineLms[0];
      }

      // 3. Resolve BU
      if (lmUser && lmUser.managerId) {
        buUser = allUsers.find((u) => u.id === lmUser.managerId && this.userMatchesTier(u, "bu") && _isUserActive(u));
      } else if (dmUser && dmUser.managerId) {
        buUser = allUsers.find((u) => u.id === dmUser.managerId && this.userMatchesTier(u, "bu") && _isUserActive(u));
      } else if (rep && rep.managerId) {
        buUser = allUsers.find((u) => u.id === rep.managerId && this.userMatchesTier(u, "bu") && _isUserActive(u));
      }
      if (!buUser && lineId) {
        buUser = allUsers.find((u) => this.userMatchesTier(u, "bu") && _isUserActive(u) && _getUserLineIds(u).includes(lineId));
      }
      if (!buUser && !lineId) {
        buUser = allUsers.find((u) => this.userMatchesTier(u, "bu") && _isUserActive(u)) || null;
      }

      // 4. Resolve PM (Product Manager for marketing)
      if (lineId) {
        pmUser = allUsers.find((u) => this.userMatchesTier(u, "pm") && _isUserActive(u) && _getUserLineIds(u).includes(lineId));
      }
      if (!pmUser && !lineId) {
        pmUser = allUsers.find((u) => this.userMatchesTier(u, "pm") && _isUserActive(u)) || null;
      }

      return {
        repId: rep ? rep.id : repId || null,
        dmId: dmUser ? dmUser.id : null,
        lmId: lmUser ? lmUser.id : null,
        buId: buUser ? buUser.id : null,
        pmId: pmUser ? pmUser.id : null,
        dmUser,
        lmUser,
        buUser,
        pmUser,
      };
    },

    /**
     * Builds the ordered sequence of steps for a service request based on its department and cost.
     * Returns array of step objects: [{ role: 'pm', status: 'pending_pm' }, ...]
     */
    getServiceSteps(service) {
      const workflows = this.getWorkflows();
      const isMarketing = service && (service.department === "marketing");
      const cfg = isMarketing ? (workflows.marketingServices || DEFAULT_WORKFLOWS.marketingServices) : (workflows.commercialServices || DEFAULT_WORKFLOWS.commercialServices);
      const cost = Number(service.cost || service.amount || 0);

      const steps = [];

      const threshold10k = (cfg.buThresholdAmount !== undefined && cfg.buThresholdAmount !== null && cfg.buThresholdAmount !== "") ? Number(cfg.buThresholdAmount) : 10000;
      const threshold5k = (cfg.buThresholdAmount !== undefined && cfg.buThresholdAmount !== null && cfg.buThresholdAmount !== "") ? Number(cfg.buThresholdAmount) : 5000;
      if (isMarketing) {
        if (cfg.requirePm !== false) steps.push({ role: "pm", status: "pending_pm" });
        if (cfg.requireDm) steps.push({ role: "dm", status: "pending_dm" });
        if (cfg.requireLm) steps.push({ role: "lm", status: "pending_lm" });
        const needsBu = cfg.requireBu !== false && (cfg.buThresholdMode === "all" || cfg.buThresholdMode === "always" || !cfg.buThresholdMode || (cfg.buThresholdMode === "threshold" && cost >= threshold10k));
        if (needsBu) steps.push({ role: "bu", status: "pending_bu" });
      } else {
        if (cfg.requireDm !== false) steps.push({ role: "dm", status: "pending_dm" });
        if (cfg.requireLm !== false) steps.push({ role: "lm", status: "pending_lm" });
        const needsBu = cfg.requireBu !== false && (cfg.buThresholdMode === "all" || cfg.buThresholdMode === "always" || !cfg.buThresholdMode || (cfg.buThresholdMode === "threshold" && cost >= threshold5k));
        if (needsBu) steps.push({ role: "bu", status: "pending_bu" });
      }

      return steps;
    },

    _allUsers() {
      return (window.store && window.store.users && window.store.users.getAll()) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];
    },

    _applySmartSkip(steps, cfg, submitterBase, moduleKey) {
      if (!cfg || cfg.autoSkipSubmitterRole === false) return steps.slice();
      let remove = [];
      if (submitterBase === "district_manager") remove = ["dm"];
      else if (submitterBase === "line_manager") remove = ["dm", "lm"];
      else if (submitterBase === "product_manager") remove = ["pm", "dm", "lm"];
      else if (submitterBase === "business_unit") remove = ["dm", "lm", "bu", "pm"];
      else if (submitterBase === "hr") remove = ["dm", "lm", "hr"];
      else if (submitterBase === "admin") {
        return moduleKey === "expenses" ? [{ role: "hr", status: "pending_hr" }] : [];
      }
      return steps.filter((step) => !remove.includes(step.role));
    },

    _applyVacancy(steps) {
      const allUsers = this._allUsers();
      if (!Array.isArray(allUsers) || allUsers.length === 0) return steps.slice();
      return steps.filter((step) => allUsers.some((u) => _isUserActive(u) && this.userMatchesTier(u, step.role)));
    },

    _routeToAdmin(submitterUser) {
      const adminUser = this._allUsers().find((u) => this.getUserBaseRole(u) === "admin" && _isUserActive(u) && (!submitterUser || u.id !== submitterUser.id)) || null;
      return { status: "pending_admin", nextApproverId: adminUser ? adminUser.id : null, isFinal: false };
    },

    _resolveInitialSteps(steps, hierarchy, submitterUser) {
      let remaining = steps.slice();
      const hasDirectBuNoLm = Boolean(
        !hierarchy.lmId && hierarchy.buId &&
        ((hierarchy.dmUser && hierarchy.dmUser.managerId === hierarchy.buId) ||
          (!hierarchy.dmUser && submitterUser && submitterUser.managerId === hierarchy.buId))
      );
      // A missing DM/LM chair in this requester's own hierarchy is skipped to
      // the next configured step (the server's vacant-DM decision rule does
      // the same); a configured PM/BU/HR step with nobody to take it stays
      // pending with no approver so submission fails closed.
      while (remaining.length > 0 &&
        ((remaining[0].role === "dm" && !hierarchy.dmId) ||
         (remaining[0].role === "lm" && hasDirectBuNoLm))) {
        remaining.shift();
      }
      if (remaining.length === 0) return this._routeToAdmin(submitterUser);
      const targetStep = remaining[0];
      let approverId = null;
      if (targetStep.role === "dm") approverId = hierarchy.dmId;
      else if (targetStep.role === "lm") approverId = hierarchy.lmId;
      else if (targetStep.role === "bu") approverId = hierarchy.buId;
      else if (targetStep.role === "pm") approverId = hierarchy.pmId;
      else if (targetStep.role === "hr") {
        const hr = this._allUsers().find((u) => this.userMatchesTier(u, "hr") && _isUserActive(u) && (!submitterUser || u.id !== submitterUser.id));
        approverId = hr ? hr.id : null;
      }
      return { status: targetStep.status, nextApproverId: approverId, isFinal: false };
    },

    /**
     * Determines initial status and next approver when a service request is newly submitted.
     * Mirrors the server chain (policyEngine.resolveInitialWorkflowState +
     * vacancy rule); an empty chain parks on Admin (APPROVAL_CHAIN_STRICT).
     */
    resolveInitialServiceStatus(service, submitterUser) {
      const isMarketing = service && (service.department === "marketing");
      const workflows = this.getWorkflows();
      const cfg = isMarketing ? (workflows.marketingServices || DEFAULT_WORKFLOWS.marketingServices) : (workflows.commercialServices || DEFAULT_WORKFLOWS.commercialServices);
      const hierarchy = this.resolveHierarchy(service.lineId, service.areaId, submitterUser ? submitterUser.id : null);
      const submitterBase = this.getUserBaseRole(submitterUser);
      let steps = this._applySmartSkip(this.getServiceSteps(service), cfg, submitterBase, isMarketing ? "marketingServices" : "commercialServices");
      steps = this._applyVacancy(steps);
      return this._resolveInitialSteps(steps, hierarchy, submitterUser);
    },

    getExpenseSteps(expense) {
      const cfg = this.getWorkflows().expenses || DEFAULT_WORKFLOWS.expenses;
      const amount = Number((expense && expense.amount) || 0);
      const threshold = (cfg.buThresholdAmount !== undefined && cfg.buThresholdAmount !== null && cfg.buThresholdAmount !== "")
        ? Number(cfg.buThresholdAmount) : 0;
      const steps = [];
      if (cfg.requireDm !== false) steps.push({ role: "dm", status: "pending_dm" });
      if (cfg.requireLm !== false) steps.push({ role: "lm", status: "pending_lm" });
      if (cfg.requireBu === true || (cfg.requireBuThreshold && amount >= threshold)) {
        steps.push({ role: "bu", status: "pending_bu" });
      }
      if (cfg.requireHr !== false) steps.push({ role: "hr", status: "pending_hr" });
      return steps;
    },

    /**
     * Initial status/next approver for a new expense, from admin Settings
     * (approvalWorkflows.expenses), mirroring the server chain.
     */
    resolveInitialExpenseStatus(expense, submitterUser) {
      const cfg = this.getWorkflows().expenses || DEFAULT_WORKFLOWS.expenses;
      const hierarchy = this.resolveHierarchy(expense && expense.lineId, expense && expense.areaId, submitterUser ? submitterUser.id : null);
      const submitterBase = this.getUserBaseRole(submitterUser);
      let steps = this._applySmartSkip(this.getExpenseSteps(expense), cfg, submitterBase, "expenses");
      steps = this._applyVacancy(steps);
      return this._resolveInitialSteps(steps, hierarchy, submitterUser);
    },

    /**
     * Advances a service request to its next sequential status after approval.
     */
    advanceServiceApproval(service, currentActor) {
      const steps = this.getServiceSteps(service);
      // For cross-line shared service shares, prefer the share's own repId over the parent requesterId
      const hierarchyRepId = ("shareRepId" in service) ? service.shareRepId : (service.repId || service.requesterId);
      const hierarchy = this.resolveHierarchy(service.lineId, service.areaId, hierarchyRepId);
      const currentStatus = String(service.status || "").toLowerCase();

      const actorRole = this.getUserBaseRole(currentActor);
      if (actorRole === "admin") {
        return { nextStatus: "approved", nextApproverId: null, isFinal: true };
      }
      if (currentStatus === "pending_admin") {
        return { nextStatus: "pending_admin", nextApproverId: null, isFinal: false };
      }

      const currentIndex = steps.findIndex((s) => s.status === currentStatus);
      if (currentIndex < 0) {
        return { nextStatus: currentStatus || "pending_admin", nextApproverId: null, isFinal: false };
      }

      let nextIndex = currentIndex + 1;
      const getStepApproverId = (step) => {
        if (!step) return null;
        if (step.role === "dm") return hierarchy.dmId;
        if (step.role === "lm") return hierarchy.lmId;
        if (step.role === "bu") return hierarchy.buId;
        if (step.role === "pm") return hierarchy.pmId;
        return null;
      };

      const hasDirectBuNoLm = Boolean(
        !hierarchy.lmId &&
        hierarchy.buId &&
        hierarchy.dmUser &&
        hierarchy.dmUser.managerId === hierarchy.buId
      );
      if (nextIndex < steps.length && steps[nextIndex].role === "lm" && hasDirectBuNoLm) {
        nextIndex++;
      }

      if (nextIndex >= steps.length) {
        return {
          nextStatus: "approved",
          nextApproverId: null,
          isFinal: true,
        };
      }

      // Fail-closed: do NOT silently skip a configured required tier if its approver is missing
      const nextStep = steps[nextIndex];
      const approverId = getStepApproverId(nextStep);

      return {
        nextStatus: nextStep.status,
        nextApproverId: approverId,
        isFinal: false,
      };
    },

    /**
     * Checks if a user is authorized to approve/reject a service request.
     */
    isServiceAuthorized(service, user, action) {
      if (!user || !service) return false;
      const baseRole = this.getUserBaseRole(user);
      const status = String(service.status || "").toLowerCase();
      const isReject = action === "reject_service";
      const isSelfRequester = service.requesterId === user.id;

      if (status === "rejected" || status === "cancelled" || status === "approved") return false;
      if (baseRole === "admin") return !isSelfRequester;
      if (baseRole === "general_manager") return false;

      // If shared service, check per-share permissions exclusively (never fall through to single-service checks)
      if (service.isShared && Array.isArray(service.shares)) {
        if (this.userMatchesTier(user, "dm")) {
          if (isSelfRequester) return false;
          return service.shares.some((sh) => sh.dmId === user.id && sh.status === "pending_dm");
        }
        if (this.userMatchesTier(user, "lm")) {
          // Allow LM who initiated an intra-line shared service to approve subordinate DM shares at pending_lm (never own share)
          return service.shares.some((sh) =>
            sh.lmId === user.id &&
            sh.status === "pending_lm" &&
            sh.repId !== user.id &&
            (!isSelfRequester || Boolean(sh.dmId && sh.dmId !== user.id))
          );
        }
        if (this.userMatchesTier(user, "bu")) {
          const uLines = _getUserLineIds(user);
          return service.shares.some((sh) => {
            const matchesLine = uLines.length > 0 && uLines.includes(sh.lineId);
            return matchesLine && sh.status === "pending_bu" && sh.repId !== user.id && (!isSelfRequester || Boolean(sh.lmId || sh.dmId));
          });
        }
        if (this.userMatchesTier(user, "pm")) {
          if (isSelfRequester) return false;
          const pmLines = _getUserLineIds(user);
          return service.department === "marketing" && service.shares.some((sh) => {
            const matchesLine = pmLines.length > 0 && pmLines.includes(sh.lineId);
            return matchesLine && sh.status === "pending_pm" && sh.repId !== user.id;
          });
        }
        return false;
      }

      if (isSelfRequester) return false;

      // Single service direct checks
      if (status === "pending_dm" && this.userMatchesTier(user, "dm")) {
        return service.nextApproverId === user.id || (!service.nextApproverId && this._isInHierarchyChain(user, service.requesterId));
      }
      if (status === "pending_lm" && this.userMatchesTier(user, "lm")) {
        return service.nextApproverId === user.id || (!service.nextApproverId && this._isInHierarchyChain(user, service.requesterId));
      }
      if (status === "pending_bu" && this.userMatchesTier(user, "bu")) {
        if (service.nextApproverId === user.id) return true;
        const uLines = _getUserLineIds(user);
        const canApprove = this._isInHierarchyChain(user, service.requesterId);
        const matchesLine = uLines.length > 0 && uLines.includes(service.lineId);
        return canApprove && matchesLine;
      }
      if (status === "pending_pm" && this.userMatchesTier(user, "pm")) {
        if (service.department !== "marketing") return false;
        const pmLines = _getUserLineIds(user);
        const matchesLine = pmLines.length > 0 && pmLines.includes(service.lineId);
        return matchesLine || (service.nextApproverId === user.id && (!service.lineId || pmLines.length === 0));
      }
      if (status === "pending_gm") {
        return false;
      }

      return false;
    },

    /**
     * Resolves the next status for an Expense Claim based on company settings and BU threshold.
     */
    advanceExpenseApproval(expense, currentActor) {
      const workflows = this.getWorkflows();
      const cfg = workflows.expenses || DEFAULT_WORKFLOWS.expenses;
      const amount = Number(expense.amount || 0);
      const currentStatus = String(expense.status || "").toLowerCase();

      const allUsers = (window.store && window.store.users && window.store.users.getAll()) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];
      const requester = allUsers.find((u) => u.id === expense.requesterId);
      const reqLineId = expense.lineId || (requester ? (requester.lineId || (Array.isArray(requester.lineIds) ? requester.lineIds[0] : null)) : null);
      const hierarchy = this.resolveHierarchy(reqLineId, expense.areaId, expense.requesterId);
      const lmId = hierarchy.lmId;
      const buId = hierarchy.buId;
      const hr = allUsers.find((u) => this.userMatchesTier(u, "hr") && _isUserActive(u)) || null;

      const expBuThreshold = (cfg.buThresholdAmount !== undefined && cfg.buThresholdAmount !== null) ? Number(cfg.buThresholdAmount) : 10000;
      const needsBu = (cfg.requireBu === true) || (cfg.requireBuThreshold && amount >= expBuThreshold);
      // Fail-closed: if HR approval is required, return pending_hr with null approver when no active HR exists
      const nextAfterBu = cfg.requireHr !== false
        ? { nextStatus: "pending_hr", nextApproverId: hr ? hr.id : null, isFinal: false }
        : { nextStatus: "approved", nextApproverId: null, isFinal: true };

      if (this.getUserBaseRole(currentActor) === "admin") {
        return { nextStatus: "approved", nextApproverId: null, isFinal: true };
      }

      if (currentStatus === "pending_dm") {
        if (cfg.requireLm !== false) {
          const dmDirectToBu = Boolean(!lmId && buId && hierarchy.dmUser && hierarchy.dmUser.managerId === buId);
          if (dmDirectToBu) {
            return { nextStatus: "pending_bu", nextApproverId: buId, isFinal: false };
          }
          return { nextStatus: "pending_lm", nextApproverId: lmId || null, isFinal: false };
        }
        if (needsBu) {
          return { nextStatus: "pending_bu", nextApproverId: buId || null, isFinal: false };
        }
        return nextAfterBu;
      }

      if (currentStatus === "pending_lm") {
        if (needsBu) {
          return { nextStatus: "pending_bu", nextApproverId: buId || null, isFinal: false };
        }
        return nextAfterBu;
      }

      if (currentStatus === "pending_bu") {
        return nextAfterBu;
      }

      if (currentStatus === "pending_hr") {
        return { nextStatus: "approved", nextApproverId: null, isFinal: true };
      }

      if (currentStatus === "pending_admin" && this.getUserBaseRole(currentActor) === "admin") {
        return { nextStatus: "approved", nextApproverId: null, isFinal: true };
      }

      return { nextStatus: currentStatus || "pending_admin", nextApproverId: null, isFinal: false };
    },

    /**
     * Checks if a user is authorized to approve/reject an expense claim.
     */
    isExpenseAuthorized(expense, user, action) {
      if (!user || !expense) return false;
      const baseRole = this.getUserBaseRole(user);
      const status = String(expense.status || "").toLowerCase();

      if (expense.requesterId === user.id) return false;

      if (action === "disburse_expense") {
        const expCfg = (this.getWorkflows().expenses) || DEFAULT_WORKFLOWS.expenses;
        if (expCfg && expCfg.requireDisbursement === false && baseRole !== "admin") return false;
        return (this.userMatchesTier(user, "hr") || baseRole === "admin") && status === "approved";
      }

      if (status === "rejected" || status === "disbursed" || status === "cancelled" || status === "approved") return false;
      if (baseRole === "admin") return true;
      if (baseRole === "medical_rep" && this.getUserLevel(user) <= 1) return false;
      if (baseRole === "general_manager") return false;

      if (status === "pending_dm") {
        if (!this.userMatchesTier(user, "dm")) return false;
        return expense.nextApproverId === user.id || this._isInHierarchyChain(user, expense.requesterId);
      }
      if (status === "pending_lm") {
        if (!this.userMatchesTier(user, "lm")) return false;
        return expense.nextApproverId === user.id || this._isInHierarchyChain(user, expense.requesterId);
      }
      if (status === "pending_bu") {
        if (!this.userMatchesTier(user, "bu")) return false;
        if (expense.nextApproverId === user.id) return true;
        return this._isInHierarchyChain(user, expense.requesterId);
      }
      if (status === "pending_hr") {
        return this.userMatchesTier(user, "hr");
      }
      if (status === "pending_gm") {
        return baseRole === "admin";
      }

      return false;
    },
  };

  window.WorkflowEngine = WorkflowEngine;
})(window);
