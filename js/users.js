/**
 * @file users.js
 * @description User Management Module refactored to strictly rely on the Central Store.
 * Responsibility for assigning/unassigning areas is now solely delegated to areas.html
 * to fully support multiple areas per representative without data loss.
 */

const userMgmt = {
  _esc(val) {
    if (typeof window.escapeHtml === "function") return window.escapeHtml(val);
    return String(val === null || val === undefined ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  },

  _rawRole(u) {
    if (!u || !u.role) return "";
    return window.normalizeRole ? window.normalizeRole(u.role) : String(u.role).toLowerCase();
  },

  _isAdminOrHr(user) {
    if (!user || !user.id) return false;
    if (typeof window.hasAnyRole === "function") {
      return window.hasAnyRole(["admin", "hr"], user);
    }
    const r = this._rawRole(user);
    return r === "admin" || r === "hr";
  },

  _isRealAdmin(authUser) {
    if (this._rawRole(authUser) === "admin") return true;
    try {
      const raw = sessionStorage.getItem("impersonating_admin") || localStorage.getItem("impersonating_admin");
      if (!raw) return false;
      const orig = JSON.parse(raw);
      return Boolean(orig && this._rawRole(orig) === "admin");
    } catch (e) {
      return false;
    }
  },

  _sanitizeSessionUser(u) {
    if (!u || typeof u !== "object") return u;
    const { passwordHash, password, ...safeUser } = u;
    return safeUser;
  },

  _userLineIds(u) {
    if (!u) return [];
    return Array.isArray(u.lineIds) && u.lineIds.length > 0 ? u.lineIds : (u.lineId ? [u.lineId] : []);
  },

  get users() {
    if (!window.store || !window.store.users) return [];
    return window.store.users.getAll().map((u) => {
      const code = u.employeeCode || u.code || u.id;
      const email = u.email || "";
      const phone = u.phone || "";
      const status = u.status || "Active";
      return {
        ...u,
        code,
        employeeCode: code,
        email,
        phone,
        status,
        role: this.normalizeRole(u.role),
      };
    });
  },
  get lines() {
    return window.store && window.store.productLines
      ? window.store.productLines.getAll()
      : [];
  },
  get areas() {
    return window.store && window.store.areas
      ? window.store.areas.getAll()
      : [];
  },

  selectedUserId: null,
  editingLineId: null,
  selectedAreaIds: new Set(),
  _delegatedEventsBound: false,

  bindDelegatedEvents() {
    if (this._delegatedEventsBound || typeof document === "undefined") return;
    this._delegatedEventsBound = true;

    const tableBody = document.getElementById("usersTableBody");
    if (tableBody) {
      tableBody.addEventListener("click", (e) => {
        const el = e.target.closest("[data-action]");
        if (!el) return;
        const action = el.dataset.action;
        const uid = el.dataset.userId || "";
        if (action === "openUserTerritoriesModal") {
          e.stopPropagation();
          if (uid) this.openUserTerritoriesModal(uid);
        } else if (action === "impersonateUser" && uid) {
          this.impersonateUser(uid);
        } else if (action === "openEditModal" && uid) {
          this.openEditModal(uid);
        } else if (action === "openResetPwdModal" && uid) {
          this.openResetPwdModal(uid);
        } else if (action === "openDeactivateModal" && uid) {
          this.openDeactivateModal(uid);
        }
      });
    }

    const treeView = document.getElementById("treeView");
    if (treeView) {
      treeView.addEventListener("click", (e) => {
        const el = e.target.closest("[data-action]");
        if (!el) return;
        const action = el.dataset.action;
        const uid = el.dataset.userId || "";
        if (action === "impersonateUser" && uid) {
          e.stopPropagation();
          this.impersonateUser(uid);
        } else if (action === "openUserTerritoriesModal" && uid) {
          e.stopPropagation();
          this.openUserTerritoriesModal(uid);
        }
      });
    }

    const areaDisplayEl = document.getElementById("uAssignedAreasDisplay");
    if (areaDisplayEl) {
      areaDisplayEl.addEventListener("click", (e) => {
        const el = e.target.closest("[data-action='unassignArea']");
        if (!el) return;
        this.unassignArea(el.dataset.areaId || "", el.dataset.userId || "");
      });
    }

    const areaSearchEl = document.getElementById("uAreaSearchInput");
    if (areaSearchEl) {
      areaSearchEl.addEventListener("input", () => {
        this.updateAreaDropdown();
      });
    }

    const areaContainerEl = document.getElementById("uAreaContainer");
    if (areaContainerEl) {
      areaContainerEl.addEventListener("change", (e) => {
        const cb = e.target.closest(".user-area-cb");
        if (!cb) return;
        if (!this.selectedAreaIds) this.selectedAreaIds = new Set();
        if (cb.checked) {
          this.selectedAreaIds.add(cb.value);
          if (this.pendingUnassignedAreaIds) this.pendingUnassignedAreaIds.delete(cb.value);
        } else {
          this.selectedAreaIds.delete(cb.value);
          if (this.pendingUnassignedAreaIds) this.pendingUnassignedAreaIds.add(cb.value);
        }
        this.updateSelectedAreasBadge();
        const uid = document.getElementById("userId")?.value || null;
        this.renderAssignedAreasDisplay(uid);
      });
    }

    const lineFiltersEl = document.getElementById("territoriesModalLineFilters");
    if (lineFiltersEl) {
      lineFiltersEl.addEventListener("click", (e) => {
        const el = e.target.closest("[data-action='setTerritoriesLineFilter']");
        if (!el) return;
        this.setTerritoriesLineFilter(el.dataset.lineKey || "all");
      });
    }
  },

  init() {
    const user = (typeof window.requireAuth === "function" ? window.requireAuth() : (window.checkAuth && window.checkAuth())) || null;
    if (!this._isAdminOrHr(user)) {
      if (typeof showToast === "function") {
        showToast(
          "Access Denied: Admins & HR only.",
          "error"
        );
      }
      window.location.replace("index.html");
      return;
    }
    if (window.translations) {
      window.translations.en = {
        ...(window.translations.en || {}),
        ...userTranslations.en,
      };
    } else {
      window.translations = userTranslations;
    }
if (typeof renderSidebar === "function") {
      renderSidebar("users");
    }

    this.loadDemoData();
    this.initLines();
    if (window.store && window.store.areas && typeof window.store.areas.ensureAllLinesSeeded === "function") {
      window.store.areas.ensureAllLinesSeeded();
    }
    this.populateDropdowns();
    try { localStorage.removeItem("pharma_custom_titles"); localStorage.removeItem("pharma_hierarchy_levels"); } catch (e) {}

    const searchInput = document.getElementById("searchUser");
    if (searchInput) searchInput.addEventListener("input", () => this.render());

    const filterRole = document.getElementById("filterRole");
    if (filterRole) filterRole.addEventListener("change", () => this.render());

    document.addEventListener("languageChanged", (e) => {
      const lang = e.detail?.lang || e.detail;
      const lbl = document.getElementById("langLabel");
      if (lbl) lbl.textContent = "English";
      this.render();
    });

    document.addEventListener("pharma:storage:synced", () => {
      this.render();
    });

    this.bindDelegatedEvents();
    this.render();
  },

  _modalInstances: {},
  _getModalInstance(id) {
    if (this._modalInstances[id]) return this._modalInstances[id];
    const el = document.getElementById(id);
    if (!el) return null;

    let instance = null;
    if (window.bootstrap && window.bootstrap.Modal) {
      instance = typeof bootstrap.Modal.getOrCreateInstance === "function"
        ? bootstrap.Modal.getOrCreateInstance(el)
        : (bootstrap.Modal.getInstance(el) || new bootstrap.Modal(el));
    }
    if (instance) this._modalInstances[id] = instance;

    if (id === "linesModal") {
      el.addEventListener("hidden.bs.modal", () => {
        if (this.returnToUserModal || this.returnToUserModalFromSub) {
          this.returnToUserModal = false;
          this.returnToUserModalFromSub = false;
          this.populateDropdowns();
          const userModalInstance = this._getModalInstance("userModal");
          if (userModalInstance) userModalInstance.show();
        }
      });
    }
    return instance;
  },

  showModal(type) {
    const idMap = {
      user: "userModal",
      resetPwd: "resetPwdModal",
      deactivate: "deactivateModal",
      lines: "linesModal",
      userTerritories: "userTerritoriesModal",
    };
    const id = idMap[type];
    if (!id) return;
    if (type === "lines") {
      const userModalEl = document.getElementById("userModal");
      if (userModalEl && userModalEl.classList.contains("show")) {
        this.returnToUserModal = true;
        this.returnToUserModalFromSub = true;
        this._getModalInstance("userModal")?.hide();
      }
    }
    const instance = this._getModalInstance(id);
    if (instance) instance.show();
  },

  closeModal(type) {
    if (type === "user" && this.pendingUnassignedAreaIds) {
      this.pendingUnassignedAreaIds.clear();
    }
    const idMap = {
      user: "userModal",
      resetPwd: "resetPwdModal",
      deactivate: "deactivateModal",
      lines: "linesModal",
      userTerritories: "userTerritoriesModal",
    };
    const id = idMap[type];
    if (!id) return;
    const el = document.getElementById(id);
    const instance = this._getModalInstance(id);
    if (instance) {
      instance.hide();
    } else if (el && window.bootstrap && window.bootstrap.Modal) {
      const bsInst = typeof bootstrap.Modal.getInstance === "function" ? bootstrap.Modal.getInstance(el) : null;
      if (bsInst) bsInst.hide();
    }
  },

  initLines() {
    if (!window.store) return;
    const compSettings = (window.store.companySettings ? window.store.companySettings.get() : (window.MASTER_DATA && window.MASTER_DATA.companySettings)) || {};
    if (window.DEMO_MODE === true && !compSettings.isProductionLaunched && this.lines.length === 0) {
      window.store.productLines.save({
        id: "line_1790626000001",
        name: "Cardio Line",
        desc: "Cardiology & Hypertension",
        status: "Active",
      });
      window.store.productLines.save({
        id: "line_1790626000002",
        name: "Neuro Line",
        desc: "Neurology & CNS",
        status: "Active",
      });
      window.store.productLines.save({
        id: "line_1790626000003",
        name: "Derma Line",
        desc: "Dermatology & Skin Care",
        status: "Active",
      });
    }
    this.populateDropdowns();
  },

  loadDemoData() {
    // Cloud-first / Bootstrap Admin architecture: no hardcoded demo employees are seeded locally.
    return;
  },

  openResetPwdModal(id) {
    const authUser = (window.checkAuth && window.checkAuth()) || {};
    const isRealAdmin = this._isRealAdmin(authUser);
    if (!isRealAdmin) {
      if (typeof showToast === "function") showToast("Permission Denied: Only Administrator can reset passwords.", "error");
      return;
    }
    this.selectedUserId = id;
    const user = this.users.find((u) => u.id === id) || (window.store && window.store.users && window.store.users.getById(id));
    const nameEl = document.getElementById("resetPwdUserName");
    if (nameEl) nameEl.textContent = user ? user.name : "this user";
    this.showModal("resetPwd");
  },
  async confirmResetPassword() {
    if (!this.selectedUserId) return;
    const authUser = (window.checkAuth && window.checkAuth()) || {};
    const isRealAdmin = this._isRealAdmin(authUser);
    if (!isRealAdmin) {
      this.closeModal("resetPwd");
      if (typeof showToast === "function") showToast("Permission Denied: Only Administrator can reset passwords.", "error");
      return;
    }

    const rawUser = (window.store && window.store.users && typeof window.store.users.getById === "function"
      ? window.store.users.getById(this.selectedUserId)
      : null) || (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.users)
      ? window.MASTER_DATA.users.find((u) => u.id === this.selectedUserId)
      : null);
    const uiUser = this.users.find((u) => u.id === this.selectedUserId);
    const targetUser = rawUser || uiUser;
    if (!targetUser) {
      this.closeModal("resetPwd");
      return;
    }

    const targetEmail = (targetUser.email || "").trim().toLowerCase();
    if (!targetEmail) {
      this.closeModal("resetPwd");
      if (typeof showToast === "function") showToast("User does not have a valid email address.", "error");
      return;
    }

    let resetSuccessMsg = `Password reset initiated for ${targetEmail}.`;
    if (window.USE_SUPABASE_BACKEND && window.PHARMA_API_BASE) {
      if (navigator.onLine === false) {
        this.closeModal("resetPwd");
        if (typeof showToast === "function") showToast("Internet connection required to reset password on server.", "error");
        return;
      }
      try {
        const jwt = (typeof sessionStorage !== "undefined" && sessionStorage.getItem("pharma_jwt")) ||
          (typeof localStorage !== "undefined" && localStorage.getItem("pharma_jwt"));
        const res = await fetch(`${window.PHARMA_API_BASE}/api/users/${encodeURIComponent(targetUser.id)}/reset-password`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}) },
          body: JSON.stringify({ email: targetEmail })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          this.closeModal("resetPwd");
          if (typeof showToast === "function") showToast(data.error || "Failed to reset password on server.", "error");
          return;
        }
        resetSuccessMsg = data.resetToken
          ? `One-time reset token generated for ${targetEmail} (valid 30m).`
          : `Password reset initiated for ${targetEmail} via Backend API.`;
      } catch (apiResetErr) {
        this.closeModal("resetPwd");
        if (typeof showToast === "function") showToast("Network error while resetting password.", "error");
        return;
      }
    } else if (typeof firebase !== "undefined" && typeof firebase.auth === "function" && navigator.onLine !== false) {
      try {
        if ((!firebase.apps || !firebase.apps.length) && window.firebaseConfig) {
          firebase.initializeApp(window.firebaseConfig);
        }
        await firebase.auth().sendPasswordResetEmail(targetEmail);
        resetSuccessMsg = `Password reset email sent to ${targetEmail} via Firebase Auth.`;
      } catch (resetErr) {
        this.closeModal("resetPwd");
        const msg = (resetErr && resetErr.message) ? resetErr.message : "Failed to send Firebase password reset email.";
        if (typeof showToast === "function") showToast(msg, "error");
        return;
      }
    }

    targetUser.mustChangePassword = true;
    delete targetUser.password;
    if (uiUser && uiUser !== targetUser) {
      uiUser.mustChangePassword = true;
      delete uiUser.password;
    }

    if (window.store && window.store.users && typeof window.store.users.save === "function") {
      window.store.users.save(targetUser);
    } else if (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.users)) {
      const idx = window.MASTER_DATA.users.findIndex((u) => u.id === targetUser.id);
      if (idx !== -1) window.MASTER_DATA.users[idx] = { ...window.MASTER_DATA.users[idx], mustChangePassword: true };
    }

    this.closeModal("resetPwd");
    showToast(resetSuccessMsg, "success");
  },

  openDeactivateModal(id) {
    const authUser = (window.checkAuth && window.checkAuth()) || null;
    if (!this._isAdminOrHr(authUser)) {
      if (typeof showToast === "function") showToast("Permission Denied: Admins & HR only.", "error");
      return;
    }
    this.selectedUserId = id;
    const storeUser = window.store && window.store.users ? window.store.users.getById(id) : null;
    const user = storeUser || this.users.find((u) => u.id === id);
    if (!user) return;
    if (!this._isRealAdmin(authUser) && this._rawRole(user) === "admin") {
      if (typeof showToast === "function") showToast("Permission Denied: HR cannot deactivate or activate Administrator accounts.", "error");
      return;
    }
    if (String(id) === String(authUser.id) && (user.status || "Active") === "Active") {
      if (typeof showToast === "function") showToast("You cannot deactivate your own active account.", "warning");
      return;
    }
    const isActivating = (user.status || "Active") !== "Active";

    if (document.getElementById("deactivateModalTitle")) {
      document.getElementById("deactivateModalTitle").textContent = isActivating
        ? "Activate User"
        : "Deactivate User";
      document.getElementById("deactivateModalTitle").className = isActivating
        ? "modal-title fw-bold text-success"
        : "modal-title fw-bold text-danger";
    }
    if (document.getElementById("deactivateModalBody")) {
      document.getElementById("deactivateModalBody").textContent = isActivating
        ? "Are you sure you want to reactivate this user account?"
        : "Are you sure you want to deactivate this user? They will no longer be able to log in.";
    }
    if (document.getElementById("deactivateConfirmBtn")) {
      document.getElementById("deactivateConfirmBtn").textContent = isActivating
        ? "Activate"
        : "Deactivate";
      document.getElementById("deactivateConfirmBtn").className = isActivating
        ? "btn btn-success px-4"
        : "btn btn-danger px-4";
    }
    this.showModal("deactivate");
  },

  async confirmDeactivate() {
    const authUser = (window.checkAuth && window.checkAuth()) || null;
    if (!this._isAdminOrHr(authUser)) {
      if (typeof showToast === "function") showToast("Permission Denied: Admins & HR only.", "error");
      return;
    }
    if (!this.selectedUserId) return;
    if (!window.store || !window.store.users) {
      this.closeModal("deactivate");
      if (typeof showToast === "function") showToast("Data store is not ready. Please reload the page.", "error");
      return;
    }
    const rawUser = window.store.users.getById(this.selectedUserId);
    if (rawUser) {
      if (!this._isRealAdmin(authUser) && this._rawRole(rawUser) === "admin") {
        this.closeModal("deactivate");
        if (typeof showToast === "function") showToast("Permission Denied: HR cannot modify Administrator status.", "error");
        return;
      }
      const willBeInactive = (rawUser.status || "Active") === "Active";
      if (willBeInactive && String(rawUser.id) === String(authUser.id)) {
        this.closeModal("deactivate");
        if (typeof showToast === "function") showToast("You cannot deactivate your own active account.", "warning");
        return;
      }
      const nextStatus = willBeInactive ? "Inactive" : "Active";

      if (window.USE_SUPABASE_BACKEND && window.PHARMA_API_BASE) {
        if (navigator.onLine === false) {
          this.closeModal("deactivate");
          if (typeof showToast === "function") showToast("Internet connection required to update user status on server.", "error");
          return;
        }
        try {
          const jwt = (typeof sessionStorage !== "undefined" && sessionStorage.getItem("pharma_jwt")) ||
            (typeof localStorage !== "undefined" && localStorage.getItem("pharma_jwt"));
          if (!jwt) {
            this.closeModal("deactivate");
            if (typeof showToast === "function") showToast("Session token missing. Please log in again.", "error");
            return;
          }
          const stRes = await fetch(`${window.PHARMA_API_BASE}/api/users/${encodeURIComponent(rawUser.id)}/status`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
            body: JSON.stringify({ status: nextStatus, email: rawUser.email || "" })
          });
          if (!stRes.ok) {
            const errBody = await stRes.json().catch(() => ({}));
            this.closeModal("deactivate");
            if (typeof showToast === "function") showToast(errBody.error || "Failed to update user status on server.", "error");
            return;
          }
        } catch (stErr) {
          this.closeModal("deactivate");
          if (typeof showToast === "function") showToast("Network error while updating user status.", "error");
          return;
        }
      }

      const updatedUserPayload = { ...rawUser, status: nextStatus };

      const allSystemUsers = (window.MASTER_DATA && window.MASTER_DATA.users) || [];
      let hasSubordinateUpdates = false;

      if (willBeInactive) {
        const assignedAreas = window.store.areas ? window.store.areas.getByRep(rawUser.id) : [];
        assignedAreas.forEach((assignedArea) => {
          updatedUserPayload.vacantArea = assignedArea.name;
          window.store.areas.unassignRep(assignedArea.id);
        });
        updatedUserPayload.area = null;
        updatedUserPayload.areaId = null;
        updatedUserPayload.areaIds = [];

        this.lines.forEach((l) => {
          if (l.lineManagerId === rawUser.id) {
            l.previousLineManagerId = rawUser.id;
            l.lineManagerId = null;
            window.store.productLines.save(l);
          }
        });

        const updatedSubs = [];
        allSystemUsers.forEach((u) => {
          if (u.managerId === rawUser.id || u.dmId === rawUser.id) {
            const nextSub = { ...u };
            if (!nextSub.previousManagerId) nextSub.previousManagerId = rawUser.id;
            if (nextSub.managerId === rawUser.id) nextSub.managerId = rawUser.managerId || null;
            if (nextSub.dmId === rawUser.id) nextSub.dmId = null;
            hasSubordinateUpdates = true;
            updatedSubs.push(nextSub);
          }
        });
        updatedSubs.forEach((u) => window.store.users.save(u));
      } else {
        this.lines.forEach((l) => {
          if (l.previousLineManagerId === rawUser.id && !l.lineManagerId) {
            l.lineManagerId = rawUser.id;
            delete l.previousLineManagerId;
            window.store.productLines.save(l);
          }
        });

        const restoredSubs = [];
        const isRestoredDm = this._rawRole(rawUser) === "district_manager";
        allSystemUsers.forEach((u) => {
          if (u.previousManagerId === rawUser.id) {
            const nextSub = { ...u, managerId: rawUser.id };
            if (isRestoredDm && this._rawRole(u) === "medical_rep") {
              nextSub.dmId = rawUser.id;
            }
            delete nextSub.previousManagerId;
            hasSubordinateUpdates = true;
            restoredSubs.push(nextSub);
          }
        });
        restoredSubs.forEach((u) => window.store.users.save(u));
      }

      window.store.users.save(updatedUserPayload);
      if (typeof window.store.users.syncAreasFromStore === "function") {
        window.store.users.syncAreasFromStore();
      }

      if (hasSubordinateUpdates && typeof document !== "undefined") {
        document.dispatchEvent(
          new CustomEvent("pharma:store:changed", {
            detail: { entity: "users", action: "bulkUpdate", payload: null },
          }),
        );
      }

      this.render();
      const msg = willBeInactive
        ? "User deactivated. Territory preserved as Vacant and subordinates successfully transferred to upper manager."
        : "User is now Active. Former subordinates successfully restored to their team.";
      showToast(msg, "info");
    }
    this.closeModal("deactivate");
  },

  async impersonateUser(targetUserId) {
    const authUser = (window.checkAuth && window.checkAuth()) || {};
    const originalAdmin = sessionStorage.getItem("impersonating_admin") || localStorage.getItem("impersonating_admin");
    const isRealAdmin = this._isRealAdmin(authUser);

    if (!isRealAdmin) {
      if (typeof showToast === "function") {
        showToast("Permission Denied: Only Admins can log in as other users.", "error");
      }
      return;
    }

    if (authUser.id === targetUserId) {
      if (typeof showToast === "function") {
        showToast("You are already viewing this account.", "info");
      }
      return;
    }

    const targetUser = window.store && window.store.users ? window.store.users.getById(targetUserId) : null;
    if (!targetUser) {
      if (typeof showToast === "function") {
        showToast("Target user not found.", "error");
      }
      return;
    }
    if (String(targetUser.status || "Active").toLowerCase() !== "active" || targetUser.isActive === false) {
      if (typeof showToast === "function") {
        showToast("Cannot log in as an inactive user.", "warning");
      }
      return;
    }

    if (window.USE_SUPABASE_BACKEND && window.PHARMA_API_BASE) {
      const adminJwt = sessionStorage.getItem("impersonating_admin_jwt")
        || localStorage.getItem("impersonating_admin_jwt")
        || sessionStorage.getItem("pharma_jwt")
        || localStorage.getItem("pharma_jwt");
      if (!adminJwt) {
        if (typeof showToast === "function") showToast("Admin session token missing. Please log in again.", "error");
        return;
      }
      try {
          const res = await fetch(`${window.PHARMA_API_BASE}/api/auth/impersonate`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminJwt}` },
            body: JSON.stringify({ targetUserId })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.token) {
            if (typeof showToast === "function") showToast(data.error || "Failed to switch session on server.", "error");
            return;
          }
          const storedAdmin = window.PHARMA_COOKIE_MODE ? window.PHARMA_SESSION_SENTINEL : adminJwt;
          const storedTarget = window.PHARMA_COOKIE_MODE ? window.PHARMA_SESSION_SENTINEL : data.token;
          if (!sessionStorage.getItem("impersonating_admin_jwt")) {
            sessionStorage.setItem("impersonating_admin_jwt", storedAdmin);
            localStorage.setItem("impersonating_admin_jwt", storedAdmin);
          }
          sessionStorage.setItem("pharma_jwt", storedTarget);
          if (localStorage.getItem("pharma_jwt") !== null) {
            localStorage.setItem("pharma_jwt", storedTarget);
          }
        } catch (err) {
          if (typeof showToast === "function") showToast("Network error while switching user session.", "error");
          return;
        }
    }

    // Save the original admin session (without secrets) if not already in impersonation mode
    if (!originalAdmin) {
      const safeAdmin = this._sanitizeSessionUser(authUser);
      sessionStorage.setItem("impersonating_admin", JSON.stringify(safeAdmin));
      localStorage.setItem("impersonating_admin", JSON.stringify(safeAdmin));
    }

    const targetSession = {
      id: targetUser.id,
      email: targetUser.email,
      role: targetUser.role,
      title: targetUser.title || this.normalizeRole(targetUser.role),
      status: targetUser.status || "Active",
      name: targetUser.name,
      nameAr: targetUser.nameAr,
      employeeCode: targetUser.employeeCode || targetUser.code,
      managerId: targetUser.managerId || null,
      dmId: targetUser.dmId || null,
      areaId: targetUser.areaId || null,
      areaIds: Array.isArray(targetUser.areaIds) && targetUser.areaIds.length > 0 ? targetUser.areaIds : (targetUser.areaId ? [targetUser.areaId] : []),
      phone: targetUser.phone || null,
      hireDate: targetUser.hireDate || null,
      leaveBalance: targetUser.leaveBalance || null,
      lineId: targetUser.lineId || null,
      lineIds: this._userLineIds(targetUser),
      productIds: targetUser.productIds || [],
      token: "impersonated_" + Date.now()
    };

    sessionStorage.removeItem("pharma_logged_out");
    sessionStorage.setItem("pharmaUser", JSON.stringify(targetSession));
    localStorage.setItem("pharmaUser", JSON.stringify(targetSession));
    localStorage.setItem("userRole", targetUser.role);
    localStorage.setItem("userId", targetUser.id);
    window.currentUser = targetSession;

    window.location.href = "index.html";
  },
};

window.userMgmt = userMgmt;

document.addEventListener("DOMContentLoaded", () => {
  userMgmt.init();
});

