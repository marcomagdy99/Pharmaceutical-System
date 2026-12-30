/**
 * @file distributors.js
 * @description Distributor Management Logic, backed by the central store
 * (window.store.distributors -- see store.js). Mirrors areas.js's pattern
 * but Distributors don't get assigned to a rep; this is just the source
 * list that the (future) sales-sheet import mapping will reference by id.
 */

const LEGACY_DIST_MAP = {
  dist1: "dist_1790626000001",
  dist2: "dist_1790626000002",
  dist3: "dist_1790626000003",
};

function normalizeDistributorId(distId) {
  return (distId && LEGACY_DIST_MAP[distId]) || distId;
}

function isDistributorAdmin(user) {
  const u = user || (window.checkAuth && window.checkAuth());
  if (!u || !u.role) return false;
  const norm = typeof window.normalizeRole === "function" ? window.normalizeRole(u.role) : String(u.role).toLowerCase().trim();
  return norm === "admin" || norm === "administrator";
}

function detectHeaderRowIndex(rows, inspectLimit = 15) {
  let headerRowIndex = 0;
  let maxColsCount = 0;
  const limit = Math.min(inspectLimit, rows.length);
  for (let i = 0; i < limit; i++) {
    const row = rows[i];
    if (Array.isArray(row)) {
      const filledCount = row.filter(
        (c) => c !== null && c !== undefined && String(c).trim() !== "",
      ).length;
      if (filledCount > maxColsCount) {
        maxColsCount = filledCount;
        headerRowIndex = i;
      }
    }
  }
  return { headerRowIndex, headerRow: rows[headerRowIndex] || [] };
}

window.isDistributorAdmin = isDistributorAdmin;
window.normalizeDistributorId = normalizeDistributorId;
window.detectHeaderRowIndex = detectHeaderRowIndex;

let distributorModal = null;
let deleteModal = null;

// parseSalesNumber and parseDateStrict are provided globally by app.js
let mappingModal = null;
let mappingTargetDistId = null;
let mappingDetectedHeaders = [];

