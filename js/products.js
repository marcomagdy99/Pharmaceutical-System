/**
 * @file products.js
 * @description Product Lines & Products directory management (CRUD + transfer between lines) using Central Store.
 */

function _prodUserLineIds(u) {
  if (!u) return [];
  if (Array.isArray(u.lineIds) && u.lineIds.length > 0) return u.lineIds;
  return u.lineId ? [u.lineId] : [];
}

function isLineManagerUser(u) {
  if (!u) return false;
  const r = window.normalizeRole ? window.normalizeRole(u.role) : String(u.role || "").toLowerCase();
  return r === "line_manager" || r === "lm";
}

function canManageProductsAdmin() {
  const user = (window.requireAuth ? window.requireAuth() : (window.checkAuth && window.checkAuth())) || null;
  if (!user || !user.id) return false;
  return window.isAdmin ? window.isAdmin(user) : (window.hasAnyRole ? window.hasAnyRole(["admin"], user) : String(user.role || "").toLowerCase() === "admin");
}

function canManageLineOrProduct(lineId) {
  const user = (window.requireAuth ? window.requireAuth() : (window.checkAuth && window.checkAuth())) || null;
  if (!user || !user.id) return false;
  const isAdmin = window.isAdmin ? window.isAdmin(user) : (window.hasAnyRole ? window.hasAnyRole(["admin"], user) : String(user.role || "").toLowerCase() === "admin");
  if (isAdmin) return true;
  const isPM = window.isPMRole ? window.isPMRole(user) : (String(user.role || "").toLowerCase() === "product_manager" || String(user.role || "").toLowerCase() === "pm");
  if (!isPM || !lineId) return false;
  if (typeof window.getUserLines === "function") {
    const resolved = window.getUserLines(user.id) || [];
    if (resolved.some((l) => l && l.id === lineId)) return true;
  }
  const userLines = _prodUserLineIds(user);
  return userLines.includes(lineId);
}

function generateUniqueProductId(prefix = "prod_") {
  if (typeof window.genId === "function") return window.genId(prefix);
  return prefix + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
}

// Initialize default lines if empty via Store
function initProductLinesData() {
  if (!window.store || !window.store.productLines) return;
  
  const allUsers = (window.store && window.store.users)
    ? window.store.users.getAll()
    : ((window.MASTER_DATA && window.MASTER_DATA.users) || []);
  const lines = window.store.productLines.getAll();
  lines.forEach(line => {
    let updated = false;
    if (!line.lineManagerId) {
      if (window.IS_DEMO_MODE === true && (line.id === "line_1790626000001" || line.id === "line1") && allUsers.some((u) => u.id === "u1790626000012")) {
        line.lineManagerId = "u1790626000012";
        updated = true;
      } else if (window.IS_DEMO_MODE === true && (line.id === "line_1790626000002" || line.id === "line2") && allUsers.some((u) => u.id === "u1790626000013")) {
        line.lineManagerId = "u1790626000013";
        updated = true;
      } else {
        const mgr = getLineManager(line);
        if (mgr) { line.lineManagerId = mgr.id; updated = true; }
      }
    }
    const mgr = getLineManager(line);
    if (mgr && line.lineManagerName !== mgr.name) {
      line.lineManagerName = mgr.name;
      updated = true;
    }
    if (Array.isArray(line.products)) {
      line.products.forEach((p, pIdx) => {
        if (!p.id) {
          p.id = `prod_${line.id}_${pIdx}_${Date.now()}`;
          updated = true;
        }
      });
    }
    if (updated) window.store.productLines.save(line);
  });
}

function getActiveLineManagers() {
  if (window.store && window.store.users) {
    return window.store.users.getAll().filter(
      (u) => isLineManagerUser(u) && String(u.status || "").toLowerCase() !== "inactive"
    );
  }
  return [];
}

function getLineManager(line) {
  if (!line) return null;
  const allUsers = (window.store && window.store.users)
    ? window.store.users.getAll()
    : ((window.MASTER_DATA && window.MASTER_DATA.users) || []);

  if (line.lineManagerId) {
    const found = allUsers.find(
      (u) => u.id === line.lineManagerId && isLineManagerUser(u)
    );
    if (found) return found;
  }

  const foundReverse = allUsers.find(
    (u) =>
      isLineManagerUser(u) &&
      (u.lineId === line.id || (Array.isArray(u.lineIds) && u.lineIds.includes(line.id)))
  );
  if (foundReverse) return foundReverse;

  if (line.lineManagerId) {
    return allUsers.find((u) => u.id === line.lineManagerId) || null;
  }

  return null;
}

const productTranslations = {
  en: {
    productLinesTitle: "Product Lines - PharmaCare",
    productLinesHeader: "Product Lines",
    addProductLine: "Add Product Line",
    editProductLine: "Edit Line",
    deleteLine: "Delete Line",
    lineName: "Line Name",
    assignManager: "Assign Line Manager",
    manager: "Manager",
    products: "Products",
    addProduct: "Add Product",
    editProduct: "Edit Product",
    deleteProduct: "Delete",
    productName: "Product Name",
    dosage: "Dosage",
    form: "Form",
    price: "Value",
    pricePlaceholder: "e.g., 40",
    priceHint: "Used to auto-fill Unit Value when this product is picked in Manage Targets -- still editable per rep there as an exception.",
    description: "Description",
    actions: "Actions",
    tablet: "Tablet",
    capsule: "Capsule",
    drops: "Drops",
    syrup: "Syrup",
    injection: "Injection",
    cream: "Cream",
    other: "Other",
    save: "Save",
    cancel: "Cancel",
    delete: "Delete",
    confirmDelete: "Confirm Delete",
    deleteConfirmMessage: "Are you sure you want to delete this item? This action cannot be undone.",
    lineNamePlaceholder: "Enter line name",
    productNamePlaceholder: "Enter product name",
    dosagePlaceholder: "e.g., 500mg",
    descriptionPlaceholder: "Enter product description",
    logout: "Logout",
    selectManager: "Select a manager",
    unassignedManager: "-- Unassigned (Optional) --",
    transferProduct: "Transfer Product",
    currentLine: "Current Line",
    destinationLine: "Transfer To Line",
    confirmTransfer: "Transfer",
    selectLinePlaceholder: "-- Select Destination Line --",
    transferSuccess: "Product transferred successfully.",
    transferErrorSameLine: "Cannot transfer product to the same line.",
    callFrequencyTitle: "Quarterly Target Visits (Per Doctor Class)",
    callFrequencyHint: "Configures quarterly target visits per doctor in this sales line for coverage compliance.",
    visitsUnit: "v/q",
    targetFrequencyBadge: "Quarterly Targets",
    cycleCampaignFocusTitle: "Cycle Campaign Focus",
    cycleCampaignFocusBtn: "Campaign Focus",
    focusActiveLabel: "Enable Campaign Focus for this Line",
    focusTargetProduct: "Priority Target Product (Optional)",
    focusTargetProductHint: "Choose a specific product as this cycle's hero product or leave general for the entire line.",
    focusMessageLabel: "Key Campaign Message / Strategic Direction",
    focusMessageHint: "This message will appear as an optional strategic reminder on the dashboard for your sales team.",
    focusGeneralProduct: "-- General / All Line Products --",
    cutPointLabel: "Monthly Cut Point (Ceiling)",
    cutPointPlaceholder: "e.g., 200",
    cutPointHint: "Maximum allowed pharmacy pull per month. Surplus above this is distributed as Bulk to all bricks by weight. Set 0 or leave empty to disable.",
    brickWeightsBtn: "Brick Weights",
    brickWeightsTitle: "Brick Weights",
    bwAreaName: "Area / Brick",
    bwAreaCode: "Code",
    bwRep: "Representative",
    bwWeight: "Weight (%)",
    bwTotal: "Total",
    brickWeightsSaved: "Brick weights saved successfully.",
    brickWeightsRecalc: "Bulk distribution recalculated.",
  }
};

