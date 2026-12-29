/**
 * @file leaves-hr.js
 * @description HR controls: holidays, all-leaves view, employee balances.
 * Extracted verbatim from leaves.js; loaded before leaves.js.
 */

function renderDeclaredHolidaysList() {
  const container = document.getElementById("declaredHolidaysBadges");
  if (!container) return;
  const holidays = (window.MASTER_DATA && window.MASTER_DATA.publicHolidays) || [];

  if (holidays.length === 0) {
    container.innerHTML = `<span class="text-muted small">No official public holidays declared yet.</span>`;
    return;
  }

  container.innerHTML = holidays
    .map((h, idx) => {
      const isHalf = h.duration === "half";
      const durationBadge = isHalf
        ? `<span class="badge bg-warning text-dark border border-warning duration-chip-badge">Half Day</span>`
        : `<span class="badge bg-success-subtle text-success border border-success duration-chip-badge">Full Day</span>`;

      return `
      <span class="badge bg-light text-dark border p-2 d-inline-flex align-items-center gap-2 holiday-chip-badge">
        <span><svg class="badge-svg-icon text-success" viewBox="0 0 24 24"><rect width="18" height="18" x="3" y="4" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="m9 16 2 2 4-4"/></svg> <strong>${window.escapeHtml(h.date)}</strong>: ${window.escapeHtml(h.title)}</span>
        ${durationBadge}
        <button type="button" class="btn btn-sm btn-link text-danger p-0 ms-1 text-decoration-none holiday-remove-btn" data-action="remove-holiday" data-holiday-idx="${idx}" title="Remove Holiday"><svg class="badge-svg-icon text-danger" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
      </span>
    `;
    })
    .join("");

  if (!container.dataset.removeBound) {
    container.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action='remove-holiday']");
      if (!btn) return;
      const idx = btn.getAttribute("data-holiday-idx");
      if (idx !== null && typeof window.removeDeclaredHoliday === "function") {
        window.removeDeclaredHoliday(parseInt(idx, 10));
      }
    });
    container.dataset.removeBound = "true";
  }
}

function resetHrAllLeavesToPrompt() {
  hrArchiveShown = false;
  hrArchiveCurrentPage = 1;
  const lang = typeof getSysLang === "function" ? getSysLang() : "en";
  const tbody = document.getElementById("hrAllLeavesTableBody");
  const pagWrap = document.getElementById("hrAllLeavesPagination");
  if (pagWrap) pagWrap.classList.add("d-none");

  const statTotal = document.getElementById("hrStatTotalRequests");
  const statApproved = document.getElementById("hrStatApprovedRequests");
  const statPending = document.getElementById("hrStatPendingRequests");
  if (statTotal) statTotal.textContent = "Total: —";
  if (statApproved) statApproved.textContent = "Approved: —";
  if (statPending) statPending.textContent = "Pending: —";

  if (!tbody) return;
  const titleText = lang === "ar"
    ? 'اختر الفلاتر واضغط على "Show" لعرض الإجازات'
    : 'Select filters and click "Show" to view leave records';
  const subText = lang === "ar"
    ? "عند تغيير أي فلتر، اضغط على زر Show لتحديث النتائج."
    : "Choose year, month, or filters above, then click Show to load records.";

  tbody.innerHTML = `
    <tr>
      <td colspan="6" class="text-center py-5 text-muted">
        <div class="mb-2">
          <svg viewBox="0 0 24 24" width="32" height="32" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round" style="opacity: 0.65;"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        </div>
        <div class="fw-semibold mb-1">${titleText}</div>
        <small>${subText}</small>
      </td>
    </tr>
  `;
}

function populateHrAllLeavesDateFilters() {
  const yearSelect = document.getElementById("hrAllLeavesYearFilter");
  const monthSelect = document.getElementById("hrAllLeavesMonthFilter");
  if (!yearSelect && !monthSelect) return;

  const sysNow = (typeof window.getSystemDate === "function" ? window.getSystemDate() : new Date()) || new Date();
  const defaultYear = String(sysNow.getFullYear());
  const defaultMonth = String(sysNow.getMonth() + 1).padStart(2, "0");

  if (yearSelect) {
    const prevYear = yearSelect.dataset.initialized === "true" ? (yearSelect.value || defaultYear) : defaultYear;
    const leavesList =
      window.MASTER_DATA && Array.isArray(window.MASTER_DATA.leaves)
        ? window.MASTER_DATA.leaves
        : demoLeaves;
    const yearsSet = new Set([defaultYear]);
    (leavesList || []).forEach((l) => {
      const sY = String(l?.startDate || "").slice(0, 4);
      const eY = String(l?.endDate || "").slice(0, 4);
      if (/^\d{4}$/.test(sY)) yearsSet.add(sY);
      if (/^\d{4}$/.test(eY)) yearsSet.add(eY);
    });
    const sortedYears = Array.from(yearsSet).sort((a, b) => Number(b) - Number(a));
    yearSelect.innerHTML = `<option value="all">All Years</option>` + sortedYears.map((y) => `<option value="${y}">${y}</option>`).join("");
    yearSelect.value = sortedYears.includes(prevYear) || prevYear === "all" ? prevYear : defaultYear;
    yearSelect.dataset.initialized = "true";
  }

  if (monthSelect) {
    const prevMonth = monthSelect.dataset.initialized === "true" ? (monthSelect.value || defaultMonth) : defaultMonth;
    const monthNames = [
      ["01", "01 - January"],
      ["02", "02 - February"],
      ["03", "03 - March"],
      ["04", "04 - April"],
      ["05", "05 - May"],
      ["06", "06 - June"],
      ["07", "07 - July"],
      ["08", "08 - August"],
      ["09", "09 - September"],
      ["10", "10 - October"],
      ["11", "11 - November"],
      ["12", "12 - December"],
    ];
    monthSelect.innerHTML = `<option value="all">All Months</option>` + monthNames.map(([val, label]) => `<option value="${val}">${label}</option>`).join("");
    monthSelect.value = (prevMonth === "all" || monthNames.some(([v]) => v === prevMonth)) ? prevMonth : defaultMonth;
    monthSelect.dataset.initialized = "true";
  }
}

function populateHrAllLeavesFilter() {
  populateHrAllLeavesDateFilters();

  const select = document.getElementById("hrAllLeavesEmployeeFilter");
  if (!select) return;
  const currentVal = select.value || "all";
  const allUsers = _getLeavesUsers();

  const defaultOpt = `<option value="all">All Employees</option>`;
  const userOpts = allUsers
    .map((u) => {
      const displayName = u.name || u.id;
      const roleBadge = u.role ? ` (${u.role})` : "";
      return `<option value="${window.escapeHtml(u.id)}">${window.escapeHtml(displayName)}${window.escapeHtml(roleBadge)}</option>`;
    })
    .join("");

  select.innerHTML = defaultOpt + userOpts;
  select.value = currentVal;
}

