/**
 * @file entity-api.js
 * @description Feature-flagged client helper for Phase 3 (users) & Phase 4 (settings & reference) endpoints.
 * Controlled by `window.PHARMA_ENTITY_API` (defaults to false).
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
    return w.PHARMA_ENTITY_API === true;
  }

  function updateMe(fields) {
    return requestJson("/api/users/me", {
      method: "PATCH",
      body: JSON.stringify(fields || {})
    });
  }

  function updateUser(id, fields) {
    return requestJson("/api/users/" + encodeURIComponent(String(id)), {
      method: "PATCH",
      body: JSON.stringify(fields || {})
    });
  }

  function getSettings() {
    return requestJson("/api/settings", { method: "GET" });
  }

  function saveSettings(settings, version) {
    return requestJson("/api/settings", {
      method: "PUT",
      body: JSON.stringify({ settings: settings, version: version })
    });
  }

  function getReference(entity, opts) {
    var o = opts || {};
    var qs = [];
    if (o.limit !== undefined && o.limit !== null) qs.push("limit=" + encodeURIComponent(String(o.limit)));
    if (o.offset !== undefined && o.offset !== null) qs.push("offset=" + encodeURIComponent(String(o.offset)));
    return requestJson("/api/reference/" + encodeURIComponent(String(entity)) + (qs.length ? "?" + qs.join("&") : ""), {
      method: "GET"
    });
  }

  w.EntityApi = Object.freeze({
    isEnabled: isEnabled,
    updateMe: updateMe,
    updateUser: updateUser,
    getSettings: getSettings,
    saveSettings: saveSettings,
    getReference: getReference
  });
})(typeof window !== "undefined" ? window : globalThis);
