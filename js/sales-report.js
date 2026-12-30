/**
 * @file sales-report.js
 * @description Reports page - "Pharmacies Sales" tab: raw, per-pharmacy
 * detail straight from imported distributor sheets (store.distributorSales),
 * filterable by Product/Month/Year/Distributor/Date range/Line (Line is
 * locked to the viewer's own line(s) for Rep/DM/LM, open for BU/Admin/HR).
 * Also owns the Excel upload flow and the Manage Targets modal used by
 * the Achievements tab (achievements-report.js), which aggregates this
 * same distributorSales data on top -- this file is not itself an
 * aggregated view anymore.
 * Depends on shared-report.js (must load after it).
 */

// parseSalesNumber and parseDateStrict are provided globally by app.js
var svgPill = (typeof window !== 'undefined' && window.svgPill) || '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px;margin-inline-end:4px;"><path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/></svg>';



/**
 * Fills the upload bar's Distributor/Month/Year selects. Distributors
 * without a saved column mapping are still listed (so the admin can see
 * they exist) but flagged, since handleExcelUpload() will refuse to
 * proceed with them and point back to distributors.html instead of
 * silently hiding them and leaving the admin wondering where they went.
 */
/**
 * Pulls every page of pharmacy sales. The server clamps pageSize to 250, so
 * asking for 50,000 in one request returned a fraction of the file with no sign
 * that anything was missing.
 */
async function fetchAllPharmSalesPages(fetchPage) {
  const PAGE_SIZE = 250;
  const MAX_PAGES = 200;
  const collected = [];
  let total = null;
  let serverTruncated = false;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const data = await fetchPage(page);
    if (!data) break;
    const pageRows = Array.isArray(data.rows) ? data.rows : [];
    collected.push(...pageRows);
    if (typeof data.totalRows === 'number') total = data.totalRows;
    if (data.truncated) serverTruncated = true;
    if (pageRows.length < PAGE_SIZE) break;
  }
  return { rows: collected, total: total, truncated: typeof total === 'number' && collected.length < total, serverTruncated: serverTruncated };
}

function populateUploadControls() {
  const distSelect = document.getElementById('uploadDistributorSelect');
  const monthSelect = document.getElementById('uploadMonthSelect');
  const yearSelect = document.getElementById('uploadYearSelect');
  const lang = getCurrentLang();

  if (distSelect) {
    const currentVal = distSelect.value;
    const distributors = (window.store && window.store.distributors.getAll()) || [];
    const placeholder = '-- Select Distributor --';
    distSelect.innerHTML = `<option value="">${placeholder}</option>`;
    distributors.forEach((d) => {
      const hasMapping = !!(d.columnMap && d.columnMap.product && d.columnMap.value);
      const opt = document.createElement('option');
      opt.value = d.id;
      opt.textContent = hasMapping
        ? d.name
        : `${d.name} (not configured)`;
      distSelect.appendChild(opt);
    });
    if (currentVal && distributors.some((d) => d.id === currentVal)) {
      distSelect.value = currentVal;
    }
  }

  if (monthSelect && !monthSelect.dataset.populated) {
    const now = typeof window.getSystemDate === 'function' ? window.getSystemDate() : new Date();
    MONTH_NAMES.forEach((m, idx) => {
      const val = String(idx + 1).padStart(2, '0');
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = m;
      if (idx === now.getMonth()) opt.selected = true;
      monthSelect.appendChild(opt);
    });
    monthSelect.dataset.populated = 'true';
  }

  if (yearSelect && !yearSelect.dataset.populated) {
    const nowYear = (typeof window.getSystemDate === 'function' ? window.getSystemDate() : new Date()).getFullYear();
    const currentYear = String(nowYear);
    const yearsList = typeof window.getDynamicYears === 'function' ? window.getDynamicYears() : ['2025', '2026', '2027'];
    yearsList.forEach((y) => {
      const opt = document.createElement('option');
      opt.value = y;
      opt.textContent = y;
      if (y === currentYear) opt.selected = true;
      yearSelect.appendChild(opt);
    });
    yearSelect.dataset.populated = 'true';
  }
}

/**
 * Returns the list of Line ids this user is restricted to (Rep/DM/LM --
 * a DM or LM covering more than one line gets all of them), or null for
 * an unrestricted role (Admin/GM/HR), meaning "every line".
 */
function getPharmSalesAllowedLineIds(user) {
  if (!user) return [];
  const role = window.normalizeRole ? window.normalizeRole(user.role) : (user.role || '').toLowerCase();
  const isOpenRole = role === 'admin' || role === 'hr';
  if (isOpenRole) return null;
  const userLines = typeof window.getUserLines === 'function' ? window.getUserLines(user.id) : [];
  if (userLines.length > 0) return userLines.map((l) => l.id);
  if ((role === 'general_manager' || role === 'gm' || role === 'business_unit' || role === 'bu' || role === 'line_manager' || role === 'lm') && typeof window.getAllSubordinates === 'function') {
    const subLineIds = new Set();
    window.getAllSubordinates(user.id).forEach((s) => {
      const sLines = typeof window.getUserLines === 'function' ? window.getUserLines(s.id) : [];
      sLines.forEach((l) => subLineIds.add(l.id));
    });
    if (subLineIds.size > 0) return Array.from(subLineIds);
  }
  return [];
}

window.togglePharmSalesMonthDropdown = function(e) {
  if (e) {
    if (typeof e.stopPropagation === 'function') e.stopPropagation();
    if (typeof e.preventDefault === 'function') e.preventDefault();
  }
  const menu = document.getElementById('pharmSalesMonthDropdownMenu');
  if (menu) menu.classList.toggle('show');
};

window.closePharmSalesMonthDropdown = function() {
  const menu = document.getElementById('pharmSalesMonthDropdownMenu');
  if (menu) menu.classList.remove('show');
};

window.toggleSelectAllPharmSalesMonths = function(isChecked) {
  document.querySelectorAll('.pharm-sales-month-checkbox').forEach((cb) => {
    cb.checked = isChecked;
  });
  updatePharmSalesMonthDropdownLabel();
};

window.onPharmSalesMonthCheckboxChange = function() {
  const allCheckboxes = document.querySelectorAll('.pharm-sales-month-checkbox');
  const checkedBoxes = document.querySelectorAll('.pharm-sales-month-checkbox:checked');
  const selectAll = document.getElementById('pharmSalesSelectAllMonths');
  if (selectAll) {
    selectAll.checked = (allCheckboxes.length > 0 && allCheckboxes.length === checkedBoxes.length);
  }
  updatePharmSalesMonthDropdownLabel();
};

function syncPharmSalesPeriodBadge() {
  const periodLabel = document.getElementById('salesFilterPeriodLabel');
  if (!periodLabel) return;
  const yearSelect = document.getElementById('pharmSalesYearSelect');
  const yearVal = yearSelect ? yearSelect.value : '';
  const labelEl = document.getElementById('pharmSalesMonthDropdownLabel');
  const monthText = labelEl ? labelEl.textContent.trim() : '';
  const periodText = monthText ? `${monthText} ${yearVal}`.trim() : 'All periods';
  periodLabel.textContent = `Period: ${periodText}`;
}

function updatePharmSalesMonthDropdownLabel() {
  const labelEl = document.getElementById('pharmSalesMonthDropdownLabel');
  if (!labelEl) return;
  const lang = typeof getCurrentLang === 'function' ? getCurrentLang() : 'en';
  const allBoxes = document.querySelectorAll('.pharm-sales-month-checkbox');
  const checkedBoxes = Array.from(document.querySelectorAll('.pharm-sales-month-checkbox:checked'));

  if (checkedBoxes.length === 0) {
    labelEl.textContent = 'No Months Selected';
  } else if (checkedBoxes.length === allBoxes.length && allBoxes.length > 0) {
    labelEl.textContent = 'All Months';
  } else if (checkedBoxes.length <= 2) {
    const names = checkedBoxes.map((cb) => {
      const idx = parseInt(cb.value, 10) - 1;
      return MONTH_NAMES[idx];
    });
    labelEl.textContent = names.join(', ');
  } else {
    labelEl.textContent = `${checkedBoxes.length} Months Selected`;
  }
  syncPharmSalesPeriodBadge();
}

function getSelectedPharmSalesMonths() {
  const checked = document.querySelectorAll('.pharm-sales-month-checkbox:checked');
  return Array.from(checked).map((cb) => cb.value);
}

/**
 * Populates the Pharmacies Sales tab's filters: Product, Month (Multi-select), Year,
 * Distributor, and the role-scoped Line select (locked to the viewer's
 * own line(s) for Rep/DM/LM, fully open for BU/Admin/HR).
 */
function initPharmSalesFilters(user) {
  const monthContainer = document.getElementById('pharmSalesMonthCheckboxList');
  const yearSelect = document.getElementById('pharmSalesYearSelect');
  const distSelect = document.getElementById('pharmSalesDistributorSelect');
  const lang = typeof getCurrentLang === 'function' ? getCurrentLang() : 'en';
  const now = typeof window.getSystemDate === 'function' ? window.getSystemDate() : new Date();

  const monthList = window.MONTH_NAMES || [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  if (monthContainer && !monthContainer.dataset.populated) {
    monthContainer.textContent = '';
    const currentMonthVal = String(now.getMonth() + 1).padStart(2, '0');
    monthList.forEach((m, idx) => {
      const val = String(idx + 1).padStart(2, '0');
      const label = document.createElement('label');
      label.className = 'multi-select-item';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'pharm-sales-month-checkbox';
      cb.value = val;
      if (val === currentMonthVal) cb.checked = true;
      cb.addEventListener('change', window.onPharmSalesMonthCheckboxChange);
      const span = document.createElement('span');
      span.textContent = m;
      label.appendChild(cb);
      label.appendChild(span);
      monthContainer.appendChild(label);
    });
    monthContainer.dataset.populated = 'true';
    updatePharmSalesMonthDropdownLabel();
  }

  if (yearSelect && !yearSelect.dataset.populated) {
    const currentYear = String(now.getFullYear());
    const yearsList = typeof window.getDynamicYears === 'function' ? window.getDynamicYears() : ['2025', '2026', '2027'];
    yearsList.forEach((y) => {
      const opt = document.createElement('option');
      opt.value = y;
      opt.textContent = y;
      if (y === currentYear) opt.selected = true;
      yearSelect.appendChild(opt);
    });
    yearSelect.dataset.populated = 'true';
    yearSelect.addEventListener('change', syncPharmSalesPeriodBadge);
  }
  syncPharmSalesPeriodBadge();

  if (distSelect) {
    const prevDistVal = distSelect.value;
    const distributors = (window.store && window.store.distributors ? window.store.distributors.getAll() : []);
    const allLabel = 'All Distributors';
    distSelect.innerHTML = `<option value="all">${allLabel}</option>`;
    distributors.forEach((d) => {
      const opt = document.createElement('option');
      opt.value = d.id;
      opt.textContent = d.name;
      distSelect.appendChild(opt);
    });
    if (prevDistVal && (prevDistVal === 'all' || distributors.some((d) => d.id === prevDistVal))) {
      distSelect.value = prevDistVal;
    }
  }
}

window.initPharmSalesFilters = initPharmSalesFilters;

window.populatePharmSalesAreas = function (filterUser) {
  const areaSelect = document.getElementById('pharmSalesAreaSelect');
  if (!areaSelect) return;
  const allLabel = 'All Areas';
  const prevVal = areaSelect.value;
  areaSelect.replaceChildren();

  const defaultOpt = document.createElement('option');
  defaultOpt.value = 'all';
  defaultOpt.textContent = allLabel;
  areaSelect.appendChild(defaultOpt);

  const curUser = filterUser || (typeof checkAuth === 'function' ? checkAuth() : null);
  if (!curUser) {
    areaSelect.value = 'all';
    return;
  }
  const isRep = window.isRepRole ? window.isRepRole(curUser) : (curUser && (curUser.role === 'medical_rep' || curUser.role === 'rep'));
  const lmSelect = document.getElementById('pharmSalesLmSelect');
  const dmSelect = document.getElementById('pharmSalesDmSelect');
  const repSelect = document.getElementById('pharmSalesRepSelect');
  const selectedRepVal = (repSelect && repSelect.value !== 'all') ? repSelect.value : ((dmSelect && dmSelect.value !== 'all') ? dmSelect.value : ((lmSelect && lmSelect.value !== 'all') ? lmSelect.value : 'all'));
  const effLineId = window.selectedReportLineId || document.getElementById('reportLineFilter')?.value || 'all';
  const allowedLineIds = getPharmSalesAllowedLineIds(curUser);

  const allAreasRaw = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
  const allUsersForScope = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []);
  const curRole = curUser ? (window.normalizeRole ? window.normalizeRole(curUser.role) : (curUser.role || '').toLowerCase()) : '';
  const isOpenRoleScope = curRole === 'admin' || curRole === 'administrator' || curRole === 'hr';
  let allAreas = allAreasRaw;
  if (!isOpenRoleScope) {
    if (curRole === 'district_manager' || curRole === 'dm') {
      const dmReps = allUsersForScope.filter((u) => u.managerId === curUser.id || u.dmId === curUser.id).map((u) => u.id);
      allAreas = allAreasRaw.filter((a) => {
        if (a.repId && dmReps.includes(a.repId)) return true;
        const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsersForScope) : null;
        return mgrId === curUser.id || (!mgrId && (a.dmId === curUser.id || a.districtManagerId === curUser.id || a.managerId === curUser.id));
      });
    } else if (curRole === 'line_manager' || curRole === 'lm') {
      const lmAreaIds = getLmScopedAreaIds(curUser, allUsersForScope, allAreasRaw);
      allAreas = allAreasRaw.filter((a) => lmAreaIds.has(a.id));
    } else if (curRole === 'business_unit' || curRole === 'bu' || curRole === 'general_manager' || curRole === 'gm') {
      const subs = typeof window.getAllSubordinates === 'function' ? window.getAllSubordinates(curUser.id) : [];
      const subIdSet = new Set([curUser.id, ...subs.map((s) => s.id)]);
      allAreas = allAreasRaw.filter((a) => {
        if (a.repId && subIdSet.has(a.repId)) return true;
        const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsersForScope) : null;
        return (mgrId && subIdSet.has(mgrId)) || (a.dmId && subIdSet.has(a.dmId)) || (a.lmId && subIdSet.has(a.lmId)) || (a.buId && subIdSet.has(a.buId));
      });
    } else if (curRole === 'product_manager' || curRole === 'pm') {
      allAreas = allowedLineIds ? allAreasRaw.filter((a) => a.lineId && allowedLineIds.includes(a.lineId)) : [];
    } else if (!isRep) {
      allAreas = [];
    }
  }
  let areasToDisplay = [];

  if (isRep) {
    areasToDisplay = (window.store && window.store.areas ? window.store.areas.getByRep(curUser.id) : allAreas.filter((a) => a.repId === curUser.id));
  } else if (selectedRepVal && selectedRepVal.startsWith('vacant:')) {
    const vacantAreaId = selectedRepVal.split(':')[1];
    areasToDisplay = allAreas.filter((a) => a.id === vacantAreaId);
  } else if (selectedRepVal && selectedRepVal !== 'all' && selectedRepVal !== 'all_reps' && selectedRepVal !== 'all_dms') {
    const allUsers = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []);
    const selUser = allUsers.find((u) => u.id === selectedRepVal);
    const selRole = selUser ? (window.normalizeRole ? window.normalizeRole(selUser.role) : (selUser.role || '').toLowerCase()) : '';
    const isLM = selRole === 'line_manager' || selRole === 'lm';
    const isDM = selRole === 'district_manager' || selRole === 'dm';

    if (isDM) {
      const repsUnderDM = allUsers.filter((u) => u.managerId === selectedRepVal || u.dmId === selectedRepVal).map((u) => u.id);
      areasToDisplay = allAreas.filter((a) => {
        if (a.repId && repsUnderDM.includes(a.repId)) return true;
        const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsers) : null;
        return mgrId === selectedRepVal;
      });
    } else if (isLM) {
      const lmAreaIds = getLmScopedAreaIds(selUser, allUsers, allAreas);
      areasToDisplay = allAreas.filter((a) => lmAreaIds.has(a.id));
    } else {
      areasToDisplay = allAreas.filter((a) => a.repId === selectedRepVal);
    }
  } else {
    if (effLineId !== 'all' && effLineId !== 'none') {
      areasToDisplay = allAreas.filter((a) => a.lineId === effLineId);
    } else if (allowedLineIds !== null) {
      const subs = typeof window.getAllSubordinates === 'function' ? window.getAllSubordinates(curUser.id) : [];
      const teamRepIds = new Set([curUser.id, ...subs.map((s) => s.id)]);
      areasToDisplay = allAreas.filter((a) => (a.lineId && allowedLineIds.includes(a.lineId)) || (!a.lineId && a.repId && teamRepIds.has(a.repId)));
    } else {
      areasToDisplay = allAreas;
    }
  }

  // Strict line isolation: enforce allowedLineIds and selected line
  if (allowedLineIds !== null) {
    areasToDisplay = areasToDisplay.filter((a) => a.lineId && allowedLineIds.includes(a.lineId));
  }
  if (effLineId !== 'all' && effLineId !== 'none') {
    areasToDisplay = areasToDisplay.filter((a) => a.lineId === effLineId);
  }

  areasToDisplay.forEach((a) => {
    const opt = document.createElement('option');
    opt.value = a.id;
    const isVacant = !a.repId;
    const vacantTag = isVacant ? ' [Vacant]' : '';
    opt.textContent = `${a.name}${a.code ? ' (' + a.code + ')' : ''}${vacantTag}`;
    areaSelect.appendChild(opt);
  });

  if (prevVal && Array.from(areaSelect.options).some((o) => o.value === prevVal)) {
    areaSelect.value = prevVal;
  } else {
    areaSelect.value = 'all';
  }
};

