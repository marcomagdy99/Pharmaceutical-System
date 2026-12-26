// Add/edit form methods for userMgmt, split verbatim from users.js.
// Loaded after users.js; attaches to the same object.
userMgmt.populateDropdowns = function () {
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
};



userMgmt.wouldCreateCycle = function (userId, newManagerId) {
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
};

userMgmt.updateManagerDropdown = function () {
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
};

userMgmt.onRoleChange = function () {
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
};

userMgmt.renderPmProducts = function (selectedProductIds = null) {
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
};

userMgmt.openAddModal = function () {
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
    if (titleEl) { titleEl.setAttribute("data-i18n", "add_user"); titleEl.textContent = "Add User"; }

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
};

userMgmt.openEditModal = function (id) {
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
    if (titleEl) { titleEl.setAttribute("data-i18n", "edit_user"); titleEl.textContent = "Edit User"; }
    const pwdInput = document.getElementById("uPassword");
    if (pwdInput) {
      pwdInput.placeholder = "Leave blank to keep current";
      pwdInput.required = false;
    }
    this.showModal("user");
};

userMgmt.saveUser = async function () {
    if (this._savingUser) return;
    this._savingUser = true;
    try {
      await this._saveUserInner();
    } finally {
      this._savingUser = false;
    }
};

userMgmt._saveUserInner = async function () {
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
};