function initHrAllLeavesControl() {
  populateHrAllLeavesFilter();
  const yearFilter = document.getElementById("hrAllLeavesYearFilter");
  const monthFilter = document.getElementById("hrAllLeavesMonthFilter");
  const empFilter = document.getElementById("hrAllLeavesEmployeeFilter");
  const typeFilter = document.getElementById("hrAllLeavesTypeFilter");
  const statusFilter = document.getElementById("hrAllLeavesStatusFilter");
  const searchInput = document.getElementById("hrAllLeavesSearchInput");
  const showBtn = document.getElementById("btnShowHrLeaves");
  const prevBtn = document.getElementById("hrAllLeavesPrevBtn");
  const nextBtn = document.getElementById("hrAllLeavesNextBtn");

  const onFilterChanged = () => {
    resetHrAllLeavesToPrompt();
  };

  if (yearFilter && !yearFilter.dataset.bound) {
    yearFilter.addEventListener("change", onFilterChanged);
    yearFilter.dataset.bound = "true";
  }

  if (monthFilter && !monthFilter.dataset.bound) {
    monthFilter.addEventListener("change", onFilterChanged);
    monthFilter.dataset.bound = "true";
  }

  if (empFilter && !empFilter.dataset.bound) {
    empFilter.addEventListener("change", onFilterChanged);
    empFilter.dataset.bound = "true";
  }

  if (typeFilter && !typeFilter.dataset.bound) {
    typeFilter.addEventListener("change", onFilterChanged);
    typeFilter.dataset.bound = "true";
  }

  if (statusFilter && !statusFilter.dataset.bound) {
    statusFilter.addEventListener("change", onFilterChanged);
    statusFilter.dataset.bound = "true";
  }

  if (searchInput && !searchInput.dataset.bound) {
    searchInput.addEventListener("input", onFilterChanged);
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        renderHrAllLeaves(true);
      }
    });
    searchInput.dataset.bound = "true";
  }

  if (showBtn && !showBtn.dataset.bound) {
    showBtn.addEventListener("click", () => {
      renderHrAllLeaves(true);
    });
    showBtn.dataset.bound = "true";
  }

  if (prevBtn && !prevBtn.dataset.bound) {
    prevBtn.addEventListener("click", () => {
      if (hrArchiveCurrentPage > 1) {
        hrArchiveCurrentPage -= 1;
        renderHrAllLeaves();
      }
    });
    prevBtn.dataset.bound = "true";
  }

  if (nextBtn && !nextBtn.dataset.bound) {
    nextBtn.addEventListener("click", () => {
      hrArchiveCurrentPage += 1;
      renderHrAllLeaves();
    });
    nextBtn.dataset.bound = "true";
  }
}

function leaveMatchesYearMonth(leave, yearVal, monthVal) {
  if (yearVal === "all" && monthVal === "all") return true;
  const sDate = String(leave?.startDate || "").slice(0, 10);
  const eDate = String(leave?.endDate || sDate).slice(0, 10) || sDate;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sDate) || !/^\d{4}-\d{2}-\d{2}$/.test(eDate)) {
    return false;
  }

  if (yearVal !== "all" && monthVal !== "all") {
    const y = Number(yearVal);
    const m = Number(monthVal);
    const lastDay = String(new Date(y, m, 0).getDate()).padStart(2, "0");
    const periodStart = `${yearVal}-${monthVal}-01`;
    const periodEnd = `${yearVal}-${monthVal}-${lastDay}`;
    return eDate >= periodStart && sDate <= periodEnd;
  }

  if (yearVal !== "all") {
    return eDate >= `${yearVal}-01-01` && sDate <= `${yearVal}-12-31`;
  }

  // yearVal === "all" && monthVal !== "all"
  const startY = Number(sDate.slice(0, 4));
  const endY = Number(eDate.slice(0, 4));
  const mNum = Number(monthVal);
  for (let y = startY; y <= endY; y++) {
    const yStr = String(y);
    const lastDay = String(new Date(y, mNum, 0).getDate()).padStart(2, "0");
    const periodStart = `${yStr}-${monthVal}-01`;
    const periodEnd = `${yStr}-${monthVal}-${lastDay}`;
    if (eDate >= periodStart && sDate <= periodEnd) return true;
  }
  return false;
}