let currentLang = "en";
let lineModal, productModal, deleteModal, transferProductModal, campaignFocusModal;

document.addEventListener("DOMContentLoaded", () => {
  const user = (window.requireAuth ? window.requireAuth() : (window.checkAuth && window.checkAuth())) || null;
  const isAdmin = user && (window.isAdmin ? window.isAdmin(user) : (window.hasAnyRole ? window.hasAnyRole(["admin"], user) : String(user.role || "").toLowerCase() === "admin"));
  const isPM = user && (window.isPMRole ? window.isPMRole(user) : (String(user.role || "").toLowerCase() === "product_manager" || String(user.role || "").toLowerCase() === "pm"));
  if (!isAdmin && !isPM) {
    if (typeof showToast === "function") {
      showToast(
        "Access Denied: Product Lines & Products management is restricted to Admins and Product Managers.",
        "error"
      );
    }
    window.location.replace("index.html");
    return;
  }

  const addLineBtn = document.getElementById("add-line-btn");
  if (addLineBtn && !isAdmin) {
    addLineBtn.style.display = "none";
  }

  if (typeof bootstrap !== "undefined" && bootstrap.Modal) {
    const getModal = (id) => {
      const el = document.getElementById(id);
      return el ? ((bootstrap.Modal.getInstance && bootstrap.Modal.getInstance(el)) || new bootstrap.Modal(el)) : null;
    };
    lineModal = getModal("lineModal");
    productModal = getModal("productModal");
    deleteModal = getModal("deleteModal");
    transferProductModal = getModal("transferProductModal");
    campaignFocusModal = getModal("campaignFocusModal");
  }

  if (isAdmin) initProductLinesData();

  populateLineManagersDropdown();
  renderProductLines();
  applyProductTranslations(currentLang);

  const lt = document.getElementById("langToggle");
  if (lt) lt.addEventListener("click", toggleLanguage);
  document.getElementById("saveLineBtn")?.addEventListener("click", saveLine);
  document.getElementById("saveProductBtn")?.addEventListener("click", saveProduct);
  document.getElementById("confirmDeleteBtn")?.addEventListener("click", confirmDelete);

  let _prodSyncTimer = null;
  document.addEventListener("pharma:storage:synced", (e) => {
    if (e.detail && e.detail.key === "pharma_master_data") {
      clearTimeout(_prodSyncTimer);
      _prodSyncTimer = setTimeout(() => {
        const openCollapse = document.querySelector("#productLinesAccordion .accordion-collapse.show");
        const openLineId = openCollapse && openCollapse.id ? openCollapse.id.replace(/^collapse/, "") : undefined;
        try { populateLineManagersDropdown(); } catch (_) {}
        try { renderProductLines(openLineId); } catch (_) {}
      }, 100);
    }
  });
});

function populateLineManagersDropdown() {
  const managerSelect = document.getElementById("lineManager");
  if (!managerSelect) return;
  const currentVal = managerSelect.value;
  const optLabel = productTranslations.en?.unassignedManager || "-- Unassigned (Optional) --";
  managerSelect.innerHTML = `<option value="">${optLabel}</option>`;
  getActiveLineManagers().forEach((m) => {
    managerSelect.innerHTML += `<option value="${window.escapeHtml(m.id)}">${window.escapeHtml(m.name)}</option>`;
  });
  if (currentVal) managerSelect.value = currentVal;
}

function openAddLineModal() {
  if (!canManageProductsAdmin()) {
    if (typeof showToast === "function") showToast("Permission Denied: Admin only.", "error");
    return;
  }
  const form = document.getElementById("lineForm");
  if (form) form.reset();
  const lineIdEl = document.getElementById("lineId");
  if (lineIdEl) lineIdEl.value = "";
  populateLineManagersDropdown();
  const lineMgrEl = document.getElementById("lineManager");
  if (lineMgrEl) lineMgrEl.value = "";

  if (document.getElementById("lineFreqA")) document.getElementById("lineFreqA").value = 4;
  if (document.getElementById("lineFreqB")) document.getElementById("lineFreqB").value = 3;
  if (document.getElementById("lineFreqC")) document.getElementById("lineFreqC").value = 1;

  const titleEl = document.getElementById("lineModalTitle");
  if (titleEl) {
    titleEl.setAttribute("data-i18n", "addProductLine");
    titleEl.textContent = productTranslations.en.addProductLine;
  }

  if (lineModal) lineModal.show();
}

function openEditLine(id) {
  if (!canManageProductsAdmin()) {
    if (typeof showToast === "function") showToast("Permission Denied: Admin only.", "error");
    return;
  }
  const line = window.store.productLines.getById(id);
  if (!line) return;

  populateLineManagersDropdown();

  const manager = getLineManager(line);
  const resolvedManagerId = (manager ? manager.id : line.lineManagerId) || "";

  const lineIdEl = document.getElementById("lineId");
  const lineNameEl = document.getElementById("lineName");
  const lineMgrEl = document.getElementById("lineManager");
  if (lineIdEl) lineIdEl.value = line.id;
  if (lineNameEl) lineNameEl.value = line.name || "";
  if (lineMgrEl) {
    if (resolvedManagerId && !Array.from(lineMgrEl.options).some((opt) => opt.value === resolvedManagerId)) {
      const opt = document.createElement("option");
      opt.value = resolvedManagerId;
      const mgrLabel = manager ? manager.name : (line.lineManagerName || resolvedManagerId);
      const inactiveTag = manager && String(manager.status || "").toLowerCase() === "inactive" ? " (Inactive)" : "";
      opt.textContent = `${mgrLabel}${inactiveTag}`;
      lineMgrEl.appendChild(opt);
    }
    lineMgrEl.value = resolvedManagerId;
  }

  const freq = line.callFrequency || { classA: 4, classB: 3, classC: 1 };
  if (document.getElementById("lineFreqA")) document.getElementById("lineFreqA").value = freq.classA ?? 4;
  if (document.getElementById("lineFreqB")) document.getElementById("lineFreqB").value = freq.classB ?? 3;
  if (document.getElementById("lineFreqC")) document.getElementById("lineFreqC").value = freq.classC ?? 1;

  const titleEl = document.getElementById("lineModalTitle");
  if (titleEl) {
    titleEl.setAttribute("data-i18n", "editProductLine");
    titleEl.textContent = productTranslations.en.editProductLine;
  }

  if (lineModal) lineModal.show();
}

