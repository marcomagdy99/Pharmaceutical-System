/**
 * @file activities-tab-expenses.js
 * @description Tab 2: Travel & Field Expenses, Receipt Attachment Compression & Filters
 */

(function (window) {
  "use strict";
  const Core = window.ActivitiesCore;
  if (!Core) return;

  function populateExpenseFilters() {
    Core._state.currentUser = Core.getAuthUser();
    const user = Core._state.currentUser;
    const currentUserId = user ? user.id : "";

    const lineSelect = document.getElementById("expenseFilterLine");
    if (lineSelect && lineSelect.dataset.lastUser !== currentUserId) {
      const assignedLines = Core.getUserAssignedLines(user);
      const userRole = Core.getNormalizedRole ? Core.getNormalizedRole(user) : (user?.role || "").toLowerCase();
      const canSeeAll = user && (userRole === Core.ROLES.ADMIN || userRole === Core.ROLES.HR);
      let html = "";
      if (canSeeAll || assignedLines.length > 1 || assignedLines.length === 0) {
        html += `<option value="all">${Core.t("allLines")}</option>`;
      }
      html += assignedLines.map((l) => `<option value="${Core.escapeHTML(l.id)}">${Core.escapeHTML(l.name)}</option>`).join("");
      lineSelect.innerHTML = html;
      lineSelect.value = canSeeAll || assignedLines.length !== 1 ? "all" : assignedLines[0].id;
      lineSelect.dataset.lastUser = currentUserId;
    }

    updateEmployeeFilter();
  }

  function updateEmployeeFilter() {
    const user = Core._state.currentUser;
    const empSelect = document.getElementById("expenseFilterEmployee");
    if (!empSelect) return;
    if (!user) {
      empSelect.style.display = "none";
      return;
    }

    const role = Core.getNormalizedRole ? Core.getNormalizedRole(user) : (user.role || "").toLowerCase();
    if (role === Core.ROLES.REP || role === Core.ROLES.REP_ALT) {
      empSelect.style.display = "none";
      return;
    }

    const selectedLine = document.getElementById("expenseFilterLine")?.value || "all";
    const subs = role === Core.ROLES.PM
      ? (typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(user.id) : [])
      : Core.getSubordinatesForUser(user, selectedLine);
    if (role === Core.ROLES.PM && subs.length === 0) {
      empSelect.style.display = "none";
      empSelect.value = "all";
      return;
    }
    empSelect.style.display = "inline-block";
    const curVal = empSelect.value;

    empSelect.innerHTML = `
      <option value="all">${Core.t("allEmployees")}</option>
      <option value="${Core.escapeHTML(user.id)}">${Core.t("myRequestsOnly")}</option>
      ${subs
        .map(
          (s) =>
            `<option value="${Core.escapeHTML(s.id)}">${Core.escapeHTML(Core.getUserDisplayName(s.id))} (${Core.escapeHTML(
              Core.getUserRoleLabel(s.role)
            )})</option>`
        )
        .join("")}
    `;

    if (curVal && Array.from(empSelect.options).some((o) => o.value === curVal)) {
      empSelect.value = curVal;
    } else {
      empSelect.value = "all";
    }
  }

  function onExpenseLineFilterChange() {
    updateEmployeeFilter();
    filterExpenses();
  }

  function renderExpensesTab() {
    populateExpenseFilters();
    filterExpenses();
  }

  function filterExpenses() {
    Core._state.currentUser = Core.getAuthUser();
    const user = Core._state.currentUser;
    const allExp = Core.StoreAdapter.getExpenses();

    const lineFilter = document.getElementById("expenseFilterLine")?.value || "all";
    const empFilter = document.getElementById("expenseFilterEmployee")?.value || "all";
    const statusFilter = document.getElementById("expenseFilterStatus")?.value || "all";
    const categoryFilter = document.getElementById("expenseFilterCategory")?.value || "all";

    const viewableExp = allExp.filter((e) => canUserViewExpense(e, user));
    const filtered = viewableExp.filter((e) => {
      const matchLine = lineFilter === "all" || e.lineId === lineFilter;
      const matchEmp = empFilter === "all" || e.requesterId === empFilter;
      const matchStatus =
        statusFilter === "all" ||
        e.status === statusFilter ||
        (statusFilter === "pending" && String(e.status || "").toLowerCase().startsWith("pending"));
      const matchCat = categoryFilter === "all" || e.category === categoryFilter;
      return matchLine && matchEmp && matchStatus && matchCat;
    });

    renderExpensesMetrics(viewableExp, true);
    renderExpensesTable(filtered);
  }

  function canUserViewExpense(exp, user) {
    if (!user) return false;
    const role = Core.getNormalizedRole ? Core.getNormalizedRole(user) : (user.role || "").toLowerCase();
    if (role === Core.ROLES.ADMIN || role === Core.ROLES.HR || role === "admin" || role === "hr") return true;
    if (role === "finance" || role === "finance_manager") return true;
    if (exp.requesterId === user.id) return true;
    if (exp.nextApproverId === user.id) return true;
    if (role === Core.ROLES.GM || role === "general_manager" || role === "gm") {
      const subordinates = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(user.id) : [];
      return subordinates.some((s) => s.id === exp.requesterId);
    }
    if (role === Core.ROLES.PM || role === "product_manager" || role === "pm") {
      const subordinates = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(user.id) : [];
      return subordinates.some((s) => s.id === exp.requesterId);
    }
    if (role === Core.ROLES.BU) {
      if (typeof window.canApproveFor === "function" && window.canApproveFor(exp.requesterId)) return true;
      const subordinates = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(user.id) : [];
      return subordinates.some((s) => s.id === exp.requesterId);
    }
    if (role === Core.ROLES.DM) {
      const requester = Core.getUserById(exp.requesterId);
      return requester && (requester.managerId === user.id || requester.dmId === user.id);
    }
    if (role === Core.ROLES.LM) {
      const requester = Core.getUserById(exp.requesterId);
      if (!requester) return false;
      const directMgrId = requester.managerId || requester.dmId;
      if (directMgrId === user.id) return true;
      const directMgr = directMgrId ? Core.getUserById(directMgrId) : null;
      return Boolean(directMgr && directMgr.managerId === user.id);
    }
    return false;
  }

  function renderExpensesMetrics(allList, alreadyFiltered = false) {
    const user = Core._state.currentUser;
    const userVisible = alreadyFiltered ? (Array.isArray(allList) ? allList : []) : (Array.isArray(allList) ? allList : []).filter((e) => canUserViewExpense(e, user));
    const round2 = (v) => (Core.roundCurrency ? Core.roundCurrency(v) : Math.round((Number(v) || 0) * 100) / 100);

    let pendingTotal = 0;
    let approvedTotal = 0;
    let disbursedTotal = 0;

    userVisible.forEach((e) => {
      const amt = Number(e.amount) || 0;
      if (String(e.status || "").toLowerCase().startsWith("pending")) {
        pendingTotal = round2(pendingTotal + amt);
      }
      if (e.status === Core.REQUEST_STATUS.APPROVED) approvedTotal = round2(approvedTotal + amt);
      if (e.status === Core.REQUEST_STATUS.DISBURSED) disbursedTotal = round2(disbursedTotal + amt);
    });

    const pEl = document.getElementById("expMetricPending") || document.getElementById("expensesPendingCount");
    const aEl = document.getElementById("expMetricApproved") || document.getElementById("expensesApprovedSum");
    const dEl = document.getElementById("expMetricDisbursed") || document.getElementById("expensesDisbursedSum");

    const curr = Core.t("currency") || "EGP";
    if (pEl) pEl.textContent = `${pendingTotal.toLocaleString("en-US")} ${curr}`;
    if (aEl) aEl.textContent = `${approvedTotal.toLocaleString("en-US")} ${curr}`;
    if (dEl) dEl.textContent = `${disbursedTotal.toLocaleString("en-US")} ${curr}`;
  }

  function renderExpensesTable(list) {
    const tbody = document.getElementById("expensesTableBody");
    if (!tbody) return;
    tbody.innerHTML = "";

    if (!tbody.dataset.zoomBound) {
      tbody.dataset.zoomBound = "true";
      tbody.addEventListener("click", (e) => {
        const btn = e.target.closest(".btn-receipt-zoom");
        if (btn) {
          const exp = btn.dataset.expenseId
            ? Core.StoreAdapter.getExpenses().find((x) => String(x.id) === String(btn.dataset.expenseId))
            : null;
          if (exp) {
            openExpenseReceipt(exp);
            return;
          }
          if (btn.dataset.receiptUrl) {
            openReceiptPreviewModal(btn.dataset.receiptUrl);
            return;
          }
        }
        const actionBtn = e.target.closest("[data-expense-action]");
        if (actionBtn) {
          const action = actionBtn.dataset.expenseAction;
          const expId = actionBtn.dataset.expenseId;
          if (action && expId) {
            window.ActivitiesDecisions?.openDecisionModal?.("expense", expId, action);
          }
        }
      });
    }

    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="table-empty-row">${Core.t("noExpensesFound")}</td></tr>`;
      return;
    }

    tbody.innerHTML = list
      .map((exp) => {
        const requesterName = Core.escapeHTML(Core.getUserDisplayName(exp.requesterId));
        const requesterRole = Core.escapeHTML(Core.getUserRoleLabel(exp.requesterRole));
        const actionsHtml = getExpenseActionButtons(exp, Core._state.currentUser);
        const hasReceipt = Boolean(exp.receiptPath || exp.receiptUrl || exp.receiptLocalKey);
        const isPdfReceipt =
          (typeof exp.receiptPath === "string" && /\.pdf$/i.test(exp.receiptPath)) ||
          exp.receiptLocalMime === "application/pdf" ||
          (typeof exp.receiptUrl === "string" && (exp.receiptUrl.startsWith("data:application/pdf") || /\.pdf(\?.*)?$/i.test(exp.receiptUrl)));
        const receiptThumb = hasReceipt
          ? `<button type="button" class="receipt-preview-btn btn-receipt-zoom" data-expense-id="${Core.escapeHTML(exp.id)}" title="${Core.escapeHTML(Core.t("viewAttachment") || "View receipt attachment")}" aria-label="${Core.escapeHTML(Core.t("viewAttachment") || "View receipt attachment")}">
               ${isPdfReceipt
                 ? `<span class="receipt-pdf-badge" style="display:inline-flex; align-items:center; justify-content:center; width:36px; height:36px; background:#fee2e2; color:#ef4444; border-radius:6px; font-weight:700; font-size:11px;"><svg class="badge-svg-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg> PDF</span>`
                 : `<span class="receipt-img-badge" style="display:inline-flex; align-items:center; justify-content:center; width:36px; height:36px; background:var(--bg-subtle, #f1f5f9); color:var(--primary, #2563eb); border-radius:6px;"><svg class="badge-svg-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg></span>`}
               <span class="receipt-zoom-badge"><svg class="badge-svg-icon" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg></span>
             </button>`
          : `<span class="no-receipt-label">${Core.t("noReceipt")}</span>`;

        return `
          <tr>
            <td class="table-date-cell">${Core.escapeHTML(exp.date || "")}</td>
            <td>
              <div class="user-display-title">${requesterName}</div>
              <small class="badge badge-subtle-role">${requesterRole}</small>
            </td>
            <td>
              <span class="category-name-badge">${Core.escapeHTML(Core.getCategoryLabel(exp.category))}</span>
              ${exp.notes ? `<br><small class="item-notes-text">${Core.escapeHTML(exp.notes)}</small>` : ""}
            </td>
            <td class="table-amount-cell">${Number(exp.amount).toLocaleString("en-US")} ${Core.t("currency") || "EGP"}</td>
            <td>${receiptThumb}</td>
            <td>${renderStatusBadge(exp.status, exp.nextApproverId)}</td>
            <td class="table-actions-cell">${actionsHtml}</td>
          </tr>
        `;
      })
      .join("");
  }

  function renderStatusBadge(status, nextApproverId) {
    const s = status || "pending";
    let label = Core.t("statusPending");
    let css = "pending";

    if (s === Core.REQUEST_STATUS.PENDING_DM) {
      const dmName = Core.escapeHTML(Core.getUserDisplayName(nextApproverId));
      label = `${Core.t("waitingDmPrefix")}${dmName}`;
      css = "pending";
    } else if (s === Core.REQUEST_STATUS.PENDING_LM) {
      const lmName = Core.escapeHTML(Core.getUserDisplayName(nextApproverId));
      label = `${Core.t("waitingLmPrefix")}${lmName}`;
      css = "pending";
    } else if (s === Core.REQUEST_STATUS.PENDING_BU || s === "pending_bu") {
      const buName = nextApproverId ? Core.escapeHTML(Core.getUserDisplayName(nextApproverId)) : "BU";
      label = `Pending BU (${buName})`;
      css = "pending";
    } else if (s === Core.REQUEST_STATUS.PENDING_ADMIN || s === "pending_admin") {
      const admName = nextApproverId ? Core.escapeHTML(Core.getUserDisplayName(nextApproverId)) : "Admin";
      label = `Pending Admin (${admName})`;
      css = "pending";
    } else if (s === Core.REQUEST_STATUS.PENDING_HR) {
      label = Core.t("waitingHr");
      css = "pending";
    } else if (s === Core.REQUEST_STATUS.APPROVED) {
      label = Core.t("approvedLabel");
      css = "approved";
    } else if (s === Core.REQUEST_STATUS.REJECTED) {
      label = Core.t("rejectedLabel");
      css = "rejected";
    } else if (s === Core.REQUEST_STATUS.DISBURSED) {
      label = Core.t("disbursedLabel");
      css = "disbursed";
    }

    return `<span class="status-pill ${css}">${label}</span>`;
  }

  function getExpenseActionButtons(exp, user) {
    if (!user) return "&mdash;";
    const canApprove = Core.isActionAuthorized("approve_expense", exp, user);
    const canReject = Core.isActionAuthorized("reject_expense", exp, user);
    const canDisburse = Core.isActionAuthorized("disburse_expense", exp, user);

    let buttons = "";
    if (canApprove || canReject) {
      if (canApprove) {
        buttons += `
          <button type="button" class="action-btn-success" data-expense-action="approve" data-expense-id="${Core.escapeHTML(exp.id)}" title="${Core.escapeHTML(Core.t("btnApprove") || "Approve")}" aria-label="${Core.escapeHTML(Core.t("btnApprove") || "Approve")}">
            <svg class="btn-svg-icon" aria-hidden="true" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>
          </button>
        `;
      }
      if (canReject) {
        buttons += `
          <button type="button" class="action-btn-danger" data-expense-action="reject" data-expense-id="${Core.escapeHTML(exp.id)}" title="${Core.escapeHTML(Core.t("btnReject") || "Reject")}" aria-label="${Core.escapeHTML(Core.t("btnReject") || "Reject")}">
            <svg class="btn-svg-icon" aria-hidden="true" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        `;
      }
    }
    if (canDisburse) {
      buttons += `
        <button type="button" class="action-btn-disburse" data-expense-action="disburse" data-expense-id="${Core.escapeHTML(exp.id)}" title="${Core.escapeHTML(Core.t("btnDisburse") || "Disburse")}" aria-label="${Core.escapeHTML(Core.t("btnDisburse") || "Disburse")}">
          <svg class="btn-svg-icon" aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><line x1="12" y1="6" x2="12" y2="18"/><path d="M15 9.5a2.5 2.5 0 0 0-5 0c0 3 5 2 5 5a2.5 2.5 0 0 1-5 0"/></svg>
        </button>
      `;
    }

    return buttons || "&mdash;";
  }

  let receiptUploadSeq = 0;
  const inMemoryLocalReceipts = new Map();

  function resetDraftReceiptState() {
    Core._state.currentReceiptBase64 = null;
    Core._state.currentReceiptPath = null;
    Core._state.currentReceiptLocalKey = null;
    Core._state.currentReceiptLocalMime = null;
  }

  async function saveLocalReceiptBlob(dataUrl) {
    const key = "receipt_local_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
    let storedInIdb = false;
    if (typeof window.PharmaIDB !== "undefined" && window.PharmaIDB && typeof window.PharmaIDB.set === "function") {
      storedInIdb = await window.PharmaIDB.set(key, dataUrl);
    }
    if (!storedInIdb) {
      inMemoryLocalReceipts.set(key, dataUrl);
    }
    return key;
  }

  async function loadLocalReceiptBlob(key) {
    if (!key) return null;
    if (typeof window.PharmaIDB !== "undefined" && window.PharmaIDB && typeof window.PharmaIDB.get === "function") {
      const fromIdb = await window.PharmaIDB.get(key);
      if (fromIdb) return fromIdb;
    }
    return inMemoryLocalReceipts.get(key) || null;
  }

  function openExpenseModal() {
    Core._state.currentUser = Core.getAuthUser();
    if (!Core._state.currentUser) {
      Core.safeShowToast(Core.t("sessionExpired") || "Session expired. Please sign in again.", "danger");
      return;
    }
    const modal = document.getElementById("expenseModal");
    if (!modal) return;
    receiptUploadSeq++;
    document.getElementById("expenseForm")?.reset();
    resetDraftReceiptState();
    const previewContainer = document.getElementById("receiptPreviewBox");
    if (previewContainer) previewContainer.style.display = "none";
    const submitBtn = document.getElementById("btnSubmitExpense");
    if (submitBtn) submitBtn.disabled = false;

    const dateInp = document.getElementById("expenseDateInput");
    if (dateInp) dateInp.value = Core.formatDate((window.getSystemDate && window.getSystemDate()) || new Date());

    const userLines = Core.getUserAssignedLines(Core._state.currentUser);
    const lineSelect = document.getElementById("expenseFormLineSelect") || document.getElementById("expenseLineSelect");
    if (lineSelect) {
      lineSelect.innerHTML = userLines.map((l) => `<option value="${Core.escapeHTML(l.id)}">${Core.escapeHTML(l.name)}</option>`).join("");
      if (userLines.length > 0) lineSelect.value = userLines[0].id;
    }

    modal.style.display = "flex";
    modal.classList.add("active");
  }

  function closeExpenseModal() {
    receiptUploadSeq++;
    const modal = document.getElementById("expenseModal");
    if (modal) {
      modal.style.display = "none";
      modal.classList.remove("active");
    }
    resetDraftReceiptState();
    document.getElementById("expenseForm")?.reset();
    const previewContainer = document.getElementById("receiptPreviewBox");
    if (previewContainer) previewContainer.style.display = "none";
    const submitBtn = document.getElementById("btnSubmitExpense");
    if (submitBtn) submitBtn.disabled = false;
  }

  function onReceiptFileSelected(eventOrInput) {
    const input = eventOrInput?.target ? eventOrInput.target : eventOrInput;
    const file = input?.files && input.files[0];
    const submitBtn = document.getElementById("btnSubmitExpense");

    if (!file) {
      receiptUploadSeq++;
      resetDraftReceiptState();
      const previewBox = document.getElementById("receiptPreviewBox");
      if (previewBox) previewBox.style.display = "none";
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    const seq = ++receiptUploadSeq;
    // Disable submit button while converting/compressing to prevent async race condition
    if (submitBtn) submitBtn.disabled = true;

    const hidePreviewBox = () => {
      const previewBox = document.getElementById("receiptPreviewBox");
      if (previewBox) previewBox.style.display = "none";
    };

    const useStorageApi = Boolean(window.USE_SUPABASE_BACKEND && window.PHARMA_API_BASE);
    const hasCloudJwt = Boolean(
      (typeof sessionStorage !== "undefined" && sessionStorage.getItem("pharma_jwt")) ||
      (typeof localStorage !== "undefined" && localStorage.getItem("pharma_jwt"))
    );
    const canUseCloudStorage = useStorageApi && navigator.onLine !== false && hasCloudJwt;
    // File size guard (5MB on Supabase Storage, 800KB fallback for localStorage)
    const MAX_FILE_SIZE = canUseCloudStorage ? (5 * 1024 * 1024) : (800 * 1024);
    if (file.size > MAX_FILE_SIZE) {
      Core.safeShowToast(Core.t("fileTooLarge") || (canUseCloudStorage ? "Receipt file is too large. Maximum size is 5MB." : "Receipt file is too large. Maximum size is 800KB."), "warning");
      Core._state.currentReceiptBase64 = null;
      hidePreviewBox();
      if (input) input.value = "";
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    const allowedMimes = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
    const allowedExts = /\.(jpg|jpeg|png|webp|pdf)$/i;
    const isMimeValid = allowedMimes.includes(file.type);
    const isExtValid = allowedExts.test(file.name || "");

    // Must satisfy BOTH MIME type and extension check to prevent spoofing
    if (!isMimeValid || !isExtValid) {
      Core.safeShowToast("Unsupported file type. Please upload a valid JPG, PNG, WEBP, or PDF file.", "warning");
      Core._state.currentReceiptBase64 = null;
      hidePreviewBox();
      if (input) input.value = "";
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    const isPdf = file.type === "application/pdf" || (file.name && file.name.toLowerCase().endsWith(".pdf"));

    if (useStorageApi && navigator.onLine !== false) {
      const jwt = (typeof sessionStorage !== "undefined" && sessionStorage.getItem("pharma_jwt")) ||
        (typeof localStorage !== "undefined" && localStorage.getItem("pharma_jwt"));
      if (jwt) {
        const fd = new FormData();
        fd.append("file", file);
        fetch(`${window.PHARMA_API_BASE}/api/uploads/receipts`, {
          method: "POST",
          headers: { Authorization: `Bearer ${jwt}` },
          body: fd
        })
          .then((r) => r.json().then((d) => ({ ok: r.ok, data: d })))
          .then(({ ok, data }) => {
            if (seq !== receiptUploadSeq) return;
            if (!ok || !data.url) {
              resetDraftReceiptState();
              hidePreviewBox();
              Core.safeShowToast((data && data.error) || "Cloud receipt upload failed.", "danger");
              if (input) input.value = "";
              return;
            }
            Core._state.currentReceiptBase64 = data.url;
            Core._state.currentReceiptPath = data.path || null;
            Core._state.currentReceiptLocalKey = null;
            Core._state.currentReceiptLocalMime = null;
            const previewContainer = document.getElementById("receiptPreviewBox");
            const previewImg = document.getElementById("receiptPreviewImg");
            if (previewContainer) {
              if (previewImg) {
                previewImg.src = isPdf
                  ? "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='80' height='80' fill='%23ef4444' viewBox='0 0 16 16'><path d='M14 14V4.5L9.5 0H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2zM9.5 1.5l3 3H9.5v-3z'/><text x='3' y='12' fill='white' font-size='3' font-weight='bold'>PDF</text></svg>"
                  : data.url;
              }
              previewContainer.style.display = "block";
            }
            Core.safeShowToast("Receipt uploaded securely to Supabase Storage.", "success");
          })
          .catch(() => {
            if (seq !== receiptUploadSeq) return;
            resetDraftReceiptState();
            hidePreviewBox();
            Core.safeShowToast("Network error while uploading receipt.", "danger");
            if (input) input.value = "";
          })
          .finally(() => {
            if (seq !== receiptUploadSeq) return;
            if (submitBtn) submitBtn.disabled = false;
          });
        return;
      }
    }
    const reader = new FileReader();
    reader.onerror = function () {
      if (seq !== receiptUploadSeq) return;
      resetDraftReceiptState();
      hidePreviewBox();
      Core.safeShowToast("Failed to read file.", "warning");
      if (submitBtn) submitBtn.disabled = false;
    };

    reader.onload = function (evt) {
      if (seq !== receiptUploadSeq) return;
      if (isPdf) {
        saveLocalReceiptBlob(evt.target.result)
          .then((localKey) => {
            if (seq !== receiptUploadSeq) return;
            Core._state.currentReceiptBase64 = null;
            Core._state.currentReceiptPath = null;
            Core._state.currentReceiptLocalKey = localKey;
            Core._state.currentReceiptLocalMime = "application/pdf";
            const previewContainer = document.getElementById("receiptPreviewBox");
            const previewImg = document.getElementById("receiptPreviewImg");
            if (previewContainer) {
              if (previewImg) {
                previewImg.src = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='80' height='80' fill='%23ef4444' viewBox='0 0 16 16'><path d='M14 14V4.5L9.5 0H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2zM9.5 1.5l3 3H9.5v-3z'/><text x='3' y='12' fill='white' font-size='3' font-weight='bold'>PDF</text></svg>";
              }
              previewContainer.style.display = "block";
            }
          })
          .finally(() => {
            if (seq !== receiptUploadSeq) return;
            if (submitBtn) submitBtn.disabled = false;
          });
        return;
      }

      const img = new Image();
      img.onerror = function () {
        if (seq !== receiptUploadSeq) return;
        resetDraftReceiptState();
        hidePreviewBox();
        Core.safeShowToast("Failed to load image file.", "warning");
        if (submitBtn) submitBtn.disabled = false;
      };

      img.onload = function () {
        if (seq !== receiptUploadSeq) return;
        const canvas = document.createElement("canvas");
        const MAX_WIDTH = 800;
        let width = img.width;
        let height = img.height;
        if (width > MAX_WIDTH) {
          height = Math.round((height * MAX_WIDTH) / width);
          width = MAX_WIDTH;
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const compressedDataUrl = canvas.toDataURL("image/jpeg", 0.6);

        saveLocalReceiptBlob(compressedDataUrl)
          .then((localKey) => {
            if (seq !== receiptUploadSeq) return;
            Core._state.currentReceiptBase64 = null;
            Core._state.currentReceiptPath = null;
            Core._state.currentReceiptLocalKey = localKey;
            Core._state.currentReceiptLocalMime = "image/jpeg";
            const previewContainer = document.getElementById("receiptPreviewBox");
            const previewImg = document.getElementById("receiptPreviewImg");
            if (previewContainer && previewImg) {
              previewImg.src = compressedDataUrl;
              previewContainer.style.display = "block";
            }
          })
          .finally(() => {
            if (seq !== receiptUploadSeq) return;
            if (submitBtn) submitBtn.disabled = false;
          });
      };
      img.src = evt.target.result;
    };
    reader.readAsDataURL(file);
  }

  let activeReceiptBlobUrl = null;
  function revokeActiveReceiptBlobUrl() {
    if (activeReceiptBlobUrl) {
      try { URL.revokeObjectURL(activeReceiptBlobUrl); } catch (e) {}
      activeReceiptBlobUrl = null;
    }
  }

  function dataUrlPdfToBlobUrl(dataUrl) {
    try {
      const commaIdx = dataUrl.indexOf(",");
      if (commaIdx < 0) return null;
      const b64 = dataUrl.slice(commaIdx + 1);
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: "application/pdf" });
      return URL.createObjectURL(blob);
    } catch (e) {
      return null;
    }
  }

  async function signReceiptPathFromApi(receiptPath) {
    if (!receiptPath || !window.USE_SUPABASE_BACKEND || !window.PHARMA_API_BASE) return null;
    const jwt =
      (typeof sessionStorage !== "undefined" && sessionStorage.getItem("pharma_jwt")) ||
      (typeof localStorage !== "undefined" && localStorage.getItem("pharma_jwt"));
    if (!jwt) return null;
    try {
      const res = await fetch(
        `${window.PHARMA_API_BASE}/api/uploads/receipts/sign?path=${encodeURIComponent(receiptPath)}`,
        { headers: { Authorization: `Bearer ${jwt}` } }
      );
      if (!res.ok) return null;
      const body = await res.json().catch(() => null);
      return body && body.url ? body.url : null;
    } catch (_) {
      return null;
    }
  }

  function showReceiptExpiredFallback(receiptPath) {
    const modal = document.getElementById("receiptPreviewModal");
    const img = document.getElementById("receiptModalLargeImg");
    if (!modal || !img || !img.parentNode) return;
    img.style.display = "none";
    const iframe = document.getElementById("receiptModalPdfFrame");
    if (iframe) iframe.style.display = "none";
    let box = document.getElementById("receiptExpiredFallbackBox");
    if (!box) {
      box = document.createElement("div");
      box.id = "receiptExpiredFallbackBox";
      box.style.cssText = "padding:24px;text-align:center;";
      img.parentNode.appendChild(box);
    }
    box.innerHTML = "";
    const msg = document.createElement("p");
    msg.textContent = Core.t("receiptUnavailableExpired") || "Receipt unavailable, link expired";
    box.appendChild(msg);
    if (receiptPath) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-sm btn-primary";
      btn.textContent = Core.t("btnGetReceiptLink") || "Get link";
      btn.onclick = async function () {
        btn.disabled = true;
        const freshUrl = await signReceiptPathFromApi(receiptPath);
        btn.disabled = false;
        if (freshUrl) {
          box.style.display = "none";
          openReceiptPreviewModal(freshUrl, receiptPath);
        } else {
          Core.safeShowToast(Core.t("receiptUnavailableExpired") || "Receipt unavailable, link expired", "warning");
        }
      };
      box.appendChild(btn);
    }
    box.style.display = "block";
    modal.style.display = "flex";
    modal.classList.add("active");
  }

  async function openExpenseReceipt(exp) {
    if (!exp) return;
    if (exp.receiptPath) {
      const signed = await signReceiptPathFromApi(exp.receiptPath);
      if (signed) {
        openReceiptPreviewModal(signed, exp.receiptPath);
        return;
      }
      if (exp.receiptUrl) {
        openReceiptPreviewModal(exp.receiptUrl, exp.receiptPath);
        return;
      }
      showReceiptExpiredFallback(exp.receiptPath);
      return;
    }
    if (exp.receiptLocalKey) {
      const localData = await loadLocalReceiptBlob(exp.receiptLocalKey);
      if (localData) {
        openReceiptPreviewModal(localData, null);
        return;
      }
    }
    if (exp.receiptUrl) {
      openReceiptPreviewModal(exp.receiptUrl, null);
      return;
    }
    showReceiptExpiredFallback(null);
  }

  function openReceiptPreviewModal(url, receiptPath) {
    if (!url) {
      if (receiptPath) showReceiptExpiredFallback(receiptPath);
      return;
    }
    const trimmedUrl = String(url).trim();
    const isSafeUrl = /^(data:image\/(jpeg|jpg|png|webp);base64,|data:application\/pdf;base64,|https?:\/\/|\/|\.\/)/i.test(trimmedUrl);
    if (!isSafeUrl || /^\s*javascript:/i.test(trimmedUrl)) return;
    const modal = document.getElementById("receiptPreviewModal");
    const img = document.getElementById("receiptModalLargeImg");
    if (!modal) return;
    const fallbackBox = document.getElementById("receiptExpiredFallbackBox");
    if (fallbackBox) fallbackBox.style.display = "none";
    revokeActiveReceiptBlobUrl();

    const isPdf = trimmedUrl.startsWith("data:application/pdf") || /\.pdf(\?.*)?$/i.test(trimmedUrl);
    let iframe = document.getElementById("receiptModalPdfFrame");
    let extLink = document.getElementById("receiptModalPdfExternalLink");

    if (isPdf) {
      if (img) img.style.display = "none";
      const isTrustedPdfIframeSrc = (() => {
        if (trimmedUrl.startsWith("data:application/pdf")) return true;
        try {
          const parsed = new URL(trimmedUrl, window.location.href);
          if (parsed.origin === window.location.origin) return true;
          if (window.PHARMA_API_BASE) {
            try {
              if (parsed.origin === new URL(window.PHARMA_API_BASE).origin) return true;
            } catch (e) {}
          }
          if (parsed.protocol === "https:" && /\.supabase\.co$/i.test(parsed.hostname)) return true;
        } catch (e) {}
        return false;
      })();

      if (isTrustedPdfIframeSrc) {
        if (!iframe) {
          iframe = document.createElement("iframe");
          iframe.id = "receiptModalPdfFrame";
          iframe.style.width = "100%";
          iframe.style.height = "75vh";
          iframe.style.border = "none";
          iframe.style.borderRadius = "8px";
          if (img && img.parentNode) img.parentNode.appendChild(iframe);
        }
        // Only load trusted origins in unsandboxed PDF iframe (built-in PDF viewer requires it)
        iframe.removeAttribute("sandbox");
        let resolvedFrameSrc = trimmedUrl;
        if (/^data:application\/pdf;base64,/i.test(trimmedUrl)) {
          const blobUrl = dataUrlPdfToBlobUrl(trimmedUrl);
          if (blobUrl) {
            activeReceiptBlobUrl = blobUrl;
            resolvedFrameSrc = blobUrl;
          }
        }
        iframe.src = resolvedFrameSrc;
        iframe.style.display = "block";
      } else if (iframe) {
        iframe.src = "about:blank";
        iframe.style.display = "none";
      }
      if (/^https?:\/\//i.test(trimmedUrl) && img && img.parentNode) {
        if (!extLink) {
          extLink = document.createElement("a");
          extLink.id = "receiptModalPdfExternalLink";
          extLink.target = "_blank";
          extLink.rel = "noopener noreferrer";
          extLink.className = "btn btn-sm btn-outline";
          extLink.style.marginTop = "8px";
          extLink.textContent = Core.t("openInNewTab") || "Open PDF in New Tab";
          img.parentNode.appendChild(extLink);
        }
        extLink.href = trimmedUrl;
        extLink.style.display = "inline-block";
      } else if (extLink) {
        extLink.style.display = "none";
      }
    } else {
      if (iframe) iframe.style.display = "none";
      if (extLink) extLink.style.display = "none";
      if (img) {
        img.onerror = function () {
          img.onerror = null;
          showReceiptExpiredFallback(receiptPath || null);
        };
        img.src = trimmedUrl;
        img.style.display = "block";
      }
    }

    modal.style.display = "flex";
    modal.classList.add("active");
  }

  function closeReceiptPreviewModal() {
    const modal = document.getElementById("receiptPreviewModal");
    if (modal) {
      modal.style.display = "none";
      modal.classList.remove("active");
    }
    const iframe = document.getElementById("receiptModalPdfFrame");
    if (iframe) iframe.src = "about:blank";
    revokeActiveReceiptBlobUrl();
    const img = document.getElementById("receiptModalLargeImg");
    if (img) img.src = "";
  }

  function handleExpenseSubmit(e) {
    e.preventDefault();
    Core._state.currentUser = Core.getAuthUser();
    if (!Core._state.currentUser) {
      Core.safeShowToast(Core.t("sessionExpired") || "Session expired. Please sign in again.", "danger");
      return;
    }

    const submitBtn = document.getElementById("btnSubmitExpense") || e.target?.querySelector("button[type='submit']");
    if (submitBtn) {
      if (submitBtn.disabled) {
        Core.safeShowToast(Core.t("uploadInProgress") || "Please wait until the receipt upload finishes.", "info");
        return;
      }
      submitBtn.disabled = true;
    }

    const catSelect = document.getElementById("expenseCategoryInput") || document.getElementById("expenseCategorySelect");
    const amountInp = document.getElementById("expenseAmountInput");
    const dateInp = document.getElementById("expenseDateInput");
    const notesInp = document.getElementById("expenseNotesInput");
    const lineSelect = document.getElementById("expenseFormLineSelect") || document.getElementById("expenseLineSelect");

    const category = catSelect ? catSelect.value : "travel";
    const rawAmount = parseFloat(amountInp?.value || 0);
    const amount = Core.roundCurrency ? Core.roundCurrency(rawAmount) : Math.round(rawAmount * 100) / 100;
    const date = dateInp?.value || Core.formatDate(Core._state.currentDate);
    const notes = notesInp ? notesInp.value.trim() : "";

    const ALLOWED_CATEGORIES = ["travel", "fuel_tolls", "hospitality", "hotel"];
    if (!ALLOWED_CATEGORIES.includes(category)) {
      Core.safeShowToast(Core.t("invalidExpenseCategory") || "Please select a valid expense category.", "warning");
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    if (!Number.isFinite(amount) || amount <= 0 || amount > 500000) {
      Core.safeShowToast(Core.t("invalidAmount") || "Please enter a valid expense amount between 1 and 500,000 EGP.", "warning");
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    if (notes.length > 1000) {
      Core.safeShowToast(Core.t("notesTooLong") || "Notes cannot exceed 1000 characters.", "warning");
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    const [ey, em, ed] = (date || "").split("-").map(Number);
    const expDate = new Date(ey, em - 1, ed);
    const isExactCalendarDate = Boolean(ey && em && ed && expDate.getFullYear() === ey && expDate.getMonth() === em - 1 && expDate.getDate() === ed);
    const now = (window.getSystemDate && window.getSystemDate()) || new Date();
    const ninetyDaysAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 90, 0, 0, 0, 0);
    const maxFutureDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 23, 59, 59, 999);

    if (!date || !isExactCalendarDate || isNaN(expDate.getTime()) || expDate < ninetyDaysAgo || expDate > maxFutureDate) {
      Core.safeShowToast(Core.t("invalidDateRange") || "Expense date must be within the last 90 days and not in the future.", "warning");
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    let initialStatus = Core.REQUEST_STATUS.PENDING_DM;
    let nextApprover = null;

    const role = Core.getNormalizedRole ? Core.getNormalizedRole(Core._state.currentUser) : (Core._state.currentUser.role || "").toLowerCase();
    if (role === Core.ROLES.REP || role === Core.ROLES.REP_ALT) {
      const directMgrId = Core._state.currentUser.managerId || Core._state.currentUser.dmId || null;
      const directMgr = directMgrId ? Core.getUserById(directMgrId) : null;
      const directMgrRole = directMgr ? (Core.getNormalizedRole ? Core.getNormalizedRole(directMgr) : (directMgr.role || "").toLowerCase()) : "";
      if (directMgrRole === Core.ROLES.LM || directMgrRole === "lm" || directMgrRole === "line_manager") {
        initialStatus = Core.REQUEST_STATUS.PENDING_LM;
      } else if (directMgrRole === Core.ROLES.BU || directMgrRole === "bu" || directMgrRole === "business_unit") {
        initialStatus = Core.REQUEST_STATUS.PENDING_BU;
      } else {
        initialStatus = Core.REQUEST_STATUS.PENDING_DM;
      }
      nextApprover = directMgrId;
    } else if (role === Core.ROLES.DM) {
      const dmMgrId = Core._state.currentUser.managerId || null;
      const dmMgr = dmMgrId ? Core.getUserById(dmMgrId) : null;
      const dmMgrRole = dmMgr ? (Core.getNormalizedRole ? Core.getNormalizedRole(dmMgr) : (dmMgr.role || "").toLowerCase()) : "";
      initialStatus = (dmMgrRole === Core.ROLES.BU || dmMgrRole === "bu" || dmMgrRole === "business_unit")
        ? Core.REQUEST_STATUS.PENDING_BU
        : Core.REQUEST_STATUS.PENDING_LM;
      nextApprover = dmMgrId;
    } else if (role === Core.ROLES.LM) {
      initialStatus = Core.REQUEST_STATUS.PENDING_HR;
      const hr = Core.getHrUser();
      nextApprover = hr ? hr.id : null;
    } else if (role === Core.ROLES.BU) {
      initialStatus = Core.REQUEST_STATUS.PENDING_HR;
      const hr = Core.getHrUser();
      nextApprover = hr ? hr.id : null;
    } else if (role === Core.ROLES.HR) {
      initialStatus = "pending_admin";
      const adminUser = Core.getAllUsers().find((u) => (Core.getNormalizedRole ? Core.getNormalizedRole(u) : u.role) === Core.ROLES.ADMIN);
      nextApprover = adminUser ? adminUser.id : (Core._state.currentUser.managerId || null);
    } else if (role === Core.ROLES.ADMIN) {
      initialStatus = Core.REQUEST_STATUS.PENDING_HR;
      const hr = Core.getHrUser ? Core.getHrUser() : null;
      nextApprover = hr ? hr.id : null;
    } else {
      // PM, Finance Manager, Commercial Director, etc.
      initialStatus = Core.REQUEST_STATUS.PENDING_HR;
      const hr = Core.getHrUser();
      nextApprover = hr ? hr.id : null;
    }

    if (String(initialStatus || "").startsWith("pending_") && !nextApprover) {
      Core.safeShowToast(Core.t("noApproverConfigured") || "Cannot submit expense claim: No direct manager or HR approver configured for your account. Please contact administrator.", "danger");
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    const assignedLines = Core.getUserAssignedLines(Core._state.currentUser);
    const assignedLineIds = assignedLines.map((l) => l.id);
    const rawLineId = lineSelect?.value;
    const allLines = Core.getAllProductLines();
    const validLine = allLines.find((l) => l.id === rawLineId);

    let lineId = null;
    if (role === Core.ROLES.ADMIN || role === "finance" || role === "finance_manager") {
      lineId = validLine ? validLine.id : (allLines[0] ? allLines[0].id : null);
    } else {
      if (rawLineId && assignedLineIds.includes(rawLineId)) {
        lineId = rawLineId;
      } else if (assignedLines.length > 0) {
        lineId = assignedLines[0].id;
      }
      if (!lineId || !assignedLineIds.includes(lineId)) {
        Core.safeShowToast(Core.t("unauthorizedLineAction") || "You are not authorized for this product line.", "danger");
        if (submitBtn) submitBtn.disabled = false;
        return;
      }
    }

    const cleanCloudReceiptUrl =
      Core._state.currentReceiptBase64 && !String(Core._state.currentReceiptBase64).startsWith("data:")
        ? Core._state.currentReceiptBase64
        : null;
    const newExpense = {
      id: "exp_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7),
      requesterId: Core._state.currentUser.id,
      requesterRole: Core._state.currentUser.role,
      lineId: lineId,
      category: category,
      amount: amount,
      date: date,
      notes: notes,
      receiptUrl: cleanCloudReceiptUrl,
      receiptPath: Core._state.currentReceiptPath || null,
      receiptLocalKey: Core._state.currentReceiptLocalKey || null,
      receiptLocalMime: Core._state.currentReceiptLocalMime || null,
      status: initialStatus,
      nextApproverId: nextApprover,
      history: [
        {
          action: "submitted",
          at: new Date().toISOString(),
          by: Core._state.currentUser.id,
          role: Core._state.currentUser.role,
        },
      ],
    };

    try {
      const savedExp = Core.StoreAdapter.saveExpense(newExpense);
      if (!savedExp) {
        Core.safeShowToast(Core.t("saveFailed") || "Failed to save expense claim. Please try again.", "danger");
        return;
      }
      if (newExpense.nextApproverId) {
        const reqName = Core.getUserDisplayName(Core._state.currentUser.id);
        Core.dispatchWorkflowNotification({
          userId: newExpense.nextApproverId,
          type: "expense_approval",
          title: "Expense Claim Pending Approval",
          message: `${reqName} submitted an expense claim of ${amount.toLocaleString("en-US")} ${Core.t("currency") || "EGP"} (${Core.getCategoryLabel(category)}) awaiting your approval.`,
          link: "activities.html",
          icon: "💵",
          badgeClass: "bg-warning",
          actorName: reqName,
          action: "pending_approval",
        });
      }
      closeExpenseModal();
      renderExpensesTab();
      Core.safeShowToast(Core.t("successAction"), "success");
    } catch (err) {
      console.error("Failed to save expense:", err);
      Core.safeShowToast("Storage quota exceeded or error saving expense claim. Please reduce receipt file size.", "danger");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  window.ActivitiesExpenses = {
    populateExpenseFilters,
    renderExpensesTab,
    filterExpenses,
    onExpenseLineFilterChange,
    renderExpensesMetrics,
    renderExpensesTable,
    openExpenseModal,
    closeExpenseModal,
    onReceiptFileSelected,
    openReceiptPreviewModal,
    closeReceiptPreviewModal,
    handleExpenseSubmit,
    getExpenseActionButtons,
    renderStatusBadge,
    canUserViewExpense,
  };
})(window);