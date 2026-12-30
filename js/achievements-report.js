// Self-contained, robust HTML escaper to guarantee zero crashing and anti-XSS safety
if (typeof window.escapeHtml !== "function") {
  window.escapeHtml = function (str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  };
}

// Safe localization helper for achievements report
function getAchTranslation(key, fallback) {
  if (window.ActivitiesCore && typeof window.ActivitiesCore.t === "function") {
    return window.ActivitiesCore.t(key, fallback);
  }
  if (typeof window.t === "function") {
    return window.t(key, fallback);
  }
  return fallback || key;
}

/**
 * @file achievements-report.js
 * @description Reports page - "Achievements" tab: Territory/Rep sales
 * achievement broken down by product (Target vs Actual, in both Units
 * and Value), mirroring the real CRM's "Employees Achievement" report.
 * Depends on shared-report.js and sales-report.js (must load after both --
 * reuses store.targets, store.distributorSales, and sales-report.js's
 * getAllProductsFlat()).
 *
 * Built purely from real data: store.targets (Admin-entered, in Units +
 * Unit Price) and distributorSales rows that have been matched to a rep
 * AND a product (via the Area/Product alias linking in distributors.html).
 * Legacy demo rows (REPORTS_DATA.sales) are intentionally excluded --
 * they carry no productId, so they can't be placed in this breakdown.
 */

function getAchMonths() {
  return (typeof window !== 'undefined' && Array.isArray(window.MONTH_NAMES) && window.MONTH_NAMES.length === 12)
    ? window.MONTH_NAMES
    : ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
}

function getAchUserLineIds(uObj) {
  if (!uObj) return [];
  if (typeof window.getUserLines === 'function') {
    const dyn = window.getUserLines(uObj.id) || [];
    if (dyn.length > 0) return dyn.map((l) => l && l.id).filter(Boolean);
  }
  return Array.isArray(uObj.lineIds) && uObj.lineIds.length > 0
    ? uObj.lineIds
    : (uObj.lineId ? [uObj.lineId] : []);
}

function resolveAchSelectedLine() {
  const lineEl = document.getElementById('reportLineFilter');
  if (lineEl && typeof lineEl.value === 'string') return lineEl.value;
  if (typeof window.selectedReportLineId === 'string') return window.selectedReportLineId;
  return 'all';
}

function ensureAchMonthCheckboxes() {
  const container = document.getElementById('achMonthCheckboxList');
  if (!container) return;
  const lang = typeof getCurrentLang === 'function' ? getCurrentLang() : 'en';
  if (container.dataset.populated && container.dataset.lang === lang) return;
  const now = (window.getSystemDate && window.getSystemDate()) || new Date();
  const monthsList = getAchMonths();
  const prevChecked = container.dataset.populated
    ? new Set(Array.from(container.querySelectorAll('.ach-month-checkbox:checked')).map((cb) => cb.value))
    : null;
  container.textContent = '';
  const currentMonthVal = String(now.getMonth() + 1).padStart(2, '0');
  monthsList.forEach((m, idx) => {
    const val = String(idx + 1).padStart(2, '0');
    const label = document.createElement('label');
    label.className = 'multi-select-item';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'ach-month-checkbox';
    cb.value = val;
    if (prevChecked ? prevChecked.has(val) : val === currentMonthVal) cb.checked = true;
    cb.addEventListener('change', window.onAchMonthCheckboxChange);
    const span = document.createElement('span');
    span.textContent = m;
    label.appendChild(cb);
    label.appendChild(span);
    container.appendChild(label);
  });
  container.dataset.populated = 'true';
  container.dataset.lang = lang;
  updateAchMonthDropdownLabel();
}

window.toggleAchMonthDropdown = function(e) {
  if (e) {
    if (typeof e.stopPropagation === 'function') e.stopPropagation();
    if (typeof e.preventDefault === 'function') e.preventDefault();
  }
  ensureAchMonthCheckboxes();
  const menu = document.getElementById('achMonthDropdownMenu');
  if (menu) menu.classList.toggle('show');
};

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('languageChanged', function() {
    ensureAchMonthCheckboxes();
    updateAchMonthDropdownLabel();
  });
}

window.closeAchMonthDropdown = function() {
  const menu = document.getElementById('achMonthDropdownMenu');
  if (menu) menu.classList.remove('show');
};

// Global click-outside listener to dismiss month dropdown
document.addEventListener('click', function(e) {
  const menu = document.getElementById('achMonthDropdownMenu');
  if (!menu || !menu.classList.contains('show')) return;
  const trigger = document.getElementById('achMonthDropdownTrigger') || document.querySelector('.ach-month-btn');
  if (trigger && (trigger === e.target || trigger.contains(e.target))) return;
  if (menu.contains(e.target)) return;
  window.closeAchMonthDropdown();
});

window.toggleSelectAllAchMonths = function(isChecked) {
  document.querySelectorAll('.ach-month-checkbox').forEach((cb) => {
    cb.checked = isChecked;
  });
  updateAchMonthDropdownLabel();
};

window.onAchMonthCheckboxChange = function() {
  const allCheckboxes = document.querySelectorAll('.ach-month-checkbox');
  const checkedBoxes = document.querySelectorAll('.ach-month-checkbox:checked');
  const selectAll = document.getElementById('achSelectAllMonths');
  if (selectAll) {
    selectAll.checked = (allCheckboxes.length > 0 && allCheckboxes.length === checkedBoxes.length);
  }
  updateAchMonthDropdownLabel();
};

function updateAchMonthDropdownLabel() {
  const labelEl = document.getElementById('achMonthDropdownLabel');
  if (!labelEl) return;
  const monthsList = getAchMonths();
  const allBoxes = document.querySelectorAll('.ach-month-checkbox');
  const checkedBoxes = Array.from(document.querySelectorAll('.ach-month-checkbox:checked'));

  if (checkedBoxes.length === 0) {
    labelEl.textContent = 'No Months Selected';
  } else if (checkedBoxes.length === allBoxes.length && allBoxes.length > 0) {
    labelEl.textContent = 'All Months';
  } else if (checkedBoxes.length <= 2) {
    const names = checkedBoxes.map((cb) => {
      const idx = parseInt(cb.value, 10) - 1;
      return monthsList[idx];
    });
    labelEl.textContent = names.join(', ');
  } else {
    labelEl.textContent = `${checkedBoxes.length} Months Selected`;
  }
}

function getSelectedAchMonths() {
  const checked = document.querySelectorAll('.ach-month-checkbox:checked');
  return Array.from(checked).map((cb) => cb.value);
}

function populateAchFilters() {
  const yearSelect = document.getElementById('achYearSelect');
  const now = (window.getSystemDate && window.getSystemDate()) || new Date();

  ensureAchMonthCheckboxes();

  if (yearSelect && !yearSelect.dataset.populated) {
    if (!Array.from(yearSelect.options).some((o) => o.value === String(now.getFullYear()))) {
      const currentYear = String(now.getFullYear());
      const curYearNum = now.getFullYear();
      const defaultYears = [String(curYearNum - 1), String(curYearNum), String(curYearNum + 1)];
      const yearsList = typeof window.getDynamicYears === 'function' ? window.getDynamicYears() : defaultYears;
      yearsList.forEach((y) => {
        const opt = document.createElement('option');
        opt.value = y;
        opt.textContent = y;
        if (y === currentYear) opt.selected = true;
        yearSelect.appendChild(opt);
      });
    }
    yearSelect.dataset.populated = 'true';
  }

  populateAchAreas();

  ['achLmSelect', 'achDmSelect', 'achRepSelect'].forEach((selId) => {
    const el = document.getElementById(selId);
    if (el && !el.dataset.achAreaListenerBound) {
      el.dataset.achAreaListenerBound = 'true';
      el.addEventListener('change', () => {
        if (typeof queueMicrotask === 'function') {
          queueMicrotask(() => populateAchAreas());
        } else {
          setTimeout(() => populateAchAreas(), 0);
        }
      });
    }
  });
}

