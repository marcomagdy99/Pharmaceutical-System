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


  // Marco, 2026-12-30: offline expenses/services must reach their server
  // tables when the network returns, not only the master copy. Failed
  // writes (network / 5xx) persist in a resend queue; a 409 means the row
  // already landed, so it leaves the queue as done.
  var QUEUE_KEY = "pharma_claims_queue";
  var flushing = false;

  function currentUserId() {
    try {
      var raw = (w.sessionStorage && w.sessionStorage.getItem("pharmaUser")) ||
        (w.localStorage && w.localStorage.getItem("pharmaUser"));
      var u = raw ? JSON.parse(raw) : null;
      return u && u.id ? String(u.id) : null;
    } catch (_) { return null; }
  }
  function readQueue() {
    try {
      var q = JSON.parse((w.localStorage && w.localStorage.getItem(QUEUE_KEY)) || "[]");
      return Array.isArray(q) ? q : [];
    } catch (_) { return []; }
  }
  function writeQueue(q) {
    try {
      if (q.length) w.localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
      else w.localStorage.removeItem(QUEUE_KEY);
    } catch (_) {}
  }
  function enqueue(entry) {
    var q = readQueue();
    var key = entry.method + " " + entry.path;
    q = q.filter(function (e) { return (e.method + " " + e.path) !== key; });
    entry.userId = currentUserId();
    entry.at = Date.now();
    q.push(entry);
    writeQueue(q);
  }
  function isRetryable(err) {
    return !err || !err.status || err.status >= 500;
  }
  async function queuedRequest(path, options, kind, id) {
    try {
      return await requestJson(path, options);
    } catch (err) {
      if (isRetryable(err)) {
        var body = {};
        try { body = JSON.parse((options && options.body) || "{}"); } catch (_) {}
        // Never persist a base64 attachment in the queue; the attachment
        // flush uploads it and the refreshed record carries the URL.
        if (body && typeof body.attachmentBase64 === "string" && body.attachmentBase64.indexOf("data:") === 0) {
          delete body.attachmentBase64;
        }
        enqueue({ method: (options && options.method) || "POST", path: path, body: body, kind: kind || null, id: id || (body && body.id) || null });
        err.queued = true;
      }
      throw err;
    }
  }
  function refreshedBody(entry) {
    var body = Object.assign({}, entry.body || {});
    try {
      var md = w.MASTER_DATA || {};
      var list = entry.kind === "expense" ? md.expenses : entry.kind === "service" ? md.services : null;
      var rec = Array.isArray(list) ? list.find(function (r) { return r && String(r.id) === String(entry.id); }) : null;
      if (rec) {
        if (entry.path === "/api/expenses" || entry.path === "/api/services") body = Object.assign({}, rec);
        if (body.attachmentBase64 && String(body.attachmentBase64).indexOf("data:") === 0) delete body.attachmentBase64;
      }
    } catch (_) {}
    return body;
  }
  async function flushQueue() {
    if (flushing || !isEnabled()) return 0;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return 0;
    // Attachments first, so a queued create carries the uploaded URL.
    if (typeof w.flushOfflineAttachments === "function") {
      try { await w.flushOfflineAttachments(); } catch (_) {}
    }
    flushing = true;
    var sent = 0;
    try {
      var me = currentUserId();
      var q = readQueue();
      var keep = [];
      for (var i = 0; i < q.length; i++) {
        var entry = q[i];
        if (entry.userId && me && entry.userId !== me) { keep.push(entry); continue; }
        var entryPath = entry.path || (entry.action === "receiptPatch"
          ? "/api/expenses/" + encodeURIComponent(String(entry.id)) : null);
        if (!entryPath) continue;
        try {
          await requestJson(entryPath, { method: entry.method, body: JSON.stringify(refreshedBody(entry)) });
          sent++;
        } catch (err) {
          if (err && err.status === 409) { sent++; continue; }
          if (isRetryable(err)) keep.push(entry);
          else console.warn("[ClaimsApi] Dropping queued request the server refused:", entry.path, err && err.message);
        }
      }
      // Preserve anything queued while flushing.
      var now = readQueue().filter(function (e) {
        return !q.some(function (old) { return old.method === e.method && old.path === e.path && old.at === e.at; });
      });
      writeQueue(keep.concat(now));
    } finally { flushing = false; }
    return sent;
  }
  if (typeof w.addEventListener === "function") {
    w.addEventListener("online", function () { flushQueue().catch(function () {}); });
  }

  function isEnabled() {
    return w.PHARMA_CLAIMS_API === true;
  }

  function listExpenses(opts) {
    var o = opts || {};
    return requestJson("/api/expenses" + buildQuery({ status: o.status, limit: o.limit, offset: o.offset }), { method: "GET" });
  }

  function createExpense(payload) {
    return queuedRequest("/api/expenses", { method: "POST", body: JSON.stringify(payload || {}) }, "expense", payload && payload.id);
  }

  function updateExpense(id, payload) {
    return queuedRequest("/api/expenses/" + encodeURIComponent(String(id)), { method: "PATCH", body: JSON.stringify(payload || {}) }, "expense", id);
  }

  function decideExpense(id, decision, expectedStatus, comment) {
    return queuedRequest("/api/expenses/" + encodeURIComponent(String(id)) + "/decision", {
      method: "POST",
      body: JSON.stringify({ decision: decision, expectedStatus: expectedStatus, comment: comment })
    });
  }

  function listServices(opts) {
    var o = opts || {};
    return requestJson("/api/services" + buildQuery({ status: o.status, limit: o.limit, offset: o.offset }), { method: "GET" });
  }

  function createService(payload) {
    return queuedRequest("/api/services", { method: "POST", body: JSON.stringify(payload || {}) }, "service", payload && payload.id);
  }

  function decideService(id, decision, expectedStatus) {
    return queuedRequest("/api/services/" + encodeURIComponent(String(id)) + "/decision", {
      method: "POST",
      body: JSON.stringify({ decision: decision, expectedStatus: expectedStatus })
    });
  }

  function decideServiceShare(serviceId, shareId, decision, expectedStatus) {
    return queuedRequest(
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
    decideServiceShare: decideServiceShare,
    flushQueue: flushQueue,
    pendingCount: function () { return readQueue().length; }
  });
  if (typeof setTimeout === "function" && (typeof navigator === "undefined" || navigator.onLine !== false)) {
    setTimeout(function () { flushQueue().catch(function () {}); }, 1500);
  }
})(typeof window !== "undefined" ? window : globalThis);
