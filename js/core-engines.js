/**
 * @file core-engines.js
 * @description Excel/sales parsing, role & permission engine, storage dictionary,
 * status engine, and formatters. Extracted verbatim from app.js; loaded before app.js.
 */

// ============================================================================
// Section 3.4b: Excel & Sales Parsing Helpers (Single Source of Truth)
// ============================================================================
/**
 * Parses numeric sales value or quantity from Excel/CSV imports:
 * - Eastern Arabic / Indic numerals (e.g. U+0660 to U+0669)
 * - Accounting negative notation in parentheses e.g. (1,500.00) or (250)
 * - Trailing negative signs e.g. 1500-
 * - Standard negative signs e.g. -1500
 * - European decimal notation (1.250,50)
 * - Standard thousand-separator format (1,250.50)
 */
function parseSalesNumber(val) {
  if (val === null || val === undefined || val === "") return NaN;
  if (typeof val === "number") return Number.isFinite(val) ? val : NaN;
  if (typeof val !== "string") return NaN;
  let s = val.trim();
  if (!s) return NaN;

  // Arabic-Indic / Persian digits and Arabic decimal/thousands separators
  s = s.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d).toString());
  s = s.replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d).toString());
  s = s.replace(/٫/g, ".").replace(/٬/g, ",");

  // Accounting negatives: (1,500.00), -1500, 1500-
  let negative = false;
  if (s.startsWith("(") && s.endsWith(")")) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  if (s.startsWith("-") || s.startsWith("+")) {
    if (s.startsWith("-")) negative = true;
    s = s.slice(1).trim();
  } else if (s.endsWith("-")) {
    negative = true;
    s = s.slice(0, -1).trim();
  }
  if (!s) return NaN;

  // Strict shapes only: mangled text (12abc34, 1e6, 5-3, Infinity) is
  // rejected instead of being strip-mined into an invented number.
  let normalized = null;
  if (/^\d+$/.test(s)) {
    normalized = s;
  } else if (/^\d{1,3}([, ]\d{3})+(\.\d+)?$/.test(s)) {
    // 1,250.50 / 1 250.50 thousands separators
    normalized = s.replace(/[, ]/g, "");
  } else if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) {
    // European 1.250,50
    normalized = s.replace(/\./g, "").replace(",", ".");
  } else if (/^\d+\.\d+$/.test(s)) {
    normalized = s;
  } else if (/^\d+,\d{1,2}$/.test(s)) {
    // European decimal without thousands dots (1250,50)
    normalized = s.replace(",", ".");
  }
  if (normalized === null) return NaN;
  const num = Number(normalized);
  if (!Number.isFinite(num)) return NaN;
  const res = negative ? -Math.abs(num) : num;
  return res === 0 ? 0 : res;
}
window.parseSalesNumber = parseSalesNumber;

// Obvious totals/footer rows in distributor sheets: importing one would
// double-count the whole sheet, so it is skipped and reported instead.
function isSalesTotalRowText(product) {
  const t = String(product || "")
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/[:：.]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return [
    "total", "grand total", "subtotal", "sub total", "total sales",
    "المجموع", "الاجمالي", "اجمالي", "المجموع الكلي", "الاجمالي العام",
  ].includes(t);
}
window.isSalesTotalRowText = isSalesTotalRowText;

// Header preflight: every mapped column must exist in this file. A renamed
// column used to import silently empty fields for the whole sheet.
function salesImportMissingHeaders(columnMap, headers) {
  const found = (Array.isArray(headers) ? headers : [])
    .map((h) => String(h == null ? "" : h).trim())
    .filter(Boolean);
  const missing = [];
  Object.keys(columnMap || {}).forEach((role) => {
    const header = String(columnMap[role] || "").trim();
    if (header && !found.includes(header)) missing.push({ role, header });
  });
  return { missing, found };
}
window.salesImportMissingHeaders = salesImportMissingHeaders;

