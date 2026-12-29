/**
 * @file pharmacies-report.js
 * @description Pharmacies directory management, filtering, rendering, and CRUD operations within the reports page, with automatic repId binding.
 */

function getPharmaciesData() {
  if (window.store && window.store.pharmacies) {
    return window.store.pharmacies.getAll();
  }
  return (window.MASTER_DATA && window.MASTER_DATA.pharmacies) || [];
}

function sortBilingualPharmacies(a, b) {
  if (typeof window !== "undefined" && typeof window.sortBilingualByName === "function") {
    return window.sortBilingualByName(a, b);
  }
  const nameA = (a.name || a.nameAr || "").trim();
  const nameB = (b.name || b.nameAr || "").trim();
  return nameA.localeCompare(nameB, ["en", "ar"], { numeric: true, sensitivity: "base" });
}

function getScopedPharmacies(respectActiveFilters = true) {
  const currentUser = (window.checkAuth && window.checkAuth()) || null;
  if (!currentUser || !currentUser.id) return [];

  const role = window.normalizeRole ? window.normalizeRole(currentUser.role) : (currentUser.role || "").toLowerCase();
  const isRep = window.isRepRole ? window.isRepRole(currentUser) : (role === "medical_rep" || role === "rep");
  const isMgr = window.isManagerRole ? window.isManagerRole(currentUser) : ["district_manager", "dm", "line_manager", "lm", "business_unit", "bu", "admin", "hr", "general_manager", "product_manager", "pm"].includes(role);

  let pharms = getPharmaciesData();

  // Role scoping: Reps get all pharmacies assigned to their id OR located in any of their assigned areas
  if (isRep) {
    const repAreas = (window.store && window.store.areas) ? window.store.areas.getByRep(currentUser.id) : [];
    const repAreaIds = repAreas.map((a) => a.id);
    const repAreaNames = repAreas.map((a) => (a.name || "").toLowerCase().trim()).filter(Boolean);
    const repLineIds = new Set(repAreas.map((a) => a.lineId).filter(Boolean));
    pharms = pharms.filter((p) =>
      p.repId === currentUser.id ||
      (p.areaId && repAreaIds.includes(p.areaId)) ||
      (!p.areaId && !p.repId && p.area && repAreaNames.includes(p.area.toLowerCase().trim()) && (!p.lineId || repLineIds.size === 0 || repLineIds.has(p.lineId)))
    );
  } else if (isMgr) {
    const allUsers = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []);
    const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
    let allowedTeamIds = null;
    let allowedAreaIds = null;
    let allowedAreaNames = null;
    let pmLineIds = null;

    if (role === "admin" || role === "hr") {
      allowedTeamIds = null;
      allowedAreaIds = null;
      allowedAreaNames = null;
    } else if (role === "district_manager") {
      const teamRepIds = allUsers.filter((u) => u.managerId === currentUser.id || u.dmId === currentUser.id).map((u) => u.id);
      allowedTeamIds = [currentUser.id, ...teamRepIds];

      const myVacantAreas = allAreas.filter((a) => {
        if (a.repId) return false;
        if (typeof window.isAreaManagedByDm === "function") {
          return window.isAreaManagedByDm(a, currentUser.id, allUsers);
        }
        if (a.dmId === currentUser.id || a.districtManagerId === currentUser.id) return true;
        if (currentUser.areaIds && currentUser.areaIds.includes(a.id)) return true;
        if (currentUser.areaId && currentUser.areaId === a.id) return true;
        const mgrId = typeof window.getAreaManagerId === "function" ? window.getAreaManagerId(a, allUsers) : null;
        return mgrId === currentUser.id;
      });

      const dmAreas = allAreas.filter((a) =>
        (a.repId && teamRepIds.includes(a.repId)) ||
        a.dmId === currentUser.id ||
        a.districtManagerId === currentUser.id ||
        (currentUser.areaIds && currentUser.areaIds.includes(a.id)) ||
        (currentUser.areaId && currentUser.areaId === a.id) ||
        myVacantAreas.some((va) => va.id === a.id)
      );
      allowedAreaIds = dmAreas.map((a) => a.id);
      allowedAreaNames = dmAreas.map((a) => (a.name || "").toLowerCase().trim()).filter(Boolean);
    } else if (role === "line_manager") {
      const dms = allUsers.filter((u) => u.managerId === currentUser.id && (window.normalizeRole ? window.normalizeRole(u.role) === 'district_manager' : (u.role === 'district_manager' || u.role === 'dm')));
      const dmIds = dms.map((d) => d.id);
      const repIds = allUsers.filter((u) => dmIds.includes(u.managerId) || dmIds.includes(u.dmId) || u.managerId === currentUser.id || u.dmId === currentUser.id).map((u) => u.id);
      allowedTeamIds = [currentUser.id, ...dmIds, ...repIds];

      const lmUserLineIds = Array.isArray(currentUser.lineIds) && currentUser.lineIds.length > 0 ? currentUser.lineIds : (currentUser.lineId ? [currentUser.lineId] : []);
      const lineLmsCount = (lineId) => allUsers.filter((u) => {
        const r = window.normalizeRole ? window.normalizeRole(u.role) : (u.role || '').toLowerCase();
        return (r === 'line_manager' || r === 'lm') && ((u.lineIds && u.lineIds.includes(lineId)) || u.lineId === lineId);
      }).length;

      const isAreaOwnedByDm = (area, dmId) => {
        if (typeof window.isAreaManagedByDm === "function") return window.isAreaManagedByDm(area, dmId, allUsers);
        if (area.dmId === dmId || area.districtManagerId === dmId) return true;
        const dm = allUsers.find((u) => u.id === dmId);
        if (dm) {
          if (dm.areaIds && dm.areaIds.includes(area.id)) return true;
          if (dm.areaId && dm.areaId === area.id) return true;
        }
        const mgrId = typeof window.getAreaManagerId === "function" ? window.getAreaManagerId(area, allUsers) : null;
        return mgrId === dmId;
      };

      const lmVacantAreas = allAreas.filter((a) => {
        if (a.repId) return false;
        if (a.managerId === currentUser.id || a.lmId === currentUser.id) return true;
        if (dmIds.some((dmId) => isAreaOwnedByDm(a, dmId))) return true;
        if (a.lineId && lmUserLineIds.includes(a.lineId) && lineLmsCount(a.lineId) <= 1) return true;
        return false;
      });

      const lmAreas = allAreas.filter((a) =>
        (a.repId && (repIds.includes(a.repId) || dmIds.includes(a.repId))) ||
        a.managerId === currentUser.id ||
        a.lmId === currentUser.id ||
        lmVacantAreas.some((va) => va.id === a.id)
      );
      allowedAreaIds = lmAreas.map((a) => a.id);
      allowedAreaNames = lmAreas.map((a) => (a.name || "").toLowerCase().trim()).filter(Boolean);
    } else if (role === "business_unit" || role === "general_manager") {
      const myDownstream = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(currentUser.id) : [];
      const myDownstreamIds = myDownstream.map((u) => u.id);
      allowedTeamIds = [currentUser.id, ...myDownstreamIds];

      const buDmIds = myDownstream.filter((u) => (window.normalizeRole ? window.normalizeRole(u.role) === 'district_manager' : (u.role === 'district_manager' || u.role === 'dm'))).map((u) => u.id);

      const isAreaOwnedByDm = (area, dmId) => {
        if (typeof window.isAreaManagedByDm === "function") return window.isAreaManagedByDm(area, dmId, allUsers);
        if (area.dmId === dmId || area.districtManagerId === dmId) return true;
        const dm = allUsers.find((u) => u.id === dmId);
        if (dm) {
          if (dm.areaIds && dm.areaIds.includes(area.id)) return true;
          if (dm.areaId && dm.areaId === area.id) return true;
        }
        const mgrId = typeof window.getAreaManagerId === "function" ? window.getAreaManagerId(area, allUsers) : null;
        return mgrId === dmId;
      };

      const buVacantAreas = allAreas.filter((a) => {
        if (a.repId) return false;
        if (a.buId === currentUser.id || (a.lmId && allowedTeamIds.includes(a.lmId)) || (a.managerId && allowedTeamIds.includes(a.managerId))) return true;
        return buDmIds.some((dmId) => isAreaOwnedByDm(a, dmId));
      });

      const buAreas = allAreas.filter((a) =>
        (a.repId && allowedTeamIds.includes(a.repId)) ||
        a.buId === currentUser.id ||
        (a.lmId && allowedTeamIds.includes(a.lmId)) ||
        buVacantAreas.some((va) => va.id === a.id)
      );
      allowedAreaIds = buAreas.map((a) => a.id);
      allowedAreaNames = buAreas.map((a) => (a.name || "").toLowerCase().trim()).filter(Boolean);
    } else if (role === "product_manager" || role === "pm") {
      const pmLines = typeof window.getUserLines === "function" ? window.getUserLines(currentUser.id) : [];
      pmLineIds = pmLines.map((l) => l.id);
      if (pmLineIds.length === 0) {
        return []; // Fail-closed: PM without assigned lines sees no pharmacies
      }
      const pmAreas = allAreas.filter((a) => a.lineId && pmLineIds.includes(a.lineId));
      allowedAreaIds = pmAreas.map((a) => a.id);
      allowedAreaNames = pmAreas.map((a) => (a.name || "").toLowerCase().trim()).filter(Boolean);
      const pmReps = allUsers.filter((u) => {
        const uLines = typeof window.getUserLines === "function" ? window.getUserLines(u.id) : [];
        return uLines.some((l) => pmLineIds.includes(l.id)) || (u.lineId && pmLineIds.includes(u.lineId)) || (u.lineIds && u.lineIds.some(lid => pmLineIds.includes(lid)));
      });
      allowedTeamIds = [currentUser.id, ...pmReps.map((u) => u.id)];
    } else {
      // Unknown or unauthenticated role: fail closed
      return [];
    }

    // Own lines only (admin/HR full view): same area exists per line and
    // manager matching by area name leaks across lines.
    if (allowedAreaIds && role !== "admin" && role !== "hr") {
      const ownLineIds = new Set((typeof window.getUserLines === "function" ? window.getUserLines(currentUser.id) : []).map((l) => l.id));
      const areaById = new Map(allAreas.map((a) => [a.id, a]));
      allowedAreaIds = allowedAreaIds.filter((id) => {
        const a = areaById.get(id);
        return a && a.lineId && ownLineIds.has(a.lineId);
      });
      allowedAreaNames = allowedAreaIds.map((id) => (areaById.get(id).name || "").toLowerCase().trim()).filter(Boolean);
    }

    const lmFilter = document.getElementById("pharmacyLmSelect");
    const dmFilter = document.getElementById("pharmacyDmSelect");
    const repFilter = document.getElementById("pharmacyRepSelect");
    const repVal = repFilter && repFilter.value ? repFilter.value : "all";
    const dmVal = dmFilter && dmFilter.value ? dmFilter.value : "all";
    const lmVal = lmFilter && lmFilter.value ? lmFilter.value : "all";
    const repId = repVal !== "all" ? repVal : (dmVal !== "all" ? dmVal : (lmVal !== "all" ? lmVal : "all"));

    if (allowedTeamIds || allowedAreaIds) {
      pharms = pharms.filter((p) => {
        if (repId && repId.startsWith("vacant:")) {
          const vAreaId = repId.split(":")[1];
          // Critical security fix: must verify that the vacant area is within allowedAreaIds for this manager
          if (role === "admin" || role === "hr" || (allowedAreaIds && allowedAreaIds.includes(vAreaId))) {
            if (p.areaId === vAreaId) return true;
          }
        }
        if (p.repId && allowedTeamIds && allowedTeamIds.includes(p.repId)) {
          return true;
        }
        if (role === "admin" || role === "hr") {
          return true;
        }
        if (p.dmId && p.dmId === currentUser.id) {
          return true;
        }
        if (allowedAreaIds) {
          const pharmAreaName = (p.area || "").toLowerCase().trim();
          if (p.areaId && allowedAreaIds.includes(p.areaId)) return true;
          if (!p.areaId && !p.repId && pharmAreaName && allowedAreaNames && allowedAreaNames.includes(pharmAreaName)) return true;
        }
        // Direct PM Product Line matching (in case pharmacy has no area or rep assigned yet)
        if ((role === "product_manager" || role === "pm") && pmLineIds) {
          if ((p.lineId && pmLineIds.includes(p.lineId)) || (Array.isArray(p.lineIds) && p.lineIds.some((lid) => pmLineIds.includes(lid)))) {
            return true;
          }
        }
        return false;
      });
    }

    if (repId !== "all") {
      if (repId.startsWith("vacant:")) {
        const vacantAreaId = repId.split(":")[1];
        // Critical: Non-admin users cannot access vacant areas outside their allowed scope
        if (role !== "admin" && role !== "hr" && allowedAreaIds && !allowedAreaIds.includes(vacantAreaId)) {
          return [];
        }
        const vacantArea = allAreas.find((a) => a.id === vacantAreaId);
        const areaNameLower = vacantArea && vacantArea.name ? vacantArea.name.toLowerCase().trim() : null;
        pharms = pharms.filter((p) => {
          if (p.areaId) return p.areaId === vacantAreaId;
          if (areaNameLower && p.area && p.area.toLowerCase().trim() === areaNameLower) {
            if (vacantArea && vacantArea.lineId && p.lineId) return p.lineId === vacantArea.lineId;
            return true;
          }
          return false;
        });
      } else if (repId === "all_reps") {
        const repIds = allUsers.filter((u) => (window.isRepRole ? window.isRepRole(u) : (u.role === "medical_rep" || u.role === "rep"))).map((u) => u.id);
        pharms = pharms.filter((p) => p.repId && repIds.includes(p.repId));
      } else if (repId === "all_dms") {
        const dmIds = allUsers.filter((u) => (window.normalizeRole ? window.normalizeRole(u.role) === "district_manager" : (u.role === "district_manager" || u.role === "dm"))).map((u) => u.id);
        const dmTeamRepIds = allUsers.filter((u) => dmIds.includes(u.managerId) || dmIds.includes(u.dmId)).map((u) => u.id);
        pharms = pharms.filter((p) => (p.repId && (dmIds.includes(p.repId) || dmTeamRepIds.includes(p.repId))) || (p.dmId && dmIds.includes(p.dmId)));
      } else {
        const isLM = allUsers.some((u) => {
          const r = window.normalizeRole ? window.normalizeRole(u.role) : (u.role || "").toLowerCase();
          return u.id === repId && (r === "line_manager" || r === "lm");
        });
        const isDM = allUsers.some((u) => {
          const r = window.normalizeRole ? window.normalizeRole(u.role) : (u.role || "").toLowerCase();
          return u.id === repId && (r === "district_manager" || r === "dm");
        });
        if (isLM) {
          const selLmUser = allUsers.find((u) => u.id === repId);
          const dmsUnderLM = allUsers.filter((u) => u.managerId === repId).map((u) => u.id);
          const repsUnderLM = allUsers.filter((u) => dmsUnderLM.includes(u.managerId) || dmsUnderLM.includes(u.dmId) || u.managerId === repId || u.dmId === repId).map((u) => u.id);
          const lmTeamIds = [repId, ...dmsUnderLM, ...repsUnderLM];
          const lmUserLineIds = selLmUser ? (Array.isArray(selLmUser.lineIds) && selLmUser.lineIds.length > 0 ? selLmUser.lineIds : (selLmUser.lineId ? [selLmUser.lineId] : [])) : [];
          const lineLmsCount = (lineId) => allUsers.filter((u) => {
            const r = window.normalizeRole ? window.normalizeRole(u.role) : (u.role || '').toLowerCase();
            return (r === 'line_manager' || r === 'lm') && ((u.lineIds && u.lineIds.includes(lineId)) || u.lineId === lineId);
          }).length;
          const lmAreaIds = allAreas.filter((a) => {
            if (a.repId && lmTeamIds.includes(a.repId)) return true;
            if (a.managerId === repId || a.lmId === repId) return true;
            if (!a.repId && dmsUnderLM.some((dmId) => typeof window.isAreaManagedByDm === "function" ? window.isAreaManagedByDm(a, dmId, allUsers) : a.dmId === dmId)) return true;
            if (!a.repId && a.lineId && lmUserLineIds.includes(a.lineId) && lineLmsCount(a.lineId) <= 1) return true;
            return false;
          }).map((a) => a.id);
          pharms = pharms.filter((p) => (p.repId && lmTeamIds.includes(p.repId)) || (p.areaId && lmAreaIds.includes(p.areaId)));
        } else if (isDM) {
          const repsUnderDM = allUsers.filter((u) => u.managerId === repId || u.dmId === repId).map((u) => u.id);
          const dmTeamIds = [repId, ...repsUnderDM];
          const dmUser = allUsers.find((u) => u.id === repId);
          const dmUserAreaIds = dmUser ? (Array.isArray(dmUser.areaIds) && dmUser.areaIds.length > 0 ? dmUser.areaIds : (dmUser.areaId ? [dmUser.areaId] : [])) : [];
          const dmAreaIds = allAreas.filter((a) =>
            (a.repId && dmTeamIds.includes(a.repId)) ||
            dmUserAreaIds.includes(a.id) ||
            a.dmId === repId ||
            (!a.repId && (typeof window.isAreaManagedByDm === "function" ? window.isAreaManagedByDm(a, repId, allUsers) : a.dmId === repId))
          ).map((a) => a.id);
          pharms = pharms.filter((p) =>
            (p.repId && dmTeamIds.includes(p.repId)) ||
            (p.areaId && dmAreaIds.includes(p.areaId))
          );
        } else {
          const repUser = allUsers.find((u) => u.id === repId);
          const repUserAreaIds = repUser ? (Array.isArray(repUser.areaIds) && repUser.areaIds.length > 0 ? repUser.areaIds : (repUser.areaId ? [repUser.areaId] : [])) : [];
          const repAreaObjs = allAreas.filter((a) => a.repId === repId || repUserAreaIds.includes(a.id));
          const repAreaIds = repAreaObjs.map((a) => a.id);
          const repAreaNames = repAreaObjs.map((a) => (a.name || "").toLowerCase().trim()).filter(Boolean);
          const repLineIds = new Set(repAreaObjs.map((a) => a.lineId).filter(Boolean));
          if (repUser && repUser.area) {
            repUser.area.split(',').forEach((s) => {
              const t = s.trim().toLowerCase();
              if (t) repAreaNames.push(t);
            });
          }
          pharms = pharms.filter((p) =>
            p.repId === repId ||
            (p.areaId && repAreaIds.includes(p.areaId)) ||
            (!p.areaId && !p.repId && p.area && repAreaNames.includes(p.area.toLowerCase().trim()) && (!p.lineId || repLineIds.size === 0 || repLineIds.has(p.lineId)))
          );
        }
      }
    }
  } else {
    // Unknown or unauthorized role: fail closed
    return [];
  }

  const rawSelectedLineId = window.selectedReportLineId !== undefined
    ? window.selectedReportLineId
    : (document.getElementById('reportLineFilter')?.value ?? 'all');
  // '' (no line chosen yet) and 'none' mean all lines, not a specific line.
  const selectedLineId = (!rawSelectedLineId || rawSelectedLineId === 'none') ? 'all' : rawSelectedLineId;
  if (selectedLineId !== 'all') {
    const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
    pharms = pharms.filter((p) => {
      if (p.areaId) {
        const a = allAreas.find((x) => x.id === p.areaId);
        if (a && a.lineId) return a.lineId === selectedLineId;
      }
      if (p.lineId) return p.lineId === selectedLineId;
      if (Array.isArray(p.lineIds) && p.lineIds.length > 0) return p.lineIds.includes(selectedLineId);
      if (p.area) {
        const aName = (p.area || '').toLowerCase().trim();
        const matchingAreas = allAreas.filter((x) => (x.name || '').toLowerCase().trim() === aName || (x.nameEn || '').toLowerCase().trim() === aName || (x.nameAr || '').toLowerCase().trim() === aName);
        if (matchingAreas.some((a) => a.lineId === selectedLineId)) return true;
        if (matchingAreas.some((a) => a.lineId)) return false;
      }
      if (p.repId) {
        const repLines = window.getUserLines ? window.getUserLines(p.repId) : [];
        if (repLines.some((l) => l.id === selectedLineId)) return true;
      }
      return false;
    });
  }

  if (!respectActiveFilters) {
    return pharms.slice().sort(sortBilingualPharmacies);
  }

  const searchInput = document.getElementById("pharmacySearchInput");
  const query = searchInput ? searchInput.value.toLowerCase().trim() : "";

  const filteredPharms = pharms.filter((p) => {
    return (
      !query ||
      (p.name && p.name.toLowerCase().includes(query)) ||
      (p.nameAr && p.nameAr.toLowerCase().includes(query)) ||
      (p.address && p.address.toLowerCase().includes(query)) ||
      (p.contactPerson && p.contactPerson.toLowerCase().includes(query)) ||
      (p.phone && p.phone.toLowerCase().includes(query))
    );
  });

  return filteredPharms.sort(sortBilingualPharmacies);
}

