/**
 * @file core-time.js
 * @description Network time engine and system-date helpers, extracted from app.js.
 * Loaded before app.js on every page that loads app.js.
 */

const NetworkTime = {
  offsetMs: 0,
  isSynced: false,
  syncSource: "none",
  basePerf: 0,
  baseServerMs: 0,
  lastSyncTime: 0,
  _syncPromise: null,

  async sync() {
    if (this._syncPromise) return this._syncPromise;
    this._syncPromise = this._doSync().finally(() => {
      this._syncPromise = null;
    });
    return this._syncPromise;
  },

  async _doSync() {
    // Attempt 1: Current Server Origin (HEAD request reads standard RFC 7231 Date header)
    try {
      const origin = (typeof window !== "undefined" && window.location && window.location.origin)
        ? window.location.origin
        : "";
      if (origin && !origin.startsWith("file:")) {
        const controller = (typeof AbortController !== "undefined") ? new AbortController() : null;
        const timeoutId = controller ? setTimeout(() => controller.abort(), 3500) : null;
        const res = await fetch(`${origin}/?_t=${Date.now()}`, {
          method: "HEAD",
          cache: "no-store",
          signal: controller ? controller.signal : undefined
        });
        if (timeoutId) clearTimeout(timeoutId);
        const dateHeader = res.headers ? res.headers.get("date") : null;
        if (dateHeader) {
          const serverMs = new Date(dateHeader).getTime();
          if (!isNaN(serverMs) && serverMs > 0) {
            this._applySync(serverMs, "origin");
            return true;
          }
        }
      }
    } catch (e) {
      // Origin HEAD failed or offline, fall through to session cache / device clock
    }

    // Attempt 2: Restore cached session sync if available
    // Note: Do NOT restore basePerf across page loads because performance.now() resets to 0 on every navigation.
    try {
      if (typeof sessionStorage !== "undefined") {
        const cachedOffset = sessionStorage.getItem("pharma_net_time_offset");
        if (cachedOffset !== null) {
          const parsedOffset = parseInt(cachedOffset, 10);
          if (!isNaN(parsedOffset)) {
            this.offsetMs = parsedOffset;
            this.basePerf = 0;
            this.baseServerMs = 0;
            this.isSynced = true;
            this.syncSource = "session_cache";
            return true;
          }
        }
      }
    } catch (e) {}

    return false;
  },

  _applySync(serverMs, source) {
    const localMs = Date.now();
    this.offsetMs = serverMs - localMs;
    this.baseServerMs = serverMs;
    this.basePerf = (typeof performance !== "undefined" && typeof performance.now === "function")
      ? performance.now()
      : 0;
    this.isSynced = true;
    this.syncSource = source;
    this.lastSyncTime = localMs;

    try {
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.setItem("pharma_net_time_offset", String(this.offsetMs));
        sessionStorage.setItem("pharma_net_time_perf", String(this.basePerf));
        sessionStorage.setItem("pharma_net_time_base", String(this.baseServerMs));
      }
    } catch (e) {}
  },

  now() {
    if (this.isSynced && this.basePerf && typeof performance !== "undefined" && typeof performance.now === "function") {
      const elapsed = performance.now() - this.basePerf;
      return new Date(this.baseServerMs + elapsed);
    }
    if (this.isSynced && this.offsetMs) {
      return new Date(Date.now() + this.offsetMs);
    }
    return new Date();
  },

  checkTampering(maxAllowedDriftMinutes = 5) {
    const verified = this.now();
    const device = new Date();
    const diffMs = device.getTime() - verified.getTime();
    const driftMinutes = Math.round(diffMs / 60000);
    const thresholdMs = maxAllowedDriftMinutes * 60 * 1000;
    const isTampered = Math.abs(diffMs) > thresholdMs;

    return {
      isTampered,
      driftMinutes,
      diffMs,
      isSynced: this.isSynced,
      syncSource: this.syncSource,
      serverTime: verified,
      deviceTime: device
    };
  }
};

window.NetworkTime = NetworkTime;
try {
  if (typeof window !== "undefined" && typeof Object.defineProperty === "function") {
    // Lock down critical methods on NetworkTime
    Object.defineProperty(NetworkTime, "checkTampering", { writable: false, configurable: false });
    Object.defineProperty(NetworkTime, "now", { writable: false, configurable: false });
    Object.defineProperty(NetworkTime, "sync", { writable: false, configurable: false });

    // Lock down window.NetworkTime reference
    Object.defineProperty(window, "NetworkTime", {
      value: NetworkTime,
      writable: false,
      configurable: false,
      enumerable: true
    });
  }
} catch (e) {}

// Auto-trigger sync on load and on reconnect
if (typeof window !== "undefined") {
  NetworkTime.sync();
  if (typeof window.addEventListener === "function") {
    window.addEventListener("online", () => NetworkTime.sync());
  }
}

// ============================================================================
// Section 0.5: Unified System Date Synchronizer
// Ensures visits, calendar, activities, and dashboard stay synchronized.
// If MASTER_DATA.systemDate is configured, it takes priority; otherwise uses NetworkTime.
// ============================================================================
function getSystemDate() {
  if (typeof window !== "undefined" && window.MASTER_DATA && window.MASTER_DATA.systemDate) {
    const d = new Date(window.MASTER_DATA.systemDate);
    if (!isNaN(d.getTime())) return d;
  }
  if (typeof window !== "undefined" && window.NetworkTime && typeof window.NetworkTime.now === "function") {
    return window.NetworkTime.now();
  }
  return new Date();
}

function getSystemTodayStr() {
  const d = getSystemDate();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

window.getSystemDate = getSystemDate;
window.getSystemTodayStr = getSystemTodayStr;

// ============================================================================
// Section 0.6: Bilingual Alphabetical Collation Utility (AR / EN)
// ============================================================================
function sortBilingualByName(a, b) {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  const getName = (item) => {
    if (!item) return "";
    if (typeof item === "string") return item.trim();
    return (item.name || item.nameAr || "").trim();
  };
  const nameA = getName(a);
  const nameB = getName(b);
  return nameA.localeCompare(nameB, ["en", "ar"], { numeric: true, sensitivity: "base" });
}
window.sortBilingualByName = sortBilingualByName;

// ============================================================================
// Section 1: Default Master Seed Data