function createSalesSkippedTracker() {
  return { total: 0, byReason: {} };
}
function recordSalesSkipped(tracker, reason, sheetRowNumber) {
  if (!tracker) return;
  tracker.total++;
  if (!tracker.byReason[reason]) tracker.byReason[reason] = { count: 0, rows: [] };
  tracker.byReason[reason].count++;
  if (tracker.byReason[reason].rows.length < 5) {
    tracker.byReason[reason].rows.push(sheetRowNumber);
  }
}
function formatSalesSkippedSummary(tracker) {
  if (!tracker || !tracker.total) return "No rows were skipped.";
  const labels = {
    blank: "blank",
    "missing-product": "missing product",
    "bad-value": "bad value",
    "bad-date": "bad date",
    "total-row": "total/footer row",
  };
  const parts = Object.keys(tracker.byReason).map((reason) => {
    const entry = tracker.byReason[reason];
    const sample = entry.rows.length ? ` (row${entry.rows.length > 1 ? "s" : ""} ${entry.rows.join(", ")}${entry.count > entry.rows.length ? ", …" : ""})` : "";
    return `${labels[reason] || reason} ${entry.count}${sample}`;
  });
  return `Skipped ${tracker.total} row(s): ${parts.join("; ")}.`;
}
window.createSalesSkippedTracker = createSalesSkippedTracker;
window.recordSalesSkipped = recordSalesSkipped;
window.formatSalesSkippedSummary = formatSalesSkippedSummary;

/**
 * Transactional sales-sheet save shared by the Distributors and Reports
 * upload flows: add the new batch locally (matching + cutPoint recalc with
 * the replaced batches removed), post it to the server, then delete the
 * replaced batches server-side. Any failure rolls the new batch back and
 * restores the replaced rows locally (and re-posts them if a server delete
 * already landed), so a failed upload never half-replaces a month.
 */
async function saveSalesImportBatch(opts) {
  const { batchId, imported, distributorId, monthKey, fileName, existingBatches } = opts || {};
  const store = window.store;
  const oldBatches = Array.isArray(existingBatches) ? existingBatches.slice() : [];
  const oldIds = new Set(oldBatches.map((b) => b.id));
  const oldRows = (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.distributorSales)
    ? window.MASTER_DATA.distributorSales.filter((r) => r && oldIds.has(r.batchId))
    : []).map((r) => ({ ...r }));
  const salesApiOn = Boolean(window.SalesApi && typeof window.SalesApi.isEnabled === "function" && window.SalesApi.isEnabled());
  let postedToServer = false;
  let serverDeleteStarted = false;
  try {
    if (store && store.distributorSales) store.distributorSales.addBatch(imported);
    oldBatches.forEach((b) => {
      if (store && store.distributorSales) store.distributorSales.deleteByBatch(b.id);
      if (store && store.importBatches) store.importBatches.delete(b.id);
    });
    if (salesApiOn) {
      const allAfterMatch = (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.distributorSales))
        ? window.MASTER_DATA.distributorSales.filter((r) => r && r.batchId === batchId)
        : imported;
      const CHUNK_SIZE = 1500;
      for (let i = 0; i < allAfterMatch.length; i += CHUNK_SIZE) {
        await window.SalesApi.postBatch(batchId, allAfterMatch.slice(i, i + CHUNK_SIZE));
      }
      postedToServer = true;
      for (const b of oldBatches) {
        serverDeleteStarted = true;
        await window.SalesApi.deleteBatch(b.id);
      }
    }
    if (store && store.importBatches) {
      const uploadNow = (typeof window.getSystemDate === "function" ? window.getSystemDate() : new Date());
      store.importBatches.save({
        id: batchId,
        distributorId,
        month: monthKey,
        rowCount: imported.length,
        fileName,
        uploadedAt: uploadNow.toISOString(),
      });
    }
  } catch (saveErr) {
    try {
      if (salesApiOn && postedToServer) await window.SalesApi.deleteBatch(batchId).catch(() => {});
      if (store && store.distributorSales) store.distributorSales.deleteByBatch(batchId);
      if (store && store.importBatches) store.importBatches.delete(batchId);
      if (oldRows.length && window.MASTER_DATA) {
        if (!Array.isArray(window.MASTER_DATA.distributorSales)) window.MASTER_DATA.distributorSales = [];
        const present = new Set(window.MASTER_DATA.distributorSales.map((r) => r && r.id));
        oldRows.forEach((r) => { if (!present.has(r.id)) window.MASTER_DATA.distributorSales.push(r); });
        if (store && store.distributorSales) store.distributorSales.applyCutPointAndBulk(false);
        if (typeof window.saveSalesDataToStorage === "function") window.saveSalesDataToStorage();
      }
      oldBatches.forEach((b) => {
        if (store && store.importBatches && !store.importBatches.getById(b.id)) {
          store.importBatches.save({ ...b });
        }
      });
      if (salesApiOn && serverDeleteStarted) {
        for (const b of oldBatches) {
          const rows = oldRows.filter((r) => r.batchId === b.id);
          for (let i = 0; i < rows.length; i += 1500) {
            await window.SalesApi.postBatch(b.id, rows.slice(i, i + 1500)).catch(() => {});
          }
        }
      }
    } catch (_) {}
    throw saveErr;
  }
}
window.saveSalesImportBatch = saveSalesImportBatch;

