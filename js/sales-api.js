/**
 * @file sales-api.js
 * @description Feature-flagged client helper for cursor-paginated sales reads,
 * idempotent batch ingestion, and server-side sales aggregates (Phase 1).
 * Controlled by `window.PHARMA_SALES_API` (defaults to false).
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
      var err = new Error((body && (body.error || body.reason)) || ("HTTP " + res.status));
      err.status = res.status;
      err.body = body;
      throw err;
    }
    return body;
  }

  function isEnabled() {
    return w.PHARMA_SALES_API === true;
  }

  function fetchPage(opts) {
    var o = opts || {};
    var qs = buildQuery({
      month: o.month,
      distributor: o.distributor,
      line: o.line,
      cursor: o.cursor,
      limit: o.limit
    });
    return requestJson("/api/sales" + qs, { method: "GET" });
  }

  async function fetchAllPages(opts) {
    var o = opts || {};
    var maxPages = Number.isInteger(o.maxPages) && o.maxPages > 0 ? o.maxPages : 50;
    var collected = [];
    var cursor = o.cursor || null;
    var totalRows = 0;
    var pages = 0;

    do {
      var page = await fetchPage({
        month: o.month,
        distributor: o.distributor,
        line: o.line,
        cursor: cursor,
        limit: o.limit || 500
      });
      if (page && typeof page.totalRows === "number") totalRows = page.totalRows;
      var rows = (page && Array.isArray(page.rows)) ? page.rows : [];
      for (var i = 0; i < rows.length; i++) collected.push(rows[i]);
      cursor = (page && page.nextCursor) ? page.nextCursor : null;
      pages++;
    } while (cursor && pages < maxPages);

    return {
      rows: collected,
      totalRows: totalRows,
      truncated: Boolean(cursor)
    };
  }

  function postBatch(batchId, rows) {
    return requestJson("/api/sales/batch", {
      method: "POST",
      body: JSON.stringify({ batchId: batchId, rows: rows })
    });
  }

  function deleteBatch(batchId) {
    return requestJson("/api/sales/batch/" + encodeURIComponent(String(batchId || "")), {
      method: "DELETE"
    });
  }

  function fetchAggregates(opts) {
    var o = opts || {};
    var months = Array.isArray(o.months) ? o.months.join(",") : (o.months || "");
    var qs = buildQuery({
      groupBy: o.groupBy || "month",
      months: months,
      line: o.line,
      distributor: o.distributor
    });
    return requestJson("/api/reports/sales-aggregates" + qs, { method: "GET" });
  }

  w.SalesApi = Object.freeze({
    isEnabled: isEnabled,
    fetchPage: fetchPage,
    fetchAllPages: fetchAllPages,
    postBatch: postBatch,
    deleteBatch: deleteBatch,
    fetchAggregates: fetchAggregates
  });
})(typeof window !== "undefined" ? window : globalThis);