function renderHrAllLeaves(forceShow = false) {
  const lang = getSysLang();
  const role = window.normalizeRole ? window.normalizeRole(currentUser && currentUser.role) : (currentUser && currentUser.role ? currentUser.role : "").toLowerCase();
  if (role !== "hr" && role !== "admin") return;

  populateHrAllLeavesDateFilters();

  if (forceShow === true) {
    hrArchiveShown = true;
    hrArchiveCurrentPage = 1;
  }

  if (!hrArchiveShown) {
    resetHrAllLeavesToPrompt();
    return;
  }

  const tbody = document.getElementById("hrAllLeavesTableBody");
  if (!tbody) return;
  tbody.replaceChildren();

  const sysNow = (typeof window.getSystemDate === "function" ? window.getSystemDate() : new Date()) || new Date();
  const yearVal =
    document.getElementById("hrAllLeavesYearFilter")?.value || String(sysNow.getFullYear());
  const monthVal =
    document.getElementById("hrAllLeavesMonthFilter")?.value || String(sysNow.getMonth() + 1).padStart(2, "0");
  const empVal =
    document.getElementById("hrAllLeavesEmployeeFilter")?.value || "all";
  const typeVal =
    document.getElementById("hrAllLeavesTypeFilter")?.value || "all";
  const statusVal =
    document.getElementById("hrAllLeavesStatusFilter")?.value || "all";
  const searchVal = (
    document.getElementById("hrAllLeavesSearchInput")?.value || ""
  )
    .trim()
    .toLowerCase();

  const leavesList =
    window.MASTER_DATA && Array.isArray(window.MASTER_DATA.leaves)
      ? window.MASTER_DATA.leaves
      : demoLeaves;

  const periodLeaves = leavesList.filter((l) => leaveMatchesYearMonth(l, yearVal, monthVal));

  const totalCount = periodLeaves.length;
  const approvedCount = periodLeaves.filter(
    (l) => l.status === "approved",
  ).length;
  const pendingCount = periodLeaves.filter((l) => String(l.status || "").toLowerCase().startsWith("pending")).length;

  const statTotal = document.getElementById("hrStatTotalRequests");
  const statApproved = document.getElementById("hrStatApprovedRequests");
  const statPending = document.getElementById("hrStatPendingRequests");

  if (statTotal)
    statTotal.textContent = `Total: ${totalCount}`;
  if (statApproved)
    statApproved.textContent = `Approved: ${approvedCount}`;
  if (statPending)
    statPending.textContent = `Pending: ${pendingCount}`;

  const filtered = periodLeaves.filter((l) => {
    if (empVal !== "all" && l.userId !== empVal) return false;
    if (typeVal !== "all" && l.type !== typeVal) return false;
    if (statusVal === "auto_approved") {
      if (!(l.autoApproval && l.autoApproval.autoApproved)) return false;
    } else if (statusVal === "pending") {
      if (!String(l.status || "").toLowerCase().startsWith("pending")) return false;
    } else if (statusVal !== "all" && l.status !== statusVal) {
      return false;
    }

    if (searchVal) {
      const uName = getLeaveApplicantName(l).toLowerCase();
      const uRole = (l.userRole || "").toLowerCase();
      const reason = (l.reason || "").toLowerCase();
      if (
        !uName.includes(searchVal) &&
        !uRole.includes(searchVal) &&
        !reason.includes(searchVal)
      ) {
        return false;
      }
    }
    return true;
  });

  // Sort chronologically from oldest to newest
  filtered.sort((a, b) => {
    const da = String(a?.startDate || a?.createdAt || "");
    const db = String(b?.startDate || b?.createdAt || "");
    const cmp = da.localeCompare(db);
    if (cmp !== 0) return cmp;
    return String(a?.createdAt || a?.id || "").localeCompare(String(b?.createdAt || b?.id || ""));
  });

  const pagWrap = document.getElementById("hrAllLeavesPagination");
  const pageInfo = document.getElementById("hrAllLeavesPageInfo");
  const prevBtn = document.getElementById("hrAllLeavesPrevBtn");
  const nextBtn = document.getElementById("hrAllLeavesNextBtn");

  if (filtered.length === 0) {
    if (pagWrap) pagWrap.classList.add("d-none");
    tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">${leaveTranslations[lang]?.noMatchingRecords || "No matching leave records found."}</td></tr>`;
    return;
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / HR_ARCHIVE_PAGE_SIZE));
  if (hrArchiveCurrentPage > totalPages) hrArchiveCurrentPage = totalPages;
  if (hrArchiveCurrentPage < 1) hrArchiveCurrentPage = 1;

  const startIdx = (hrArchiveCurrentPage - 1) * HR_ARCHIVE_PAGE_SIZE;
  const pageItems = filtered.slice(startIdx, startIdx + HR_ARCHIVE_PAGE_SIZE);

  if (pagWrap) {
    pagWrap.classList.remove("d-none");
    if (pageInfo) {
      pageInfo.textContent = lang === "ar"
        ? `عرض ${startIdx + 1} - ${startIdx + pageItems.length} من ${filtered.length} (صفحة ${hrArchiveCurrentPage} من ${totalPages})`
        : `Showing ${startIdx + 1}-${startIdx + pageItems.length} of ${filtered.length} (Page ${hrArchiveCurrentPage} of ${totalPages})`;
    }
    if (prevBtn) {
      prevBtn.disabled = hrArchiveCurrentPage <= 1;
      const lbl = prevBtn.querySelector("span");
      if (lbl) lbl.textContent = lang === "ar" ? "السابق" : "Previous";
    }
    if (nextBtn) {
      nextBtn.disabled = hrArchiveCurrentPage >= totalPages;
      const lbl = nextBtn.querySelector("span");
      if (lbl) lbl.textContent = lang === "ar" ? "التالي" : "Next";
    }
  }

  pageItems.forEach((l) => {
    try {
      const typeKey = (l.type || "annual") + "Leave";
      const typeLabel = leaveTranslations[lang]?.[typeKey] || (l.type ? l.type.toUpperCase() : "ANNUAL");
      const durationLabel = formatLeaveDurationText(l, lang);
      const roleLabel = formatLeaveUserRole(l.userRole, lang);

      const app = l.approvals || {};
      let stepsHtml = "";

      const dmName = getApproverDisplayName(l, "dm", lang);
      const lmName = getApproverDisplayName(l, "lm", lang);
      const buName = getApproverDisplayName(l, "bu", lang);
      const hrName = getApproverDisplayName(l, "hr", lang);

      if (app.dm && app.dm.status) {
        stepsHtml += `
          <div>
            <span class="approval-step-tag ${window.escapeHtml(app.dm.status)}">
              ${window.escapeHtml(dmName)}: ${window.escapeHtml((app.dm.status || "").toUpperCase())} ${app.dm.updatedAt ? `(${window.escapeHtml(app.dm.updatedAt)})` : ""}
            </span>
          </div>
        `;
      }

      if (app.lm && app.lm.status) {
        stepsHtml += `
          <div>
            <span class="approval-step-tag ${window.escapeHtml(app.lm.status)}">
              ${window.escapeHtml(lmName)}: ${window.escapeHtml((app.lm.status || "").toUpperCase())} ${app.lm.updatedAt ? `(${window.escapeHtml(app.lm.updatedAt)})` : ""}
            </span>
          </div>
        `;
      }

      if (app.bu && app.bu.status) {
        stepsHtml += `
          <div>
            <span class="approval-step-tag ${window.escapeHtml(app.bu.status)}">
              ${window.escapeHtml(buName)}: ${window.escapeHtml((app.bu.status || "").toUpperCase())} ${app.bu.updatedAt ? `(${window.escapeHtml(app.bu.updatedAt)})` : ""}
            </span>
          </div>
        `;
      }

      if (app.hr && app.hr.status) {
        stepsHtml += `
          <div>
            <span class="approval-step-tag ${window.escapeHtml(app.hr.status)}">
              ${window.escapeHtml(hrName)}: ${window.escapeHtml((app.hr.status || "").toUpperCase())} ${app.hr.updatedAt ? `(${window.escapeHtml(app.hr.updatedAt)})` : ""}
            </span>
          </div>
        `;
      }

      if (app.gm && app.gm.status) {
        stepsHtml += `
          <div>
            <span class="approval-step-tag ${window.escapeHtml(app.gm.status)}">
              General Manager: ${window.escapeHtml((app.gm.status || "").toUpperCase())} ${app.gm.updatedAt ? `(${window.escapeHtml(app.gm.updatedAt)})` : ""}
            </span>
          </div>
        `;
      }

      if (app.admin && app.admin.status) {
        stepsHtml += `
          <div>
            <span class="approval-step-tag ${window.escapeHtml(app.admin.status)}">
              Admin: ${window.escapeHtml((app.admin.status || "").toUpperCase())} ${app.admin.updatedAt ? `(${window.escapeHtml(app.admin.updatedAt)})` : ""}
            </span>
          </div>
        `;
      }

      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>
          <div class="d-flex align-items-center">
            <div class="bg-primary text-white rounded-circle d-flex align-items-center justify-content-center me-2 rep-avatar-sm">
              ${window.escapeHtml((getLeaveApplicantName(l) || "U").charAt(0).toUpperCase())}
            </div>
            <div>
              <div class="fw-bold leave-item-title">${window.escapeHtml(getLeaveApplicantName(l))}</div>
              <small class="text-muted">${window.escapeHtml(roleLabel)}</small>
            </div>
          </div>
        </td>
        <td>
          <strong class="leave-item-title">${window.escapeHtml(typeLabel)}</strong>
        </td>
        <td>
          <div class="d-flex flex-column align-items-start gap-1">
            ${formatLeaveDateDisplay(l.startDate, l.endDate, lang)}
            <span class="badge duration-badge mt-1">${window.escapeHtml(durationLabel)}</span>
          </div>
        </td>
        <td>
          ${_renderLeaveAttachmentHtml(l)}
        </td>
        <td>
          <div class="approval-steps-flow">
            ${stepsHtml}
          </div>
        </td>
        <td>
          ${window.renderStatusBadge ? window.renderStatusBadge(l.status) : `<span class="badge status-badge ${l.status === "approved" ? "bg-success" : l.status === "rejected" ? "bg-danger" : "bg-warning text-dark"}">${(l.status || "").toUpperCase()}</span>`}
          ${
            l.autoApproval && l.autoApproval.autoApproved
              ? `<div class="mt-1"><span class="badge bg-info text-dark" title="${window.escapeHtml(`${l.autoApproval.reason || "self_approval_bypass"}${l.autoApproval.decidedAt ? ` (${l.autoApproval.decidedAt})` : ""}`)}">AUTO-APPROVED</span></div>`
              : ""
          }
          ${
            l.status === "rejected" && l.rejectionReason
              ? `<div class="mt-1 small text-danger rejection-reason-box" title="${window.escapeHtml(l.rejectionReason)}">
                   <i class="fas fa-comment-dots me-1"></i><strong>Reason:</strong> ${window.escapeHtml(l.rejectionReason)}
                 </div>`
              : ""
          }
        </td>
      `;
      tbody.appendChild(tr);
    } catch (rowErr) {
      console.error("Error rendering leave row in HR archive:", rowErr, l);
    }
  });
}

function removeDeclaredHoliday(idx) {
  leavesApp.removeDeclaredHoliday(idx);
}

function handleDeclareHoliday(e) {
  leavesApp.handleDeclareHoliday(e);
}

function onHrEmployeeSelected() {
  leavesApp.onHrEmployeeSelected();
}

function handleSaveEmployeeBalance(e) {
  leavesApp.handleSaveEmployeeBalance(e);
}

function populateHrEmployeeSelect() {
  const select = document.getElementById("hrEmployeeSelect");
  if (!select) return;

  const prevVal = select.value;

  const users = _getLeavesUsers();

  select.innerHTML = `<option value="">Choose an employee...</option>`;

  const roleNameMap = {
    medical_rep: "Medical Rep",
    rep: "Medical Rep",
    district_manager: "District Manager (DM)",
    dm: "District Manager (DM)",
    line_manager: "Line Manager (LM)",
    lm: "Line Manager (LM)",
    business_unit: "Business Unit Head (BU)",
    bu: "Business Unit Head (BU)",
    hr: "HR",
    admin: "Admin",
  };

  users.forEach((u) => {
    const opt = document.createElement("option");
    opt.value = u.id;
    const name = u.name;
    const code = u.employeeCode || u.code || u.id;
    const roleTitle = roleNameMap[u.role] || u.role;
    opt.textContent = `${name} (${code}) - ${roleTitle}`;
    select.appendChild(opt);
  });

  if (prevVal && users.some((u) => u.id === prevVal)) {
    select.value = prevVal;
    if (typeof leavesApp.onHrEmployeeSelected === "function") {
      leavesApp.onHrEmployeeSelected();
    }
  } else {
    const annualInput = document.getElementById("hrAnnualDays");
    const casualInput = document.getElementById("hrCasualDays");
    const sickInput = document.getElementById("hrSickDays");
    const summaryEl = document.getElementById("hrEmployeeUsageSummary");
    if (annualInput) annualInput.value = 21;
    if (casualInput) casualInput.value = 6;
    if (sickInput) sickInput.value = 7;
    if (summaryEl) summaryEl.classList.add("d-none");
  }
}

function initHrBalanceControl() {
  populateHrEmployeeSelect();
}

Object.assign(leavesApp, {
  getApproverDisplayName(leave, level, lang) {
    return resolveApproverDisplayName(leave, level, lang);
  },

  handleDecisionStep(leaveId, decision, rejectionReason = "") {
    try {
      const allCurrentLeaves = (window.store && window.store.leaves ? window.store.leaves.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.leaves) || demoLeaves;
      const leave = allCurrentLeaves.find((l) => l.id === leaveId) || demoLeaves.find((l) => l.id === leaveId);
      if (!leave) return;

      if (leave.status === "approved" || leave.status === "rejected") {
        if (typeof showToast === "function") {
          showToast(`This leave request has already been ${leave.status}.`, "info");
        }
        return;
      }

      currentUser = (window.checkAuth && window.checkAuth()) || currentUser;
      const rawRole = (currentUser.role || "medical_rep").toLowerCase();
      const wf = window.WorkflowEngine;
      const isDM = wf ? wf.userMatchesTier(currentUser, "dm") : (rawRole === "district_manager" || rawRole === "dm");
      const isLM = wf ? wf.userMatchesTier(currentUser, "lm") : (rawRole === "line_manager" || rawRole === "lm");
      const isBU = wf ? wf.userMatchesTier(currentUser, "bu") : (rawRole === "business_unit" || rawRole === "bu");
      const isGM = (rawRole === "general_manager" || rawRole === "gm");
      const isHR = wf ? wf.userMatchesTier(currentUser, "hr") : (rawRole === "hr");
      const isAdmin = (wf ? wf.getUserBaseRole(currentUser) : rawRole) === "admin";

      // Strict self-approval prevention: no user may approve their own leave request
      if (leave.userId === currentUser.id) {
        if (typeof showToast === "function") {
          showToast("Self-approval is strictly forbidden. Another authorized approver or HR must process your request.", "error");
        }
        return;
      }

      if (isGM) {
        if (typeof showToast === "function") showToast("Access Denied: General Manager has view-only oversight and cannot approve or reject leaves.", "error");
        return;
      }

      if (!isDM && !isLM && !isBU && !isHR && !isAdmin) {
        if (typeof showToast === "function") showToast("Access Denied: Approvers only.", "error");
        return;
      }

      if (!isHR && !isAdmin) {
        let canApproveHierarchy = typeof window.canApproveFor === "function" && window.canApproveFor(leave.userId);
        if (!canApproveHierarchy) {
          const _allUsers = (window.store && window.store.users ? window.store.users.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];
          const _applicant = _allUsers.find((u) => u && u.id === leave.userId);
          if (_applicant && (_applicant.managerId === currentUser.id || _applicant.dmId === currentUser.id || _applicant.districtManagerId === currentUser.id)) {
            canApproveHierarchy = true;
          }
        }
        if (!canApproveHierarchy) {
          if (typeof showToast === "function") showToast("Access Denied: You can only approve requests within your reporting hierarchy.", "error");
          return;
        }
      }

      const _leavesNow = (window.getSystemDate && window.getSystemDate()) || new Date();
      const _leavesTodayStr = (window.getSystemTodayStr && window.getSystemTodayStr()) ||
        `${_leavesNow.getFullYear()}-${String(_leavesNow.getMonth() + 1).padStart(2, "0")}-${String(_leavesNow.getDate()).padStart(2, "0")}`;
      const timestampStr = `${_leavesTodayStr} ${_leavesNow.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;

      // Safe initialization: ensure approvals object exists
      if (!leave.approvals) {
        leave.approvals = {
          hr: { status: "pending", approverName: null, updatedAt: null },
        };
      }

      // Validate sequential approval step dependencies strictly
      const dmDone = !leave.approvals.dm || leave.approvals.dm.status === "approved" || leave.approvals.dm.status === "skipped";
      const lmDone = !leave.approvals.lm || leave.approvals.lm.status === "approved" || leave.approvals.lm.status === "skipped";
      const buDone = !leave.approvals.bu || leave.approvals.bu.status === "approved" || leave.approvals.bu.status === "skipped";
      const gmDone = !leave.approvals.gm || leave.approvals.gm.status === "approved" || leave.approvals.gm.status === "skipped";
      const adminDone = !leave.approvals.admin || leave.approvals.admin.status === "approved" || leave.approvals.admin.status === "skipped";

      if (!isAdmin) {
        const hasPendingStage =
          (isDM && leave.approvals.dm && leave.approvals.dm.status === "pending") ||
          (isLM && leave.approvals.lm && leave.approvals.lm.status === "pending" && dmDone) ||
          (isBU && leave.approvals.bu && leave.approvals.bu.status === "pending" && dmDone && lmDone) ||
          (isHR && leave.approvals.hr && leave.approvals.hr.status === "pending" && dmDone && lmDone && buDone && gmDone && adminDone);
        if (!hasPendingStage) {
          if (typeof showToast === "function") showToast("Action not permitted at the current approval stage.", "warning");
          return;
        }
      } else if (decision === "approved") {
        // Admin approving HR stage must wait for earlier steps unless acting on admin/gm stage
        if (!(leave.approvals.admin && leave.approvals.admin.status === "pending") &&
            !(leave.approvals.gm && leave.approvals.gm.status === "pending") &&
            leave.approvals.hr && leave.approvals.hr.status === "pending") {
          if (!dmDone || !lmDone || !buDone || !gmDone || !adminDone) {
            if (typeof showToast === "function") showToast("Cannot grant final approval: Previous managerial steps are still pending.", "warning");
            return;
          }
        }
      }

      const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";

      if (decision === "rejected") {
        leave.status = "rejected";
        leave.rejectionReason = rejectionReason || null;
        leave.rejectedBy = currentUser.name;
        leave.rejectedById = currentUser.id;
        leave.rejectedAt = timestampStr;

        if (isDM && leave.approvals.dm && leave.approvals.dm.status === "pending") {
          leave.approvals.dm.status = "rejected";
          leave.approvals.dm.approverId = currentUser.id;
          leave.approvals.dm.approverName = currentUser.name;
          leave.approvals.dm.updatedAt = timestampStr;
          leave.approvals.dm.rejectionReason = rejectionReason || null;
        } else if (isLM && leave.approvals.lm && leave.approvals.lm.status === "pending") {
          leave.approvals.lm.status = "rejected";
          leave.approvals.lm.approverId = currentUser.id;
          leave.approvals.lm.approverName = currentUser.name;
          leave.approvals.lm.updatedAt = timestampStr;
          leave.approvals.lm.rejectionReason = rejectionReason || null;
        } else if (isBU && leave.approvals.bu && leave.approvals.bu.status === "pending") {
          leave.approvals.bu.status = "rejected";
          leave.approvals.bu.approverId = currentUser.id;
          leave.approvals.bu.approverName = currentUser.name;
          leave.approvals.bu.updatedAt = timestampStr;
          leave.approvals.bu.rejectionReason = rejectionReason || null;
        } else if (isAdmin && leave.approvals.admin && leave.approvals.admin.status === "pending") {
          leave.approvals.admin.status = "rejected";
          leave.approvals.admin.approverId = currentUser.id;
          leave.approvals.admin.approverName = currentUser.name;
          leave.approvals.admin.updatedAt = timestampStr;
          leave.approvals.admin.rejectionReason = rejectionReason || null;
        } else if (isAdmin && leave.approvals.gm && leave.approvals.gm.status === "pending") {
          leave.approvals.gm.status = "rejected";
          leave.approvals.gm.approverId = currentUser.id;
          leave.approvals.gm.approverName = currentUser.name;
          leave.approvals.gm.updatedAt = timestampStr;
          leave.approvals.gm.rejectionReason = rejectionReason || null;
        } else if ((isHR || isAdmin) && leave.approvals.hr && leave.approvals.hr.status === "pending") {
          leave.approvals.hr.status = "rejected";
          leave.approvals.hr.approverId = currentUser.id;
          leave.approvals.hr.approverName = currentUser.name;
          leave.approvals.hr.updatedAt = timestampStr;
          leave.approvals.hr.rejectionReason = rejectionReason || null;
        }

        if (typeof window.addWorkflowNotification === "function") {
          window.addWorkflowNotification({
            userId: leave.userId,
            type: "leave_rejection",
            title: "Leave Request Rejected",
            message: rejectionReason
              ? `Your leave request (${leave.type}) was rejected by (${currentUser.name}) with note: ${rejectionReason}`
              : `Your leave request (${leave.type}) was rejected by (${currentUser.name}).`,
            note: rejectionReason || null,
            link: "leaves.html",
            icon: "🏖️",
            badgeClass: "bg-danger",
            actorName: currentUser.name,
            action: "rejected",
          });
        }

        const rejMsg = rejectionReason
          ? `Leave request rejected with note: "${rejectionReason}"`
          : "Leave request rejected.";
        if (typeof showToast === "function") showToast(rejMsg, "warning");
        else if (typeof window.showToast === "function")
          window.showToast(rejMsg, "warning");
      } else {
        if (isDM && leave.approvals.dm && leave.approvals.dm.status === "pending") {
          leave.approvals.dm.status = "approved";
          leave.approvals.dm.approverId = currentUser.id;
          leave.approvals.dm.approverName = currentUser.name;
          leave.approvals.dm.updatedAt = timestampStr;

          const lvsWf = (window.WorkflowEngine && typeof window.WorkflowEngine.getWorkflows === "function" && window.WorkflowEngine.getWorkflows().leaves)
            || (window.store && window.store.companySettings && typeof window.store.companySettings.get === "function" && (window.store.companySettings.get().approvalWorkflows || {}).leaves)
            || { requireLm: true, requireBu: false };
          const hasPendingLm = Boolean(leave.approvals.lm && leave.approvals.lm.status === "pending");
          const requireLm = lvsWf && lvsWf.requireLm !== false && hasPendingLm;
          const nextIsBu = !requireLm && Boolean(leave.approvals.bu && leave.approvals.bu.status === "pending");

          if (!requireLm && leave.approvals.lm && leave.approvals.lm.status === "pending") {
            leave.approvals.lm.status = "skipped";
            leave.approvals.lm.approverName = "Skipped (Workflow Config)";
            leave.approvals.lm.updatedAt = timestampStr;
          }

          if (typeof window.addWorkflowNotification === "function") {
            window.addWorkflowNotification({
              userId: leave.userId,
              type: "leave_approval",
              title: "Leave Approved by DM",
              message: requireLm
                ? `District Manager (${currentUser.name}) approved your leave request and forwarded to LM.`
                : nextIsBu
                  ? `District Manager (${currentUser.name}) approved your leave request and forwarded to BU.`
                  : `District Manager (${currentUser.name}) approved your leave request and forwarded directly to HR.`,
              link: "leaves.html",
              icon: "🏖️",
              badgeClass: "bg-info",
              actorName: currentUser.name,
              action: "approved",
            });
            const allUsers = _getLeavesUsers();
            const normRole = (r) => typeof window.normalizeRole === "function" ? window.normalizeRole(r) : String(r || "").toLowerCase();
            if (requireLm) {
              const lmUser = allUsers.find((u) => u.id === currentUser.managerId && _isActiveLeaveUser(u)) || null;
              if (lmUser && lmUser.id !== currentUser.id) {
                window.addWorkflowNotification({
                  userId: lmUser.id,
                  type: "leave_request",
                  title: "Leave Pending LM Approval",
                  message: `${leave.userName} (${leave.days}d ${leave.type}) was approved by ${currentUser.name} and awaits your review.`,
                  link: "leaves.html",
                  icon: "📋",
                  badgeClass: "bg-warning",
                  actorName: currentUser.name,
                  action: "forwarded",
                });
              }
            } else if (nextIsBu) {
              const applicantObj = allUsers.find((u) => u && u.id === leave.userId);
              const appLines = _leaveUserLineIds(applicantObj);
              const buUsers = allUsers.filter((u) => normRole(u.role) === "business_unit" && _isActiveLeaveUser(u) && u.id !== currentUser.id && (appLines.length === 0 || _leaveUserLineIds(u).some((lid) => appLines.includes(lid))));
              buUsers.forEach((buUser) => {
                window.addWorkflowNotification({
                  userId: buUser.id,
                  type: "leave_request",
                  title: "Leave Pending BU Approval",
                  message: `${leave.userName} (${leave.days}d ${leave.type}) was approved by ${currentUser.name} and awaits BU review.`,
                  link: "leaves.html",
                  icon: "📋",
                  badgeClass: "bg-warning",
                  actorName: currentUser.name,
                  action: "forwarded",
                });
              });
            } else {
              allUsers.filter((u) => normRole(u.role) === "hr" && _isActiveLeaveUser(u) && u.id !== currentUser.id).forEach((hrUser) => {
                window.addWorkflowNotification({
                  userId: hrUser.id,
                  type: "leave_request",
                  title: "Leave Pending HR Approval",
                  message: `${leave.userName} (${leave.days}d ${leave.type}) was approved by ${currentUser.name} and awaits HR review.`,
                  link: "leaves.html",
                  icon: "📋",
                  badgeClass: "bg-warning",
                  actorName: currentUser.name,
                  action: "forwarded",
                });
              });
            }
          }

          const msg = requireLm
            ? "Approved by District Manager. Forwarded to Line Manager."
            : nextIsBu
              ? "Approved by District Manager. Forwarded to Business Unit Head."
              : "Approved by District Manager. Forwarded directly to HR.";
          if (typeof showToast === "function") showToast(msg, "success");
          else if (typeof window.showToast === "function")
            window.showToast(msg, "success");
        } else if (isLM && leave.approvals.lm && leave.approvals.lm.status === "pending") {
          leave.approvals.lm.status = "approved";
          leave.approvals.lm.approverId = currentUser.id;
          leave.approvals.lm.approverName = currentUser.name;
          leave.approvals.lm.updatedAt = timestampStr;

          const lvsWf = (window.WorkflowEngine && typeof window.WorkflowEngine.getWorkflows === "function")
            ? window.WorkflowEngine.getWorkflows().leaves
            : { requireBu: false };
          const requireBu = lvsWf && !!lvsWf.requireBu;

          if (requireBu && !leave.approvals.bu) {
            leave.approvals.bu = { status: "pending", approverName: null, updatedAt: null };
          }

          if (typeof window.addWorkflowNotification === "function") {
            window.addWorkflowNotification({
              userId: leave.userId,
              type: "leave_approval",
              title: "Leave Approved by LM",
              message: requireBu
                ? `Line Manager (${currentUser.name}) approved your leave request and forwarded to BU.`
                : `Line Manager (${currentUser.name}) approved your leave request and forwarded to HR.`,
              link: "leaves.html",
              icon: "🏖️",
              badgeClass: "bg-info",
              actorName: currentUser.name,
              action: "approved",
            });
            const allUsers = (window.store && window.store.users && typeof window.store.users.getAll === "function")
              ? window.store.users.getAll()
              : (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.users) ? window.MASTER_DATA.users : []);
            const normRole = (r) => typeof window.normalizeRole === "function" ? window.normalizeRole(r) : String(r || "").toLowerCase();
            const targetRole = requireBu ? "business_unit" : "hr";
            const targetTitle = requireBu ? "Leave Pending BU Approval" : "Leave Pending HR Approval";
            const applicantObj = allUsers.find((u) => u && u.id === leave.userId);
            const appLines = _leaveUserLineIds(applicantObj);
            const nextRecipients = requireBu
              ? (currentUser.managerId
                  ? allUsers.filter((u) => u.id === currentUser.managerId && _isActiveLeaveUser(u) && u.id !== currentUser.id)
                  : allUsers.filter((u) => normRole(u.role) === "business_unit" && _isActiveLeaveUser(u) && u.id !== currentUser.id && (appLines.length === 0 || _leaveUserLineIds(u).some((l) => appLines.includes(l)))))
              : allUsers.filter((u) => normRole(u.role) === "hr" && _isActiveLeaveUser(u) && u.id !== currentUser.id);
            nextRecipients.forEach((nextUser) => {
              window.addWorkflowNotification({
                userId: nextUser.id,
                type: "leave_request",
                title: targetTitle,
                message: `${leave.userName} (${leave.days}d ${leave.type}) was approved by ${currentUser.name} and awaits your review.`,
                link: "leaves.html",
                icon: "📋",
                badgeClass: "bg-warning",
                actorName: currentUser.name,
                action: "forwarded",
              });
            });
          }

          const msg = requireBu
            ? "Approved by Line Manager. Forwarded to Business Unit Head."
            : "Approved by Line Manager. Forwarded to HR.";
          if (typeof showToast === "function") showToast(msg, "success");
          else if (typeof window.showToast === "function")
            window.showToast(msg, "success");
        } else if (isBU && leave.approvals.bu && leave.approvals.bu.status === "pending") {
          leave.approvals.bu.status = "approved";
          leave.approvals.bu.approverId = currentUser.id;
          leave.approvals.bu.approverName = currentUser.name;
          leave.approvals.bu.updatedAt = timestampStr;

          if (typeof window.addWorkflowNotification === "function") {
            window.addWorkflowNotification({
              userId: leave.userId,
              type: "leave_approval",
              title: "Leave Approved by BU",
              message: `Business Unit Head (${currentUser.name}) approved your leave request and forwarded to HR.`,
              link: "leaves.html",
              icon: "🏖️",
              badgeClass: "bg-info",
              actorName: currentUser.name,
              action: "approved",
            });
            const allUsers = (window.store && window.store.users && typeof window.store.users.getAll === "function")
              ? window.store.users.getAll()
              : (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.users) ? window.MASTER_DATA.users : []);
            const normRole = (r) => typeof window.normalizeRole === "function" ? window.normalizeRole(r) : String(r || "").toLowerCase();
            allUsers.filter((u) => normRole(u.role) === "hr" && _isActiveLeaveUser(u) && u.id !== currentUser.id).forEach((hrUser) => {
              window.addWorkflowNotification({
                userId: hrUser.id,
                type: "leave_request",
                title: "Leave Pending HR Approval",
                message: `${leave.userName} (${leave.days}d ${leave.type}) was approved by ${currentUser.name} and awaits HR review.`,
                link: "leaves.html",
                icon: "📋",
                badgeClass: "bg-warning",
                actorName: currentUser.name,
                action: "forwarded",
              });
            });
          }

          const msg = "Approved by Business Unit Head. Forwarded to HR.";
          if (typeof showToast === "function") showToast(msg, "success");
          else if (typeof window.showToast === "function")
            window.showToast(msg, "success");
        } else if (isAdmin && leave.approvals.gm && leave.approvals.gm.status === "pending") {
          leave.approvals.gm.status = "approved";
          leave.approvals.gm.approverId = currentUser.id;
          leave.approvals.gm.approverName = currentUser.name;
          leave.approvals.gm.updatedAt = timestampStr;

          if (!leave.approvals.hr) {
            leave.status = "approved";
          }

          if (typeof window.addWorkflowNotification === "function") {
            window.addWorkflowNotification({
              userId: leave.userId,
              type: "leave_approval",
              title: "Leave Approved by Admin",
              message: leave.approvals.hr
                ? `System Administrator (${currentUser.name}) approved your leave request and forwarded to HR.`
                : `System Administrator (${currentUser.name}) granted final approval for your leave request.`,
              link: "leaves.html",
              icon: "🏖️",
              badgeClass: "bg-success",
              actorName: currentUser.name,
              action: "approved",
            });
          }

          const msg = leave.approvals.hr
            ? "Approved by Admin. Forwarded to HR."
            : "Final approval granted by Admin.";
          if (typeof showToast === "function") showToast(msg, "success");
          else if (typeof window.showToast === "function")
            window.showToast(msg, "success");
        } else if (isAdmin && leave.approvals.admin && leave.approvals.admin.status === "pending") {
          leave.approvals.admin.status = "approved";
          leave.approvals.admin.approverId = currentUser.id;
          leave.approvals.admin.approverName = currentUser.name;
          leave.approvals.admin.updatedAt = timestampStr;
          const hrPending = leave.approvals.hr && leave.approvals.hr.status === "pending";
          if (!hrPending) {
            leave.status = "approved";
          }

          if (typeof window.addWorkflowNotification === "function") {
            window.addWorkflowNotification({
              userId: leave.userId,
              type: "leave_approval",
              title: "Leave Approved by Admin",
              message: hrPending
                ? `System Administrator (${currentUser.name}) approved your leave request and forwarded to HR.`
                : `System Administrator (${currentUser.name}) granted final approval for your leave request.`,
              link: "leaves.html",
              icon: "🏖️",
              badgeClass: "bg-success",
              actorName: currentUser.name,
              action: "approved",
            });
            if (hrPending) {
              const allUsers = _getLeavesUsers();
              const normRole = (r) => typeof window.normalizeRole === "function" ? window.normalizeRole(r) : String(r || "").toLowerCase();
              allUsers.filter((u) => normRole(u.role) === "hr" && _isActiveLeaveUser(u) && u.id !== currentUser.id).forEach((hrUser) => {
                window.addWorkflowNotification({
                  userId: hrUser.id,
                  type: "leave_request",
                  title: "Leave Pending HR Approval",
                  message: `${leave.userName} (${leave.days}d ${leave.type}) was approved by ${currentUser.name} and awaits HR review.`,
                  link: "leaves.html",
                  icon: "📋",
                  badgeClass: "bg-warning",
                  actorName: currentUser.name,
                  action: "forwarded",
                });
              });
            }
          }

          if (typeof showToast === "function") {
            showToast(hrPending ? "Approved by Admin. Forwarded to HR." : "Final approval granted by Admin.", "success");
          }
        } else if ((isHR && leave.approvals.hr && leave.approvals.hr.status === "pending") || (isAdmin && leave.approvals.hr && leave.approvals.hr.status === "pending")) {
          if (leave.approvals.hr) {
            leave.approvals.hr.status = "approved";
            leave.approvals.hr.approverId = currentUser.id;
            leave.approvals.hr.approverName = currentUser.name;
            leave.approvals.hr.updatedAt = timestampStr;
          }
          leave.status = "approved";

          if (typeof window.addWorkflowNotification === "function") {
            window.addWorkflowNotification({
              userId: leave.userId,
              type: "leave_approval",
              title: "Leave Request Approved",
              message: `HR Department approved your ${leave.type || "leave"} request.`,
              link: "leaves.html",
              icon: "🏖️",
              badgeClass: "bg-success",
              actorName: "HR",
              action: "approved",
            });
          }

          const msg = "Final approval granted by HR. Deducted from leave balance.";
          if (typeof showToast === "function") showToast(msg, "success");
          else if (typeof window.showToast === "function")
            window.showToast(msg, "success");
        }
      }

      if (window.store && window.store.leaves && typeof window.store.leaves.save === "function") {
        window.store.leaves.save(leave);
        demoLeaves = window.store.leaves.getAll();
      }
      if (window.MASTER_DATA) {
        window.MASTER_DATA.leaves = demoLeaves;
        if (typeof window.saveDataToStorage === "function")
          window.saveDataToStorage();
      }

      if (typeof calculateBalances === "function") calculateBalances();
      if (typeof renderPendingApprovals === "function")
        renderPendingApprovals();
      if (typeof renderHistory === "function") renderHistory();
      if (typeof renderHrAllLeaves === "function") renderHrAllLeaves();
      if (typeof window.renderTopbar === "function") window.renderTopbar();
    } catch (err) {
      console.error("Error in handleDecisionStep:", err);
    }
  },

  removeDeclaredHoliday(idx) {
    const user = (window.checkAuth && window.checkAuth()) || currentUser;
    const role = window.normalizeRole ? window.normalizeRole(user?.role) : (user?.role || "").toLowerCase();
    if (role !== "hr" && role !== "admin") {
      if (typeof showToast === "function") showToast("Access Denied: HR and Admin only.", "error");
      return;
    }
    if (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.publicHolidays)) {
      if (!Number.isInteger(idx) || idx < 0 || idx >= window.MASTER_DATA.publicHolidays.length) return;
      const removed = window.MASTER_DATA.publicHolidays.splice(idx, 1);
      if (window.saveDataToStorage) window.saveDataToStorage();
      try { localStorage.setItem("pharma_public_holidays", JSON.stringify(window.MASTER_DATA.publicHolidays)); } catch (err) {}
      if (typeof showToast === "function") {
        showToast(`Holiday "${removed[0]?.title || ""}" removed.`, "info");
      }
      renderDeclaredHolidaysList();
    }
  },

  handleDeclareHoliday(e) {
    if (e) e.preventDefault();
    const user = (window.checkAuth && window.checkAuth()) || currentUser;
    const role = window.normalizeRole ? window.normalizeRole(user?.role) : (user?.role || "").toLowerCase();
    if (role !== "hr" && role !== "admin") {
      if (typeof showToast === "function") showToast("Access Denied: HR and Admin only.", "error");
      return;
    }
    const dateVal = document.getElementById("holidayDate").value;
    const nameVal = document.getElementById("holidayName").value.trim();
    const durationVal =
      document.querySelector('input[name="hrHolidayDuration"]:checked')
        ?.value || "full";

    if (!dateVal || !nameVal) {
      return showToast("Please enter both holiday date and title.", "warning");
    }

    if (!window.MASTER_DATA) window.MASTER_DATA = {};
    if (!window.MASTER_DATA.publicHolidays) window.MASTER_DATA.publicHolidays = [];

    const existing = window.MASTER_DATA.publicHolidays.find(
      (h) => h.date === dateVal,
    );
    if (existing) {
      existing.title = nameVal;
      existing.duration = durationVal;
    } else {
      window.MASTER_DATA.publicHolidays.push({
        date: dateVal,
        title: nameVal,
        duration: durationVal,
      });
    }

    if (window.saveDataToStorage) window.saveDataToStorage();
    try { localStorage.setItem("pharma_public_holidays", JSON.stringify(window.MASTER_DATA.publicHolidays)); } catch (err) {}
    const durationLabel = durationVal === "half" ? "Half Day" : "Full Day";
    showToast(
      `Official Public Holiday "${nameVal}" (${durationLabel}) declared! Visible in company calendar.`,
      "success",
    );
    if (e && e.target && typeof e.target.reset === "function") e.target.reset();
    const fullRadio = document.querySelector(
      'input[name="hrHolidayDuration"][value="full"]',
    );
    if (fullRadio) fullRadio.checked = true;
    renderDeclaredHolidaysList();
  },

  onHrEmployeeSelected() {
    const select = document.getElementById("hrEmployeeSelect");
    if (!select) return;
    const userId = select.value;
    const users =
      window.MASTER_DATA && Array.isArray(window.MASTER_DATA.users)
        ? window.MASTER_DATA.users
        : [];
    const user = users.find((u) => u.id === userId);

    const annualInput = document.getElementById("hrAnnualDays");
    const casualInput = document.getElementById("hrCasualDays");
    const sickInput = document.getElementById("hrSickDays");
    const summaryEl = document.getElementById("hrEmployeeUsageSummary");

    if (!user) {
      if (summaryEl) summaryEl.classList.add("d-none");
      return;
    }

    const bal = user.leaveBalance || {
      annual: 21,
      casual: 6,
      emergency: 6,
      sick: 7,
    };
    const annualTotal = bal.annual !== undefined ? Number(bal.annual) : 21;
    const casualTotal =
      bal.emergency !== undefined
        ? Number(bal.emergency)
        : bal.casual !== undefined
          ? Number(bal.casual)
          : 6;
    const sickTotal = bal.sick !== undefined ? Number(bal.sick) : 7;

    if (annualInput) annualInput.value = annualTotal;
    if (casualInput) casualInput.value = casualTotal;
    if (sickInput) sickInput.value = sickTotal;

    const todayStr = getSysToday();
    const rollover = getEmployeeLeaveRollover(user.id);
    const isWithinGrace = rollover.isValid;
    const effectiveAnnual = isWithinGrace ? (annualTotal + rollover.initialCarriedOver) : annualTotal;

    const leavesList =
      (window.store && window.store.leaves
        ? window.store.leaves.getAll()
        : (window.MASTER_DATA && window.MASTER_DATA.leaves)) || demoLeaves;
    const currentYearStr = String(((window.getSystemDate && window.getSystemDate()) || new Date()).getFullYear());
    let used = { annual: 0, casual: 0, sick: 0 };
    leavesList.forEach((l) => {
      if (l.userId === user.id && String(l.status || "").toLowerCase() === "approved") {
        // A leave that straddles New Year is charged to each year for its own days
        const daysThisYear = leaveDaysInYear(l, currentYearStr);
        const d = daysThisYear === null ? (parseFloat(l.days) || 1) : daysThisYear;
        if (!d) return;
        if (l.type === "annual") used.annual += d;
        else if (l.type === "casual" || l.type === "emergency") used.casual += d;
        else if (l.type === "sick") used.sick += d;
      }
    });

    if (!isWithinGrace && rollover.initialCarriedOver > 0) {
      used.annual = rollover.consumedFromNewAnnual;
    }

    if (summaryEl) {
      const remAnnual = Math.max(0, effectiveAnnual - used.annual);
      const remCasual = Math.max(0, casualTotal - used.casual);
      const remSick = Math.max(0, sickTotal - used.sick);
      const safeUserName = window.escapeHtml(user.name);

      const rolloverBadge = rollover.isValid
        ? `<span class="badge bg-success-subtle text-success border">+${rollover.carriedOver} Rollover</span>`
        : "";

      summaryEl.classList.remove("d-none");
      summaryEl.innerHTML = `
        <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
          <span class="fw-bold text-dark">Leave Usage Snapshot for (${safeUserName}):</span>
          <div class="d-flex gap-2 flex-wrap align-items-center">
            <span class="badge bg-primary-subtle text-primary border">Annual: ${used.annual} Used / ${remAnnual} Left of ${effectiveAnnual} ${rolloverBadge}</span>
            <span class="badge bg-warning-subtle text-warning-emphasis border">Casual: ${used.casual} Used / ${remCasual} Left of ${casualTotal}</span>
            <span class="badge bg-info-subtle text-info-emphasis border">Sick: ${used.sick} Used / ${remSick} Left of ${sickTotal}</span>
          </div>
        </div>`;
    }
  },

  handleSaveEmployeeBalance(e) {
    if (e) e.preventDefault();
    const user = (window.checkAuth && window.checkAuth()) || currentUser;
    const role = window.normalizeRole ? window.normalizeRole(user?.role) : (user?.role || "").toLowerCase();
    if (role !== "hr" && role !== "admin") {
      if (typeof showToast === "function") showToast("Access Denied: HR and Admin only.", "error");
      return;
    }
    const select = document.getElementById("hrEmployeeSelect");
    if (!select || !select.value) {
      return showToast(
        "Please select an employee first.",
        "warning",
      );
    }

    const userId = select.value;
    const annual = Math.max(
      0,
      parseInt(document.getElementById("hrAnnualDays").value, 10) || 0,
    );
    const casual = Math.max(
      0,
      parseInt(document.getElementById("hrCasualDays").value, 10) || 0,
    );
    const sick = Math.max(
      0,
      parseInt(document.getElementById("hrSickDays").value, 10) || 0,
    );

    const users =
      window.MASTER_DATA && Array.isArray(window.MASTER_DATA.users)
        ? window.MASTER_DATA.users
        : [];
    const targetUser = users.find((u) => u.id === userId);
    if (!targetUser) return;

    targetUser.leaveBalance = {
      annual,
      casual,
      emergency: casual,
      sick,
      unpaid: (targetUser.leaveBalance && targetUser.leaveBalance.unpaid) || 0,
      maternity: (targetUser.leaveBalance && targetUser.leaveBalance.maternity) || 90,
    };

    if (currentUser && currentUser.id === userId) {
      currentUser.leaveBalance = { ...targetUser.leaveBalance };
      calculateBalances();
    }

    try {
      const activeUserStr = sessionStorage.getItem("pharmaUser");
      if (activeUserStr) {
        const activeUser = JSON.parse(activeUserStr);
        if (activeUser && activeUser.id === userId) {
          activeUser.leaveBalance = { ...targetUser.leaveBalance };
          sessionStorage.setItem("pharmaUser", JSON.stringify(activeUser));
        }
      }
    } catch (err) {
      console.warn("Failed to update active user leaveBalance in sessionStorage:", err);
    }

    if (window.saveDataToStorage) window.saveDataToStorage();

    showToast(
      `Leave balance updated for ${targetUser.name} successfully.`,
      "success",
    );

    this.onHrEmployeeSelected();
  },

  renderHistory() {
    renderHistory();
  },

  renderPendingApprovals() {
    renderPendingApprovals();
  },

  calculateBalances() {
    calculateBalances();
  },

  initHrBalanceControl() {
    populateHrEmployeeSelect();
  },
});