function renderPharmaciesReport() {
  const prompt = document.getElementById("pharmaciesPromptContainer");
  const results = document.getElementById("pharmaciesResultsContainer");
  if (prompt) prompt.style.display = "none";
  if (results) results.style.display = "block";

  const grid = document.getElementById("pharmaciesDirectoryGrid");
  const emptyState = document.getElementById("pharmaciesEmptyState");
  const countBadge = document.getElementById("totalPharmaciesCountBadge");
  if (countBadge) countBadge.style.display = "inline-flex";
  if (!grid) return;

  const filtered = getScopedPharmacies(true);

  if (countBadge) {
    countBadge.textContent = `${filtered.length} ${filtered.length === 1 ? "Pharmacy" : "Pharmacies"}`;
  }

  if (filtered.length === 0) {
    grid.style.display = "none";
    if (emptyState) emptyState.style.display = "block";
    return;
  }

  grid.style.display = "grid";
  if (emptyState) emptyState.style.display = "none";

  const currentUser = (typeof checkAuth === 'function' ? checkAuth() : null);
  if (!currentUser) return;
  const normalizedRole = window.normalizeRole ? window.normalizeRole(currentUser.role) : (currentUser.role || '').toLowerCase();
  const isAdmin = normalizedRole === 'admin';
  const allUsers = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []);
  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
  const allLines = (window.store && window.store.productLines ? window.store.productLines.getAll() : (window.MASTER_DATA && window.MASTER_DATA.productLines)) || [];
  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";

  const areaById = new Map(allAreas.map((a) => [a.id, a]));
  const lineById = new Map(allLines.map((l) => [l.id, l]));
  const userById = new Map(allUsers.map((u) => [u.id, u]));

  grid.innerHTML = filtered
    .map((p) => {
      const areaObj = areaById.get(p.areaId);
      const areaName = areaObj ? (areaObj.name || areaObj.id) : (p.area || "General");
      const lineObj = lineById.get(areaObj?.lineId || p.lineId);
      const lineName = lineObj ? (lineObj.name || lineObj.nameAr || "") : "";
      const effectiveRepId = p.repId || (areaObj ? (areaObj.repId || null) : null);
      const repObj = effectiveRepId ? userById.get(effectiveRepId) : null;
      const repName = repObj ? repObj.name : "Unassigned";

      return `
      <div class="directory-card card">
        <div class="directory-card-header">
          <div class="directory-avatar pharmacy"><svg class="badge-svg-icon" style="width:18px;height:18px;" viewBox="0 0 24 24"><path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/></svg></div>
          <div class="directory-header-info">
            <h4 class="directory-name">${window.escapeHtml(p.name || p.nameAr || "")}</h4>
            <span class="directory-meta-tag pharmacy">Partner Pharmacy</span>
          </div>
          ${lineName ? `<span class="badge bg-secondary ms-auto" style="font-size: 0.68rem;">${window.escapeHtml(lineName)}</span>` : ""}
        </div>
        <div class="directory-card-body">
          <div class="directory-info-row">
            <span class="info-icon"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg></span>
            <span class="info-text">${window.escapeHtml(p.address || "No address specified")}</span>
          </div>
          <div class="directory-info-row">
            <span class="info-icon"><svg class="badge-svg-icon" viewBox="0 0 24 24"><rect width="16" height="20" x="4" y="2" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="8" y1="10" x2="16" y2="10"/><line x1="8" y1="14" x2="16" y2="14"/><line x1="8" y1="18" x2="16" y2="18"/></svg></span>
            <span class="info-text">Area: <strong>${window.escapeHtml(areaName)}</strong></span>
          </div>
          <div class="directory-info-row">
            <span class="info-icon"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/><path d="M12 11v4M10 13h4"/></svg></span>
            <span class="info-text">Contact: <strong>${window.escapeHtml(p.contactPerson || "N/A")}</strong></span>
          </div>
          <div class="directory-info-row">
            <span class="info-icon"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg></span>
            <span class="info-text">${window.escapeHtml(p.phone || "No phone provided")}</span>
          </div>
          <div class="directory-info-row">
            <span class="info-icon"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></span>
            <span class="info-text">Rep: <strong>${window.escapeHtml(repName)}</strong></span>
          </div>
        </div>
        ${isAdmin ? `
        <div class="directory-card-footer">
          <button class="btn btn-sm btn-outline-primary btn-edit-pharmacy" data-id="${window.escapeHtml(p.id)}">
            <svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg> Edit
          </button>
          <button class="btn btn-sm btn-outline-danger btn-delete-pharmacy" data-id="${window.escapeHtml(p.id)}">
            <svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg> Delete
          </button>
        </div>
        ` : ''}
      </div>
    `;
    })
    .join("");
}