function renderProductLines(activeLineId) {
  const container = document.getElementById("productLinesAccordion");
  if (!container) return;
  container.replaceChildren();

  const allLines = window.store.productLines.getAll();
  const currentUser = window.checkAuth ? window.checkAuth() : null;
  const role = window.normalizeRole
    ? window.normalizeRole(currentUser?.role)
    : (currentUser?.role || "").toLowerCase();

  let productLines = allLines;
  if (!currentUser || !currentUser.id) {
    productLines = [];
  } else if (role !== "admin") {
    const isPM = window.isPMRole ? window.isPMRole(currentUser) : (role === "product_manager" || role === "pm");
    if (isPM) {
      const userLines = typeof window.getUserLines === "function"
        ? window.getUserLines(currentUser.id)
        : allLines.filter((l) => l.id === currentUser.lineId || (Array.isArray(currentUser.lineIds) && currentUser.lineIds.includes(l.id)));
      const allowedIds = userLines.map((l) => l.id);
      productLines = allLines.filter((l) => allowedIds.includes(l.id));
    } else {
      productLines = [];
    }
  }

  if (productLines.length === 0) {
    container.innerHTML = `<div class="p-4 text-center text-muted">No product lines found.</div>`;
    return;
  }

  const canManageLine = role === "admin";
  const chunks = [];
  productLines.forEach((line, index) => {
    const isExpanded = (activeLineId && line.id === activeLineId) ? "true" : "false";
    const collapseClass = isExpanded === "true" ? "show" : "";
    const buttonClass = isExpanded === "true" ? "" : "collapsed";

    let productsHtml = "";
    if (line.products && line.products.length > 0) {
      productsHtml = `
        <!-- Desktop Table View (>= 768px) -->
        <div class="d-none d-md-block table-responsive mt-2">
            <table class="table table-hover align-middle mb-0">
                <thead class="product-table-head">
                    <tr>
                        <th data-i18n="productName">Product Name</th>
                        <th data-i18n="form">Form</th>
                        <th data-i18n="price">Value</th>
                        <th class="text-end" data-i18n="actions">Actions</th>
                    </tr>
                </thead>
                <tbody>
                    ${line.products.map((prod) => `
                        <tr>
                            <td class="fw-bold product-name-cell">${window.escapeHtml(prod.name)}</td>
                            <td><span class="badge product-form-badge">${window.escapeHtml(prod.form)}</span></td>
                            <td>${prod.price !== undefined && prod.price !== null && prod.price !== "" ? `<span class="fw-semibold text-success">${Number(prod.price).toLocaleString()} EGP</span>` : '<span class="text-muted">—</span>'}${prod.cutPoint ? ` <span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle" style="font-size:0.7em;"><svg class="badge-svg-icon" viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg> CP: ${Number(prod.cutPoint)}</span>` : ""}</td>
                            <td class="text-end product-actions-cell">
                                ${canManageLine ? `<button type="button" class="btn btn-sm btn-outline-warning me-1" data-prod-action="brick-weights" data-line-id="${window.escapeHtml(line.id)}" data-prod-id="${window.escapeHtml(prod.id)}" title="Brick Weights"><svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M12 3v18"/><path d="M6 7l6-3 6 3"/><path d="m3 13 3-6 3 6a3 3 0 0 1-6 0"/><path d="m15 13 3-6 3 6a3 3 0 0 1-6 0"/><path d="M4 21h16"/></svg></button>
                                <button type="button" class="btn btn-sm btn-outline-info me-1" data-prod-action="transfer-product" data-line-id="${window.escapeHtml(line.id)}" data-prod-id="${window.escapeHtml(prod.id)}" title="Transfer Product">
                                    <i class="fas fa-right-left"></i>
                                </button>` : ""}
                                <button type="button" class="btn btn-sm btn-outline-primary me-1" data-prod-action="edit-product" data-line-id="${window.escapeHtml(line.id)}" data-prod-id="${window.escapeHtml(prod.id)}" title="Edit Product">
                                    <i class="fas fa-pen"></i>
                                </button>
                                <button type="button" class="btn btn-sm btn-outline-danger" data-prod-action="delete-product" data-line-id="${window.escapeHtml(line.id)}" data-prod-id="${window.escapeHtml(prod.id)}" title="Delete Product">
                                    <i class="fas fa-trash"></i>
                                </button>
                            </td>
                        </tr>
                    `).join("")}
                </tbody>
            </table>
        </div>

        <!-- Mobile Card List View (< 768px) -->
        <div class="d-md-none product-mobile-cards d-flex flex-column gap-2 mt-2">
            ${line.products.map((prod) => `
                <div class="product-mobile-card p-3 rounded-3 border d-flex justify-content-between align-items-center">
                    <div class="d-flex flex-column gap-1 pe-2" style="min-width: 0;">
                        <span class="fw-bold fs-6 text-truncate product-mobile-name">${window.escapeHtml(prod.name)}</span>
                        <div class="d-flex align-items-center gap-1 flex-wrap">
                            <span class="badge product-form-badge">${window.escapeHtml(prod.form)}</span>
                            ${prod.price !== undefined && prod.price !== null && prod.price !== "" ? `<span class="badge bg-success-subtle text-success border border-success-subtle fw-semibold">${Number(prod.price).toLocaleString()} EGP</span>` : ""}
                            ${prod.cutPoint ? `<span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle"><svg class="badge-svg-icon" viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg> CP: ${Number(prod.cutPoint)}</span>` : ""}
                        </div>
                    </div>
                    <div class="d-flex align-items-center gap-1 flex-shrink-0">
                        ${canManageLine ? `<button type="button" class="btn btn-sm btn-outline-warning rounded-circle" data-prod-action="brick-weights" data-line-id="${window.escapeHtml(line.id)}" data-prod-id="${window.escapeHtml(prod.id)}" title="Brick Weights" style="width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center; padding: 0;"><svg class="btn-svg-icon" style="margin:0;" viewBox="0 0 24 24"><path d="M12 3v18"/><path d="M6 7l6-3 6 3"/><path d="m3 13 3-6 3 6a3 3 0 0 1-6 0"/><path d="m15 13 3-6 3 6a3 3 0 0 1-6 0"/><path d="M4 21h16"/></svg></button>
                        <button type="button" class="btn btn-sm btn-outline-info rounded-circle" data-prod-action="transfer-product" data-line-id="${window.escapeHtml(line.id)}" data-prod-id="${window.escapeHtml(prod.id)}" title="Transfer Product" style="width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center; padding: 0;">
                            <i class="fas fa-right-left" style="font-size: 0.82rem;"></i>
                        </button>` : ""}
                        <button type="button" class="btn btn-sm btn-outline-primary rounded-circle" data-prod-action="edit-product" data-line-id="${window.escapeHtml(line.id)}" data-prod-id="${window.escapeHtml(prod.id)}" title="Edit Product" style="width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center; padding: 0;">
                            <i class="fas fa-pen" style="font-size: 0.82rem;"></i>
                        </button>
                        <button type="button" class="btn btn-sm btn-outline-danger rounded-circle" data-prod-action="delete-product" data-line-id="${window.escapeHtml(line.id)}" data-prod-id="${window.escapeHtml(prod.id)}" title="Delete Product" style="width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center; padding: 0;">
                            <i class="fas fa-trash" style="font-size: 0.82rem;"></i>
                        </button>
                    </div>
                </div>
            `).join("")}
        </div>
      `;
    } else {
      productsHtml = `<div class="text-center text-muted py-4"><i class="fas fa-box-open fs-3 d-block mb-1 opacity-50"></i>No products in this line yet.</div>`;
    }

    const freq = line.callFrequency || { classA: 4, classB: 3, classC: 1 };
    const manager = getLineManager(line);
    const managerDisplayName = manager
      ? (manager.name || manager.nameAr || "")
      : (line.lineManagerName || "Unassigned");

    let focusBannerHtml = "";
    if (line.cycleCampaignFocus && line.cycleCampaignFocus.active && line.cycleCampaignFocus.focusMessage) {
      let targetProdName = "";
      if (line.cycleCampaignFocus.targetProductId && Array.isArray(line.products)) {
        const tp = line.products.find(p => p.id === line.cycleCampaignFocus.targetProductId);
        if (tp) targetProdName = tp.name;
      }
      focusBannerHtml = `
        <div class="alert alert-info py-2 px-3 mb-3 d-flex align-items-center justify-content-between flex-wrap gap-2" style="border-radius: 10px; border-inline-start: 4px solid #2563eb; background: rgba(37, 99, 235, 0.08);">
          <div>
            <strong style="color: #1d4ed8;"><svg class="badge-svg-icon text-primary" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg> Current Cycle Campaign Focus:</strong>
            ${targetProdName ? `<span class="badge bg-primary ms-1"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg> ${window.escapeHtml(targetProdName)}</span>` : ""}
            <span class="ms-2" style="font-weight: 500;">${window.escapeHtml(line.cycleCampaignFocus.focusMessage)}</span>
          </div>
          <button type="button" class="btn btn-sm btn-outline-primary rounded-pill px-3" data-prod-action="campaign-focus" data-line-id="${window.escapeHtml(line.id)}">
            <i class="fas fa-pen"></i> Edit Focus
          </button>
        </div>
      `;
    }

    const html = `
            <div class="accordion-item border-0 border-bottom">
                <h2 class="accordion-header" id="heading${window.escapeHtml(line.id)}">
                    <div class="d-flex w-100">
                        <button class="accordion-button ${buttonClass} shadow-none" type="button" data-bs-toggle="collapse" data-bs-target="#collapse${window.escapeHtml(line.id)}" aria-expanded="${isExpanded}" aria-controls="collapse${window.escapeHtml(line.id)}">
                            <div class="d-flex justify-content-between align-items-center w-100 me-3 flex-wrap gap-2">
                                <div class="d-flex flex-column align-items-start gap-1">
                                    <div class="d-flex align-items-center flex-wrap gap-2">
                                        <span class="fw-bold fs-5 line-title">${window.escapeHtml(line.name)}</span>
                                        <span class="badge bg-primary rounded-pill">${line.products ? line.products.length : 0} <span data-i18n="products">Products</span></span>
                                    </div>
                                    <span class="badge line-freq-badge" title="Quarterly Target Call Frequency">
                                        <svg class="badge-svg-icon text-primary" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg> A: <strong>${Number(freq.classA ?? 4) || 0}</strong> | B: <strong>${Number(freq.classB ?? 3) || 0}</strong> | C: <strong>${Number(freq.classC ?? 1) || 0}</strong>
                                    </span>
                                </div>
                                <div class="line-manager-info small d-none d-sm-block">
                                    <i class="fas fa-id-badge"></i> <span data-i18n="manager">Manager</span>: <span class="line-manager-name">${window.escapeHtml(managerDisplayName)}</span>
                                </div>
                            </div>
                        </button>
                    </div>
                </h2>
                <div id="collapse${window.escapeHtml(line.id)}" class="accordion-collapse collapse ${collapseClass}" aria-labelledby="heading${window.escapeHtml(line.id)}" data-bs-parent="#productLinesAccordion">
                    <div class="accordion-body">
                        <!-- Modern Streamlined Toolbar -->
                        <div class="line-actions-toolbar d-flex align-items-center justify-content-between flex-wrap gap-2 mb-3 p-2 rounded-3">
                            <div class="d-flex align-items-center gap-2 flex-wrap">
                                <button type="button" class="btn btn-sm btn-primary d-inline-flex align-items-center gap-1 rounded-pill px-3 shadow-sm fw-semibold" data-prod-action="add-product" data-line-id="${window.escapeHtml(line.id)}">
                                    <i class="fas fa-circle-plus"></i> <span data-i18n="addProduct">${productTranslations.en.addProduct || "Add Product"}</span>
                                </button>
                                <button type="button" class="btn btn-sm btn-outline-info d-inline-flex align-items-center gap-1 rounded-pill px-3" data-prod-action="campaign-focus" data-line-id="${window.escapeHtml(line.id)}" title="Configure Cycle Campaign Focus">
                                    <i class="fas fa-bullseye"></i> <span data-i18n="cycleCampaignFocusBtn">${productTranslations.en.cycleCampaignFocusBtn}</span>
                                </button>
                            </div>
                            ${canManageLine ? `
                            <div class="d-flex align-items-center gap-2 ms-auto">
                                <button type="button" class="btn btn-sm btn-outline-secondary rounded-pill px-2 d-inline-flex align-items-center gap-1" data-prod-action="edit-line" data-line-id="${window.escapeHtml(line.id)}" title="Edit Line">
                                    <i class="fas fa-pen"></i> <span class="d-none d-sm-inline" data-i18n="editProductLine">${productTranslations.en.editProductLine || "Edit"}</span>
                                </button>
                                <button type="button" class="btn btn-sm btn-outline-danger rounded-pill px-2 d-inline-flex align-items-center gap-1" data-prod-action="delete-line" data-line-id="${window.escapeHtml(line.id)}" title="Delete Line">
                                    <i class="fas fa-trash"></i> <span class="d-none d-sm-inline" data-i18n="deleteLine">${productTranslations.en.deleteLine || "Delete"}</span>
                                </button>
                            </div>
                            ` : ""}
                        </div>
                        ${focusBannerHtml}
                        ${productsHtml}
                    </div>
                </div>
            </div>
        `;
    chunks.push(html);
  });

  container.innerHTML = chunks.join("");

  if (!container.dataset) container.dataset = {};
  if (!container.dataset.prodEventsBound && typeof container.addEventListener === "function") {
    container.dataset.prodEventsBound = "true";
    container.addEventListener("click", (e) => {
      const btn = e.target && e.target.closest ? e.target.closest("[data-prod-action]") : null;
      if (!btn) return;
      const action = btn.getAttribute("data-prod-action");
      const lineId = btn.getAttribute("data-line-id");
      const prodId = btn.getAttribute("data-prod-id");
      if (action === "brick-weights") openBrickWeightsModal(lineId, prodId);
      else if (action === "transfer-product") openTransferModal(lineId, prodId);
      else if (action === "edit-product") openEditProduct(lineId, prodId);
      else if (action === "delete-product") openDeleteModal("product", prodId, lineId);
      else if (action === "campaign-focus") openCampaignFocusModal(lineId);
      else if (action === "add-product") openAddProductModal(lineId);
      else if (action === "edit-line") openEditLine(lineId);
      else if (action === "delete-line") openDeleteModal("line", lineId);
    });
  }

  applyProductTranslations(currentLang);
}