window.updatePharmSalesProductsForLine = function (selectedLineId) {
  const pSelect = document.getElementById('pharmSalesProductSelect');
  if (!pSelect) return;
  const curUser = typeof checkAuth === 'function' ? checkAuth() : null;
  const curAllowedLineIds = typeof getPharmSalesAllowedLineIds === 'function' ? getPharmSalesAllowedLineIds(curUser) : null;
  const effLineId = selectedLineId || window.selectedReportLineId || document.getElementById('reportLineFilter')?.value || 'all';

  const prevVal = pSelect.value;
  pSelect.replaceChildren();

  const allOpt = document.createElement('option');
  allOpt.value = 'all';
  allOpt.textContent = effLineId !== 'all' ? 'All Products in Line' : 'All Products';
  pSelect.appendChild(allOpt);

  let products = typeof getAllProductsFlat === 'function' ? getAllProductsFlat() : [];
  if (effLineId !== 'all') {
    products = products.filter((p) => p.lineId === effLineId);
  } else if (curAllowedLineIds !== null) {
    products = products.filter((p) => curAllowedLineIds.includes(p.lineId));
  }
  const isPM = window.isPMRole ? window.isPMRole(curUser) : (curUser?.role === 'product_manager' || curUser?.role === 'pm');
  if (isPM && Array.isArray(curUser.productIds) && curUser.productIds.length > 0) {
    products = products.filter((p) => curUser.productIds.includes(p.id));
  }

  products.forEach((p) => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = `${p.name} (${p.lineName})`;
    pSelect.appendChild(opt);
  });

  if (prevVal && Array.from(pSelect.options).some((o) => o.value === prevVal)) {
    pSelect.value = prevVal;
  } else {
    pSelect.value = 'all';
  }
};

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      const u = typeof checkAuth === 'function' ? checkAuth() : null;
      if (typeof window.initPharmSalesFilters === 'function') window.initPharmSalesFilters(u);
    });
  } else {
    const u = typeof checkAuth === 'function' ? checkAuth() : null;
    if (typeof window.initPharmSalesFilters === 'function') window.initPharmSalesFilters(u);
  }
}

// ============================================================================
// Section 7: Pharmacies Sales tab -- raw, per-pharmacy detail straight from
// imported distributor sheets (store.distributorSales). This is NOT an
// aggregation; the Achievements tab (achievements-report.js) builds the
// aggregated rep/product view on top of this same underlying data.
// ============================================================================
/**
 * Applies the Pharmacies Sales tab's filters (Product, Months/Year,
 * Distributor, role-scoped Line, and the Rep-only self
 * restriction) to store.distributorSales and returns the matching rows.
 * Shared by renderSalesReport() and exportSalesReport() so they can never
 * drift out of sync with each other.
 */
function getLmScopedAreaIds(lmUser, allUsers, allAreas) {
  if (!lmUser) return new Set();
  const lmId = lmUser.id;
  const dms = allUsers.filter((u) => u.managerId === lmId && (window.normalizeRole ? window.normalizeRole(u.role) === 'district_manager' : (u.role === 'district_manager' || u.role === 'dm')));
  const dmIds = dms.map((d) => d.id);
  const teamRepIds = allUsers.filter((u) => u.managerId === lmId || dmIds.includes(u.managerId) || dmIds.includes(u.dmId)).map((u) => u.id);

  const userLineIds = (lmUser.lineIds && lmUser.lineIds.length > 0) ? lmUser.lineIds : (lmUser.lineId ? [lmUser.lineId] : []);
  const lmsInLine = allUsers.filter((u) =>
    (window.normalizeRole ? window.normalizeRole(u.role) === 'line_manager' : (u.role === 'line_manager' || u.role === 'lm')) &&
    userLineIds.some((lid) => (u.lineIds && u.lineIds.includes(lid)) || u.lineId === lid)
  );
  const isSingleLMForLine = lmsInLine.length <= 1;

  const scopedAreaIds = new Set();
  allAreas.forEach((a) => {
    const areaMatchesLine = !a.lineId || userLineIds.length === 0 || userLineIds.includes(a.lineId);
    if (!areaMatchesLine) return;

    if (a.lmId === lmId || a.lineManagerId === lmId || (Array.isArray(lmUser.assignedAreas) && lmUser.assignedAreas.includes(a.id))) {
      scopedAreaIds.add(a.id);
      return;
    }
    if (a.repId && teamRepIds.includes(a.repId)) {
      scopedAreaIds.add(a.id);
      return;
    }
    if (a.dmId && dmIds.includes(a.dmId)) {
      scopedAreaIds.add(a.id);
      return;
    }
    const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsers) : null;
    if (mgrId && (mgrId === lmId || dmIds.includes(mgrId))) {
      scopedAreaIds.add(a.id);
      return;
    }
    if (!a.repId && isSingleLMForLine) {
      scopedAreaIds.add(a.id);
    }
  });
  return scopedAreaIds;
}