function openPharmacyModal(pharmId = null) {
  const currentUser = (window.requireAuth ? window.requireAuth() : (window.checkAuth && window.checkAuth())) || {};
  const isAdmin = window.isAdmin ? window.isAdmin(currentUser) : ((currentUser && currentUser.role) === 'admin');
  if (!isAdmin) {
    if (typeof showToast === "function") {
      showToast("Permission Denied: Only Admin can manage pharmacies.", "error");
    }
    return;
  }

  const modal = document.getElementById("pharmacyModal");
  if (!modal) return;
  const _t = document.getElementById("pharmacyModalTitle"); if (_t) _t.textContent = pharmId ? "Edit Pharmacy" : "Add Pharmacy";

  const idInput = document.getElementById("pharmacyId");
  const nameInput = document.getElementById("pharmacyNameInput");
  const addressInput = document.getElementById("pharmacyAddressInput");
  const contactInput = document.getElementById("pharmacyContactInput");
  const phoneInput = document.getElementById("pharmacyPhoneInput");
  const areaInput = document.getElementById("pharmacyAreaInput");

  const existingPharm = pharmId ? (getPharmaciesData().find((p) => p.id === pharmId) || {}) : {};
  const existingRepId = existingPharm.repId || null;
  const existingAreaId = existingPharm.areaId || null;

  // Populates pharmacyModalLmSelect -> pharmacyModalDmSelect -> pharmacyRepInput -> pharmacyAreaInput
  // as a real cascading hierarchy (defined in shared-report.js)
  if (typeof populateModalHierarchy === "function") {
    populateModalHierarchy(
      "pharmacyModalLmSelect",
      "pharmacyModalDmSelect",
      "pharmacyRepInput",
      existingRepId,
      "pharmacyAreaInput",
      existingAreaId,
    );
  }

  if (pharmId) {
    const pharms = getPharmaciesData();
    const pharm = pharms.find((p) => p.id === pharmId);
    if (pharm) {
      if (idInput) idInput.value = pharm.id;
      if (nameInput) nameInput.value = pharm.name || "";
      if (addressInput) addressInput.value = pharm.address || "";
      if (contactInput) contactInput.value = pharm.contactPerson || "";
      if (phoneInput) phoneInput.value = pharm.phone || "";
      if (areaInput && pharm.areaId) areaInput.value = pharm.areaId;
    }
  } else {
    if (idInput) idInput.value = "";
    if (nameInput) nameInput.value = "";
    if (addressInput) addressInput.value = "";
    if (contactInput) contactInput.value = "";
    if (phoneInput) phoneInput.value = "";
  }

  modal.style.display = "flex";
  modal.classList.add("active");
}