function populateAchAreas(filterUser) {
  const areaSelect = document.getElementById('achAreaSelect');
  if (!areaSelect) return;
  const prevVal = areaSelect.value;

  const curUser = filterUser || (typeof checkAuth === 'function' ? checkAuth() : null);
  const isRep = window.isRepRole ? window.isRepRole(curUser) : (curUser && (curUser.role === 'medical_rep' || curUser.role === 'rep'));
  const lmSelect = document.getElementById('achLmSelect');
  const dmSelect = document.getElementById('achDmSelect');
  const repSelect = document.getElementById('achRepSelect');
  const selectedRepVal = (repSelect && repSelect.value !== 'all') ? repSelect.value : ((dmSelect && dmSelect.value !== 'all') ? dmSelect.value : ((lmSelect && lmSelect.value !== 'all') ? lmSelect.value : 'all'));
  const selectedLineId = resolveAchSelectedLine();

  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
  let areasToDisplay = [];

  if (isRep && curUser) {
    const histAreaIds = new Set();
    if (window.store && window.store.territoryHistory && typeof window.store.territoryHistory.getAll === 'function') {
      (window.store.territoryHistory.getAll() || []).forEach((h) => {
        if ((h.repId === curUser.id || h.userId === curUser.id) && h.areaId) histAreaIds.add(h.areaId);
      });
    }
    const repAreas = window.store && window.store.areas ? window.store.areas.getByRep(curUser.id) : allAreas.filter((a) => a.repId === curUser.id);
    const repAreaSet = new Set(repAreas.map((a) => a.id));
    areasToDisplay = allAreas.filter((a) =>
      repAreaSet.has(a.id) ||
      a.repId === curUser.id ||
      (curUser.areaIds && curUser.areaIds.includes(a.id)) ||
      histAreaIds.has(a.id)
    );
  } else if (selectedRepVal && selectedRepVal.startsWith('vacant:')) {
    const vacantAreaId = selectedRepVal.split(':')[1];
    areasToDisplay = allAreas.filter((a) => a.id === vacantAreaId);
  } else if (selectedRepVal && selectedRepVal !== 'all' && selectedRepVal !== 'all_reps' && selectedRepVal !== 'all_dms') {
    const allUsers = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []);
    const selUser = allUsers.find((u) => u.id === selectedRepVal);
    const selUserRole = selUser ? (window.normalizeRole ? window.normalizeRole(selUser.role) : String(selUser.role || '').toLowerCase()) : '';
    const isLM = selUserRole === 'line_manager' || selUserRole === 'lm';
    const isDM = selUserRole === 'district_manager' || selUserRole === 'dm';

    if (isDM) {
      const repsUnderDM = allUsers.filter((u) => u.managerId === selectedRepVal || u.dmId === selectedRepVal).map((u) => u.id);
      areasToDisplay = allAreas.filter((a) => {
        if (a.repId && repsUnderDM.includes(a.repId)) return true;
        const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsers) : null;
        return mgrId === selectedRepVal;
      });
    } else if (isLM) {
      const dms = allUsers.filter((u) => u.managerId === selectedRepVal).map((d) => d.id);
      const lmReps = allUsers.filter((u) => u.managerId === selectedRepVal || dms.includes(u.managerId) || dms.includes(u.dmId)).map((u) => u.id);
      const lineLmsCount = (lineId) => allUsers.filter((u) => {
        const r = window.normalizeRole ? window.normalizeRole(u.role) : (u.role || '').toLowerCase();
        return (r === 'line_manager' || r === 'lm') && getAchUserLineIds(u).includes(lineId);
      }).length;
      const selLmLines = getAchUserLineIds(selUser);
      areasToDisplay = allAreas.filter((a) => {
        if (a.repId && lmReps.includes(a.repId)) return true;
        const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsers) : null;
        if (mgrId && (mgrId === selectedRepVal || dms.includes(mgrId))) return true;
        if (lineLmsCount(a.lineId) <= 1 && a.lineId && selLmLines.includes(a.lineId)) {
          return true;
        }
        return false;
      });
    } else {
      const selAreaIds = selUser ? (selUser.areaIds || (selUser.areaId ? [selUser.areaId] : [])) : [];
      const histAreaIds = new Set();
      if (window.store && window.store.territoryHistory && typeof window.store.territoryHistory.getAll === 'function') {
        (window.store.territoryHistory.getAll() || []).forEach((h) => {
          if ((h.repId === selectedRepVal || h.userId === selectedRepVal) && h.areaId) histAreaIds.add(h.areaId);
        });
      }
      areasToDisplay = allAreas.filter((a) => a.repId === selectedRepVal || selAreaIds.includes(a.id) || histAreaIds.has(a.id));
    }
  } else {
    const allUsers = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []);
    const curRole = curUser ? (window.normalizeRole ? window.normalizeRole(curUser.role) : (curUser.role || '').toLowerCase()) : '';
    const isAdminViewer = curRole === 'admin' || curRole === 'administrator' || curRole === 'hr';
    if (curUser && (curRole === 'district_manager' || curRole === 'dm')) {
      const repsUnderDM = allUsers.filter((u) => u.managerId === curUser.id || u.dmId === curUser.id).map((u) => u.id);
      areasToDisplay = allAreas.filter((a) => {
        if (a.repId && repsUnderDM.includes(a.repId)) return true;
        const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsers) : null;
        if (mgrId === curUser.id) return true;
        if (!mgrId && (a.dmId === curUser.id || a.managerId === curUser.id)) return true;
        return false;
      });
      areasToDisplay = areasToDisplay.filter((a) => selectedLineId === 'all' || a.lineId === selectedLineId);
    } else if (curUser && (curRole === 'line_manager' || curRole === 'lm')) {
      const dms = allUsers.filter((u) => u.managerId === curUser.id && (window.normalizeRole ? window.normalizeRole(u.role) === 'district_manager' : (u.role === 'district_manager' || u.role === 'dm')));
      const dmIds = dms.map((d) => d.id);
      const lmReps = allUsers.filter((u) => u.managerId === curUser.id || dmIds.includes(u.managerId) || dmIds.includes(u.dmId)).map((u) => u.id);
      const lineLmsCount = (lineId) => allUsers.filter((u) => {
        const r = window.normalizeRole ? window.normalizeRole(u.role) : (u.role || '').toLowerCase();
        return (r === 'line_manager' || r === 'lm') && getAchUserLineIds(u).includes(lineId);
      }).length;
      const curLmLines = getAchUserLineIds(curUser);
      areasToDisplay = allAreas.filter((a) => {
        if (a.repId && lmReps.includes(a.repId)) return true;
        const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsers) : null;
        if (mgrId && (mgrId === curUser.id || dmIds.includes(mgrId))) return true;
        if (!mgrId && (a.dmId && dmIds.includes(a.dmId))) return true;
        if (lineLmsCount(a.lineId) <= 1 && a.lineId && curLmLines.includes(a.lineId)) {
          return true;
        }
        return false;
      });
      areasToDisplay = areasToDisplay.filter((a) => selectedLineId === 'all' || a.lineId === selectedLineId);
    } else if (curUser && (curRole === 'business_unit' || curRole === 'bu' || curRole === 'general_manager' || curRole === 'gm')) {
      const subs = typeof window.getAllSubordinates === 'function' ? window.getAllSubordinates(curUser.id) : [];
      const subIds = new Set([curUser.id, ...subs.map((u) => u.id)]);
      areasToDisplay = allAreas.filter((a) => {
        if (a.repId && subIds.has(a.repId)) return true;
        const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsers) : null;
        if (mgrId && subIds.has(mgrId)) return true;
        if (a.dmId && subIds.has(a.dmId)) return true;
        if (a.buId && subIds.has(a.buId)) return true;
        return false;
      });
    } else if (curUser && (curRole === 'product_manager' || curRole === 'pm')) {
      const pmLineIds = getAchUserLineIds(curUser);
      areasToDisplay = allAreas.filter((a) => a.lineId && pmLineIds.includes(a.lineId));
    } else if (isAdminViewer) {
      areasToDisplay = selectedLineId !== 'all' ? allAreas.filter((a) => a.lineId === selectedLineId) : allAreas;
    } else {
      areasToDisplay = [];
    }
  }

  // Enforce viewer scope even when a specific rep/DM/LM is selected in dropdown
  if (curUser && !isRep && selectedRepVal && selectedRepVal !== 'all' && selectedRepVal !== 'all_reps' && selectedRepVal !== 'all_dms') {
    const allUsersScope = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []);
    const viewerRole = window.normalizeRole ? window.normalizeRole(curUser.role) : String(curUser.role || '').toLowerCase();
    const isAdminViewer = viewerRole === 'admin' || viewerRole === 'administrator' || viewerRole === 'hr';
    if (!isAdminViewer) {
      let viewerAllowedIds = null;
      if (viewerRole === 'district_manager' || viewerRole === 'dm') {
        const myReps = allUsersScope.filter((u) => u.managerId === curUser.id || u.dmId === curUser.id).map((u) => u.id);
        viewerAllowedIds = new Set(allAreas.filter((a) => {
          if (a.repId && myReps.includes(a.repId)) return true;
          const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsersScope) : null;
          return mgrId === curUser.id || (!mgrId && (a.dmId === curUser.id || a.managerId === curUser.id));
        }).map((a) => a.id));
      } else if (viewerRole === 'line_manager' || viewerRole === 'lm') {
        const dms = allUsersScope.filter((u) => u.managerId === curUser.id).map((d) => d.id);
        const lmReps = allUsersScope.filter((u) => u.managerId === curUser.id || dms.includes(u.managerId) || dms.includes(u.dmId)).map((u) => u.id);
        viewerAllowedIds = new Set(allAreas.filter((a) => {
          if (a.repId && lmReps.includes(a.repId)) return true;
          const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsersScope) : null;
          return (mgrId && (mgrId === curUser.id || dms.includes(mgrId))) || (a.dmId && dms.includes(a.dmId)) || a.lmId === curUser.id;
        }).map((a) => a.id));
      } else if (viewerRole === 'business_unit' || viewerRole === 'bu' || viewerRole === 'general_manager' || viewerRole === 'gm') {
        const subs = typeof window.getAllSubordinates === 'function' ? window.getAllSubordinates(curUser.id) : [];
        const subIds = new Set([curUser.id, ...subs.map((u) => u.id)]);
        viewerAllowedIds = new Set(allAreas.filter((a) => {
          if (a.repId && subIds.has(a.repId)) return true;
          const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsersScope) : null;
          return (mgrId && subIds.has(mgrId)) || (a.dmId && subIds.has(a.dmId)) || (a.lmId && subIds.has(a.lmId)) || (a.buId && subIds.has(a.buId));
        }).map((a) => a.id));
      } else if (viewerRole === 'product_manager' || viewerRole === 'pm') {
        const pmLineIds = typeof window.getUserLines === 'function'
          ? (window.getUserLines(curUser.id) || []).map((l) => l.id)
          : (curUser.lineIds || (curUser.lineId ? [curUser.lineId] : []));
        viewerAllowedIds = new Set(allAreas.filter((a) => a.lineId && pmLineIds.includes(a.lineId)).map((a) => a.id));
      } else {
        viewerAllowedIds = new Set();
      }
      if (viewerAllowedIds) {
        areasToDisplay = areasToDisplay.filter((a) => viewerAllowedIds.has(a.id));
      }
    }
  }

  // Vacant areas: own lines only (admin/HR full view). Same area exists
  // per line and manager matching by name leaks across lines.
  if (curUser) {
    const viewerRole = window.normalizeRole ? window.normalizeRole(curUser.role) : String(curUser.role || '').toLowerCase();
    if (viewerRole !== 'admin' && viewerRole !== 'administrator' && viewerRole !== 'hr') {
      const ownLineIds = getAchUserLineIds(curUser);
      areasToDisplay = areasToDisplay.filter((a) => a.repId || (a.lineId && ownLineIds.includes(a.lineId)));
    }
  }

  // Strict line isolation: filter areas by selected line if a line is active
  if (selectedLineId && selectedLineId !== 'all') {
    areasToDisplay = areasToDisplay.filter((a) => a.lineId === selectedLineId);
  }

  areaSelect.replaceChildren();
  const defaultOpt = document.createElement('option');
  defaultOpt.value = 'all';
  defaultOpt.textContent = 'All Areas';
  areaSelect.appendChild(defaultOpt);

  // Same area exists per line; on All Lines name the line in the label.
  const achLineNameById = new Map(
    (((window.store && window.store.productLines ? window.store.productLines.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.productLines) || []))
      .filter((l) => l && l.id).map((l) => [l.id, l.name])
  );
  areasToDisplay = areasToDisplay.slice().sort((x, y) =>
    String(achLineNameById.get(x.lineId) || '').localeCompare(String(achLineNameById.get(y.lineId) || '')) ||
    String(x.name || '').localeCompare(String(y.name || '')));
  areasToDisplay.forEach((a) => {
    const opt = document.createElement('option');
    opt.value = a.id;
    const isVacant = !a.repId;
    const vacantTag = isVacant ? ' [Vacant]' : '';
    const lineSuffix = (!selectedLineId || selectedLineId === 'all') && achLineNameById.get(a.lineId)
      ? ` - ${achLineNameById.get(a.lineId)}` : '';
    opt.textContent = `${a.name}${a.code ? ' (' + a.code + ')' : ''}${vacantTag}${lineSuffix}`;
    areaSelect.appendChild(opt);
  });

  if (prevVal && Array.from(areaSelect.options).some((o) => o.value === prevVal)) {
    areaSelect.value = prevVal;
  } else {
    areaSelect.value = 'all';
  }
}

