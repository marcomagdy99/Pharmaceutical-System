/**
 * @file cache-bust.js
 * @description Centralized Mobile Cache Invalidation & Service Worker reload helper.
 * Cleans obsolete runtime caches and forces controller refresh upon version increment.
 */

(function () {
  "use strict";

  var FALLBACK_SW_VERSION = "v2.3.50";
  var VERSION_STORAGE_KEY = "pharmacare_sw_cleared_version";
  var isClearing = false;

  function detectExpectedVersion() {
    try {
      if (typeof window !== "undefined" && window.PHARMA_VERSION) {
        return String(window.PHARMA_VERSION);
      }
      if (typeof console !== "undefined" && typeof console.error === "function") {
        var pageName = (typeof location !== "undefined" && location.pathname) ? location.pathname : "unknown page";
        console.error("[cache-bust] window.PHARMA_VERSION is missing on " + pageName + "; load js/version.js before js/cache-bust.js.");
      }
      var scriptEl = typeof document !== "undefined" ? document.currentScript : null;
      if (!scriptEl && typeof document !== "undefined" && typeof document.querySelector === "function") {
        scriptEl = document.querySelector('script[src*="cache-bust.js"]');
      }
      var src = scriptEl && scriptEl.getAttribute ? scriptEl.getAttribute("src") : (scriptEl && scriptEl.src ? scriptEl.src : "");
      if (src) {
        var match = String(src).match(/[?&]v=([A-Za-z0-9._-]+)/);
        if (match && match[1]) return match[1];
      }
      if (typeof window !== "undefined" && window.EXPECTED_SW) {
        return String(window.EXPECTED_SW);
      }
    } catch (e) {}
    return FALLBACK_SW_VERSION;
  }

  function cleanupLegacyFlags() {
    try {
      if (typeof localStorage === "undefined") return;
      var toRemove = [];
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i);
        if (key && key.indexOf("pharmacare_sw_cleared_v") === 0 && key !== VERSION_STORAGE_KEY) {
          toRemove.push(key);
        }
      }
      for (var j = 0; j < toRemove.length; j++) {
        localStorage.removeItem(toRemove[j]);
      }
    } catch (e) {}
  }

  window.forceClearCacheAndReload = async function () {
    if (isClearing) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      if (typeof window.showToast === "function") {
        window.showToast("Cannot refresh cache while offline. Please reconnect first.", "warning");
      }
      return;
    }
    isClearing = true;
    try {
      if ("caches" in window && window.caches && typeof window.caches.keys === "function") {
        var keys = await window.caches.keys();
        await Promise.all(keys.map(function (k) { return window.caches.delete(k); }));
      }
      if (typeof navigator !== "undefined" && "serviceWorker" in navigator && navigator.serviceWorker && typeof navigator.serviceWorker.getRegistrations === "function") {
        var regs = await navigator.serviceWorker.getRegistrations();
        for (var i = 0; i < regs.length; i++) {
          await regs[i].unregister();
        }
      }
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.removeItem(VERSION_STORAGE_KEY);
        }
      } catch (e) {}
    } catch (e) {
      // Best-effort cleanup before reload
    } finally {
      isClearing = false;
    }
    if (window.location && typeof window.location.reload === "function") {
      window.location.reload();
    }
  };

  var expectedVersion = detectExpectedVersion();
  var expectedCacheName = "pharmacare-" + expectedVersion;
  var sessionReloadKey = "pharmacare_sw_reloaded_" + expectedVersion;

  // Never wipe caches or force reload when device is offline (preserves offline PWA)
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return;
  }

  try {
    cleanupLegacyFlags();
    var alreadyCleared = false;
    try {
      alreadyCleared = typeof localStorage !== "undefined" && localStorage.getItem(VERSION_STORAGE_KEY) === expectedVersion;
    } catch (e) {
      alreadyCleared = false;
    }
    if (alreadyCleared) return;

    // The new service worker deletes obsolete pharmacare-* caches on
    // activate. Deleting here first could leave no offline cache at all if
    // that install then fails, and reloading here plus controllerchange
    // reloaded the page twice per release.
    try {
      if (typeof localStorage !== "undefined") localStorage.setItem(VERSION_STORAGE_KEY, expectedVersion);
    } catch (e) {}
  } catch (e) {}
})();