function saveLine() {
  if (!canManageProductsAdmin()) {
    if (typeof showToast === "function") showToast("Permission Denied: Admin only.", "error");
    return;
  }
  const id = document.getElementById("lineId").value;
  const name = (document.getElementById("lineName").value || "").trim();
  const managerId = document.getElementById("lineManager").value;

  const rawFreqA = parseInt(document.getElementById("lineFreqA")?.value, 10);
  const rawFreqB = parseInt(document.getElementById("lineFreqB")?.value, 10);
  const rawFreqC = parseInt(document.getElementById("lineFreqC")?.value, 10);
  const freqA = isNaN(rawFreqA) ? 4 : Math.max(0, rawFreqA);
  const freqB = isNaN(rawFreqB) ? 3 : Math.max(0, rawFreqB);
  const freqC = isNaN(rawFreqC) ? 1 : Math.max(0, rawFreqC);

  if (!name) {
    const msg = "Please enter Line Name.";
    showToast(msg, "warning");
    return;
  }

  const manager = managerId
    ? (getActiveLineManagers().find((m) => m.id === managerId) ||
       (window.store && window.store.users && window.store.users.getById ? window.store.users.getById(managerId) : null))
    : null;
  const managerName = manager ? manager.name : (managerId ? "Unknown" : "Unassigned");

  const existing = id ? window.store.productLines.getById(id) : null;
  const prevManagerId = existing ? (existing.lineManagerId || null) : null;
  const lineIdToUse = id || generateUniqueProductId("line_");
  const lineObj = {
    ...(existing || {}),
    id: lineIdToUse,
    name,
    lineManagerId: managerId || null,
    lineManagerName: managerName,
    callFrequency: {
      classA: freqA,
      classB: freqB,
      classC: freqC,
    },
    status: existing ? (existing.status || "Active") : "Active",
    products: existing ? (existing.products || []) : [],
  };

  window.store.productLines.save(lineObj);

  if (!existing && window.store && window.store.areas && typeof window.store.areas.seedBricksForLine === "function") {
    window.store.areas.seedBricksForLine(lineIdToUse);
  }

  if (window.store && window.store.users) {
    const allUsers = window.store.users.getAll().slice();
    allUsers.forEach((u) => {
      if (!isLineManagerUser(u)) return;
      const prevLineIds = _prodUserLineIds(u).slice();
      let nextLineIds = prevLineIds.slice();
      let nextLineId = u.lineId || null;
      let userChanged = false;

      if (managerId && u.id === managerId) {
        if (!nextLineIds.includes(lineIdToUse)) {
          nextLineIds.push(lineIdToUse);
          userChanged = true;
        }
        if (nextLineId !== lineIdToUse) {
          nextLineId = lineIdToUse;
          userChanged = true;
        }
      } else if (prevManagerId && prevManagerId !== managerId && u.id === prevManagerId) {
        if (nextLineIds.includes(lineIdToUse)) {
          nextLineIds = nextLineIds.filter((lid) => lid !== lineIdToUse);
          if (nextLineId === lineIdToUse) nextLineId = nextLineIds[0] || null;
          userChanged = true;
        } else if (nextLineId === lineIdToUse) {
          nextLineId = null;
          userChanged = true;
        }
      }
      if (userChanged) {
        window.store.users.save({ ...u, lineId: nextLineId, lineIds: nextLineIds });
      }
    });
  }

  if (lineModal) lineModal.hide();
  renderProductLines(lineIdToUse);

  const successMsg = id ? "Product Line updated successfully." : "Product Line added successfully.";
  if (typeof showToast === "function") showToast(successMsg, "success");
}