window.populateAchAreas = populateAchAreas;

/**
 * Which rep ids this viewer is allowed to see. Returns null for
 * Admin/Business Unit (no restriction -- everyone), or an array of rep
 * ids for a Rep (just themselves), District Manager (their direct
 * reports), or Line Manager (every rep under their DMs).
 */
function getAchievementsScopeRepIds(user) {
  if (!user) return [];
  const role = window.normalizeRole ? window.normalizeRole(user?.role) : (user?.role || '').toLowerCase();
  const allUsers = typeof getSharedReportUsers === 'function'
    ? getSharedReportUsers()
    : ((window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []));
  const isRep = window.isRepRole ? window.isRepRole(user) : (user && (user.role === 'medical_rep' || user.role === 'rep'));

  let allowedRepIds = [];
  if (role === 'admin' || role === 'administrator') {
    allowedRepIds = null;
  } else if (isRep) {
    allowedRepIds = [user.id];
  } else if (role === 'district_manager') {
    const dmSubs = typeof window.getAllSubordinates === 'function' ? window.getAllSubordinates(user.id) : null;
    allowedRepIds = Array.isArray(dmSubs) && dmSubs.length > 0
      ? dmSubs.filter((u) => (window.isRepRole ? window.isRepRole(u) : (window.normalizeRole ? window.normalizeRole(u.role) === 'medical_rep' : (u.role === 'medical_rep' || u.role === 'rep')))).map((u) => u.id)
      : allUsers.filter((u) => (u.managerId === user.id || u.dmId === user.id) && (window.isRepRole ? window.isRepRole(u) : (window.normalizeRole ? window.normalizeRole(u.role) === 'medical_rep' : (u.role === 'medical_rep' || u.role === 'rep')))).map((u) => u.id);
  } else if (role === 'line_manager') {
    const dms = allUsers.filter((u) => u.managerId === user.id && (window.normalizeRole ? window.normalizeRole(u.role) === 'district_manager' : (u.role === 'district_manager' || u.role === 'dm')));
    const dmIds = dms.map((d) => d.id);
    allowedRepIds = allUsers.filter((u) => u.managerId === user.id || dmIds.includes(u.managerId) || dmIds.includes(u.dmId)).map((u) => u.id);
  } else if (role === 'business_unit' || role === 'general_manager' || role === 'gm') {
    const mySubordinates = typeof window.getAllSubordinates === 'function' ? window.getAllSubordinates(user.id) : [];
    allowedRepIds = mySubordinates
      .filter((u) => window.isRepRole ? window.isRepRole(u) : (u.role === 'medical_rep' || u.role === 'rep'))
      .map((u) => u.id);
  } else if (role === 'product_manager' || role === 'pm') {
    const pmLineIds = getAchUserLineIds(user);
    allowedRepIds = pmLineIds.length === 0
      ? []
      : allUsers
          .filter((u) => {
            const isRepU = window.isRepRole ? window.isRepRole(u) : (u.role === 'medical_rep' || u.role === 'rep');
            if (!isRepU) return false;
            const uLines = window.getUserLines ? window.getUserLines(u.id).map((l) => l.id) : (u.lineIds || (u.lineId ? [u.lineId] : []));
            return uLines.some((lid) => pmLineIds.includes(lid));
          })
          .map((u) => u.id);
  }

  const lmSelect = document.getElementById('achLmSelect');
  const dmSelect = document.getElementById('achDmSelect');
  const repSelect = document.getElementById('achRepSelect');
  const selectedRep = (repSelect && repSelect.value !== 'all') ? repSelect.value : ((dmSelect && dmSelect.value !== 'all') ? dmSelect.value : ((lmSelect && lmSelect.value !== 'all') ? lmSelect.value : 'all'));

  if (selectedRep && selectedRep !== 'all') {
    if (selectedRep.startsWith('vacant:')) {
      return allowedRepIds;
    }
    if (selectedRep === 'all_reps' || selectedRep === 'all_dms') {
      return allowedRepIds;
    }
    const normRoleFn = (u) => (window.normalizeRole ? window.normalizeRole(u && u.role) : String((u && u.role) || '').toLowerCase());
    const isLM = allUsers.some((u) => u.id === selectedRep && normRoleFn(u) === 'line_manager');
    if (isLM) {
      const dmsUnderLM = allUsers.filter((u) => u.managerId === selectedRep).map((u) => u.id);
      const repsUnderLM = allUsers.filter((u) => u.managerId === selectedRep || dmsUnderLM.includes(u.managerId) || dmsUnderLM.includes(u.dmId)).map((u) => u.id);
      return allowedRepIds ? repsUnderLM.filter((id) => allowedRepIds.includes(id)) : repsUnderLM;
    }
    const isDM = allUsers.some((u) => u.id === selectedRep && normRoleFn(u) === 'district_manager');
    if (isDM) {
      const repsUnderDM = allUsers.filter((u) => u.managerId === selectedRep || u.dmId === selectedRep).map((u) => u.id);
      return allowedRepIds ? repsUnderDM.filter((id) => allowedRepIds.includes(id)) : repsUnderDM;
    }
    if (allowedRepIds && !allowedRepIds.includes(selectedRep) && role !== 'admin') {
      return [];
    }
    return [selectedRep];
  }

  const selectedLineId = resolveAchSelectedLine();
  if (selectedLineId === '') {
    allowedRepIds = [];
  } else if (selectedLineId !== 'all') {
    const repsForLine = allUsers
      .filter((u) => (window.isRepRole ? window.isRepRole(u) : (u.role === 'medical_rep' || u.role === 'rep')))
      .filter((u) => {
        const repLines = window.getUserLines ? window.getUserLines(u.id) : [];
        return repLines.some((l) => l.id === selectedLineId);
      })
      .map((u) => u.id);
    allowedRepIds = allowedRepIds ? allowedRepIds.filter((id) => repsForLine.includes(id)) : repsForLine;
  }

  return allowedRepIds;
}
window.getAchievementsScopeRepIds = getAchievementsScopeRepIds;

/**
 * Builds the Territory/Area -> Product breakdown for achievements.
 * Territory-centric calculation supporting both assigned reps and vacant territories.
 * Ensures vacant territories with sales or targets are fully tracked and roll up to DMs/LMs.
 */