function getFilteredPharmSalesRows() {
  const productSelect = document.getElementById('pharmSalesProductSelect');
  const yearSelect = document.getElementById('pharmSalesYearSelect');
  const distSelect = document.getElementById('pharmSalesDistributorSelect');
  const lineSelect = document.getElementById('reportLineFilter');
  const user = checkAuth();
  if (!user) return [];

  const selectedProduct = productSelect ? productSelect.value : 'all';
  const selectedYear = yearSelect ? yearSelect.value : '';
  const selectedDistributor = distSelect ? distSelect.value : 'all';
  const selectedLine = window.selectedReportLineId || (lineSelect ? lineSelect.value : 'all');
  const selectedMonths = typeof getSelectedPharmSalesMonths === 'function' ? getSelectedPharmSalesMonths() : [];
  const monthKeys = selectedYear ? selectedMonths.map((m) => `${selectedYear}-${m}`) : [];
  const allowedLineIds = getPharmSalesAllowedLineIds(user);

  // Match the server report: unmatched-product (no productId) and
  // bulk-zeroed rows never count, in the fallback either.
  let rows = (window.store && window.store.distributorSales ? window.store.distributorSales.getAll() : [])
    .filter((r) => r && r.productId && !r.zeroedByBulk);

  if (selectedMonths.length === 0) {
    return [];
  }

  if (monthKeys.length > 0) {
    rows = rows.filter((r) => {
      const mKey = r.month || (r.date ? r.date.slice(0, 7) : null);
      return mKey && monthKeys.includes(mKey);
    });
  }
  if (selectedProduct !== 'all') {
    const allProds = typeof getAllProductsFlat === 'function' ? getAllProductsFlat() : [];
    const matchedProd = allProds.find((p) => p.id === selectedProduct);
    const prodName = matchedProd ? matchedProd.name.trim().toLowerCase() : null;
    rows = rows.filter((r) => {
      if (r.productId) return r.productId === selectedProduct;
      if (prodName && r.product) return r.product.trim().toLowerCase() === prodName;
      return false;
    });
  }
  const isPmScopeUser = window.isPMRole ? window.isPMRole(user) : (user?.role === 'product_manager' || user?.role === 'pm');
  if (isPmScopeUser && Array.isArray(user.productIds) && user.productIds.length > 0) {
    const allProds = typeof getAllProductsFlat === 'function' ? getAllProductsFlat() : [];
    const allowedNames = allProds
      .filter((p) => user.productIds.includes(p.id))
      .map((p) => p.name.trim().toLowerCase());
    rows = rows.filter((r) => {
      if (r.productId) return user.productIds.includes(r.productId);
      if (r.product) return allowedNames.includes(r.product.trim().toLowerCase());
      return false;
    });
  }
  if (selectedDistributor !== 'all') {
    const legacyDistMap = { dist1: "dist_1790626000001", dist2: "dist_1790626000002", dist3: "dist_1790626000003" };
    const mappedSelected = legacyDistMap[selectedDistributor] || selectedDistributor;
    rows = rows.filter((r) => {
      const rDistId = legacyDistMap[r.distributorId] || r.distributorId;
      return rDistId === mappedSelected || r.distributorId === selectedDistributor;
    });
  }
  const allProdsList = typeof getAllProductsFlat === 'function' ? getAllProductsFlat() : [];
  const prodLineIdMap = new Map(allProdsList.map((p) => [p.id, p.lineId]));
  const prodNameLineIdMap = new Map(allProdsList.map((p) => [p.name.trim().toLowerCase(), p.lineId]));
  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
  const areaByIdMap = new Map(allAreas.map((a) => [a.id, a]));

  const getEffectiveRowLineId = (r) => {
    if (r.productId && prodLineIdMap.has(r.productId)) {
      return prodLineIdMap.get(r.productId);
    }
    if (r.product) {
      const pName = r.product.trim().toLowerCase();
      if (prodNameLineIdMap.has(pName)) return prodNameLineIdMap.get(pName);
    }
    if (r.lineId) return r.lineId;
    if (r.areaId) {
      const a = areaByIdMap.get(r.areaId);
      if (a && a.lineId) return a.lineId;
    }
    return null;
  };

  // Strict Allowed-Lines Filter FIRST: Employees with restricted lines can ONLY see medicines in their assigned lines
  if (allowedLineIds !== null) {
    if (allowedLineIds.length === 0) return [];
    rows = rows.filter((r) => {
      const rLine = getEffectiveRowLineId(r);
      return rLine && allowedLineIds.includes(rLine);
    });
  }

  // Strict Product-Line Filter: If a specific line is selected, ONLY medicines and areas belonging to this line are allowed
  if (selectedLine !== 'all' && selectedLine !== 'none') {
    rows = rows.filter((r) => {
      const rLine = getEffectiveRowLineId(r);
      if (rLine && rLine !== selectedLine) return false;
      if (r.areaId) {
        const a = areaByIdMap.get(r.areaId);
        if (a && a.lineId && a.lineId !== selectedLine) return false;
      }
      return rLine === selectedLine;
    });
  }

  const role = window.normalizeRole ? window.normalizeRole(user.role) : (user.role || '').toLowerCase();
  const isRep = window.isRepRole ? window.isRepRole(user) : (role === 'medical_rep' || role === 'rep');
  const isPM = window.isPMRole ? window.isPMRole(user) : (role === 'product_manager' || role === 'pm');
  const isOpenRole = role === 'admin' || role === 'hr';
  const allUsers = typeof getSharedReportUsers === 'function'
    ? getSharedReportUsers()
    : ((window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []));

  if (isRep) {
    const repAreas = (window.store && window.store.areas ? window.store.areas.getByRep(user.id) : []);
    const repAreaIds = new Set(repAreas.map((a) => a.id));
    rows = rows.filter((r) =>
      r.repId === user.id ||
      (r.areaId && repAreaIds.has(r.areaId))
    );
  } else if (role === 'district_manager') {
    const teamRepIds = allUsers.filter((u) => u.managerId === user.id || u.dmId === user.id).map((u) => u.id);
    const myAreas = (window.store && window.store.areas ? window.store.areas.getAll() : []).filter(
      (a) => (a.repId && teamRepIds.includes(a.repId)) || a.dmId === user.id || a.districtManagerId === user.id || a.managerId === user.id
    );
    const myAreaIds = myAreas.map((a) => a.id);
    rows = rows.filter((r) =>
      r.dmId === user.id ||
      (r.repId && teamRepIds.includes(r.repId)) ||
      (r.areaId && myAreaIds.includes(r.areaId))
    );
  } else if (role === 'line_manager') {
    const dms = allUsers.filter((u) => u.managerId === user.id && (window.normalizeRole ? window.normalizeRole(u.role) === 'district_manager' : (u.role === 'district_manager' || u.role === 'dm')));
    const dmIds = dms.map((d) => d.id);
    const teamRepIds = allUsers.filter((u) => u.managerId === user.id || dmIds.includes(u.managerId) || dmIds.includes(u.dmId)).map((u) => u.id);
    const lmAreaIds = getLmScopedAreaIds(user, allUsers, allAreas);
    rows = rows.filter((r) =>
      r.lmId === user.id ||
      (r.dmId && dmIds.includes(r.dmId)) ||
      (r.repId && teamRepIds.includes(r.repId)) ||
      (r.areaId && lmAreaIds.has(r.areaId))
    );
  } else if (role === 'business_unit' || role === 'general_manager') {
    const subs = typeof window.getAllSubordinates === 'function' ? window.getAllSubordinates(user.id) : [];
    const subIds = subs.map((s) => s.id);
    const directLMs = allUsers.filter((u) => u.managerId === user.id).map((u) => u.id);
    const allowedBuUserIds = [user.id, ...directLMs, ...subIds];
    const allowedBuSet = new Set(allowedBuUserIds);
    const buAreaIds = new Set(allAreas.filter((a) => {
      if (a.repId && allowedBuSet.has(a.repId)) return true;
      const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsers) : null;
      return (mgrId && allowedBuSet.has(mgrId)) || (a.dmId && allowedBuSet.has(a.dmId)) || (a.lmId && allowedBuSet.has(a.lmId)) || (a.buId && allowedBuSet.has(a.buId));
    }).map((a) => a.id));
    rows = rows.filter((r) =>
      (r.repId && allowedBuUserIds.includes(r.repId)) ||
      (r.dmId && allowedBuUserIds.includes(r.dmId)) ||
      (r.lmId && allowedBuUserIds.includes(r.lmId)) ||
      (r.areaId && buAreaIds.has(r.areaId))
    );
  } else if (isPM) {
    // Product Manager is scoped by allowedLineIds and productIds (already applied above)
  } else if (!isOpenRole) {
    return [];
  }

  const lmSelect = document.getElementById('pharmSalesLmSelect');
  const dmSelect = document.getElementById('pharmSalesDmSelect');
  const repSelect = document.getElementById('pharmSalesRepSelect');
  const selectedRep = (repSelect && repSelect.value !== 'all') ? repSelect.value : ((dmSelect && dmSelect.value !== 'all') ? dmSelect.value : ((lmSelect && lmSelect.value !== 'all') ? lmSelect.value : 'all'));

  if (selectedRep && selectedRep !== 'all') {
    if (selectedRep.startsWith('vacant:')) {
      const vacantAreaId = selectedRep.split(':')[1];
      const vacantArea = allAreas.find((a) => a.id === vacantAreaId);
      const areaNameLower = vacantArea && vacantArea.name ? vacantArea.name.toLowerCase().trim() : null;
      rows = rows.filter((r) => r.areaId === vacantAreaId || (areaNameLower && r.area && r.area.toLowerCase().trim() === areaNameLower));
    } else if (selectedRep === 'all_dms') {
      const dms = allUsers.filter((u) => {
        const r = window.normalizeRole ? window.normalizeRole(u.role) : (u.role || '').toLowerCase();
        return r === 'district_manager' || r === 'dm';
      }).map((u) => u.id);
      rows = rows.filter((r) => (r.dmId && dms.includes(r.dmId)) || (r.repId && dms.some((dId) => allUsers.some((u) => u.id === r.repId && (u.managerId === dId || u.dmId === dId)))));
    } else if (selectedRep === 'all_reps') {
      const reps = allUsers.filter((u) => window.isRepRole ? window.isRepRole(u) : (u.role === 'medical_rep' || u.role === 'rep')).map((u) => u.id);
      rows = rows.filter((r) => r.repId && reps.includes(r.repId));
    } else {
      const targetUser = allUsers.find((u) => u.id === selectedRep);
      const targetRole = targetUser ? (window.normalizeRole ? window.normalizeRole(targetUser.role) : (targetUser.role || '').toLowerCase()) : '';
      const isLM = targetRole === 'line_manager' || targetRole === 'lm';
      const isDM = targetRole === 'district_manager' || targetRole === 'dm';
      if (isLM) {
        const dmsUnderLM = allUsers.filter((u) => u.managerId === selectedRep).map((u) => u.id);
        const repsUnderLM = allUsers.filter((u) => u.managerId === selectedRep || dmsUnderLM.includes(u.managerId) || dmsUnderLM.includes(u.dmId)).map((u) => u.id);
        const lmAreaIds = getLmScopedAreaIds(targetUser, allUsers, allAreas);
        rows = rows.filter((r) =>
          r.lmId === selectedRep ||
          (r.dmId && dmsUnderLM.includes(r.dmId)) ||
          (r.repId && repsUnderLM.includes(r.repId)) ||
          (r.areaId && lmAreaIds.has(r.areaId))
        );
      } else if (isDM) {
        const repsUnderDM = allUsers.filter((u) => u.managerId === selectedRep || u.dmId === selectedRep).map((u) => u.id);
        const dmUser = allUsers.find((u) => u.id === selectedRep);
        const dmUserAreaIds = dmUser ? (Array.isArray(dmUser.areaIds) && dmUser.areaIds.length > 0 ? dmUser.areaIds : (dmUser.areaId ? [dmUser.areaId] : [])) : [];
        const dmAreaObjs = allAreas.filter((a) => {
          if (a.repId && repsUnderDM.includes(a.repId)) return true;
          if (dmUserAreaIds.includes(a.id)) return true;
          const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsers) : null;
          return mgrId === selectedRep;
        });
        const dmAreaIds = new Set(dmAreaObjs.map((a) => a.id));
        const dmAreaNames = new Set(dmAreaObjs.map((a) => (a.name || '').toLowerCase().trim()).filter(Boolean));
        rows = rows.filter((r) =>
          r.dmId === selectedRep ||
          (r.repId && repsUnderDM.includes(r.repId)) ||
          (r.areaId && dmAreaIds.has(r.areaId)) ||
          (r.area && dmAreaNames.has(r.area.toLowerCase().trim())) ||
          (r.areaRaw && dmAreaNames.has(r.areaRaw.toLowerCase().trim()))
        );
      } else {
        const repUser = allUsers.find((u) => u.id === selectedRep);
        const repUserAreaIds = repUser ? (Array.isArray(repUser.areaIds) && repUser.areaIds.length > 0 ? repUser.areaIds : (repUser.areaId ? [repUser.areaId] : [])) : [];
        const targetRepAreas = allAreas.filter((a) => a.repId === selectedRep || repUserAreaIds.includes(a.id));
        const targetRepAreaIds = new Set(targetRepAreas.map((a) => a.id));
        const targetRepAreaNames = new Set(targetRepAreas.map((a) => (a.name || '').toLowerCase().trim()).filter(Boolean));
        if (repUser && repUser.area) {
          repUser.area.split(',').forEach((s) => {
            const t = s.trim().toLowerCase();
            if (t) targetRepAreaNames.add(t);
          });
        }
        rows = rows.filter((r) =>
          r.repId === selectedRep ||
          r.dmId === selectedRep ||
          (r.areaId && targetRepAreaIds.has(r.areaId)) ||
          (r.area && targetRepAreaNames.has(r.area.toLowerCase().trim())) ||
          (r.areaRaw && targetRepAreaNames.has(r.areaRaw.toLowerCase().trim()))
        );
      }
    }
  }

  const areaSelect = document.getElementById('pharmSalesAreaSelect');
  const selectedArea = areaSelect ? areaSelect.value : 'all';
  if (selectedArea && selectedArea !== 'all') {
    const chosenArea = (window.store && window.store.areas) ? window.store.areas.getById(selectedArea) : null;
    const chosenName = chosenArea && chosenArea.name ? chosenArea.name.trim().toLowerCase() : null;
    const chosenLineId = chosenArea && chosenArea.lineId ? chosenArea.lineId : null;
    rows = rows.filter((r) => {
      if (r.areaId === selectedArea) return true;
      if (chosenName) {
        if (r.areaId) {
          const a = areaByIdMap.get(r.areaId);
          if (a && a.name && a.name.trim().toLowerCase() === chosenName && (!chosenLineId || !a.lineId || a.lineId === chosenLineId)) return true;
        }
        const rowLineOk = !chosenLineId || !r.lineId || r.lineId === chosenLineId;
        if (rowLineOk && r.area && r.area.trim().toLowerCase() === chosenName) return true;
        if (rowLineOk && r.areaRaw && r.areaRaw.trim().toLowerCase() === chosenName) return true;
      }
      return false;
    });
  }

  // Sales Type filter (All / Private / Bulk / Returns)
  const salesTypeSelect = document.getElementById('pharmSalesTypeSelect');
  const activeSalesType = salesTypeSelect ? salesTypeSelect.value : 'all';
  if (activeSalesType === "private") {
    rows = rows.filter((r) => r.salesType !== "bulk");
  } else if (activeSalesType === "bulk") {
    rows = rows.filter((r) => r.salesType === "bulk");
  } else if (activeSalesType === "returns") {
    rows = rows.filter((r) => (parseFloat(r.quantity) || 0) < 0 || (parseFloat(r.value) || 0) < 0);
  }

  const searchInput = document.getElementById('pharmSalesSearchInput');
  const searchQ = searchInput ? searchInput.value.trim().toLowerCase() : '';
  if (searchQ) {
    rows = rows.filter((r) =>
      String(r.pharmacyName || '').toLowerCase().includes(searchQ) ||
      String(r.pharmacyCode || '').toLowerCase().includes(searchQ)
    );
  }

  // Rows of "All Bulk" pharmacies are zeroed in place (their sales live in the bulk rows) - hide them
  rows = rows.filter((r) => !r.zeroedByBulk);

  return rows;
}

let pharmSalesCurrentPage = 1;
const PHARM_SALES_PAGE_SIZE = 100;
let _pharmSalesFetchSeq = 0;
let _pharmSalesAbortCtrl = null;

