// Areas and territories methods for userMgmt, split verbatim from users.js.
// Loaded after users.js; attaches to the same object.
userMgmt.currentTerritoriesModalData = null;
userMgmt.activeTerritoriesLineFilter = "all";
userMgmt.updateSelectedAreasBadge = function () {
    const badge = document.getElementById("uAreasSelectedBadge");
    if (!badge) return;
    const count = this.selectedAreaIds ? this.selectedAreaIds.size : 0;
    badge.textContent = `${count} selected`;
};

userMgmt.updateAreaDropdown = function (preselectedAreaIds) {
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
};

userMgmt.renderAssignedAreasDisplay = function (userId) {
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
};

userMgmt.unassignArea = function (areaId, userId) {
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
};

  // Section: Lines Modal Operations
  // ==========================================
userMgmt.openLinesModal = function () {
    window.location.href = "products.html";
};

userMgmt.openAreasModal = function () {
    window.location.href = "areas.html";
};

userMgmt.normalizeRole = function (role) {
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
};

userMgmt.getRoleCodePrefix = function (role) {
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
};

userMgmt.getNextEmployeeCode = function (role) {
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
};

userMgmt.syncAuthUser = function (updatedUser) {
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
};

userMgmt.getRoleBadgeClass = function (role) {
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
};
userMgmt.getManagerName = function (managerId) {
    if (!managerId)
      return `<span class="text-muted" data-i18n="none">None</span>`;
    const mgr = this.users.find((u) => u.id === managerId);
    return mgr
      ? this._esc(mgr.name)
      : `<span class="text-muted" data-i18n="none">None</span>`;
};
userMgmt.getManagerNameWithVacant = function (managerId) {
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
};
userMgmt.renderLinesSummary = function (user) {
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
};

userMgmt.getUserAssignedAreas = function (user) {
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
};

userMgmt.formatAreasBadges = function (areas, badgeClass = "badge-neutral border", user = null) {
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
};

userMgmt.renderAreasSummary = function (user) {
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
};

userMgmt.openUserTerritoriesModal = function (userId) {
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
};

userMgmt.renderTerritoriesLineFilters = function () {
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
};

userMgmt.setTerritoriesLineFilter = function (lineKey) {
    this.activeTerritoriesLineFilter = lineKey;
    this.renderTerritoriesLineFilters();
    this.filterTerritoriesModal();
};

userMgmt.filterTerritoriesModal = function () {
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
};

userMgmt.copyTerritoriesList = function () {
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
};