function buildAchievementsData(monthKeys, scopeRepIds) {
  const keys = (Array.isArray(monthKeys) ? [...monthKeys] : [monthKeys]).sort();
  if (!keys.length) return [];

  const curUser = (typeof checkAuth === 'function' ? checkAuth() : null) || {};
  const isRep = window.isRepRole ? window.isRepRole(curUser) : (curUser && (curUser.role === 'medical_rep' || curUser.role === 'rep'));
  const userRole = window.normalizeRole ? window.normalizeRole(curUser.role) : (curUser.role || '').toLowerCase();

  const keysSet = new Set(keys);
  const selectedLineId = resolveAchSelectedLine();

  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
  const allUsers = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []);
  const allProducts = typeof getAllProductsFlat === 'function' ? getAllProductsFlat() : [];
  const productsMap = new Map(allProducts.map((p) => [p.id, p]));
  const usersMap = new Map(allUsers.map((u) => [u.id, u]));
  const areasMap = new Map(allAreas.map((a) => [a.id, a]));

  const repToAreasListMap = new Map();
  allAreas.forEach((a) => {
    if (a.repId) {
      if (!repToAreasListMap.has(a.repId)) repToAreasListMap.set(a.repId, []);
      repToAreasListMap.get(a.repId).push(a);
    }
  });

  function resolveRepArea(repId, lineId, areaNameHint) {
    const list = repToAreasListMap.get(repId);
    if (!list || list.length === 0) return null;
    if (list.length === 1) return list[0].id;
    if (areaNameHint) {
      const hint = areaNameHint.toLowerCase().trim();
      const match = list.find((a) => (a.name && a.name.toLowerCase().trim() === hint) || (a.code && a.code.toLowerCase().trim() === hint));
      if (match) return match.id;
    }
    if (lineId) {
      const match = list.find((a) => a.lineId === lineId);
      if (match) return match.id;
    }
    if (repId) {
      const repUser = usersMap.get(repId);
      if (repUser && repUser.areaId && list.some((a) => a.id === repUser.areaId)) {
        return repUser.areaId;
      }
    }
    return null; // Fail-closed: Avoid arbitrary attribution to list[0] when ambiguous across multiple areas
  }

  // 1. Determine allowed areas based on viewer's role (Strict Fail-Closed)
  let allowedAreaIds = null;
  const isAdminViewer = userRole === 'admin' || userRole === 'administrator';

  if (isAdminViewer) {
    allowedAreaIds = new Set(allAreas.map((a) => a.id));
  } else if (userRole === 'general_manager' || userRole === 'gm' || userRole === 'business_unit' || userRole === 'bu') {
    const subs = typeof window.getAllSubordinates === 'function' ? window.getAllSubordinates(curUser.id) : [];
    const subIds = new Set([curUser.id, ...subs.map((u) => u.id)]);
    const gmDmIds = subs.filter((u) => {
      const r = window.normalizeRole ? window.normalizeRole(u.role) : (u.role || '').toLowerCase();
      return r === 'district_manager' || r === 'dm';
    }).map((d) => d.id);
    const gmAreas = allAreas.filter((a) => {
      if (a.repId && subIds.has(a.repId)) return true;
      const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsers) : null;
      if (mgrId && (subIds.has(mgrId) || gmDmIds.includes(mgrId))) return true;
      if (a.dmId && gmDmIds.includes(a.dmId)) return true;
      if (a.buId && subIds.has(a.buId)) return true;
      return false;
    });
    allowedAreaIds = new Set(gmAreas.map((a) => a.id));
  } else if (isRep) {
    const repAreas = allAreas.filter((a) => a.repId === curUser.id || (curUser.areaIds && curUser.areaIds.includes(a.id)));
    allowedAreaIds = new Set(repAreas.map((a) => a.id));
    // Include historical areas this rep covered during any of the selected months (Handover support)
    if (window.store && window.store.territoryHistory && typeof window.store.territoryHistory.getAll === 'function') {
      const thRecords = window.store.territoryHistory.getAll() || [];
      thRecords.forEach((h) => {
        if ((h.repId === curUser.id || h.userId === curUser.id) && h.areaId) {
          const s = (h.startDate || "2000-01").substring(0, 7);
          const e = (h.endDate || "2099-12").substring(0, 7);
          const overlaps = keys.some((mk) => {
            const m = (mk || "").substring(0, 7);
            return m >= s && m <= e;
          });
          if (overlaps) allowedAreaIds.add(h.areaId);
        }
      });
    }
  } else if (userRole === 'district_manager' || userRole === 'dm') {
    const dmReps = allUsers.filter((u) => u.managerId === curUser.id || u.dmId === curUser.id).map((u) => u.id);
    const dmAreas = allAreas.filter((a) => {
      if (a.repId && dmReps.includes(a.repId)) return true;
      const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsers) : null;
      if (mgrId === curUser.id) return true;
      if (!mgrId && (a.dmId === curUser.id || a.managerId === curUser.id)) return true;
      return false;
    });
    allowedAreaIds = new Set(dmAreas.map((a) => a.id));
  } else if (userRole === 'line_manager' || userRole === 'lm') {
    const dms = allUsers.filter((u) => u.managerId === curUser.id && (window.normalizeRole ? window.normalizeRole(u.role) === 'district_manager' : (u.role === 'district_manager' || u.role === 'dm')));
    const dmIds = dms.map((d) => d.id);
    const lmReps = allUsers.filter((u) => u.managerId === curUser.id || dmIds.includes(u.managerId) || dmIds.includes(u.dmId)).map((u) => u.id);
    const lineLmsCount = (lineId) => allUsers.filter((u) => {
      const r = window.normalizeRole ? window.normalizeRole(u.role) : (u.role || '').toLowerCase();
      return (r === 'line_manager' || r === 'lm') && getAchUserLineIds(u).includes(lineId);
    }).length;
    const curLmLines = getAchUserLineIds(curUser);
    const lmAreas = allAreas.filter((a) => {
      if (a.repId && lmReps.includes(a.repId)) return true;
      const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsers) : null;
      if (mgrId && (mgrId === curUser.id || dmIds.includes(mgrId))) return true;
      if (!mgrId && (a.dmId && dmIds.includes(a.dmId))) return true;
      if (lineLmsCount(a.lineId) <= 1 && a.lineId && curLmLines.includes(a.lineId)) {
        return true;
      }
      return false;
    });
    allowedAreaIds = new Set(lmAreas.map((a) => a.id));
  } else if (userRole === 'product_manager' || userRole === 'pm') {
    const pmLineIds = getAchUserLineIds(curUser);
    const pmAreas = allAreas.filter((a) => a.lineId && pmLineIds.includes(a.lineId));
    allowedAreaIds = new Set(pmAreas.map((a) => a.id));
  } else {
    // Strictly fail-closed for HR or unassigned roles
    allowedAreaIds = new Set();
  }

  // 2. Apply UI filters (rep filter / vacant filter & area filter)
  const achLmSelect = document.getElementById('achLmSelect');
  const achDmSelect = document.getElementById('achDmSelect');
  const achRepSelect = document.getElementById('achRepSelect');
  const selectedRepVal = (achRepSelect && achRepSelect.value !== 'all') ? achRepSelect.value : ((achDmSelect && achDmSelect.value !== 'all') ? achDmSelect.value : ((achLmSelect && achLmSelect.value !== 'all') ? achLmSelect.value : 'all'));
  const achAreaSelect = document.getElementById('achAreaSelect');
  const selectedArea = achAreaSelect ? achAreaSelect.value : 'all';

  const allHist = (window.store && window.store.territoryHistory && typeof window.store.territoryHistory.getAll === "function")
    ? (window.store.territoryHistory.getAll() || [])
    : [];

  function resolveHistoricalRepForMonth(areaId, monthKey, fallbackRepId) {
    if (!areaId || areaId === "area_unassigned") return null;
    if (allHist.length > 0) {
      const areaHist = allHist.filter((h) => h.areaId === areaId);
      if (areaHist.length > 0) {
        const m = (monthKey || "").substring(0, 7);
        const matches = areaHist.filter((h) => {
          const s = (h.startDate || "2000-01").substring(0, 7);
          const e = (h.endDate || "2099-12").substring(0, 7);
          return m >= s && m <= e;
        });
        if (matches.length > 0) {
          // Deterministically pick the most recent assignment active in monthKey (active/no endDate first, then latest startDate)
          matches.sort((a, b) => {
            const aActive = !a.endDate ? 1 : 0;
            const bActive = !b.endDate ? 1 : 0;
            if (aActive !== bActive) return bActive - aActive;
            const aEnd = String(a.endDate || "2099-12-31");
            const bEnd = String(b.endDate || "2099-12-31");
            if (aEnd !== bEnd) return bEnd.localeCompare(aEnd);
            return String(b.startDate || "").localeCompare(String(a.startDate || ""));
          });
          const matched = matches[0];
          if (matched && (matched.repId || matched.userId)) {
            return matched.repId || matched.userId;
          }
        }
        // Area has recorded handover history, and monthKey falls outside all intervals (vacant period)
        return null;
      }
    }
    return fallbackRepId || null;
  }

  const selUser = (selectedRepVal && selectedRepVal !== 'all') ? usersMap.get(selectedRepVal) : null;
  const selRole = selUser ? (window.normalizeRole ? window.normalizeRole(selUser.role) : (selUser.role || '').toLowerCase()) : '';

  let filteredAreaIds = new Set(allowedAreaIds);
  const histRepAreaIds = new Set();

  if (selectedRepVal && selectedRepVal !== 'all') {
    if (selectedRepVal.startsWith('vacant:')) {
      const vAreaId = selectedRepVal.split(':')[1];
      filteredAreaIds = allowedAreaIds.has(vAreaId) ? new Set([vAreaId]) : new Set();
    } else if (selectedRepVal === 'all_reps') {
      filteredAreaIds = new Set(Array.from(filteredAreaIds).filter((id) => {
        const a = areasMap.get(id);
        if (!a) return false;
        if (a.repId) return true;
        return keys.some((mKey) => Boolean(resolveHistoricalRepForMonth(id, mKey, null)));
      }));
    } else if (selectedRepVal === 'all_dms') {
      // Keep all
    } else {
      if (selRole === 'district_manager' || selRole === 'dm') {
        const dmReps = allUsers.filter((u) => u.managerId === selectedRepVal || u.dmId === selectedRepVal).map((u) => u.id);
        const dmUserAreaIds = selUser ? (selUser.areaIds || (selUser.areaId ? [selUser.areaId] : [])) : [];
        filteredAreaIds = new Set(Array.from(filteredAreaIds).filter((id) => {
          const a = areasMap.get(id);
          if (!a) return false;
          if (a.repId && dmReps.includes(a.repId)) return true;
          if (dmUserAreaIds.includes(a.id)) return true;
          const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsers) : null;
          return mgrId === selectedRepVal;
        }));
      } else if (selRole === 'line_manager' || selRole === 'lm') {
        const dms = allUsers.filter((u) => u.managerId === selectedRepVal).map((d) => d.id);
        const lmReps = allUsers.filter((u) => u.managerId === selectedRepVal || dms.includes(u.managerId) || dms.includes(u.dmId)).map((u) => u.id);
        const lmUserLineIds = getAchUserLineIds(selUser);
        const lineLmsCount = (lineId) => allUsers.filter((u) => {
          const r = window.normalizeRole ? window.normalizeRole(u.role) : (u.role || '').toLowerCase();
          return (r === 'line_manager' || r === 'lm') && getAchUserLineIds(u).includes(lineId);
        }).length;
        filteredAreaIds = new Set(Array.from(filteredAreaIds).filter((id) => {
          const a = areasMap.get(id);
          if (!a) return false;
          if (a.repId && (lmReps.includes(a.repId) || dms.includes(a.repId))) return true;
          const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsers) : null;
          if (mgrId && (mgrId === selectedRepVal || dms.includes(mgrId))) return true;
          if (lineLmsCount(a.lineId) <= 1 && a.lineId && lmUserLineIds.includes(a.lineId)) return true;
          return false;
        }));
      } else {
        const repUserAreaIds = selUser ? (selUser.areaIds || (selUser.areaId ? [selUser.areaId] : [])) : [];
        if (allHist.length > 0) {
          allHist.forEach((h) => {
            if (h.repId === selectedRepVal || h.userId === selectedRepVal) {
              const hs = (h.startDate || "2000-01").substring(0, 7);
              const he = (h.endDate || "2099-12").substring(0, 7);
              const inPeriod = keys.some((k) => k >= hs && k <= he);
              if (inPeriod) histRepAreaIds.add(h.areaId);
            }
          });
        }
        filteredAreaIds = new Set(Array.from(filteredAreaIds).filter((id) => {
          const a = areasMap.get(id);
          return a && (a.repId === selectedRepVal || repUserAreaIds.includes(a.id) || histRepAreaIds.has(a.id));
        }));
      }
    }
  }

  if (selectedArea && selectedArea !== 'all') {
    filteredAreaIds = filteredAreaIds.has(selectedArea) ? new Set([selectedArea]) : new Set();
  }

  if (selectedLineId === '') {
    filteredAreaIds = new Set();
  } else if (selectedLineId !== 'all') {
    filteredAreaIds = new Set(Array.from(filteredAreaIds).filter((id) => {
      const a = areasMap.get(id);
      if (!a) return false;
      if (a.lineId) return a.lineId === selectedLineId;
      if (a.repId) {
        const rep = usersMap.get(a.repId);
        const repLines = rep ? (window.getUserLines ? window.getUserLines(rep.id).map((l) => l.id) : (rep.lineIds || (rep.lineId ? [rep.lineId] : []))) : [];
        if (repLines.includes(selectedLineId)) return true;
      }
      return false;
    }));
  }

  // Actively filter by scopeRepIds if provided (preserve histRepAreaIds so selected rep's handover months stay intact)
  if (!isRep && Array.isArray(scopeRepIds)) {
    const repSet = new Set(scopeRepIds);
    filteredAreaIds = new Set(Array.from(filteredAreaIds).filter((id) => {
      const a = areasMap.get(id);
      return a && ((a.repId && repSet.has(a.repId)) || !a.repId || histRepAreaIds.has(a.id));
    }));
  }

  // 3. Load Targets and Distributor Sales
  let targets = (window.store && window.store.targets ? window.store.targets.getAll() : [])
    .filter((t) => keysSet.has(t.month));

  // Keep rows with no productId here: they are unknown/unassigned-product
  // rows and must be counted below, not filtered out before counting.
  let salesRows = (window.store && window.store.distributorSales ? window.store.distributorSales.getAll() : [])
    .filter((s) => keysSet.has(s.month));

  // Sales type filter (Total / Private / Bulk)
  const achSalesTypeSelect = document.getElementById('achSalesTypeSelect');
  const activeAchType = achSalesTypeSelect ? achSalesTypeSelect.value : 'all';
  if (activeAchType === "private") {
    salesRows = salesRows.filter((s) => s.salesType !== "bulk");
  } else if (activeAchType === "bulk") {
    salesRows = salesRows.filter((s) => s.salesType === "bulk");
  }
  // Targets are monthly totals split by the privatePercent snapshot stored
  // on each record (Marco, 2026-12-29): Private denominator is
  // total x privatePercent, Bulk is the rest, so changing the line default
  // in Settings never rewrites past months. Legacy records without a
  // snapshot keep their old behaviour (all Private, no Bulk denominator).
  const targetSplitFactor = (t) => {
    if (activeAchType !== "private" && activeAchType !== "bulk") return 1;
    const pct = Number(t && t.privatePercent);
    const privatePct = Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 100;
    return (activeAchType === "private" ? privatePct : 100 - privatePct) / 100;
  };

  const curAllowedLineIds = (typeof getPharmSalesAllowedLineIds === 'function')
    ? getPharmSalesAllowedLineIds(curUser)
    : null;

  // Sales rows whose product is not in the catalogue cannot be placed on a line.
  // They used to vanish silently; count them so the screen can say how many.
  let unknownProductRowCount = 0;
  const keepKnownProduct = (s) => {
    const prod = productsMap.get(s.productId);
    if (!prod) {
      unknownProductRowCount += 1;
      return false;
    }
    return true;
  };

  if (selectedLineId && selectedLineId !== 'all') {
    targets = targets.filter((t) => {
      const prod = productsMap.get(t.productId);
      return prod && prod.lineId === selectedLineId;
    });
    salesRows = salesRows.filter((s) => keepKnownProduct(s) && productsMap.get(s.productId).lineId === selectedLineId);
  } else if (curAllowedLineIds !== null) {
    targets = targets.filter((t) => {
      const prod = productsMap.get(t.productId);
      return prod && curAllowedLineIds.includes(prod.lineId);
    });
    salesRows = salesRows.filter((s) => keepKnownProduct(s) && curAllowedLineIds.includes(productsMap.get(s.productId).lineId));
  } else {
    // Admin/HR all-lines: unknown/unassigned products are still counted
    // and reported, exactly like the line-filtered paths above.
    salesRows = salesRows.filter((s) => keepKnownProduct(s));
  }
  if ((userRole === 'product_manager' || userRole === 'pm') && Array.isArray(curUser.productIds) && curUser.productIds.length) {
    const pmProd = new Set(curUser.productIds.map(String));
    targets = targets.filter((t) => pmProd.has(String(t.productId)));
    salesRows = salesRows.filter((s) => pmProd.has(String(s.productId)));
  }
  window.__achUnknownProductRows = unknownProductRowCount;

  // 4. Map Targets & Sales into cellMap keyed by (areaId + '||' + repPart + '||' + productId)
  const areaNameToAreasMap = new Map();
  allAreas.forEach((a) => {
    if (!a || !a.name) return;
    const key = a.name.toLowerCase().trim();
    if (!areaNameToAreasMap.has(key)) areaNameToAreasMap.set(key, []);
    areaNameToAreasMap.get(key).push(a);
  });

  function resolveAreaIdByName(rawName, lineId) {
    if (!rawName) return null;
    const candidates = areaNameToAreasMap.get(String(rawName).toLowerCase().trim());
    if (!candidates || candidates.length === 0) return null;
    if (candidates.length === 1) return candidates[0].id;
    if (lineId) {
      const byLine = candidates.filter((a) => a.lineId === lineId);
      if (byLine.length === 1) return byLine[0].id;
    }
    // Ambiguous across multiple lines: fail closed so it is counted as unassigned
    return null;
  }

  let unassignedSalesCount = 0;
  let unassignedSalesValue = 0;

  const canSeeUnassigned = isAdminViewer && selectedArea === 'all' && (!selectedRepVal || selectedRepVal === 'all');
  const unassignedTerritoryText = getAchTranslation("unassignedTerritory", "Unassigned Territory");
  const unassignedText = getAchTranslation("unassigned", "Unassigned");

  if (!areasMap.has("area_unassigned")) {
    areasMap.set("area_unassigned", { id: "area_unassigned", name: unassignedTerritoryText, code: "UNASSIGNED" });
  }

  const cellMap = {};
  const targetRepByAreaProdMonth = new Map();

  function resolveRowRepId(areaId, month, explicitRepId) {
    if (explicitRepId) return explicitRepId;
    const area = areasMap.get(areaId);
    const defaultRep = area ? area.repId : null;
    return resolveHistoricalRepForMonth(areaId, month, defaultRep);
  }

  targets.forEach((t) => {
    const prod = productsMap.get(t.productId);
    let tAreaId = t.areaId;
    if (!tAreaId && t.area) {
      tAreaId = resolveAreaIdByName(t.area, t.lineId || (prod && prod.lineId));
    }
    if (!tAreaId && t.repId) {
      tAreaId = resolveRepArea(t.repId, t.lineId, t.area);
    }
    if (!tAreaId) {
      if (canSeeUnassigned) {
        tAreaId = "area_unassigned";
        filteredAreaIds.add("area_unassigned");
      } else {
        return;
      }
    }
    if (!filteredAreaIds.has(tAreaId)) return;

    if (!prod && productsMap.size > 0) return;
    if (selectedLineId === '') {
    filteredAreaIds = new Set();
  } else if (selectedLineId !== 'all') {
      if (!prod || prod.lineId !== selectedLineId) return;
    } else {
      const area = areasMap.get(tAreaId);
      if (area && area.lineId) {
        if (prod && prod.lineId && prod.lineId !== area.lineId) return;
      }
    }

    const tRepId = resolveRowRepId(tAreaId, t.month, t.repId);
    if (tRepId && tAreaId && t.productId && t.month) {
      targetRepByAreaProdMonth.set(`${tAreaId}||${t.productId}||${t.month}`, tRepId);
    }
    const repPart = tRepId ? tRepId : (tAreaId === "area_unassigned" ? "unassigned" : "vacant");
    const key = tAreaId + '||' + repPart + '||' + t.productId;
    if (!cellMap[key]) {
      cellMap[key] = { areaId: tAreaId, repId: tRepId, productId: t.productId, sUnit: 0, sValue: 0, tUnit: 0, tValue: 0, byMonth: {} };
    }
    const parsedTarget = t.target != null && t.target !== "" ? parseFloat(t.target) : NaN;
    const tVal = !isNaN(parsedTarget) && parsedTarget >= 0 ? parsedTarget : ((parseFloat(t.targetUnits) || 0) * (parseFloat(t.unitPrice) || 0));
    const splitFactor = targetSplitFactor(t);
    cellMap[key].tUnit += (parseFloat(t.targetUnits) || 0) * splitFactor;
    cellMap[key].tValue += tVal * splitFactor;
    if (t.month) {
      if (!cellMap[key].byMonth[t.month]) cellMap[key].byMonth[t.month] = { target: 0, actual: 0 };
      cellMap[key].byMonth[t.month].target += tVal * splitFactor;
    }
  });

  salesRows.forEach((s) => {
    const prod = productsMap.get(s.productId);
    const sLineId = s.lineId || (prod && prod.lineId) || null;
    let sAreaId = s.areaId;
    if (!sAreaId && s.area) {
      sAreaId = resolveAreaIdByName(s.area, sLineId);
    }
    if (!sAreaId && s.areaRaw) {
      sAreaId = resolveAreaIdByName(s.areaRaw, sLineId);
    }
    if (!sAreaId && s.repId) {
      sAreaId = resolveRepArea(s.repId, sLineId, s.area || s.areaRaw);
    }
    if (!sAreaId) {
      unassignedSalesCount++;
      unassignedSalesValue += (parseFloat(s.value) || 0);
      if (canSeeUnassigned) {
        sAreaId = "area_unassigned";
        filteredAreaIds.add("area_unassigned");
      } else {
        return;
      }
    }
    if (!filteredAreaIds.has(sAreaId)) return;

    if (!prod && productsMap.size > 0) return;
    if (selectedLineId === '') {
    filteredAreaIds = new Set();
  } else if (selectedLineId !== 'all') {
      if (!prod || prod.lineId !== selectedLineId) return;
    } else {
      const area = areasMap.get(sAreaId);
      if (area && area.lineId) {
        if (prod && prod.lineId && prod.lineId !== area.lineId) return;
      }
    }

    const matchedTargetRep = (!s.repId && sAreaId && s.productId && s.month)
      ? targetRepByAreaProdMonth.get(`${sAreaId}||${s.productId}||${s.month}`)
      : null;
    const sRepId = s.repId || matchedTargetRep || resolveRowRepId(sAreaId, s.month, null);
    const repPart = sRepId ? sRepId : (sAreaId === "area_unassigned" ? "unassigned" : "vacant");
    const key = sAreaId + '||' + repPart + '||' + s.productId;
    if (!cellMap[key]) {
      cellMap[key] = { areaId: sAreaId, repId: sRepId, productId: s.productId, sUnit: 0, sValue: 0, tUnit: 0, tValue: 0, byMonth: {} };
    }
    cellMap[key].sUnit += parseFloat(s.quantity) || 0;
    const sVal = parseFloat(s.value) || 0;
    cellMap[key].sValue += sVal;
    if (s.month) {
      if (!cellMap[key].byMonth[s.month]) cellMap[key].byMonth[s.month] = { target: 0, actual: 0 };
      cellMap[key].byMonth[s.month].actual += sVal;
    }
  });

  // 5. Build Territory/Area Groups partitioned by area and historical rep
  const areaGroups = {};
  Object.values(cellMap).forEach((cell) => {
    const groupKey = cell.areaId + '||' + (cell.repId || 'vacant');
    if (!areaGroups[groupKey]) {
      const area = areasMap.get(cell.areaId);
      const repId = cell.repId || null;
      const rep = repId ? usersMap.get(repId) : null;
      const isUnassignedArea = cell.areaId === "area_unassigned";
      areaGroups[groupKey] = {
        groupKey: groupKey,
        areaId: cell.areaId,
        areaName: area ? area.name : (isUnassignedArea ? unassignedTerritoryText : cell.areaId),
        areaCode: area ? area.code : (isUnassignedArea ? "UNASSIGNED" : ""),
        repId: repId,
        repName: rep ? rep.name : (isUnassignedArea ? unassignedText : "Vacant"),
        isVacant: !rep && !isUnassignedArea,
        totalSUnit: 0,
        totalSValue: 0,
        totalTUnit: 0,
        totalTValue: 0,
        byMonth: {},
        products: [],
      };
    }
    const g = areaGroups[groupKey];
    if (cell.byMonth) {
      Object.keys(cell.byMonth).forEach((mKey) => {
        if (!g.byMonth[mKey]) g.byMonth[mKey] = { target: 0, actual: 0 };
        g.byMonth[mKey].target += cell.byMonth[mKey].target || 0;
        g.byMonth[mKey].actual += cell.byMonth[mKey].actual || 0;
      });
    }
    const roundAch2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
    const prod = productsMap.get(cell.productId);
    const sUnitR = roundAch2(cell.sUnit);
    const sValueR = roundAch2(cell.sValue);
    const tUnitR = roundAch2(cell.tUnit);
    const tValueR = roundAch2(cell.tValue);
    g.products.push({
      productId: cell.productId,
      productName: prod ? prod.name : cell.productId,
      sUnit: sUnitR,
      sValue: sValueR,
      tUnit: tUnitR,
      tValue: tValueR,
      pct: tValueR > 0 ? (sValueR / tValueR) * 100 : null,
    });
    g.totalSUnit = roundAch2(g.totalSUnit + sUnitR);
    g.totalSValue = roundAch2(g.totalSValue + sValueR);
    g.totalTUnit = roundAch2(g.totalTUnit + tUnitR);
    g.totalTValue = roundAch2(g.totalTValue + tValueR);
  });

  // Ensure every brick/territory group displays all products belonging to its line (even with 0 sales/target)
  const lineProductsListMap = new Map();
  productsMap.forEach((p) => {
    if (!p || !p.lineId) return;
    if (!lineProductsListMap.has(p.lineId)) lineProductsListMap.set(p.lineId, []);
    lineProductsListMap.get(p.lineId).push(p);
  });
  Object.values(areaGroups).forEach((g) => {
    if (g.areaId === "area_unassigned") return;
    const areaObj = areasMap.get(g.areaId);
    const effLineId = (selectedLineId && selectedLineId !== 'all')
      ? selectedLineId
      : (areaObj && areaObj.lineId ? areaObj.lineId : null);
    if (!effLineId) return;
    const lineProds = lineProductsListMap.get(effLineId) || [];
    const existingIds = new Set(g.products.map((p) => p.productId));
    lineProds.forEach((p) => {
      if (!existingIds.has(p.id)) {
        g.products.push({
          productId: p.id,
          productName: p.name,
          sUnit: 0,
          sValue: 0,
          tUnit: 0,
          tValue: 0,
          pct: null,
        });
      }
    });
    g.products.sort((a, b) => String(a.productName || '').localeCompare(String(b.productName || ''), ['en', 'ar'], { numeric: true, sensitivity: 'base' }));
  });

  // Say it on the screen, not only in the console: a count of sales rows the report
  // could not place is exactly what a manager needs to distrust (or fix) the total.
  window.__achUnassignedSales = { rows: unassignedSalesCount, value: unassignedSalesValue };
  if (unassignedSalesCount > 0) {
    console.warn(`[Achievements] ${unassignedSalesCount} sales transaction(s) (${unassignedSalesValue.toLocaleString("en-US")} EGP) could not be resolved to a specific territory and were grouped under '${unassignedTerritoryText}'.`);
  }
  let groups = Object.values(areaGroups);

  // Detect handover occurrences BEFORE single-rep filtering so badge stays accurate
  const territoryCounts = {};
  groups.forEach((g) => {
    if (g.areaId && g.areaId !== "area_unassigned") {
      territoryCounts[g.areaId] = (territoryCounts[g.areaId] || 0) + 1;
    }
  });
  groups.forEach((g) => {
    if (territoryCounts[g.areaId] > 1) {
      g.isHandover = true;
    }
  });

  // Isolate a logged-in Rep to their own months only (never expose another rep's post-handover sales/targets)
  if (isRep && curUser && curUser.id) {
    groups = groups.filter((g) => g.repId === curUser.id);
  } else if (!isRep && selectedRepVal && selectedRepVal !== 'all' && selectedRepVal !== 'all_reps' && selectedRepVal !== 'all_dms' && !selectedRepVal.startsWith('vacant:') && (!selRole || (selRole !== 'district_manager' && selRole !== 'dm' && selRole !== 'line_manager' && selRole !== 'lm'))) {
    groups = groups.filter((g) => g.repId === selectedRepVal);
  }

  groups.forEach((g) => {
    g.totalPct = g.totalTValue > 0 ? (g.totalSValue / g.totalTValue) * 100 : null;
  });

  // Compute monthlyTotals strictly from surviving groups
  const monthlyTotals = {};
  keys.forEach((k) => {
    monthlyTotals[k] = { target: 0, actual: 0 };
  });
  const roundMonthly2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
  groups.forEach((g) => {
    if (!g.byMonth) return;
    Object.keys(g.byMonth).forEach((mKey) => {
      if (monthlyTotals[mKey]) {
        monthlyTotals[mKey].target = roundMonthly2(monthlyTotals[mKey].target + (g.byMonth[mKey].target || 0));
        monthlyTotals[mKey].actual = roundMonthly2(monthlyTotals[mKey].actual + (g.byMonth[mKey].actual || 0));
      }
    });
  });

  // Sort: assigned reps first, then vacant areas
  groups.sort((a, b) => {
    if (a.isVacant !== b.isVacant) return a.isVacant ? 1 : -1;
    return String((a.isVacant ? a.areaName : a.repName) || '').localeCompare(String((b.isVacant ? b.areaName : b.repName) || ''));
  });
  groups.monthlyTotals = monthlyTotals;
  return groups;
}