function closePharmacyModal() {
  const modal = document.getElementById("pharmacyModal");
  if (modal) {
    modal.style.display = "none";
    modal.classList.remove("active");
  }
}

function savePharmacy() {
  const currentUser = (window.requireAuth ? window.requireAuth() : (window.checkAuth && window.checkAuth())) || {};
  const isAdmin = window.isAdmin ? window.isAdmin(currentUser) : ((currentUser && currentUser.role) === 'admin');
  if (!isAdmin) {
    if (typeof showToast === "function") {
      showToast("Permission Denied: Only Admin can add/edit pharmacies.", "error");
    }
    return;
  }

  const idInput = document.getElementById("pharmacyId");
  const nameInput = document.getElementById("pharmacyNameInput");
  const addressInput = document.getElementById("pharmacyAddressInput");
  const contactInput = document.getElementById("pharmacyContactInput");
  const phoneInput = document.getElementById("pharmacyPhoneInput");
  const areaSelect = document.getElementById("pharmacyAreaInput");

  if (!nameInput || !addressInput) return;

  const id = idInput ? idInput.value : "";
  const name = nameInput.value.trim();
  const address = addressInput.value.trim();
  const contactPerson = contactInput ? contactInput.value.trim() : "";
  const phone = phoneInput ? phoneInput.value.trim() : "";
  const assignedAreaId = areaSelect ? areaSelect.value.trim() : "";

  if (!name || !address) {
    if (typeof showToast === "function") showToast("Please fill in required fields.", "warning");
    return;
  }

  if (!assignedAreaId) {
        if (typeof showToast === "function") {
      showToast("Please select a territory / area.", "warning");
    }
    return;
  }

  // Resolve area details directly from store
  let assignedAreaName = "";
  let assignedLineId = "";
  let areaObj = null;
  if (window.store && window.store.areas) {
    areaObj = window.store.areas.getById(assignedAreaId);
  }
  if (!areaObj && window.MASTER_DATA && window.MASTER_DATA.areas) {
    areaObj = window.MASTER_DATA.areas.find((a) => a.id === assignedAreaId);
  }

  if (areaObj) {
    assignedAreaName = areaObj.name || "";
    assignedLineId = areaObj.lineId || "";
  }

  const repSelectEl = document.getElementById("pharmacyRepInput");
  const modalRepId = (repSelectEl && repSelectEl.value && repSelectEl.value !== "all") ? repSelectEl.value : null;
  const assignedRepId = modalRepId || (areaObj ? (areaObj.repId || null) : null);

  const allUsersList = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []);
  let assignedDmId = null;
  let assignedLmId = null;
  if (assignedRepId) {
    const repUserObj = allUsersList.find(u => u.id === assignedRepId);
    const directMgrId = repUserObj ? (repUserObj.dmId || repUserObj.managerId) : null;
    if (directMgrId) {
      const directMgr = allUsersList.find(u => u.id === directMgrId);
      if (directMgr) {
        const mgrRole = window.normalizeRole ? window.normalizeRole(directMgr.role) : (directMgr.role || '').toLowerCase();
        if (mgrRole === 'district_manager' || mgrRole === 'dm') {
          assignedDmId = directMgr.id;
          if (directMgr.managerId) {
            const higherMgr = allUsersList.find(u => u.id === directMgr.managerId);
            if (higherMgr) {
              const higherRole = window.normalizeRole ? window.normalizeRole(higherMgr.role) : (higherMgr.role || '').toLowerCase();
              if (higherRole === 'line_manager' || higherRole === 'lm') {
                assignedLmId = higherMgr.id;
              }
            }
          }
        } else if (mgrRole === 'line_manager' || mgrRole === 'lm') {
          assignedDmId = null; // Direct report to LM without DM
          assignedLmId = directMgr.id;
        }
      }
    }
  } else if (areaObj) {
    const dmId = typeof window.getAreaManagerId === "function" ? window.getAreaManagerId(areaObj, allUsersList) : (areaObj.dmId || areaObj.districtManagerId || null);
    if (dmId) {
      assignedDmId = dmId;
      const dmUserObj = allUsersList.find(u => u.id === dmId);
      if (dmUserObj && dmUserObj.managerId) {
        const lmUserObj = allUsersList.find(u => u.id === dmUserObj.managerId);
        if (lmUserObj) {
          const lmRole = window.normalizeRole ? window.normalizeRole(lmUserObj.role) : (lmUserObj.role || '').toLowerCase();
          if (lmRole === 'line_manager' || lmRole === 'lm') assignedLmId = lmUserObj.id;
        }
      }
    } else if (areaObj.lmId || areaObj.managerId) {
      const lmCandidateId = areaObj.lmId || areaObj.managerId;
      const lmUser = allUsersList.find(u => u.id === lmCandidateId);
      if (lmUser) {
        const r = window.normalizeRole ? window.normalizeRole(lmUser.role) : (lmUser.role || '').toLowerCase();
        if (r === 'line_manager' || r === 'lm') assignedLmId = lmUser.id;
      }
    }
    if (!assignedLmId && assignedLineId) {
      const lines = (window.store && window.store.productLines ? window.store.productLines.getAll() : (window.MASTER_DATA && window.MASTER_DATA.productLines)) || [];
      const lineObj = lines.find(l => l.id === assignedLineId);
      if (lineObj && lineObj.lineManagerId) assignedLmId = lineObj.lineManagerId;
    }
  }

  const existingPharm = id ? ((window.store && window.store.pharmacies ? window.store.pharmacies.getById(id) : null) || (window.MASTER_DATA?.pharmacies?.find((p) => p.id === id))) : null;

  const pharmacyObj = {
    ...(existingPharm || {}),
    id: id || (typeof window.genId === "function" ? window.genId("pharm_") : "pharm_" + Date.now()),
    name,
    address,
    contactPerson,
    phone,
    repId: assignedRepId,
    dmId: assignedDmId,
    lmId: assignedLmId,
    areaId: assignedAreaId,
    area: assignedAreaName,
    lineId: assignedLineId,
  };

  if (window.store && window.store.pharmacies) {
    window.store.pharmacies.save(pharmacyObj);
  } else {
    if (!window.MASTER_DATA) window.MASTER_DATA = {};
    if (!Array.isArray(window.MASTER_DATA.pharmacies)) window.MASTER_DATA.pharmacies = [];
    const idx = window.MASTER_DATA.pharmacies.findIndex((p) => p.id === pharmacyObj.id);
    if (idx >= 0) {
      window.MASTER_DATA.pharmacies[idx] = { ...window.MASTER_DATA.pharmacies[idx], ...pharmacyObj };
    } else {
      window.MASTER_DATA.pharmacies.unshift(pharmacyObj);
    }
    if (typeof window.saveDataToStorage === "function") window.saveDataToStorage();
  }

  closePharmacyModal();
  renderPharmaciesReport();
  if (typeof showToast === "function") showToast("Pharmacy saved successfully.", "success");
}

