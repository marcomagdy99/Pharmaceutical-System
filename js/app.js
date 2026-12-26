/**
 * @file app.js
 * @description Core shared logic, synchronous theme execution, authentication, and universal topbar rendering across all pages.
 */

if (typeof window !== "undefined" && typeof window.DEMO_MODE === "undefined") {
  window.DEMO_MODE = Boolean(window.IS_DEMO_MODE);
}

// ============================================================================
// Immediate Synchronous Theme Engine (Eliminates Flash of Light Theme - FOUC)
// ============================================================================
(function () {
  try {
    const savedTheme = localStorage.getItem("pharmaTheme") || "light";
    document.documentElement.setAttribute("data-theme", savedTheme);
  document.documentElement.setAttribute("data-bs-theme", savedTheme);
  } catch (err) {}
})();

// ============================================================================
// Section 0: HTML Escaping Utility
// Use this whenever free-text a user typed (announcement body, visit comment,
// leave reason, etc.) is inserted into innerHTML, to prevent stored XSS.
// Safe to call on undefined/null - returns an empty string.
// ============================================================================
function escapeHtml(str) {
  if (str === undefined || str === null) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/`/g, "&#96;");
}
window.escapeHtml = escapeHtml;

/**
 * Enterprise XSS Sanitizer (best-effort only): strips executable tags, javascript: urls, and inline event handlers.
 * NOTE: Best-effort only — do NOT use for notification icons or any user-supplied text fields; rely on escapeHtml instead.
 * @param {string} html Raw user input or HTML markup.
 * @returns {string} Clean, safe markup.
 */
function sanitizeHtml(html) {
  if (html === null || html === undefined) return "";
  let clean = String(html);
  // Neutralize script tags and dangerous elements
  clean = clean.replace(/<\s*(script|iframe|object|embed|svg|math|link|style|meta|base)[^>]*>.*?<\s*\/\s*\1\s*>/gis, "");
  clean = clean.replace(/<\s*(script|iframe|object|embed|svg|math|link|style|meta|base)[^>]*\/?>/gis, "");
  // Neutralize all on* event handlers (e.g. onload, onerror, onclick)
  clean = clean.replace(/\son[a-z\-_]+\s*=\s*(?:'[^']*'|"[^"]*"|[^\s>]+)/gis, "");
  // Neutralize javascript: and vbscript: URIs
  clean = clean.replace(/(href|src|action|data)\s*=\s*(['"]?)\s*(?:javascript|vbscript|data\s*:[^,]*html):/gis, "$1=$2about:blank#blocked:");
  return clean;
}
window.sanitizeHtml = sanitizeHtml;

function genId(prefix = "") {
  const safePrefix = typeof prefix === "string" ? prefix : "";
  const rnd = (typeof window !== "undefined" && window.crypto && typeof window.crypto.randomUUID === "function")
    ? window.crypto.randomUUID().replace(/-/g, "").slice(0, 16)
    : (Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
  return safePrefix + rnd;
}
window.genId = genId;

// ============================================================================

// Core modules load before this file: core-time, core-default-data,
// core-persistence, core-helpers, core-engines, core-nav, core-shell.