/**
 * Parses date strictly from Excel/CSV imports, prioritizing DD/MM/YYYY and YYYY-MM-DD
 */
function parseDateStrict(dateRaw) {
  if (!dateRaw && dateRaw !== 0) return null;
  if (dateRaw instanceof Date && !isNaN(dateRaw.getTime())) {
    return `${dateRaw.getFullYear()}-${String(dateRaw.getMonth() + 1).padStart(2, "0")}-${String(dateRaw.getDate()).padStart(2, "0")}`;
  }
  if (typeof dateRaw === "number") {
    const d = new Date(Math.round((dateRaw - 25569) * 86400 * 1000));
    return !isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : null;
  }
  const str = String(dateRaw).trim();
  if (!str) return null;

  const isValidCalendarDate = (y, m, d) => {
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  };

  // Check DD/MM/YYYY or DD-MM-YYYY (with safe swap if US MM/DD/YYYY where second part > 12)
  const dmy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (dmy) {
    let p1 = parseInt(dmy[1], 10);
    let p2 = parseInt(dmy[2], 10);
    const year = parseInt(dmy[3], 10);
    if (p2 > 12 && p1 >= 1 && p1 <= 12) {
      const tmp = p1; p1 = p2; p2 = tmp;
    }
    if (isValidCalendarDate(year, p2, p1)) {
      return `${dmy[3]}-${String(p2).padStart(2, "0")}-${String(p1).padStart(2, "0")}`;
    }
    return null;
  }

  // Check YYYY-MM-DD or YYYY/MM/DD
  const ymd = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (ymd) {
    const year = parseInt(ymd[1], 10);
    const m = parseInt(ymd[2], 10);
    const d = parseInt(ymd[3], 10);
    if (isValidCalendarDate(year, m, d)) {
      return `${ymd[1]}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
    return null;
  }

  const d = new Date(str);
  return !isNaN(d.getTime()) ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : null;
}
window.parseDateStrict = parseDateStrict;

// ============================================================================
// Section 3.5: Centralized Role & Permission Engine (Single Source of Truth)
// ============================================================================

/**
 * Standard Role Constants Enum (Immutable).
 * Centralizes all system role identifiers to prevent typos and ensure strict type-safety.
 */
const ROLES = Object.freeze({
  ADMIN: "admin",
  GM: "general_manager",
  BU: "business_unit",
  PM: "product_manager",
  LM: "line_manager",
  DM: "district_manager",
  REP: "medical_rep",
  HR: "hr",

  // Long-form canonical aliases
  GENERAL_MANAGER: "general_manager",
  BUSINESS_UNIT: "business_unit",
  PRODUCT_MANAGER: "product_manager",
  LINE_MANAGER: "line_manager",
  DISTRICT_MANAGER: "district_manager",
  MEDICAL_REP: "medical_rep",
});

function normalizeRole(role) {
  if (!role) return "";
  const r = String(role).toLowerCase().trim();
  if (r === "dm" || r === "district_manager" || r === "district manager") return "district_manager";
  if (r === "lm" || r === "line_manager" || r === "line manager") return "line_manager";
  if (r === "bu" || r === "business_unit" || r === "business unit") return "business_unit";
  if (r === "rep" || r === "medical_rep" || r === "medical rep") return "medical_rep";
  if (r === "pm" || r === "product_manager" || r === "product manager") return "product_manager";
  if (r === "admin" || r === "administrator") return "admin";
  if (r === "hr" || r === "human_resources" || r === "human resources") return "hr";
  if (r === "gm" || r === "general_manager" || r === "general manager") return "general_manager";

  return r;
}

function resolveUserForAuth(user) {
  if (user && user.role) return user;
  if (typeof checkAuth === "function") {
    const auth = checkAuth();
    if (auth && auth.role) return auth;
  }
  return { role: "", id: null };
}

/**
 * Safely extracts and normalizes the role from a user object, string, or active session.
 */
function extractUserRole(userOrRole) {
  if (!userOrRole) return "";
  if (typeof userOrRole === "object") return normalizeRole(userOrRole.role);
  return normalizeRole(userOrRole);
}

function isAdmin(user) {
  const u = user ? extractUserRole(user) : normalizeRole(resolveUserForAuth()?.role);
  return u === "admin";
}

function isManagerRole(user) {
  const u = user ? extractUserRole(user) : normalizeRole(resolveUserForAuth()?.role);
  return [
    "admin",
    "general_manager",
    "business_unit",
    "line_manager",
    "district_manager",
    "product_manager",
  ].includes(u);
}

function isRepRole(user) {
  const u = user ? extractUserRole(user) : normalizeRole(resolveUserForAuth()?.role);
  return u === "medical_rep";
}

function isPMRole(user) {
  const u = user ? extractUserRole(user) : normalizeRole(resolveUserForAuth()?.role);
  return u === "product_manager";
}

function isDMRole(user) {
  const u = user ? extractUserRole(user) : normalizeRole(resolveUserForAuth()?.role);
  return u === "district_manager";
}

function isLMRole(user) {
  const u = user ? extractUserRole(user) : normalizeRole(resolveUserForAuth()?.role);
  return u === "line_manager";
}

function isBURole(user) {
  const u = user ? extractUserRole(user) : normalizeRole(resolveUserForAuth()?.role);
  return u === "business_unit";
}

function isGMRole(user) {
  const u = user ? extractUserRole(user) : normalizeRole(resolveUserForAuth()?.role);
  return u === "general_manager";
}

function isHRRole(user) {
  const u = user ? extractUserRole(user) : normalizeRole(resolveUserForAuth()?.role);
  return u === "hr";
}

function isRoleMatch(userOrRole, targetRole) {
  const u = userOrRole ? extractUserRole(userOrRole) : normalizeRole(resolveUserForAuth()?.role);
  return u === normalizeRole(targetRole);
}

function hasAnyRole(allowedRoles = [], user) {
  const u = user ? extractUserRole(user) : normalizeRole(resolveUserForAuth()?.role);
  return allowedRoles.map(normalizeRole).includes(u);
}

window.ROLES = ROLES;
window.normalizeRole = normalizeRole;
window.extractUserRole = extractUserRole;
window.isAdmin = isAdmin;
window.isManagerRole = isManagerRole;
window.isRepRole = isRepRole;
window.isPMRole = isPMRole;
window.isDMRole = isDMRole;
window.isLMRole = isLMRole;
window.isBURole = isBURole;
window.isGMRole = isGMRole;
window.isHRRole = isHRRole;
window.isRoleMatch = isRoleMatch;
window.hasAnyRole = hasAnyRole;

// ============================================================================
// Section 3.6: Centralized Storage Dictionary & Utilities (Single Source of Truth)
// ============================================================================

/**
 * Standard LocalStorage & SessionStorage Keys Dictionary (Immutable).
 * Centralizes all storage keys across the system to prevent key fragmentation and typos.
 */
const STORAGE_KEYS = Object.freeze({
  // Session & Authentication
  USER: "pharmaUser",
  USER_ID: "userId",
  USER_ROLE: "userRole",
  LOGGED_OUT: "pharma_logged_out",
  IMPERSONATING_ADMIN: "impersonating_admin",

  // Preferences & Appearance
  THEME: "pharmaTheme",
  LANG: "pharmaLang",
  FALLBACK_LANG: "lang",

  // Master & Core Data Stores
  MASTER_DATA: "pharma_master_data",
  SALES_DATA: "pharma_sales_data",
  COMPANY_SETTINGS: "pharma_company_settings",
  SERVICES_DATA: "pharma_services_data",
  EXPENSES_DATA: "pharma_expenses_data",
  SALES_BUDGETS: "pharma_sales_budgets",
  ANNOUNCEMENTS: "pharmaAnnouncements",
  PUBLIC_HOLIDAYS: "pharma_public_holidays",
  DM_ACCOMPANIMENTS: "pharma_dm_accompaniments",
  ACTIVITIES_DATA: "pharma_activities_data",
  REPORTS_DATA: "pharma_reports_data",
  QUIZZES: "pharma_quizzes",
  QUIZ_SCORES: "pharma_quiz_scores",

  // Offline & Synchronization
  OFFLINE_QUEUE: "pharma_offline_queue",
  OFFLINE_SYNC_LOG: "pharma_offline_sync_log",
});

/**
 * Safe Storage Access Utility with built-in JSON parsing, error boundaries, and quota protection.
 */
const StorageUtil = Object.freeze({
  get(key, defaultValue = null) {
    try {
      const val = localStorage.getItem(key);
      if (val === null || val === undefined) return defaultValue;
      try {
        return JSON.parse(val);
      } catch {
        return val;
      }
    } catch (e) {
      console.warn("StorageUtil.get failed for key:", key, e);
      return defaultValue;
    }
  },
  set(key, value) {
    try {
      const str = typeof value === "object" && value !== null ? JSON.stringify(value) : String(value);
      localStorage.setItem(key, str);
      return true;
    } catch (e) {
      console.warn("StorageUtil.set failed for key:", key, e);
      return false;
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(key);
      return true;
    } catch (e) {
      console.warn("StorageUtil.remove failed for key:", key, e);
      return false;
    }
  },
});

window.STORAGE_KEYS = STORAGE_KEYS;
window.StorageUtil = StorageUtil;

// ============================================================================
// Section 3.7: Centralized Status Engine & Badge Generators (Single Source of Truth)
// ============================================================================

/**
 * Standard System Status Constants (Immutable).
 * Centralizes workflow, request, and entity lifecycle states.
 */
const STATUS = Object.freeze({
  // Generic & Workflow States
  PENDING: "pending",
  APPROVED: "approved",
  REJECTED: "rejected",
  CANCELLED: "cancelled",
  COMPLETED: "completed",
  PLANNED: "planned",
  DRAFT: "draft",
  DISBURSED: "disbursed",

  // Multi-tier Approvals
  PENDING_DM: "pending_dm",
  PENDING_LM: "pending_lm",
  PENDING_HR: "pending_hr",
  PENDING_BU: "pending_bu",
  PENDING_PM: "pending_pm",
  PENDING_GM: "pending_gm",
  PENDING_SHARED: "pending_shared",

  // Account & Entity Lifecycle
  ACTIVE: "active",
  INACTIVE: "inactive",
});

/**
 * Normalizes any status string into a clean, canonical format.
 */
function normalizeStatus(status) {
  if (!status) return "";
  return String(status).toLowerCase().trim().replace(/[\s-]+/g, "_");
}

/**
 * Retrieves the appropriate CSS class and default text for a given status.
 */
function getStatusBadgeConfig(status) {
  const s = normalizeStatus(status);
  switch (s) {
    case "approved":
      return { css: "bg-success", text: "Approved" };
    case "completed":
      return { css: "bg-success", text: "Completed" };
    case "active":
      return { css: "bg-success", text: "Active" };
    case "disbursed":
      return { css: "bg-success", text: "Disbursed" };
    case "rejected":
      return { css: "bg-danger", text: "Rejected" };
    case "inactive":
      return { css: "bg-danger", text: "Inactive" };
    case "pending":
      return { css: "bg-warning text-dark", text: "Pending" };
    case "pending_dm":
      return { css: "bg-warning text-dark", text: "Pending DM" };
    case "pending_hr":
      return { css: "bg-warning text-dark", text: "Pending HR" };
    case "pending_lm":
      return { css: "bg-info text-dark", text: "Pending LM" };
    case "pending_bu":
      return { css: "bg-primary", text: "Pending BU" };
    case "pending_gm":
      return { css: "bg-dark", text: "Pending GM" };
    case "pending_shared":
      return { css: "bg-warning text-dark", text: "Pending Shared" };
    case "planned":
      return { css: "bg-info text-dark", text: "Planned" };
    case "draft":
      return { css: "bg-secondary", text: "Draft" };
    case "cancelled":
      return { css: "bg-secondary", text: "Cancelled" };
    default:
      return { css: "bg-secondary", text: status || "Unknown" };
  }
}

/**
 * Generates an accessible, theme-consistent Bootstrap status badge HTML element.
 */
function renderStatusBadge(status, customLabel = null) {
  const config = getStatusBadgeConfig(status);
  const label = customLabel || config.text;
  return `<span class="badge ${config.css} status-badge">${escapeHtml(label)}</span>`;
}

function isStatusPending(status) {
  return normalizeStatus(status).startsWith("pending");
}

function isStatusApproved(status) {
  const s = normalizeStatus(status);
  return s === "approved" || s === "completed";
}

function isStatusRejected(status) {
  const s = normalizeStatus(status);
  return s === "rejected" || s === "cancelled";
}

window.STATUS = STATUS;
window.normalizeStatus = normalizeStatus;
window.getStatusBadgeConfig = getStatusBadgeConfig;
window.renderStatusBadge = renderStatusBadge;
window.isStatusPending = isStatusPending;
window.isStatusApproved = isStatusApproved;
window.isStatusRejected = isStatusRejected;

// ============================================================================
// Section 3.8: Centralized Currency, Number & Date Formatters (Single Source of Truth)
// ============================================================================

/**
 * Formats a numeric value into a localized currency string with thousand separators.
 * Safe against null, undefined, and NaN inputs.
 */
function formatCurrency(amount, currency = "EGP", decimals = 2) {
  const n = Number(amount);
  if (isNaN(n) || amount === null || amount === undefined || amount === "") {
    return (0).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + (currency ? ` ${currency}` : "");
  }
  return n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + (currency ? ` ${currency}` : "");
}

/**
 * Fast currency number formatter specifically tailored for EGP financial reporting.
 */
function formatEGP(amount, includeSymbol = false) {
  const n = Number(amount) || 0;
  const str = n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return includeSymbol ? `${str} EGP` : str;
}

/**
 * Universal date formatter supporting ISO (YYYY-MM-DD), British (DD/MM/YYYY), short (DD/MM), and human-readable formats.
 * Safe against invalid, null, or undefined dates (returns empty string instead of NaN-NaN-NaN).
 */
function formatDate(dateInput, format = "YYYY-MM-DD") {
  if (!dateInput) return "";
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return "";

  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");

  switch (format) {
    case "YYYY-MM-DD":
      return `${y}-${m}-${day}`;
    case "DD/MM/YYYY":
      return `${day}/${m}/${y}`;
    case "DD/MM":
      return `${day}/${m}`;
    case "human":
    case "medium": {
      const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      return `${day} ${monthNames[d.getMonth()]} ${y}`;
    }
    default:
      return `${y}-${m}-${day}`;
  }
}

/**
 * Formats general numeric quantities with localized thousand separators.
 */
function formatNumber(val, decimals = 0) {
  const n = Number(val);
  if (isNaN(n) || val === null || val === undefined) return "0";
  return n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/**
 * Safely triggers an immediate file download in the browser from string content or Blob.
 * Handles Blob creation, temporary link lifecycle, and proper memory cleanup via revokeObjectURL.
 */
function downloadBlob(contentOrBlob, filename = "download.txt", mimeType = "text/plain;charset=utf-8;") {
  if (typeof window !== "undefined" && window.ExportService && typeof window.ExportService.downloadBlob === "function") {
    return window.ExportService.downloadBlob(contentOrBlob, filename, mimeType);
  }
  if (contentOrBlob === null || contentOrBlob === undefined) return false;
  if (typeof window === "undefined" || !window.document) return true;
  try {
    const blob = contentOrBlob instanceof Blob ? contentOrBlob : new Blob([contentOrBlob], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      if (link.parentNode) link.parentNode.removeChild(link);
      URL.revokeObjectURL(url);
    }, 100);
    return true;
  } catch (err) {
    console.warn("downloadBlob failed:", err);
    return false;
  }
}

window.formatCurrency = formatCurrency;
window.formatEGP = formatEGP;
window.formatDate = formatDate;
window.formatNumber = formatNumber;
window.downloadBlob = downloadBlob;

// ============================================================================