let pharmacyToDeleteId = null;

function openDeletePharmacyModal(pharmId) {
  const currentUser = (window.requireAuth ? window.requireAuth() : (window.checkAuth && window.checkAuth())) || {};
  const isAdmin = window.isAdmin ? window.isAdmin(currentUser) : ((currentUser && currentUser.role) === 'admin');
  if (!isAdmin) {
    if (typeof showToast === "function") {
      showToast("Permission Denied: Only Admin can delete pharmacies.", "error");
    }
    return;
  }

  pharmacyToDeleteId = pharmId;
  const modal = document.getElementById("deletePharmacyModal");
  if (modal) {
    modal.style.display = "flex";
    modal.classList.add("active");
  }
}

function closeDeletePharmacyModal() {
  pharmacyToDeleteId = null;
  const modal = document.getElementById("deletePharmacyModal");
  if (modal) {
    modal.style.display = "none";
    modal.classList.remove("active");
  }
}

function confirmDeletePharmacy() {
  const currentUser = (window.requireAuth ? window.requireAuth() : (window.checkAuth && window.checkAuth())) || {};
  const isAdmin = window.isAdmin ? window.isAdmin(currentUser) : ((currentUser && currentUser.role) === 'admin');
  if (!isAdmin) {
    if (typeof showToast === "function") {
      showToast("Permission Denied: Only Admin can delete pharmacies.", "error");
    }
    return;
  }

  if (!pharmacyToDeleteId) return;

  if (window.store && window.store.pharmacies) {
    window.store.pharmacies.delete(pharmacyToDeleteId);
  } else if (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.pharmacies)) {
    window.MASTER_DATA.pharmacies = window.MASTER_DATA.pharmacies.filter((p) => p.id !== pharmacyToDeleteId);
    if (typeof window.saveDataToStorage === "function") window.saveDataToStorage();
  }

  closeDeletePharmacyModal();
  renderPharmaciesReport();
  if (typeof showToast === "function") showToast("Pharmacy deleted successfully.", "info");
}