function computeGrandProductTotals(groups) {
  const byProd = new Map();
  groups.forEach((g) => {
    (g.products || []).forEach((p) => {
      const key = p.productId || p.productName;
      if (!byProd.has(key)) {
        byProd.set(key, {
          productId: p.productId,
          productName: p.productName,
          tUnit: 0,
          sUnit: 0,
          tValue: 0,
          sValue: 0,
          pct: null,
        });
      }
      const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
      const entry = byProd.get(key);
      entry.tUnit = round2(entry.tUnit + (p.tUnit || 0));
      entry.sUnit = round2(entry.sUnit + (p.sUnit || 0));
      entry.tValue = round2(entry.tValue + (p.tValue || 0));
      entry.sValue = round2(entry.sValue + (p.sValue || 0));
    });
  });
  const list = Array.from(byProd.values()).map((entry) => ({
    ...entry,
    pct: entry.tValue > 0 ? (entry.sValue / entry.tValue) * 100 : null,
  }));
  list.sort((a, b) => String(a.productName || '').localeCompare(String(b.productName || ''), ['en', 'ar'], { numeric: true, sensitivity: 'base' }));
  return list;
}

/**
 * The sales rows the report could not place. They are already grouped under
 * "Unassigned Territory"; this says how many there were and what they are worth, so the
 * totals on screen can be read with that in mind.
 */