const distributorTranslations = {
  en: {
    distributor_management: "Distributor Management",
    total_distributors: "Total Distributors",
    add_distributor: "Add Distributor",
    search_distributors: "Search by name...",
    distributor_name: "Distributor Name",
    actions: "Actions",
    no_distributors_found: "No Distributors Found",
    no_distributors_desc:
      "Add your first distributor to start mapping their sales sheets.",
    cancel: "Cancel",
    save: "Save",
    edit: "Edit",
    delete: "Delete",
    confirm_delete: "Confirm Delete",
    delete_distributor_msg: "Are you sure you want to delete this distributor?",
    mapping_status: "Sheet Mapping",
    mapped: "Mapped",
    not_configured: "Not Configured",
    configure_mapping: "Configure Sheet Mapping",
    edit_mapping: "Edit Mapping",
    configure: "Configure",
    upload_sample_sheet: "Upload a Sample Sheet",
    upload_sample_sheet_desc:
      "Upload one real sheet from this distributor. We'll only read its column headers -- no sales data is imported at this step.",
    assign_columns: "Assign Each Column",
    assign_columns_desc:
      "For every column detected in the sheet, choose what it represents. Product and Sales Value are required; the rest are optional.",
    detected_column: "Detected Column",
    represents: "Represents",
    upload_different_sheet: "Upload a different sample instead",
    save_mapping: "Save Mapping",
    role_ignore: "-- Ignore this column --",
    role_product: "Product / Medicine Name",
    role_value: "Sales Value (Amount)",
    role_quantity: "Quantity / Units Pulled",
    role_date: "Transaction Date (optional)",
    role_area: "Area / Territory (raw text)",
    role_pharmacy: "Pharmacy / Client Name",
    role_pharmacy_code: "Pharmacy / Client Code",
    supply_type: "Supply Type",
    supply_type_hint:
      'Commercial and Tender business from the same wholesaler (e.g. "Ibn Sina" vs "Tender Ibn Sina") are separate distributor entries.',
    type_commercial: "Commercial / Trade",
    type_tender: "Tender / Institutional",
    unmatched_territories: "Unmatched Territories",
    unmatched_territories_desc:
      "Raw territory text from imported sheets that isn't linked to a real Area yet. Link each one once to attribute those sales to the right rep.",
    raw_territory_text: "Raw Text",
    affected_rows: "Rows",
    link_to_area: "Link to Area",
    select_area: "-- Select Area --",
    link: "Link",
    linked_successfully:
      "Territory linked and matching sales attributed to the rep.",
    select_area_first: "Select an Area first.",
    unmatched_products: "Unmatched Products",
    unmatched_products_desc:
      "Raw product text from imported sheets that isn't linked to a real product yet. Link each one once to attribute those sales to the right product Line.",
    raw_product_text: "Raw Text",
    link_to_product: "Link to Product",
    select_product: "-- Select Product --",
    product_linked_successfully:
      "Product linked and matching sales attributed to its Line.",
    select_product_first: "Select a product first.",
    import_history: "Import History",
    import_history_desc:
      "Every sheet uploaded so far. Deleting a batch removes all the sales rows it created -- use this to undo a mistaken upload (wrong distributor, wrong file, etc.).",
    import_month: "Month",
    import_file: "File",
    import_uploaded_at: "Uploaded",
    no_imports_yet: "No sheets uploaded yet.",
    confirm_delete_batch: "Delete this import? This will permanently remove",
    confirm_delete_batch_suffix: "sales rows. This cannot be undone.",
    batch_deleted: "Import deleted.",
    tab_distributors_mapping: "Distributors & Mapping",
    tab_sales_import: "Upload Sales Sheets",
    upload_sales_title: "Upload Monthly Sales Sheet",
    upload_sales_desc:
      "Select the distributor, month, and year, then upload the official sales spreadsheet.",
    select_distributor: "-- Select Distributor --",
    label_month: "Month",
    label_year: "Year",
    upload_excel_btn: "Upload Excel Sheet",
    active_aliases_title: "Active Mapped Aliases",
    active_aliases_desc:
      "View and manage territory and product aliases mapped to distributors. Unlink any accidental mapping with one click.",
    tab_mapped_territories: "Territories",
    tab_mapped_products: "Products",
    mapped_to_area: "Mapped Area",
    mapped_to_product: "Mapped Product (Line)",
    unlink: "Unlink",
    no_mapped_territories: "No territory aliases mapped yet.",
    no_mapped_products: "No product aliases mapped yet.",
    edit_alias: "Edit Mapping",
    edit_territory_mapping: "Edit Territory Mapping",
    edit_product_mapping: "Edit Product Mapping",
    currently_mapped_to: "Currently Mapped To",
    select_new_target: "Select New Target",
    alias_updated_successfully:
      "Mapping updated and sales re-attributed successfully.",
    raw_sheet_text: "Raw Sheet Text",
    save_changes: "Save Changes",
    tab_pharmacy_overrides: "Pharmacy Overrides",
    pharmacy_overrides_title: "Pharmacy Territory Overrides",
    pharmacy_overrides_desc:
      "Route specific pharmacies to a custom territory regardless of the raw brick text in distributor sheets.",
    btn_add_pharmacy_override: "Add Pharmacy Override",
    add_pharmacy_override: "Add Pharmacy Territory Override",
    edit_pharmacy_override: "Edit Pharmacy Territory Override",
    target_area: "Target Territory / Area *",
    col_pharmacy_code: "Pharmacy Code",
    col_pharmacy_name: "Pharmacy Name",
    col_rep: "Assigned Rep",
    col_effective_period: "Effective Scope",
    scope_all_history: "All Time (Full)",
    scope_from_month: "From {month} onwards",
    scope_future_only: "Future Imports Only",
    no_pharmacy_overrides: "No pharmacy territory overrides configured yet.",
    save_override: "Save Override",
    confirm_delete_override:
      "Are you sure you want to remove this pharmacy override? Matching sales will revert to standard territory matching.",
    override_saved_success:
      "Pharmacy override saved. {count} sales rows updated.",
    override_deleted_success:
      "Pharmacy override deleted. {count} sales rows reverted.",
  },
};

function getDistributorsList() {
  return (window.store && window.store.distributors.getAll()) || [];
}

function resolveDistributorItem(distId, distList) {
  if (!distId) return null;
    const targetId = normalizeDistributorId(distId) || distId;
  const list = distList || getDistributorsList();
  return (
    list.find((d) => d.id === targetId || d.id === distId) ||
    (window.store && window.store.distributors && window.store.distributors.getById
      ? window.store.distributors.getById(distId)
      : null)
  );
}

