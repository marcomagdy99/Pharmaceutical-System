/**
 * @file firebase-sync.js
 * @description Cloud Firestore Realtime Synchronization for PharmaCare.
 * Keeps all devices (Mobile, Tablet, Desktop) synchronized in real-time,
 * while maintaining instantaneous local-first offline availability.
 */

(function () {
  "use strict";

  let db = null;
  let isListening = false;
  let isLocalPushInProgress = false;
  let pushQueuedWhileBusy = false;
  let pushDebounceTimer = null;
  let lastCloudTimestamp = 0;
  let masterConflictLatched = false;
  // Batch D: Directory payloads are scoped per user server-side. A device
  // cached before that change holds the full company Directory and the
  // ?since= poll would keep answering "unchanged", so force one full master
  // fetch (whose deletion sync prunes the local Directory) per scope version.
  const DIRECTORY_SCOPE_VERSION = "2";
  const DIRECTORY_SCOPE_STORAGE_KEY = "pharma_directory_scope_version";
  function setMasterConflictLatched(val) {
    masterConflictLatched = Boolean(val);
    if (typeof window !== "undefined") window.__masterConflictLatched = masterConflictLatched;
  }

  function setMasterUpdatedAtIso(isoStr) {
    if (!isoStr || typeof isoStr !== "string") return;
    window.__masterUpdatedAt = isoStr;
    try { localStorage.setItem("pharma_master_updated_at_iso", isoStr); } catch (_) {}
  }

  function getMasterUpdatedAtIso() {
    if (window.__masterUpdatedAt) return window.__masterUpdatedAt;
    try {
      const saved = localStorage.getItem("pharma_master_updated_at_iso");
      if (saved) {
        window.__masterUpdatedAt = saved;
        return saved;
      }
    } catch (_) {}
    return null;
  }

  function showMasterSyncBanner(message, allowReload = true) {
    if (typeof document === "undefined" || !document.body) return;
    let bar = document.getElementById("pharmaMasterSyncBanner");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "pharmaMasterSyncBanner";
      bar.setAttribute("role", "alert");
      bar.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:10999;background:#991b1b;color:#fff;padding:10px 16px;display:flex;align-items:center;justify-content:center;gap:12px;font-size:0.9rem;font-weight:600;box-shadow:0 2px 10px rgba(0,0,0,0.25);";
      document.body.appendChild(bar);
    }
    bar.replaceChildren();
    const span = document.createElement("span");
    span.textContent = message;
    bar.appendChild(span);
    if (allowReload) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "Reload";
      btn.style.cssText = "background:#fff;color:#991b1b;border:none;border-radius:6px;padding:4px 12px;font-weight:700;cursor:pointer;";
      btn.onclick = () => window.location.reload();
      bar.appendChild(btn);
    }
  }
  let isSalesListening = false;
  let isLocalSalesPushInProgress = false;
  let salesPushQueuedWhileBusy = false;
  let salesPushDebounceTimer = null;
  let lastCloudSalesTimestamp = 0;
  let salesViewIsSummary = false;

  function isSyntheticSalesRow(row) {
    return !row || typeof row !== "object" || row.id == null || String(row.id).trim() === "" || /^sum_\d+$/.test(String(row.id).trim());
  }

  // Initialize Firebase & Firestore directly (No conflicting IndexedDB persistence layer)
  function initFirestore() {
    if (typeof firebase === "undefined") {
      console.warn("[FirebaseSync] Firebase SDK not loaded yet.");
      return null;
    }
    if (!window.firebaseConfig || !window.firebaseConfig.apiKey) {
      console.warn("[FirebaseSync] Missing firebaseConfig.");
      return null;
    }

    try {
      if (!firebase.apps || !firebase.apps.length) {
        firebase.initializeApp(window.firebaseConfig);
      }
      if (typeof firebase.auth === "function") {
        window.firebaseAuth = firebase.auth();
      }
      db = firebase.firestore();
      window.db = db;
      return db;
    } catch (err) {
      console.error("[FirebaseSync] Initialization error:", err);
      return null;
    }
  }

  function getSalesSyncModeForPage() {
    try {
      const authU = typeof window !== "undefined" && typeof window.checkAuth === "function" ? window.checkAuth() : null;
      const authRole = authU ? (typeof window.normalizeRole === "function" ? window.normalizeRole(authU.role) : String(authU.role || "").toLowerCase()) : "";
      if (authRole === "hr") return "none";
      const p = (typeof window !== "undefined" && window.location && window.location.pathname) ? window.location.pathname.toLowerCase() : "";
      const file = p.split("/").pop() || "";
      if (file === "distributors.html") return "full";
      if (file === "" || file === "index.html" || file === "reports.html") return "summary";
      return "none";
    } catch (_) {
      return "full";
    }
  }

  function useApiBackend() {
    return Boolean(window.USE_SUPABASE_BACKEND && window.PHARMA_API_BASE);
  }

  function getApiToken() {
    try {
      return sessionStorage.getItem("pharma_jwt") || localStorage.getItem("pharma_jwt") || null;
    } catch (e) {
      return null;
    }
  }

  async function apiFetch(path, options = {}) {
    const token = getApiToken();
    const headers = Object.assign(
      { "Content-Type": "application/json" },
      options.headers || {},
      token ? { Authorization: `Bearer ${token}` } : {}
    );
    const res = await fetch(`${window.PHARMA_API_BASE}${path}`, Object.assign({}, options, { headers }));
    if (res && res.status === 401 && token && typeof window.purgeTamperedSession === "function") {
      window.purgeTamperedSession("API session expired or revoked (HTTP 401)");
    }
    return res;
  }

  function hasFirebaseAuthUser() {
    if (useApiBackend()) return Boolean(getApiToken());
    if (typeof firebase === "undefined" || typeof firebase.auth !== "function") return false;
    try {
      return Boolean(firebase.auth().currentUser);
    } catch (e) {
      return false;
    }
  }


  // Marco, 2026-12-30: attachments captured offline upload automatically
  // when the network returns. Expense receipts live in IndexedDB under
  // receiptLocalKey, service attachments as data URLs, leave certificates
  // under attachmentLocalKey; each becomes a storage URL on its record.
  let attachmentFlushInProgress = false;
  async function uploadDataUrl(dataUrl, nameHint) {
    const comma = String(dataUrl || "").indexOf(",");
    if (comma < 0) return null;
    const mime = (String(dataUrl).slice(5, comma).split(";")[0] || "image/jpeg").toLowerCase();
    const bin = atob(String(dataUrl).slice(comma + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const ext = mime === "application/pdf" ? "pdf" : mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
    const fd = new FormData();
    fd.append("file", new Blob([bytes], { type: mime }), (nameHint || "attachment") + "." + ext);
    const token = getApiToken();
    const res = await fetch(`${window.PHARMA_API_BASE}/api/uploads/receipts`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: fd
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.url) throw new Error((data && data.error) || ("HTTP " + res.status));
    return data;
  }
  async function flushOfflineAttachments() {
    if (attachmentFlushInProgress || !useApiBackend() || !hasFirebaseAuthUser()) return 0;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return 0;
    if (!window.MASTER_DATA) return 0;
    attachmentFlushInProgress = true;
    let uploaded = 0;
    try {
      const me = window.currentUser && window.currentUser.id ? String(window.currentUser.id) : null;
      const isAdmin = window.currentUser && String(window.currentUser.role || "").toLowerCase() === "admin";
      const mine = (ownerId) => isAdmin || !me || !ownerId || String(ownerId) === me;
      const idbGet = async (key) => (window.PharmaIDB && typeof window.PharmaIDB.get === "function") ? window.PharmaIDB.get(key) : null;
      const idbDel = async (key) => { if (window.PharmaIDB && typeof window.PharmaIDB.del === "function") await window.PharmaIDB.del(key); };

      for (const exp of (Array.isArray(window.MASTER_DATA.expenses) ? window.MASTER_DATA.expenses : [])) {
        if (!exp || !exp.receiptLocalKey || exp.receiptPath || !mine(exp.requesterId)) continue;
        const dataUrl = await idbGet(exp.receiptLocalKey);
        if (!dataUrl) continue;
        const up = await uploadDataUrl(dataUrl, "receipt");
        exp.receiptUrl = up.url;
        exp.receiptPath = up.path || null;
        const oldKey = exp.receiptLocalKey;
        exp.receiptLocalKey = null;
        exp.receiptLocalMime = null;
        await idbDel(oldKey);
        uploaded++;
        // Keep the expenses table row in step with the master copy.
        try {
          if (window.ClaimsApi && typeof window.ClaimsApi.updateExpense === "function") {
            await window.ClaimsApi.updateExpense(exp.id, { receiptPath: exp.receiptPath, receiptUrl: exp.receiptUrl });
          } else {
            // Queue for the ClaimsApi resend flush on the Activities page.
            const q = JSON.parse(localStorage.getItem("pharma_claims_queue") || "[]");
            q.push({ method: "PATCH", action: "receiptPatch", body: { receiptPath: exp.receiptPath, receiptUrl: exp.receiptUrl }, kind: "expense", id: exp.id, userId: me, at: Date.now() });
            localStorage.setItem("pharma_claims_queue", JSON.stringify(q));
          }
        } catch (_) {}
      }
      for (const srv of (Array.isArray(window.MASTER_DATA.services) ? window.MASTER_DATA.services : [])) {
        if (!srv || typeof srv.attachmentBase64 !== "string" || !srv.attachmentBase64.startsWith("data:") || !mine(srv.requesterId)) continue;
        const up = await uploadDataUrl(srv.attachmentBase64, "service-attachment");
        srv.attachmentBase64 = up.url;
        srv.attachmentPath = up.path || null;
        uploaded++;
      }
      for (const lv of (Array.isArray(window.MASTER_DATA.leaves) ? window.MASTER_DATA.leaves : [])) {
        if (!lv || !lv.attachmentLocalKey || lv.attachmentUrl || !mine(lv.userId || lv.requesterId)) continue;
        const dataUrl = await idbGet(lv.attachmentLocalKey);
        if (!dataUrl) continue;
        const up = await uploadDataUrl(dataUrl, "leave-attachment");
        lv.attachmentUrl = up.url;
        lv.attachmentPath = up.path || null;
        const oldKey = lv.attachmentLocalKey;
        lv.attachmentLocalKey = null;
        await idbDel(oldKey);
        uploaded++;
      }
      if (uploaded > 0) {
        window._suppressCloudPush = true;
        try { if (typeof window.saveDataToStorage === "function") window.saveDataToStorage(); }
        finally { window._suppressCloudPush = false; }
        if (typeof window.markMasterDirty === "function") window.markMasterDirty();
        if (typeof window.showToast === "function") {
          window.showToast(`${uploaded} offline attachment(s) uploaded.`, "success");
        }
      }
    } catch (err) {
      console.warn("[FirebaseSync] Offline attachment upload deferred:", err && err.message ? err.message : err);
    } finally {
      attachmentFlushInProgress = false;
    }
    return uploaded;
  }
  window.flushOfflineAttachments = flushOfflineAttachments;

  function hasToastBeenShown(notifId) {
    try {
      const raw = sessionStorage.getItem("pharma_shown_notif_toasts");
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr) && arr.includes(String(notifId))) return true;
      }
    } catch (e) {}
    return false;
  }

  function markToastShown(notifId) {
    try {
      const raw = sessionStorage.getItem("pharma_shown_notif_toasts");
      const arr = raw ? JSON.parse(raw) : [];
      if (Array.isArray(arr) && !arr.includes(String(notifId))) {
        arr.push(String(notifId));
        sessionStorage.setItem("pharma_shown_notif_toasts", JSON.stringify(arr));
      }
    } catch (e) {}
  }

  // Deep entity merger from Cloud into local window.MASTER_DATA
  function persistedMasterDirty() {
    try {
      const raw = localStorage.getItem("pharma_master_dirty");
      if (!raw) return false;
      const marker = JSON.parse(raw);
      const uid = (window.currentUser && window.currentUser.id) || localStorage.getItem("userId") || "";
      if (marker && marker.uid && uid && String(marker.uid) !== String(uid)) return false;
      window.__masterPendingOffline = true;
      return true;
    } catch (_) { return false; }
  }
  function mergeCloudIntoLocal(cloudData, isInitialSync = false) {
    if (persistedMasterDirty() || window.__masterPushDirty) return false;
    if (!window.MASTER_DATA || !cloudData) return false;
    let hasChanges = false;

    // Distributors mapping/import collections are admin-only on the server
    // now; prune any pre-change local cache for non-admins instead of
    // keeping columnMap/importBatches/pharmacyOverrides/bulkWeights alive.
    const authUserForScope = (window.checkAuth ? window.checkAuth() : null) ||
      (window.MASTER_DATA && window.MASTER_DATA.currentUser);
    const scopeRole = authUserForScope
      ? (typeof window.normalizeRole === "function" ? window.normalizeRole(authUserForScope.role) : String(authUserForScope.role || "").toLowerCase())
      : "";
    if (scopeRole && scopeRole !== "admin") {
      ["importBatches", "pharmacyOverrides", "bulkWeights", "sales"].forEach((key) => {
        if (Array.isArray(window.MASTER_DATA[key]) && window.MASTER_DATA[key].length) {
          window.MASTER_DATA[key] = [];
          hasChanges = true;
        }
      });
    }

    // List of collection arrays to sync
    const arrayCollections = [
      "users",
      "doctors",
      "hospitals",
      "pharmacies",
      "leaves",
      "sales",
      "announcements",
      "quizzes",
      "areas",
      "productLines",
      "distributors",
      "territoryHistory",
      "importBatches",
      "pharmacyOverrides",
      "notifications",
      "accountLocationRequests",
      "bulkWeights",
      "targets",
      "expenses",
      "services",
      "quizScores",
      "specialties"
    ];

    arrayCollections.forEach((collKey) => {
      if (Array.isArray(cloudData[collKey])) {
        if (!Array.isArray(window.MASTER_DATA[collKey])) {
          window.MASTER_DATA[collKey] = [];
        }
        const isMock = (it) => {
          if (!it || !it.id) return false;
          const id = String(it.id).trim();
          if (collKey === "doctors" && /^d\d+$/i.test(id)) return true;
          if (collKey === "pharmacies" && (/^ph\d+$/i.test(id) || /^p\d+$/i.test(id) || /^ph_179062600000[1-7]$/.test(id))) return true;
          if (collKey === "hospitals" && /^h\d+$/i.test(id)) return true;
          if (collKey === "sales" && (/^s\d+$/i.test(id) || /^ds_s\d+$/i.test(id))) return true;
          if (collKey === "leaves" && /^l\d+$/i.test(id)) return true;
          if (collKey === "quizzes" && (id === "quiz_101" || id === "quiz_102" || /^q\d+$/i.test(id))) return true;
          // Note: areas and productLines are NOT filtered as mock — line1/line2/area1/area2 are real data
          return false;
        };

        // Filter local list of any legacy mock records
        window.MASTER_DATA[collKey] = window.MASTER_DATA[collKey].filter((it) => !isMock(it));
        const localList = window.MASTER_DATA[collKey];

        const newIncomingNotifs = [];

        // Merge or append real items by ID (or email for users)
        cloudData[collKey].forEach((cloudItem) => {
          if (!cloudItem || isMock(cloudItem)) return;
          if (collKey === "notifications") {
            if (cloudItem.titleEn) cloudItem.title = cloudItem.titleEn;
            if (cloudItem.messageEn) cloudItem.message = cloudItem.messageEn;
          }
          const itemId = cloudItem.id;
          if (itemId) {
            const localIdx = localList.findIndex((it) => {
              if (!it) return false;
              if (it.id === itemId) return true;
              if (collKey === "users") {
                const itEmail = (it.email || "").toLowerCase().trim();
                const cloudEmail = (cloudItem.email || "").toLowerCase().trim();
                if (itEmail && cloudEmail && itEmail === cloudEmail) return true;
              }
              return false;
            });
            if (localIdx >= 0) {
              if (localList[localIdx] && localList[localIdx].isOffline && !localList[localIdx].syncedToCloud) return;
              // A local edit not yet confirmed by the server must not be
              // overwritten by the poll merge; the pending push (or its
              // conflict banner) decides, not silent replacement.
              if (window.__masterPushDirty || window.__masterPendingOffline || pushQueuedWhileBusy) return;
              const localStr = JSON.stringify(localList[localIdx]);
              const cloudStr = JSON.stringify(cloudItem);
              if (localStr !== cloudStr) {
                localList[localIdx] = Object.assign({}, cloudItem);
                hasChanges = true;
              }
            } else {
              localList.push(cloudItem);
              hasChanges = true;
              if (collKey === "notifications") {
                newIncomingNotifs.push(cloudItem);
              }
            }
          }
        });

        // ✅ Deletion sync: remove local items that no longer exist in cloud (including when cloud collection is cleared to [])
        const validCloudItems = cloudData[collKey].filter((it) => it && !isMock(it));
        if (Array.isArray(cloudData[collKey]) && !window.__masterPushDirty && !window.__masterPendingOffline && !pushQueuedWhileBusy) {
          const cloudIds = new Set(validCloudItems.map((it) => String(it.id)));
          const beforeLen = window.MASTER_DATA[collKey].length;
          window.MASTER_DATA[collKey] = window.MASTER_DATA[collKey].filter((it) => {
            if (!it || !it.id) return false;
            // Never prune locally-created offline items waiting to sync
            if (it.isOffline && !it.syncedToCloud) return true;
            return cloudIds.has(String(it.id));
          });
          if (window.MASTER_DATA[collKey].length !== beforeLen) {
            hasChanges = true;
          }
        }

        // Ensure notifications are sorted newest first
        if (collKey === "notifications" && Array.isArray(window.MASTER_DATA.notifications)) {
          window.MASTER_DATA.notifications.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

          // Toast prompt strictly for live newly arrived notifications (never on initial page load / navigation)
          const authUser = (window.checkAuth ? window.checkAuth() : null) || (window.MASTER_DATA && window.MASTER_DATA.currentUser);
          const currentUid = authUser ? authUser.id : null;
          if (!isInitialSync && currentUid && newIncomingNotifs.length > 0 && typeof window.showToast === "function") {
            newIncomingNotifs.forEach((n) => {
              const nId = String(n.id || "");
              const alreadyRead = n.read || (Array.isArray(n.readBy) && n.readBy.includes(currentUid));
              if ((n.userId === currentUid || n.userId === "all") && !alreadyRead && !hasToastBeenShown(nId)) {
                markToastShown(nId);
                window.showToast(`${n.title || n.message || "New Notification"}`, "info");
              }
            });
          }
        }

        // Ensure users list is strictly unique by email and ID
        if (collKey === "users") {
          const seenIds = new Set();
          const seenEmails = new Set();
          window.MASTER_DATA.users = window.MASTER_DATA[collKey].filter((u) => {
            if (!u) return false;
            const idKey = String(u.id);
            const emailKey = (u.email || "").toLowerCase().trim();
            if (seenIds.has(idKey) || (emailKey && seenEmails.has(emailKey))) {
              hasChanges = true;
              return false;
            }
            seenIds.add(idKey);
            if (emailKey) seenEmails.add(emailKey);
            return true;
          });
        }

        // If cloud collection has more items than local, mark changes
        if (cloudData[collKey].length > window.MASTER_DATA[collKey].length) {
          hasChanges = true;
        }
      }
    });

    // Object singletons (e.g. companySettings)
    if (cloudData.companySettings && typeof cloudData.companySettings === "object") {
      const curSettingsStr = JSON.stringify(window.MASTER_DATA.companySettings || {});
      const newSettingsStr = JSON.stringify(cloudData.companySettings);
      if (curSettingsStr !== newSettingsStr) {
        window.MASTER_DATA.companySettings = Object.assign(
          {},
          window.MASTER_DATA.companySettings || {},
          cloudData.companySettings
        );
        hasChanges = true;
      }
      try {
        localStorage.setItem("pharma_company_settings", JSON.stringify(window.MASTER_DATA.companySettings));
      } catch (e) {}
    }

    // Sync Object maps (salesBudgets & _activitiesByUser & publicHolidays)
    if (cloudData.salesBudgets && typeof cloudData.salesBudgets === "object") {
      const curBudgetsStr = JSON.stringify(window.MASTER_DATA.salesBudgets || {});
      const newBudgetsStr = JSON.stringify(cloudData.salesBudgets);
      if (curBudgetsStr !== newBudgetsStr) {
        window.MASTER_DATA.salesBudgets = Object.assign({}, cloudData.salesBudgets);
        try {
          localStorage.setItem("pharma_sales_budgets", JSON.stringify(window.MASTER_DATA.salesBudgets));
        } catch (e) {}
        hasChanges = true;
      }
    }

    if (cloudData._activitiesByUser && typeof cloudData._activitiesByUser === "object") {
      const curActsStr = JSON.stringify(window.MASTER_DATA._activitiesByUser || {});
      const newActsStr = JSON.stringify(cloudData._activitiesByUser);
      if (curActsStr !== newActsStr) {
        window.MASTER_DATA._activitiesByUser = Object.assign({}, cloudData._activitiesByUser);
        Object.keys(window.MASTER_DATA._activitiesByUser).forEach((uid) => {
          try {
            localStorage.setItem(`pharma_activities_data_${uid}`, JSON.stringify(window.MASTER_DATA._activitiesByUser[uid]));
          } catch (e) {}
        });
        hasChanges = true;
      }
    }

    if (Array.isArray(cloudData.publicHolidays)) {
      const curHolidaysStr = JSON.stringify(window.MASTER_DATA.publicHolidays || []);
      const newHolidaysStr = JSON.stringify(cloudData.publicHolidays);
      if (curHolidaysStr !== newHolidaysStr) {
        window.MASTER_DATA.publicHolidays = cloudData.publicHolidays;
        try {
          localStorage.setItem("pharma_public_holidays", JSON.stringify(window.MASTER_DATA.publicHolidays));
        } catch (e) {}
        hasChanges = true;
      }
    }

    if (cloudData.dmAccompaniments && typeof cloudData.dmAccompaniments === "object" && !Array.isArray(cloudData.dmAccompaniments)) {
      const curAccStr = JSON.stringify(window.MASTER_DATA.dmAccompaniments || {});
      const newAccStr = JSON.stringify(cloudData.dmAccompaniments);
      if (curAccStr !== newAccStr) {
        window.MASTER_DATA.dmAccompaniments = Object.assign({}, cloudData.dmAccompaniments);
        try {
          localStorage.setItem("pharma_dm_accompaniments", JSON.stringify(window.MASTER_DATA.dmAccompaniments));
        } catch (e) {}
        hasChanges = true;
      }
    }

    return hasChanges;
  }

  // Push local state to Firestore
  async function pushLocalToCloud(immediate = false) {
    if (window._suppressCloudPush) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      window.__masterPendingOffline = true;
      updateSyncStatusUI("offline");
      return;
    }
    if (!useApiBackend()) {
      if (!db) {
        db = initFirestore();
        if (!db) return;
      }
    }
    if (!hasFirebaseAuthUser()) return false;
    if (!window.MASTER_DATA) return;

    clearTimeout(pushDebounceTimer);

    const executePush = async () => {
      if (masterConflictLatched) return;
      if (window.__masterPushDirty && !immediate) return;
      if (isLocalPushInProgress) {
        pushQueuedWhileBusy = true;
        return;
      }
      try {
        if (!hasFirebaseAuthUser()) return;
        isLocalPushInProgress = true;
        // A Sick leave captured offline must carry its certificate URL
        // before the master PUT, or the server refuses the whole save.
        await flushOfflineAttachments();
        window.__masterPushTransportError = null;
        updateSyncStatusUI("syncing");

        const { distributorSales, visits, ...cleanMasterData } = window.MASTER_DATA;
        if (typeof window.assertPayloadBudget === "function") {
          try {
            window.assertPayloadBudget(cleanMasterData);
          } catch (budgetErr) {
            const msg = (budgetErr && budgetErr.message) ? String(budgetErr.message) : "Master payload exceeds 3.5 MB budget.";
            window.__saveFailed = { at: Date.now(), message: msg };
            if (typeof window.showSaveFailureBanner === "function") {
              window.showSaveFailureBanner(msg);
            }
            updateSyncStatusUI("error");
            return;
          }
        }
        let serverMasterTs = null;
        if (useApiBackend()) {
          let baseUpdatedAt = getMasterUpdatedAtIso();
          if (!baseUpdatedAt) {
            try {
              const preRes = await apiFetch("/api/state/master");
              if (preRes && preRes.ok) {
                const preJson = await preRes.json().catch(() => null);
                if (preJson && preJson.updatedAt) {
                  setMasterUpdatedAtIso(preJson.updatedAt);
                  baseUpdatedAt = preJson.updatedAt;
                }
              }
            } catch (_) {}
          }
          const sendMasterPut = async (attemptBaseUpdatedAt) => {
            const putBody = { payload: cleanMasterData };
            if (attemptBaseUpdatedAt) putBody.baseUpdatedAt = attemptBaseUpdatedAt;
            return apiFetch("/api/state/master", {
              method: "PUT",
              body: JSON.stringify(putBody)
            });
          };

          // No automatic 409 retry: resending the same stale payload with a
          // fresh baseUpdatedAt would silently overwrite whoever saved in
          // between. Fall through to the conflict path below instead, which
          // preserves the local payload and asks the user to reload.
          let res = await sendMasterPut(baseUpdatedAt);

          if (res.status === 409) {
            setMasterConflictLatched(true);
            window.__masterPushDirty = true;
            pushQueuedWhileBusy = false;
            updateSyncStatusUI("conflict");
            if (window.PharmaIDB && typeof window.PharmaIDB.set === "function") {
              try {
                await window.PharmaIDB.set("pharma_pending_master", { payload: cleanMasterData, at: Date.now() });
              } catch (_) {}
            }
            const conflictMsg = "Someone else saved a change. Reload to see the latest version.";
            window.__saveFailed = { at: Date.now(), message: conflictMsg, status: 409 };
            showMasterSyncBanner(conflictMsg, true);
            return;
          }
          if (res.status === 428) {
            pushQueuedWhileBusy = false;
            try {
              if (!sessionStorage.getItem("pharma_428_reloaded")) {
                sessionStorage.setItem("pharma_428_reloaded", "1");
                window.location.reload();
                return;
              }
            } catch (_) {}
            const msg428 = "HTTP 428 (baseUpdatedAt required)";
            window.__masterPushDirty = true;
            window.__saveFailed = { at: Date.now(), message: msg428, status: 428 };
            if (typeof window.showSaveFailureBanner === "function") window.showSaveFailureBanner(msg428);
            updateSyncStatusUI("error");
            return;
          }
          if (res.status === 400) {
            const errJson = await res.json().catch(() => ({}));
            if (Array.isArray(errJson.missing) && errJson.missing.length > 0) {
              masterConflictLatched = true;
              pushQueuedWhileBusy = false;
              updateSyncStatusUI("error");
              const msgMissing = `Save rejected: incomplete client payload (missing: ${errJson.missing.join(", ")}).`;
              window.__saveFailed = { at: Date.now(), message: msgMissing, status: 400 };
              showMasterSyncBanner(msgMissing, true);
              return;
            }
            const msg400 = (errJson && errJson.error) ? String(errJson.error) : "HTTP 400";
            window.__masterPushDirty = true;
            window.__saveFailed = { at: Date.now(), message: msg400, status: 400 };
            if (typeof window.showSaveFailureBanner === "function") window.showSaveFailureBanner(msg400);
            updateSyncStatusUI("error");
            return;
          }
          if (!res.ok) {
            const errJson = await res.json().catch(() => ({}));
            const errMsg = (errJson && errJson.error) ? String(errJson.error) : `HTTP ${res.status}`;
            if (res.status >= 500) {
              const delays = [5000, 30000, 120000];
              const attempt = Number(window.__master5xxRetryCount || 0);
              if (attempt < delays.length) {
                window.__master5xxRetryCount = attempt + 1;
                const delayMs = delays[attempt];
                if (window.__master5xxRetryTimer) clearTimeout(window.__master5xxRetryTimer);
                window.__master5xxRetryTimer = setTimeout(() => {
                  window.__master5xxRetryTimer = null;
                  if (typeof window.pushLocalToCloud === "function") window.pushLocalToCloud(true);
                }, delayMs);
              }
            }
            window.__masterPushDirty = true;
            window.__saveFailed = { at: Date.now(), message: errMsg, status: res.status };
            if (typeof window.showSaveFailureBanner === "function") {
              window.showSaveFailureBanner(errMsg);
            }
            updateSyncStatusUI("error");
            return;
          }
          window.__master5xxRetryCount = 0;
          window.__masterPendingOffline = false;
          if (typeof window.clearMasterDirty === "function") window.clearMasterDirty();
          if (window.__master5xxRetryTimer) {
            clearTimeout(window.__master5xxRetryTimer);
            window.__master5xxRetryTimer = null;
          }
          setMasterConflictLatched(false);
          window.__masterPushDirty = false;
          window.__masterPushTransportError = null;
          window.__saveFailed = null;
          if (typeof window.clearSaveFailureBanner === "function") {
            window.clearSaveFailureBanner();
          }
          if (window.PharmaIDB && typeof window.PharmaIDB.set === "function") {
            try { await window.PharmaIDB.set("pharma_pending_master", null); } catch (_) {}
          }
          try {
            const j = await res.json();
            if (j && j.updatedAt) {
              setMasterUpdatedAtIso(j.updatedAt);
              const parsedTs = Date.parse(j.updatedAt);
              if (!isNaN(parsedTs)) serverMasterTs = parsedTs;
            }
            if (j && Array.isArray(j.serverLeaves) && j.serverLeaves.length > 0 && window.MASTER_DATA && Array.isArray(window.MASTER_DATA.leaves)) {
              const byId = new Map(j.serverLeaves.map((l) => [String(l.id), l]));
              window.MASTER_DATA.leaves = window.MASTER_DATA.leaves.map((l) => (l && byId.has(String(l.id)) ? byId.get(String(l.id)) : l));
              try {
                const rawCached = localStorage.getItem("pharma_master_data");
                if (rawCached) {
                  const parsedCached = JSON.parse(rawCached);
                  if (parsedCached && Array.isArray(parsedCached.leaves)) {
                    parsedCached.leaves = parsedCached.leaves.map((l) => (l && byId.has(String(l.id)) ? byId.get(String(l.id)) : l));
                    localStorage.setItem("pharma_master_data", JSON.stringify(parsedCached));
                  }
                }
              } catch (_) {}
              if (window.leavesApp && typeof window.leavesApp.renderHistory === "function") window.leavesApp.renderHistory();
              if (window.leavesApp && typeof window.leavesApp.renderHrAllLeaves === "function") window.leavesApp.renderHrAllLeaves();
            }
            if (j && Array.isArray(j.catalogRejected) && j.catalogRejected.length > 0) {
              // The save went through, but the server refused some records. Say so:
              // a silent revert looks like the edit was saved.
              const n = j.catalogRejected.length;
              const collections = Array.from(new Set(j.catalogRejected.map((r) => String(r.collection || "")))).filter(Boolean);
              const msg = `${n} change(s)${collections.length ? ` in ${collections.join(", ")}` : ""} were not saved: your role cannot change those records.`;
              console.warn("[FirebaseSync] master write refused for some records:", j.catalogRejected);
              if (typeof window.showToast === "function") window.showToast(msg, "warning");
            }
            try { sessionStorage.removeItem("pharma_428_reloaded"); } catch (_) {}
          } catch (_) {}
        } else {
          const payloadString = JSON.stringify(cleanMasterData);
          await db.collection("app_state").doc("master_data").set({
            updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
            updatedAtMs: Date.now(),
            updatedBy: (hasFirebaseAuthUser() && firebase.auth().currentUser.email) || (window.currentUser && (window.currentUser.email || window.currentUser.id)) || "system",
            payload: payloadString
          }, { merge: true });
        }

        lastCloudTimestamp = serverMasterTs || Date.now();
        try { localStorage.setItem("pharma_master_updated_at", String(lastCloudTimestamp)); } catch (_) {}
        console.log("[FirebaseSync] Master data successfully synced to Cloud Firestore.");
        updateSyncStatusUI("synced");

      } catch (err) {
        console.error("[FirebaseSync] Error syncing to Firestore:", err);
        window.__masterPendingOffline = true;
        window.__masterPushTransportError = { at: Date.now(), message: String((err && err.message) || err) };
        if (typeof window.showSaveFailureBanner === "function") {
          window.showSaveFailureBanner("Could not reach the server. Your changes are saved on this device; retry when you are back online.");
        }
        updateSyncStatusUI("error");
      } finally {
        setTimeout(() => {
          isLocalPushInProgress = false;
          if (pushQueuedWhileBusy) {
            pushQueuedWhileBusy = false;
            pushLocalToCloud(false);
          }
        }, 300);
      }
    };

    if (immediate) {
      await executePush();
    } else {
      pushDebounceTimer = setTimeout(executePush, 350);
    }
  }


  // Trigger distributor & sales specific views
  let _distNotifyTimer = null;
  function notifyDistributorViews() {
    clearTimeout(_distNotifyTimer);
    _distNotifyTimer = setTimeout(() => {
      if (typeof window.renderImportBatches === "function") {
        try { window.renderImportBatches(); } catch (e) {}
      }
      if (typeof window.renderPendingAreas === "function") {
        try { window.renderPendingAreas(); } catch (e) {}
      }
      if (typeof window.renderPendingProducts === "function") {
        try { window.renderPendingProducts(); } catch (e) {}
      }
      if (typeof window.renderMappedAliases === "function") {
        try { window.renderMappedAliases(); } catch (e) {}
      }
      if (typeof window.renderDistributors === "function") {
        try { window.renderDistributors(); } catch (e) {}
      }
      if (typeof window.updateStats === "function") {
        try { window.updateStats(); } catch (e) {}
      }
      if (typeof window.renderDashboard === "function") {
        try { window.renderDashboard(); } catch (e) {}
      }
      if (typeof window.renderSalesReport === "function") {
        const salesPanel = document.getElementById("tabPanel-sales");
        const salesRes = document.getElementById("salesResultsContainer");
        if (salesPanel && salesPanel.classList.contains("active") && salesRes && salesRes.style.display === "block") {
          try { window.renderSalesReport(true); } catch (e) {}
        }
      }
      if (typeof window.renderAchievementsReport === "function") {
        const achPanel = document.getElementById("tabPanel-achievements");
        const achRes = document.getElementById("achievementsResultsContainer");
        if (achPanel && achPanel.classList.contains("active") && achRes && achRes.style.display === "block") {
          try { window.renderAchievementsReport(); } catch (e) {}
        }
      }
    }, 60);
  }

  // Trigger UI updates across known view components
  function notifyActiveViews(parsedData) {
    // 1. User Management view
    if (window.userMgmt && typeof window.userMgmt.render === "function") {
      try {
        window.userMgmt.render();
      } catch (e) {
        console.warn("[FirebaseSync] userMgmt.render error:", e);
      }
    }

    // 2. Visits Manager view (Only refresh timeline if user has already explicitly loaded it via Show button)
    if (typeof window.renderVisits === "function") {
      try {
        if (window.hasLoadedTimelineOnce) {
          window.renderVisits(true);
        }
      } catch (e) {
        console.warn("[FirebaseSync] renderVisits error:", e);
      }
    } else if (window.visitsManager && typeof window.visitsManager.render === "function") {
      try {
        if (window.hasLoadedTimelineOnce) {
          window.visitsManager.render();
        }
      } catch (e) {
        console.warn("[FirebaseSync] visitsManager.render error:", e);
      }
    }

    // 3. Areas view
    if (window.areaMgmt && typeof window.areaMgmt.render === "function") {
      try {
        window.areaMgmt.render();
      } catch (e) {
        console.warn("[FirebaseSync] areaMgmt.render error:", e);
      }
    }

    // 4. Products view
    if (window.productMgmt && typeof window.productMgmt.render === "function") {
      try {
        window.productMgmt.render();
      } catch (e) {
        console.warn("[FirebaseSync] productMgmt.render error:", e);
      }
    }

    // 5. Dashboard view
    if (typeof window.renderDashboard === "function") {
      try {
        window.renderDashboard();
      } catch (e) {
        console.warn("[FirebaseSync] renderDashboard error:", e);
      }
    }

    // 6. Topbar
    if (typeof window.renderTopbar === "function") {
      try {
        window.renderTopbar();
      } catch (e) {
        console.warn("[FirebaseSync] renderTopbar error:", e);
      }
    }

    // 6b. Distributor & Sales views
    notifyDistributorViews();

    // 6c. Apply branding settings if on login page or any branded view
    if (typeof window.applyBrandSettings === "function") {
      try {
        window.applyBrandSettings();
      } catch (e) {
        console.warn("[FirebaseSync] applyBrandSettings error:", e);
      }
    }

    // 6d. Realtime Notification UI
    if (typeof window.updateWorkflowNotifUI === "function") {
      try {
        window.updateWorkflowNotifUI();
      } catch (e) {
        console.warn("[FirebaseSync] updateWorkflowNotifUI error:", e);
      }
    }

    // 7. General event bus
    document.dispatchEvent(new CustomEvent("pharma:storage:synced", {
      detail: { key: "pharma_master_data", source: "cloud" }
    }));
    document.dispatchEvent(new CustomEvent("pharma:store:changed", {
      detail: { entity: "all", action: "cloud_sync", payload: parsedData }
    }));
  }


  // Push distributor sales data to its own dedicated Firestore document
  async function pushSalesToCloud(immediate = false) {
    if (window._suppressCloudPush) return false;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      window.__masterPendingOffline = true;
      updateSyncStatusUI("offline");
      return false;
    }
    if (!useApiBackend()) {
      if (!db) {
        db = initFirestore();
        if (!db) return false;
      }
    }
    if (!hasFirebaseAuthUser()) return false;
    if (!window.MASTER_DATA) return false;

    clearTimeout(salesPushDebounceTimer);

    const executeSalesPush = async () => {
      const candidateSales = (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.distributorSales)) ? window.MASTER_DATA.distributorSales : [];
      if (candidateSales.length === 0) {
        window.__salesPushBlocked = { at: Date.now(), reason: "empty" };
        if (typeof window.showSaveFailureBanner === "function") {
          window.showSaveFailureBanner("No sales rows to save; the ledger was left unchanged.");
        }
        return false;
      }
      if (salesViewIsSummary || getSalesSyncModeForPage() === "summary" || candidateSales.some(isSyntheticSalesRow) || window.__salesTruncated === true) {
        console.warn("[FirebaseSync] Refusing to push a summary or truncated payload as the ledger");
        window.__salesPushBlocked = { at: Date.now(), reason: window.__salesTruncated ? "truncated" : "summary" };
        if (window.__salesTruncated === true && typeof window.showSaveFailureBanner === "function") {
          window.showSaveFailureBanner("The sales ledger is larger than 50,000 rows and cannot be saved from the browser. Use the import path or narrow the ledger first.");
        }
        return false;
      }
      if (isLocalSalesPushInProgress) {
        // Queued: the follow-up push reads the latest rows when it runs.
        salesPushQueuedWhileBusy = true;
        return true;
      }
      window.__salesPushBlocked = null;
      const batchId = "b_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      try {
        if (!hasFirebaseAuthUser()) return false;
        isLocalSalesPushInProgress = true;
        updateSyncStatusUI("syncing");

        const sales = window.MASTER_DATA.distributorSales || [];
        let serverUpdatedAt = null;
        if (useApiBackend()) {
          const CHUNK_SIZE = 1500;
          if (sales.length <= CHUNK_SIZE) {
            const res = await apiFetch("/api/state/distributor-sales", {
              method: "PUT",
              body: JSON.stringify({ mode: "replace", isFinal: true, batchId, payload: sales })
            });
            if (!res.ok) {
              const errJson = await res.json().catch(() => ({}));
              const errMsg = (errJson && (errJson.error || errJson.reason)) ? String(errJson.error || errJson.reason) : `HTTP ${res.status} (batch ${batchId})`;
              window.__saveFailed = { at: Date.now(), message: errMsg, status: res.status };
              if (typeof window.showSaveFailureBanner === "function") window.showSaveFailureBanner(errMsg);
              updateSyncStatusUI("error");
              return false;
            }
            try {
              const j = await res.json();
              if (j && j.updatedAt) serverUpdatedAt = Date.parse(j.updatedAt);
              if (j && (j.inserted !== undefined || j.skipped !== undefined)) {
                console.log("[FirebaseSync] sales push:", j.inserted || 0, "inserted,", j.skipped || 0, "skipped");
              }
            } catch (_) {}
          } else {
            const totalChunks = Math.ceil(sales.length / CHUNK_SIZE);
            for (let i = 0; i < sales.length; i += CHUNK_SIZE) {
              const chunk = sales.slice(i, i + CHUNK_SIZE);
              const chunkNum = Math.floor(i / CHUNK_SIZE) + 1;
              const isFinal = (i + CHUNK_SIZE >= sales.length);
              let lastErr = null;
              let res = null;
              for (let attempt = 1; attempt <= 3; attempt++) {
                try {
                  res = await apiFetch("/api/state/distributor-sales", {
                    method: "PUT",
                    body: JSON.stringify({ mode: "replace", isFinal, batchId, payload: chunk })
                  });
                  if (res && res.ok) break;
                  lastErr = new Error(`HTTP ${res ? res.status : 'network'} (chunk ${chunkNum}/${totalChunks}, batch ${batchId})`);
                } catch (e) {
                  lastErr = e;
                }
                if (attempt < 3) {
                  await new Promise((r) => setTimeout(r, 800 * attempt));
                }
              }
              if (!res || !res.ok) {
                console.error(`[FirebaseSync] Sales batch ${batchId} failed on chunk ${chunkNum}/${totalChunks}`);
                let chunkMsg = lastErr ? lastErr.message : `Chunk ${chunkNum}/${totalChunks} failed (batch ${batchId})`;
                if (res && typeof res.json === "function") {
                  const errJson = await res.json().catch(() => ({}));
                  if (errJson && (errJson.error || errJson.reason)) chunkMsg = String(errJson.error || errJson.reason);
                }
                window.__saveFailed = { at: Date.now(), message: chunkMsg, status: res ? res.status : 0 };
                if (typeof window.showSaveFailureBanner === "function") window.showSaveFailureBanner(chunkMsg);
                updateSyncStatusUI("error");
                return false;
              }
              console.log(`[FirebaseSync] Pushed sales chunk ${chunkNum}/${totalChunks} (${chunk.length} rows, batch ${batchId})`);
              if (isFinal) {
                try {
                  const j = await res.json();
                  if (j && j.updatedAt) serverUpdatedAt = Date.parse(j.updatedAt);
                  if (j && (j.inserted !== undefined || j.skipped !== undefined)) {
                    console.log("[FirebaseSync] sales push:", j.inserted || 0, "inserted,", j.skipped || 0, "skipped");
                  }
                } catch (_) {}
              }
            }
          }
        } else {
          const payloadString = JSON.stringify(sales);
          await db.collection("app_state").doc("distributor_sales").set({
            updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
            updatedAtMs: Date.now(),
            rowCount: sales.length,
            payload: payloadString
          }, { merge: true });
        }

        lastCloudSalesTimestamp = serverUpdatedAt || Date.now();
        try { localStorage.removeItem("pharma_sales_dirty"); } catch (_) {}
        if (window.PharmaIDB && typeof window.PharmaIDB.set === "function") {
          window.PharmaIDB.set("distributor_sales_v1", { payload: sales, updatedAtMs: lastCloudSalesTimestamp });
        }
        console.log(`[FirebaseSync] Pushed ${sales.length} distributor sales records to Cloud Firestore.`);
        if (!window.__masterPushDirty && !window.__masterPushTransportError) {
          updateSyncStatusUI("synced");
        }
        return true;
      } catch (err) {
        console.error("[FirebaseSync] Error syncing sales to Firestore:", err);
        updateSyncStatusUI("error");
        return false;
      } finally {
        setTimeout(() => {
          isLocalSalesPushInProgress = false;
          if (salesPushQueuedWhileBusy) {
            salesPushQueuedWhileBusy = false;
            pushSalesToCloud(false);
          }
        }, 300);
      }
    };

    if (immediate) {
      return executeSalesPush();
    } else {
      salesPushDebounceTimer = setTimeout(executeSalesPush, 400);
    }
  }

  // Realtime listener for distributor sales sheets
  function startSalesCloudListener() {
    if (isSalesListening || !db) return;
    isSalesListening = true;

    try {
      db.collection("app_state").doc("distributor_sales").onSnapshot((snapshot) => {
        if (!snapshot.exists) {
          // If cloud has no sales yet, but local laptop has sales, push local to cloud!
          if (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.distributorSales) && window.MASTER_DATA.distributorSales.length > 0) {
            console.info("[FirebaseSync] Cloud distributor_sales empty. Pushing local sales to cloud...");
            pushSalesToCloud(true);
          }
          return;
        }

        if (isLocalSalesPushInProgress) return;

        const data = snapshot.data();
        if (!data || !data.payload) return;

        const cloudMs = data.updatedAtMs || 0;
        if (cloudMs > 0 && cloudMs <= lastCloudSalesTimestamp) {
          return;
        }
        lastCloudSalesTimestamp = cloudMs;

        try {
          let parsed = typeof data.payload === "string" ? JSON.parse(data.payload) : data.payload;
          if (Array.isArray(parsed)) {
            parsed = parsed.filter((s) => s && s.id && !s.id.startsWith("ds_s"));
            if (!window.MASTER_DATA) window.MASTER_DATA = {};
            const localCount = (window.MASTER_DATA.distributorSales || []).length;

            if (parsed.length === 0 && localCount > 0) {
              console.info("[FirebaseSync] Local sales exist but cloud is empty. Uploading local sales to cloud...");
              pushSalesToCloud(true);
              return;
            }

            if (JSON.stringify(window.MASTER_DATA.distributorSales) !== JSON.stringify(parsed)) {
              window.MASTER_DATA.distributorSales = parsed;
              if (parsed.length <= 5000) {
                try { localStorage.setItem("pharma_sales_data", JSON.stringify(parsed)); } catch (lsErr) {}
              }
              console.log(`[FirebaseSync] Synced ${parsed.length} distributor sales rows from Cloud (was ${localCount}).`);
              if (!window.__masterPushDirty && !window.__masterPushTransportError) {
                updateSyncStatusUI("synced");
              }
              notifyDistributorViews();
            }
          }
        } catch (err) {
          console.warn("[FirebaseSync] Failed to parse cloud sales payload:", err);
        }
      }, (error) => {
        console.warn("[FirebaseSync] Sales listener warning:", error);
      });
    } catch (err) {
      console.warn("[FirebaseSync] Sales listener setup error:", err);
    }
  }


  // Atomic sync for individual visit record
  async function syncVisitToCloud(action, visitObj) {
    if (!visitObj || !visitObj.id) return false;
    if (!useApiBackend()) {
      if (!db) {
        db = initFirestore();
        if (!db) return false;
      }
    }
    if (!hasFirebaseAuthUser()) return false;
    try {
      if (useApiBackend()) {
        let res;
        if (action === "delete") {
          res = await apiFetch(`/api/state/visits/${encodeURIComponent(String(visitObj.id))}`, { method: "DELETE" });
        } else {
          res = await apiFetch("/api/state/visits", { method: "POST", body: JSON.stringify(visitObj) });
        }
        if (res && action !== "delete" && typeof res.json === "function") {
          const saved = await res.json().catch(() => null);
          if (res.ok) {
            // The server stamps the row. Keep its stamp on this copy, or the next save
            // from this device would look like an older copy and be refused.
            if (saved && saved.updatedAt) visitObj.updated_at = saved.updatedAt;
          } else if (res.status === 409 && saved && saved.code === "VISIT_STALE") {
            // Someone saved a newer copy. This copy is not going up, and it must not be
            // retried with the winner's stamp adopted as its own base: that is what
            // turned a refused write into a winning one a round trip later. Record the
            // conflict so the queue resolves it instead of resending it.
            visitObj.syncConflict = {
              at: Date.now(),
              conflictUpdatedAt: saved.conflictUpdatedAt || null,
              serverRow: saved.data || null
            };
            delete visitObj.syncedToCloud;
            return false;
          }
        }
        return Boolean(res && res.ok);
      }
      const docRef = db.collection("visits").doc(String(visitObj.id));
      if (action === "delete") {
        await docRef.delete();
        console.log(`[FirebaseSync] Deleted visit ${visitObj.id} from Cloud.`);
      } else {
        await docRef.set(visitObj, { merge: true });
        console.log(`[FirebaseSync] Synced visit ${visitObj.id} atomically to Cloud.`);
      }
      return true;
    } catch (err) {
      console.warn("[FirebaseSync] Error syncing visit record to Cloud:", err);
      return false;
    }
  }

  let isVisitsListening = false;
  // Realtime granular listener for visits collection (Discrete atomic updates)
  function startVisitsCloudListener() {
    if (isVisitsListening || !db) return;
    isVisitsListening = true;

    try {
      db.collection("visits").onSnapshot((snapshot) => {
        let hasChanges = false;
        if (!window.MASTER_DATA) window.MASTER_DATA = {};
        if (!Array.isArray(window.MASTER_DATA.visits)) window.MASTER_DATA.visits = [];
        const localVisits = window.MASTER_DATA.visits;

        snapshot.docChanges().forEach((change) => {
          const v = change.doc.data();
          if (!v || !v.id) return;
          const idx = localVisits.findIndex((it) => String(it.id) === String(v.id));

          if (change.type === "added") {
            if (idx >= 0) {
              const localStr = JSON.stringify(localVisits[idx]);
              const cloudStr = JSON.stringify(v);
              if (localStr !== cloudStr) {
                localVisits[idx] = Object.assign({}, localVisits[idx], v);
                hasChanges = true;
              }
            } else {
              localVisits.unshift(v);
              hasChanges = true;
            }
          } else if (change.type === "modified") {
            if (idx >= 0) {
              localVisits[idx] = Object.assign({}, localVisits[idx], v);
              hasChanges = true;
            } else {
              localVisits.unshift(v);
              hasChanges = true;
            }
          } else if (change.type === "removed") {
            if (idx >= 0) {
              localVisits.splice(idx, 1);
              hasChanges = true;
            }
          }
        });

        if (hasChanges) {
          console.log("[FirebaseSync] Realtime visits updated from Cloud collection.");
          window._suppressCloudPush = true;
          try {
            if (typeof window.saveDataToStorage === "function") {
              window.saveDataToStorage();
            } else {
              const { distributorSales, ...cleanData } = window.MASTER_DATA || {};
              localStorage.setItem("pharma_master_data", JSON.stringify(cleanData));
            }
          } catch (e) {
          } finally {
            window._suppressCloudPush = false;
          }
          notifyActiveViews();
        }
      }, (err) => {
        console.warn("[FirebaseSync] Visits listener warning:", err);
      });
    } catch (err) {
      console.warn("[FirebaseSync] Visits listener setup error:", err);
    }
  }

  // Start Realtime Listener from Cloud Firestore
  function startCloudListener() {
    if (isListening || !db) return;
    isListening = true;
    let isInitialSnapshot = true;

    try {
      db.collection("app_state").doc("master_data").onSnapshot((snapshot) => {
        const markCloudReady = () => {
          window._pharmaCloudInitialSyncDone = true;
          try { document.dispatchEvent(new CustomEvent("pharma:cloud:ready")); } catch (e) {}
        };
        if (!snapshot.exists) {
          console.info("[FirebaseSync] Cloud master_data not found. Initializing seed upload...");
          if (window.MASTER_DATA) {
            pushLocalToCloud(true);
          }
          markCloudReady();
          return;
        }

        // If this update was triggered by our own push, ignore to prevent echo loops
        if (isLocalPushInProgress) return;

        const data = snapshot.data();
        if (!data || !data.payload) {
          markCloudReady();
          return;
        }

        const cloudMs = data.updatedAtMs || 0;
        if (cloudMs > 0 && cloudMs <= lastCloudTimestamp) {
          // Already have this version or newer
          markCloudReady();
          return;
        }
        lastCloudTimestamp = cloudMs;

        try {
          const parsed = typeof data.payload === "string" ? JSON.parse(data.payload) : data.payload;
          if (parsed && typeof parsed === "object") {
            const hasNewChanges = mergeCloudIntoLocal(parsed, isInitialSnapshot);
            isInitialSnapshot = false;

            if (hasNewChanges) {
              console.log("[FirebaseSync] Received realtime updates from Cloud Firestore.");
              if (!window.__masterPushDirty && !window.__masterPushTransportError) {
                updateSyncStatusUI("synced");
              }

              // Save locally to keep localStorage in sync without triggering an outgoing cloud push
              if (typeof window.saveDataToStorage === "function") {
                window._suppressCloudPush = true;
                try {
                  window.saveDataToStorage();
                } finally {
                  window._suppressCloudPush = false;
                }
              }

              notifyActiveViews(parsed);
            }
          }
        } catch (err) {
          console.warn("[FirebaseSync] Failed to parse cloud payload:", err);
        } finally {
          markCloudReady();
        }
      }, (error) => {
        console.warn("[FirebaseSync] Firestore snapshot listener warning:", error);
        window._pharmaCloudInitialSyncDone = true;
        try { document.dispatchEvent(new CustomEvent("pharma:cloud:ready")); } catch (e) {}
        updateSyncStatusUI("offline");
      });
    } catch (err) {
      console.warn("[FirebaseSync] Listener setup error:", err);
    }
  }

  // Visual Sync Status in Topbar
  function updateSyncStatusUI(state) {
    const el = document.getElementById("cloudSyncStatus");
    if (!el) return;

    if (state === "syncing") {
      el.innerHTML = `<span style="display: inline-flex; align-items: center; gap: 4px; color: #0d6efd; font-size: 0.75rem; font-weight: 600;">
        <span class="spinner-border spinner-border-sm" style="width: 10px; height: 10px;" role="status"></span>
        Syncing...
      </span>`;
    } else if (state === "synced") {
      el.innerHTML = `<span style="display: inline-flex; align-items: center; gap: 4px; color: #10b981; font-size: 0.75rem; font-weight: 600;" title="Realtime Cloud Sync Active">
        <span style="font-size: 0.7rem;">●</span> Cloud Live
      </span>`;
    } else if (state === "error" || state === "offline") {
      el.innerHTML = `<span style="display: inline-flex; align-items: center; gap: 4px; color: #f59e0b; font-size: 0.75rem; font-weight: 600;" title="Offline Mode Active">
        <span style="font-size: 0.7rem;">○</span> Local Offline
      </span>`;
    }
  }

  // Pull from cloud (startup or manual button trigger)
  let _activeCloudFetchPromise = null;
  async function fetchCloudInitial(isManual = false) {
    if (_activeCloudFetchPromise && !isManual) {
      return _activeCloudFetchPromise;
    }
    const run = _fetchCloudInitialImpl(isManual);
    if (!isManual) {
      _activeCloudFetchPromise = run.finally(() => { _activeCloudFetchPromise = null; });
    }
    return run;
  }

  async function _fetchCloudInitialImpl(isManual = false) {
    if (useApiBackend()) {
      if (!hasFirebaseAuthUser()) {
        updateSyncStatusUI("offline");
        return false;
      }
      const syncBtnIcon = document.getElementById("syncCloudIcon");
      if (syncBtnIcon) syncBtnIcon.classList.add("fa-spin");
      if (isManual && typeof window.showToast === "function") {
        window.showToast("Syncing with cloud...", "info");
      }
      try {
        updateSyncStatusUI("syncing");
        // Unsynced local work goes up before anything is pulled over it.
        if (persistedMasterDirty() && (typeof navigator === "undefined" || navigator.onLine)) {
          try { await pushLocalToCloud(true); } catch (_) {}
        }
        const salesSyncMode = getSalesSyncModeForPage();
        salesViewIsSummary = salesSyncMode === "summary";
        if (salesSyncMode === "full" && !isManual && lastCloudSalesTimestamp === 0 && window.PharmaIDB && typeof window.PharmaIDB.get === "function") {
          const cached = await window.PharmaIDB.get("distributor_sales_v1");
          if (cached && Array.isArray(cached.payload) && cached.updatedAtMs) {
            if (!window.MASTER_DATA) window.MASTER_DATA = {};
            const curLen = Array.isArray(window.MASTER_DATA.distributorSales) ? window.MASTER_DATA.distributorSales.length : -1;
            if (curLen !== cached.payload.length) {
              window.MASTER_DATA.distributorSales = cached.payload;
              notifyDistributorViews();
            }
            lastCloudSalesTimestamp = cached.updatedAtMs;
          }
        }
        const salesPromise = salesSyncMode === "none"
          ? Promise.resolve(null)
          : apiFetch(
              salesSyncMode === "summary"
                ? ((!isManual && lastCloudSalesTimestamp > 0) ? `/api/reports/sales-summary?since=${lastCloudSalesTimestamp}` : "/api/reports/sales-summary")
                : ((!isManual && lastCloudSalesTimestamp > 0) ? `/api/state/distributor-sales?since=${lastCloudSalesTimestamp}` : "/api/state/distributor-sales")
            );
        if (!isManual && lastCloudTimestamp === 0) {
          try {
            const hasLocalMaster = Boolean(localStorage.getItem("pharma_master_data"));
            const savedTs = Number(localStorage.getItem("pharma_master_updated_at") || 0);
            if (hasLocalMaster && savedTs > 0) {
              lastCloudTimestamp = savedTs;
            }
          } catch (_) {}
        }
        let needsDirectoryScopeRefresh = false;
        try {
          needsDirectoryScopeRefresh = localStorage.getItem(DIRECTORY_SCOPE_STORAGE_KEY) !== DIRECTORY_SCOPE_VERSION;
        } catch (_) {}
        const masterUrl = (!isManual && lastCloudTimestamp > 0 && !needsDirectoryScopeRefresh)
          ? `/api/state/master?since=${lastCloudTimestamp}`
          : "/api/state/master";
        const [mRes, sRes] = await Promise.all([
          apiFetch(masterUrl),
          salesPromise
        ]);
        if (!mRes.ok) throw new Error(`Master HTTP ${mRes.status}`);
        const mJson = await mRes.json();
        const parsed = (!mJson || mJson.unchanged) ? null : (mJson.payload && typeof mJson.payload === "object" ? mJson.payload : null);
        let hasNewChanges = false;
        if (mJson && mJson.unchanged) {
          if (mJson.updatedAt) {
            setMasterUpdatedAtIso(mJson.updatedAt);
            lastCloudTimestamp = Date.parse(mJson.updatedAt) || lastCloudTimestamp;
            try { localStorage.setItem("pharma_master_updated_at", String(lastCloudTimestamp)); } catch (_) {}
          }
        } else if (parsed) {
          if (window.__masterPendingOffline && !window._suppressCloudPush && (typeof navigator === "undefined" || navigator.onLine)) {
            try { await pushLocalToCloud(true); } catch (_) {}
          }
          if (!window.__masterPendingOffline && !window.__masterPushDirty) {
            if (mJson.updatedAt) {
              setMasterUpdatedAtIso(mJson.updatedAt);
            }
            hasNewChanges = mergeCloudIntoLocal(parsed, !window._pharmaCloudInitialSyncDone);
            if (needsDirectoryScopeRefresh) {
              // Persist the pruned Directory even if nothing else changed.
              hasNewChanges = true;
              try { localStorage.setItem(DIRECTORY_SCOPE_STORAGE_KEY, DIRECTORY_SCOPE_VERSION); } catch (_) {}
            }
            if (Array.isArray(parsed.visits)) {
              if (!window.MASTER_DATA) window.MASTER_DATA = {};
              const localVisits = Array.isArray(window.MASTER_DATA.visits) ? window.MASTER_DATA.visits : [];
              const vMap = new Map();
              // Keep only locally created offline visits waiting to sync; cloud list is authoritative for everything else
              localVisits.forEach((v) => {
                if (v && v.id && v.isOffline && !v.syncedToCloud) vMap.set(String(v.id), v);
              });
              parsed.visits.forEach((cv) => {
                if (cv && cv.id) vMap.set(String(cv.id), Object.assign({}, vMap.get(String(cv.id)) || {}, cv));
              });
              const mergedVisits = Array.from(vMap.values());
              if (JSON.stringify(localVisits) !== JSON.stringify(mergedVisits)) {
                window.MASTER_DATA.visits = mergedVisits;
                hasNewChanges = true;
              }
            }
            lastCloudTimestamp = mJson.updatedAt ? Date.parse(mJson.updatedAt) || Date.now() : Date.now();
            try { localStorage.setItem("pharma_master_updated_at", String(lastCloudTimestamp)); } catch (_) {}
          }
        }
        if (sRes && sRes.ok) {
          const sJson = await sRes.json();
          if (sJson && sJson.unchanged) {
            if (sJson.updatedAt) {
              lastCloudSalesTimestamp = Date.parse(sJson.updatedAt) || lastCloudSalesTimestamp;
            }
          } else if (Array.isArray(sJson && sJson.payload)) {
            if (!window.MASTER_DATA) window.MASTER_DATA = {};
            const MAX_CLIENT_SALES_ROWS = 50000;
            let incoming = sJson.payload.slice();
            let isTruncated = Boolean(sJson.truncated === true);
            const incomingTs = sJson.updatedAt ? Date.parse(sJson.updatedAt) || Date.now() : Date.now();
            if (isTruncated && salesSyncMode === "full") {
              while (isTruncated && incoming.length < MAX_CLIENT_SALES_ROWS) {
                const nextRes = await apiFetch(`/api/state/distributor-sales?offset=${incoming.length}`);
                if (!nextRes || !nextRes.ok) break;
                const nextJson = await nextRes.json();
                if (!Array.isArray(nextJson && nextJson.payload) || nextJson.payload.length === 0) {
                  isTruncated = false;
                  break;
                }
                incoming = incoming.concat(nextJson.payload);
                isTruncated = Boolean(nextJson.truncated === true);
              }
              if (incoming.length >= MAX_CLIENT_SALES_ROWS && isTruncated) {
                incoming = incoming.slice(0, MAX_CLIENT_SALES_ROWS);
                window.__salesTruncated = true;
                if (!window.__salesTruncatedBannerShown && typeof window.showSaveFailureBanner === "function") {
                  window.__salesTruncatedBannerShown = true;
                  window.showSaveFailureBanner("The sales ledger is larger than 50,000 rows and cannot be saved from the browser. Use the import path or narrow the ledger first.");
                }
              } else {
                isTruncated = false;
                window.__salesTruncated = false;
              }
            } else {
              window.__salesTruncated = isTruncated;
              if (isTruncated && salesSyncMode === "full") {
                if (!window.__salesTruncatedBannerShown && typeof window.showSaveFailureBanner === "function") {
                  window.__salesTruncatedBannerShown = true;
                  window.showSaveFailureBanner("Only the first 20,000 sales rows loaded; open Distributors to narrow by month.");
                }
              }
            }
            const current = Array.isArray(window.MASTER_DATA.distributorSales) ? window.MASTER_DATA.distributorSales : [];
            const isDifferent =
              incoming.length !== current.length ||
              incomingTs > lastCloudSalesTimestamp ||
              (incoming.length > 0 && current.length > 0 && incoming[0].id !== current[0].id);
            if (isDifferent && !salesPushQueuedWhileBusy && !window.__salesPushBlocked) {
              window.MASTER_DATA.distributorSales = incoming;
              if (salesSyncMode === "full" && !isTruncated) {
                if (incoming.length <= 5000) {
                  try { localStorage.setItem("pharma_sales_data", JSON.stringify(incoming)); } catch (e) {}
                }
                if (window.PharmaIDB && typeof window.PharmaIDB.set === "function") {
                  window.PharmaIDB.set("distributor_sales_v1", { payload: incoming, updatedAtMs: incomingTs });
                }
              }
              hasNewChanges = true;
            }
            lastCloudSalesTimestamp = incomingTs;
          }
        }
        if (hasNewChanges || isManual) {
          if (typeof window.saveDataToStorage === "function") {
            window._suppressCloudPush = true;
            try { window.saveDataToStorage(); } finally { window._suppressCloudPush = false; }
          }
          if (parsed) notifyActiveViews(parsed);
          notifyDistributorViews();
        }
        if (!window.__masterPushDirty && !window.__masterPushTransportError) {
          updateSyncStatusUI("synced");
        }
        if (isManual && typeof window.showToast === "function") {
          if (window.__masterPushDirty || window.__masterPendingOffline || window.__saveFailed) {
            window.showToast("Cloud sync could not upload your pending local changes. Please check the banner above.", "warning");
          } else {
            const count = window.MASTER_DATA && window.MASTER_DATA.users ? window.MASTER_DATA.users.length : 0;
            window.showToast(`Synced successfully! Total users: ${count}`, "success");
          }
        }
        return true;
      } catch (err) {
        console.error("[ApiSync] fetchCloudInitial error:", err);
        updateSyncStatusUI("error");
        if (isManual && typeof window.showToast === "function") {
          window.showToast("Sync failed. Check connection and try again.", "error");
        }
        return false;
      } finally {
        if (syncBtnIcon) syncBtnIcon.classList.remove("fa-spin");
      }
    }

    if (!db) {
      db = initFirestore();
      if (!db) {
        if (isManual && typeof window.showToast === "function") {
          window.showToast("Unable to connect to Firebase. Check internet connection.", "error");
        }
        return false;
      }
    }
    if (!hasFirebaseAuthUser()) {
      updateSyncStatusUI("offline");
      return false;
    }

    const syncBtnIcon = document.getElementById("syncCloudIcon");
    if (syncBtnIcon) {
      syncBtnIcon.classList.add("fa-spin");
    }

    if (isManual && typeof window.showToast === "function") {
      window.showToast("Syncing with cloud...", "info");
    }

    try {
      updateSyncStatusUI("syncing");
      const doc = await db.collection("app_state").doc("master_data").get();
      if (doc.exists) {
        const data = doc.data();
        if (data && data.payload) {
          const parsed = typeof data.payload === "string" ? JSON.parse(data.payload) : data.payload;
          if (parsed && typeof parsed === "object") {
            const hasNewChanges = mergeCloudIntoLocal(parsed, true);
            lastCloudTimestamp = data.updatedAtMs || Date.now();

            // Always persist and notify if manual or if has new changes
            if (hasNewChanges || isManual) {
              if (typeof window.saveDataToStorage === "function") {
                window._suppressCloudPush = true;
                try {
                  window.saveDataToStorage();
                } finally {
                  window._suppressCloudPush = false;
                }
              }
              notifyActiveViews(parsed);
            }

            updateSyncStatusUI("synced");

            if (isManual && typeof window.showToast === "function") {
              const count = window.MASTER_DATA && window.MASTER_DATA.users ? window.MASTER_DATA.users.length : 0;
              window.showToast(`Synced successfully! Total users: ${count}`, "success");
            }
          }
        }
      } else {
        if (isManual && typeof window.showToast === "function") {
          window.showToast("No cloud data found yet.", "warning");
        }
      }


      // Fetch discrete visits collection from Cloud (atomic collection)
      try {
        const visitsSnap = await db.collection("visits").get();
        if (!visitsSnap.empty) {
          const cloudVisits = [];
          visitsSnap.forEach((doc) => {
            const v = doc.data();
            if (v && v.id) cloudVisits.push(v);
          });
          if (cloudVisits.length > 0) {
            if (!window.MASTER_DATA) window.MASTER_DATA = {};
            const localVisits = window.MASTER_DATA.visits || [];
            cloudVisits.forEach((cv) => {
              const idx = localVisits.findIndex((lv) => String(lv.id) === String(cv.id));
              if (idx >= 0) {
                localVisits[idx] = Object.assign({}, localVisits[idx], cv);
              } else {
                localVisits.unshift(cv);
              }
            });
            window.MASTER_DATA.visits = localVisits;
            window._suppressCloudPush = true;
            try {
              if (typeof window.saveDataToStorage === "function") {
                window.saveDataToStorage();
              } else {
                const { distributorSales, ...cleanData } = window.MASTER_DATA || {};
                localStorage.setItem("pharma_master_data", JSON.stringify(cleanData));
              }
            } catch (e) {
            } finally {
              window._suppressCloudPush = false;
            }
            console.log(`[FirebaseSync] Loaded ${cloudVisits.length} discrete visits from Cloud collection.`);
          }
        } else {
          // If cloud visits collection is empty, seed existing local visits to cloud
          const currentVisits = (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.visits)) ? window.MASTER_DATA.visits : [];
          if (currentVisits.length > 0) {
            console.info(`[FirebaseSync] Seeding ${currentVisits.length} visits to Cloud collection...`);
            const batch = db.batch();
            currentVisits.slice(0, 450).forEach((v) => {
              if (v && v.id) {
                const ref = db.collection("visits").doc(String(v.id));
                batch.set(ref, v, { merge: true });
              }
            });
            batch.commit().catch(e => console.warn("[FirebaseSync] Seed batch error:", e));
          }
        }
      } catch (visErr) {
        console.warn("[FirebaseSync] Error fetching visits collection:", visErr);
      }

      // Also fetch distributor sales from Cloud
      try {
        const salesDoc = await db.collection("app_state").doc("distributor_sales").get();
        if (salesDoc.exists) {
          const sData = salesDoc.data();
          if (sData && sData.payload) {
            let parsedSales = typeof sData.payload === "string" ? JSON.parse(sData.payload) : sData.payload;
            if (Array.isArray(parsedSales)) {
              parsedSales = parsedSales.filter((s) => s && s.id && !s.id.startsWith("ds_s"));
              if (!window.MASTER_DATA) window.MASTER_DATA = {};
              const currentLocalSales = (window.MASTER_DATA.distributorSales || []).filter((s) => s && s.id && !s.id.startsWith("ds_s"));
              window.MASTER_DATA.distributorSales = parsedSales.length > 0 ? parsedSales : currentLocalSales;
              if (window.MASTER_DATA.distributorSales.length <= 5000) {
                try { localStorage.setItem("pharma_sales_data", JSON.stringify(window.MASTER_DATA.distributorSales)); } catch (lsErr) {}
              }
              if (parsedSales.length > 0) {
                lastCloudSalesTimestamp = sData.updatedAtMs || Date.now();
                console.log(`[FirebaseSync] Loaded ${parsedSales.length} distributor sales records from Cloud.`);
                notifyDistributorViews();
              } else if (currentLocalSales.length > 0) {
                pushSalesToCloud(true);
              }
            }
          }
        } else {
          // Cloud distributor_sales doc doesn't exist yet: push local sales if we have any
          if (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.distributorSales)) {
            window.MASTER_DATA.distributorSales = window.MASTER_DATA.distributorSales.filter((s) => s && s.id && !s.id.startsWith("ds_s"));
            if (window.MASTER_DATA.distributorSales.length > 0) {
              console.info("[FirebaseSync] Pushing local sales to cloud...");
              pushSalesToCloud(true);
            }
          }
        }
      } catch (salesErr) {
        console.warn("[FirebaseSync] Error fetching distributor_sales in fetchCloudInitial:", salesErr);
      }
    } catch (err) {
      console.warn("[FirebaseSync] Fetch error:", err);
      updateSyncStatusUI("offline");
      if (isManual && typeof window.showToast === "function") {
        window.showToast("Error occurred during cloud sync.", "error");
      }
    } finally {
      if (syncBtnIcon) {
        syncBtnIcon.classList.remove("fa-spin");
      }
    }
  }

  // Offline Auto-Sync: detects offline visits and syncs each to Cloud Firestore upon network recovery
  async function syncPendingOfflineVisits() {
    if (!window.MASTER_DATA || !Array.isArray(window.MASTER_DATA.visits)) return;
    const pending = window.MASTER_DATA.visits.filter((v) => v && (v.isOffline || v.pendingEdit) && !v.syncedToCloud && !v.syncConflict);
    if (pending.length === 0) return;

    let syncedCount = 0;
    const nowIso = new Date().toISOString();
    for (const v of pending) {
      try {
        const uploaded = await syncVisitToCloud("create", v);
        if (uploaded === true) {
          v.syncedToCloud = true;
          delete v.pendingEdit;
          v.syncedAt = nowIso;
          syncedCount++;
        }
      } catch (err) {
        console.warn("[FirebaseSync] Failed to sync offline visit:", v && v.id, err);
      }
    }

    if (syncedCount === 0) return;

    if (typeof window.saveDataToStorage === "function") {
      window._suppressCloudPush = true;
      try {
        window.saveDataToStorage();
      } finally {
        window._suppressCloudPush = false;
      }
    }

    if (typeof window.showToast === "function") {
      const msg = `Back Online: ${syncedCount} offline visit(s) synced to cloud successfully!`;
      window.showToast(msg, "success");
    }

    notifyActiveViews(window.MASTER_DATA);
  }

  // Hook into global scope
  window.pushLocalToCloud = pushLocalToCloud;
  window.pushSalesToCloud = pushSalesToCloud;
  window.getSalesSyncModeForPage = getSalesSyncModeForPage;
  window.syncFromCloudNow = fetchCloudInitial;
  window.syncPendingOfflineVisits = syncPendingOfflineVisits;
  window.syncVisitToCloud = syncVisitToCloud;
  let apiPollTimer = null;
  function startApiPolling() {
    if (apiPollTimer || !useApiBackend()) return;
    apiPollTimer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      if (isLocalPushInProgress || isLocalSalesPushInProgress) return;
      if (hasFirebaseAuthUser()) fetchCloudInitial(false);
    }, 60000);
  }

  window.ensureFirebaseAuthSync = async function () {
    if (useApiBackend()) {
      if (!hasFirebaseAuthUser()) return false;
      await fetchCloudInitial(false);
      startApiPolling();
      window._pharmaCloudInitialSyncDone = true;
      try { document.dispatchEvent(new CustomEvent("pharma:cloud:ready")); } catch (e) {}
      return true;
    }
    if (!db) db = initFirestore();
    if (!db || !hasFirebaseAuthUser()) return false;
    await fetchCloudInitial(false);
    if (!isListening) startCloudListener();
    if (!isSalesListening) startSalesCloudListener();
    if (!isVisitsListening) startVisitsCloudListener();
    window._pharmaCloudInitialSyncDone = true;
    try { document.dispatchEvent(new CustomEvent("pharma:cloud:ready")); } catch (e) {}
    return true;
  };

  // Network status listeners
  window.addEventListener("online", () => {
    console.log("[FirebaseSync] Connection restored. Synchronizing pending offline data...");
    updateSyncStatusUI("syncing");
    if (useApiBackend()) {
      if (hasFirebaseAuthUser()) {
        syncPendingOfflineVisits().catch(() => {}).finally(async () => {
          // Attachments, then queued expense/service writes, then master:
          // each step's server copy must exist before the next overwrites.
          await flushOfflineAttachments().catch(() => {});
          if (window.ClaimsApi && typeof window.ClaimsApi.flushQueue === "function") {
            await window.ClaimsApi.flushQueue().catch(() => {});
          }
          const flushMaster = (window.__masterPendingOffline || persistedMasterDirty()) ? pushLocalToCloud(true).catch(() => {}) : Promise.resolve();
          try { if (localStorage.getItem("pharma_sales_dirty")) pushSalesToCloud(true).catch(() => {}); } catch (_) {}
          flushMaster.finally(() => {
            fetchCloudInitial(false);
            startApiPolling();
          });
        });
      } else {
        updateSyncStatusUI("offline");
      }
      return;
    }
    if (!db) db = initFirestore();
    if (db && hasFirebaseAuthUser()) {
      syncPendingOfflineVisits().catch(() => {}).finally(() => {
        const flushMaster = (window.__masterPendingOffline || persistedMasterDirty()) ? pushLocalToCloud(true).catch(() => {}) : Promise.resolve();
          try { if (localStorage.getItem("pharma_sales_dirty")) pushSalesToCloud(true).catch(() => {}); } catch (_) {}
        flushMaster.finally(() => {
          fetchCloudInitial(false);
          if (!isListening) startCloudListener();
          if (!isSalesListening) startSalesCloudListener();
          if (!isVisitsListening) startVisitsCloudListener();
        });
      });
    } else {
      updateSyncStatusUI("offline");
    }
  });

  window.addEventListener("offline", () => {
    console.warn("[FirebaseSync] Network offline. Operating in local-first offline mode.");
    updateSyncStatusUI("offline");
    if (typeof window.showToast === "function") {
      window.showToast("Offline Mode: Visits will be saved locally and auto-synced once reconnected.", "info");
    }
  });

  // Initialize on load
  function init() {
    if (useApiBackend()) {
      if (hasFirebaseAuthUser()) {
        const startSync = () => {
          fetchCloudInitial(false).finally(() => {
            window._pharmaCloudInitialSyncDone = true;
            try { document.dispatchEvent(new CustomEvent("pharma:cloud:ready")); } catch (e) {}
          });
          startApiPolling();
        };
        if (typeof navigator !== "undefined" && navigator.onLine) {
          syncPendingOfflineVisits().catch(() => {}).finally(startSync);
        } else {
          updateSyncStatusUI("offline");
          startSync();
        }
      } else {
        window._pharmaCloudInitialSyncDone = true;
        try { document.dispatchEvent(new CustomEvent("pharma:cloud:ready")); } catch (e) {}
        updateSyncStatusUI("offline");
      }
      return;
    }

    db = initFirestore();
    if (!db) return;

    if (typeof firebase !== "undefined" && typeof firebase.auth === "function") {
      const auth = firebase.auth();
      window.firebaseAuth = auth;
      auth.onAuthStateChanged((fbUser) => {
        if (fbUser) {
          if (typeof navigator !== "undefined" && navigator.onLine) {
            syncPendingOfflineVisits();
          } else {
            updateSyncStatusUI("offline");
          }
          fetchCloudInitial(false).finally(() => {
            window._pharmaCloudInitialSyncDone = true;
            try { document.dispatchEvent(new CustomEvent("pharma:cloud:ready")); } catch (e) {}
          });
          startCloudListener();
          startSalesCloudListener();
          startVisitsCloudListener();
        } else {
          window._pharmaCloudInitialSyncDone = true;
          try { document.dispatchEvent(new CustomEvent("pharma:cloud:ready")); } catch (e) {}
          updateSyncStatusUI("offline");
        }
      });
    } else {
      window._pharmaCloudInitialSyncDone = true;
      updateSyncStatusUI("offline");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