function renderAchUnassignedNote() {
  const el = document.getElementById("achUnassignedNote");
  if (!el) return;
  const info = window.__achUnassignedSales || { rows: 0, value: 0 };
  const rows = Number(info.rows) || 0;
  const unknownRows = Number(window.__achUnknownProductRows) || 0;
  if (rows <= 0 && unknownRows <= 0) {
    el.style.display = "none";
    el.textContent = "";
    return;
  }
  const parts = [];
  if (rows > 0) {
    const value = (Number(info.value) || 0).toLocaleString("en-US");
    parts.push(`${rows} sales row(s) worth ${value} EGP could not be matched to a territory and are grouped under "Unassigned Territory".`);
  }
  if (unknownRows > 0) {
    parts.push(`${unknownRows} sales row(s) were excluded: their product is not in the catalogue or not linked yet.`);
  }
  el.style.display = "block";
  el.textContent = parts.join(" ");
}

window.renderAchUnassignedNote = renderAchUnassignedNote;

function renderAchievementsReport() {
  // Say how many sales rows were left out because their product is unknown
  window.__achUnknownProductRows = 0;
  const prompt = document.getElementById('achievementsPromptContainer');
  const results = document.getElementById('achievementsResultsContainer');
  if (prompt) prompt.style.display = 'none';
  if (results) results.style.display = 'block';

  const achBtn = document.getElementById("achRunBtn") || document.querySelector('[onclick*="renderAchievementsReport"]');
  if (achBtn) {
    achBtn.disabled = true;
    achBtn.classList.add("disabled");
    achBtn.setAttribute("aria-busy", "true");
  }

  try {
    populateAchFilters();
    const yearSelect = document.getElementById('achYearSelect');
    const tbody = document.getElementById('achievementsReportTbody');
    if (!tbody) return;

    const now = (window.getSystemDate && window.getSystemDate()) || new Date();
    const year = yearSelect ? yearSelect.value : String(now.getFullYear());
    const selectedMonths = getSelectedAchMonths();
    const monthKeys = selectedMonths.map((m) => `${year}-${m}`);

    tbody.replaceChildren();
    let grandTarget = 0;
    let grandActual = 0;
    let grandTUnit = 0;
    let grandSUnit = 0;

    const kpiTarget = document.getElementById('kpiAchTotalTarget');
    const kpiActual = document.getElementById('kpiAchTotalActual');
    const kpiPct = document.getElementById('kpiAchOverallPct');
    const kpiReps = document.getElementById('kpiAchRepsCount');

    if (!selectedMonths.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" style="text-align: center; padding: 30px; color: var(--gray-500); font-style: italic;">
            Please select at least one month.
          </td>
        </tr>
      `;
      if (kpiTarget) kpiTarget.textContent = '0';
      if (kpiActual) kpiActual.textContent = '0';
      if (kpiPct) kpiPct.textContent = '0%';
      if (kpiReps) kpiReps.textContent = '0';
      if (typeof window.renderSalesTargetTrendChart === 'function') {
        window.renderSalesTargetTrendChart('achSalesTrendChart', { labels: [], targets: [], actuals: [] });
      }
      return;
    }

    const user = typeof checkAuth === 'function' ? checkAuth() : null;
    const scopeRepIds = getAchievementsScopeRepIds(user);
    const groups = buildAchievementsData(monthKeys, scopeRepIds);
    renderAchUnassignedNote();

  if (!groups.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" style="text-align: center; padding: 30px; color: var(--gray-500); font-style: italic;">
          No targets or rep/product-matched sales for selected months.
        </td>
      </tr>
    `;
    if (kpiTarget) kpiTarget.textContent = '0';
    if (kpiActual) kpiActual.textContent = '0';
    if (kpiPct) kpiPct.textContent = '0%';
    if (kpiReps) kpiReps.textContent = '0';
    if (typeof window.renderSalesTargetTrendChart === 'function') {
      const achMonths = getAchMonths();
      const emptyLabels = selectedMonths.map((mVal) => achMonths[parseInt(mVal, 10) - 1]);
      window.renderSalesTargetTrendChart('achSalesTrendChart', {
        labels: emptyLabels,
        targets: selectedMonths.map(() => 0),
        actuals: selectedMonths.map(() => 0)
      });
    }
    return;
  }
    groups.forEach((g) => {
      grandTarget += g.totalTValue;
      grandActual += g.totalSValue;
      grandTUnit += g.totalTUnit;
      grandSUnit += g.totalSUnit;
      const totalPctLabel = g.totalPct === null ? '—' : g.totalPct.toFixed(1) + '%';
      const totalPctColor = g.totalPct !== null && g.totalPct >= 100 ? 'var(--success)' : 'var(--warning)';

      const totalRow = document.createElement('tr');
      totalRow.className = 'ach-total-row';
      totalRow.style.fontWeight = '800';

      const handoverBadge = g.isHandover
        ? ` <span class="badge bg-info text-dark ms-1" style="font-size: 0.68rem; padding: 2px 6px; font-weight: 600;" title="Territory transferred during selected period">Handover</span>`
        : '';

      const titleCellHtml = g.isVacant
        ? `<div><strong>${window.escapeHtml(g.areaName)}</strong> <span class="badge bg-warning text-dark ms-1" style="font-size: 0.72rem; padding: 2px 6px;">Vacant</span>${handoverBadge}</div>
           <div style="font-size: 0.75rem; font-weight: 500; color: var(--gray-500);">${g.areaCode ? window.escapeHtml(g.areaCode) + ' • ' : ''}Unassigned Territory</div>`
        : `<div><strong>${window.escapeHtml(g.repName)}</strong>${handoverBadge}</div>
           <div style="font-size: 0.75rem; font-weight: 500; color: var(--gray-500);">${window.escapeHtml(g.areaName)}${g.areaCode ? ' (' + window.escapeHtml(g.areaCode) + ')' : ''}</div>`;

      const fmtNum = (n) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
      totalRow.innerHTML = `
        <td>${titleCellHtml}</td>
        <td>TOTAL</td>
        <td>${fmtNum(g.totalTUnit)}</td>
        <td>${fmtNum(g.totalSUnit)}</td>
        <td>${fmtNum(g.totalTValue)}</td>
        <td style="color: var(--primary);">${fmtNum(g.totalSValue)}</td>
        <td style="color: ${totalPctColor};">${totalPctLabel}</td>
      `;
      tbody.appendChild(totalRow);

      g.products.forEach((p) => {
        const pctLabel = p.pct === null ? '—' : p.pct.toFixed(1) + '%';
        const pctColor = p.pct !== null && p.pct >= 100 ? 'var(--success)' : 'var(--gray-500)';
        const row = document.createElement('tr');
        row.innerHTML = `
          <td></td>
          <td style="padding-inline-start: 24px; color: var(--gray-600);">${window.escapeHtml(p.productName)}</td>
          <td>${fmtNum(p.tUnit)}</td>
          <td>${fmtNum(p.sUnit)}</td>
          <td>${fmtNum(p.tValue)}</td>
          <td>${fmtNum(p.sValue)}</td>
          <td style="color: ${pctColor};">${pctLabel}</td>
        `;
        tbody.appendChild(row);
      });
    });

    if (groups.length > 1) {
      const fmtNumG = (n) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
      const overallPct = grandTarget > 0 ? (grandActual / grandTarget) * 100 : null;
      const overallPctLabel = overallPct !== null ? overallPct.toFixed(1) + '%' : '—';
      const overallPctColor = overallPct !== null && overallPct >= 100 ? 'var(--success)' : 'var(--warning)';

      const grandRow = document.createElement('tr');
      grandRow.className = 'ach-grand-total-row';
      grandRow.style.cssText = "font-weight: 900; background: var(--gray-100, #f1f5f9); border-top: 3px double var(--gray-400);";
      grandRow.innerHTML = `
        <td style="color: var(--primary); font-size: 0.95rem;">OVERALL GRAND TOTAL</td>
        <td style="color: var(--gray-600);">ALL PRODUCTS</td>
        <td>${fmtNumG(grandTUnit)}</td>
        <td>${fmtNumG(grandSUnit)}</td>
        <td>${fmtNumG(grandTarget)}</td>
        <td style="color: var(--primary);">${fmtNumG(grandActual)}</td>
        <td style="color: ${overallPctColor}; font-size: 1.05rem;">${overallPctLabel}</td>
      `;
      tbody.appendChild(grandRow);

      const grandProducts = computeGrandProductTotals(groups);
      grandProducts.forEach((p) => {
        const pctLabel = p.pct === null ? '—' : p.pct.toFixed(1) + '%';
        const pctColor = p.pct !== null && p.pct >= 100 ? 'var(--success)' : 'var(--gray-500)';
        const row = document.createElement('tr');
        row.className = 'ach-grand-product-row';
        row.style.cssText = "background: var(--gray-50, #f8fafc); font-weight: 600;";
        row.innerHTML = `
          <td></td>
          <td style="padding-inline-start: 24px; color: var(--gray-700, #334155);">${window.escapeHtml(p.productName)}</td>
          <td>${fmtNumG(p.tUnit)}</td>
          <td>${fmtNumG(p.sUnit)}</td>
          <td>${fmtNumG(p.tValue)}</td>
          <td>${fmtNumG(p.sValue)}</td>
          <td style="color: ${pctColor};">${pctLabel}</td>
        `;
        tbody.appendChild(row);
      });
    }

  const fmtKpi = (n) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (kpiTarget) kpiTarget.textContent = fmtKpi(grandTarget);
  if (kpiActual) kpiActual.textContent = fmtKpi(grandActual);
  if (kpiPct) kpiPct.textContent = grandTarget > 0 ? ((grandActual / grandTarget) * 100).toFixed(1) + '%' : '—';
  if (kpiReps) {
    const uniqueReps = new Set(groups.filter((g) => !g.isVacant && g.repId).map((g) => g.repId));
    const activeCount = uniqueReps.size;
    const vacantCount = new Set(groups.filter((g) => g.isVacant && g.areaId).map((g) => g.areaId)).size;
    kpiReps.innerHTML = vacantCount > 0
      ? `${activeCount} Reps <small style="font-size: 0.72rem; color: var(--gray-500);">(+${vacantCount} Vacant)</small>`
      : `${activeCount} Reps`;
  }

  if (typeof window.renderSalesTargetTrendChart === 'function') {
    const chartLabels = selectedMonths.map((mVal) => {
      const idx = parseInt(mVal, 10) - 1;
      return getAchMonths()[idx];
    });

    const chartTargets = selectedMonths.map((mVal) => {
      const mKey = `${year}-${mVal}`;
      return (groups.monthlyTotals && groups.monthlyTotals[mKey]) ? groups.monthlyTotals[mKey].target : 0;
    });

    const chartActuals = selectedMonths.map((mVal) => {
      const mKey = `${year}-${mVal}`;
      return (groups.monthlyTotals && groups.monthlyTotals[mKey]) ? groups.monthlyTotals[mKey].actual : 0;
    });

    window.renderSalesTargetTrendChart('achSalesTrendChart', {
      labels: chartLabels.length ? chartLabels : undefined,
      targets: chartTargets,
      actuals: chartActuals
    });
  }
  } catch (err) {
    console.error('[Achievements] Failed to render achievements report:', err);
    const tbodyErr = document.getElementById('achievementsReportTbody');
    if (tbodyErr) {
      tbodyErr.innerHTML = `
        <tr>
          <td colspan="7" style="text-align: center; padding: 30px; color: var(--danger, #dc2626);">
            Failed to load achievements report. Please try again.
          </td>
        </tr>
      `;
    }
    if (typeof showToast === 'function') {
      showToast('Failed to render achievements report.', 'error');
    }
  } finally {
    if (achBtn) {
      achBtn.disabled = false;
      achBtn.classList.remove("disabled");
      achBtn.removeAttribute("aria-busy");
    }
  }
}