function onPharmacyFilterChange() {
  const results = document.getElementById("pharmaciesResultsContainer");
  if (results && results.style.display === "block" && typeof renderPharmaciesReport === "function") {
    renderPharmaciesReport();
  }
}

function onPharmacyLmChange() {
  if (typeof window.onReportLmChange === "function") {
    window.onReportLmChange("pharmacies");
  }
}

function onPharmacyDmChange() {
  if (typeof window.onReportDmChange === "function") {
    window.onReportDmChange("pharmacies");
  }
}

function initPharmaciesDirectory(user) {
  // Directories only render when user clicks Show
}

function exportPharmaciesDirectory() {
  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  
  const pharmsToExport = getScopedPharmacies(true);

  if (!pharmsToExport || pharmsToExport.length === 0) {
    const msg = "No pharmacy records found to export.";
    if (typeof showToast === "function") showToast(msg, "warning");
    return;
  }

  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
  const allUsers = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []);
  const allLines = (window.store && window.store.productLines ? window.store.productLines.getAll() : (window.MASTER_DATA && window.MASTER_DATA.productLines) || []);
  const areaById = new Map(allAreas.map((a) => [a.id, a]));
  const userById = new Map(allUsers.map((u) => [u.id, u]));
  const lineById = new Map(allLines.map((l) => [l.id, l]));

  const headers = [
      "Pharmacy Name",
      "Territory / Area",
      "Product Line",
      "Assigned Rep",
      "Phone",
      "Address",
      "Target Visits/Mo",
      "Status",
    ];

  const rows = pharmsToExport.map((p) => {
    const pharmName = p.name || p.nameAr || "";
    const areaObj = p.areaId ? areaById.get(p.areaId) : null;
    const areaName = (areaObj ? areaObj.name : "") || p.area || "";

    // Product Line
    let lineName = "";
    const effLineId = p.lineId || (areaObj ? areaObj.lineId : null);
    if (effLineId) {
      const lineObj = lineById.get(effLineId);
      if (lineObj) lineName = lineObj.name || lineObj.id;
    } else if (Array.isArray(p.lineIds) && p.lineIds.length > 0) {
      lineName = p.lineIds.map((lid) => { const l = lineById.get(lid); return l ? (l.name || l.id) : lid; }).join(", ");
    }

    let repName = "";
    const resolvedRepId = p.repId || (areaObj ? areaObj.repId : "") || "";
    if (resolvedRepId) {
      const u = userById.get(resolvedRepId);
      if (u) repName = u.name;
    }

    const phone = p.phone || "";
    const addr = p.address || "";
    const targetVisits = p.targetVisitsPerMonth != null ? p.targetVisitsPerMonth : (p.visitFrequency || "");
    const status = p.status || "active";

    return [pharmName, areaName, lineName, repName, phone, addr, targetVisits, status];
  });

  const dateStr = (typeof window.getSystemTodayStr === "function" ? window.getSystemTodayStr() : (() => {
    const now = (typeof window.getSystemDate === "function" ? window.getSystemDate() : new Date());
    const pad = (n) => String(n).padStart(2, "0");
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  })());
  const fileName = `pharmacies_directory_${dateStr}`;
  const sheetTitle = "Pharmacies";

  if (typeof window.downloadExcelOrCsv === "function") {
    window.downloadExcelOrCsv(fileName, sheetTitle, rows, headers);
  } else {
    const escapeCsv = (val) => {
      let s = val === null || val === undefined ? "" : String(val);
      if (/^\s*[=+\-@\t\r]/.test(s)) {
        s = "'" + s;
      }
      if (s.includes('"') || s.includes(",") || s.includes("\n") || s.includes("\r") || s.startsWith("'")) {
        return '"' + s.replace(/"/g, '""') + '"';
      }
      return s;
    };
    const csvContent = [headers.map(escapeCsv).join(","), ...rows.map((r) => r.map(escapeCsv).join(","))].join("\r\n");
    const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${fileName}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    const successMsg = "Directory exported successfully (.csv)";
    if (typeof showToast === "function") showToast(successMsg, "success");
  }
}

