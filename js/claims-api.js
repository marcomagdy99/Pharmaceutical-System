/**
 * @file claims-api.js
 * @description Feature-flagged client helper for per-row expenses & services endpoints (Phase 2).
 * Controlled by `window.PHARMA_CLAIMS_API` (defaults to false).
 */
(function (w) {
  "use strict";

  function getApiBase() {
    return String(w.PHARMA_API_BASE || "").replace(/\/+$/, "");
  }

  function getAuthHeaders() {
    var token = "";
    try {
      token = (w.localStorage && w.localStorage.getItem("pharma_jwt")) ||
              (w.sessionStorage && w.sessionStorage.getItem("pharma_jwt")) || "";
    } catch (_) {}
    var headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    return headers;
  }

  function buildQuery(params) {
    var parts = [];
    Object.keys(params || {}).forEach(function (k) {
      var v = params[k];
      if (v === undefined || v === null || v === "") return;
      parts.push(encodeURIComponent(k) + "=" + encodeURIComponent(String(v)));
    });
    return parts.length > 0 ? "?" + parts.join("&") : "";
  }

  async function requestJson(path, options) {
    var base = getApiBase();
    if (!base) throw new Error("PHARMA_API_BASE is not configured.");
    var res = await w.fetch(base + path, Object.assign({
      headers: getAuthHeaders()
    }, options || {}));
    var body = null;
    try { body = await res.json(); } catch (_) {}
    if (!res.ok) {
      var err = new Error((body && body.error) || ("HTTP " + res.status));
      err.status = res.status;
      err.code = body && body.code;
      err.body = body;
      throw err;
    }
    return body;
  }

  function isEnabled() {
    return w.PHARMA_CLAIMS_API === true;
  }

  function listExpenses(opts) {
    var o = opts || {};
    return requestJson("/api/expenses" + buildQuery({ status: o.status, limit: o.limit, offset: o.offset }), { method: "GET" });
  }

  function createExpense(payload) {
    return requestJson("/api/expenses", { method: "POST", body: JSON.stringify(payload || {}) });
  }

  function updateExpense(id, payload) {
    return requestJson("/api/expenses/" + encodeURIComponent(String(id)), { method: "PATCH", body: JSON.stringify(payload || {}) });
  }

  function decideExpense(id, decision, expectedStatus, comment) {
    return requestJson("/api/expenses/" + encodeURIComponent(String(id)) + "/decision", {
      method: "POST",
      body: JSON.stringify({ decision: decision, expectedStatus: expectedStatus, comment: comment })
    });
  }

  function listServices(opts) {
    var o = opts || {};
    return requestJson("/api/services" + buildQuery({ status: o.status, limit: o.limit, offset: o.offset }), { method: "GET" });
  }

  function createService(payload) {
    return requestJson("/api/services", { method: "POST", body: JSON.stringify(payload || {}) });
  }

  function decideService(id, decision, expectedStatus) {
    return requestJson("/api/services/" + encodeURIComponent(String(id)) + "/decision", {
      method: "POST",
      body: JSON.stringify({ decision: decision, expectedStatus: expectedStatus })
    });
  }

  function decideServiceShare(serviceId, shareId, decision, expectedStatus) {
    return requestJson(
      "/api/services/" + encodeURIComponent(String(serviceId)) + "/shares/" + encodeURIComponent(String(shareId)) + "/decision",
      {
        method: "POST",
        body: JSON.stringify({ decision: decision, expectedStatus: expectedStatus })
      }
    );
  }

  w.ClaimsApi = Object.freeze({
    isEnabled: isEnabled,
    listExpenses: listExpenses,
    createExpense: createExpense,
    updateExpense: updateExpense,
    decideExpense: decideExpense,
    listServices: listServices,
    createService: createService,
    decideService: decideService,
    decideServiceShare: decideServiceShare
  });
})(typeof window !== "undefined" ? window : globalThis);