function exportAchievementsReport() {
  const yearSelect = document.getElementById('achYearSelect');
  const now = (window.getSystemDate && window.getSystemDate()) || new Date();
  const year = yearSelect ? yearSelect.value : String(now.getFullYear());
  const selectedMonths = getSelectedAchMonths();
  const monthKeys = selectedMonths.map((m) => `${year}-${m}`);

  const user = typeof checkAuth === 'function' ? checkAuth() : null;
  const scopeRepIds = getAchievementsScopeRepIds(user);
  const groups = buildAchievementsData(monthKeys, scopeRepIds);

  if (!groups.length) {
    if (typeof showToast === 'function') {
      showToast('No achievement data to export.', 'warning');
    }
    return;
  }

  const headers = [
    'Representative',
    'Territory',
    'Product',
    'Target Units',
    'Actual Units',
    'Target Value (EGP)',
    'Actual Value (EGP)',
    'Achievement %',
  ];

  if (typeof window.XLSX !== "undefined") {
    const _safeXlsx = (v) => {
      if (v === null || v === undefined) return '';
      const s = String(v);
      return /^[\s]*[=+\-@\t\r]/.test(s) ? "'" + s : s;
    };
    const data = [headers];
    groups.forEach((g) => {
      data.push([
        _safeXlsx(g.repName),
        _safeXlsx(g.areaName || ''),
        'TOTAL',
        g.totalTUnit,
        g.totalSUnit,
        g.totalTValue,
        g.totalSValue,
        g.totalPct !== null ? g.totalPct / 100 : '—',
      ]);
      g.products.forEach((p) => {
        data.push([
          '',
          '',
          _safeXlsx(p.productName),
          p.tUnit,
          p.sUnit,
          p.tValue,
          p.sValue,
          p.pct !== null ? p.pct / 100 : '—',
        ]);
      });
    });
    if (groups.length > 1) {
      const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
      const gTUnit = round2(groups.reduce((s, g) => s + g.totalTUnit, 0));
      const gSUnit = round2(groups.reduce((s, g) => s + g.totalSUnit, 0));
      const gTVal = round2(groups.reduce((s, g) => s + g.totalTValue, 0));
      const gSVal = round2(groups.reduce((s, g) => s + g.totalSValue, 0));
      const gPct = gTVal > 0 ? (gSVal / gTVal) : '—';
      data.push(['OVERALL GRAND TOTAL', 'ALL TERRITORIES', 'ALL PRODUCTS', gTUnit, gSUnit, gTVal, gSVal, gPct]);
      computeGrandProductTotals(groups).forEach((p) => {
        data.push(['', '', _safeXlsx(p.productName), p.tUnit, p.sUnit, p.tValue, p.sValue, p.pct !== null ? p.pct / 100 : '—']);
      });
    }
    const wb = window.XLSX.utils.book_new();
    const ws = window.XLSX.utils.aoa_to_sheet(data);
    for (let rIdx = 1; rIdx < data.length; rIdx++) {
      const cellAddr = window.XLSX.utils.encode_cell({ r: rIdx, c: 7 });
      if (ws[cellAddr] && typeof ws[cellAddr].v === 'number') {
        ws[cellAddr].z = '0.0%';
      }
    }
    window.XLSX.utils.book_append_sheet(wb, ws, "Achievements");
    window.XLSX.writeFile(wb, `achievements_report_${year}_${selectedMonths.join('-') || 'all'}.xlsx`);
    return;
  }

  const escapeCsv = (val) => {
    let s = String(val ?? '');
    if (/^[\s]*[=+\-@\t\r]/.test(s)) {
      s = "'" + s;
    }
    return `"${s.replace(/"/g, '""')}"`;
  };

  const rows = [];
  groups.forEach((g) => {
    // Rep Total Row
    rows.push([
      escapeCsv(g.repName),
      escapeCsv(g.areaName || ''),
      escapeCsv('TOTAL'),
      g.totalTUnit,
      g.totalSUnit,
      g.totalTValue,
      g.totalSValue,
      escapeCsv(g.totalPct !== null ? g.totalPct.toFixed(1) + '%' : '—'),
    ].join(','));

    // Products
    g.products.forEach((p) => {
      rows.push([
        escapeCsv(''),
        escapeCsv(''),
        escapeCsv(p.productName),
        p.tUnit,
        p.sUnit,
        p.tValue,
        p.sValue,
        escapeCsv(p.pct !== null ? p.pct.toFixed(1) + '%' : '—'),
      ].join(','));
    });
  });

  if (groups.length > 1) {
    const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
    const gTUnit = round2(groups.reduce((s, g) => s + g.totalTUnit, 0));
    const gSUnit = round2(groups.reduce((s, g) => s + g.totalSUnit, 0));
    const gTVal = round2(groups.reduce((s, g) => s + g.totalTValue, 0));
    const gSVal = round2(groups.reduce((s, g) => s + g.totalSValue, 0));
    const gPct = gTVal > 0 ? ((gSVal / gTVal) * 100).toFixed(1) + '%' : '—';
    rows.push([
      escapeCsv('OVERALL GRAND TOTAL'),
      escapeCsv('ALL TERRITORIES'),
      escapeCsv('ALL PRODUCTS'),
      gTUnit,
      gSUnit,
      gTVal,
      gSVal,
      escapeCsv(gPct),
    ].join(','));
    computeGrandProductTotals(groups).forEach((p) => {
      rows.push([
        escapeCsv(''),
        escapeCsv(''),
        escapeCsv(p.productName),
        p.tUnit,
        p.sUnit,
        p.tValue,
        p.sValue,
        escapeCsv(p.pct !== null ? p.pct.toFixed(1) + '%' : '—'),
      ].join(','));
    });
  }

  const csv = [headers.map(escapeCsv).join(','), ...rows].join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `achievements_report_${year}_${selectedMonths.join('-') || 'all'}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

window.populateAchFilters = populateAchFilters;
window.populateAchievementsFilters = populateAchFilters;
window.renderAchievementsReport = renderAchievementsReport;

// Report any sales rows that could not be attributed to a product
window.reportAchUnknownProductRows = function reportAchUnknownProductRows() {
  const dropped = Number(window.__achUnknownProductRows) || 0;
  if (dropped > 0 && typeof showToast === 'function') {
    showToast(`${dropped} sales row(s) were excluded: their product is not in the catalogue.`, 'warning');
  }
  return dropped;
};
window.exportAchievementsReport = exportAchievementsReport;

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      populateAchFilters();
    });
  } else {
    populateAchFilters();
  }
}