function openAddProductModal(lineId) {
  if (!canManageLineOrProduct(lineId)) {
    if (typeof showToast === "function") showToast("Permission Denied.", "error");
    return;
  }
  const line = window.store.productLines.getById(lineId);
  if (!line) {
    const msg = "Target line not found.";
    showToast(msg, "error");
    return;
  }

  const form = document.getElementById("productForm");
  if (form) form.reset();

  document.getElementById("targetLineId").value = lineId;
  document.getElementById("productId").value = "";
  document.getElementById("productPrice").value = "";
  document.getElementById("productCutPoint").value = "";

  const titleEl = document.getElementById("productModalTitle");
  if (titleEl) {
    titleEl.setAttribute("data-i18n", "addProduct");
    titleEl.textContent = productTranslations.en.addProduct;
  }

  if (productModal) productModal.show();
}

function openEditProduct(lineId, prodId) {
  if (!canManageLineOrProduct(lineId)) {
    if (typeof showToast === "function") showToast("Permission Denied.", "error");
    return;
  }
  const line = window.store.productLines.getById(lineId);
  if (line && Array.isArray(line.products)) {
    const prod = line.products.find((p) => p.id === prodId);
    if (prod) {
      document.getElementById("targetLineId").value = lineId;
      document.getElementById("productId").value = prod.id;
      document.getElementById("productName").value = prod.name || "";
      const dosageEl = document.getElementById("productDosage");
      if (dosageEl) dosageEl.value = prod.dosage || "";
      document.getElementById("productFormSelect").value = prod.form || "Tablet";
      document.getElementById("productDescription").value = prod.description || "";
      document.getElementById("productPrice").value = prod.price !== undefined && prod.price !== null ? prod.price : "";
      document.getElementById("productCutPoint").value = prod.cutPoint ? prod.cutPoint : "";

      const titleEl = document.getElementById("productModalTitle");
      if (titleEl) {
        titleEl.setAttribute("data-i18n", "editProduct");
        titleEl.textContent = productTranslations.en.editProduct;
      }

      if (productModal) productModal.show();
    }
  }
}

function saveProduct() {
  const user = (window.checkAuth && window.checkAuth()) || {};
  const isPM = window.isPMRole ? window.isPMRole(user) : (user.role === "product_manager" || user.role === "pm");
  const isAdmin = window.hasAnyRole ? window.hasAnyRole(["admin"], user) : user.role === "admin";
  if (!isAdmin && !isPM) {
    if (typeof showToast === "function") showToast("Permission Denied: Admin or Product Manager only.", "error");
    return;
  }
  const targetLineId = document.getElementById("targetLineId").value;
  if (isPM && !isAdmin) {
    const userLines = typeof window.getUserLines === "function"
      ? window.getUserLines(user.id).map((l) => l.id)
      : _prodUserLineIds(user);
    if (!targetLineId || !userLines.includes(targetLineId)) {
      if (typeof showToast === "function") showToast("Permission Denied: You can only manage your line.", "error");
      return;
    }
  }
  const prodId = document.getElementById("productId").value;
  const name = (document.getElementById("productName").value || "").trim();
  const dosageEl = document.getElementById("productDosage");
  const dosage = dosageEl ? dosageEl.value.trim() : "";
  const form = document.getElementById("productFormSelect").value;
  const description = (document.getElementById("productDescription").value || "").trim();
  const priceInput = (document.getElementById("productPrice").value || "").trim();
  let price = null;
  if (priceInput !== "") {
    const parsedPrice = parseFloat(priceInput);
    if (isNaN(parsedPrice) || parsedPrice < 0) {
      if (typeof showToast === "function") showToast("Please enter a valid non-negative product price.", "warning");
      return;
    }
    price = parsedPrice;
  }
  const cutPointInput = document.getElementById("productCutPoint").value;
  const parsedCp = cutPointInput === "" ? 0 : parseInt(cutPointInput, 10);
  const cutPoint = isNaN(parsedCp) ? 0 : Math.max(0, parsedCp);

  if (!targetLineId) {
    const msg = "Error: Target Line not identified.";
    showToast(msg, "error");
    return;
  }

  if (!name) {
    const msg = "Please enter Product Name.";
    showToast(msg, "warning");
    return;
  }

  const line = window.store.productLines.getById(targetLineId);
  if (!line) {
    const msg = "Target line not found.";
    showToast(msg, "error");
    return;
  }

  if (!Array.isArray(line.products)) line.products = [];

  const isDuplicate = line.products.some(
    (p) => p.id !== prodId &&
           p.name.trim().toLowerCase() === name.toLowerCase()
  );
  if (isDuplicate) {
    const msg = "This product already exists in this line.";
    showToast(msg, "warning");
    return;
  }

  let cutPointChanged = false;
  if (prodId) {
    const prod = line.products.find((p) => p.id === prodId);
    if (!prod) {
      if (typeof showToast === "function") showToast("Product not found.", "error");
      return;
    }
    cutPointChanged = (Number(prod.cutPoint) || 0) !== cutPoint;
    prod.name = name;
    if (dosage) {
      prod.dosage = dosage;
    } else {
      delete prod.dosage;
    }
    prod.form = form;
    prod.description = description;
    prod.price = price;
    prod.cutPoint = cutPoint;
  } else {
    cutPointChanged = cutPoint > 0;
    const newProd = {
      id: generateUniqueProductId("prod_"),
      name,
      form,
      description,
      price,
      cutPoint,
    };
    if (dosage) newProd.dosage = dosage;
    line.products.push(newProd);
  }

  window.store.productLines.save(line);
  if (
    cutPointChanged &&
    window.store &&
    window.store.distributorSales &&
    typeof window.store.distributorSales.applyCutPointAndBulk === "function"
  ) {
    window.store.distributorSales.applyCutPointAndBulk();
  }
  if (productModal) productModal.hide();
  renderProductLines(targetLineId);

  const successMsg = prodId ? "Product updated successfully." : "Product added to line successfully.";
  if (typeof showToast === "function") showToast(successMsg, "success");
}

