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

};

window.userMgmt = userMgmt;

document.addEventListener("DOMContentLoaded", () => {
  userMgmt.init();
});