window.getScopedPharmacies = getScopedPharmacies;
window.exportPharmaciesDirectory = exportPharmaciesDirectory;
window.renderPharmaciesReport = renderPharmaciesReport;
window.initPharmaciesDirectory = initPharmaciesDirectory;
window.openPharmacyModal = openPharmacyModal;
window.closePharmacyModal = closePharmacyModal;
window.savePharmacy = savePharmacy;
window.openDeletePharmacyModal = openDeletePharmacyModal;
window.closeDeletePharmacyModal = closeDeletePharmacyModal;
window.confirmDeletePharmacy = confirmDeletePharmacy;
window.onPharmacyFilterChange = onPharmacyFilterChange;
window.onPharmacyLmChange = onPharmacyLmChange;
window.onPharmacyDmChange = onPharmacyDmChange;

// Global document event delegation for Edit/Delete buttons and Enter key
if (typeof document !== "undefined") {
  document.addEventListener("click", (e) => {
    const editBtn = e.target.closest(".btn-edit-pharmacy");
    if (editBtn) {
      const pharmId = editBtn.dataset.id;
      if (typeof openPharmacyModal === "function") openPharmacyModal(pharmId);
      return;
    }
    const deleteBtn = e.target.closest(".btn-delete-pharmacy");
    if (deleteBtn) {
      const pharmId = deleteBtn.dataset.id;
      if (typeof openDeletePharmacyModal === "function") openDeletePharmacyModal(pharmId);
      return;
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target && e.target.id === "pharmacySearchInput") {
      if (typeof renderPharmaciesReport === "function") {
        renderPharmaciesReport();
      }
    }
  });
}