function openCampaignFocusModal(lineId) {
  const line = window.store.productLines.getById(lineId);
  if (!line) return;

  const user = (window.checkAuth && window.checkAuth()) || {};
  const isPM = window.isPMRole ? window.isPMRole(user) : (user.role === "product_manager" || user.role === "pm");
  const isAdmin = window.hasAnyRole ? window.hasAnyRole(["admin"], user) : user.role === "admin";
  if (!isAdmin && !isPM) {
    if (typeof showToast === "function") showToast("Permission Denied.", "error");
    return;
  }
  if (isPM && !isAdmin) {
    const userLines = typeof window.getUserLines === "function"
      ? window.getUserLines(user.id).map((l) => l.id)
      : _prodUserLineIds(user);
    if (!userLines.includes(lineId)) {
      if (typeof showToast === "function") showToast("Permission Denied: You can only configure your assigned line.", "error");
      return;
    }
  }

  document.getElementById("focusLineId").value = lineId;
  const prodSelect = document.getElementById("focusTargetProductSelect");
  const genOpt = productTranslations.en?.focusGeneralProduct || "-- General / All Line Products --";

  prodSelect.innerHTML = `<option value="">${genOpt}</option>`;
  if (Array.isArray(line.products)) {
    line.products.forEach((p) => {
      prodSelect.innerHTML += `<option value="${window.escapeHtml(p.id)}">${window.escapeHtml(p.name)}</option>`;
    });
  }

  const focus = line.cycleCampaignFocus || {};
  document.getElementById("focusActiveToggle").checked = !!focus.active;
  prodSelect.value = focus.targetProductId || "";
  document.getElementById("focusMessageInput").value = focus.focusMessage || "";

  if (campaignFocusModal) campaignFocusModal.show();
}

function saveCampaignFocus() {
  const lineId = document.getElementById("focusLineId").value;
  const line = window.store.productLines.getById(lineId);
  if (!line) return;

  const user = (window.checkAuth && window.checkAuth()) || {};
  const isPM = window.isPMRole ? window.isPMRole(user) : (user.role === "product_manager" || user.role === "pm");
  const isAdmin = window.hasAnyRole ? window.hasAnyRole(["admin"], user) : user.role === "admin";
  if (!isAdmin && !isPM) {
    if (typeof showToast === "function") showToast("Permission Denied.", "error");
    return;
  }
  if (isPM && !isAdmin) {
    const userLines = typeof window.getUserLines === "function"
      ? window.getUserLines(user.id).map((l) => l.id)
      : _prodUserLineIds(user);
    if (!lineId || !userLines.includes(lineId)) {
      if (typeof showToast === "function") showToast("Permission Denied: You can only configure your assigned line.", "error");
      return;
    }
  }

  const active = document.getElementById("focusActiveToggle").checked;
  const targetProductId = document.getElementById("focusTargetProductSelect").value;
  const focusMessage = (document.getElementById("focusMessageInput").value || "").trim();

  const _cfNow = (typeof window.getSystemDate === "function" ? window.getSystemDate() : new Date());
  line.cycleCampaignFocus = {
    active,
    targetProductId,
    focusMessage,
    updatedAt: _cfNow.toISOString(),
    updatedBy: user.name || user.username || "Manager"
  };

  window.store.productLines.save(line);

  if (campaignFocusModal) campaignFocusModal.hide();
  renderProductLines(lineId);

  const msg = "Cycle Campaign Focus saved successfully.";
  if (typeof showToast === "function") showToast(msg, "success");
}

window.openAddLineModal = openAddLineModal;
window.openEditLine = openEditLine;
window.openAddProductModal = openAddProductModal;
window.openEditProduct = openEditProduct;
window.openCampaignFocusModal = openCampaignFocusModal;
window.saveCampaignFocus = saveCampaignFocus;

function openDeleteModal(type, targetId, lineId = null) {
  if (type === "line") {
    if (!canManageProductsAdmin()) {
      if (typeof showToast === "function") showToast("Permission Denied: Admin only.", "error");
      return;
    }
  } else if (!canManageLineOrProduct(lineId)) {
    if (typeof showToast === "function") showToast("Permission Denied.", "error");
    return;
  }
  const tEl = document.getElementById("deleteTargetType");
  const idEl = document.getElementById("deleteTargetId");
  const lEl = document.getElementById("deleteTargetLineId");
  if (tEl) tEl.value = type;
  if (idEl) idEl.value = targetId;
  if (lEl) lEl.value = lineId || "";
  if (deleteModal) deleteModal.show();
}

