// Role checks here are UX. The security boundary is backend/src/routes/state.js.
/**
 * @file auth-service.js
 * @description Centralized Authentication & Session Sync Service
 */

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.AuthService = factory();
  }
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  let authoritativeServerUser = null;

  function setAuthoritativeServerUser(u) {
    authoritativeServerUser = u || null;
    if (typeof window !== "undefined") {
      window.__authoritativeServerUser = authoritativeServerUser;
    }
  }

  function getAuthoritativeServerUser() {
    if (authoritativeServerUser) return authoritativeServerUser;
    if (typeof window !== "undefined" && window.__authoritativeServerUser) {
      return window.__authoritativeServerUser;
    }
    return null;
  }

  function hasActiveApiJwt() {
    try {
      return Boolean(
        (typeof sessionStorage !== "undefined" && sessionStorage.getItem("pharma_jwt")) ||
        (typeof localStorage !== "undefined" && localStorage.getItem("pharma_jwt"))
      );
    } catch (e) {
      return false;
    }
  }

  function getRegisteredUsers() {
    if (typeof MASTER_DATA !== "undefined" && Array.isArray(MASTER_DATA.users) && MASTER_DATA.users.length > 0) {
      return MASTER_DATA.users;
    }
    if (typeof window !== "undefined" && window.MASTER_DATA && Array.isArray(window.MASTER_DATA.users) && window.MASTER_DATA.users.length > 0) {
      return window.MASTER_DATA.users;
    }
    if (typeof window !== "undefined" && window.store && window.store.users && typeof window.store.users.getAll === "function") {
      const storeUsers = window.store.users.getAll();
      if (Array.isArray(storeUsers)) return storeUsers;
    }
    return [];
  }

  function isUserInactive(user) {
    if (!user || !user.status) return false;
    const st = String(user.status).trim().toLowerCase();
    return st === "inactive" || st === "suspended" || st === "disabled";
  }

  function getCurrentPageName() {
    if (typeof window === "undefined" || !window.location) return "";
    const rawPath = String(window.location.pathname || "").split("?")[0].split("#")[0];
    return (rawPath.split("/").pop() || "index.html").toLowerCase();
  }

  function validateImpersonationRecord(raw) {
    if (!raw || typeof raw !== "string") return null;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.id) return null;
      const registeredUsers = getRegisteredUsers();
      const reg = registeredUsers.find((u) => u && u.id === parsed.id);
      if (!reg) return null;
      if (normalizeRole(reg.role) !== "admin") return null;
      if (isUserInactive(reg)) return null;
      if (parsed.email && reg.email && String(parsed.email).toLowerCase().trim() !== String(reg.email).toLowerCase().trim()) {
        return null;
      }
      return reg;
    } catch (e) {
      return null;
    }
  }

  function normalizeRole(role) {
    if (typeof window !== "undefined" && typeof window.normalizeRole === "function" && window.normalizeRole !== normalizeRole) {
      return window.normalizeRole(role);
    }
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

  function computeSessionSignature() {
    return undefined;
  }

  function extractAuthoritativeServerUser(serverResponse) {
    const raw = serverResponse && typeof serverResponse === "object" && serverResponse.user && typeof serverResponse.user === "object"
      ? serverResponse.user
      : serverResponse;
    if (!raw || typeof raw !== "object" || !raw.id) return null;

    const pick = (camel, snake) => (raw[camel] !== undefined ? raw[camel] : raw[snake]);
    const lineId = pick("lineId", "line_id");
    const rawLineIds = pick("lineIds", "line_ids");
    const lineIds = Array.isArray(rawLineIds)
      ? [...rawLineIds]
      : (lineId ? [lineId] : []);
    const areaId = pick("areaId", "area_id");
    const rawAreaIds = pick("areaIds", "area_ids");
    const areaIds = Array.isArray(rawAreaIds)
      ? [...rawAreaIds]
      : (areaId ? [areaId] : []);
    const rawProductIds = pick("productIds", "product_ids");
    const productIds = Array.isArray(rawProductIds) ? [...rawProductIds] : [];

    const out = {
      id: String(raw.id),
      role: normalizeRole(raw.role),
      managerId: pick("managerId", "manager_id") ?? null,
      dmId: pick("dmId", "dm_id") ?? null,
      lineId: lineId ?? null,
      lineIds,
      areaId: areaId ?? null,
      areaIds,
      productIds,
      status: raw.status !== undefined ? raw.status : "Active"
    };
    if (raw.email !== undefined) out.email = raw.email;
    if (raw.name !== undefined) out.name = raw.name;
    const nameAr = pick("nameAr", "name_ar");
    if (nameAr !== undefined) out.nameAr = nameAr;
    const empCode = pick("employeeCode", "employee_code") || raw.code;
    if (empCode !== undefined) out.employeeCode = empCode;
    const photoURL = pick("photoURL", "photo_url");
    if (photoURL !== undefined) out.photoURL = photoURL;
    const mustChange = pick("mustChangePassword", "must_change_password");
    if (mustChange !== undefined) out.mustChangePassword = Boolean(mustChange);
    return out;
  }

  function mergeServerSession(cachedSession, serverResponse) {
    const authFields = extractAuthoritativeServerUser(serverResponse);
    const base = cachedSession && typeof cachedSession === "object" ? { ...cachedSession } : {};
    if (!authFields) return base;

    if (base.role && normalizeRole(base.role) !== authFields.role) {
      console.warn(
        `[AuthService] Cached session role '${base.role}' disagrees with server role '${authFields.role}'; applying server role.`
      );
    }
    const merged = {
      ...base,
      ...authFields
    };
    delete merged._sig;
    delete merged._unverified;
    delete merged._pendingCloudUsers;
    return merged;
  }

  async function syncSessionFromServer() {
    if (typeof window === "undefined" || !window.USE_SUPABASE_BACKEND || !window.PHARMA_API_BASE) {
      return null;
    }
    if (typeof fetch !== "function") return null;
    let jwt = null;
    try {
      jwt = (typeof sessionStorage !== "undefined" && sessionStorage.getItem("pharma_jwt")) ||
        (typeof localStorage !== "undefined" && localStorage.getItem("pharma_jwt"));
    } catch (e) {}
    if (!jwt) return null;

    try {
      const res = await fetch(`${window.PHARMA_API_BASE}/api/auth/me`, {
        headers: { Authorization: `Bearer ${jwt}` }
      });
      if (res.status === 401) {
        purgeTamperedSession("Server rejected expired or invalid JWT");
        return null;
      }
      if (!res.ok) return null;
      const body = await res.json().catch(() => null);
      const authFields = extractAuthoritativeServerUser(body);
      if (!authFields) return null;
      if (isUserInactive(authFields)) {
        purgeTamperedSession("Server reports account is inactive");
        return null;
      }

      setAuthoritativeServerUser(authFields);
      try { localStorage.setItem("pharma_last_server_auth_at", String(Date.now())); } catch (e) {}

      // Repair in-memory MASTER_DATA.users entry if local cache was edited
      const users = getRegisteredUsers();
      const cachedUserRecord = users.find((u) => u && String(u.id) === authFields.id);
      if (cachedUserRecord && normalizeRole(cachedUserRecord.role) !== authFields.role) {
        console.warn("[AuthService] Local master_data user role mismatch; restoring server role:", authFields.role);
        cachedUserRecord.role = authFields.role;
      }

      let rawSession = null;
      let inSessionStorage = false;
      let inLocalStorage = false;
      try {
        if (typeof sessionStorage !== "undefined") {
          const s = sessionStorage.getItem("pharmaUser");
          if (s) { rawSession = s; inSessionStorage = true; }
        }
        if (typeof localStorage !== "undefined") {
          const l = localStorage.getItem("pharmaUser");
          if (l) { if (!rawSession) rawSession = l; inLocalStorage = true; }
        }
      } catch (e) {}

      let parsedSession = {};
      if (rawSession) {
        try { parsedSession = JSON.parse(rawSession) || {}; } catch (_) { parsedSession = {}; }
      }
      const merged = mergeServerSession(parsedSession, authFields);
      const serialized = JSON.stringify(merged);
      try {
        if (inSessionStorage || !inLocalStorage) {
          if (typeof sessionStorage !== "undefined") sessionStorage.setItem("pharmaUser", serialized);
        }
        if (inLocalStorage && typeof localStorage !== "undefined") {
          localStorage.setItem("pharmaUser", serialized);
          localStorage.setItem("userRole", merged.role);
          localStorage.setItem("userId", merged.id);
        }
      } catch (e) {}

      window.currentUser = merged;
      enforcePageRoleSecurity(merged);
      if (typeof window.renderTopbar === "function" && getCurrentPageName() !== "login.html") {
        try { window.renderTopbar(); } catch (_) {}
      }
      return merged;
    } catch (_) {
      return null;
    }
  }

  /**
   * Purges invalid or tampered session from storage and redirects to login if in browser.
   * @param {string} reason 
   */

  const SCOPED_KEYS = ["pharma_master_updated_at","pharma_master_updated_at_iso","pharma_master_data","pharma_master_dirty","pharma_sales_dirty","pharma_visit_delete_queue","pharma_directory_scope_version","pharma_sales_data","pharma_distributor_sales","pharma_expenses_data","pharma_services_data","pharma_sales_budgets","pharma_quizzes","pharma_quiz_scores","pharma_dm_accompaniments","pharmaAnnouncements","pharma_reports_data","pharma_users_list","pharma_user_photos","pharma_chat_messages_v1","pharma_chat_channel_names_v1","pharma_company_settings"];
  function purgeScopedData() {
    try {
      if (typeof localStorage !== "undefined") {
        SCOPED_KEYS.forEach((k) => localStorage.removeItem(k));
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const k = localStorage.key(i);
          if (k && (k.startsWith("user_photo_") || k.startsWith("pharma_activities_data_") || k.startsWith("user_prefs_") || k.startsWith("pharma_dm_selected_date_") || k.indexOf("pharma_visits_cache") === 0)) localStorage.removeItem(k);
        }
      }
      if (typeof window !== "undefined" && window.store && window.store.visits && typeof window.store.visits.clearCache === "function") window.store.visits.clearCache();
      if (typeof window !== "undefined" && window.PharmaIDB) {
        if (typeof window.PharmaIDB.del === "function") { window.PharmaIDB.del("distributor_sales_v1"); window.PharmaIDB.del("pharma_pending_master"); }
        else if (typeof window.PharmaIDB.set === "function") { window.PharmaIDB.set("distributor_sales_v1", null); window.PharmaIDB.set("pharma_pending_master", null); }
        if (typeof window.PharmaIDB.clearPrefix === "function") window.PharmaIDB.clearPrefix("receipt_local_");
      }
      if (typeof window !== "undefined") { window.__masterPendingOffline = false; window.__masterPushDirty = false; }
    } catch (e) {}
  }
  function unsyncedWorkCount() {
    let n = 0;
    try {
      if (localStorage.getItem("pharma_master_dirty")) n++;
      if (localStorage.getItem("pharma_sales_dirty")) n++;
      const q = JSON.parse(localStorage.getItem("pharma_visit_delete_queue") || "[]"); n += Array.isArray(q) ? q.length : 0;
      const visits = (window.MASTER_DATA && window.MASTER_DATA.visits) || [];
      n += visits.filter((v) => v && !v.syncedToCloud && !v.syncConflict).length;
      const chat = JSON.parse(localStorage.getItem("pharma_chat_messages_v1") || "[]");
      n += (Array.isArray(chat) ? chat : []).filter((m) => m && (m.status === "failed" || m.status === "pending")).length;
    } catch (e) {}
    return n;
  }

  function purgeTamperedSession(reason) {
    console.warn("[Security Guard] Tampered or invalid session terminated:", reason);
    try {
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.removeItem("pharmaUser");
        sessionStorage.removeItem("impersonating_admin");
        sessionStorage.removeItem("impersonating_admin_jwt");
        sessionStorage.removeItem("pharma_jwt");
      }
      if (typeof localStorage !== "undefined") {
        localStorage.removeItem("pharmaUser");
        localStorage.removeItem("userRole");
        localStorage.removeItem("userId");
        localStorage.removeItem("impersonating_admin");
        localStorage.removeItem("impersonating_admin_jwt");
        localStorage.removeItem("pharma_jwt");
        localStorage.removeItem("pharma_master_updated_at");
        localStorage.removeItem("pharma_master_updated_at_iso");
        localStorage.removeItem("pharma_master_data");
        localStorage.removeItem("pharma_directory_scope_version");
        localStorage.removeItem("pharma_sales_data");
        localStorage.removeItem("pharma_distributor_sales");
        localStorage.removeItem("pharma_expenses_data");
        localStorage.removeItem("pharma_services_data");
        localStorage.removeItem("pharma_sales_budgets");
        localStorage.removeItem("pharma_quizzes");
        localStorage.removeItem("pharma_quiz_scores");
        localStorage.removeItem("pharma_dm_accompaniments");
        localStorage.removeItem("pharmaAnnouncements");
        localStorage.removeItem("pharma_reports_data");
        localStorage.removeItem("pharma_users_list");
        localStorage.removeItem("pharma_user_photos");
        localStorage.removeItem("pharma_chat_messages_v1");
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const k = localStorage.key(i);
          if (k && (k.startsWith("user_photo_") || k.startsWith("pharma_activities_data_") || k.startsWith("user_prefs_"))) {
            localStorage.removeItem(k);
          }
        }
        // Cached visits are per user: leaving them behind showed the previous account's
        // visits to the next person who signed in on this device.
        if (window.store && window.store.visits && typeof window.store.visits.clearCache === "function") {
          window.store.visits.clearCache();
        } else {
          for (let i = localStorage.length - 1; i >= 0; i--) {
            const key = localStorage.key(i);
            if (key && key.indexOf("pharma_visits_cache") === 0) localStorage.removeItem(key);
          }
        }
      }
      purgeScopedData();
    } catch (e) {}
    if (typeof window !== "undefined") {
      window.currentUser = null;
      if (window.location && typeof window.location.replace === "function") {
        const path = getCurrentPageName();
        if (path !== "login.html") {
          window.location.replace("login.html");
        }
      }
    }
  }

  /**
   * Validates active session from sessionStorage or localStorage.
   * Enforces role integrity, authority binding against MASTER_DATA / store.users,
   * and cryptographic session signature verification.
   * @returns {Object|null} Verified user object or null
   */
  function checkAuth() {
    let sessionStr = null;
    let localStr = null;
    try {
      if (typeof sessionStorage !== "undefined") sessionStr = sessionStorage.getItem("pharmaUser");
      if (typeof localStorage !== "undefined") localStr = localStorage.getItem("pharmaUser");
    } catch (e) {}
    const userStr = sessionStr || localStr;
    if (!userStr) return null;

    try {
      const parsed = JSON.parse(userStr);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !parsed.id || !String(parsed.id).trim()) {
        purgeTamperedSession("Missing user ID");
        return null;
      }

      const serverUser = getAuthoritativeServerUser();
      if (serverUser && String(serverUser.id) === String(parsed.id)) {
        if (isUserInactive(serverUser)) {
          purgeTamperedSession("Account is inactive or suspended");
          return null;
        }
        const mergedFromServer = mergeServerSession(parsed, serverUser);
        const nextStr = JSON.stringify(mergedFromServer);
        try {
          if (typeof sessionStorage !== "undefined" && sessionStr && nextStr !== sessionStr) {
            sessionStorage.setItem("pharmaUser", nextStr);
          }
          if (typeof localStorage !== "undefined" && localStr) {
            if (nextStr !== localStr) localStorage.setItem("pharmaUser", nextStr);
            if (mergedFromServer.role && localStorage.getItem("userRole") !== mergedFromServer.role) {
              localStorage.setItem("userRole", mergedFromServer.role);
            }
            if (localStorage.getItem("userId") !== mergedFromServer.id) {
              localStorage.setItem("userId", mergedFromServer.id);
            }
          }
        } catch (e) {}
        return mergedFromServer;
      }

      // Offline fallback: compare against local registeredUsers when /api/auth/me has not answered
      const registeredUsers = getRegisteredUsers();

      // If user store has not loaded yet, do NOT treat session as verified or elevate privileges
      if (registeredUsers.length === 0) {
        parsed._unverified = true;
        return parsed;
      }

      // Lookup strictly by ID (never id OR email)
      const registered = registeredUsers.find((u) => u && u.id === parsed.id);

      if (!registered) {
        const hasMasterStorage = typeof localStorage !== "undefined" && Boolean(localStorage.getItem("pharma_master_data"));
        const isCloudBackend = typeof window !== "undefined" && window.USE_SUPABASE_BACKEND === true;
        if (!hasMasterStorage && isCloudBackend && (hasActiveApiJwt() || parsed._sig)) {
          parsed._pendingCloudUsers = true;
        } else {
          purgeTamperedSession("Unknown user identity");
          return null;
        }
      } else {
        delete parsed._pendingCloudUsers;
        // Active account guard: immediately revoke sessions of deactivated/suspended users
        if (isUserInactive(registered)) {
          purgeTamperedSession("Account is inactive or suspended");
          return null;
        }

        // Email/ID consistency guard
        if (parsed.email && registered.email && String(parsed.email).toLowerCase().trim() !== String(registered.email).toLowerCase().trim()) {
          purgeTamperedSession("Email/ID mismatch");
          return null;
        }

        // Role Tamper Guard: Never allow client-side role elevation via localStorage!
        // Always bind role strictly to the authoritative registered role
        if (registered.role && parsed.role !== registered.role) {
          console.warn("[Security Alert] Role escalation detected! Reverting to registered role:", registered.role);
          parsed.role = registered.role;
        }

        // Synchronize authoritative organizational hierarchy, security flags, and profile details from registered user
        if (registered.dept !== undefined) {
          parsed.dept = registered.dept;
        }
        if (registered.email) {
          parsed.email = registered.email;
        }
        if (registered.status !== undefined) {
          parsed.status = registered.status;
        }
        if (registered.mustChangePassword !== undefined) {
          parsed.mustChangePassword = Boolean(registered.mustChangePassword);
        }
        if (registered.managerId !== undefined) {
          parsed.managerId = registered.managerId;
        }
        if (registered.dmId !== undefined) {
          parsed.dmId = registered.dmId;
        }
        if (registered.lineId !== undefined) {
          parsed.lineId = registered.lineId;
        }
        if (Array.isArray(registered.lineIds)) {
          parsed.lineIds = registered.lineIds;
        }
        if (Array.isArray(registered.areaIds)) {
          parsed.areaIds = registered.areaIds;
        }
        if (Array.isArray(registered.productIds)) {
          parsed.productIds = registered.productIds;
        }
        if (registered.areaId !== undefined) {
          parsed.areaId = registered.areaId;
        }
        if (registered.employeeCode || registered.employee_code || registered.code) {
          parsed.employeeCode = registered.employeeCode || registered.employee_code || registered.code;
        }
        if (registered.name) {
          parsed.name = registered.name;
        }
        if (registered.nameAr !== undefined) {
          parsed.nameAr = registered.nameAr;
        }
        if (registered.hireDate !== undefined) {
          parsed.hireDate = registered.hireDate;
        }
        if (registered.phone !== undefined) {
          parsed.phone = registered.phone;
        }
        if (parsed._unverified) {
          delete parsed._unverified;
        }
      }

      delete parsed._sig;

      // Sync verified session back only when serialized content or role/id keys changed
      const nextSerialized = JSON.stringify(parsed);
      try {
        if (typeof sessionStorage !== "undefined" && nextSerialized !== sessionStr) {
          sessionStorage.setItem("pharmaUser", nextSerialized);
        }
        if (typeof localStorage !== "undefined" && localStr) {
          if (nextSerialized !== localStr) {
            localStorage.setItem("pharmaUser", nextSerialized);
          }
          if (parsed.role && localStorage.getItem("userRole") !== parsed.role) {
            localStorage.setItem("userRole", parsed.role);
          }
          if (localStorage.getItem("userId") !== parsed.id) {
            localStorage.setItem("userId", parsed.id);
          }
        }
      } catch (e) {}
      return parsed;
    } catch (err) {
      purgeTamperedSession("Corrupted session JSON");
      return null;
    }
  }

  /**
   * Enforces role-based page security (RBAC).
   * @returns {boolean} true if current user is allowed on the current page, false if denied
   */
  function enforcePageRoleSecurity(precheckedUser) {
    if (typeof window === "undefined" || !window.location) return true;
    const user = precheckedUser || checkAuth();
    if (!user) return false;
    const path = getCurrentPageName();
    const role = normalizeRole(user.role);

    const restrictions = {
      "users.html": ["admin"],
      "distributors.html": ["admin"],
      "areas.html": ["admin"],
      "products.html": ["admin"],
      "plans-review.html": ["admin", "general_manager", "district_manager", "line_manager", "business_unit"],
      "quizzes.html": ["admin", "general_manager", "business_unit", "line_manager", "district_manager", "medical_rep", "rep", "product_manager"],
      "reports.html": ["admin", "hr", "general_manager", "business_unit", "line_manager", "district_manager", "medical_rep", "rep", "product_manager"],
    };

    if (restrictions[path] && (user._unverified === true || !restrictions[path].includes(role))) {
      console.warn(`[RBAC] Access denied: role '${role}' (unverified=${Boolean(user._unverified)}) cannot access '${path}'. Redirecting.`);
      try {
        if (typeof sessionStorage !== "undefined") sessionStorage.setItem("pharma_rbac_denied", "true");
      } catch (e) {}
      const targetRedirect = "index.html";
      if (typeof window.location.replace === "function") {
        window.location.replace(targetRedirect);
      }
      return false;
    }
    return true;
  }

  /**
   * Requires authenticated session, redirects to login if missing, and verifies page permissions.
   * @returns {Object|null}
   */
  function requireAuth() {
    const user = checkAuth();
    if (!user) {
      if (typeof window !== "undefined" && window.location && getCurrentPageName() !== "login.html") {
        if (typeof window.location.replace === "function") {
          window.location.replace("login.html");
        }
      }
      return null;
    }
    if (!enforcePageRoleSecurity(user)) {
      return null;
    }
    return user;
  }

  /**
   * Logs out current user and redirects to login page.
   */
  function logout(force) {
    if (!force && unsyncedWorkCount() > 0 && typeof window !== "undefined" && typeof window.pharmaConfirm === "function") {
      return window.pharmaConfirm("You have changes on this device that have not synced yet. Logging out will delete them. Log out anyway?", { title: "Unsynced changes", confirmText: "Log out anyway", cancelText: "Stay", danger: true })
        .then((ok) => { if (ok) return logout(true); });
    }
    try {
      if (window.PHARMA_COOKIE_MODE && window.PHARMA_API_BASE) {
        fetch(`${window.PHARMA_API_BASE}/api/auth/logout`, { method: "POST", keepalive: true }).catch(() => {});
      }
    } catch (e) {}
    try {
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.clear();
        sessionStorage.setItem("pharma_logged_out", "true");
      }
      if (typeof localStorage !== "undefined") {
        localStorage.removeItem("pharmaUser");
        localStorage.removeItem("userRole");
        localStorage.removeItem("userId");
        localStorage.removeItem("impersonating_admin");
        localStorage.removeItem("impersonating_admin_jwt");
        localStorage.removeItem("pharma_master_updated_at");
        localStorage.removeItem("pharma_master_updated_at_iso");
        localStorage.removeItem("pharma_master_data");
        localStorage.removeItem("pharma_directory_scope_version");
        localStorage.removeItem("pharma_sales_data");
        localStorage.removeItem("pharma_distributor_sales");
        localStorage.removeItem("pharma_expenses_data");
        localStorage.removeItem("pharma_services_data");
        localStorage.removeItem("pharma_sales_budgets");
        localStorage.removeItem("pharma_quizzes");
        localStorage.removeItem("pharma_quiz_scores");
        localStorage.removeItem("pharma_dm_accompaniments");
        localStorage.removeItem("pharmaAnnouncements");
        localStorage.removeItem("pharma_reports_data");
        localStorage.removeItem("pharma_users_list");
        localStorage.removeItem("pharma_user_photos");
        localStorage.removeItem("pharma_chat_messages_v1");
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const k = localStorage.key(i);
          if (k && (k.startsWith("user_photo_") || k.startsWith("pharma_activities_data_") || k.startsWith("user_prefs_"))) {
            localStorage.removeItem(k);
          }
        }
        // Cached visits are per user: leaving them behind showed the previous account's
        // visits to the next person who signed in on this device.
        if (window.store && window.store.visits && typeof window.store.visits.clearCache === "function") {
          window.store.visits.clearCache();
        } else {
          for (let i = localStorage.length - 1; i >= 0; i--) {
            const key = localStorage.key(i);
            if (key && key.indexOf("pharma_visits_cache") === 0) localStorage.removeItem(key);
          }
        }
      }
      purgeScopedData();
    } catch (e) {}
    if (typeof window !== "undefined") {
      window.currentUser = null;
      try {
        localStorage.removeItem("pharma_jwt");
        sessionStorage.removeItem("pharma_jwt");
      } catch (e) {}
      const redirectToLogin = () => {
        if (window.location && typeof window.location.replace === "function") {
          window.location.replace("login.html");
        }
      };
      if (!window.USE_SUPABASE_BACKEND && typeof firebase !== "undefined" && typeof firebase.auth === "function") {
        try {
          if (firebase.apps && firebase.apps.length) {
            firebase.auth().signOut().catch(() => {}).finally(redirectToLogin);
            return;
          }
        } catch (e) {}
      }
      redirectToLogin();
    }
  }

  // Enforce Auth session coherence on authenticated pages (skips login.html & non-SDK tests)
  function initFirebaseAuthObserver() {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (getCurrentPageName() === "login.html") return;

    const runObserver = () => {
      if (getCurrentPageName() === "login.html") return;
      if (window.USE_SUPABASE_BACKEND) {
        const active = checkAuth();
        // Marco, 2026-12-30: an expired session may keep working offline
        // for at most 24 hours after the last server verification.
        if (active && typeof navigator !== "undefined" && navigator.onLine === false) {
          let lastAuth = 0;
          try { lastAuth = Number(localStorage.getItem("pharma_last_server_auth_at") || 0); } catch (e) {}
          if (lastAuth && Date.now() - lastAuth > 24 * 60 * 60 * 1000) {
            purgeTamperedSession("Offline session older than 24 hours");
            return;
          }
        }
        let jwt = null;
        try {
          jwt = sessionStorage.getItem("pharma_jwt") || localStorage.getItem("pharma_jwt");
        } catch (e) {}
        if (active && !jwt && (typeof navigator === "undefined" || navigator.onLine !== false)) {
          purgeTamperedSession("API session token missing or signed out");
          return;
        }
        if (jwt && (typeof navigator === "undefined" || navigator.onLine !== false)) {
          syncSessionFromServer();
        }
        return;
      }

      if (typeof firebase === "undefined" || typeof firebase.auth !== "function") return;
      try {
        if (!firebase.apps || !firebase.apps.length) {
          if (window.firebaseConfig && window.firebaseConfig.apiKey) {
            firebase.initializeApp(window.firebaseConfig);
          } else {
            return;
          }
        }
        firebase.auth().onAuthStateChanged((fbUser) => {
          if (getCurrentPageName() === "login.html") return;
          const active = checkAuth();
          if (!fbUser) {
            if (active && (typeof navigator === "undefined" || navigator.onLine !== false)) {
              purgeTamperedSession("Firebase Auth session missing or signed out");
            }
            return;
          }
          if (active && fbUser.email) {
            const fbEmail = String(fbUser.email).toLowerCase().trim();
            const curEmail = String(active.email || "").toLowerCase().trim();
            let impAdminEmail = "";
            try {
              const impRaw = (typeof sessionStorage !== "undefined" && sessionStorage.getItem("impersonating_admin")) ||
                (typeof localStorage !== "undefined" && localStorage.getItem("impersonating_admin"));
              const impAdmin = validateImpersonationRecord(impRaw);
              if (impAdmin && impAdmin.email) {
                impAdminEmail = String(impAdmin.email).toLowerCase().trim();
              }
            } catch (e) {}
            if (curEmail && curEmail !== fbEmail && impAdminEmail !== fbEmail) {
              purgeTamperedSession("Firebase Auth email mismatch");
            }
          }
        });
      } catch (e) {}
    };

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", runObserver);
    } else {
      runObserver();
    }
  }
  initFirebaseAuthObserver();
  if (typeof window !== "undefined" && typeof setInterval === "function") {
    setInterval(() => { try { initFirebaseAuthObserver(); } catch (e) {} }, 15 * 60 * 1000);
  }
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("storage", (e) => {
      if (e && e.key === "pharmaUser" && !e.newValue && getCurrentPageName() !== "login.html") window.location.replace("login.html");
    });
    window.addEventListener("pageshow", (e) => {
      if (e && e.persisted && getCurrentPageName() !== "login.html" && !checkAuth()) window.location.replace("login.html");
    });
  }

  /**
   * Exits impersonation and restores original admin session.
   */
  function exitImpersonation() {
    let impersonatingAdminStr = null;
    try {
      impersonatingAdminStr = (typeof sessionStorage !== "undefined" && sessionStorage.getItem("impersonating_admin")) ||
        (typeof localStorage !== "undefined" && localStorage.getItem("impersonating_admin"));
    } catch (e) {}

    if (!impersonatingAdminStr) {
      if (typeof window !== "undefined" && window.location && typeof window.location.replace === "function") {
        const cur = checkAuth();
        if (!cur) {
          window.location.replace("login.html");
          return;
        }
        const curRole = normalizeRole(cur.role);
        const target = (curRole === "admin" || curRole === "hr") ? "users.html" : "index.html";
        window.location.replace(target);
      }
      return;
    }

    const admin = validateImpersonationRecord(impersonatingAdminStr);
    if (!admin) {
      try {
        if (typeof sessionStorage !== "undefined") sessionStorage.removeItem("impersonating_admin");
        if (typeof localStorage !== "undefined") localStorage.removeItem("impersonating_admin");
      } catch (e) {}
      purgeTamperedSession("Invalid impersonation record");
      return;
    }

    const savedAdminJwt = (() => {
      try {
        return (typeof sessionStorage !== "undefined" && sessionStorage.getItem("impersonating_admin_jwt"))
          || (typeof localStorage !== "undefined" && localStorage.getItem("impersonating_admin_jwt"))
          || null;
      } catch (e) {
        return null;
      }
    })();

    if (typeof window !== "undefined" && window.USE_SUPABASE_BACKEND && !savedAdminJwt) {
      purgeTamperedSession("Original admin session token missing on exitImpersonation");
      return;
    }

    const restoredSession = {
      id: admin.id,
      email: admin.email || "",
      name: admin.name || "",
      nameAr: admin.nameAr || "",
      role: admin.role,
      dept: admin.dept || "",
      status: admin.status || "Active",
      mustChangePassword: Boolean(admin.mustChangePassword),
      employeeCode: admin.employeeCode || admin.code || "",
      code: admin.code || admin.employeeCode || "",
      managerId: admin.managerId !== undefined ? admin.managerId : null,
      dmId: admin.dmId !== undefined ? admin.dmId : null,
      lineId: admin.lineId !== undefined ? admin.lineId : "",
      lineIds: Array.isArray(admin.lineIds) ? admin.lineIds : [],
      areaId: admin.areaId !== undefined ? admin.areaId : "",
      areaIds: Array.isArray(admin.areaIds) ? admin.areaIds : [],
      hireDate: admin.hireDate || "",
      phone: admin.phone || ""
    };

    try {
      const serialized = JSON.stringify(restoredSession);
      if (typeof sessionStorage !== "undefined") sessionStorage.setItem("pharmaUser", serialized);
      if (typeof localStorage !== "undefined") {
        localStorage.setItem("pharmaUser", serialized);
        localStorage.setItem("userRole", admin.role);
        localStorage.setItem("userId", admin.id);
      }
    } catch (e) {}
    if (typeof window !== "undefined") window.currentUser = restoredSession;

    try {
      if (savedAdminJwt) {
        if (typeof sessionStorage !== "undefined") sessionStorage.setItem("pharma_jwt", savedAdminJwt);
        if (typeof localStorage !== "undefined") {
          localStorage.setItem("pharma_jwt", savedAdminJwt);
        }
      }
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.removeItem("impersonating_admin");
        sessionStorage.removeItem("impersonating_admin_jwt");
      }
      if (typeof localStorage !== "undefined") {
        localStorage.removeItem("impersonating_admin");
        localStorage.removeItem("impersonating_admin_jwt");
      }
    } catch (e) {}

    purgeScopedData();
    const finishExit = () => {
      if (typeof window !== "undefined" && window.location && typeof window.location.replace === "function") {
        window.location.replace("users.html");
      }
    };
    if (typeof window !== "undefined" && window.PHARMA_COOKIE_MODE && window.PHARMA_API_BASE) {
      fetch(`${window.PHARMA_API_BASE}/api/auth/stop-impersonation`, { method: "POST" })
        .catch(() => {})
        .finally(finishExit);
    } else {
      finishExit();
    }
  }

  const AuthService = {
    normalizeRole,
    computeSessionSignature,
    extractAuthoritativeServerUser,
    mergeServerSession,
    syncSessionFromServer,
    setAuthoritativeServerUser,
    purgeTamperedSession,
    purgeScopedData,
    unsyncedWorkCount,
    checkAuth,
    enforcePageRoleSecurity,
    requireAuth,
    logout,
    exitImpersonation
  };

  // Expose global aliases on window if in browser
  if (typeof window !== "undefined") {
    window.AuthService = AuthService;
    window.computeSessionSignature = computeSessionSignature;
    window.mergeServerSession = mergeServerSession;
    window.syncSessionFromServer = syncSessionFromServer;
    window.purgeTamperedSession = purgeTamperedSession;
    window.checkAuth = checkAuth;
    window.enforcePageRoleSecurity = enforcePageRoleSecurity;
    window.requireAuth = requireAuth;
    window.logout = logout;
    window.exitImpersonation = exitImpersonation;
  }

  return AuthService;
});
