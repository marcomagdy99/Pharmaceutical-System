// Render methods for userMgmt, split verbatim from users.js.
// Loaded after users.js; attaches to the same object.
userMgmt.render = function () {
    this.updateStats();
    this.renderTable();
    this.renderTree();
    if (window.applyTranslations) window.applyTranslations();
};
userMgmt.updateStats = function () {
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
};
userMgmt.getFilteredUsers = function () {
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
};

userMgmt.renderTable = function () {
    const tbody = document.getElementById("usersTableBody");
    if (!tbody) return;
    const filtered = this.getFilteredUsers();
    const sig = (document.getElementById("searchUser")?.value || "") + "|" + (document.getElementById("filterRole")?.value || "All") + "|" + filtered.length;
    if (this._renderSig !== sig) { this._renderSig = sig; this._renderLimit = 100; }
    const limit = this._renderLimit || 100;
    const visible = filtered.slice(0, limit);
    const authUser = (window.checkAuth && window.checkAuth()) || {};
    const isRealAdmin = this._isRealAdmin(authUser);

    tbody.innerHTML = visible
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
            <div class="d-flex align-items-center user-cell-main">
              <div class="bg-primary-light text-primary rounded-circle d-flex justify-content-center align-items-center me-3 fw-bold user-avatar-circle">
                ${safeInitial}
              </div>
              <div class="user-cell-text">
                <div class="fw-bold user-name-text">${safeName}</div>
                <div class="text-muted small user-email-text">${dispEmail}</div>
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
      .join("") + (filtered.length > limit
        ? `<tr><td colspan="9" class="text-center py-3"><button type="button" class="btn btn-outline-primary btn-sm" id="usersShowMoreBtn">Show more (${limit} of ${filtered.length})</button></td></tr>`
        : "");
    const moreBtn = document.getElementById("usersShowMoreBtn");
    if (moreBtn) moreBtn.addEventListener("click", () => { this._renderLimit = limit + 100; this.renderTable(); });
};

userMgmt.buildTree = function (parentId = null, visited = new Set(), childrenMap = null, authCtx = null, depth = 1) {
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
};
userMgmt.renderTree = function (force = false) {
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
};

userMgmt.toggleView = function (view) {
    document.getElementById("tableView").style.display =
      view === "table" ? "block" : "none";
    document.getElementById("treeView").style.display =
      view === "tree" ? "block" : "none";
    if (view === "tree") {
      this.renderTree(true);
    }
};