function confirmDelete() {
  const user = (window.checkAuth && window.checkAuth()) || {};
  const isPM = window.isPMRole ? window.isPMRole(user) : (user.role === "product_manager" || user.role === "pm");
  const isAdmin = window.hasAnyRole ? window.hasAnyRole(["admin"], user) : user.role === "admin";
  const type = document.getElementById("deleteTargetType").value;
  const targetId = document.getElementById("deleteTargetId").value;
  const lineId = document.getElementById("deleteTargetLineId").value;

  if (!isAdmin && !(isPM && type === "product")) {
    if (typeof showToast === "function") showToast("Permission Denied: Admin only.", "error");
    return;
  }
  if (isPM && !isAdmin && type === "product") {
    if (!canManageLineOrProduct(lineId)) {
      if (typeof showToast === "function") showToast("Permission Denied: You can only delete products in your line.", "error");
      return;
    }
  }

  if (type === "line") {
    if (window.store && window.store.productLines) {
      window.store.productLines.delete(targetId);
    } else if (window.MASTER_DATA && window.MASTER_DATA.productLines) {
      window.MASTER_DATA.productLines = window.MASTER_DATA.productLines.filter(l => l.id !== targetId);
      if (typeof window.saveDataToStorage === "function") window.saveDataToStorage();
      document.dispatchEvent(new CustomEvent("pharma:store:changed", { detail: { entity: "productLines", action: "delete", payload: { id: targetId } } }));
    }

    // Clean up deleted line assignment from users (clone before save so store.users.save detects changes)
    if (window.store && window.store.users) {
      const allUsers = window.store.users.getAll().slice();
      allUsers.forEach((u) => {
        let changed = false;
        let nextLineIds = Array.isArray(u.lineIds) ? u.lineIds.slice() : u.lineIds;
        let nextLineId = u.lineId;
        if (Array.isArray(nextLineIds) && nextLineIds.includes(targetId)) {
          nextLineIds = nextLineIds.filter((id) => id !== targetId);
          changed = true;
        }
        if (nextLineId === targetId) {
          nextLineId = Array.isArray(nextLineIds) ? (nextLineIds[0] || null) : null;
          changed = true;
        }
        if (changed) {
          window.store.users.save({ ...u, lineId: nextLineId, lineIds: nextLineIds });
        }
      });
    }

    // Clean up bulkWeights belonging to this deleted line
    if (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.bulkWeights)) {
      window.MASTER_DATA.bulkWeights = window.MASTER_DATA.bulkWeights.filter((w) => w.lineId !== targetId);
      if (typeof window.saveDataToStorage === "function") window.saveDataToStorage();
    }

    // Clean up bulk-mode pharmacyOverrides referencing this deleted line
    if (window.store && window.store.pharmacyOverrides) {
      const overridesForLine = window.store.pharmacyOverrides.getAll().filter((o) => o && o.lineId === targetId);
      overridesForLine.forEach((o) => window.store.pharmacyOverrides.delete(o.id));
    }

    // Clean up deleted line assignment from areas to prevent orphaned areas
    if (window.store && window.store.areas) {
      let fallbackLineId = (typeof window.store.areas._defaultLineId === "function" && window.store.areas._defaultLineId()) || null;
      if (fallbackLineId === targetId) {
        const remLines = window.store.productLines ? window.store.productLines.getAll().filter((l) => l.id !== targetId) : [];
        fallbackLineId = remLines.length > 0 ? remLines[0].id : null;
      }
      const allAreas = window.store.areas.getAll().slice();
      allAreas.forEach((a) => {
        if (a.lineId === targetId) {
          window.store.areas.save({ ...a, lineId: fallbackLineId });
        }
      });
    }
    if (window.store && window.store.distributorSales && typeof window.store.distributorSales.applyCutPointAndBulk === "function") {
      window.store.distributorSales.applyCutPointAndBulk();
    }
  } else if (type === "product") {
    if (window.store && window.store.productLines && lineId) {
      const line = window.store.productLines.getById(lineId);
      if (line && Array.isArray(line.products)) {
        line.products = line.products.filter((p) => p.id !== targetId);
        if (line.cycleCampaignFocus && line.cycleCampaignFocus.targetProductId === targetId) {
          line.cycleCampaignFocus.targetProductId = "";
        }
        window.store.productLines.save(line);
      }
    }
    if (window.store && window.store.bulkWeights && typeof window.store.bulkWeights.saveAll === "function") {
      window.store.bulkWeights.saveAll(targetId, []);
    }
    if (window.store && window.store.distributorSales && typeof window.store.distributorSales.applyCutPointAndBulk === "function") {
      window.store.distributorSales.applyCutPointAndBulk();
    }
  }

  if (deleteModal) deleteModal.hide();
  renderProductLines(type === "product" ? lineId : undefined);
  if (typeof showToast === "function") {
    showToast(type === "line" ? "Product Line deleted successfully." : "Product deleted successfully.", "info");
  }
}

function openTransferModal(lineId, productId) {
  if (!canManageProductsAdmin()) {
    if (typeof showToast === "function") showToast("Permission Denied: Admin only.", "error");
    return;
  }
  const sourceLine = window.store.productLines.getById(lineId);
  if (!sourceLine || !sourceLine.products) return;

  const prod = sourceLine.products.find((p) => p.id === productId);
  if (!prod) return;

  document.getElementById("transferSourceLineId").value = lineId;
  document.getElementById("transferProductId").value = productId;
  document.getElementById("transferProductName").value = `${prod.name}${prod.form ? " (" + prod.form + ")" : ""}`;
  document.getElementById("transferCurrentLineName").value = sourceLine.name;

  const selectEl = document.getElementById("transferTargetLineSelect");
  if (!selectEl) return;

  const placeholder = "-- Select Target Line --";
  let optionsHtml = `<option value="" disabled selected>${placeholder}</option>`;
  window.store.productLines.getAll().forEach((l) => {
    if (l.id !== lineId) {
      optionsHtml += `<option value="${window.escapeHtml(l.id)}">${window.escapeHtml(l.name)} (${l.products ? l.products.length : 0} products)</option>`;
    }
  });
  selectEl.innerHTML = optionsHtml;

  const modalEl = document.getElementById("transferProductModal");
  if (modalEl && typeof bootstrap !== "undefined" && bootstrap.Modal) {
    if (!transferProductModal) {
      transferProductModal = bootstrap.Modal.getInstance(modalEl) || new bootstrap.Modal(modalEl);
    }
    transferProductModal.show();
  }
}

function confirmTransferProduct() {
  if (!canManageProductsAdmin()) {
    if (typeof showToast === "function") showToast("Permission Denied: Admin only.", "error");
    return;
  }
  const sourceLineId = document.getElementById("transferSourceLineId").value;
  const productId = document.getElementById("transferProductId").value;
  const targetLineId = document.getElementById("transferTargetLineSelect").value;

  if (!targetLineId) {
    showToast("Please select a destination line.", "warning");
    return;
  }

  if (sourceLineId === targetLineId) {
    showToast(productTranslations.en.transferErrorSameLine, "warning");
    return;
  }

  const sourceLine = window.store.productLines.getById(sourceLineId);
  const targetLine = window.store.productLines.getById(targetLineId);

  if (!sourceLine || !targetLine || !sourceLine.products) return;

  const prodIndex = sourceLine.products.findIndex((p) => p.id === productId);
  if (prodIndex === -1) return;

  const candidateProd = sourceLine.products[prodIndex];
  if (!Array.isArray(targetLine.products)) targetLine.products = [];
  const dupInTarget = targetLine.products.some(
    (p) => p && String(p.name || "").trim().toLowerCase() === String(candidateProd.name || "").trim().toLowerCase()
  );
  if (dupInTarget) {
    if (typeof showToast === "function") showToast("A product with this name already exists in the destination line.", "warning");
    return;
  }

  const [productToMove] = sourceLine.products.splice(prodIndex, 1);
  if (sourceLine.cycleCampaignFocus && sourceLine.cycleCampaignFocus.targetProductId === productId) {
    sourceLine.cycleCampaignFocus.targetProductId = "";
  }
  targetLine.products.push(productToMove);

  window.store.productLines.save(sourceLine);
  window.store.productLines.save(targetLine);

  // Clear old-line brick weights for the transferred product
  if (window.store && window.store.bulkWeights && typeof window.store.bulkWeights.saveAll === "function") {
    window.store.bulkWeights.saveAll(productId, []);
  }

  // Update product line in distributor sales records & re-match areas/bulk for the new line
  if (window.store && window.store.distributorSales) {
    let salesUpdated = false;
    window.store.distributorSales.getAll().forEach((row) => {
      if (row.productId === productId) {
        row.lineId = targetLineId;
        salesUpdated = true;
      }
    });
    if (salesUpdated) {
      if (typeof window.store.distributorSales.applyAreaMatching === "function") {
        window.store.distributorSales.applyAreaMatching(true, false);
      }
      if (typeof window.store.distributorSales.applyCutPointAndBulk === "function") {
        window.store.distributorSales.applyCutPointAndBulk(true);
      } else if (typeof window.saveSalesDataToStorage === "function") {
        window.saveSalesDataToStorage();
      }
    }
  }

  // Update or clean up target quotas for transferred product
  if (window.store && window.store.targets) {
    const _pNow = (window.getSystemDate && window.getSystemDate()) || new Date();
    const currentMonth = (typeof window.getSystemTodayStr === "function" ? window.getSystemTodayStr() : `${_pNow.getFullYear()}-${String(_pNow.getMonth() + 1).padStart(2, "0")}-${String(_pNow.getDate()).padStart(2, "0")}`).slice(0, 7);
    const allTargets = window.store.targets.getAll();
    const activeTargetsForOldReps = allTargets.filter((t) => t.productId === productId && (!t.month || t.month >= currentMonth));
    if (activeTargetsForOldReps.length > 0) {
      activeTargetsForOldReps.forEach((t) => window.store.targets.delete(t.id));
      if (typeof window.saveDataToStorage === "function") {
        window.saveDataToStorage();
      }
    }
  }

  if (transferProductModal) transferProductModal.hide();
  renderProductLines(targetLineId);

  const successMsg = "Product transferred successfully. Quotas removed from old line reps; please set new targets for the new line reps in Reports.";
  if (typeof showToast === "function") showToast(successMsg, "info");
}

