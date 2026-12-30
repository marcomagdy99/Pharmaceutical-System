/**
 * @file chat-service.js
 * @description Enterprise Real-time Chat Engine for PharmaCare CRM & ERP.
 * Supports 1-to-1 direct messaging, organizational hierarchy groups,
 * unread badges, floating chat widget across all pages, and full chat page view.
 */

(function () {
  "use strict";

  const STORAGE_KEYS = {
    MESSAGES: "pharma_chat_messages_v1",
    CONVERSATIONS: "pharma_chat_conversations_v1",
    LAST_ACTIVE: "pharma_chat_last_active_conv",
    NAMES: "pharma_chat_channel_names_v1",
  };

  // Helper for unique ID generation
  function genId(prefix = "msg_") {
    return prefix + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  function isActiveChatUser(u) {
    if (!u || !u.id) return false;
    const st = String(u.status || "Active").toLowerCase().trim();
    return st !== "inactive" && st !== "suspended" && st !== "disabled";
  }


  function normRole(u) {
    const r = String((u && u.role) || "").toLowerCase().trim();
    if (window.normalizeRole) return window.normalizeRole(r);
    return { dm: "district_manager", lm: "line_manager", bu: "business_unit", gm: "general_manager", pm: "product_manager", rep: "medical_rep", administrator: "admin" }[r] || r;
  }
  // A rep's DM is dmId when set; managerId may point at the LM above the DM.
  function directManagerIdOf(u) {
    if (!u) return "";
    if (normRole(u) === "medical_rep") return String(u.dmId || u.dm_id || u.managerId || u.manager_id || "");
    return String(u.managerId || u.manager_id || "");
  }
  function managerIdsOf(u) {
    if (!u) return [];
    return Array.from(new Set([u.managerId, u.manager_id, u.dmId, u.dm_id]
      .filter((v) => v != null && String(v) !== "").map(String)));
  }

  // Mirrors backend chatAccess.computeEffectiveLines: explicit lines, line
  // manager of a line, area assignment, managers inherit subordinate lines.
  function computeEffLines(users, lines, areas) {
    const eff = new Map();
    users.forEach((u) => {
      if (!u || !u.id) return;
      const set = new Set();
      if (u.lineId) set.add(String(u.lineId));
      if (Array.isArray(u.lineIds)) u.lineIds.forEach((l) => { if (l) set.add(String(l)); });
      eff.set(String(u.id), set);
    });
    lines.forEach((l) => {
      if (l && l.id && l.lineManagerId && eff.has(String(l.lineManagerId))) eff.get(String(l.lineManagerId)).add(String(l.id));
    });
    areas.forEach((a) => {
      if (!a || !a.lineId) return;
      [a.repId, a.dmId, a.lmId, a.buId].forEach((uid) => {
        if (uid && eff.has(String(uid))) eff.get(String(uid)).add(String(a.lineId));
      });
    });
    const byId = new Map(users.filter((u) => u && u.id).map((u) => [String(u.id), u]));
    byId.forEach((u, uid) => {
      if (normRole(u) !== "medical_rep" || eff.get(uid).size > 0) return;
      const mgrLines = eff.get(directManagerIdOf(u));
      if (mgrLines && mgrLines.size > 0) eff.get(uid).add(Array.from(mgrLines).sort()[0]);
    });
    for (let pass = 0; pass < 10; pass++) {
      let changed = false;
      byId.forEach((u) => {
        managerIdsOf(u).forEach((mgrId) => {
          const mgr = byId.get(mgrId);
          if (!mgr || !["district_manager", "line_manager", "business_unit"].includes(normRole(mgr))) return;
          const mgrSet = eff.get(String(mgr.id));
          eff.get(String(u.id)).forEach((lid) => { if (!mgrSet.has(lid)) { mgrSet.add(lid); changed = true; } });
        });
      });
      if (!changed) break;
    }
    byId.forEach((u, uid) => {
      const role = normRole(u);
      if (role === "general_manager") lines.forEach((l) => { if (l && l.id) eff.get(uid).add(String(l.id)); });
      if (role === "admin" || role === "hr") eff.set(uid, new Set());
    });
    return eff;
  }

  function canDirectUsers(a, b, eff) {
    if (!a || !b || String(a.id) === String(b.id)) return false;
    if (!isActiveChatUser(a) || !isActiveChatUser(b)) return false;
    const ra = normRole(a), rb = normRole(b);
    if (ra === "hr" || rb === "hr") return true;
    if (ra === "admin" || rb === "admin") return false;
    const ma = directManagerIdOf(a), mb = directManagerIdOf(b);
    if (ma && ma === mb) return true;
    if (managerIdsOf(a).includes(String(b.id)) || managerIdsOf(b).includes(String(a.id))) return true;
    const ea = eff.get(String(a.id)) || new Set();
    const eb = eff.get(String(b.id)) || new Set();
    for (const lid of ea) if (eb.has(lid)) return true;
    return false;
  }

  // Escape first, then linkify http(s) URLs and phone numbers.
  function linkifyChatText(text) {
    return escapeHtml(text)
      .replace(/https?:\/\/[^\s<]+/g, (url) => {
        const clean = url.replace(/[.,;:!?)]+$/, "");
        const tail = url.slice(clean.length);
        return `<a href="${clean}" target="_blank" rel="noopener noreferrer">${clean}</a>${tail}`;
      })
      .replace(/(^|\s)(\+?\d[\d\s-]{7,}\d)/g, (m, pre, num) =>
        `${pre}<a href="tel:${num.replace(/[\s-]/g, "")}">${num}</a>`)
      .replace(/\n/g, "<br>");
  }

  class ChatServiceEngine {
    constructor() {
      this.listeners = new Set();
      this.activeConversationId = null;
      this._lastSyncMs = 0;
      this._isSyncing = false;
      this.initStore();
      this.initSync();
    }

    _getApiToken() {
      try {
        return (typeof sessionStorage !== "undefined" && sessionStorage.getItem("pharma_jwt")) ||
               (typeof localStorage !== "undefined" && localStorage.getItem("pharma_jwt")) || null;
      } catch (e) { return null; }
    }

    _getApiBase() {
      return (typeof window !== "undefined" && (window.PHARMA_API_BASE || window.API_BASE_URL)) ? String(window.PHARMA_API_BASE || window.API_BASE_URL).replace(/\/$/, "") : "";
    }

    initSync() {
      if (typeof window !== "undefined") {
        window.addEventListener("storage", (e) => {
          if (e.key === STORAGE_KEYS.MESSAGES) {
            this._convCache = null;
            this.dispatchChange(this.activeConversationId, null);
          }
        });
        window.addEventListener("online", () => { this.retryFailedMessages(); this.syncFromServer(); });
        const pollMs = window.location && /chat\.html/i.test(window.location.pathname || "") ? 12000 : 30000;
        setTimeout(() => { this.syncFromServer(); }, 800);
        setInterval(() => {
          if (typeof document === "undefined" || !document.hidden) {
            this.syncFromServer();
          }
        }, pollMs);
      }
    }

    async syncFromServer() {
      if (this._isSyncing) return;
      if (typeof window === "undefined" || !window.USE_SUPABASE_BACKEND) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      if (this._syncBlockedUntil && Date.now() < this._syncBlockedUntil) return;
      const jwt = this._getApiToken();
      const base = this._getApiBase();
      if (!jwt || !base) return;
      this._isSyncing = true;
      try {
        const qs = this._lastSyncMs > 0 ? `?since=${this._lastSyncMs}` : "";
        const res = await fetch(`${base}/api/state/chat${qs}`, {
          headers: { Authorization: `Bearer ${jwt}` }
        });
        if (res.status === 401) {
          // Session may renew (cookie mode); back off one minute, never stall forever.
          this._syncBlockedUntil = Date.now() + 60000;
          return;
        }
        if (!res.ok) return;
        this._syncBlockedUntil = 0;
        const data = await res.json();
        if (!data) return;
        let changed = this._applyServerMeta(data);
        if (data.unchanged) {
          if (changed) this.dispatchChange(this.activeConversationId, null);
          return;
        }
        if (Array.isArray(data.payload)) {
          const local = this.getAllStoredMessages();
          const byId = new Map();
          local.forEach((m) => { if (m && m.id) byId.set(m.id, m); });
          data.payload.forEach((srvMsg) => {
            if (!srvMsg || !srvMsg.id) return;
            const prev = byId.get(srvMsg.id);
            if (!prev) {
              byId.set(srvMsg.id, srvMsg);
              changed = true;
            } else {
              const mergedReadBy = Array.from(new Set([...(Array.isArray(prev.readBy) ? prev.readBy : []), ...(Array.isArray(srvMsg.readBy) ? srvMsg.readBy : [])]));
              const mergedStatus = (prev.status === "read" || srvMsg.status === "read") ? "read" : (srvMsg.status || prev.status);
              if (mergedReadBy.length !== (Array.isArray(prev.readBy) ? prev.readBy.length : 0) || mergedStatus !== prev.status) {
                byId.set(srvMsg.id, { ...srvMsg, readBy: mergedReadBy, status: mergedStatus });
                changed = true;
              }
            }
          });
          if (data.updatedAt) {
            const parsedMs = Date.parse(data.updatedAt);
            if (!isNaN(parsedMs)) this._lastSyncMs = parsedMs;
          }
          if (changed) {
            const merged = Array.from(byId.values()).sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
            this.saveAllMessages(merged);
          }
        }
        if (changed) this.dispatchChange(this.activeConversationId, null);
        this.retryFailedMessages();
      } catch (e) {
        // Offline / transient network error
      } finally {
        this._isSyncing = false;
      }
    }

    // Channel names, joined-at cutoffs and the actor's current channel list:
    // purge local messages from channels the user left or from before joining.
    _applyServerMeta(data) {
      let changed = false;
      if (data.channelNames && typeof data.channelNames === "object") {
        try {
          const uid = (typeof window.checkAuth === "function" && window.checkAuth()?.id) || "";
          const prev = localStorage.getItem(STORAGE_KEYS.NAMES);
          const next = JSON.stringify({ userId: uid, names: data.channelNames });
          if (prev !== next) { localStorage.setItem(STORAGE_KEYS.NAMES, next); changed = true; }
        } catch (e) {}
      }
      if (Array.isArray(data.channelIds)) {
        const allowed = new Set(data.channelIds);
        const joinedAt = data.joinedAt || {};
        const local = this.getAllStoredMessages();
        const kept = local.filter((m) => {
          if (!m || !allowed.has(m.conversationId)) return m && m.status === "failed" && allowed.has(m.conversationId);
          const joined = joinedAt[m.conversationId];
          if (joined && Date.parse(m.timestamp) < Date.parse(joined)) return false;
          return true;
        });
        if (kept.length !== local.length) { this.saveAllMessages(kept); changed = true; }
      }
      if (changed) this._convCache = null;
      return changed;
    }

    getChannelNames() {
      try {
        const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.NAMES) || "{}");
        const uid = (typeof window.checkAuth === "function" && window.checkAuth()?.id) || "";
        return parsed && parsed.userId === uid && parsed.names ? parsed.names : {};
      } catch (e) { return {}; }
    }

    initStore() {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.MESSAGES);
        if (!raw) {
          localStorage.setItem(STORAGE_KEYS.MESSAGES, JSON.stringify([]));
        } else {
          // Clean out any legacy mock messages if present
          try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              const cleaned = parsed.filter((m) => m && m.conversationId &&
                (String(m.conversationId).startsWith("g2_") || String(m.conversationId).startsWith("direct2.")));
              if (cleaned.length !== parsed.length) {
                localStorage.setItem(STORAGE_KEYS.MESSAGES, JSON.stringify(cleaned));
              }
            }
          } catch (e) {}
        }
      } catch (err) {
        console.warn("[ChatService] LocalStorage unavailable:", err);
      }
    }

    getAllStoredMessages() {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.MESSAGES);
        return raw ? JSON.parse(raw) : [];
      } catch (err) {
        return [];
      }
    }

    saveAllMessages(messages) {
      try {
        const MAX_PER_CONV = 600;
        const list = Array.isArray(messages) ? messages : [];
        const byConv = new Map();
        list.forEach((m) => {
          const cid = (m && m.conversationId) || "_default";
          if (!byConv.has(cid)) byConv.set(cid, []);
          byConv.get(cid).push(m);
        });
        let toSave = [];
        byConv.forEach((arr) => {
          arr.sort((a, b) => (Date.parse(a.timestamp) || 0) - (Date.parse(b.timestamp) || 0));
          if (arr.length > MAX_PER_CONV) {
            const failed = arr.filter((m) => m.status === "failed");
            const rest = arr.filter((m) => m.status !== "failed");
            toSave.push(...failed, ...rest.slice(Math.max(0, rest.length - (MAX_PER_CONV - failed.length))));
          } else {
            toSave.push(...arr);
          }
        });
        toSave.sort((a, b) => (Date.parse(a.timestamp) || 0) - (Date.parse(b.timestamp) || 0));
        localStorage.setItem(STORAGE_KEYS.MESSAGES, JSON.stringify(toSave));
        this._convCache = null;
      } catch (err) {
        console.warn("[ChatService] Storage error, attempting emergency trim:", err);
        try {
          // Emergency recovery if storage is full: keep only newest 100 messages
          const emergencyTrim = (Array.isArray(messages) ? messages : []).slice(-100);
          localStorage.setItem(STORAGE_KEYS.MESSAGES, JSON.stringify(emergencyTrim));
        } catch (innerErr) {
          console.error("[ChatService] Failed to persist messages even after emergency trim:", innerErr);
        }
      }
    }

    /**
     * Resolves conversations automatically based on organization hierarchy,
     * product line assignments, and user reporting trees.
     */
    getConversations(currentUser) {
      if (!currentUser || !currentUser.id) return [];
      const nowMs = Date.now();
      if (this._convCache && this._convCache.userId === currentUser.id && (nowMs - this._convCache.ts) < 250) {
        return this._convCache.data;
      }
      const me = String(currentUser.id);
      const allUsersRaw = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []);
      const allUsers = allUsersRaw.filter(isActiveChatUser);
      const lines = (window.store && window.store.productLines ? window.store.productLines.getAll() : (window.MASTER_DATA && window.MASTER_DATA.productLines) || []);
      const areas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
      const eff = computeEffLines(allUsersRaw, lines, areas);
      const myEff = eff.get(me) || new Set();
      const myRole = normRole(currentUser);
      const names = this.getChannelNames();
      const conversations = [];
      const lineName = (lid) => {
        const l = lines.find((x) => x && String(x.id) === String(lid));
        return (l && (l.name || l.nameAr)) || `Line ${lid}`;
      };
      const membersWhere = (fn) => allUsers.filter((u) => fn(u, normRole(u), eff.get(String(u.id)) || new Set())).map((u) => String(u.id));
      const ownersOfLine = (lid) => membersWhere((u, role, e) =>
        role === "general_manager" || ((role === "business_unit" || role === "line_manager") && e.has(String(lid))));
      const addGroup = (id, defaultName, badge, memberIds, ownerIds) => {
        if (!memberIds.includes(me)) return;
        conversations.push({
          id, type: "group", category: "group",
          name: names[id] || defaultName, defaultName, nameAr: names[id] || defaultName,
          badge, badgeClass: "badge-line", avatarIcon: "👥", avatarClass: "avatar-line",
          participantIds: memberIds, ownerIds, isOwner: ownerIds.includes(me), canPost: true,
        });
      };

      // Per-line all-hands + managers groups (admin/HR are in no groups).
      if (myRole !== "admin" && myRole !== "hr") {
        lines.forEach((line) => {
          if (!line || !line.id) return;
          const lid = String(line.id);
          if (!myEff.has(lid)) return;
          const owners = ownersOfLine(lid);
          addGroup(`g2_line_${lid}`, lineName(lid), "All Line Group",
            membersWhere((u, role, e) => e.has(lid) &&
              ["general_manager", "business_unit", "line_manager", "district_manager", "medical_rep", "product_manager"].includes(role)),
            owners);
          addGroup(`g2_managers_${lid}`, `${lineName(lid)} Managers`, "Managers",
            membersWhere((u, role, e) => e.has(lid) &&
              ["general_manager", "business_unit", "line_manager", "district_manager", "product_manager"].includes(role)),
            owners);
        });
        // LM group with his DMs, per line.
        allUsers.forEach((u) => {
          if (normRole(u) !== "line_manager") return;
          (eff.get(String(u.id)) || new Set()).forEach((lid) => {
            const dms = membersWhere((x, role, e) =>
              role === "district_manager" && directManagerIdOf(x) === String(u.id) && e.has(lid));
            if (dms.length === 0) return;
            addGroup(`g2_lm_${u.id}_${lid}`, `${lineName(lid)} DMs`, "DMs",
              [String(u.id), ...dms], [String(u.id)]);
          });
        });
        // DM team group, plus per-line groups when the DM covers >1 line.
        allUsers.forEach((u) => {
          if (normRole(u) !== "district_manager") return;
          const reps = membersWhere((x, role) => role === "medical_rep" && directManagerIdOf(x) === String(u.id));
          if (reps.length === 0) return;
          addGroup(`g2_dmteam_${u.id}`, `${u.name || "DM"} Team`, "District Team",
            [String(u.id), ...reps], [String(u.id)]);
          const dmEff = eff.get(String(u.id)) || new Set();
          if (dmEff.size > 1) {
            dmEff.forEach((lid) => {
              const lineReps = reps.filter((rid) => (eff.get(rid) || new Set()).has(lid));
              if (lineReps.length === 0) return;
              addGroup(`g2_dmline_${u.id}_${lid}`, `${lineName(lid)} - ${u.name || "DM"}`, "District Team",
                [String(u.id), ...lineReps], [String(u.id)]);
            });
          }
        });
      }

      // Direct conversations: same line, same direct manager, manager/report, HR.
      const meObj = allUsersRaw.find((u) => u && String(u.id) === me) || currentUser;
      allUsers.forEach((peer) => {
        if (String(peer.id) === me) return;
        if (!canDirectUsers(meObj, peer, eff)) return;
        const role = normRole(peer);
        conversations.push({
          id: this.getDirectConvId(me, peer.id),
          type: "direct", category: "direct", targetUserId: peer.id,
          name: role === "hr" ? `HR Support - ${peer.name}` : `${peer.name} (${String(peer.role || "").toUpperCase()})`,
          nameAr: peer.nameAr || peer.name,
          badge: role === "hr" ? "HR Support" : "Direct",
          badgeClass: role === "hr" ? "badge-hr" : "badge-direct",
          avatarIcon: getInitials(peer.name), avatarClass: "avatar-direct",
          participantIds: [me, String(peer.id)], ownerIds: [], isOwner: false, canPost: true,
        });
      });

      // Last message, unread, and in-message search text.
      const allMessages = this.getAllStoredMessages();
      const messagesByConv = new Map();
      allMessages.forEach((m) => {
        if (!m || !m.conversationId) return;
        if (!messagesByConv.has(m.conversationId)) messagesByConv.set(m.conversationId, []);
        messagesByConv.get(m.conversationId).push(m);
      });
      conversations.forEach((conv) => {
        const msgs = (messagesByConv.get(conv.id) || []).sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
        conv.lastMessage = msgs.length > 0 ? msgs[msgs.length - 1] : null;
        conv.unreadCount = msgs.filter((m) =>
          m.senderId !== me && !(Array.isArray(m.readBy) && m.readBy.includes(me))).length;
        conv.searchText = msgs.map((m) => String(m.text || "")).join("\n").toLowerCase();
      });
      conversations.sort((a, b) => {
        if (a.unreadCount > 0 && b.unreadCount === 0) return -1;
        if (b.unreadCount > 0 && a.unreadCount === 0) return 1;
        const timeA = a.lastMessage ? new Date(a.lastMessage.timestamp).getTime() : 0;
        const timeB = b.lastMessage ? new Date(b.lastMessage.timestamp).getTime() : 0;
        if (timeB !== timeA) return timeB - timeA;
        if (a.type !== b.type) return a.type === "group" ? -1 : 1;
        return String(a.name).localeCompare(String(b.name));
      });
      this._convCache = { userId: currentUser.id, ts: Date.now(), data: conversations };
      return conversations;
    }

    // Members of a group conversation: name + role, owners first.
    getGroupMembers(conv) {
      if (!conv || conv.type !== "group" || !Array.isArray(conv.participantIds)) return [];
      const allUsers = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []);
      const byId = new Map(allUsers.filter((u) => u && u.id).map((u) => [String(u.id), u]));
      const owners = new Set((conv.ownerIds || []).map(String));
      const me = (typeof window.checkAuth === "function" && window.checkAuth()?.id) || "";
      const rank = { general_manager: 0, business_unit: 1, line_manager: 2, district_manager: 3, product_manager: 4, medical_rep: 5 };
      return conv.participantIds
        .map((id) => byId.get(String(id)))
        .filter(Boolean)
        .map((u) => ({
          id: String(u.id),
          name: u.name || String(u.id),
          role: normRole(u),
          isOwner: owners.has(String(u.id)),
          isMe: String(u.id) === String(me),
        }))
        .sort((a, b) =>
          (b.isOwner - a.isOwner) ||
          ((rank[a.role] ?? 9) - (rank[b.role] ?? 9)) ||
          a.name.localeCompare(b.name));
    }

    getDirectConvId(uid1, uid2) {
      const sorted = [String(uid1), String(uid2)].sort();
      return `direct2.${encodeURIComponent(sorted[0])}.${encodeURIComponent(sorted[1])}`;
    }

    getMessages(conversationId) {
      if (!conversationId) return [];
      const currentUser = (typeof window.checkAuth === "function" ? window.checkAuth() : null);
      if (!currentUser || !currentUser.id) return [];

      // Verify user has permission to access this conversation
      const convs = this.getConversations(currentUser);
      const isAllowed = convs.some((c) => c.id === conversationId);
      if (!isAllowed) {
        console.warn(`[ChatService] Access denied: User ${currentUser.id} is not a member of ${conversationId}`);
        return [];
      }

      const all = this.getAllStoredMessages();
      const msgs = all.filter((m) => m.conversationId === conversationId);
      msgs.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
      return msgs;
    }

    sendMessage(conversationId, text, options = {}) {
      const currentUser = (typeof window.checkAuth === "function" ? window.checkAuth() : null);
      if (!currentUser || !currentUser.id) {
        throw new Error("Must be logged in to send messages");
      }
      if (!text || !String(text).trim()) return null;
      text = String(text).trim().slice(0, 4000);
      const conv = this.getConversations(currentUser).find((c) => c.id === conversationId);
      if (!conv) throw new Error("Access denied: You are not a participant in this conversation.");
      if (conv.canPost === false) throw new Error("Permission denied: You do not have permission to post in this channel.");

      const newMsg = {
        id: genId("msg_"),
        conversationId,
        senderId: currentUser.id,
        senderName: currentUser.name || "Employee",
        senderRole: currentUser.role || "rep",
        text,
        timestamp: new Date().toISOString(),
        status: "pending",
        readBy: [currentUser.id],
        sharedCard: options.sharedCard || null,
      };
      const all = this.getAllStoredMessages();
      all.push(newMsg);
      this.saveAllMessages(all);
      this._postMessage(newMsg);
      this.dispatchChange(conversationId, newMsg);
      return newMsg;
    }

    _setMessageStatus(id, status) {
      const latest = this.getAllStoredMessages();
      const idx = latest.findIndex((m) => m && m.id === id);
      if (idx >= 0 && latest[idx].status !== status) {
        latest[idx].status = status;
        this.saveAllMessages(latest);
        this.dispatchChange(latest[idx].conversationId, latest[idx]);
      }
    }

    async _postMessage(msg) {
      if (typeof window === "undefined" || !window.USE_SUPABASE_BACKEND) return;
      const jwt = this._getApiToken();
      const base = this._getApiBase();
      if (!jwt || !base) { this._setMessageStatus(msg.id, "failed"); return; }
      try {
        const res = await fetch(`${base}/api/state/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
          body: JSON.stringify(msg)
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        this._setMessageStatus(msg.id, "sent");
      } catch (e) {
        this._setMessageStatus(msg.id, "failed");
      }
    }

    retryMessage(messageId) {
      const msg = this.getAllStoredMessages().find((m) => m && m.id === messageId);
      if (!msg || (msg.status !== "failed" && msg.status !== "pending")) return;
      this._setMessageStatus(msg.id, "pending");
      this._postMessage(msg);
    }

    retryFailedMessages() {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      const now = Date.now();
      if (this._lastRetryMs && now - this._lastRetryMs < 15000) return;
      const failed = this.getAllStoredMessages().filter((m) => m && (m.status === "failed" || m.status === "pending"));
      if (failed.length === 0) return;
      this._lastRetryMs = now;
      failed.forEach((m) => this.retryMessage(m.id));
    }

    async loadOlderMessages(conversationId) {
      const msgs = this.getMessages(conversationId);
      if (msgs.length === 0 || this._loadingOlder) return 0;
      const jwt = this._getApiToken();
      const base = this._getApiBase();
      if (!jwt || !base || !window.USE_SUPABASE_BACKEND) return 0;
      this._loadingOlder = true;
      try {
        const before = encodeURIComponent(msgs[0].timestamp);
        const res = await fetch(`${base}/api/state/chat?conversationId=${encodeURIComponent(conversationId)}&before=${before}`, {
          headers: { Authorization: `Bearer ${jwt}` }
        });
        if (!res.ok) return 0;
        const data = await res.json();
        const older = Array.isArray(data.payload) ? data.payload : [];
        if (older.length > 0) {
          const byId = new Map(this.getAllStoredMessages().map((m) => [m.id, m]));
          older.forEach((m) => { if (!byId.has(m.id)) byId.set(m.id, m); });
          this.saveAllMessages(Array.from(byId.values()));
          this.dispatchChange(conversationId, null);
        }
        return older.length;
      } catch (e) {
        return 0;
      } finally {
        this._loadingOlder = false;
      }
    }

    async renameConversation(conversationId, name) {
      const jwt = this._getApiToken();
      const base = this._getApiBase();
      if (!jwt || !base) throw new Error("Not connected");
      const res = await fetch(`${base}/api/state/chat/rename`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
        body: JSON.stringify({ conversationId, name })
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const names = this.getChannelNames();
      names[conversationId] = name;
      const uid = (typeof window.checkAuth === "function" && window.checkAuth()?.id) || "";
      try { localStorage.setItem(STORAGE_KEYS.NAMES, JSON.stringify({ userId: uid, names })); } catch (e) {}
      this._convCache = null;
      this.dispatchChange(conversationId, null);
    }

    markAsRead(conversationId, userId) {
      if (!conversationId || !userId) {
        this._lastMarkUpdated = false;
        return;
      }
      const all = this.getAllStoredMessages();
      const isDirect = String(conversationId).startsWith("direct2.");
      let updated = false;
      all.forEach((m) => {
        if (m.conversationId === conversationId && m.senderId !== userId) {
          if (!Array.isArray(m.readBy)) {
            m.readBy = m.status === "read" ? [userId] : [];
          }
          if (!m.readBy.includes(userId)) {
            m.readBy.push(userId);
            updated = true;
          }
          if (isDirect && m.status !== "read") {
            m.status = "read";
            updated = true;
          }
        }
      });
      this._lastMarkUpdated = updated;
      if (updated) {
        this.saveAllMessages(all);
        if (typeof window !== "undefined" && window.USE_SUPABASE_BACKEND) {
          const jwt = this._getApiToken();
          const base = this._getApiBase();
          if (jwt && base) {
            fetch(`${base}/api/state/chat/read`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
              body: JSON.stringify({ conversationId })
            }).catch(() => {});
          }
        }
        this.dispatchChange(conversationId, null);
      }
    }

    getTotalUnreadCount(currentUser) {
      if (!currentUser || !currentUser.id) return 0;
      const convs = this.getConversations(currentUser);
      return convs.reduce((acc, c) => acc + (c.unreadCount || 0), 0);
    }

    addListener(cb) {
      this.listeners.add(cb);
      return () => this.listeners.delete(cb);
    }

    dispatchChange(conversationId, newMsg) {
      if (typeof CustomEvent !== "undefined" && typeof document !== "undefined" && document.dispatchEvent) {
        document.dispatchEvent(
          new CustomEvent("pharma:chat:updated", {
            detail: { conversationId, message: newMsg },
          })
        );
      }
      this.listeners.forEach((cb) => {
        try {
          cb({ conversationId, message: newMsg });
        } catch (e) {
          console.warn("[ChatService] Listener error:", e);
        }
      });
    }

  }

  // Instantiate and expose globally
  window.ChatService = new ChatServiceEngine();
  window.ChatService.formatMessageHtml = linkifyChatText;
  window.ChatService.openGroupMembers = showGroupMembersModal;
  window.ChatService.updateNavUnreadBadge = updateFloatingUnreadBadge;

  // Group members list: opened by clicking a group header (page + widget).
  function showGroupMembersModal(conv) {
    if (!conv || conv.type !== "group") return;
    closeGroupMembersModal();
    const members = window.ChatService.getGroupMembers(conv);
    const roleLabel = (role) => (typeof window.getRoleBadge === "function"
      ? window.getRoleBadge(role)
      : String(role || "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()));
    const overlay = document.createElement("div");
    overlay.id = "pharmaChatMembersOverlay";
    overlay.className = "pharma-chat-members-overlay";
    overlay.innerHTML = `
      <div class="pharma-chat-members-dialog" role="dialog" aria-modal="true" aria-label="Group members">
        <div class="pharma-chat-members-header">
          <div>
            <div class="pharma-chat-members-title">${escapeHtml(conv.name)}</div>
            <div class="pharma-chat-members-count">${members.length} members</div>
          </div>
          <button type="button" class="pharma-chat-members-close" aria-label="Close">&times;</button>
        </div>
        <div class="pharma-chat-members-list">
          ${members.map((m) => `
            <div class="pharma-chat-member-row">
              <div class="pharma-chat-avatar avatar-direct pharma-chat-member-avatar">${escapeHtml(getInitials(m.name))}</div>
              <div class="pharma-chat-member-info">
                <span class="pharma-chat-member-name">${escapeHtml(m.name)}${m.isMe ? " (You)" : ""}</span>
                <span class="pharma-chat-member-role">${escapeHtml(roleLabel(m.role))}</span>
              </div>
              ${m.isOwner ? `<span class="pharma-chat-owner-pill">Owner</span>` : ""}
            </div>`).join("") || `<div class="pharma-chat-members-empty">No members</div>`}
        </div>
      </div>`;
    overlay.addEventListener("click", (e) => { if (e.target === overlay) closeGroupMembersModal(); });
    overlay.querySelector(".pharma-chat-members-close").addEventListener("click", closeGroupMembersModal);
    document.addEventListener("keydown", onMembersModalKeydown);
    document.body.appendChild(overlay);
    overlay.querySelector(".pharma-chat-members-close").focus();
  }
  function onMembersModalKeydown(e) {
    if (e.key === "Escape") closeGroupMembersModal();
  }
  function closeGroupMembersModal() {
    const overlay = document.getElementById("pharmaChatMembersOverlay");
    if (overlay) overlay.remove();
    document.removeEventListener("keydown", onMembersModalKeydown);
  }

  // ==========================================================================
  // Global Floating Chat Widget Injector
  // Discrete, 100% self-contained enterprise floating widget
  // ==========================================================================
  let currentPopupConvId = null;
  let currentPopupTab = "all";
  let currentPopupSearchQuery = "";

  function injectFloatingChatWidget() {
    if (document.getElementById("pharmaFloatingChatContainer")) return;
    const path = window.location.pathname.toLowerCase();
    const isExcludedPage = path.includes("login.html") || path.includes("chat.html");
    if (isExcludedPage) return;

    const user = (typeof window.checkAuth === "function" ? window.checkAuth() : null);
    if (!user || !user.id) return;

    const container = document.createElement("div");
    container.id = "pharmaFloatingChatContainer";
    container.className = "pharma-chat-floating-container";
    container.innerHTML = `
      <!-- Floating Popup Window -->
      <div id="pharmaChatFloatingPopup" class="pharma-chat-popup">
        <!-- Header -->
        <div class="pharma-chat-popup-header">
          <div class="pharma-chat-header-info">
            <button type="button" id="pharmaChatPopupBackBtn" class="pharma-chat-header-btn pharma-chat-hidden" title="Back to Conversations" aria-label="Back">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
            </button>
            <div class="pharma-chat-header-avatar" id="pharmaChatPopupHeaderAvatar">
              <span id="pharmaChatPopupHeaderAvatarText">💬</span>
            </div>
            <div class="pharma-chat-header-titles">
              <div id="pharmaChatPopupTitle" class="pharma-chat-header-title">PharmaCare Team Chat</div>
              <div id="pharmaChatPopupSubtitle" class="pharma-chat-header-sub">Field & Medical Team</div>
            </div>
          </div>
          <div class="pharma-chat-header-actions">
            <a href="chat.html" class="pharma-chat-header-btn" title="Open Full Screen Chat" aria-label="Open Full Chat">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>
            </a>
            <button type="button" id="pharmaChatPopupCloseBtn" class="pharma-chat-header-btn" title="Minimize Chat" aria-label="Close">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        </div>

        <!-- VIEW 1: Conversations List & Search & Tabs -->
        <div id="pharmaChatPopupConvsView" class="pharma-chat-view">
          <!-- Filter Tabs -->
          <div class="pharma-chat-tabs-bar">
            <button type="button" class="pharma-chat-tab-btn active" data-tab="all" id="pharmaChatTabAll">
              <span>All</span>
            </button>
            <button type="button" class="pharma-chat-tab-btn" data-tab="group" id="pharmaChatTabGroups">
              <span>👥 Teams</span>
            </button>
            <button type="button" class="pharma-chat-tab-btn" data-tab="direct" id="pharmaChatTabDirect">
              <span>👤 Direct</span>
            </button>
          </div>

          <!-- Search Bar -->
          <div class="pharma-chat-search-wrap">
            <svg class="pharma-chat-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <input type="text" id="pharmaChatPopupSearch" class="pharma-chat-search-input" placeholder="Search teams & colleagues..." />
          </div>

          <!-- Conversations Items List -->
          <div id="pharmaChatPopupConvsItems" class="pharma-chat-convs-scroll-list"></div>
        </div>

        <!-- VIEW 2: Active Chat Messages Screen -->
        <div id="pharmaChatPopupMessagesView" class="pharma-chat-view pharma-chat-hidden">
          <!-- Messages List -->
          <div id="pharmaChatPopupMessagesContainer" class="pharma-chat-messages-scroll-area"></div>

          <!-- Input Bar -->
          <form id="pharmaChatPopupForm" class="pharma-chat-bottom-input-bar">
            <textarea id="pharmaChatPopupInput" class="pharma-chat-bottom-input" placeholder="Type a message... (Shift+Enter for new line)" rows="1"></textarea>
            <button type="submit" class="pharma-chat-send-btn" title="Send Message">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
            </button>
          </form>
        </div>
      </div>

      <!-- Floating Trigger Button -->
      <button type="button" id="pharmaChatFloatingBtn" class="pharma-chat-floating-btn" title="Open Team Chat" aria-label="Open Chat">
        <svg class="pharma-chat-btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
        </svg>
        <span id="pharmaChatUnreadBadge" class="pharma-chat-badge pharma-chat-hidden">0</span>
      </button>
    `;

    document.body.appendChild(container);
    bindFloatingChatEvents();
    updateFloatingUnreadBadge();
  }

  function bindFloatingChatEvents() {
    const floatBtn = document.getElementById("pharmaChatFloatingBtn");
    const popup = document.getElementById("pharmaChatFloatingPopup");
    const closeBtn = document.getElementById("pharmaChatPopupCloseBtn");
    const backBtn = document.getElementById("pharmaChatPopupBackBtn");
    const searchInput = document.getElementById("pharmaChatPopupSearch");
    const form = document.getElementById("pharmaChatPopupForm");
    const input = document.getElementById("pharmaChatPopupInput");

    // Toggle Popup Open / Close
    if (floatBtn && popup) {
      floatBtn.addEventListener("click", () => {
        const isOpen = popup.classList.contains("is-open");
        if (isOpen) {
          popup.classList.remove("is-open");
        } else {
          popup.classList.add("is-open");
          if (!currentPopupConvId) {
            showPopupConversationsList();
          } else {
            const u = typeof window.checkAuth === "function" ? window.checkAuth() : null;
            if (u && u.id) window.ChatService.markAsRead(currentPopupConvId, u.id);
            renderPopupMessages(currentPopupConvId);
          }
          updateFloatingUnreadBadge();
        }
      });
    }

    if (closeBtn && popup) {
      closeBtn.addEventListener("click", () => {
        popup.classList.remove("is-open");
      });
    }

    if (backBtn) {
      backBtn.addEventListener("click", () => {
        currentPopupConvId = null;
        showPopupConversationsList();
      });
    }

    // Clicking a group header opens its members list
    const headerTitles = popup ? popup.querySelector(".pharma-chat-header-titles") : null;
    if (headerTitles) {
      headerTitles.addEventListener("click", () => {
        if (!currentPopupConvId) return;
        const u = typeof window.checkAuth === "function" ? window.checkAuth() : null;
        if (!u) return;
        const conv = window.ChatService.getConversations(u).find((c) => c.id === currentPopupConvId);
        if (conv && conv.type === "group") showGroupMembersModal(conv);
      });
    }

    // Tabs inside floating widget
    const tabBtns = popup ? popup.querySelectorAll(".pharma-chat-tab-btn") : [];
    tabBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        tabBtns.forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        currentPopupTab = btn.getAttribute("data-tab") || "all";
        renderPopupConversationsList(currentPopupSearchQuery);
      });
    });

    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        currentPopupSearchQuery = e.target.value.trim().toLowerCase();
        renderPopupConversationsList(currentPopupSearchQuery);
      });
    }

    if (form && input) {
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
      });
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (text && currentPopupConvId) {
          try {
            window.ChatService.sendMessage(currentPopupConvId, text);
            input.value = "";
          } catch (err) {
            alert(err.message || "Failed to send message");
          }
        }
      });
    }

    // Listen for live updates
    window.ChatService.addListener(({ conversationId, message }) => {
      const popupEl = document.getElementById("pharmaChatFloatingPopup");
      const isOpen = popupEl && popupEl.classList.contains("is-open");
      if (isOpen && currentPopupConvId && (!conversationId || currentPopupConvId === conversationId)) {
        const u = typeof window.checkAuth === "function" ? window.checkAuth() : null;
        if (u && u.id && (!message || message.senderId !== u.id)) {
          window.ChatService.markAsRead(currentPopupConvId, u.id);
        }
      }
      updateFloatingUnreadBadge();
      if (currentPopupConvId && (!conversationId || currentPopupConvId === conversationId)) {
        renderPopupMessages(currentPopupConvId);
      } else {
        renderPopupConversationsList(currentPopupSearchQuery);
      }
    });
  }

  function updateFloatingUnreadBadge() {
    const user = (typeof window.checkAuth === "function" ? window.checkAuth() : null);
    if (!user) return;
    const total = window.ChatService.getTotalUnreadCount(user);
    // Nav may render before chat sync, so the badge element may not exist
    // yet: create it in every Team Chat link (top nav + sidebar) as needed.
    document.querySelectorAll('a[href="chat.html"]').forEach((link) => {
      let el = link.querySelector(".nav-pending-badge");
      if (total > 0) {
        if (!el) {
          el = document.createElement("span");
          el.className = link.classList.contains("sidebar-nav-link")
            ? "badge bg-danger rounded-pill nav-pending-badge sidebar-pending-badge ms-auto"
            : "nav-pending-badge";
          link.appendChild(el);
        }
        el.textContent = total > 99 ? "99+" : String(total);
        el.style.display = "";
      } else if (el) {
        el.remove();
      }
    });
    const badge = document.getElementById("pharmaChatUnreadBadge");
    if (!badge) return;
    if (total > 0) {
      badge.textContent = total > 99 ? "99+" : String(total);
      badge.classList.remove("pharma-chat-hidden");
    } else {
      badge.classList.add("pharma-chat-hidden");
    }
  }

  function showPopupConversationsList() {
    const convsView = document.getElementById("pharmaChatPopupConvsView");
    const msgsView = document.getElementById("pharmaChatPopupMessagesView");
    const backBtn = document.getElementById("pharmaChatPopupBackBtn");
    const title = document.getElementById("pharmaChatPopupTitle");
    const sub = document.getElementById("pharmaChatPopupSubtitle");
    const avatar = document.getElementById("pharmaChatPopupHeaderAvatarText");
    const form = document.getElementById("pharmaChatPopupForm");
    const readonlyNotice = document.getElementById("pharmaChatPopupReadonlyNotice");

    if (readonlyNotice) readonlyNotice.classList.add("pharma-chat-hidden");
    if (form) form.classList.remove("pharma-chat-hidden");

    if (convsView) convsView.classList.remove("pharma-chat-hidden");
    if (msgsView) msgsView.classList.add("pharma-chat-hidden");
    if (backBtn) backBtn.classList.add("pharma-chat-hidden");
    const headerTitlesEl = document.querySelector("#pharmaChatFloatingPopup .pharma-chat-header-titles");
    if (headerTitlesEl) { headerTitlesEl.classList.remove("pharma-chat-header-clickable"); headerTitlesEl.title = ""; }
    if (title) title.textContent = "PharmaCare Team Chat";
    if (sub) sub.textContent = "Field & Medical Team";
    if (avatar) avatar.textContent = "💬";

    renderPopupConversationsList(currentPopupSearchQuery);
  }

  function renderPopupConversationsList(query = "") {
    const listEl = document.getElementById("pharmaChatPopupConvsItems");
    if (!listEl) return;

    const user = (typeof window.checkAuth === "function" ? window.checkAuth() : null);
    if (!user) return;

    let convs = window.ChatService.getConversations(user);

    // Filter by tab
    if (currentPopupTab === "group") {
      convs = convs.filter((c) => c.type === "group");
    } else if (currentPopupTab === "direct") {
      convs = convs.filter((c) => c.type === "direct");
    }

    // Filter by search query
    const q = (query || "").toLowerCase().trim();
    if (q) {
      convs = convs.filter((c) => {
        return (c.name && c.name.toLowerCase().includes(q)) || (c.nameAr && c.nameAr.toLowerCase().includes(q)) ||
          (c.searchText && c.searchText.includes(q));
      });
    }

    if (convs.length === 0) {
      listEl.innerHTML = `
        <div style="padding: 24px; text-align: center; color: #94a3b8; font-size: 0.85rem;">
          <div style="font-size: 1.8rem; margin-bottom: 6px;">🔍</div>
          <div>No conversations match your search</div>
        </div>
      `;
      return;
    }

    listEl.innerHTML = convs
      .map((c) => {
        const hasUnread = c.unreadCount > 0;
        const lastTxt = c.lastMessage ? c.lastMessage.text : "Start a conversation...";
        const timeStr = c.lastMessage ? formatChatListTime(c.lastMessage.timestamp) : "";

        return `
          <div class="pharma-chat-conv-card ${hasUnread ? "has-unread" : ""}" data-conv-id="${escapeHtml(c.id)}">
            <div class="pharma-chat-conv-left">
              <div class="pharma-chat-avatar ${escapeHtml(c.avatarClass || "avatar-direct")}">
                ${escapeHtml(c.avatarIcon || getInitials(c.name))}
              </div>
              <div class="pharma-chat-conv-text">
                <div class="pharma-chat-conv-title-row">
                  <span class="pharma-chat-conv-name">${escapeHtml(c.name)}</span>
                  ${c.badge ? `<span class="pharma-chat-badge-pill ${escapeHtml(c.badgeClass || "badge-direct")}">${escapeHtml(c.badge)}</span>` : ""}
                </div>
                <div class="pharma-chat-conv-snippet">${escapeHtml(lastTxt)}</div>
              </div>
            </div>
            <div class="pharma-chat-conv-right">
              <span class="pharma-chat-conv-time">${timeStr}</span>
              ${hasUnread ? `<span class="pharma-chat-unread-count">${c.unreadCount}</span>` : ""}
            </div>
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll(".pharma-chat-conv-card").forEach((el) => {
      el.addEventListener("click", () => {
        const cid = el.getAttribute("data-conv-id");
        openPopupConversation(cid);
      });
    });
  }

  function openPopupConversation(conversationId) {
    currentPopupConvId = conversationId;
    const user = (typeof window.checkAuth === "function" ? window.checkAuth() : null);
    if (!user) return;

    const convs = window.ChatService.getConversations(user);
    const conv = convs.find((c) => c.id === conversationId);

    const convsView = document.getElementById("pharmaChatPopupConvsView");
    const msgsView = document.getElementById("pharmaChatPopupMessagesView");
    const backBtn = document.getElementById("pharmaChatPopupBackBtn");
    const title = document.getElementById("pharmaChatPopupTitle");
    const sub = document.getElementById("pharmaChatPopupSubtitle");
    const avatar = document.getElementById("pharmaChatPopupHeaderAvatarText");

    if (convsView) convsView.classList.add("pharma-chat-hidden");
    if (msgsView) msgsView.classList.remove("pharma-chat-hidden");
    if (backBtn) backBtn.classList.remove("pharma-chat-hidden");

    const headerTitlesEl = document.querySelector("#pharmaChatFloatingPopup .pharma-chat-header-titles");
    if (headerTitlesEl) {
      const isGroup = Boolean(conv && conv.type === "group");
      headerTitlesEl.classList.toggle("pharma-chat-header-clickable", isGroup);
      headerTitlesEl.title = isGroup ? "View members" : "";
    }
    if (conv) {
      if (title) title.textContent = conv.name;
      if (sub) sub.textContent = conv.type === "group" ? `${(conv.participantIds || []).length} members` : (conv.badge || "Direct Message");
      if (avatar) avatar.textContent = conv.avatarIcon || getInitials(conv.name);
    }

    // Handle canPost permission: hide form and show readonly notice if false
    const form = document.getElementById("pharmaChatPopupForm");
    let readonlyNotice = document.getElementById("pharmaChatPopupReadonlyNotice");
    if (!readonlyNotice && form && form.parentNode) {
      readonlyNotice = document.createElement("div");
      readonlyNotice.id = "pharmaChatPopupReadonlyNotice";
      readonlyNotice.className = "pharma-chat-readonly-banner pharma-chat-hidden";
      readonlyNotice.innerHTML = `<span>🔒 Only administrators can post in this channel</span>`;
      form.parentNode.insertBefore(readonlyNotice, form);
    }

    if (conv && conv.canPost === false) {
      if (form) form.classList.add("pharma-chat-hidden");
      if (readonlyNotice) readonlyNotice.classList.remove("pharma-chat-hidden");
    } else {
      if (form) form.classList.remove("pharma-chat-hidden");
      if (readonlyNotice) readonlyNotice.classList.add("pharma-chat-hidden");
    }

    window.ChatService.markAsRead(conversationId, user.id);
    updateFloatingUnreadBadge();
    renderPopupMessages(conversationId);
  }

  function renderPopupMessages(conversationId) {
    const container = document.getElementById("pharmaChatPopupMessagesContainer");
    if (!container) return;

    const user = (typeof window.checkAuth === "function" ? window.checkAuth() : null);
    if (!user) return;

    const messages = window.ChatService.getMessages(conversationId);

    if (messages.length === 0) {
      container.innerHTML = `
        <div style="margin: auto; text-align: center; color: #94a3b8; font-size: 0.85rem; padding: 20px;">
          <div style="font-size: 2rem; margin-bottom: 8px;">👋</div>
          <div>No messages here yet</div>
          <div style="font-size: 0.78rem; margin-top: 4px;">Send a message to start the conversation</div>
        </div>
      `;
      return;
    }

    const nearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 120;
    const prevScrollTop = container.scrollTop;
    const prevScrollHeight = container.scrollHeight;
    container.innerHTML = messages
      .map((m) => {
        const isMe = m.senderId === user.id;
        const timeStr = formatChatTime(m.timestamp);
        return `
          <div class="pharma-chat-bubble-row ${isMe ? "outgoing" : "incoming"}">
            <div class="pharma-chat-bubble ${isMe ? "outgoing" : "incoming"}">
              ${!isMe ? `<div class="pharma-chat-sender-name">${escapeHtml(m.senderName)}</div>` : ""}
              <div class="pharma-chat-bubble-text">${linkifyChatText(m.text)}</div>
              ${renderWidgetSharedCard(m)}
              <div class="pharma-chat-bubble-meta">
                <span>${timeStr}</span>
                ${isMe ? `<span class="pharma-chat-checkmarks ${m.status === "read" ? "read" : (m.status === "failed" ? "text-danger" : "")}"${m.status === "failed" ? ' title="Failed to send"' : ""}>${m.status === "read" ? "✓✓" : (m.status === "failed" ? "!" : "✓")}</span>` : ""}
                ${isMe && m.status === "failed" ? `<button type="button" class="pharma-chat-retry-btn" data-retry-id="${escapeHtml(m.id)}" title="Retry sending">Retry</button>` : ""}
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    container.querySelectorAll("[data-retry-id]").forEach((btn) => {
      btn.addEventListener("click", () => window.ChatService.retryMessage(btn.getAttribute("data-retry-id")));
    });
    if (nearBottom || prevScrollHeight === 0) {
      container.scrollTop = container.scrollHeight;
    } else {
      container.scrollTop = prevScrollTop + (container.scrollHeight - prevScrollHeight);
    }
    if (!container.dataset.olderBound) {
      container.dataset.olderBound = "true";
      container.addEventListener("scroll", () => {
        if (container.scrollTop < 40 && currentPopupConvId) {
          window.ChatService.loadOlderMessages(currentPopupConvId);
        }
      });
    }
  }

  function renderWidgetSharedCard(m) {
    if (!m || !m.sharedCard) return "";
    return `
      <div style="margin-top:6px; padding:6px 8px; border-radius:6px; background: rgba(0,0,0,0.05); border: 1px solid rgba(0,0,0,0.08); font-size: 0.78rem; display: flex; align-items: center; gap: 6px;">
        <span style="font-size: 1rem;">🩺</span>
        <div style="overflow: hidden; text-align: left;">
          <div style="font-weight: 600; text-overflow: ellipsis; white-space: nowrap; overflow: hidden;">${escapeHtml(m.sharedCard.title)}</div>
          <div style="font-size: 0.7rem; opacity: 0.8; text-overflow: ellipsis; white-space: nowrap; overflow: hidden;">${escapeHtml(m.sharedCard.subtitle || "")}</div>
        </div>
      </div>
    `;
  }

  // Utilities
  function formatChatListTime(isoStr) {
    if (!isoStr) return "";
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return "";
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
    if (sameDay) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
    return d.toLocaleDateString([], { month: "short", day: "numeric" });
  }

  function formatChatTime(isoStr) {
    if (!isoStr) return "";
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function getInitials(name) {
    if (!name) return "P";
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return name.slice(0, 2).toUpperCase();
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Auto-boot floating widget after DOM loads
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      setTimeout(injectFloatingChatWidget, 300);
    });
  } else {
    setTimeout(injectFloatingChatWidget, 300);
  }
})();