function renderPharmSalesRowsToDom(pageRows, totalRows, totalQuantity, totalValue, uniquePharmaciesCount, totalPages) {
  const tbody = document.getElementById('salesReportTbody');
  if (!tbody) return;
  tbody.replaceChildren();

  if (totalRows === 0 || pageRows.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="9" style="text-align: center; padding: 30px; color: var(--gray-500); font-style: italic;">
          No pharmacy sales found for this selection.
        </td>
      </tr>
    `;
  } else {
    const allUsers = (window.store && window.store.users ? window.store.users.getAll() : []);
    const areas = (window.store && window.store.areas ? window.store.areas.getAll() : []);
    const distributors = (window.store && window.store.distributors ? window.store.distributors.getAll() : []);
    const allProducts = typeof getAllProductsFlat === 'function' ? getAllProductsFlat() : [];
    const userMap = new Map(allUsers.map((u) => [u.id, u]));
    const areaMap = new Map(areas.map((a) => [a.id, a]));
    const distMap = new Map(distributors.map((d) => [d.id, d]));
    const prodNameMap = new Map(allProducts.map((p) => [p.id, p.name]));
    const legacyDistMap = { dist1: "dist_1790626000001", dist2: "dist_1790626000002", dist3: "dist_1790626000003" };

    const startIdx = (pharmSalesCurrentPage - 1) * PHARM_SALES_PAGE_SIZE;
    const endIdx = Math.min(startIdx + pageRows.length, totalRows);
    const frag = document.createDocumentFragment();

    pageRows.forEach((row) => {
      const value = parseFloat(row.value) || 0;
      // A file imported without a quantity column has no quantity. That is not the
      // same as zero units, so keep it null and render it blank.
      const qtyRaw = row.quantity;
      const qty = (qtyRaw === null || qtyRaw === undefined || qtyRaw === '')
        ? null
        : (parseFloat(qtyRaw) || 0);
      const rep = row.repId ? userMap.get(row.repId) : null;
      const area = row.areaId ? areaMap.get(row.areaId) : null;
      const resolvedDistId = (row.distributorId && legacyDistMap[row.distributorId]) ? legacyDistMap[row.distributorId] : row.distributorId;
      const dist = resolvedDistId ? (distMap.get(resolvedDistId) || distMap.get(row.distributorId) || (window.store && window.store.distributors ? window.store.distributors.getById(resolvedDistId) : null)) : null;
      const distName = dist ? dist.name : (row.distributorId || '—');
      const areaLabel = area ? area.name : (row.areaRaw || 'Unmatched');
      const repLabel = rep ? rep.name : 'Unassigned';
      const systemProdName = (row.productId && prodNameMap.get(row.productId)) || row.product || 'General Product';

      const pharmacyDisplay = row.pharmacyName
        ? (row.pharmacyCode
            ? `<div>${window.escapeHtml(row.pharmacyName)} <small class="text-muted" style="font-size:0.8em; font-family:monospace;">(#${window.escapeHtml(row.pharmacyCode)})</small></div>`
            : window.escapeHtml(row.pharmacyName))
        : (row.pharmacyCode ? `<small class="text-muted" style="font-family:monospace;">#${window.escapeHtml(row.pharmacyCode)}</small>` : '—');

      let typeBadge = '';
      if (row.isGroupedRow) {
        typeBadge = `<span class="badge bg-primary-subtle text-primary border border-primary-subtle">Grouped (${Number(row.txCount) || 0})</span>`;
      } else if (row.salesType === "bulk") {
        typeBadge = `<span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle">Bulk (${Number(row.bulkWeight) || 0}%)</span>`;
      } else {
        typeBadge = `<span class="badge bg-success-subtle text-success border border-success-subtle">Private</span>`;
      }
      if (row.splitPercent) {
        typeBadge += ` <span class="badge bg-info-subtle text-info-emphasis border border-info-subtle">Split ${window.escapeHtml(String(row.splitPercent))}%</span>`;
      }

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td style="white-space: nowrap;">${window.escapeHtml(row.date || row.month)}</td>
        <td>${pharmacyDisplay}</td>
        <td><span class="sales-product-badge" title="${window.escapeHtml(row.product || '')}">${svgPill} ${window.escapeHtml(systemProdName)}</span></td>
        <td style="white-space: nowrap;">${window.escapeHtml(distName)}</td>
        <td style="white-space: nowrap;">${window.escapeHtml(areaLabel)}</td>
        <td style="white-space: nowrap;">${window.escapeHtml(repLabel)}</td>
        <td style="font-weight: 600;">${qty === null ? '' : (Math.round(qty * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
        <td style="font-weight: 700; color: var(--primary);">${(Math.round(value * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
        <td>${typeBadge}</td>
      `;
      frag.appendChild(tr);
    });

    if (totalPages > 1) {
      const pagTr = document.createElement('tr');
      pagTr.innerHTML = `
        <td colspan="9" style="padding: 12px 16px; text-align: center;">
          <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;">
            <span style="font-size: 0.85rem; color: var(--gray-500);">
              Showing <strong>${(startIdx + 1).toLocaleString()}</strong>–<strong>${endIdx.toLocaleString()}</strong> of <strong>${totalRows.toLocaleString()}</strong> rows (Page ${pharmSalesCurrentPage} of ${totalPages})
            </span>
            <div style="display: flex; gap: 8px;">
              <button type="button" class="btn btn-sm btn-outline-secondary" id="pharmSalesPrevBtn" ${pharmSalesCurrentPage <= 1 ? 'disabled' : ''}>← Previous</button>
              <button type="button" class="btn btn-sm btn-outline-primary" id="pharmSalesNextBtn" ${pharmSalesCurrentPage >= totalPages ? 'disabled' : ''}>Next →</button>
            </div>
          </div>
        </td>
      `;
      frag.appendChild(pagTr);
    }

    tbody.appendChild(frag);

    const prevBtn = document.getElementById('pharmSalesPrevBtn');
    const nextBtn = document.getElementById('pharmSalesNextBtn');
    if (prevBtn) {
      prevBtn.addEventListener('click', () => {
        if (pharmSalesCurrentPage > 1) {
          pharmSalesCurrentPage--;
          renderSalesReport(true);
        }
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        if (pharmSalesCurrentPage < totalPages) {
          pharmSalesCurrentPage++;
          renderSalesReport(true);
        }
      });
    }
  }

  const kpiRowsEl = document.getElementById('kpiTotalActual');
  const kpiQtyEl = document.getElementById('kpiTotalTarget');
  const kpiValueEl = document.getElementById('kpiAchievement');
  const kpiPharmEl = document.getElementById('kpiActiveReps');
  if (kpiRowsEl) kpiRowsEl.textContent = totalRows.toLocaleString();
  if (kpiQtyEl) kpiQtyEl.textContent = (Math.round(totalQuantity * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (kpiValueEl) kpiValueEl.textContent = (Math.round(totalValue * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (kpiPharmEl) kpiPharmEl.textContent = uniquePharmaciesCount.toLocaleString();
}

function applyPharmSalesViewAndSort(rows) {
  const viewModeVal = document.getElementById('pharmSalesViewMode')?.value || 'detailed';
  const sortByVal = document.getElementById('pharmSalesSortSelect')?.value || 'date_desc';
  let resultRows = Array.isArray(rows) ? rows.slice() : [];
  if (viewModeVal === 'grouped') {
    const gMap = new Map();
    for (let i = 0; i < resultRows.length; i++) {
      const r = resultRows[i];
      const key = (r.pharmacyCode && String(r.pharmacyCode).trim())
        ? `code:${String(r.pharmacyCode).trim().toLowerCase()}`
        : `name:${String(r.pharmacyName || 'Unknown').trim().toLowerCase()}`;
      let g = gMap.get(key);
      if (!g) {
        g = {
          ...r,
          id: `grp_${gMap.size}`,
          product: '1 invoice',
          productId: null,
          quantity: 0,
          value: 0,
          txCount: 0,
          isGroupedRow: true,
          _dists: new Set(),
          _reps: new Set(),
          _areas: new Set(),
          _dates: new Set(),
          _splits: new Set(),
          _bulks: new Set()
        };
        gMap.set(key, g);
      }
      if (r.distributorId) g._dists.add(r.distributorId);
      if (r.repId) g._reps.add(r.repId);
      if (r.areaId || r.areaRaw) g._areas.add(r.areaId || r.areaRaw);
      if (r.date || r.month) g._dates.add(r.date || r.month);
      g._splits.add(r.splitPercent ?? null);
      g._bulks.add(r.bulkWeight ?? null);
      g.txCount += 1;
      g.product = g.txCount === 1 ? '1 invoice' : `${g.txCount} invoices`;
      g.quantity = Math.round((g.quantity + (parseFloat(r.quantity) || 0)) * 100) / 100;
      g.value = Math.round((g.value + (parseFloat(r.value) || 0)) * 100) / 100;
    }
    resultRows = Array.from(gMap.values()).map((g) => {
      if (g._dists.size > 1) g.distributorId = 'Multiple';
      if (g._reps.size > 1) g.repId = null;
      if (g._areas.size > 1) { g.areaId = null; g.areaRaw = 'Multiple'; }
      if (g._dates.size > 1) { g.date = 'Multiple'; g.month = 'Multiple'; }
      if (g._splits.size > 1) g.splitPercent = null;
      if (g._bulks.size > 1) g.bulkWeight = null;
      delete g._dists; delete g._reps; delete g._areas; delete g._dates; delete g._splits; delete g._bulks;
      return g;
    });
  }
  if (sortByVal === 'value_desc' || (viewModeVal === 'grouped' && sortByVal === 'date_desc')) {
    resultRows.sort((a, b) => (parseFloat(b.value) || 0) - (parseFloat(a.value) || 0));
  } else if (sortByVal === 'value_asc') {
    resultRows.sort((a, b) => (parseFloat(a.value) || 0) - (parseFloat(b.value) || 0));
  } else if (sortByVal === 'qty_desc') {
    resultRows.sort((a, b) => (parseFloat(b.quantity) || 0) - (parseFloat(a.quantity) || 0));
  } else {
    resultRows.sort((a, b) => (b.date || b.month || '').localeCompare(a.date || a.month || ''));
  }
  return resultRows;
}

function getPharmSalesRequestBody() {
  const yearVal = document.getElementById('pharmSalesYearSelect')?.value || '';
  const selectedMonths = typeof getSelectedPharmSalesMonths === 'function' ? getSelectedPharmSalesMonths() : [];
  const lmVal = document.getElementById('pharmSalesLmSelect')?.value || 'all';
  const dmVal = document.getElementById('pharmSalesDmSelect')?.value || 'all';
  const repVal = document.getElementById('pharmSalesRepSelect')?.value || 'all';
  return {
    monthKeys: yearVal ? selectedMonths.map((m) => `${yearVal}-${m}`) : [],
    selectedProduct: document.getElementById('pharmSalesProductSelect')?.value || 'all',
    selectedDistributor: document.getElementById('pharmSalesDistributorSelect')?.value || 'all',
    selectedLine: window.selectedReportLineId || document.getElementById('reportLineFilter')?.value || 'all',
    selectedArea: document.getElementById('pharmSalesAreaSelect')?.value || 'all',
    selectedRep: repVal !== 'all' ? repVal : (dmVal !== 'all' ? dmVal : (lmVal !== 'all' ? lmVal : 'all')),
    salesType: document.getElementById('pharmSalesTypeSelect')?.value || 'all',
    searchQuery: (document.getElementById('pharmSalesSearchInput')?.value || '').trim(),
    viewMode: document.getElementById('pharmSalesViewMode')?.value || 'detailed',
    sortBy: document.getElementById('pharmSalesSortSelect')?.value || 'date_desc',
  };
}

async function renderSalesReport(keepPage = false) {
  if (!keepPage) pharmSalesCurrentPage = 1;
  const prompt = document.getElementById('salesPromptContainer');
  const results = document.getElementById('salesResultsContainer');
  if (prompt) prompt.style.display = 'none';
  if (results) results.style.display = 'block';

  const tbody = document.getElementById('salesReportTbody');
  if (!tbody) return;

  const periodLabel = document.getElementById('salesFilterPeriodLabel');
  const yearSelect = document.getElementById('pharmSalesYearSelect');
  const yearVal = yearSelect ? yearSelect.value : '';
  const labelEl = document.getElementById('pharmSalesMonthDropdownLabel');
  const monthText = labelEl ? labelEl.textContent.trim() : '';

  if (periodLabel) {
    const periodText = monthText ? `${monthText} ${yearVal}`.trim() : 'All periods';
    periodLabel.textContent = `Period: ${periodText}`;
  }

  const selectedMonths = typeof getSelectedPharmSalesMonths === 'function' ? getSelectedPharmSalesMonths() : [];
  if (selectedMonths.length === 0) {
    tbody.replaceChildren();
    tbody.innerHTML = `
      <tr>
        <td colspan="9" style="text-align: center; padding: 30px; color: var(--gray-500); font-style: italic;">
          Please select at least one month.
        </td>
      </tr>
    `;
    ['kpiTotalActual', 'kpiTotalTarget', 'kpiAchievement', 'kpiActiveReps'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = '0';
    });
    return;
  }

  const token = (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('pharma_jwt')) || (typeof localStorage !== 'undefined' && localStorage.getItem('pharma_jwt'));
  if (window.USE_SUPABASE_BACKEND && window.PHARMA_API_BASE && token && (typeof navigator === 'undefined' || navigator.onLine)) {
    const seq = ++_pharmSalesFetchSeq;
    if (_pharmSalesAbortCtrl) {
      try { _pharmSalesAbortCtrl.abort(); } catch (_) {}
    }
    _pharmSalesAbortCtrl = typeof AbortController === 'function' ? new AbortController() : null;
    tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 24px; color: var(--gray-500);">Loading report from server...</td></tr>`;
    ['kpiTotalActual', 'kpiTotalTarget', 'kpiAchievement', 'kpiActiveReps'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = '...';
    });
    try {
      const res = await fetch(`${window.PHARMA_API_BASE}/api/reports/pharmacy-sales`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        signal: _pharmSalesAbortCtrl ? _pharmSalesAbortCtrl.signal : undefined,
        body: JSON.stringify(Object.assign({}, getPharmSalesRequestBody(), {
          page: pharmSalesCurrentPage,
          pageSize: PHARM_SALES_PAGE_SIZE
        }))
      });
      if (seq !== _pharmSalesFetchSeq) return;
      if (res.ok) {
        const data = await res.json();
        pharmSalesCurrentPage = data.page || 1;
        renderPharmSalesRowsToDom(
          Array.isArray(data.rows) ? data.rows : [],
          Number(data.totalRows) || 0,
          Number(data.totalQuantity) || 0,
          Number(data.totalValue) || 0,
          Number(data.uniquePharmacies) || 0,
          Number(data.totalPages) || 1
        );
        // The server caps the result set; say so instead of showing a total that
        // quietly covers only part of the period.
        if (data.truncated && typeof showToast === 'function') {
          showToast('This result is capped at the server limit. Narrow the filters to see the rest.', 'warning');
        }
        return;
      }
      if (typeof showToast === 'function') {
        showToast('Server report unavailable; showing cached local data.', 'warning');
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      if (seq !== _pharmSalesFetchSeq) return;
      console.warn('[SalesReport] Server-side report fallback to local:', err);
      if (typeof showToast === 'function') {
        showToast('Server report unavailable; showing cached local data.', 'warning');
      }
    }
    if (seq !== _pharmSalesFetchSeq) return;
  }

  const rows = getFilteredPharmSalesRows();
  let totalValue = 0;
  let totalQuantity = 0;
  const pharmacySet = new Set();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    totalValue += parseFloat(r.value) || 0;
    totalQuantity += parseFloat(r.quantity) || 0;
    const pharmKey = (r.pharmacyCode && String(r.pharmacyCode).trim())
      ? `code:${String(r.pharmacyCode).trim().toLowerCase()}`
      : (r.pharmacyName && String(r.pharmacyName).trim() ? `name:${String(r.pharmacyName).trim().toLowerCase()}` : null);
    if (pharmKey) pharmacySet.add(pharmKey);
  }
  totalValue = Math.round(totalValue * 100) / 100;
  totalQuantity = Math.round(totalQuantity * 100) / 100;

  const resultRows = applyPharmSalesViewAndSort(rows);
  const totalPages = Math.max(1, Math.ceil(resultRows.length / PHARM_SALES_PAGE_SIZE));
  if (pharmSalesCurrentPage > totalPages) pharmSalesCurrentPage = totalPages;
  if (pharmSalesCurrentPage < 1) pharmSalesCurrentPage = 1;
  const startIdx = (pharmSalesCurrentPage - 1) * PHARM_SALES_PAGE_SIZE;
  const pageRows = resultRows.slice(startIdx, startIdx + PHARM_SALES_PAGE_SIZE);
  renderPharmSalesRowsToDom(pageRows, resultRows.length, totalQuantity, totalValue, pharmacySet.size, totalPages);
}

let _pharmSalesPrintRestorePage = null;

/**
 * Print needs every filtered Pharmacies Sales row, not the 100-row screen page.
 * Server mode pulls all pages with the same request body as Export; local mode
 * renders the full filtered set. Restore puts the screen page back afterwards.
 */
async function preparePharmSalesPrint() {
  const results = document.getElementById('salesResultsContainer');
  if (!results || results.style.display === 'none') {
    await renderSalesReport(true);
  }
  const selectedMonths = typeof getSelectedPharmSalesMonths === 'function' ? getSelectedPharmSalesMonths() : [];
  if (selectedMonths.length === 0) return false;
  _pharmSalesPrintRestorePage = pharmSalesCurrentPage;

  const token = (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('pharma_jwt'))
    || (typeof localStorage !== 'undefined' && localStorage.getItem('pharma_jwt')) || '';
  if (window.USE_SUPABASE_BACKEND && window.PHARMA_API_BASE && token
    && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    try {
      const requestBody = getPharmSalesRequestBody();
      let firstPageData = null;
      const pageResult = await fetchAllPharmSalesPages(async (page) => {
        const res = await fetch(`${window.PHARMA_API_BASE}/api/reports/pharmacy-sales`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(Object.assign({}, requestBody, { page, pageSize: 250 })),
        });
        if (!res.ok) throw new Error('pharmacy-sales print failed: ' + res.status);
        const data = await res.json();
        if (!firstPageData) firstPageData = data;
        return data;
      });
      if (pageResult.serverTruncated && typeof showToast === 'function') {
        showToast('Server capped the printout at 50,000 rows. Narrow the filters for the rest.', 'warning');
      }
      if (pageResult.truncated && typeof showToast === 'function') {
        showToast(`Printout holds ${pageResult.rows.length} of ${pageResult.total} rows. Narrow the filters for the rest.`, 'warning');
      }
      pharmSalesCurrentPage = 1;
      renderPharmSalesRowsToDom(
        pageResult.rows,
        pageResult.rows.length,
        Number(firstPageData && firstPageData.totalQuantity) || 0,
        Number(firstPageData && firstPageData.totalValue) || 0,
        Number(firstPageData && firstPageData.uniquePharmacies) || 0,
        1
      );
      return true;
    } catch (err) {
      console.warn('[SalesReport] Server print fallback to local:', err);
      if (typeof showToast === 'function') {
        showToast('Server print unavailable; printing cached local data.', 'warning');
      }
    }
  }

  const rows = getFilteredPharmSalesRows();
  let totalValue = 0;
  let totalQuantity = 0;
  const pharmacySet = new Set();
  rows.forEach((row) => {
    totalValue += parseFloat(row.value) || 0;
    totalQuantity += parseFloat(row.quantity) || 0;
    const pharmKey = (row.pharmacyCode && String(row.pharmacyCode).trim())
      ? `code:${String(row.pharmacyCode).trim().toLowerCase()}`
      : (row.pharmacyName && String(row.pharmacyName).trim()
        ? `name:${String(row.pharmacyName).trim().toLowerCase()}`
        : null);
    if (pharmKey) pharmacySet.add(pharmKey);
  });
  const resultRows = applyPharmSalesViewAndSort(rows);
  pharmSalesCurrentPage = 1;
  renderPharmSalesRowsToDom(
    resultRows,
    resultRows.length,
    Math.round(totalQuantity * 100) / 100,
    Math.round(totalValue * 100) / 100,
    pharmacySet.size,
    1
  );
  return true;
}

async function restorePharmSalesPrint() {
  if (_pharmSalesPrintRestorePage === null) return;
  pharmSalesCurrentPage = _pharmSalesPrintRestorePage;
  _pharmSalesPrintRestorePage = null;
  await renderSalesReport(true);
}

window.preparePharmSalesPrint = preparePharmSalesPrint;
window.restorePharmSalesPrint = restorePharmSalesPrint;

let _pharmSearchTimer = null;
window.onPharmSalesSearchInput = function () {
  clearTimeout(_pharmSearchTimer);
  _pharmSearchTimer = setTimeout(() => {
    const resEl = document.getElementById('salesResultsContainer');
    if (resEl && resEl.style.display === 'block') {
      renderSalesReport();
    }
  }, 300);
};

window.selectPharmSalesPeriodPreset = function (preset) {
  const menu = document.getElementById('pharmSalesMonthDropdownMenu');
  if (!menu) return;
  const presets = {
    Q1: new Set(['01', '02', '03']),
    Q2: new Set(['04', '05', '06']),
    Q3: new Set(['07', '08', '09']),
    Q4: new Set(['10', '11', '12']),
    YTD: null
  };
  const nowDate = typeof window.getSystemDate === 'function' ? window.getSystemDate() : new Date();
  const nowMonth = nowDate.getMonth() + 1;
  const targetSet = presets[preset];
  const boxes = menu.querySelectorAll('input.pharm-sales-month-checkbox');
  boxes.forEach((cb) => {
    if (preset === 'YTD') {
      cb.checked = Number(cb.value) <= nowMonth;
    } else if (targetSet) {
      cb.checked = targetSet.has(String(cb.value));
    }
  });
  const selectAllCb = document.getElementById('pharmSalesSelectAllMonths');
  if (selectAllCb) {
    selectAllCb.checked = boxes.length > 0 && Array.from(boxes).every((cb) => cb.checked);
  }
  if (typeof updatePharmSalesMonthDropdownLabel === 'function') {
    updatePharmSalesMonthDropdownLabel();
  }
  const resEl = document.getElementById('salesResultsContainer');
  if (resEl && resEl.style.display === 'block') {
    renderSalesReport();
  }
};

let _xlsxLoadPromise = null;
function ensureXlsxLoaded() {
  if (typeof window.XLSX !== 'undefined') return Promise.resolve(true);
  if (_xlsxLoadPromise) return _xlsxLoadPromise;
  _xlsxLoadPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'js/xlsx.full.min.js?v=' + (window.PHARMA_VERSION || 'v2.3.50');
    s.onload = () => resolve(true);
    s.onerror = () => {
      _xlsxLoadPromise = null;
      reject(new Error('Failed to load Excel library.'));
    };
    document.head.appendChild(s);
  });
  return _xlsxLoadPromise;
}

function triggerExcelUpload() {
  ensureXlsxLoaded().catch(() => {});
  const user = typeof checkAuth === 'function' ? checkAuth() : null;
  if (!isTargetsAdminUser(user)) {
    showToast('Permission Denied: Admin only.', 'error');
    return;
  }

  const distSelect = document.getElementById('uploadDistributorSelect');
  const distId = distSelect ? distSelect.value : '';
  if (!distId) {
    showToast('Select a distributor first.', 'warning');
    return;
  }

  const dist = window.store && window.store.distributors ? window.store.distributors.getById(distId) : null;
  const hasMapping = !!(dist && dist.columnMap && dist.columnMap.product && dist.columnMap.value);
  if (!hasMapping) {
    showToast("This distributor's sheet columns aren't mapped yet. Configure it from the Distributors page first.", 'error');
    return;
  }

  const fileInput = document.getElementById('salesExcelFileInput');
  if (fileInput) fileInput.click();
}

let _salesExcelUploadInProgress = false;

async function handleExcelUpload(e) {
  const user = typeof checkAuth === 'function' ? checkAuth() : null;
  if (!isTargetsAdminUser(user)) {
    if (typeof showToast === 'function') showToast('Permission Denied: Admin only.', 'error');
    if (e && e.target) e.target.value = '';
    return;
  }
  if (_salesExcelUploadInProgress) {
    if (typeof showToast === 'function') showToast('An upload is already in progress. Please wait.', 'warning');
    if (e && e.target) e.target.value = '';
    return;
  }
  const file = e && e.target && e.target.files ? e.target.files[0] : null;
  if (!file) return;

  const excelExt = file.name ? file.name.split('.').pop().toLowerCase() : '';
  if (!['xlsx', 'xls', 'csv'].includes(excelExt)) {
    if (typeof showToast === 'function') showToast('Invalid file format. Only .xlsx, .xls, and .csv files are supported.', 'error');
    if (e && e.target) e.target.value = '';
    return;
  }
  if (file.size > 25 * 1024 * 1024) {
    if (typeof showToast === 'function') showToast('File is too large. Maximum supported size is 25MB.', 'error');
    if (e && e.target) e.target.value = '';
    return;
  }

  const distSelect = document.getElementById('uploadDistributorSelect');
  const monthSelect = document.getElementById('uploadMonthSelect');
  const yearSelect = document.getElementById('uploadYearSelect');
  const distId = distSelect ? distSelect.value : '';
  const month = monthSelect ? monthSelect.value : '';
  const year = yearSelect ? yearSelect.value : '';
  const dist = window.store && window.store.distributors ? window.store.distributors.getById(distId) : null;

  if (!dist || !dist.columnMap || !dist.columnMap.product || !dist.columnMap.value || !month || !year) {
    showToast('Select a distributor, month, and year first.', 'warning');
    e.target.value = '';
    return;
  }

  const monthKey = `${year}-${month}`;
  // Replace is by distributor + month, whatever the file is called, and
  // replaces every existing batch for that month.
  const existingBatches = window.store && window.store.importBatches && typeof window.store.importBatches.findAll === 'function'
    ? window.store.importBatches.findAll(distId, monthKey)
    : [];
  let replacingPreviousBatch = false;

  if (existingBatches.length) {
    const existingRows = existingBatches.reduce((sum, b) => sum + (b.rowCount || 0), 0);
    const confirmMsg = `${existingBatches.length} sheet(s) were already uploaded for "${dist.name}" / ${monthKey} (${existingRows} rows). Continuing will replace all of them entirely with this new file (not add on top of it). Continue?`;
    if (!(await window.pharmaConfirm(confirmMsg, { title: 'Replace previous upload?', confirmText: 'Replace Sheet', cancelText: 'Keep Previous' }))) {
      e.target.value = '';
      return;
    }
    replacingPreviousBatch = true;
  }

  showToast(`Processing file: ${file.name}...`, 'info');

  _salesExcelUploadInProgress = true;
  const reader = new FileReader();
  reader.onerror = function () {
    _salesExcelUploadInProgress = false;
    if (typeof showToast === 'function') showToast('Failed to read Excel file. Please try again.', 'error');
    if (e && e.target) e.target.value = '';
  };
  reader.onload = async function (ev) {
    let progress = null;
    try {
      await ensureXlsxLoaded();
      const data = new Uint8Array(ev.target.result);
      const workbook = XLSX.read(data, { type: 'array', cellDates: true });
      const firstSheetName = workbook.SheetNames && workbook.SheetNames[0];
      const worksheet = firstSheetName ? workbook.Sheets[firstSheetName] : null;
      if (!worksheet) {
        throw new Error("No readable worksheet found in the uploaded workbook.");
      }
      // Preserve blank rows so headerRowIndex aligns accurately with worksheet range
      const rawMatrix = XLSX.utils.sheet_to_json(worksheet, { header: 1, blankrows: true, defval: "" });
      const headerKeywords = ['product', 'item', 'value', 'amount', 'total', 'pharmacy', 'client', 'customer', 'area', 'brick', 'qty', 'quantity', 'date', 'الصنف', 'المنتج', 'الصيدلية', 'العميل', 'القيمة', 'الكمية', 'المنطقة', 'التاريخ'];
      let headerRowIndex = 0;
      let bestScore = -1;
      const inspectLimit = Math.min(15, rawMatrix.length);
      for (let i = 0; i < inspectLimit; i++) {
        const row = rawMatrix[i];
        if (Array.isArray(row)) {
          const filled = row.filter((c) => c !== null && c !== undefined && String(c).trim() !== "");
          let kwHits = 0;
          filled.forEach((c) => {
            const lc = String(c).trim().toLowerCase();
            if (headerKeywords.some((kw) => lc.includes(kw))) kwHits++;
          });
          const score = kwHits * 100 + filled.length;
          if (score > bestScore) {
            bestScore = score;
            headerRowIndex = i;
          }
        }
      }
      const refStartRow = worksheet['!ref'] ? XLSX.utils.decode_range(worksheet['!ref']).s.r : 0;
      const rows = XLSX.utils.sheet_to_json(worksheet, { range: refStartRow + headerRowIndex, defval: '', cellDates: true });

      const headerCheck = typeof window.salesImportMissingHeaders === 'function'
        ? window.salesImportMissingHeaders(dist.columnMap, rawMatrix[headerRowIndex] || [])
        : { missing: [], found: [] };
      if (headerCheck.missing.length) {
        const missingText = headerCheck.missing.map((m) => `${m.role} ("${m.header}")`).join(', ');
        const foundText = headerCheck.found.length ? headerCheck.found.join(', ') : '(none)';
        const panel = document.getElementById('salesImportResultsPanel');
        if (panel) {
          panel.style.display = 'block';
          panel.textContent = `Import stopped: mapped column(s) missing from this file: ${missingText}. Headers found: ${foundText}. Previous data was not modified.`;
        }
        showToast(`Import stopped: missing mapped column(s) ${missingText}. Headers found: ${foundText}.`, 'error');
        return;
      }

      const totalRows = rows.length;
      if (totalRows > 100000) {
        showToast(`Excel file contains ${totalRows} rows. Maximum allowed is 100,000 rows per upload batch.`, 'error');
        return;
      }
      if (typeof window.openExcelImportProgress === 'function') {
        progress = window.openExcelImportProgress({
          title: `Importing Sales: ${dist.name}`,
          fileName: file.name,
          totalRows: totalRows,
        });
      }

      const map = {}; Object.keys(dist.columnMap || {}).forEach((k) => { map[k] = String(dist.columnMap[k] || "").trim(); });
      const importTs = Date.now();
      const batchId = typeof window.genId === 'function' ? window.genId('batch_') : ('batch_' + importTs);
      const imported = [];
      let returnsCount = 0;
      const skipped = typeof window.createSalesSkippedTracker === 'function'
        ? window.createSalesSkippedTracker() : { total: 0, byReason: {} };

      // Non-blocking asynchronous chunking (1,000 rows per chunk)
      const CHUNK_SIZE = 1000;
      for (let i = 0; i < totalRows; i += CHUNK_SIZE) {
        const chunkEnd = Math.min(i + CHUNK_SIZE, totalRows);
        for (let idx = i; idx < chunkEnd; idx++) {
          const rawRow = rows[idx];
          const row = {};
          if (rawRow && typeof rawRow === 'object') {
            Object.keys(rawRow).forEach((k) => {
              row[String(k).trim()] = rawRow[k];
            });
          }
          const productRaw = map.product ? row[map.product] : '';
          const valueRaw = map.value ? row[map.value] : '';
          const quantityRaw = map.quantity ? row[map.quantity] : '';
          let dateRaw = map.date ? row[map.date] : '';
          if (dateRaw instanceof Date && !isNaN(dateRaw.getTime())) {
            const dy = dateRaw.getFullYear();
            const dm = String(dateRaw.getMonth() + 1).padStart(2, '0');
            const dd = String(dateRaw.getDate()).padStart(2, '0');
            dateRaw = `${dy}-${dm}-${dd}`;
          }
          const product = String(productRaw || '').trim();
          const sheetRowNumber = refStartRow + headerRowIndex + idx + 2;
          const isBlankRow = Object.values(row).every(
            (v) => v === '' || v === null || v === undefined || String(v).trim() === '',
          );
          if (isBlankRow) {
            if (typeof window.recordSalesSkipped === 'function') window.recordSalesSkipped(skipped, 'blank', sheetRowNumber);
            continue;
          }
          if (typeof window.isSalesTotalRowText === 'function' && window.isSalesTotalRowText(product)) {
            if (typeof window.recordSalesSkipped === 'function') window.recordSalesSkipped(skipped, 'total-row', sheetRowNumber);
            continue;
          }

          const numericValueRaw = parseSalesNumber(valueRaw);
          // Missing quantity stays null (unknown), never 0.
          let numericQuantity = map.quantity && String(quantityRaw ?? '').trim() !== ''
            ? parseSalesNumber(quantityRaw)
            : null;

          let parsedDate = null;
          if (map.date && dateRaw !== '' && dateRaw !== null && dateRaw !== undefined) {
            parsedDate = parseDateStrict(dateRaw);
          }

          if (!product) {
            if (typeof window.recordSalesSkipped === 'function') window.recordSalesSkipped(skipped, 'missing-product', sheetRowNumber);
            continue;
          }
          if (!Number.isFinite(numericValueRaw) ||
              (numericQuantity !== null && !Number.isFinite(numericQuantity))) {
            if (typeof window.recordSalesSkipped === 'function') window.recordSalesSkipped(skipped, 'bad-value', sheetRowNumber);
            continue;
          }
          if (map.date && dateRaw !== '' && dateRaw !== null && dateRaw !== undefined &&
              (!parsedDate || parsedDate.slice(0, 7) !== monthKey)) {
            if (typeof window.recordSalesSkipped === 'function') window.recordSalesSkipped(skipped, 'bad-date', sheetRowNumber);
            continue;
          }

          let numericValue = numericValueRaw;

          // A row is definitely a return/credit note if either the quantity is negative OR the value is negative
          const hasNegativeQuantity = numericQuantity !== null && !isNaN(numericQuantity) && numericQuantity < 0;
          const hasNegativeValue = numericValue < 0;
          const isReturn = hasNegativeQuantity || hasNegativeValue;

          if (isReturn) {
            returnsCount++;
            numericValue = -Math.abs(numericValue);
            if (numericQuantity !== null && !isNaN(numericQuantity)) {
              numericQuantity = -Math.abs(numericQuantity);
            }
          } else {
            numericValue = Math.abs(numericValue);
            if (numericQuantity !== null && !isNaN(numericQuantity)) {
              numericQuantity = Math.abs(numericQuantity);
            }
          }

          imported.push({
            id: `dsale_${importTs}_${idx}${typeof window.genId === 'function' ? '_' + window.genId('') : ''}`,
            batchId,
            distributorId: distId,
            month: monthKey,
            date: parsedDate,
            product,
            value: numericValue,
            quantity: numericQuantity !== null && !isNaN(numericQuantity) ? numericQuantity : null,
            pharmacyCode: map.pharmacyCode ? String(row[map.pharmacyCode] || '').trim() : '',
            pharmacyName: map.pharmacy ? String(row[map.pharmacy] || '').trim() : '',
            areaRaw: map.area ? String(row[map.area] || '').trim() : '',
            repId: null,
            dmId: null,
            lmId: null,
            lineId: null,
            areaId: null,
          });
        }

        if (progress) {
          progress.update(chunkEnd, totalRows);
        }
        // Yield to browser event loop
        await new Promise((resolve) => setTimeout(resolve, 0));
      }

      if (imported.length === 0) {
        if (progress) progress.close();
        const skippedSummary = typeof window.formatSalesSkippedSummary === 'function'
          ? window.formatSalesSkippedSummary(skipped) : '';
        const panel = document.getElementById('salesImportResultsPanel');
        if (panel) {
          panel.style.display = 'block';
          panel.textContent = `No valid rows found in this file (previous data was kept untouched). ${skippedSummary}`;
        }
        showToast(`No valid rows found in this file (previous data was kept untouched). ${skippedSummary}`, 'warning');
        return;
      }

      if (progress) {
        progress.update(totalRows, totalRows, 'Saving imported records...');
      }

      // Same transactional save as the Distributors page, including
      // posting the batch to the server and deleting replaced batches there.
      await window.saveSalesImportBatch({
        batchId,
        imported,
        distributorId: distId,
        monthKey,
        fileName: file.name,
        existingBatches: replacingPreviousBatch ? existingBatches : [],
      });

      const totalValue = Math.round(imported.reduce((sum, r) => sum + r.value, 0) * 100) / 100;
      const panel = document.getElementById('salesImportResultsPanel');
      if (panel) {
        panel.style.display = 'block';
        const replacedNote = replacingPreviousBatch ? ' (replaced a previous upload for this month/distributor)' : '';
        panel.innerHTML = `<svg class="badge-svg-icon text-success" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg> Imported <strong>${imported.length.toLocaleString()}</strong> rows from "${window.escapeHtml(dist.name)}" for ${window.escapeHtml(monthKey)}${replacedNote} (including ${returnsCount} negative return rows, netted automatically). Net value: ${totalValue.toLocaleString()}. ${window.escapeHtml(typeof window.formatSalesSkippedSummary === 'function' ? window.formatSalesSkippedSummary(skipped) : '')}<br><span style="font-weight:600;">Note:</span> these rows show up in the Pharmacies Sales table right away, but any with an unmatched area or product won't count toward the Achievements tab or the Line filter until you link them on the Distributors page.`;
      }

      if (progress) {
        progress.finish(`Successfully imported ${imported.length.toLocaleString()} rows!`);
      }

      showToast(`Successfully imported ${imported.length.toLocaleString()} rows.`, 'success');
    } catch (err) {
      if (progress) progress.close();
      console.error('Error parsing distributor sheet:', err);
      showToast("Couldn't read this file. Make sure it matches the sheet layout the mapping was configured from.", 'error');
    } finally {
      _salesExcelUploadInProgress = false;
      if (e && e.target) e.target.value = '';
    }
  };
  reader.readAsArrayBuffer(file);
}

async function exportSalesReport() {
  let rows = null;
  const token = (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('pharma_jwt')) || (typeof localStorage !== 'undefined' && localStorage.getItem('pharma_jwt')) || '';
  if (window.USE_SUPABASE_BACKEND && window.PHARMA_API_BASE && token && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    try {
      const exportBody = getPharmSalesRequestBody();
      const pageResult = await fetchAllPharmSalesPages(async (page) => {
        const res = await fetch(`${window.PHARMA_API_BASE}/api/reports/pharmacy-sales`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(Object.assign({}, exportBody, { page: page, pageSize: 250 }))
        });
        if (!res.ok) throw new Error('pharmacy-sales export failed: ' + res.status);
        return res.json();
      });
      rows = pageResult.rows;
      if (pageResult.serverTruncated && typeof showToast === 'function') {
        showToast('Server capped the export at 50,000 rows. Narrow the filters for the rest.', 'warning');
      }
      if (pageResult.truncated && typeof showToast === 'function') {
        showToast(`Export holds ${pageResult.rows.length} of ${pageResult.total} rows. Narrow the filters for the rest.`, 'warning');
      }
    } catch (e) { rows = null; if (typeof showToast === 'function') showToast('Server export failed, exporting local data instead.', 'warning'); }
  }
  if (!Array.isArray(rows)) {
    rows = applyPharmSalesViewAndSort(getFilteredPharmSalesRows());
  }
  const allUsers = (window.store && window.store.users ? window.store.users.getAll() : []);
  const areas = (window.store && window.store.areas ? window.store.areas.getAll() : []);
  const distributors = (window.store && window.store.distributors ? window.store.distributors.getAll() : []);

  const headers = ['Date', 'Pharmacy', 'Pharmacy Code', 'Product', 'Distributor', 'Area', 'Rep', 'Quantity', 'Value', 'Type'];
  const legacyDistMap = { dist1: "dist_1790626000001", dist2: "dist_1790626000002", dist3: "dist_1790626000003" };
  const allProducts = typeof getAllProductsFlat === 'function' ? getAllProductsFlat() : [];
  const prodNameMap = new Map(allProducts.map((p) => [p.id, p.name]));
  const userMap = new Map(allUsers.map((u) => [u.id, u]));
  const areaMap = new Map(areas.map((a) => [a.id, a]));
  const distMap = new Map(distributors.map((d) => [d.id, d]));
  const dataRows = rows.map((r) => {
    const rep = r.repId ? userMap.get(r.repId) : null;
    const area = r.areaId ? areaMap.get(r.areaId) : null;
    const resolvedDistId = (r.distributorId && legacyDistMap[r.distributorId]) ? legacyDistMap[r.distributorId] : r.distributorId;
    const dist = resolvedDistId ? (distMap.get(resolvedDistId) || distMap.get(r.distributorId) || (window.store && window.store.distributors ? window.store.distributors.getById(resolvedDistId) : null)) : null;
    const distName = dist ? dist.name : (r.distributorId || '');
    const areaLabel = area ? area.name : (r.areaRaw || '');
    const repLabel = rep ? rep.name : '';
    const sysProdName = (r.productId && prodNameMap.get(r.productId)) || r.product || '';
    const qtyRaw = r.quantity;
    const qty = (qtyRaw === null || qtyRaw === undefined || qtyRaw === '')
      ? ''
      : (parseFloat(qtyRaw) || 0);
    const value = parseFloat(r.value) || 0;
    const typeLabel = r.isGroupedRow
      ? `Grouped (${Number(r.txCount) || 0})`
      : (r.salesType === 'bulk' ? 'Bulk' : 'Private') + (r.splitPercent ? ` (Split ${r.splitPercent}%)` : '');
    return [r.date || r.month || '', r.pharmacyName || '', r.pharmacyCode || '', sysProdName, distName, areaLabel, repLabel, qty, value, typeLabel];
  });

  const yearSelect = document.getElementById('pharmSalesYearSelect');
  const selectedMonths = typeof getSelectedPharmSalesMonths === 'function' ? getSelectedPharmSalesMonths() : [];
  const yearVal = yearSelect ? yearSelect.value : '';
  let periodSuffix = 'all_periods';
  if (selectedMonths.length > 0 && yearVal) {
    periodSuffix = `${yearVal}_${selectedMonths.join('_')}`;
  }
  const fileName = `PharmaCare_PharmaciesSales_${periodSuffix}`;

  if (window.ExportService && typeof window.ExportService.downloadExcelOrCsv === 'function' && typeof window.downloadExcelOrCsv === 'function') {
    window.downloadExcelOrCsv(fileName, 'Pharmacies Sales', dataRows, headers);
    return;
  }

  const safeCsv = (val) => {
    let s = val === null || val === undefined ? '' : String(val);
    if (/^\s*[=+\-@\t\r]/.test(s)) {
      s = "'" + s;
    }
    return `"${s.replace(/"/g, '""')}"`;
  };
  let csv = headers.map(safeCsv).join(',') + '\n';
  dataRows.forEach((row) => {
    csv += row.map((cell) => (typeof cell === 'number' ? cell : safeCsv(cell))).join(',') + '\n';
  });

  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${fileName}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ============================================================================
// Section: Manage Targets (Admin Only)
// One manually-set target per rep + product + month. DM/LM/BU targets are
// never entered directly -- the Achievements tab (achievements-report.js)
// sums each team's rep-level targets to get theirs, defaulting to 0 for
// any rep+product+month with no target set.
// ============================================================================
let targetsModalEl = null;

function getAllProductsFlat() {
  const lines = (window.store && window.store.productLines ? window.store.productLines.getAll() : (window.MASTER_DATA && window.MASTER_DATA.productLines) || []);
  const out = [];
  lines.forEach((line) => {
    (line.products || []).forEach((p) => {
      const displayName = p.dosage && !p.name.toLowerCase().includes(p.dosage.toLowerCase())
        ? `${p.name} ${p.dosage}`
        : p.name;
      out.push({ id: p.id, name: displayName, lineId: line.id, lineName: line.name, price: p.price !== undefined && p.price !== null && p.price !== '' ? parseFloat(p.price) : null });
    });
  });
  return out;
}

function getLinePrivatePercentDefault(lineId) {
  const settings = (window.store && window.store.companySettings ? window.store.companySettings.get() : (window.MASTER_DATA && window.MASTER_DATA.companySettings)) || {};
  const byLine = settings.targetPrivatePercentByLine || {};
  const raw = byLine[lineId];
  if (raw === undefined || raw === null || raw === '') return null;
  const val = Number(raw);
  return Number.isFinite(val) && val >= 0 && val <= 100 ? val : null;
}

function currentTargetLineId() {
  const areaSelect = document.getElementById('targetAreaSelect') || document.getElementById('targetRepSelect');
  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
  const area = areaSelect ? allAreas.find((a) => a.id === areaSelect.value) : null;
  if (area && area.lineId) return area.lineId;
  const prodSelect = document.getElementById('targetProductSelect');
  const prod = prodSelect ? getAllProductsFlat().find((x) => x.id === prodSelect.value) : null;
  return prod ? prod.lineId : null;
}

function applyTargetPrivateDefault() {
  const input = document.getElementById('targetPrivatePercentInput');
  if (!input || input.dataset.manual === 'true') { updateTargetSplitPreview(); return; }
  const def = getLinePrivatePercentDefault(currentTargetLineId());
  input.value = def === null ? '' : def;
  updateTargetSplitPreview();
}

function onTargetPrivatePercentInput() {
  const input = document.getElementById('targetPrivatePercentInput');
  if (input) input.dataset.manual = 'true';
  updateTargetSplitPreview();
}

function updateTargetSplitPreview() {
  const preview = document.getElementById('targetSplitPreview');
  if (!preview) return;
  const input = document.getElementById('targetPrivatePercentInput');
  const pct = parseFloat(input ? input.value : '');
  const value = parseFloat((document.getElementById('targetComputedValueDisplay') || {}).value) || 0;
  if (!Number.isFinite(pct)) {
    preview.textContent = 'No line default set in Settings — enter Private % for this target.';
    return;
  }
  const privateValue = Math.round(value * pct) / 100;
  preview.textContent = `Private ${privateValue.toLocaleString()} / Bulk ${(Math.round((value - privateValue) * 100) / 100).toLocaleString()}`;
}

window.populateTargetLineFilter = function () {
  const lineSelect = document.getElementById('targetLineFilterSelect');
  if (!lineSelect) return;
  const prev = lineSelect.value;
  lineSelect.replaceChildren();

  const optAll = document.createElement('option');
  optAll.value = 'all';
  optAll.textContent = 'All Product Lines';
  lineSelect.appendChild(optAll);

  const allLines = (window.store && window.store.productLines ? window.store.productLines.getAll() : (window.MASTER_DATA && window.MASTER_DATA.productLines) || []);
  allLines.forEach((l) => {
    const opt = document.createElement('option');
    opt.value = l.id;
    opt.textContent = l.name;
    lineSelect.appendChild(opt);
  });

  if (prev && Array.from(lineSelect.options).some((o) => o.value === prev)) {
    lineSelect.value = prev;
  } else {
    lineSelect.value = 'all';
  }
};

window.onTargetLineFilterChange = function () {
  const lineSelect = document.getElementById('targetLineFilterSelect');
  const lineId = lineSelect ? lineSelect.value : 'all';
  updateTargetProductSelect(lineId);
  populateTargetAreaSelect(lineId);
  renderTargetsTable(lineId);
};

function updateTargetProductSelect(filterLineId = 'all') {
  const productSelect = document.getElementById('targetProductSelect');
  if (!productSelect) return;
  const prevVal = productSelect.value;
  productSelect.replaceChildren();

  const allLines = (window.store && window.store.productLines ? window.store.productLines.getAll() : (window.MASTER_DATA && window.MASTER_DATA.productLines) || []);
  let lines = allLines;
  if (filterLineId && filterLineId !== 'all') {
    lines = allLines.filter((l) => l.id === filterLineId);
  }

  lines.forEach((line) => {
    const products = line.products || [];
    if (!products.length) return;
    const group = document.createElement('optgroup');
    group.label = line.name;
    products.forEach((p) => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.dosage && !p.name.toLowerCase().includes(p.dosage.toLowerCase()) ? `${p.name} ${p.dosage}` : p.name;
      group.appendChild(opt);
    });
    productSelect.appendChild(group);
  });

  if (prevVal && Array.from(productSelect.options).some((o) => o.value === prevVal)) {
    productSelect.value = prevVal;
  }
  onTargetProductSelectChange();
}

