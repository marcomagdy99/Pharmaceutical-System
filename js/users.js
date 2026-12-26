/**
 * @file users.js
 * @description User Management Module refactored to strictly rely on the Central Store.
 * Responsibility for assigning/unassigning areas is now solely delegated to areas.html
 * to fully support multiple areas per representative without data loss.
 */

const userTranslations = {
  en: {
    menu_users: "Users",
    switch_lang: "English",
    logout: "Logout",
    user_management: "User Management",
    total_users_badge: "total users",
    sync_cloud_now: "Sync Cloud",
    add_user: "Add User",
    edit_user: "Edit User",
    total_users: "Total Users",
    stat_admins: "Admins",
    stat_managers: "Managers",
    stat_reps: "Medical Reps",
    search_user_ph: "Search by name, email, or code...",
    role_all: "All Roles",
    role_admin: "Admin",
    role_gm: "General Manager",
    role_bu: "Business Unit",
    role_lm: "Line Manager",
    role_dm: "District Manager",
    role_rep: "Medical Rep",
    role_pm: "Product Manager",
    assigned_products: "Managed Products",
    all_line_products: "All Line Products",
    pm_products_hint: "Select which products this PM manages in the assigned line.",
    view_table: "Table",
    view_tree: "Hierarchy",
    col_user: "User",
    col_code: "Code",
    col_role: "Role",
    col_manager: "Manager",
    col_area: "Area(s)",
    col_status: "Status",
    col_actions: "Actions",
    status_active: "Active",
    status_inactive: "Inactive",
    full_name: "Full Name",
    email: "Email",
    emp_code: "Employee Code",
    password: "Password",
    password_ph: "Leave blank to keep current",
    role: "Role",
    select_role: "Select Role...",
    phone: "Phone",
    hire_date: "Hire Date",
    manager: "Assign Manager",
    select_manager: "Select Manager...",
    area: "Assigned Area(s)",
    product_line: "Assign Product Line",
    cancel: "Cancel",
    save: "Save",
    reset_password_title: "Reset Password",
    reset_password_confirm:
      "Are you sure you want to reset the password for this user? A one-time reset link will be emailed to them.",
    password_required_offline:
      "Please enter an initial password when creating a user in offline mode.",
    confirm_reset: "Reset",
    deactivate_title: "Deactivate User",
    deactivate_confirm:
      "Are you sure you want to deactivate this user? They will no longer be able to log in.",
    confirm_deactivate: "Deactivate",
    activate: "Activate",
    deactivate: "Deactivate",
    none: "None",
    manage_lines: "Manage Sales Lines",
    manage_areas: "Manage Areas",
    add_new_line: "Add New Sales Line",
    save_line: "Save Line",
    line_name: "Line Name",
    active_managers: "Assigned LM",
    close: "Close",
    leaveAllocationTitle: "Leave Balance Allocation (Days)",
    leaveAllocationSub: "Set initial annual, casual, and sick days",
    annualDaysLabel: "Annual (Days)",
    casualDaysLabel: "Casual (Days)",
    sickDaysLabel: "Sick (Days)",
    dailyTargetLabel: "Daily Visits Target",
    dailyTargetHint: "Daily quota for Monthly Record Analysis (SOPs). Company default: 8.0",
    login_as: "Log in as (Preview)",
  },
};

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

  populateDropdowns() {
    const linesContainer = document.getElementById("uProductLinesContainer");
    if (linesContainer) {
      linesContainer.replaceChildren();
      const activeLines = this.lines.filter((l) => (l.status || "Active") === "Active");
      if (activeLines.length === 0) {
        linesContainer.innerHTML = `<span class="text-muted small">No active sales lines</span>`;
      } else {
        activeLines.forEach((l) => {
          const lbl = document.createElement("label");
          lbl.className = "d-flex align-items-center gap-2 mb-1 cursor-pointer";
          lbl.innerHTML = `<input type="checkbox" class="user-line-cb form-check-input" value="${window.escapeHtml(l.id)}">
                         <span class="small fw-semibold user-line-label">${window.escapeHtml(l.name)}</span>`;
          linesContainer.appendChild(lbl);
        });
      }

      document.querySelectorAll(".user-line-cb").forEach((cb) => {
        cb.addEventListener("change", () => {
          this.updateManagerDropdown();
          this.updateAreaDropdown();
          this.renderAssignedAreasDisplay(document.getElementById("userId")?.value || null);
          if (document.getElementById("uRole")?.value === "PM") {
            this.renderPmProducts();
          }
        });
      });
    }

    this.updateAreaDropdown();
  },


  updateSelectedAreasBadge() {
    const badge = document.getElementById("uAreasSelectedBadge");
    if (!badge) return;
    const count = this.selectedAreaIds ? this.selectedAreaIds.size : 0;
    badge.textContent = `${count} selected`;
  },

  updateAreaDropdown(preselectedAreaIds) {
    if (!this.selectedAreaIds) this.selectedAreaIds = new Set();
    if (preselectedAreaIds !== undefined) {
      if (Array.isArray(preselectedAreaIds) || preselectedAreaIds instanceof Set) {
        this.selectedAreaIds = new Set(Array.from(preselectedAreaIds).filter(Boolean));
      } else if (typeof preselectedAreaIds === "string") {
        this.selectedAreaIds = preselectedAreaIds ? new Set([preselectedAreaIds]) : new Set();
      }
    }

    const container = document.getElementById("uAreaContainer");
    const legacySelect = document.getElementById("uArea");
    const searchInput = document.getElementById("uAreaSearchInput");
    if (!container && !legacySelect) return;

    const selectedLineIds = Array.from(
      document.querySelectorAll(".user-line-cb:checked"),
    ).map((cb) => cb.value);

    if (selectedLineIds.length === 0) {
      this.selectedAreaIds.clear();
      if (container) {
        container.innerHTML = `<span class="text-muted small">Select sales line(s) first...</span>`;
      }
      if (searchInput) {
        searchInput.value = "";
        searchInput.disabled = true;
      }
      if (legacySelect) {
        legacySelect.innerHTML = `<option value="">Select sales line(s) first...</option>`;
        legacySelect.value = "";
        legacySelect.disabled = true;
      }
      this.updateSelectedAreasBadge();
      return;
    }

    if (searchInput) searchInput.disabled = false;

    const currentUserId = document.getElementById("userId")?.value || "";
    const pendingUnassigned = this.pendingUnassignedAreaIds || new Set();

    const isAreaAvailable = (a) => {
      if (currentUserId && a.repId === currentUserId && !pendingUnassigned.has(a.id)) {
        return true;
      }
      if (!a.repId || pendingUnassigned.has(a.id)) return true;
      const rep = (this.users || []).find((u) => u.id === a.repId);
      return !rep || (rep.status || "Active") !== "Active";
    };

    const allAreas = this.areas || [];
    const lineAreas = allAreas.filter(
      (a) => !a.lineId || selectedLineIds.includes(a.lineId),
    );
    const availableAreas = lineAreas.filter(isAreaAvailable);

    // Prune any selected area whose line was just unchecked or is no longer available
    const availableIdSet = new Set(availableAreas.map((a) => a.id));
    Array.from(this.selectedAreaIds).forEach((aid) => {
      if (!availableIdSet.has(aid)) this.selectedAreaIds.delete(aid);
    });

    const query = (searchInput ? searchInput.value : "").trim().toLowerCase();
    const matchesSearch = (a) => {
      if (!query) return true;
      const name = String(a.name || a.nameAr || "").toLowerCase();
      const code = String(a.code || "").toLowerCase();
      if (name.includes(query) || code.includes(query)) return true;
      if (Array.isArray(a.bricks)) {
        for (const bn of a.bricks) {
          if (String(bn || "").toLowerCase().includes(query)) return true;
          if (typeof window.findCRMBrick === "function") {
            const crm = window.findCRMBrick(bn);
            if (crm && (
              String(crm.imsName || "").toLowerCase().includes(query) ||
              String(crm.scopeText || "").toLowerCase().includes(query)
            )) {
              return true;
            }
          }
        }
      }
      return false;
    };

    const visibleAreas = availableAreas.filter(matchesSearch);

    if (container) {
      if (availableAreas.length === 0) {
        const emptyMsg = lineAreas.length === 0
          ? "No areas found for selected line(s)"
          : "No unassigned areas available for selected line(s)";
        container.innerHTML = `<span class="text-muted small">${emptyMsg}</span>`;
      } else if (visibleAreas.length === 0) {
        container.innerHTML = `<span class="text-muted small">No unassigned areas match your search</span>`;
      } else {
        const buildCheckboxItem = (a) => {
          const isChecked = this.selectedAreaIds.has(a.id);
          const isOwnCurrent = currentUserId && a.repId === currentUserId && !pendingUnassigned.has(a.id);
          const statusBadge = isOwnCurrent
            ? `<span class="badge bg-primary-subtle text-primary ms-1" style="font-size:0.68rem;">Current</span>`
            : `<span class="badge bg-success-subtle text-success ms-1" style="font-size:0.68rem;">Unassigned</span>`;
          const areaDisplayName = a.name || a.nameAr;
          const bricksArr = Array.isArray(a.bricks) ? a.bricks : [];
          const brickInfo = bricksArr.length > 1 ? `<span class="text-muted ms-1" style="font-size:0.7rem;">(${bricksArr.length} bricks)</span>` : "";
          return `
            <label class="u-area-item d-flex align-items-center justify-content-between gap-2 mb-1 cursor-pointer">
              <span class="d-flex align-items-center gap-2 overflow-hidden">
                <input type="checkbox" class="user-area-cb form-check-input mt-0 flex-shrink-0" value="${window.escapeHtml(a.id)}" ${isChecked ? "checked" : ""}>
                <span class="small fw-semibold text-truncate">${window.escapeHtml(areaDisplayName)} <span class="text-muted fw-normal">(${window.escapeHtml(a.code || "")})</span>${brickInfo}</span>
              </span>
              <span class="flex-shrink-0">${statusBadge}</span>
            </label>
          `;
        };

        let html = "";
        selectedLineIds.forEach((lineId) => {
          const lineObj = (this.lines || []).find((l) => l.id === lineId);
          const lineName = lineObj ? (lineObj.name || lineObj.nameAr) : lineId;
          const areasInLine = visibleAreas.filter((a) => a.lineId === lineId);
          if (areasInLine.length > 0) {
            html += `<div class="small fw-bold text-primary mt-1 mb-1 px-1 border-bottom">${window.escapeHtml(lineName)} (${areasInLine.length})</div>`;
            areasInLine.forEach((a) => {
              html += buildCheckboxItem(a);
            });
          }
        });
        const orphanAreas = visibleAreas.filter((a) => !a.lineId);
        if (orphanAreas.length > 0) {
          html += `<div class="small fw-bold text-muted mt-1 mb-1 px-1 border-bottom">Other Areas (${orphanAreas.length})</div>`;
          orphanAreas.forEach((a) => {
            html += buildCheckboxItem(a);
          });
        }
        container.innerHTML = html;
      }
    }

    if (legacySelect) {
      if (availableAreas.length === 0) {
        const emptyAreaMsg = lineAreas.length === 0
          ? "No areas found for selected line(s)"
          : "No unassigned areas available for selected line(s)";
        legacySelect.innerHTML = `<option value="">${emptyAreaMsg}</option>`;
        legacySelect.value = "";
        legacySelect.disabled = true;
      } else {
        legacySelect.disabled = false;
        let selHtml = `<option value="" data-i18n="select_area">Select Area...</option>`;
        availableAreas.forEach((a) => {
          const isOwnCurrent = currentUserId && a.repId === currentUserId && !pendingUnassigned.has(a.id);
          const repNote = isOwnCurrent ? " (Current)" : " (Unassigned)";
          selHtml += `<option value="${window.escapeHtml(a.id)}">${window.escapeHtml(a.name || a.nameAr)} (${window.escapeHtml(a.code || "")})${repNote}</option>`;
        });
        legacySelect.innerHTML = selHtml;
        const firstSel = Array.from(this.selectedAreaIds)[0] || "";
        legacySelect.value = firstSel && availableIdSet.has(firstSel) ? firstSel : "";
      }
    }

    this.updateSelectedAreasBadge();
  },

  renderAssignedAreasDisplay(userId) {
    const areaDisplayEl = document.getElementById("uAssignedAreasDisplay");
    if (!areaDisplayEl) return;

    const selectedIds = Array.from(this.selectedAreaIds || []);
    const allAreas = this.areas || [];
    const selectedAreas = selectedIds
      .map((aid) => allAreas.find((a) => a.id === aid))
      .filter(Boolean);

    if (selectedAreas.length > 0) {
      areaDisplayEl.innerHTML = selectedAreas
        .map((a) => {
          const areaName = a.name || a.nameAr;
          const lineObj = (this.lines || []).find((l) => l.id === a.lineId);
          const lineBadge = lineObj ? ` [${window.escapeHtml(lineObj.name || lineObj.nameAr)}]` : "";
          return `<span class="badge bg-primary text-white me-1 mb-1 p-2 d-inline-flex align-items-center gap-1 shadow-sm" style="font-size: 0.82rem;">
            <span>${window.escapeHtml(areaName)} (${window.escapeHtml(a.code || "")})${lineBadge}</span>
            <button type="button" class="btn-close btn-close-white" style="font-size: 0.6rem; padding: 2px; margin-inline-start: 4px; opacity: 0.85;" data-action="unassignArea" data-area-id="${this._esc(a.id)}" data-user-id="${this._esc(userId || "")}" title="Remove area" aria-label="Remove"></button>
          </span>`;
        })
        .join("") +
        `<div class="mt-2"><a href="areas.html" class="btn btn-sm btn-outline-primary py-0" style="font-size:0.75rem;">Manage in Areas Page →</a></div>`;
    } else if (!userId) {
      areaDisplayEl.innerHTML = `<span class="text-muted small">Check one or more unassigned areas above, or assign via Areas page</span>`;
    } else {
      areaDisplayEl.innerHTML = `<span class="badge bg-secondary-subtle text-secondary me-2">No areas assigned</span><a href="areas.html" class="btn btn-sm btn-outline-primary py-0" style="font-size:0.75rem;">Assign Areas →</a>`;
    }
  },

  unassignArea(areaId, userId) {
    if (!areaId) return;
    if (!this.pendingUnassignedAreaIds) {
      this.pendingUnassignedAreaIds = new Set();
    }
    this.pendingUnassignedAreaIds.add(areaId);
    if (this.selectedAreaIds) {
      this.selectedAreaIds.delete(areaId);
    }

    this.renderAssignedAreasDisplay(userId || null);
    this.updateAreaDropdown();
  },

  // Section: Lines Modal Operations
  // ==========================================
  openLinesModal() {
    window.location.href = "products.html";
  },

  openAreasModal() {
    window.location.href = "areas.html";
  },

  normalizeRole(role) {
    if (!role) return "Rep";
    const r = String(role).toLowerCase();
    if (r === "admin") return "Admin";
    if (r === "general_manager" || r === "gm") return "GM";
    if (r === "business_unit" || r === "bu") return "BU";
    if (r === "line_manager" || r === "lm") return "LM";
    if (r === "district_manager" || r === "dm") return "DM";
    if (r === "medical_rep" || r === "rep") return "Rep";
    if (r === "product_manager" || r === "pm") return "PM";
    if (r === "hr") return "HR";
    return role;
  },

  getRoleCodePrefix(role) {
    const norm = this.normalizeRole(role);
    const prefixes = {
      Rep: "REP-",
      DM: "DM-",
      LM: "LM-",
      PM: "PM-",
      BU: "BU-",
      GM: "GM-",
      HR: "HR-",
      Admin: "ADM-",
    };
    return prefixes[norm] || "EMP-";
  },

  getNextEmployeeCode(role) {
    const norm = this.normalizeRole(role);
    const prefix = this.getRoleCodePrefix(role);
    const allUsers =
      this.users ||
      (window.store && window.store.users
        ? window.store.users.getAll()
        : (window.MASTER_DATA && window.MASTER_DATA.users) || []);

    let maxNum = 0;
    // For rep, match both REP- and legacy EMP- numbers so sequences don't collide
    const regex =
      norm === "Rep"
        ? /^(?:REP|EMP)-(\d+)/i
        : new RegExp(`^${prefix}(\\d+)`, "i");

    allUsers.forEach((u) => {
      const c = String(u.employeeCode || u.code || "").trim();
      const match = c.match(regex);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxNum) {
          maxNum = num;
        }
      }
    });

    const nextNum = maxNum + 1;
    return `${prefix}${String(nextNum).padStart(3, "0")}`;
  },

  syncAuthUser(updatedUser) {
    if (typeof window.saveDataToStorage === "function") {
      window.saveDataToStorage();
    }
    const activeAuth = window.checkAuth ? window.checkAuth() : null;
    if (activeAuth && updatedUser && updatedUser.id === activeAuth.id) {
      const safeUser = this._sanitizeSessionUser(updatedUser);
      sessionStorage.setItem("pharmaUser", JSON.stringify(safeUser));
      if (localStorage.getItem("pharmaUser")) {
        localStorage.setItem("pharmaUser", JSON.stringify(safeUser));
      }
      localStorage.setItem("userRole", safeUser.role);
    }
  },

  getRoleBadgeClass(role) {
    const map = {
      Admin: "bg-admin",
      GM: "bg-gm",
      BU: "bg-bu",
      LM: "bg-lm",
      DM: "bg-dm",
      Rep: "bg-rep",
      PM: "bg-pm",
      HR: "bg-hr",
    };
    return map[role] || "bg-secondary";
  },
  getManagerName(managerId) {
    if (!managerId)
      return `<span class="text-muted" data-i18n="none">None</span>`;
    const mgr = this.users.find((u) => u.id === managerId);
    return mgr
      ? this._esc(mgr.name)
      : `<span class="text-muted" data-i18n="none">None</span>`;
  },
  getManagerNameWithVacant(managerId) {
    if (!managerId) return `<span class="text-muted">None</span>`;
    const mgrRaw = (window.store && window.store.users)
      ? window.store.users.getById(managerId)
      : this.users.find((u) => u.id === managerId);
    if (!mgrRaw) return `<span class="text-muted">None</span>`;
    if ((mgrRaw.status || "Active") === "Inactive") {
      return `<span class="badge bg-warning text-dark me-1">Vacant</span>
              <small class="text-muted">(Former: ${this._esc(mgrRaw.name)})</small>`;
    }
    return this._esc(mgrRaw.name);
  },
  renderLinesSummary(user) {
    let userLineIds = this._userLineIds(user);
    if ((!userLineIds || userLineIds.length === 0) && typeof window.getUserLines === "function") {
      const role = this._rawRole(user);
      if (role !== "admin" && role !== "hr") {
        const derived = window.getUserLines(user.id);
        if (derived && derived.length > 0) {
          userLineIds = derived.map((l) => l.id);
        }
      }
    }
    const matched = this.lines.filter((l) => userLineIds.includes(l.id));
    if (matched.length === 0) return `<span class="text-muted">-</span>`;
    if (matched.length === 1)
      return `<span class="badge bg-primary-subtle text-primary">${this._esc(matched[0].name)}</span>`;
    const allNames = matched.map((m) => this._esc(m.name)).join(", ");
    if (matched.length <= 2) {
      return `<span class="badge bg-purple-subtle text-purple fw-bold badge-multi-line" style="white-space: normal; text-align: left;" title="${allNames}">${allNames}</span>`;
    }
    return `<div style="display: inline-flex; flex-wrap: wrap; gap: 4px; align-items: center; max-width: 240px;" title="${allNames}"><span class="badge bg-primary-subtle text-primary">${this._esc(matched[0].name)}</span><span class="badge bg-purple-subtle text-purple fw-bold">+${matched.length - 1} more (${matched.length} Lines)</span></div>`;
  },
  currentTerritoriesModalData: null,
  activeTerritoriesLineFilter: "all",

  getUserAssignedAreas(user) {
    if (!user) return [];
    const norm = (this.normalizeRole ? this.normalizeRole(user.role) : (user.role || "")).toUpperCase();
    const allUsers = this.users || (window.store && window.store.users ? window.store.users.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];
    const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.areas) || [];

    // 1. Rep: Direct assigned areas
    if (norm === "REP") {
      return allAreas.filter((a) => a.repId === user.id);
    }

    // 2. DM: Reps under DM
    if (norm === "DM") {
      const repIds = new Set(allUsers.filter((u) => u.managerId === user.id || u.dmId === user.id).map((u) => u.id));
      const res = [];
      const seenAreaIds = new Set();
      allAreas.forEach((a) => {
        const isManagedVacant = !a.repId && (a.dmId === user.id || a.districtManagerId === user.id || a.managerId === user.id);
        if ((repIds.has(a.repId) || a.repId === user.id || isManagedVacant) && !seenAreaIds.has(a.id)) {
          seenAreaIds.add(a.id);
          res.push(a);
        }
      });
      return res;
    }

    // 3. LM: DMs under LM, Reps under those DMs or directly under LM
    if (norm === "LM") {
      const dmIds = new Set(allUsers.filter((u) => u.managerId === user.id).map((u) => u.id));
      const repIds = new Set(allUsers.filter((u) => dmIds.has(u.managerId) || dmIds.has(u.dmId) || u.managerId === user.id).map((u) => u.id));
      const res = [];
      const seenAreaIds = new Set();
      allAreas.forEach((a) => {
        const isManagedVacant = !a.repId && (a.lmId === user.id || a.managerId === user.id || dmIds.has(a.dmId) || dmIds.has(a.districtManagerId) || dmIds.has(a.managerId));
        if ((repIds.has(a.repId) || dmIds.has(a.repId) || a.repId === user.id || isManagedVacant) && !seenAreaIds.has(a.id)) {
          seenAreaIds.add(a.id);
          res.push(a);
        }
      });
      return res;
    }

    // 4. BU / GM: All hierarchy under BU/GM, or product lines
    if (norm === "BU" || norm === "GM") {
      const subs = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(user.id) : [];
      const subIdSet = new Set([user.id, ...subs.map((u) => u.id)]);
      const res = [];
      const seenAreaIds = new Set();
      allAreas.forEach((a) => {
        const isManagedVacant = !a.repId && (
          subIdSet.has(a.dmId) ||
          subIdSet.has(a.districtManagerId) ||
          subIdSet.has(a.lmId) ||
          subIdSet.has(a.managerId)
        );
        if ((subIdSet.has(a.repId) || isManagedVacant || (norm === "BU" && a.buId === user.id)) && !seenAreaIds.has(a.id)) {
          seenAreaIds.add(a.id);
          res.push(a);
        }
      });
      if (res.length === 0 && norm === "BU") {
        let userLineIds = this._userLineIds(user);
        if (userLineIds.length > 0) {
          allAreas.forEach((a) => {
            if (userLineIds.includes(a.lineId) && !seenAreaIds.has(a.id)) {
              seenAreaIds.add(a.id);
              res.push(a);
            }
          });
        }
      }
      return res;
    }

    // 5. PM: Areas belonging to assigned lines
    if (norm === "PM") {
      let userLineIds = this._userLineIds(user);
      if (userLineIds.length > 0) {
        return allAreas.filter((a) => userLineIds.includes(a.lineId));
      }
    }

    return [];
  },

  formatAreasBadges(areas, badgeClass = "badge-neutral border", user = null) {
    if (!areas || areas.length === 0) return `<span class="text-muted">-</span>`;

    const userId = user ? user.id : "";
    const openModalAttr = userId
      ? `data-action="openUserTerritoriesModal" data-user-id="${this._esc(userId)}"`
      : "";

    if (areas.length <= 2) {
      return areas
        .map(
          (a) =>
            `<span class="badge ${badgeClass} me-1" style="cursor: pointer;" title="Click to view all assigned territories" ${openModalAttr}>${this._esc(a.name)}</span>`,
        )
        .join("");
    }

    const firstOne = areas[0];
    const remainingCount = areas.length - 1;
    const moreText = `+${remainingCount} more`;

    return `
      <span class="badge ${badgeClass} me-1" style="cursor: pointer;" title="Click to view all assigned territories" ${openModalAttr}>${this._esc(firstOne.name)}</span>
      <button type="button" class="badge badge-more-areas" title="Click to view and filter all ${areas.length} assigned territories" ${openModalAttr}><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg> ${moreText}</button>
    `;
  },

  renderAreasSummary(user) {
    const norm = (this.normalizeRole ? this.normalizeRole(user.role) : (user.role || "")).toUpperCase();
    if (norm === "ADMIN" || norm === "HR") {
      return `<span class="badge bg-secondary-subtle text-secondary border">Global Access</span>`;
    }

    const assignedAreas = this.getUserAssignedAreas(user);
    let badgeClass = "badge-neutral border";
    if (norm === "DM") badgeClass = "bg-primary-subtle text-primary border";
    else if (norm === "LM") badgeClass = "bg-info-subtle text-info-emphasis border";
    else if (norm === "BU") badgeClass = "bg-warning-subtle text-warning-emphasis border";
    else if (norm === "PM") badgeClass = "bg-purple-subtle text-purple border";

    return this.formatAreasBadges(assignedAreas, badgeClass, user);
  },

  openUserTerritoriesModal(userId) {
    const user = (this.users || []).find((u) => u.id === userId) || (window.store && window.store.users ? window.store.users.getById(userId) : null);
    if (!user) return;

    const allLines = this.lines || (window.store && window.store.productLines ? window.store.productLines.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.productLines) || [];
    const allUsers = this.users || (window.store && window.store.users ? window.store.users.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];

    // Get all assigned areas dynamically
    const areas = this.getUserAssignedAreas(user);

    // Map each area to enrich with lineName and repName
    const enrichedAreas = areas.map((a) => {
      const lineObj = allLines.find((l) => l.id === a.lineId);
      const repObj = allUsers.find((u) => u.id === a.repId);
      return {
        id: a.id,
        name: a.name || a.nameAr || "Unnamed Area",
        code: a.code || "-",
        lineId: a.lineId || null,
        lineName: lineObj ? (lineObj.name || lineObj.nameAr) : "General Line",
        repId: a.repId || null,
        repName: repObj ? repObj.name : "Unassigned",
      };
    });

    this.currentTerritoriesModalData = {
      user: user,
      areas: enrichedAreas,
    };
    this.activeTerritoriesLineFilter = "all";

    // Set Header
    const nameEl = document.getElementById("territoriesModalUserName");
    const roleEl = document.getElementById("territoriesModalUserRole");
    const countEl = document.getElementById("territoriesModalCountBadge");
    const searchInput = document.getElementById("territoriesModalSearch");

    if (nameEl) nameEl.textContent = user.name;
    if (roleEl) {
      const roleStr = user.role || "User";
      const safeRoleStr = window.escapeHtml(roleStr);
      const safeCode = window.escapeHtml(user.employeeCode || user.code || "-");
      roleEl.innerHTML = `<span class="badge rounded-pill ${this.getRoleBadgeClass(roleStr)} me-1">${safeRoleStr}</span> • Code: <strong>${safeCode}</strong>`;
    }
    if (countEl) countEl.textContent = `${enrichedAreas.length} Areas`;
    if (searchInput) searchInput.value = "";

    // Render Line Filters
    this.renderTerritoriesLineFilters();

    // Render Territories Grid
    this.filterTerritoriesModal();

    // Show Modal
    this.showModal("userTerritories");
  },

  renderTerritoriesLineFilters() {
    const container = document.getElementById("territoriesModalLineFilters");
    if (!container) return;

    const data = this.currentTerritoriesModalData;
    if (!data || !data.areas || data.areas.length === 0) {
      container.innerHTML = "";
      return;
    }

    // Extract unique lines present in this user's areas
    const lineMap = new Map();
    data.areas.forEach((a) => {
      const key = a.lineId || "unassigned_line";
      if (!lineMap.has(key)) {
        lineMap.set(key, { lineId: a.lineId, lineName: a.lineName, count: 0 });
      }
      lineMap.get(key).count++;
    });

    // If only 1 line or 0 lines, show subtle indicator without filter tabs
    if (lineMap.size <= 1) {
      const singleLineName = data.areas[0] ? data.areas[0].lineName : "General";
      container.innerHTML = `<span class="badge bg-secondary-subtle text-secondary border px-2 py-1"><i class="fas fa-layer-group me-1"></i> Line: <strong>${window.escapeHtml(singleLineName)}</strong></span>`;
      return;
    }

    // Multiple lines: Render Filter Pills!
    let pillsHtml = `
      <button type="button" class="line-filter-pill ${this.activeTerritoriesLineFilter === "all" ? "active" : ""}" data-action="setTerritoriesLineFilter" data-line-key="all">
        All Lines (${data.areas.length})
      </button>
    `;

    lineMap.forEach((info) => {
      const key = info.lineId || "unassigned_line";
      const isActive = this.activeTerritoriesLineFilter === key;
      pillsHtml += `
        <button type="button" class="line-filter-pill ${isActive ? "active" : ""}" data-action="setTerritoriesLineFilter" data-line-key="${this._esc(key)}">
          <svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/></svg> ${this._esc(info.lineName)} (${info.count})
        </button>
      `;
    });

    container.innerHTML = pillsHtml;
  },

  setTerritoriesLineFilter(lineKey) {
    this.activeTerritoriesLineFilter = lineKey;
    this.renderTerritoriesLineFilters();
    this.filterTerritoriesModal();
  },

  filterTerritoriesModal() {
    const gridEl = document.getElementById("territoriesModalGrid");
    const countEl = document.getElementById("territoriesModalCountBadge");
    if (!gridEl) return;

    const data = this.currentTerritoriesModalData;
    if (!data || !data.areas || data.areas.length === 0) {
      gridEl.innerHTML = `<div class="text-center py-4 text-muted fst-italic">No territories assigned to this user.</div>`;
      if (countEl) countEl.textContent = "0 Areas";
      return;
    }

    const searchInput = document.getElementById("territoriesModalSearch");
    const query = (searchInput ? searchInput.value : "").trim().toLowerCase();
    const activeLine = this.activeTerritoriesLineFilter;

    // Filter by Line
    let filtered = data.areas.filter((a) => {
      if (activeLine === "all") return true;
      const key = a.lineId || "unassigned_line";
      return key === activeLine;
    });

    // Filter by Search Query
    if (query) {
      filtered = filtered.filter((a) => {
        return (
          a.name.toLowerCase().includes(query) ||
          a.code.toLowerCase().includes(query) ||
          a.lineName.toLowerCase().includes(query) ||
          a.repName.toLowerCase().includes(query)
        );
      });
    }

    if (countEl) {
      countEl.textContent = `${filtered.length} of ${data.areas.length} Areas`;
    }

    if (filtered.length === 0) {
      gridEl.innerHTML = `
        <div class="text-center py-5 text-muted">
          <i class="fas fa-search-location fa-2x mb-2 text-secondary"></i>
          <div>No matching areas found for your search.</div>
        </div>
      `;
      return;
    }

    // Render territory cards
    gridEl.innerHTML = filtered
      .map((a) => {
        const isAssigned = a.repName !== "Unassigned";
        const repBadge = isAssigned
          ? `<span class="badge bg-light text-dark border"><i class="fas fa-user-tie text-primary me-1"></i>${window.escapeHtml(a.repName)}</span>`
          : `<span class="badge bg-warning-subtle text-warning border"><i class="fas fa-exclamation-triangle me-1"></i>Unassigned</span>`;

        return `
          <div class="territory-item-card">
            <div class="territory-item-name">
              <span>${window.escapeHtml(a.name)}</span>
              <span class="territory-item-code">${window.escapeHtml(a.code)}</span>
            </div>
            <div class="territory-item-line">
              <span class="badge bg-primary-subtle text-primary border-0">
                <i class="fas fa-pills me-1"></i>${window.escapeHtml(a.lineName)}
              </span>
            </div>
            <div class="territory-item-rep mt-1">
              ${repBadge}
            </div>
          </div>
        `;
      })
      .join("");
  },

  copyTerritoriesList() {
    const data = this.currentTerritoriesModalData;
    if (!data || !data.areas || data.areas.length === 0) return;

    const searchInput = document.getElementById("territoriesModalSearch");
    const query = (searchInput ? searchInput.value : "").trim().toLowerCase();
    const activeLine = this.activeTerritoriesLineFilter;

    let targetAreas = data.areas.filter((a) => {
      if (activeLine === "all") return true;
      const key = a.lineId || "unassigned_line";
      return key === activeLine;
    });

    if (query) {
      targetAreas = targetAreas.filter((a) => {
        return (
          a.name.toLowerCase().includes(query) ||
          a.code.toLowerCase().includes(query) ||
          a.lineName.toLowerCase().includes(query) ||
          a.repName.toLowerCase().includes(query)
        );
      });
    }

    const lines = targetAreas.map((a) => `${a.name} (${a.code}) - ${a.lineName} [${a.repName}]`);
    const textToCopy = lines.join("\n");

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(textToCopy).then(() => {
        if (typeof showToast === "function") {
          showToast(`Copied ${targetAreas.length} territories to clipboard!`, "success");
        }
      }).catch(() => {
        if (typeof showToast === "function") {
          showToast(`Areas list: ${targetAreas.map((a) => a.name).join(", ")}`, "info");
        }
      });
    } else {
      if (typeof showToast === "function") {
        showToast(`Areas: ${targetAreas.map((a) => a.name).join(", ")}`, "info");
      }
    }
  },

  render() {
    this.updateStats();
    this.renderTable();
    this.renderTree();
    if (window.applyTranslations) window.applyTranslations();
  },
  updateStats() {
    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    setTxt("totalCountBadge", this.users.length);
    setTxt("stat-total", this.users.length);
    setTxt("stat-admins", this.users.filter(
      (u) => window.isAdmin ? window.isAdmin(u) : u.role === "Admin",
    ).length);
    setTxt("stat-managers", this.users.filter(
      (u) => (window.isGMRole && window.isGMRole(u)) || (window.isBURole && window.isLMRole && window.isDMRole
        ? (window.isBURole(u) || window.isLMRole(u) || window.isDMRole(u))
        : ["GM", "BU", "LM", "DM"].includes(u.role)),
    ).length);
    setTxt("stat-reps", this.users.filter(
      (u) => window.isRepRole ? window.isRepRole(u) : u.role === "Rep",
    ).length);
  },
  getFilteredUsers() {
    const ROLE_ORDER = { Admin: 1, GM: 2, HR: 3, BU: 4, LM: 5, PM: 6, DM: 7, Rep: 8 };
    const LEVEL_FALLBACK = { Admin: 6, GM: 5, BU: 4, HR: 4, LM: 3, PM: 3, DM: 2, Rep: 1 };
    const query = (document.getElementById("searchUser")?.value || "").toLowerCase();
    const role = document.getElementById("filterRole")?.value || "All";
    return this.users
      .filter((u) => {
        const matchQuery =
          (u.name || "").toLowerCase().includes(query) ||
          (u.email || "").toLowerCase().includes(query) ||
          (u.employeeCode || u.code || "").toLowerCase().includes(query);
        const matchRole = role === "All" || u.role === role || u.titleId === role || u.titleCode === role || u.title === role;
        return matchQuery && matchRole;
      })
      .sort((a, b) => {
        const levelA = a.level != null ? a.level : (LEVEL_FALLBACK[a.role] || 1);
        const levelB = b.level != null ? b.level : (LEVEL_FALLBACK[b.role] || 1);
        if (levelA !== levelB) return levelB - levelA;
        const ordA = ROLE_ORDER[a.role] || 99;
        const ordB = ROLE_ORDER[b.role] || 99;
        if (ordA !== ordB) return ordA - ordB;
        return (a.name || "").localeCompare(b.name || "");
      });
  },

  renderTable() {
    const tbody = document.getElementById("usersTableBody");
    if (!tbody) return;
    const filtered = this.getFilteredUsers();
    const authUser = (window.checkAuth && window.checkAuth()) || {};
    const isRealAdmin = this._isRealAdmin(authUser);

    tbody.innerHTML = filtered
      .map((u) => {
        const safeId = this._esc(u.id);
        const safeName = this._esc(u.name || "User");
        const safeInitial = this._esc(((u.name || "?").trim() || "?").charAt(0).toUpperCase());
        const dispCode = this._esc(u.employeeCode || u.code || "-");
        const dispEmail = this._esc(u.email || "-");
        const dispStatus = u.status || "Active";
        const safeStatus = this._esc(dispStatus);
        const rawHire = u.hireDate || "";
        const fmtHire = (() => {
          if (!rawHire) return "-";
          if (/^\d{4}-\d{2}-\d{2}$/.test(String(rawHire))) return String(rawHire);
          const d = new Date(rawHire);
          if (isNaN(d.getTime())) return String(rawHire).slice(0, 10);
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        })();
        const safeHireDate = this._esc(fmtHire);
        const canImpersonate = isRealAdmin && String(u.id) !== String(authUser.id) && dispStatus === "Active";
        const loginAsTooltip = this._esc(`Log in as ${u.name || ""}`);
        const statusBtnAction = dispStatus === "Active" ? "Deactivate" : "Activate";

        return `
        <tr>
          <td class="ps-4">
            <div class="d-flex align-items-center">
              <div class="bg-primary-light text-primary rounded-circle d-flex justify-content-center align-items-center me-3 fw-bold user-avatar-circle" style="width:40px; height:40px;">
                ${safeInitial}
              </div>
              <div>
                <div class="fw-bold user-name-text">${safeName}</div>
                <div class="text-muted small">${dispEmail}</div>
              </div>
            </div>
          </td>
          <td><span class="badge badge-neutral border">${dispCode}</span></td>
          <td>
            <span class="badge rounded-pill role-badge ${this.getRoleBadgeClass(u.role)}">${this._esc(u.role)}</span>
          </td>
          <td>${this.getManagerNameWithVacant(u.managerId || u.dmId)}</td>
          <td>${this.renderLinesSummary(u)}</td>
          <td>${this.renderAreasSummary(u)}</td>
          <td><span class="text-muted small text-nowrap"><svg class="badge-svg-icon" viewBox="0 0 24 24"><rect width="18" height="18" x="3" y="4" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> ${safeHireDate}</span></td>
          <td><span class="badge bg-${dispStatus === "Active" ? "success" : "danger"}-subtle text-${dispStatus === "Active" ? "success" : "danger"} rounded-pill">${safeStatus}</span></td>
          <td class="text-end pe-4 user-actions-cell">
            ${canImpersonate ? `<button class="btn btn-sm btn-user-impersonate me-1" title="${loginAsTooltip}" data-action="impersonateUser" data-user-id="${safeId}" aria-label="Impersonate"><svg class="action-svg-icon text-info" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg></button>` : ""}
            <button class="btn btn-sm btn-action-edit text-primary me-1" data-action="openEditModal" data-user-id="${safeId}" title="Edit" aria-label="Edit User"><svg class="action-svg-icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg></button>
            ${isRealAdmin ? `<button class="btn btn-sm btn-action-key text-warning me-1" title="Reset Password" data-action="openResetPwdModal" data-user-id="${safeId}" aria-label="Reset Password"><svg class="action-svg-icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;"><circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></svg></button>` : ""}
            <button class="btn btn-sm btn-action-status text-${dispStatus === "Active" ? "danger" : "success"}" data-action="openDeactivateModal" data-user-id="${safeId}" title="${statusBtnAction}" aria-label="${statusBtnAction}"><svg class="action-svg-icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;">${dispStatus === "Active" ? `<circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>` : `<polyline points="20 6 9 17 4 12"/>`}</svg></button>
          </td>
        </tr>`;
      })
      .join("");
  },

  buildTree(parentId = null, visited = new Set(), childrenMap = null, authCtx = null, depth = 1) {
    if (!parentId || visited.has(parentId)) return "";
    const nextVisited = new Set(visited);
    nextVisited.add(parentId);

    const children = (childrenMap
      ? (childrenMap.get(parentId) || [])
      : this.users.filter((u) => u.managerId === parentId)
    ).filter((u) => u && !nextVisited.has(u.id));
    if (children.length === 0) return "";

    const authUser = authCtx ? authCtx.authUser : ((window.checkAuth && window.checkAuth()) || {});
    const isRealAdmin = authCtx ? authCtx.isRealAdmin : this._isRealAdmin(authUser);
    const ctx = authCtx || { authUser, isRealAdmin };

    return `<div class="tree-children">
      ${children
        .map((u) => {
          const isInactive = u.status === "Inactive";
          const safeRole = this._esc(u.role);
          const safeName = this._esc(u.name || "User");
          const safeInitial = this._esc(((u.name || "?").trim() || "?").charAt(0).toUpperCase());
          const safeCode = this._esc(u.code || "");
          const safeArea = u.area ? this._esc(u.area) : "";
          const roleBadge = `<span class="badge ${this.getRoleBadgeClass(u.role)} ms-1 tree-role-badge">${safeRole}</span>`;
          const canImpersonate = isRealAdmin && u.id !== authUser.id && !isInactive;
          const loginAsTooltip = this._esc(`Log in as ${u.name || ""}`);
          const treeImpersonateBtn = canImpersonate
            ? `<button class="btn btn-sm btn-light text-info py-0 px-2 ms-2" title="${loginAsTooltip}" data-action="impersonateUser" data-user-id="${this._esc(u.id)}"><i class="fas fa-sign-in-alt"></i></button>`
            : "";

          const directKids = childrenMap ? (childrenMap.get(u.id) || []).filter((c) => c && !nextVisited.has(c.id)) : [];
          const hasKids = directKids.length > 0;
          const kidsBadge = hasKids ? `<span class="badge bg-secondary-subtle text-secondary ms-1">${directKids.length}</span>` : "";

          const cardHtml = isInactive
            ? `<div class="node-content shadow-sm tree-node-vacant">
                <div class="bg-warning-subtle text-warning rounded-circle d-flex justify-content-center align-items-center fw-bold tree-avatar-circle"><svg class="badge-svg-icon text-warning" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></div>
                <div class="flex-grow-1">
                  <div class="fw-bold small mb-0 tree-node-vacant-title"><span class="badge bg-warning text-dark me-1">[Vacant]</span>${u.role === "Rep" ? `Territory${(u.vacantArea || u.area) ? ` • Area: ${this._esc(u.vacantArea || u.area)}` : ""}` : `${safeRole} Branch`} ${roleBadge} ${kidsBadge}</div>
                  <small class="text-muted tree-text-muted-xs">(Position Open • Former: ${safeName})</small>
                </div>
              </div>`
            : `<div class="node-content shadow-sm">
                <div class="bg-primary-light text-primary rounded-circle d-flex justify-content-center align-items-center fw-bold tree-avatar-circle">${safeInitial}</div>
                <div class="flex-grow-1">
                  <div class="fw-bold small mb-0 user-name-text">${safeName} ${roleBadge} ${kidsBadge} ${treeImpersonateBtn}</div>
                  <small class="text-muted tree-text-muted-xs">${safeCode} ${safeArea ? `• Area: ${safeArea}` : ""}</small>
                </div>
              </div>`;

          if (!hasKids) {
            return `<div class="tree-node">${cardHtml}</div>`;
          }
          const subHtml = this.buildTree(u.id, nextVisited, childrenMap, ctx, depth + 1);
          return `<div class="tree-node"><details ${depth < 2 ? "open" : ""}><summary style="list-style: none; cursor: pointer;">${cardHtml}</summary>${subHtml}</details></div>`;
        })
        .join("")}
    </div>`;
  },
  renderTree(force = false) {
    const container = document.getElementById("treeView");
    if (!container) return;
    if (!force && container.style.display === "none") return;

    const authUser = (window.checkAuth && window.checkAuth()) || {};
    const authCtx = { authUser, isRealAdmin: this._isRealAdmin(authUser) };

    const managerIds = new Set();
    const childrenMap = new Map();
    for (const u of this.users) {
      if (!u || !u.id) continue;
      managerIds.add(u.id);
      if (u.managerId) {
        if (!childrenMap.has(u.managerId)) childrenMap.set(u.managerId, []);
        childrenMap.get(u.managerId).push(u);
      }
    }

    const topLevelUsers = this.users.filter(
      (u) => u && (!u.managerId || !managerIds.has(u.managerId)),
    );
    let html = "";
    topLevelUsers.forEach((u) => {
      const isInactive = u.status === "Inactive";
      const safeRole = this._esc(u.role);
      const safeName = this._esc(u.name || "User");
      const safeInitial = this._esc(((u.name || "?").trim() || "?").charAt(0).toUpperCase());
      const safeCode = this._esc(u.code || "");
      const roleBadge = `<span class="badge ${this.getRoleBadgeClass(u.role)} ms-1 tree-role-badge">${safeRole}</span>`;
      const directCount = (childrenMap.get(u.id) || []).length;
      const kidsBadge = directCount > 0 ? `<span class="badge bg-secondary-subtle text-secondary ms-1">${directCount}</span>` : "";

      const cardHtml = isInactive
        ? `<div class="node-content shadow-sm tree-node-vacant">
            <div class="bg-warning-subtle text-warning rounded-circle d-flex justify-content-center align-items-center fw-bold tree-avatar-circle"><svg class="badge-svg-icon text-warning" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></div>
            <div class="flex-grow-1">
              <div class="fw-bold small mb-0 tree-node-vacant-title"><span class="badge bg-warning text-dark me-1">[Vacant]</span>${safeRole} Position ${roleBadge} ${kidsBadge}</div>
              <small class="text-muted tree-text-muted-xs">(Position Open • Former: ${safeName})</small>
            </div>
          </div>`
        : `<div class="node-content shadow-sm">
            <div class="bg-primary-light text-primary rounded-circle d-flex justify-content-center align-items-center fw-bold tree-avatar-circle">${safeInitial}</div>
            <div class="flex-grow-1">
              <div class="fw-bold small mb-0 user-name-text">${safeName} ${roleBadge} ${kidsBadge}</div>
              <small class="text-muted tree-text-muted-xs">${safeCode}</small>
            </div>
          </div>`;

      const subHtml = this.buildTree(u.id, new Set(), childrenMap, authCtx, 1);
      if (subHtml) {
        html += `<div class="tree-node ms-0 ps-0 border-0"><details open><summary style="list-style: none; cursor: pointer;">${cardHtml}</summary>${subHtml}</details></div>`;
      } else {
        html += `<div class="tree-node ms-0 ps-0 border-0">${cardHtml}</div>`;
      }
    });
    container.innerHTML = html;
  },

  toggleView(view) {
    document.getElementById("tableView").style.display =
      view === "table" ? "block" : "none";
    document.getElementById("treeView").style.display =
      view === "tree" ? "block" : "none";
    if (view === "tree") {
      this.renderTree(true);
    }
  },

  wouldCreateCycle(userId, newManagerId) {
    if (!userId || !newManagerId) return false;
    if (userId === newManagerId) return true;
    const visited = new Set([userId]);
    let cur = newManagerId;
    while (cur) {
      if (visited.has(cur)) return true;
      visited.add(cur);
      const parent = this.users.find((u) => u.id === cur);
      cur = parent ? parent.managerId : null;
    }
    return false;
  },

  updateManagerDropdown() {
    const roleVal = document.getElementById("uRole")?.value || "";
    const managerSelect = document.getElementById("uManager");
    if (!managerSelect) return;

    const normRole = this.normalizeRole(roleVal);
    if (normRole === "Admin") {
      const mgrGroup = document.getElementById("managerGroup");
      if (mgrGroup) mgrGroup.style.display = "none";
      managerSelect.value = "";
      return;
    }
    const mgrGroup = document.getElementById("managerGroup");
    if (mgrGroup) mgrGroup.style.display = "block";

    const currentUserId = document.getElementById("userId")?.value || "";

    const selectedLineIds = Array.from(
      document.querySelectorAll(".user-line-cb:checked"),
    ).map((cb) => cb.value);

    const roleUsesLine = ["BU", "LM", "DM", "Rep", "PM"].includes(normRole);
    if (roleUsesLine && selectedLineIds.length === 0) {
      managerSelect.innerHTML = `<option value="">Select sales line(s) first...</option>`;
      managerSelect.value = "";
      managerSelect.disabled = true;
      return;
    }

    // Strict direct-reporting hierarchy on matching sales line(s)
    const directManagerRolesMap = {
      Rep: ["DM"],
      DM: ["LM"],
      LM: ["BU"],
      PM: ["BU", "GM"],
      BU: ["GM"],
      GM: ["Admin"],
      HR: ["GM", "Admin"],
    };
    const expectedRoles = directManagerRolesMap[normRole] || ["GM", "Admin"];
    const lineScopedRoles = new Set(["DM", "LM", "BU"]);
    const requiresLineMatch = ["Rep", "DM", "LM", "PM"].includes(normRole);

    const getManagerLineIds = (m) => {
      const ids = new Set(this._userLineIds(m));
      (this.lines || []).forEach((l) => {
        if (l.lineManagerId === m.id) ids.add(l.id);
      });
      const mRole = this.normalizeRole(m.role);
      if (mRole === "BU" && ids.size === 0 && typeof window.getUserLines === "function" && m.id) {
        (window.getUserLines(m.id) || []).forEach((l) => {
          if (l && l.id) ids.add(l.id);
        });
      }
      return Array.from(ids);
    };

    const possibleManagers = this.users.filter((u) => {
      if (u.id === currentUserId) return false;
      if ((u.status || "Active") !== "Active") return false;
      if (this.wouldCreateCycle(currentUserId, u.id)) return false;

      const mgrRole = this.normalizeRole(u.role);
      if (!expectedRoles.includes(mgrRole)) return false;

      if (requiresLineMatch && lineScopedRoles.has(mgrRole)) {
        const mgrLines = getManagerLineIds(u);
        return mgrLines.some((id) => selectedLineIds.includes(id));
      }
      return true;
    });

    const editingTarget = currentUserId ? this.users.find((u) => u.id === currentUserId) : null;
    const preservedInactiveMgrId = (editingTarget && editingTarget.managerId) || null;
    if (preservedInactiveMgrId && !possibleManagers.some((m) => m.id === preservedInactiveMgrId)) {
      const inactiveMgr = this.users.find((u) => u.id === preservedInactiveMgrId);
      if (inactiveMgr && !this.wouldCreateCycle(currentUserId, inactiveMgr.id)) possibleManagers.unshift(inactiveMgr);
    }

    const currentSelection = managerSelect.value;

    if (possibleManagers.length === 0) {
      const roleLabel = expectedRoles.join(" / ");
      const usesLineFilter = requiresLineMatch && expectedRoles.some((r) => lineScopedRoles.has(r));
      const emptyMsg = usesLineFilter
        ? `No active ${roleLabel} found for selected line(s)`
        : `No active ${roleLabel} found`;
      managerSelect.innerHTML = `<option value="">${this._esc(emptyMsg)}</option>`;
      managerSelect.value = "";
      managerSelect.disabled = true;
      return;
    }

    managerSelect.disabled = false;
    managerSelect.innerHTML = `<option value="" data-i18n="select_manager">Select Manager...</option>
      ${possibleManagers
        .map((m) => {
          const tName = this._esc(m.role || "Manager");
          const inactiveTag = String(m.status || "Active").toLowerCase() !== "active" ? " (Inactive)" : "";
          return `<option value="${this._esc(m.id)}">${this._esc(m.name)} (${this._esc(m.employeeCode || m.code || m.id)}) - ${tName}${inactiveTag}</option>`;
        })
        .join("")}`;

    if (
      currentSelection &&
      possibleManagers.find((m) => m.id === currentSelection)
    ) {
      managerSelect.value = currentSelection;
    }

    if (window.applyTranslations) window.applyTranslations();
  },

  onRoleChange() {
    const roleVal = document.getElementById("uRole")?.value || "";
    const normRole = this.normalizeRole(roleVal);

    // Auto-suggest employee code with role prefix for new users
    const isNewUser = !document.getElementById("userId")?.value;
    const codeInput = document.getElementById("uCode");
    if (isNewUser && codeInput && normRole) {
      const currentCode = codeInput.value.trim().toUpperCase();
      const isAutoPattern =
        !currentCode ||
        /^(REP|DM|LM|PM|BU|GM|HR|ADM|EMP)-\d*$/i.test(currentCode);
      if (isAutoPattern) {
        codeInput.value = this.getNextEmployeeCode(normRole);
      }
    }

    const areaGroup = document.getElementById("areaGroup");
    if (areaGroup) {
      areaGroup.style.display = (normRole === "Rep") ? "block" : "none";
    }
    const dailyTargetGroup = document.getElementById("dailyTargetGroup");
    if (dailyTargetGroup) {
      dailyTargetGroup.style.display = (normRole === "Rep") ? "block" : "none";
    }
    const productLineGroup = document.getElementById("productLineGroup");
    if (productLineGroup) {
      const showLines = ["BU", "LM", "DM", "Rep", "PM"].includes(normRole);
      productLineGroup.style.display = showLines ? "block" : "none";
      if (!showLines) {
        document.querySelectorAll(".user-line-cb").forEach((cb) => { cb.checked = false; });
      }
    }
    const pmProductsGroup = document.getElementById("pmProductsGroup");
    if (pmProductsGroup) {
      const isPm = normRole === "PM";
      pmProductsGroup.style.display = isPm ? "block" : "none";
      if (isPm) {
        this.renderPmProducts();
      }
    }

    this.updateManagerDropdown();
  },

  renderPmProducts(selectedProductIds = null) {
    const container = document.getElementById("uPmProductsContainer");
    const allCb = document.getElementById("uPmAllProducts");
    if (!container) return;

    const checkedLineCbs = Array.from(document.querySelectorAll(".user-line-cb:checked"));
    const selectedLineIds = checkedLineCbs.map((cb) => cb.value);

    const allLines = window.store && window.store.productLines ? window.store.productLines.getAll() : (window.MASTER_DATA && window.MASTER_DATA.productLines) || [];
    const relevantLines = allLines.filter((l) => selectedLineIds.includes(l.id));

    let availableProducts = [];
    relevantLines.forEach((l) => {
      if (Array.isArray(l.products)) {
        l.products.forEach((p) => {
          if (!availableProducts.some((ap) => ap.id === p.id)) {
            availableProducts.push({ ...p, lineName: l.name });
          }
        });
      }
    });

    if (availableProducts.length === 0) {
      container.innerHTML = `<span class="text-muted" style="font-size:0.8rem;">Please select a sales line first to view products</span>`;
      return;
    }

    const isAll = selectedProductIds === null || selectedProductIds === undefined || (Array.isArray(selectedProductIds) && selectedProductIds.length === 0);
    if (allCb) allCb.checked = isAll;

    container.innerHTML = availableProducts.map((p) => {
      const checked = isAll || (Array.isArray(selectedProductIds) && selectedProductIds.includes(p.id));
      const safePid = this._esc(p.id);
      return `
        <div class="form-check form-check-sm mb-1">
          <input class="form-check-input pm-product-cb" type="checkbox" value="${safePid}" id="pm_prod_${safePid}" ${checked ? 'checked' : ''}>
          <label class="form-check-label" for="pm_prod_${safePid}" style="font-size: 0.8rem;">
            ${this._esc(p.name)} ${p.form ? `<span class="text-muted">(${this._esc(p.form)})</span>` : ''}
          </label>
        </div>
      `;
    }).join("");

    if (allCb) {
      allCb.onchange = () => {
        const cbs = container.querySelectorAll(".pm-product-cb");
        cbs.forEach((cb) => (cb.checked = allCb.checked));
      };
    }

    container.querySelectorAll(".pm-product-cb").forEach((cb) => {
      cb.addEventListener("change", () => {
        const cbs = Array.from(container.querySelectorAll(".pm-product-cb"));
        if (allCb) allCb.checked = cbs.length > 0 && cbs.every((c) => c.checked);
      });
    });
  },

  openAddModal() {
    const authUser = (window.checkAuth && window.checkAuth()) || null;
    if (!this._isAdminOrHr(authUser)) {
      if (typeof showToast === "function") showToast("Permission Denied: Admins & HR only.", "error");
      return;
    }
    this.pendingUnassignedAreaIds = new Set();
    this.selectedAreaIds = new Set();
    const areaSearchReset = document.getElementById("uAreaSearchInput");
    if (areaSearchReset) areaSearchReset.value = "";
    if (window.store && window.store.areas && typeof window.store.areas.ensureAllLinesSeeded === "function") {
      window.store.areas.ensureAllLinesSeeded();
    }
    document.querySelectorAll(".modal-backdrop").forEach((b) => b.remove());
    if (document.getElementById("userForm"))
      document.getElementById("userForm").reset();
    document.getElementById("userId").value = "";
    const titleEl = document.getElementById("userModalTitle");
    if (titleEl) titleEl.setAttribute("data-i18n", "add_user");

    this.populateDropdowns();

    const pwdInput = document.getElementById("uPassword");
    if (pwdInput) {
      pwdInput.placeholder = "Required for new user";
      pwdInput.required = true;
    }
    if (document.getElementById("uAnnualLeave"))
      document.getElementById("uAnnualLeave").value = 21;
    if (document.getElementById("uCasualLeave"))
      document.getElementById("uCasualLeave").value = 6;
    if (document.getElementById("uSickLeave"))
      document.getElementById("uSickLeave").value = 7;
    const dtInput = document.getElementById("uDailyTarget");
    if (dtInput) {
      const compSettings = ((window.store && window.store.companySettings) ? window.store.companySettings.get() : (window.MASTER_DATA && window.MASTER_DATA.companySettings)) || {};
      dtInput.value = compSettings.defaultDailyVisitsTarget || 8;
    }
    const hireDateInput = document.getElementById("uHireDate");
    if (hireDateInput) {
      const sysNow = (window.getSystemDate && window.getSystemDate()) || new Date();
      hireDateInput.value = (window.getSystemTodayStr && window.getSystemTodayStr()) || `${sysNow.getFullYear()}-${String(sysNow.getMonth() + 1).padStart(2, "0")}-${String(sysNow.getDate()).padStart(2, "0")}`;
    }

    this.renderAssignedAreasDisplay(null);
    const promoContainer = document.getElementById("uPromotionHistoryContainer");
    if (promoContainer) promoContainer.style.display = "none";

    this.onRoleChange();
    this.updateAreaDropdown();
    this.showModal("user");
  },

  openEditModal(id) {
    const authUser = (window.checkAuth && window.checkAuth()) || null;
    if (!this._isAdminOrHr(authUser)) {
      if (typeof showToast === "function") showToast("Permission Denied: Admins & HR only.", "error");
      return;
    }
    this.pendingUnassignedAreaIds = new Set();
    this.selectedAreaIds = new Set();
    const areaSearchReset = document.getElementById("uAreaSearchInput");
    if (areaSearchReset) areaSearchReset.value = "";
    if (window.store && window.store.areas && typeof window.store.areas.ensureAllLinesSeeded === "function") {
      window.store.areas.ensureAllLinesSeeded();
    }
    document.querySelectorAll(".modal-backdrop").forEach((b) => b.remove());
    const user = this.users.find((u) => u.id === id);
    if (!user) return;
    if (!this._isRealAdmin(authUser) && this._rawRole(user) === "admin") {
      if (typeof showToast === "function") showToast("Permission Denied: HR cannot edit Administrator accounts.", "error");
      return;
    }

    this.populateDropdowns();

    document.getElementById("userId").value = user.id;
    document.getElementById("uName").value = user.name || "";
    document.getElementById("uEmail").value = user.email || "";
    document.getElementById("uCode").value = user.employeeCode || user.code || "";
    const hireDateInput = document.getElementById("uHireDate");
    if (hireDateInput) {
      let hv = user.hireDate || "";
      if (hv && !/^\d{4}-\d{2}-\d{2}$/.test(String(hv))) {
        const d = new Date(hv);
        hv = isNaN(d.getTime()) ? String(hv).slice(0, 10) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      }
      hireDateInput.value = hv;
    }
    if (document.getElementById("uPhone"))
      document.getElementById("uPhone").value = user.phone || "";

    const uRoleSelect = document.getElementById("uRole");
    if (uRoleSelect) {
      uRoleSelect.value = this.normalizeRole(user.role);
    }

    // Render Career Ladder & Promotion History
    const promoContainer = document.getElementById("uPromotionHistoryContainer");
    const promoList = document.getElementById("uPromotionHistoryList");
    if (promoContainer && promoList) {
      if (Array.isArray(user.promotionHistory) && user.promotionHistory.length > 0) {
        promoContainer.style.display = "block";
        promoList.innerHTML = user.promotionHistory.map((p) => {
          const dateStr = p.promotedAt ? p.promotedAt.slice(0, 10) : "";
          return `<div class="d-flex align-items-center justify-content-between py-1 border-bottom border-light">
            <div>
              <span class="text-muted fw-semibold">${window.escapeHtml(p.fromTitle || "Previous")}</span>
              <i class="fas fa-arrow-right mx-1 text-primary small"></i>
              <span class="fw-bold text-dark">${window.escapeHtml(p.toTitle || "Promoted")}</span>
            </div>
            <div class="text-muted" style="font-size:0.75rem;">
              <span>${this._esc(dateStr)}</span>
              ${p.promotedBy ? `<span class="ms-1 text-secondary">by ${window.escapeHtml(p.promotedBy)}</span>` : ""}
            </div>
          </div>`;
        }).join("");
      } else {
        promoContainer.style.display = "none";
        promoList.innerHTML = "";
      }
    }

    let userLineIds = this._userLineIds(user);
    if ((!userLineIds || userLineIds.length === 0) && typeof window.getUserLines === "function") {
      const role = this._rawRole(user);
      if (role !== "admin" && role !== "hr") {
        const derived = window.getUserLines(user.id);
        if (derived && derived.length > 0) {
          userLineIds = derived.map((l) => l.id);
        }
      }
    }
    document.querySelectorAll(".user-line-cb").forEach((cb) => {
      cb.checked = userLineIds.includes(cb.value);
    });

    this.onRoleChange();
    if (document.getElementById("uRole").value === "PM") {
      this.renderPmProducts(user.productIds);
    }

    if (user.managerId && document.getElementById("uManager"))
      document.getElementById("uManager").value = user.managerId;

    const repAreas = window.store.areas ? window.store.areas.getByRep(user.id) : [];
    const currentAreaIds = repAreas.map((a) => a.id);
    this.updateAreaDropdown(currentAreaIds);
    this.renderAssignedAreasDisplay(user.id);

    const lb = user.leaveBalance || { annual: 21, emergency: 6, sick: 7 };
    if (document.getElementById("uAnnualLeave"))
      document.getElementById("uAnnualLeave").value = lb.annual ?? 21;
    if (document.getElementById("uCasualLeave"))
      document.getElementById("uCasualLeave").value = lb.emergency ?? lb.casual ?? 6;
    if (document.getElementById("uSickLeave"))
      document.getElementById("uSickLeave").value = lb.sick ?? 7;
    const dtInput = document.getElementById("uDailyTarget");
    if (dtInput) {
      const compSettings = ((window.store && window.store.companySettings) ? window.store.companySettings.get() : (window.MASTER_DATA && window.MASTER_DATA.companySettings)) || {};
      const fallbackTarget = compSettings.defaultDailyVisitsTarget || 8;
      dtInput.value = user.dailyTarget != null ? user.dailyTarget : fallbackTarget;
    }

    const titleEl = document.getElementById("userModalTitle");
    if (titleEl) titleEl.setAttribute("data-i18n", "edit_user");
    const pwdInput = document.getElementById("uPassword");
    if (pwdInput) {
      pwdInput.placeholder = "Leave blank to keep current";
      pwdInput.required = false;
    }
    this.showModal("user");
  },

  async saveUser() {
    if (this._savingUser) return;
    this._savingUser = true;
    try {
      await this._saveUserInner();
    } finally {
      this._savingUser = false;
    }
  },

  async _saveUserInner() {
    const authUser = (window.checkAuth && window.checkAuth()) || null;
    if (!this._isAdminOrHr(authUser)) {
      if (typeof showToast === "function") showToast("Permission Denied: Admins & HR only.", "error");
      return;
    }
    if (!window.store || !window.store.users) {
      if (typeof showToast === "function") showToast("Data store is not ready. Please reload the page.", "error");
      return;
    }
    const id = document.getElementById("userId").value;
    const name = document.getElementById("uName").value.trim();
    const email = document.getElementById("uEmail").value.trim().toLowerCase();
    const code = document.getElementById("uCode").value.trim().toUpperCase();
    const role = document.getElementById("uRole").value;
    const managerId = document.getElementById("uManager")
      ? document.getElementById("uManager").value
      : null;

    if (!name || !email || !code || !role) {
      return showToast("Please fill in all required fields.", "warning");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return showToast("Please enter a valid email address.", "warning");
    }

    const duplicateEmail = this.users.find(
      (u) => u.id !== id && u.email && u.email.toLowerCase() === email,
    );
    if (duplicateEmail)
      return showToast(
        `Email already registered for ${duplicateEmail.name}.`,
        "warning",
      );
    const duplicateCode = this.users.find(
      (u) => u.id !== id && (
        String(u.code || "").trim().toUpperCase() === code ||
        String(u.employeeCode || "").trim().toUpperCase() === code
      ),
    );
    if (duplicateCode)
      return showToast(
        `Employee code already in use by ${duplicateCode.name}.`,
        "warning",
      );

    if (id && managerId && this.wouldCreateCycle(id, managerId)) {
      return showToast("Cannot save: selecting this manager creates a circular management loop.", "warning");
    }

    const selectedLineIds = Array.from(
      document.querySelectorAll(".user-line-cb:checked"),
    ).map((cb) => cb.value);

    const rawExistingUser = id ? window.store.users.getById(id) : null;
    const storeRoleMap = {
      Admin: "admin",
      GM: "general_manager",
      BU: "business_unit",
      LM: "line_manager",
      DM: "district_manager",
      Rep: "medical_rep",
      PM: "product_manager",
      HR: "hr",
    };
    const effectiveBaseRole = storeRoleMap[role] || (window.normalizeRole ? window.normalizeRole(role) : role.toLowerCase());

    // Prevent HR privilege escalation: HR cannot create/promote to Admin or modify existing Admin accounts
    if (!this._isRealAdmin(authUser)) {
      if (effectiveBaseRole === "admin" || (rawExistingUser && this._rawRole(rawExistingUser) === "admin")) {
        if (typeof showToast === "function") {
          showToast("Permission Denied: Only Administrators can create or modify Admin accounts.", "error");
        }
        return;
      }
    }

    const enteredPwd = document.getElementById("uPassword")
      ? document.getElementById("uPassword").value
      : "";

    const isApiPwdMode = Boolean(window.USE_SUPABASE_BACKEND && window.PHARMA_API_BASE);
    let passwordHash = (!isApiPwdMode && rawExistingUser) ? rawExistingUser.passwordHash : null;
    if (!isApiPwdMode) {
      if (enteredPwd) {
        passwordHash = await window.hashPassword(enteredPwd);
      } else if (!rawExistingUser) {
        if (typeof showToast === "function") showToast(userTranslations.en.password_required_offline, "warning");
        return;
      }
    }

    const resolvedUserId = id || (typeof window.genId === "function" ? window.genId("u") : ("u" + Date.now() + "_" + Math.floor(Math.random() * 1000)));
    let syncedBackendUserId = resolvedUserId;

    // When creating a new user, provision their backend/auth account with matching ID
    if (!id && !rawExistingUser && window.USE_SUPABASE_BACKEND && window.PHARMA_API_BASE) {
      if (navigator.onLine === false) {
        if (typeof showToast === "function") showToast("Internet connection required to create user on server.", "error");
        return;
      }
      try {
        const jwt = (typeof sessionStorage !== "undefined" && sessionStorage.getItem("pharma_jwt")) ||
          (typeof localStorage !== "undefined" && localStorage.getItem("pharma_jwt"));
        if (!jwt) {
          if (typeof showToast === "function") showToast("Session token missing. Please log in again before creating users.", "error");
          return;
        }
        const createPayload = {
          id: resolvedUserId,
          name,
          nameAr: name,
          email,
          role: effectiveBaseRole,
          title: role,
          phone: document.getElementById("uPhone") ? document.getElementById("uPhone").value.trim() : "",
          employeeCode: code
        };
        if (enteredPwd) {
          createPayload.password = enteredPwd;
        }
        const res = await fetch(`${window.PHARMA_API_BASE}/api/users`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
          body: JSON.stringify(createPayload)
        });
        if (res.status === 409) {
          // The server already has this email or employee code. Carrying on writes a
          // directory record with no account behind it: assignable, never able to log in.
          const errBody = await res.json().catch(() => ({}));
          if (typeof showToast === "function") {
            showToast(errBody.error || "A user with this email or employee code already exists.", "error");
          }
          return;
        }
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          if (typeof showToast === "function") showToast(errBody.error || "Failed to create backend user.", "error");
          return;
        }
        if (res.ok) {
          const createdBody = await res.json().catch(() => null);
          if (createdBody && createdBody.data && createdBody.data.id) {
            syncedBackendUserId = createdBody.data.id;
          }
          if (createdBody && createdBody.inviteRequired) {
            const invRes = await fetch(`${window.PHARMA_API_BASE}/api/users/${encodeURIComponent(syncedBackendUserId)}/invite`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
              body: JSON.stringify({ email })
            }).catch(() => null);
            if (!invRes || !invRes.ok) {
              if (typeof showToast === "function") {
                showToast("User created; invite email could not be sent yet (use Reset Password once email is ready).", "warning");
              }
            }
          }
        }
      } catch (apiCreateErr) {
        if (typeof showToast === "function") showToast("Failed to reach backend API to create user.", "error");
        return;
      }
    } else if (id && enteredPwd && window.USE_SUPABASE_BACKEND && window.PHARMA_API_BASE) {
      if (navigator.onLine === false) {
        if (typeof showToast === "function") showToast("Internet connection required to update password on server.", "error");
        return;
      }
      try {
        const jwt = (typeof sessionStorage !== "undefined" && sessionStorage.getItem("pharma_jwt")) ||
          (typeof localStorage !== "undefined" && localStorage.getItem("pharma_jwt"));
        if (!jwt) {
          if (typeof showToast === "function") showToast("Session token missing. Please log in again before changing passwords.", "error");
          return;
        }
        const pwdRes = await fetch(`${window.PHARMA_API_BASE}/api/users/${encodeURIComponent(id)}/password`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
          body: JSON.stringify({ password: enteredPwd, email, mustChangePassword: true })
        });
        if (!pwdRes.ok) {
          const errBody = await pwdRes.json().catch(() => ({}));
          if (typeof showToast === "function") showToast(errBody.error || "Failed to update user password on server.", "error");
          return;
        }
      } catch (apiPwdErr) {
        if (typeof showToast === "function") showToast("Failed to reach backend API to update password.", "error");
        return;
      }
    } else if (!id && !rawExistingUser && typeof firebase !== "undefined" && typeof firebase.auth === "function" && navigator.onLine !== false && window.firebaseConfig) {
      if (!enteredPwd) {
        if (typeof showToast === "function") showToast(userTranslations.en.password_required_offline, "warning");
        return;
      }
      const initialPassword = enteredPwd;
      try {
        const provName = "AdminUserProvisioner";
        const secApp = (firebase.apps && firebase.apps.find((a) => a.name === provName)) || firebase.initializeApp(window.firebaseConfig, provName);
        await secApp.auth().createUserWithEmailAndPassword(email, initialPassword);
        await secApp.auth().signOut().catch(() => {});
      } catch (fbCreateErr) {
        const errCode = fbCreateErr && fbCreateErr.code ? String(fbCreateErr.code) : "";
        if (errCode !== "auth/email-already-in-use") {
          const msg = (fbCreateErr && fbCreateErr.message) ? fbCreateErr.message : "Failed to create Firebase Auth account.";
          if (typeof showToast === "function") showToast(msg, "error");
          return;
        }
      }
    }

    let selectedProductIds = [];
    if (role === "PM") {
      const allChecked = document.getElementById("uPmAllProducts")?.checked;
      if (allChecked) {
        const allLines = window.store && window.store.productLines ? window.store.productLines.getAll() : (window.MASTER_DATA && window.MASTER_DATA.productLines) || [];
        const relevantLines = allLines.filter((l) => selectedLineIds.includes(l.id));
        relevantLines.forEach((l) => {
          if (Array.isArray(l.products)) {
            l.products.forEach((p) => {
              if (!selectedProductIds.includes(p.id)) selectedProductIds.push(p.id);
            });
          }
        });
      } else {
        selectedProductIds = Array.from(document.querySelectorAll(".pm-product-cb:checked")).map((cb) => cb.value);
      }
    }

    const sysNow = (window.getSystemDate && window.getSystemDate()) || new Date();
    const sysTodayStr = (window.getSystemTodayStr && window.getSystemTodayStr()) || `${sysNow.getFullYear()}-${String(sysNow.getMonth() + 1).padStart(2, "0")}-${String(sysNow.getDate()).padStart(2, "0")}`;

    const userData = {
      id: syncedBackendUserId,
      name,
      nameAr: (rawExistingUser && rawExistingUser.nameAr) ? rawExistingUser.nameAr : name,
      email,
      code: code,
      employeeCode: code,
      role: effectiveBaseRole,
      title: role,
      titleCode: role,
      level: ({"admin": 6, "general_manager": 5, "business_unit": 4, "hr": 4, "line_manager": 3, "product_manager": 3, "district_manager": 2, "medical_rep": 1}[effectiveBaseRole] || 1),
      passwordHash,
      mustChangePassword: enteredPwd ? true : (id ? (rawExistingUser ? Boolean(rawExistingUser.mustChangePassword) : false) : true),
      phone: document.getElementById("uPhone")
        ? document.getElementById("uPhone").value.trim()
        : "",
      hireDate: (() => {
        const hInput = document.getElementById("uHireDate");
        if (hInput && hInput.value) return hInput.value;
        return rawExistingUser?.hireDate || sysTodayStr;
      })(),
      managerId: managerId || null,
      dmId: (() => {
        if (effectiveBaseRole !== "medical_rep" || !managerId) return null;
        const mgrObj = window.store.users.getById(managerId);
        return mgrObj && this._rawRole(mgrObj) === "district_manager" ? managerId : null;
      })(),
      previousManagerId: (rawExistingUser && rawExistingUser.managerId === (managerId || null)) ? rawExistingUser.previousManagerId : undefined,
      status: rawExistingUser ? rawExistingUser.status : "Active",
      promotionHistory: (() => {
        if (rawExistingUser) {
          const oldNormRole = this.normalizeRole(rawExistingUser.role);
          const newNormRole = this.normalizeRole(role);
          const hist = Array.isArray(rawExistingUser.promotionHistory) ? [...rawExistingUser.promotionHistory] : [];
          if (oldNormRole && newNormRole && oldNormRole !== newNormRole) {
            hist.unshift({
              fromTitle: oldNormRole,
              toTitle: newNormRole,
              promotedAt: sysNow.toISOString(),
              promotedBy: authUser.name || "Admin"
            });
          }
          return hist;
        }
        return [];
      })(),
      dailyTarget: (() => {
        const val = parseFloat(document.getElementById("uDailyTarget")?.value);
        return (!isNaN(val) && val >= 0) ? val : 8.0;
      })(),
      lineIds: ["BU", "LM", "DM", "Rep", "PM"].includes(this.normalizeRole(role)) ? selectedLineIds : [],
      lineId: ["BU", "LM", "DM", "Rep", "PM"].includes(this.normalizeRole(role)) ? (selectedLineIds[0] || null) : null,
      productIds: selectedProductIds,
      leaveBalance: {
        annual: (() => {
          const val = parseInt(document.getElementById("uAnnualLeave")?.value, 10);
          return isNaN(val) ? 21 : Math.max(0, val);
        })(),
        casual: (() => {
          const val = parseInt(document.getElementById("uCasualLeave")?.value, 10);
          return isNaN(val) ? 6 : Math.max(0, val);
        })(),
        emergency: (() => {
          const el = document.getElementById("uEmergencyLeave") || document.getElementById("uCasualLeave");
          const val = parseInt(el?.value, 10);
          return isNaN(val) ? 6 : Math.max(0, val);
        })(),
        sick: (() => {
          const val = parseInt(document.getElementById("uSickLeave")?.value, 10);
          return isNaN(val) ? 7 : Math.max(0, val);
        })(),
        unpaid: rawExistingUser?.leaveBalance?.unpaid != null ? rawExistingUser.leaveBalance.unpaid : 0,
        maternity: rawExistingUser?.leaveBalance?.maternity != null ? rawExistingUser.leaveBalance.maternity : 90,
      },
      // Territory information is managed through areas.html and synchronized via store.users.syncAreasFromStore()
      area: rawExistingUser ? rawExistingUser.area : null,
      areaId: rawExistingUser ? rawExistingUser.areaId : null,
      areaIds: rawExistingUser ? (rawExistingUser.areaIds || []) : [],
    };

    window.store.users.save(userData);

    const legacyAreaVal = document.getElementById("uArea")
      ? document.getElementById("uArea").value
      : null;

    const previousRepAreas = (id && window.store && window.store.areas)
      ? window.store.areas.getByRep(id)
      : [];

    if (this.normalizeRole(role) !== "Rep") {
      previousRepAreas.forEach((a) => {
        window.store.areas.unassignRep(a.id);
      });
    } else if (window.store && window.store.areas) {
      const selectedSet = new Set(Array.from(this.selectedAreaIds || []));
      if (selectedSet.size === 0 && legacyAreaVal) {
        selectedSet.add(legacyAreaVal);
      }

      const validSelectedIds = new Set();
      selectedSet.forEach((aid) => {
        const ao = window.store.areas.getById(aid);
        if (ao && (!ao.lineId || selectedLineIds.includes(ao.lineId))) {
          validSelectedIds.add(aid);
        }
      });

      previousRepAreas.forEach((a) => {
        if (!validSelectedIds.has(a.id)) {
          window.store.areas.unassignRep(a.id);
        }
      });

      validSelectedIds.forEach((aid) => {
        const areaObj = window.store.areas.getById(aid);
        if (areaObj && (areaObj.repId !== userData.id || areaObj.repName !== userData.name)) {
          areaObj.repId = userData.id;
          areaObj.repName = userData.name;
          window.store.areas.save(areaObj);
        }
      });
    }

    if (this.pendingUnassignedAreaIds) this.pendingUnassignedAreaIds.clear();
    window.store.users.syncAreasFromStore();

    this.syncAuthUser(window.store.users.getById(userData.id));
    this.closeModal("user");
    this.render();
    showToast(
      id ? "User updated successfully" : "User added successfully",
      "success",
    );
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