function toggleLanguage() {
  currentLang = "en";
  document.documentElement.lang = "en";
  document.documentElement.dir = "ltr";
  applyProductTranslations("en");
}

if (typeof window.translations !== "undefined") {
  if (window.translations.en && productTranslations.en) Object.assign(window.translations.en, productTranslations.en);
}

function applyProductTranslations(lang) {
  if (typeof window.applyTranslations === "function") window.applyTranslations("en");
  
  const t = productTranslations.en;
  if (!t) return;

  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (t[key]) el.textContent = t[key];
  });

  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    const key = el.getAttribute("data-i18n-placeholder");
    if (t[key]) el.placeholder = t[key];
  });
}

// ============================================================================
// Brick Weights Modal Controller
// ============================================================================

let brickWeightsModal = null;

function openBrickWeightsModal(lineId, prodId) {
  if (!canManageProductsAdmin()) {
    if (typeof showToast === "function") showToast("Permission Denied: Admin only.", "error");
    return;
  }
  const line = window.store.productLines.getById(lineId);
  if (!line || !Array.isArray(line.products)) return;
  const prod = line.products.find((p) => p.id === prodId);
  if (!prod) return;

  document.getElementById("brickWeightsProductId").value = prodId;
  document.getElementById("brickWeightsLineId").value = lineId;
  document.getElementById("brickWeightsProdName").textContent = prod.name;

  populateBrickWeightsTable(lineId, prodId);

  if (!brickWeightsModal && typeof bootstrap !== "undefined" && bootstrap.Modal) {
    const el = document.getElementById("brickWeightsModal");
    if (el) brickWeightsModal = new bootstrap.Modal(el);
  }
  if (brickWeightsModal) brickWeightsModal.show();
}

function populateBrickWeightsTable(lineId, productId) {
  const tbody = document.getElementById("brickWeightsTbody");
  if (!tbody) return;
  tbody.replaceChildren();

  // Get all areas for this line
  const areas = window.store && window.store.areas ? window.store.areas.getByLine(lineId) : [];
  // Get existing weights for this product
  const existingWeights = window.store && window.store.bulkWeights
    ? window.store.bulkWeights.getByProduct(productId)
    : [];

  areas.forEach((area) => {
    const existing = existingWeights.find((w) => w.areaId === area.id);
    const weight = existing ? existing.weight : 0;
    const rep = area.repId ? (window.store.users.getById(area.repId)) : null;
    const isRepInactive = !rep || ["inactive", "suspended", "disabled"].includes(String(rep.status || "").toLowerCase().trim());
    const repName = isRepInactive ? "Vacant" : rep.name;

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${window.escapeHtml(area.name)}</td>
      <td><code>${window.escapeHtml(area.code || "—")}</code></td>
      <td>${window.escapeHtml(repName)}</td>
      <td>
        <input type="number" class="form-control form-control-sm bw-weight-input"
               data-area-id="${window.escapeHtml(area.id)}" data-line-id="${window.escapeHtml(area.lineId || lineId)}"
               value="${Number(weight) || 0}" min="0" max="100" step="0.01">
      </td>
    `;
    tbody.appendChild(tr);
  });

  if (!tbody.dataset) tbody.dataset = {};
  if (!tbody.dataset.bwBound && typeof tbody.addEventListener === "function") {
    tbody.dataset.bwBound = "true";
    tbody.addEventListener("input", (e) => {
      if (e.target && e.target.classList && e.target.classList.contains("bw-weight-input")) {
        updateBrickWeightsTotal();
      }
    });
  }

  updateBrickWeightsTotal();
}

function updateBrickWeightsTotal() {
  const inputs = document.querySelectorAll(".bw-weight-input");
  let total = 0;
  inputs.forEach((inp) => { total += parseFloat(inp.value) || 0; });
  const el = document.getElementById("brickWeightsTotalPct");
  if (el) el.textContent = total.toFixed(2) + "%";
}

function saveBrickWeights() {
  if (!canManageProductsAdmin()) {
    if (typeof showToast === "function") showToast("Permission Denied: Admin only.", "error");
    return;
  }
  const productId = document.getElementById("brickWeightsProductId").value;
  if (!productId) return;

  const inputs = document.querySelectorAll(".bw-weight-input");
  const entries = [];
  let totalWeight = 0;
  inputs.forEach((inp) => {
    const areaId = inp.getAttribute("data-area-id");
    const lineId = inp.getAttribute("data-line-id");
    const weight = Math.max(0, parseFloat(inp.value) || 0);
    totalWeight += weight;
    entries.push({ areaId, weight, lineId });
  });

  // Total must equal 100% (within floating-point tolerance) or 0% to reset weights
  if (entries.length > 0 && Math.abs(totalWeight) > 0.01 && Math.abs(totalWeight - 100) > 0.01) {
    if (typeof showToast === "function") {
      showToast(`Total brick weights must equal 100% (or 0% to reset). Current total: ${totalWeight.toFixed(2)}%`, "warning");
    }
    return;
  }

  if (window.store && window.store.bulkWeights) {
    window.store.bulkWeights.saveAll(productId, entries);
  }

  // Recalculate Bulk distribution
  if (window.store && window.store.distributorSales &&
      typeof window.store.distributorSales.applyCutPointAndBulk === "function") {
    window.store.distributorSales.applyCutPointAndBulk();
  }

  if (brickWeightsModal) brickWeightsModal.hide();

  if (typeof showToast === "function") {
    showToast(productTranslations.en.brickWeightsSaved || "Saved.", "success");
  }
}

// Attach saveBrickWeights to button
document.addEventListener("DOMContentLoaded", () => {
  const saveBtn = document.getElementById("saveBrickWeightsBtn");
  if (saveBtn) saveBtn.addEventListener("click", saveBrickWeights);
});

// Make modals and actions globally accessible
window.openBrickWeightsModal = openBrickWeightsModal;
window.openTransferModal = openTransferModal;
window.confirmTransferProduct = confirmTransferProduct;
window.openDeleteModal = openDeleteModal;
window.confirmDelete = confirmDelete;
window.saveLine = saveLine;
window.saveProduct = saveProduct;
window.saveBrickWeights = saveBrickWeights;