document.addEventListener("DOMContentLoaded", () => {
  const user = (window.checkAuth && window.checkAuth()) || {};
  if (!isDistributorAdmin(user)) {
    if (typeof showToast === "function")
      showToast("Access Denied: Admins only.", "error");
    window.location.replace("index.html");
    return;
  }

  try {
    const elDist = document.getElementById("distributorModal");
    if (elDist && typeof bootstrap !== "undefined" && bootstrap.Modal) {
      distributorModal = new bootstrap.Modal(elDist);
    }
    const elDel = document.getElementById("deleteModal");
    if (elDel && typeof bootstrap !== "undefined" && bootstrap.Modal) {
      deleteModal = new bootstrap.Modal(elDel);
    }
    const elMap = document.getElementById("mappingModal");
    if (elMap && typeof bootstrap !== "undefined" && bootstrap.Modal) {
      mappingModal = new bootstrap.Modal(elMap);
    }
  } catch (err) {
    console.warn("Bootstrap modal initialization warning:", err);
  }

  if (window.translations) {
    window.translations.en = {
      ...window.translations.en,
      ...distributorTranslations.en,
    };
  }

  try { renderDistributors(); } catch (e) { console.error("renderDistributors error:", e); }
  try { updateStats(); } catch (e) { console.error("updateStats error:", e); }
  try { renderPendingAreas(); } catch (e) { console.error("renderPendingAreas error:", e); }
  try { renderPendingProducts(); } catch (e) { console.error("renderPendingProducts error:", e); }
  try { renderMappedAliases(); } catch (e) { console.error("renderMappedAliases error:", e); }
  try { renderImportBatches(); } catch (e) { console.error("renderImportBatches error:", e); }
  try { populateUploadControls(); } catch (e) { console.error("populateUploadControls error:", e); }

  const btnDist = document.getElementById("tabBtn-distributors");
  const btnImport = document.getElementById("tabBtn-import");
  if (btnDist) {
    btnDist.addEventListener("click", () => switchDistTab("distributors"));
  }
  if (btnImport) {
    btnImport.addEventListener("click", () => switchDistTab("import"));
  }

  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get("tab") === "import" || window.location.hash === "#import") {
    switchDistTab("import");
  }
});