function updateTargetProductSelectForArea(selectedAreaId) {
  const lineSelect = document.getElementById('targetLineFilterSelect');
  let filterLineId = lineSelect ? lineSelect.value : 'all';
  if (filterLineId === 'all' && selectedAreaId) {
    const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
    const areaObj = allAreas.find((a) => a.id === selectedAreaId);
    if (areaObj && areaObj.lineId) filterLineId = areaObj.lineId;
  }
  updateTargetProductSelect(filterLineId);
}

function populateTargetAreaSelect(filterLineId = 'all') {
  const areaSelect = document.getElementById('targetAreaSelect') || document.getElementById('targetRepSelect');
  if (!areaSelect) return;
  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
  const allUsers = (window.store && window.store.users ? window.store.users.getAll() : []);
  const allLines = (window.store && window.store.productLines ? window.store.productLines.getAll() : (window.MASTER_DATA && window.MASTER_DATA.productLines) || []);

  let areasToDisplay = allAreas;
  if (filterLineId && filterLineId !== 'all') {
    areasToDisplay = allAreas.filter((a) => !a.lineId || a.lineId === filterLineId);
  }

  const prevAreaVal = areaSelect.value;
  areaSelect.replaceChildren();

  areasToDisplay.forEach((a) => {
    const rep = allUsers.find((u) => u.id === a.repId);
    const line = allLines.find((l) => l.id === a.lineId);
    const repLabel = rep ? `Rep: ${rep.name}` : `[Vacant]`;
    const lineLabel = line ? ` — ${line.name}` : '';
    const opt = document.createElement('option');
    opt.value = a.id;
    opt.textContent = `${a.name}${a.code ? ' (' + a.code + ')' : ''}${lineLabel} (${repLabel})`;
    areaSelect.appendChild(opt);
  });

  if (prevAreaVal && Array.from(areaSelect.options).some((o) => o.value === prevAreaVal)) {
    areaSelect.value = prevAreaVal;
  }

  if (!areaSelect.dataset.targetAreaBound) {
    areaSelect.dataset.targetAreaBound = 'true';
    areaSelect.addEventListener('change', () => {
      updateTargetProductSelectForArea(areaSelect.value);
      applyTargetPrivateDefault();
    });
  }
}