window.leavesApp = leavesApp;

// Backward-compatible bindings for inline HTML event handlers & legacy callers
window.getApproverDisplayName = resolveApproverDisplayName;
window.handleDecisionStep = handleDecisionStep;
window.removeDeclaredHoliday = function (idx) {
  leavesApp.removeDeclaredHoliday(idx);
};
window.handleDeclareHoliday = function (e) {
  leavesApp.handleDeclareHoliday(e);
};
window.onHrEmployeeSelected = function () {
  leavesApp.onHrEmployeeSelected();
};
window.handleSaveEmployeeBalance = function (e) {
  leavesApp.handleSaveEmployeeBalance(e);
};
window.initHrBalanceControl = function () {
  leavesApp.initHrBalanceControl();
};
window.initHrAllLeavesControl = initHrAllLeavesControl;
window.populateHrAllLeavesFilter = populateHrAllLeavesFilter;
window.renderHrAllLeaves = renderHrAllLeaves;

// Master data can arrive after first paint (cloud sync); re-render the
// declared holidays when it lands, or the list stays empty on open.
document.addEventListener("pharma:storage:synced", () => {
  try { renderDeclaredHolidaysList(); } catch (err) {}
});
document.addEventListener("pharma:cloud:ready", () => {
  try { renderDeclaredHolidaysList(); } catch (err) {}
});

document.addEventListener("languageChanged", () => {
  const role = window.normalizeRole
    ? window.normalizeRole(currentUser.role)
    : (currentUser.role || "medical_rep").toLowerCase();
  if (role === "hr" || role === "admin") {
    try {
      renderDeclaredHolidaysList();
      initHrBalanceControl();
      initHrAllLeavesControl();
      renderHrAllLeaves();
    } catch (err) {
      console.error("Error updating HR sections on languageChanged:", err);
    }
  }
  try {
    calculateBalances();
    renderHistory();
    renderPendingApprovals();
  } catch (err) {
    console.error("Error refreshing leaves on languageChanged:", err);
  }
});

// ============================================================================
// Section: Cloud & Store Sync Reactive Listener
// ============================================================================