function renderDistributors(filterText) {
  if (filterText === undefined) {
    const searchInput = document.getElementById("search-input");
    filterText = searchInput ? searchInput.value : "";
  }
  const tableBody = document.getElementById("distributors-table-body");
  const mobileCards = document.getElementById("mobile-cards-view");
  const emptyState = document.getElementById("empty-state");
  const tableView = document.getElementById("table-view");
  if (tableBody) tableBody.replaceChildren();
  if (mobileCards) mobileCards.replaceChildren();

  const currentDistributors = getDistributorsList();
  const filtered = currentDistributors.filter((d) =>
    String(d.name || "").toLowerCase().includes(filterText.toLowerCase()),
  );


  if (filtered.length === 0) {
    if (emptyState) emptyState.style.display = "block";
    if (tableView) tableView.classList.add("dist-hidden");
    if (mobileCards) mobileCards.classList.add("dist-hidden");
  } else {
    if (emptyState) emptyState.style.display = "none";
    if (tableView) tableView.classList.remove("dist-hidden");
    if (mobileCards) mobileCards.classList.remove("dist-hidden");
  }

  filtered.forEach((dist) => {
    const isTender = dist.type === "tender";
    const typeBadge = isTender
      ? `<span class="badge bg-danger bg-opacity-10 text-danger px-2 py-1 rounded-pill">${distributorTranslations.en.type_tender}</span>`
      : `<span class="badge bg-primary bg-opacity-10 text-primary px-2 py-1 rounded-pill">${distributorTranslations.en.type_commercial}</span>`;
    const hasMapping = !!(
      dist.columnMap &&
      dist.columnMap.product &&
      dist.columnMap.value
    );
    const mappingBadge = hasMapping
      ? `<span class="badge bg-success bg-opacity-10 text-success px-2 py-1 rounded-pill">${distributorTranslations.en.mapped}</span>`
      : `<span class="badge bg-secondary bg-opacity-10 text-secondary px-2 py-1 rounded-pill">${distributorTranslations.en.not_configured}</span>`;
    const configureLabel = hasMapping ? distributorTranslations.en.edit_mapping : distributorTranslations.en.configure;

    // Desktop table row
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="px-4 py-3 fw-medium">
        <div class="d-flex align-items-center">
          <div class="avatar-circle me-2" style="width: 32px; height: 32px; font-size: 14px;">${window.escapeHtml((dist.name || "D").charAt(0))}</div>
          <span>${window.escapeHtml(dist.name)}</span>
        </div>
      </td>
      <td class="px-4 py-3">${typeBadge}</td>
      <td class="px-4 py-3">
        <div class="d-flex align-items-center gap-2">
          ${mappingBadge}
          <button class="btn btn-sm btn-outline-primary" data-dist-action="open-mapping" data-dist-id="${window.escapeHtml(dist.id)}">
            <i class="fas fa-table-columns me-1"></i>${window.escapeHtml(configureLabel)}
          </button>
        </div>
      </td>
      <td class="px-4 py-3 text-end area-actions-cell">
        <button class="btn btn-sm btn-action-edit me-1 text-primary" data-dist-action="open-edit-dist" data-dist-id="${window.escapeHtml(dist.id)}" title="${distributorTranslations.en.edit}" aria-label="Edit Distributor">
          <svg class="action-svg-icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;">
            <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>
            <path d="m15 5 4 4"/>
          </svg>
        </button>
        <button class="btn btn-sm btn-action-delete text-danger" data-dist-action="open-delete-dist" data-dist-id="${window.escapeHtml(dist.id)}" title="${distributorTranslations.en.delete}" aria-label="Delete Distributor">
          <svg class="action-svg-icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;">
            <path d="M3 6h18"/>
            <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/>
            <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>
            <line x1="10" y1="11" x2="10" y2="17"/>
            <line x1="14" y1="11" x2="14" y2="17"/>
          </svg>
        </button>
      </td>
    `;
    if (tableBody) tableBody.appendChild(tr);

    // Mobile card
    if (mobileCards) {
      const card = document.createElement("div");
      card.className = "dist-mobile-card";
      card.innerHTML = `
        <div class="d-flex align-items-center mb-3">
          <div class="avatar-circle me-3" style="width: 42px; height: 42px; font-size: 18px;">${window.escapeHtml((dist.name || "D").charAt(0))}</div>
          <div class="flex-grow-1 min-width-0">
            <h6 class="mb-1 fw-bold text-truncate">${window.escapeHtml(dist.name)}</h6>
            <div class="d-flex flex-wrap gap-1">${typeBadge} ${mappingBadge}</div>
          </div>
        </div>
        <div class="d-flex align-items-center gap-2">
          <button class="btn btn-sm btn-outline-primary flex-grow-1" data-dist-action="open-mapping" data-dist-id="${window.escapeHtml(dist.id)}">
            <i class="fas fa-table-columns me-1"></i>${window.escapeHtml(configureLabel)}
          </button>
          <button class="btn btn-sm btn-light rounded-circle dist-mobile-action text-primary" data-dist-action="open-edit-dist" data-dist-id="${window.escapeHtml(dist.id)}" title="${distributorTranslations.en.edit}">
            <i class="fas fa-edit"></i>
          </button>
          <button class="btn btn-sm btn-light rounded-circle dist-mobile-action text-danger" data-dist-action="open-delete-dist" data-dist-id="${window.escapeHtml(dist.id)}" title="${distributorTranslations.en.delete}">
            <i class="fas fa-trash"></i>
          </button>
        </div>
      `;
      mobileCards.appendChild(card);
    }
  });

  if (typeof applyTranslations === "function") {
    applyTranslations(document.documentElement.lang);
  }
}

function updateStats() {
  const total = getDistributorsList().length;
  document.getElementById("total-count-header").textContent = total;
  document.getElementById("stat-total").textContent = total;
}

function filterDistributors() {
  const term = document.getElementById("search-input").value;
  renderDistributors(term);
}

function openAddModal() {
  if (!isDistributorAdmin()) {
    if (typeof showToast === "function") showToast("Access Denied: Admins only.", "error");
    return;
  }
  document.getElementById("distributorForm").reset();
  document.getElementById("distributorId").value = "";
  document.getElementById("distributorType").value = "commercial";
  document.getElementById("distributorModalTitle").textContent =
    distributorTranslations.en.add_distributor;
  if (distributorModal) distributorModal.show();
}

function openEditModal(id) {
  if (!isDistributorAdmin()) {
    if (typeof showToast === "function") showToast("Access Denied: Admins only.", "error");
    return;
  }
  const dist = getDistributorsList().find((d) => d.id === id);
  if (dist) {
    document.getElementById("distributorId").value = dist.id;
    document.getElementById("distributorName").value = dist.name;
    document.getElementById("distributorType").value =
      dist.type === "tender" ? "tender" : "commercial";
    document.getElementById("distributorModalTitle").textContent =
      distributorTranslations.en.edit;
    if (distributorModal) distributorModal.show();
  }
}

function saveDistributor() {
  const user = (window.checkAuth && window.checkAuth()) || {};
  if (!isDistributorAdmin(user)) {
    if (typeof showToast === "function")
      showToast("Access Denied: Admins only.", "error");
    return;
  }
  const id = document.getElementById("distributorId").value;
  const name = document.getElementById("distributorName").value.trim();
  const type =
    document.getElementById("distributorType").value === "tender"
      ? "tender"
      : "commercial";

  if (!name) {
    if (typeof showToast === "function")
      showToast("Distributor Name is required.", "warning");
    return;
  }

  // New distributors get a stable slug id (e.g. "ibn-sina") so the future
  // per-distributor column-mapping and area-alias records can reference
  // it predictably instead of a plain timestamp.
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const rnd =
    typeof window.genId === "function"
      ? window.genId("dist_")
      : ("dist_" + Date.now().toString(36));
  const targetId = id || (slug ? `${slug}-${rnd}` : rnd);

  if (window.store && window.store.distributors) {
    window.store.distributors.save({ id: targetId, name, type });
  }

  if (distributorModal) distributorModal.hide();
  renderDistributors();
  updateStats();
  populateUploadControls();
  renderMappedAliases();
  renderImportBatches();
  if (typeof showToast === "function")
    showToast("Distributor saved successfully.", "success");
}

function openDeleteModal(id) {
  if (!isDistributorAdmin()) {
    if (typeof showToast === "function") showToast("Access Denied: Admins only.", "error");
    return;
  }
  document.getElementById("deleteDistributorId").value = id;
  if (deleteModal) deleteModal.show();
}

function confirmDelete() {
  const user = (window.checkAuth && window.checkAuth()) || {};
  if (!isDistributorAdmin(user)) {
    if (typeof showToast === "function")
      showToast("Access Denied: Admins only.", "error");
    return;
  }
  const id = document.getElementById("deleteDistributorId").value;

  if (window.store && window.store.distributors && !window.store.distributors.delete(id)) {
    if (deleteModal) deleteModal.hide();
    if (typeof showToast === "function")
      showToast("Cannot delete a distributor with sales. Delete its import batches first, or re-upload a corrected sheet to replace a month.", "error");
    return;
  }

  if (deleteModal) deleteModal.hide();
  renderDistributors();
  updateStats();
  populateUploadControls();
  renderMappedAliases();
  renderImportBatches();
  if (typeof showToast === "function")
    showToast("Distributor deleted successfully.", "info");
}

// ==========================================
// Section: Column Mapping Modal
// Teaches the system which column in THIS distributor's sheet holds the
// pharmacy name, product, sales value, and (optionally) the raw area
// text -- the pharmacy-level rows this produces are the single source
// of truth that both the Sales report (aggregated) and any future
// Territory/Brick-style achievement view will be computed from.
// ==========================================
const MAPPING_ROLES = [
  { value: "", i18nKey: "role_ignore" },
  { value: "pharmacy", i18nKey: "role_pharmacy" },
  { value: "pharmacyCode", i18nKey: "role_pharmacy_code" },
  { value: "product", i18nKey: "role_product" },
  { value: "value", i18nKey: "role_value" },
  { value: "quantity", i18nKey: "role_quantity" },
  { value: "date", i18nKey: "role_date" },
  { value: "area", i18nKey: "role_area" },
];

function openMappingModal(id) {
  if (window.__distSalesReady === false && typeof window.queueDistSalesCall === "function") {
    window.queueDistSalesCall("openMappingModal", [id]);
    return;
  }
  if (!isDistributorAdmin()) {
    if (typeof showToast === "function") showToast("Access Denied: Admins only.", "error");
    return;
  }
  mappingTargetDistId = id;
  mappingDetectedHeaders = [];
  const dist = getDistributorsList().find((d) => d.id === id);
  const nameEl = document.getElementById("mappingModalDistName");
  if (nameEl && dist) {
    nameEl.textContent = `Distributor: ${dist.name}`;
  }
  resetMappingUpload();
  if (dist && Array.isArray(dist.mappingSampleHeaders) && dist.mappingSampleHeaders.length > 0 && typeof buildRolesTable === "function") {
    mappingDetectedHeaders = dist.mappingSampleHeaders.slice();
    buildRolesTable(mappingDetectedHeaders, dist.columnMap || {});
    document.getElementById("mappingUploadStep").style.display = "none";
    document.getElementById("mappingRolesStep").style.display = "block";
    document.getElementById("saveMappingBtn").style.display = "inline-block";
  }
  if (mappingModal) mappingModal.show();
}