function populateTargetFormSelects() {
  populateTargetLineFilter();
  const lineSelect = document.getElementById('targetLineFilterSelect');
  const filterLineId = lineSelect ? lineSelect.value : 'all';
  populateTargetAreaSelect(filterLineId);
  updateTargetProductSelect(filterLineId);

  const monthSelect = document.getElementById('targetMonthSelect');
  const yearSelect = document.getElementById('targetYearSelect');
  const months = (typeof MONTH_NAMES !== 'undefined' ? MONTH_NAMES : (window.MONTH_NAMES || ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']));

  const sysNow = typeof window.getSystemDate === 'function' ? window.getSystemDate() : new Date();

  if (monthSelect && !monthSelect.dataset.populated) {
    months.forEach((m, idx) => {
      const val = String(idx + 1).padStart(2, '0');
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = m;
      if (idx === sysNow.getMonth()) opt.selected = true;
      monthSelect.appendChild(opt);
    });
    monthSelect.dataset.populated = 'true';
  }

  if (yearSelect && !yearSelect.dataset.populated) {
    const currentYear = String(sysNow.getFullYear());
    const yearsList = typeof window.getDynamicYears === 'function' ? window.getDynamicYears() : ['2025', '2026', '2027'];
    yearsList.forEach((y) => {
      const opt = document.createElement('option');
      opt.value = y;
      opt.textContent = y;
      if (y === currentYear) opt.selected = true;
      yearSelect.appendChild(opt);
    });
    yearSelect.dataset.populated = 'true';
  }
}

function renderTargetsTable(filterLineId) {
  const tbody = document.getElementById('targetsTableBody');
  if (!tbody) return;
  const lineSelect = document.getElementById('targetLineFilterSelect');
  const effLineId = filterLineId || (lineSelect ? lineSelect.value : 'all');
  let targets = (window.store && window.store.targets ? window.store.targets.getAll() : [])
    .slice()
    .sort((a, b) => (b.month || '').localeCompare(a.month || ''));
  const allProducts = getAllProductsFlat();
  const allUsers = (window.store && window.store.users ? window.store.users.getAll() : []);
  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);

  if (effLineId && effLineId !== 'all') {
    targets = targets.filter((t) => {
      const prod = allProducts.find((p) => p.id === t.productId);
      if (prod && prod.lineId === effLineId) return true;
      const area = allAreas.find((a) => a.id === t.areaId || (t.repId && a.repId === t.repId));
      if (area && area.lineId === effLineId) return true;
      return false;
    });
  }

  tbody.replaceChildren();
  if (!targets.length) {
    tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 16px; color: var(--gray-500); font-style: italic;">No targets set yet.</td></tr>`;
    return;
  }

  targets.forEach((t) => {
    let area = allAreas.find((a) => a.id === t.areaId);
    if (!area && t.repId) {
      area = allAreas.find((a) => a.repId === t.repId);
    }
    const rep = allUsers.find((u) => u.id === t.repId || (area && u.id === area.repId));
    const prod = allProducts.find((p) => p.id === t.productId);
    const units = parseFloat(t.targetUnits) || 0;
    const unitPrice = parseFloat(t.unitPrice) || 0;
    const storedValue = t.target != null ? parseFloat(t.target) || 0 : units * unitPrice;
    const isVacant = !rep;
    const repDisplay = isVacant
      ? `<span class="badge bg-warning text-dark">Vacant</span>`
      : window.escapeHtml(rep.name);
    const areaDisplay = area ? `${window.escapeHtml(area.name)}${area.code ? ' <small class="text-muted">(' + window.escapeHtml(area.code) + ')</small>' : ''}` : '—';

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${areaDisplay}</strong></td>
      <td>${repDisplay}</td>
      <td>${window.escapeHtml(prod ? prod.name : t.productId)}</td>
      <td>${window.escapeHtml(t.month)}</td>
      <td>${units.toLocaleString()}</td>
      <td>${unitPrice.toLocaleString()}</td>
      <td style="font-weight:700;">${storedValue.toLocaleString()}</td>
      <td>${t.privatePercent != null && Number.isFinite(Number(t.privatePercent)) ? Number(t.privatePercent) + '%' + (t.privatePercentSource === 'override' || t.privatePercentSource === 'import' ? ' *' : '') : '<span class="badge bg-secondary">No split</span>'}</td>
      <td style="text-align:end; white-space:nowrap;">
        <button type="button" class="btn btn-sm btn-light text-primary" data-action="edit-target" data-target-id="${window.escapeHtml(t.id)}" title="Edit"><svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg></button>
        <button type="button" class="btn btn-sm btn-light text-danger" data-action="delete-target" data-target-id="${window.escapeHtml(t.id)}" title="Delete"><svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg></button>
      </td>
    `;
    tbody.appendChild(tr);
  });

  if (!tbody.dataset.targetsDelegated) {
    tbody.dataset.targetsDelegated = 'true';
    tbody.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('button[data-action]') : null;
      if (!btn) return;
      const targetId = btn.dataset.targetId;
      if (!targetId) return;
      if (btn.dataset.action === 'edit-target') {
        editTarget(targetId);
      } else if (btn.dataset.action === 'delete-target') {
        deleteTarget(targetId);
      }
    });
  }
}

function isTargetsAdminUser(user) {
  if (!user) return false;
  if (typeof window.isAdmin === 'function') return window.isAdmin(user);
  const role = window.normalizeRole ? window.normalizeRole(user.role) : (user.role || '').toLowerCase();
  return role === 'admin';
}

function openTargetsModal() {
  const user = typeof checkAuth === 'function' ? checkAuth() : null;
  if (!isTargetsAdminUser(user)) {
    if (typeof showToast === 'function') showToast('Permission Denied: Admin only.', 'error');
    return;
  }
  targetsModalEl = document.getElementById('targetsModal');
  if (!targetsModalEl) return;
  populateTargetFormSelects();
  resetTargetForm();
  onTargetProductSelectChange();
  renderTargetsTable();
  targetsModalEl.style.display = 'flex';
  targetsModalEl.classList.add('active');
}

function closeTargetsModal() {
  if (targetsModalEl) {
    targetsModalEl.style.display = 'none';
    targetsModalEl.classList.remove('active');
  }
  const achResults = document.getElementById('achievementsResultsContainer');
  if (achResults && achResults.style.display === 'block' && typeof renderAchievementsReport === 'function') {
    renderAchievementsReport();
  }
}

function resetTargetForm() {
  const editIdEl = document.getElementById('targetEditId');
  if (editIdEl) editIdEl.value = '';
  const unitsEl = document.getElementById('targetUnitsInput');
  if (unitsEl) unitsEl.value = '';
  const priceEl = document.getElementById('targetUnitPriceInput');
  if (priceEl) priceEl.value = '';
  const compValEl = document.getElementById('targetComputedValueDisplay');
  if (compValEl) compValEl.value = '0';
  const label = document.getElementById('saveTargetBtnLabel');
  if (label) label.textContent = 'Add Target';
  const cancelBtn = document.getElementById('cancelTargetEditBtn');
  if (cancelBtn) cancelBtn.style.display = 'none';
  const areaSelect = document.getElementById('targetAreaSelect') || document.getElementById('targetRepSelect');
  updateTargetProductSelectForArea(areaSelect ? areaSelect.value : null);
  const pctInput = document.getElementById('targetPrivatePercentInput');
  if (pctInput) { pctInput.dataset.manual = 'false'; pctInput.value = ''; }
  applyTargetPrivateDefault();
}

function onTargetProductSelectChange() {
  const prodSelect = document.getElementById('targetProductSelect');
  const productId = prodSelect ? prodSelect.value : '';
  const prod = getAllProductsFlat().find((p) => p.id === productId);
  const priceInput = document.getElementById('targetUnitPriceInput');
  if (prod && prod.price !== null && priceInput) {
    priceInput.value = prod.price;
  }
  updateComputedTargetValue();
  applyTargetPrivateDefault();
}

function updateComputedTargetValue() {
  const unitsEl = document.getElementById('targetUnitsInput');
  const priceEl = document.getElementById('targetUnitPriceInput');
  const compValEl = document.getElementById('targetComputedValueDisplay');
  const units = parseFloat(unitsEl ? unitsEl.value : 0) || 0;
  const price = parseFloat(priceEl ? priceEl.value : 0) || 0;
  if (compValEl) compValEl.value = Math.round(units * price * 100) / 100;
  updateTargetSplitPreview();
}

function editTarget(id) {
  const user = typeof checkAuth === 'function' ? checkAuth() : null;
  if (!isTargetsAdminUser(user)) {
    if (typeof showToast === 'function') showToast('Permission Denied: Admin only.', 'error');
    return;
  }
  const t = window.store && window.store.targets ? window.store.targets.getById(id) : null;
  if (!t) return;
  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
  let areaId = t.areaId;
  if (!areaId && t.repId) {
    const a = allAreas.find((ar) => ar.repId === t.repId);
    if (a) areaId = a.id;
  }

  const areaObj = areaId ? allAreas.find((ar) => ar.id === areaId) : null;
  const prodObj = getAllProductsFlat().find((p) => p.id === t.productId);
  const lineSelect = document.getElementById('targetLineFilterSelect');
  const neededLineId = (prodObj && prodObj.lineId) || (areaObj && areaObj.lineId) || null;
  if (lineSelect && lineSelect.value !== 'all' && neededLineId && lineSelect.value !== neededLineId) {
    lineSelect.value = 'all';
    populateTargetAreaSelect('all');
    updateTargetProductSelect('all');
  }

  document.getElementById('targetEditId').value = t.id;
  const areaSelect = document.getElementById('targetAreaSelect') || document.getElementById('targetRepSelect');
  if (areaSelect && areaId) {
    areaSelect.value = areaId;
  }
  updateTargetProductSelectForArea(areaId);
  const targetProdSel = document.getElementById('targetProductSelect');
  if (targetProdSel && t.productId) {
    if (Array.from(targetProdSel.options).some((o) => o.value === t.productId)) {
      targetProdSel.value = t.productId;
    }
  }
  const monthParts = String(t.month || '').split('-');
  if (monthParts.length === 2) {
    document.getElementById('targetYearSelect').value = monthParts[0];
    document.getElementById('targetMonthSelect').value = monthParts[1];
  }
  document.getElementById('targetUnitsInput').value = t.targetUnits;
  document.getElementById('targetUnitPriceInput').value = t.unitPrice;
  document.getElementById('targetComputedValueDisplay').value = t.target != null ? t.target : (parseFloat(t.targetUnits) || 0) * (parseFloat(t.unitPrice) || 0);
  const pctInput = document.getElementById('targetPrivatePercentInput');
  if (pctInput) {
    pctInput.dataset.manual = 'true';
    pctInput.value = t.privatePercent != null && Number.isFinite(Number(t.privatePercent)) ? Number(t.privatePercent) : '';
  }
  updateTargetSplitPreview();
  const label = document.getElementById('saveTargetBtnLabel');
  if (label) label.textContent = 'Update Target';
  const cancelBtn = document.getElementById('cancelTargetEditBtn');
  if (cancelBtn) cancelBtn.style.display = 'inline-flex';
}

function saveTarget() {
  const user = typeof checkAuth === 'function' ? checkAuth() : null;
  if (!isTargetsAdminUser(user)) {
    if (typeof showToast === 'function') showToast('Permission Denied: Admin only.', 'error');
    return;
  }
  const editId = document.getElementById('targetEditId').value;
  const areaSelect = document.getElementById('targetAreaSelect') || document.getElementById('targetRepSelect');
  const areaId = areaSelect ? areaSelect.value : null;
  const productId = document.getElementById('targetProductSelect').value;
  const month = document.getElementById('targetMonthSelect').value;
  const year = document.getElementById('targetYearSelect').value;
  const units = parseFloat(document.getElementById('targetUnitsInput').value);
  const unitPrice = parseFloat(document.getElementById('targetUnitPriceInput').value);
  const targetValue = parseFloat(document.getElementById('targetComputedValueDisplay').value);
  const pctInput = document.getElementById('targetPrivatePercentInput');
  const privatePercent = parseFloat(pctInput ? pctInput.value : '');

  if (!areaId || !productId || !month || !year || isNaN(units) || units < 0 || isNaN(unitPrice) || unitPrice < 0 || isNaN(targetValue) || targetValue < 0) {
    if (typeof showToast === 'function') showToast('Fill in Area, Product, Month, Year, Target Units, Unit Price, and a valid Target Value (all non-negative).', 'warning');
    return;
  }

  if (!Number.isFinite(privatePercent) || privatePercent < 0 || privatePercent > 100) {
    if (typeof showToast === 'function') showToast('Enter Private % (0-100), or set a line default in Settings.', 'warning');
    return;
  }

  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
  const area = allAreas.find((a) => a.id === areaId);
  const repId = area ? (area.repId || null) : null;

  const monthKey = `${year}-${month}`;
  if (window.store && window.store.targets && typeof window.store.targets.find === 'function') {
    const duplicate = window.store.targets.find(areaId, productId, monthKey)
      || (repId && typeof window.store.targets.getAll === 'function'
        ? window.store.targets.getAll().find((t) => !t.areaId && t.repId === repId && t.productId === productId && t.month === monthKey)
        : null);
    if (duplicate && duplicate.id !== editId) {
      if (typeof showToast === 'function') showToast('A target already exists for this area, product, and month. Edit the existing target instead.', 'warning');
      return;
    }
  }

  if (area && area.lineId) {
    const prod = getAllProductsFlat().find((p) => p.id === productId);
    if (prod && prod.lineId && prod.lineId !== area.lineId) {
      if (typeof showToast === 'function') {
        showToast('Error: Selected product does not belong to this area\'s assigned line.', 'error');
      }
      return;
    }
  }

  if (window.store && window.store.targets) {
    const lineId = (area && area.lineId) || currentTargetLineId();
    const lineDefault = getLinePrivatePercentDefault(lineId);
    window.store.targets.save({
      id: editId || undefined,
      areaId,
      repId,
      lineId,
      productId,
      month: monthKey,
      targetUnits: units,
      unitPrice: unitPrice,
      target: targetValue,
      privatePercent,
      privatePercentSource: lineDefault !== null && privatePercent === lineDefault ? 'line-default' : 'override',
    });
  }

  resetTargetForm();
  renderTargetsTable();
  const achResults = document.getElementById('achievementsResultsContainer');
  if (achResults && achResults.style.display === 'block' && typeof renderAchievementsReport === 'function') {
    renderAchievementsReport();
  }
  if (typeof showToast === 'function') showToast('Target saved successfully.', 'success');
}

async function deleteTarget(id) {
  const user = typeof checkAuth === 'function' ? checkAuth() : null;
  if (!isTargetsAdminUser(user)) {
    if (typeof showToast === 'function') showToast('Permission Denied: Admin only.', 'error');
    return;
  }
  if (!(await window.pharmaConfirm('Delete this target?', { title: 'Delete target?', confirmText: 'Delete', cancelText: 'Keep Target' }))) return;
  if (window.store && window.store.targets) {
    window.store.targets.delete(id);
  }
  renderTargetsTable();
  const achResults = document.getElementById('achievementsResultsContainer');
  if (achResults && achResults.style.display === 'block' && typeof renderAchievementsReport === 'function') {
    renderAchievementsReport();
  }
  if (typeof showToast === 'function') showToast('Target deleted.', 'info');
}

// --- Targets Excel template + import (Admin only) ---
// Columns: Employee Code | Area | Month | Product | Target Value | Private %
// Area disambiguates reps holding more than one Area; older 5-column
// sheets without Area are still accepted.
// Vacant Areas use "VACANT:<area code> - <Area Name>" in Employee Code so
// the Area is readable in the sheet; the target stays linked to the Area.
// Import also accepts the older VACANT:<area code> form. Past months in
// the current year stay editable/importable (a wrong entry can be fixed);
// only the Settings default is non-retroactive. Private % empty = line
// default from Settings at import time; a value is an override. Either
// way the percentage is stored
// as a snapshot on the month's target.
let _pendingTargetsImport = null;

function targetsImportMonthKey() {
  const month = (document.getElementById('targetMonthSelect') || {}).value;
  const year = (document.getElementById('targetYearSelect') || {}).value;
  return month && year ? `${year}-${month}` : null;
}

async function downloadTargetsTemplate() {
  const user = typeof checkAuth === 'function' ? checkAuth() : null;
  if (!isTargetsAdminUser(user)) { showToast('Permission Denied: Admin only.', 'error'); return; }
  const monthKey = targetsImportMonthKey();
  if (!monthKey) { showToast('Select Month and Year first.', 'warning'); return; }
  const lineFilter = (document.getElementById('targetLineFilterSelect') || {}).value || 'all';
  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
  const allUsers = (window.store && window.store.users ? window.store.users.getAll() : []);
  const products = getAllProductsFlat();
  const existing = (window.store && window.store.targets ? window.store.targets.getAll() : []);
  const rows = [];
  allAreas
    .filter((a) => lineFilter === 'all' || a.lineId === lineFilter)
    .forEach((area) => {
      const rep = allUsers.find((u) => u.id === area.repId);
      const code = rep ? (rep.employeeCode || rep.code || rep.id) : `VACANT:${area.code || area.id} - ${area.name}`;
      products.filter((prod) => prod.lineId === area.lineId).forEach((prod) => {
        const cur = existing.find((t) => t.areaId === area.id && t.productId === prod.id && t.month === monthKey);
        const pct = cur && cur.privatePercent != null && Number.isFinite(Number(cur.privatePercent))
          ? Number(cur.privatePercent)
          : getLinePrivatePercentDefault(area.lineId);
        const areaLabel = area.code ? `${area.name} (${area.code})` : area.name;
        rows.push([code, areaLabel, monthKey, prod.name, cur ? (parseFloat(cur.target) || 0) : '', pct === null ? '' : pct]);
      });
    });
  const headers = ['Employee Code', 'Area', 'Month', 'Product', 'Target Value', 'Private %'];
  try { await ensureXlsxLoaded(); } catch (_) { /* CSV fallback below */ }
  if (typeof window.XLSX !== 'undefined' && window.XLSX.utils) {
    const wb = window.XLSX.utils.book_new();
    const ws = window.XLSX.utils.aoa_to_sheet([headers, ...rows]);
    ws['!cols'] = [{ wch: 32 }, { wch: 28 }, { wch: 12 }, { wch: 34 }, { wch: 16 }, { wch: 12 }];
    window.XLSX.utils.book_append_sheet(wb, ws, 'Targets');
    const notes = window.XLSX.utils.aoa_to_sheet([
      ['How to fill this sheet'],
      ['Employee Code: the rep code. Vacant Areas are prefilled as "VACANT:<area code> - <Area Name>" (keep it as is) and the target stays linked to the Area. The older VACANT:<area code> form is also accepted.'],
      ['Area: prefilled with the Area name and code. Keep it — a rep can hold more than one Area, and this column says which Area the target belongs to. Older sheets without this column still import when the rep has only one matching Area.'],
      ['Month: YYYY-MM. Past months in the current year can be imported/edited to fix a wrong entry. Product: keep the prefilled name.'],
      ['Target Value: monthly total target. Leave empty to skip the row; 0 is a real zero target.'],
      ['Private %: share of the total for Private (Bulk is the rest). Empty = line default from Settings. 60, 60% and 0.6 are all read as 60%.'],
      ['The percentage is stored with that month, so changing the Settings default later does not change saved months.']
    ]);
    notes['!cols'] = [{ wch: 130 }];
    window.XLSX.utils.book_append_sheet(wb, notes, 'Notes');
    window.XLSX.writeFile(wb, `targets-template-${monthKey}.xlsx`);
  } else if (window.ExportService) {
    window.ExportService.downloadExcelOrCsv(`targets-template-${monthKey}`, headers, rows, 'Targets');
  }
}

function triggerTargetsImport() {
  const user = typeof checkAuth === 'function' ? checkAuth() : null;
  if (!isTargetsAdminUser(user)) { showToast('Permission Denied: Admin only.', 'error'); return; }
  const input = document.getElementById('targetsImportFileInput');
  if (input) input.click();
}

function normalizeTargetImportText(v) {
  return String(v == null ? '' : v).trim().toLowerCase().replace(/\s+/g, ' ');
}

function parseTargetImportMonth(raw) {
  if (raw instanceof Date && !isNaN(raw)) {
    return `${raw.getFullYear()}-${String(raw.getMonth() + 1).padStart(2, '0')}`;
  }
  const s = String(raw == null ? '' : raw).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})/);
  if (m) {
    const mo = parseInt(m[2], 10);
    if (mo >= 1 && mo <= 12) return `${m[1]}-${String(mo).padStart(2, '0')}`;
    return null;
  }
  m = s.match(/^(\d{1,2})[/-](\d{4})$/);
  if (m) {
    const mo = parseInt(m[1], 10);
    if (mo >= 1 && mo <= 12) return `${m[2]}-${String(mo).padStart(2, '0')}`;
  }
  return null;
}

function parseTargetImportPercent(raw) {
  if (raw === null || raw === undefined || String(raw).trim() === '') return { empty: true };
  const s = String(raw).trim().replace(/%$/, '');
  const val = parseFloat(s);
  if (!Number.isFinite(val) || val < 0 || val > 100) return { error: true };
  // 0.6 means 60% (Excel percent cells arrive as fractions); 1 means 100%.
  return { value: val > 0 && val <= 1 ? Math.round(val * 10000) / 100 : val };
}

function validateTargetsImportRows(aoa) {
  const errors = [];
  const warnings = [];
  const validByKey = new Map();
  let skippedBlank = 0;
  if (!aoa.length) return { valid: [], errors: ['The sheet is empty.'], warnings, skippedBlank };
  const header = aoa[0].map(normalizeTargetImportText);
  const col = {
    code: header.findIndex((h) => h.includes('employee') || h === 'code'),
    area: header.findIndex((h) => h === 'area' || h.includes('area name') || h.includes('area code')),
    month: header.findIndex((h) => h.includes('month')),
    product: header.findIndex((h) => h.includes('product')),
    value: header.findIndex((h) => h.includes('target')),
    pct: header.findIndex((h) => h.includes('private'))
  };
  if (col.code < 0 || col.month < 0 || col.product < 0 || col.value < 0) {
    return { valid: [], errors: ['Missing columns. Expected: Employee Code | Area | Month | Product | Target Value | Private %'], warnings, skippedBlank };
  }
  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
  const allUsers = (window.store && window.store.users ? window.store.users.getAll() : []);
  const products = getAllProductsFlat();

  aoa.slice(1).forEach((row, idx) => {
    const rowNo = idx + 2;
    if (!row || row.every((c) => c === null || c === undefined || String(c).trim() === '')) return;
    const rawValue = row[col.value];
    if (rawValue === null || rawValue === undefined || String(rawValue).trim() === '') { skippedBlank++; return; }
    const value = parseFloat(String(rawValue).replace(/,/g, ''));
    if (!Number.isFinite(value) || value < 0) { errors.push(`Row ${rowNo}: Target Value must be a non-negative number.`); return; }
    const monthKey = parseTargetImportMonth(row[col.month]);
    if (!monthKey) { errors.push(`Row ${rowNo}: Month must be YYYY-MM.`); return; }
    const productName = normalizeTargetImportText(row[col.product]);
    const productCandidates = products.filter((prod) => normalizeTargetImportText(prod.name) === productName);
    if (!productCandidates.length) { errors.push(`Row ${rowNo}: Product "${row[col.product]}" not found.`); return; }

    const codeRaw = String(row[col.code] == null ? '' : row[col.code]).trim();
    let areaCandidates = [];
    let repId = null;
    if (/^vacant\b/i.test(codeRaw)) {
      // Accepts "VACANT:<code> - <Area Name>", "VACANT:<code>",
      // "VACANT - <Area Name> (<code>)" and "VACANT - <Area Name>".
      const rest = codeRaw.replace(/^vacant\s*[:\-]?\s*/i, '').trim();
      const parenCode = (rest.match(/\(([^)]+)\)\s*$/) || [])[1];
      const areaCode = (parenCode || rest.split(/\s+-\s+/)[0]).trim().toLowerCase();
      const areaName = normalizeTargetImportText(rest.replace(/\s*\([^)]+\)\s*$/, '').split(/\s+-\s+/).pop());
      areaCandidates = allAreas.filter((a) => !a.repId && (String(a.code || '').toLowerCase() === areaCode || String(a.id).toLowerCase() === areaCode || normalizeTargetImportText(a.name) === areaName));
      if (!areaCandidates.length) { errors.push(`Row ${rowNo}: Vacant Area "${codeRaw}" not found (or it has a rep now).`); return; }
    } else {
      const rep = allUsers.find((u) => String(u.employeeCode || u.code || '').toLowerCase() === codeRaw.toLowerCase());
      if (!rep) { errors.push(`Row ${rowNo}: Employee Code "${codeRaw}" not found.`); return; }
      repId = rep.id;
      areaCandidates = allAreas.filter((a) => a.repId === rep.id);
      if (!areaCandidates.length) { errors.push(`Row ${rowNo}: ${rep.name} has no Area assigned.`); return; }
    }
    const areaRaw = col.area >= 0 ? String(row[col.area] == null ? '' : row[col.area]).trim() : '';
    if (areaRaw) {
      const areaNorm = normalizeTargetImportText(areaRaw);
      const paren = (areaRaw.match(/\(([^)]+)\)\s*$/) || [])[1];
      const namePart = normalizeTargetImportText(areaRaw.replace(/\s*\([^)]+\)\s*$/, ''));
      areaCandidates = areaCandidates.filter((a) =>
        normalizeTargetImportText(a.name) === areaNorm ||
        normalizeTargetImportText(a.name) === namePart ||
        String(a.code || '').toLowerCase() === areaRaw.toLowerCase() ||
        String(a.id).toLowerCase() === areaRaw.toLowerCase() ||
        (paren && (String(a.code || '').toLowerCase() === paren.trim().toLowerCase() || String(a.id).toLowerCase() === paren.trim().toLowerCase())));
      if (!areaCandidates.length) { errors.push(`Row ${rowNo}: Area "${areaRaw}" is not assigned to this rep (or is not vacant).`); return; }
    }
    const matches = [];
    areaCandidates.forEach((area) => {
      productCandidates.filter((prod) => prod.lineId === area.lineId).forEach((prod) => matches.push({ area, prod }));
    });
    if (!matches.length) { errors.push(`Row ${rowNo}: Product does not belong to the line of this rep/area.`); return; }
    if (matches.length > 1) { errors.push(`Row ${rowNo}: Ambiguous — rep matches more than one Area in this line. Fill the Area column to say which Area this target belongs to.`); return; }
    const { area, prod } = matches[0];

    const pctParsed = col.pct >= 0 ? parseTargetImportPercent(row[col.pct]) : { empty: true };
    if (pctParsed.error) { errors.push(`Row ${rowNo}: Private % must be between 0 and 100.`); return; }
    let privatePercent;
    let source;
    if (pctParsed.empty) {
      privatePercent = getLinePrivatePercentDefault(area.lineId);
      source = 'line-default';
      if (privatePercent === null) { errors.push(`Row ${rowNo}: Private % is empty and this line has no default in Settings.`); return; }
    } else {
      privatePercent = pctParsed.value;
      source = privatePercent === getLinePrivatePercentDefault(area.lineId) ? 'line-default' : 'import';
    }
    const key = `${area.id}||${prod.id}||${monthKey}`;
    if (validByKey.has(key)) warnings.push(`Row ${rowNo}: duplicate of an earlier row for the same Area/Product/Month — last row wins.`);
    validByKey.set(key, {
      areaId: area.id,
      repId: area.repId || null,
      lineId: area.lineId,
      productId: prod.id,
      month: monthKey,
      target: value,
      unitPrice: prod.price !== null ? prod.price : 0,
      targetUnits: prod.price ? Math.round((value / prod.price) * 100) / 100 : 0,
      privatePercent,
      privatePercentSource: source
    });
  });
  return { valid: Array.from(validByKey.values()), errors, warnings, skippedBlank };
}

function renderTargetsImportResult(result, confirmedCount) {
  const box = document.getElementById('targetsImportResult');
  if (!box) return;
  const esc = window.escapeHtml || ((x) => String(x));
  const lines = [];
  if (confirmedCount !== null && confirmedCount !== undefined) {
    lines.push(`<div class="alert alert-success" style="padding:8px 12px;">Imported ${confirmedCount} target(s).</div>`);
  } else if (result.valid.length) {
    lines.push(`<div style="padding:8px 12px; border:1px solid var(--border-color, #dee2e6); border-radius:8px;">
      ${result.valid.length} row(s) ready to import${result.skippedBlank ? `, ${result.skippedBlank} blank row(s) skipped` : ''}.
      <button type="button" class="btn btn-primary btn-sm" style="margin-inline-start:8px;" onclick="confirmTargetsImport()">Confirm Import</button>
    </div>`);
  } else {
    lines.push(`<div class="alert alert-warning" style="padding:8px 12px;">No valid rows to import${result.skippedBlank ? ` (${result.skippedBlank} blank row(s) skipped)` : ''}.</div>`);
  }
  result.warnings.forEach((w) => lines.push(`<div class="text-warning small">${esc(w)}</div>`));
  result.errors.forEach((e) => lines.push(`<div class="text-danger small">${esc(e)}</div>`));
  box.innerHTML = lines.join('');
}

async function handleTargetsImportFile(event) {
  const file = event && event.target && event.target.files ? event.target.files[0] : null;
  if (event && event.target) event.target.value = '';
  if (!file) return;
  const ext = file.name ? file.name.split('.').pop().toLowerCase() : '';
  if (!['xlsx', 'xls', 'csv'].includes(ext)) { showToast('Only .xlsx, .xls and .csv files are supported.', 'error'); return; }
  if (file.size > 10 * 1024 * 1024) { showToast('File is too large. Maximum supported size is 10MB.', 'error'); return; }
  try {
    await ensureXlsxLoaded();
    const buf = await file.arrayBuffer();
    // SheetJS type:'array' needs a Uint8Array; a raw ArrayBuffer parses as
    // an empty sheet (every other import in the app wraps it the same way).
    const wb = window.XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: true });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const aoa = window.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    if (aoa.length > 20001) { showToast('Too many rows. Maximum is 20,000.', 'error'); return; }
    _pendingTargetsImport = validateTargetsImportRows(aoa);
    renderTargetsImportResult(_pendingTargetsImport, null);
  } catch (err) {
    showToast('Could not read this file: ' + (err && err.message ? err.message : err), 'error');
  }
}

async function confirmTargetsImport() {
  const user = typeof checkAuth === 'function' ? checkAuth() : null;
  if (!isTargetsAdminUser(user)) { showToast('Permission Denied: Admin only.', 'error'); return; }
  if (!_pendingTargetsImport || !_pendingTargetsImport.valid.length) return;
  const result = _pendingTargetsImport;
  result.valid.forEach((t) => window.store.targets.save({ ...t }));
  _pendingTargetsImport = null;
  if (typeof window.saveDataToStorage === 'function') window.saveDataToStorage();
  if (typeof window.pushLocalToCloud === 'function') await window.pushLocalToCloud(true);
  renderTargetsTable();
  renderTargetsImportResult(result, result.valid.length);
  if (window.__saveFailed || window.__masterPushDirty) {
    showToast('Targets saved locally only — server sync failed.', 'error');
  } else {
    showToast(`Imported ${result.valid.length} target(s).`, 'success');
  }
}

// Expose Targets Modal functions to window for global access
window.openTargetsModal = openTargetsModal;
window.closeTargetsModal = closeTargetsModal;
window.saveTarget = saveTarget;
window.editTarget = editTarget;
window.deleteTarget = deleteTarget;
window.resetTargetForm = resetTargetForm;
window.updateComputedTargetValue = updateComputedTargetValue;
window.onTargetProductSelectChange = onTargetProductSelectChange;
window.populateTargetFormSelects = populateTargetFormSelects;
window.renderTargetsTable = renderTargetsTable;
window.onTargetPrivatePercentInput = onTargetPrivatePercentInput;
window.downloadTargetsTemplate = downloadTargetsTemplate;
window.triggerTargetsImport = triggerTargetsImport;
window.handleTargetsImportFile = handleTargetsImportFile;
window.confirmTargetsImport = confirmTargetsImport;
window.validateTargetsImportRows = validateTargetsImportRows;