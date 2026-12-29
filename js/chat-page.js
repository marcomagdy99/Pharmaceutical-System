/**
 * @file chat-page.js
 * @description Full-page Chat Application Controller for chat.html
 */

(function () {
  "use strict";

  let currentUser = null;
  let activeConversationId = null;
  let currentTab = "all";
  let searchQuery = "";

  document.addEventListener("DOMContentLoaded", () => {
    initChatPage();
  });

  function initChatPage() {
    currentUser = (typeof window.checkAuth === "function" ? window.checkAuth() : null);
    if (!currentUser || !currentUser.id) {
      if (typeof window.requireAuth === "function") {
        window.requireAuth();
      }
      return;
    }

    if (!window.ChatService) {
      showEmptyState();
      return;
    }

    // Role badge
    const roleBadge = document.getElementById("chatUserRoleBadge");
    if (roleBadge) {
      const role = typeof window.normalizeRole === "function" ? window.normalizeRole(currentUser.role) : (currentUser.role || "medical_rep");
      roleBadge.textContent = `${currentUser.name} (${String(role).toUpperCase().replace(/_/g, " ")})`;
    }

    bindEvents();
    renderConversations();

    // Auto-select first conversation
    const convs = window.ChatService.getConversations(currentUser);
    if (convs.length > 0) {
      selectConversation(convs[0].id);
    } else {
      showEmptyState();
    }

    // Listen for live updates
    window.ChatService.addListener(({ conversationId, message }) => {
      if (
        activeConversationId &&
        (!conversationId || activeConversationId === conversationId) &&
        (!message || message.senderId !== currentUser.id) &&
        (typeof document === "undefined" || !document.hidden)
      ) {
        window.ChatService.markAsRead(activeConversationId, currentUser.id);
      }
      renderConversations();
      if (activeConversationId && (!conversationId || activeConversationId === conversationId)) {
        renderMessages(activeConversationId);
      }
    });

    // Mark active conversation read when user returns to this tab
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && activeConversationId && currentUser && window.ChatService) {
        window.ChatService.markAsRead(activeConversationId, currentUser.id);
      }
    });

    // Refresh conversation list after cloud master data sync
    let _chatSyncTimer = null;
    document.addEventListener("pharma:storage:synced", (e) => {
      if (e && e.detail && e.detail.key && e.detail.key !== "pharma_master_data") return;
      clearTimeout(_chatSyncTimer);
      _chatSyncTimer = setTimeout(() => {
        renderConversations();
        if (!activeConversationId) {
          const syncedConvs = window.ChatService.getConversations(currentUser);
          if (syncedConvs.length > 0) selectConversation(syncedConvs[0].id);
        }
      }, 120);
    });
  }

  function bindEvents() {
    // Search
    const searchInput = document.getElementById("chatSearchInput");
    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        searchQuery = e.target.value.trim().toLowerCase();
        renderConversations();
      });
    }

    // Tabs: All, Direct, Groups
    const tabButtons = [
      document.getElementById("chatTabAll"),
      document.getElementById("chatTabDirect"),
      document.getElementById("chatTabGroups"),
    ];

    tabButtons.forEach((btn) => {
      if (!btn) return;
      btn.addEventListener("click", () => {
        tabButtons.forEach((b) => b && b.classList.remove("active"));
        btn.classList.add("active");
        currentTab = btn.getAttribute("data-tab") || "all";
        renderConversations();
      });
    });

    // Form submit
    const form = document.getElementById("chatFullMessageForm");
    const input = document.getElementById("chatFullTextInput");
    if (form && input) {
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
      });
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (text && activeConversationId) {
          try {
            window.ChatService.sendMessage(activeConversationId, text);
            input.value = "";
            renderMessages(activeConversationId);
          } catch (err) {
            if (typeof window.showToast === "function") window.showToast(err.message || "Failed to send message", "error");
            else alert(err.message || "Failed to send message");
          }
        }
      });
    }

    // Mobile Back to contacts button
    const backBtn = document.getElementById("chatBackToContactsBtn");
    if (backBtn) {
      backBtn.addEventListener("click", () => {
        const sidebar = document.getElementById("chatSidebarPane");
        const main = document.getElementById("chatMainPane");
        if (sidebar) sidebar.classList.remove("mobile-hidden");
        if (main) main.classList.add("mobile-hidden");
      });
    }

    // Clicking a group header opens its members list
    const headerInfo = document.getElementById("chatActiveHeaderInfo");
    if (headerInfo) {
      headerInfo.addEventListener("click", () => {
        if (!activeConversationId) return;
        const conv = window.ChatService.getConversations(currentUser).find((c) => c.id === activeConversationId);
        if (conv && conv.type === "group") window.ChatService.openGroupMembers(conv);
      });
    }

    const renameBtn = document.getElementById("chatRenameGroupBtn");
    if (renameBtn) {
      renameBtn.addEventListener("click", async () => {
        if (!activeConversationId) return;
        const conv = window.ChatService.getConversations(currentUser).find((c) => c.id === activeConversationId);
        if (!conv || !conv.isOwner) return;
        const name = prompt("Group name:", conv.name);
        if (name === null || !name.trim() || name.trim() === conv.name) return;
        try {
          await window.ChatService.renameConversation(activeConversationId, name.trim());
          selectConversation(activeConversationId);
        } catch (err) {
          notifyChat(err.message || "Failed to rename group", "error");
        }
      });
    }

    // Load older messages on scroll to top
    const area = document.getElementById("chatFullMessagesArea");
    if (area) {
      area.addEventListener("scroll", () => {
        if (area.scrollTop < 40 && activeConversationId) {
          window.ChatService.loadOlderMessages(activeConversationId);
        }
      });
    }

    // Quick Share Doctor Card button
    const shareBtn = document.getElementById("chatQuickShareDoctorBtn");
    if (shareBtn) {
      shareBtn.addEventListener("click", () => {
        promptShareDoctorCard();
      });
    }
  }

  function renderConversations() {
    const listEl = document.getElementById("chatConversationsList");
    if (!listEl || !currentUser) return;

    let convs = window.ChatService.getConversations(currentUser);

    // Filter by Tab
    if (currentTab === "direct") {
      convs = convs.filter((c) => c.type === "direct");
    } else if (currentTab === "group") {
      convs = convs.filter((c) => c.type === "group");
    }

    // Filter by Search Query
    if (searchQuery) {
      convs = convs.filter((c) => {
        const n = (c.name || "").toLowerCase();
        const na = (c.nameAr || "").toLowerCase();
        return n.includes(searchQuery) || na.includes(searchQuery) ||
          (c.searchText && c.searchText.includes(searchQuery));
      });
    }

    if (convs.length === 0) {
      listEl.innerHTML = `
        <div class="p-4 text-center text-muted small">
          <svg style="width:32px;height:32px;opacity:0.5;margin-bottom:8px;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
          <div>No conversations match your search</div>
        </div>
      `;
      return;
    }

    listEl.innerHTML = convs
      .map((c) => {
        const isActive = c.id === activeConversationId;
        const hasUnread = c.unreadCount > 0;
        const lastTxt = c.lastMessage ? c.lastMessage.text : "Start a conversation...";
        const timeStr = c.lastMessage ? formatListTime(c.lastMessage.timestamp) : "";

        return `
          <div class="pharma-chat-conv-card ${isActive ? "active-chat" : ""} ${hasUnread ? "has-unread" : ""}" data-conv-id="${escapeHtml(c.id)}" style="${isActive ? "border-color: #0d6efd; background: var(--surface-hover, #f1f5f9);" : ""}">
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
        selectConversation(cid);
      });
    });
  }

  function selectConversation(conversationId) {
    activeConversationId = conversationId;
    if (window.ChatService) window.ChatService.activeConversationId = conversationId;

    const convs = window.ChatService.getConversations(currentUser);
    const conv = convs.find((c) => c.id === conversationId);
    if (!conv) {
      showEmptyState();
      return;
    }

    // Hide empty state, show active content
    const emptyState = document.getElementById("chatEmptyState");
    const activeContent = document.getElementById("chatActiveContent");
    if (emptyState) emptyState.classList.add("d-none");
    if (activeContent) activeContent.classList.remove("d-none");

    // Mobile viewport handling
    const sidebar = document.getElementById("chatSidebarPane");
    const main = document.getElementById("chatMainPane");
    if (sidebar) sidebar.classList.add("mobile-hidden");
    if (main) main.classList.remove("mobile-hidden");

    // Update Header
    const nameEl = document.getElementById("chatActiveName");
    const badgeEl = document.getElementById("chatActiveBadge");
    const avatarEl = document.getElementById("chatActiveAvatar");
    const subEl = document.getElementById("chatActiveSub");

    if (nameEl) nameEl.textContent = conv.name;
    if (badgeEl) badgeEl.textContent = conv.badge || (conv.type === "group" ? "Team Group" : "Direct");
    if (avatarEl) {
      avatarEl.textContent = getInitials(conv.name);
      avatarEl.className = `pharma-chat-avatar-circle ${conv.type === "group" ? "bg-info text-white" : "bg-primary text-white"}`;
    }
    if (subEl) {
      const memberCount = Array.isArray(conv.participantIds) ? conv.participantIds.length : 0;
      subEl.textContent = conv.type === "group" ? `${memberCount} members` : "";
    }

    const headerInfo = document.getElementById("chatActiveHeaderInfo");
    if (headerInfo) {
      headerInfo.classList.toggle("pharma-chat-header-clickable", conv.type === "group");
      headerInfo.title = conv.type === "group" ? "View members" : "";
    }

    const renameBtn = document.getElementById("chatRenameGroupBtn");
    if (renameBtn) renameBtn.classList.toggle("d-none", !conv.isOwner);

    // Handle canPost: hide message form & action buttons, show readonly banner if false
    const msgForm = document.getElementById("chatFullMessageForm");
    const shareBtn = document.getElementById("chatQuickShareDoctorBtn");
    let fullReadonlyNotice = document.getElementById("chatFullReadonlyNotice");
    if (!fullReadonlyNotice && msgForm && msgForm.parentNode) {
      fullReadonlyNotice = document.createElement("div");
      fullReadonlyNotice.id = "chatFullReadonlyNotice";
      fullReadonlyNotice.className = "pharma-chat-readonly-banner d-none";
      fullReadonlyNotice.innerHTML = `<span>🔒 Only administrators can post in this channel</span>`;
      msgForm.parentNode.insertBefore(fullReadonlyNotice, msgForm);
    }

    if (conv.canPost === false) {
      if (msgForm) msgForm.classList.add("d-none");
      if (fullReadonlyNotice) fullReadonlyNotice.classList.remove("d-none");
      if (shareBtn) shareBtn.classList.add("d-none");
    } else {
      if (msgForm) msgForm.classList.remove("d-none");
      if (fullReadonlyNotice) fullReadonlyNotice.classList.add("d-none");
      if (shareBtn) shareBtn.classList.remove("d-none");
    }

    // Mark as read (ChatService dispatches change if unread messages were updated)
    window.ChatService.markAsRead(conversationId, currentUser.id);
    if (!window.ChatService._lastMarkUpdated) {
      renderConversations();
      renderMessages(conversationId);
    }

    // Focus input
    const input = document.getElementById("chatFullTextInput");
    if (input && conv.canPost !== false) input.focus();
  }

  function renderMessages(conversationId) {
    const area = document.getElementById("chatFullMessagesArea");
    if (!area || !currentUser) return;

    const messages = window.ChatService.getMessages(conversationId);

    if (messages.length === 0) {
      area.innerHTML = `
        <div class="d-flex flex-column align-items-center justify-content-center h-100 text-center text-muted">
          <div class="p-3 bg-primary-subtle text-primary rounded-circle mb-2">
            <svg style="width:32px;height:32px;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
            </svg>
          </div>
          <h6 class="fw-bold">No messages here yet</h6>
          <p class="small text-muted" style="max-width:300px;">Send a message to kick off the team discussion.</p>
        </div>
      `;
      return;
    }

    const nearBottom = area.scrollHeight - area.scrollTop - area.clientHeight < 120;
    const prevScrollTop = area.scrollTop;
    const prevScrollHeight = area.scrollHeight;
    // Group messages by Date
    let lastDate = "";
    let html = "";

    messages.forEach((m) => {
      const parsedDate = m.timestamp ? new Date(m.timestamp) : null;
      const msgDate = parsedDate && !isNaN(parsedDate.getTime())
        ? parsedDate.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })
        : "";
      if (msgDate && msgDate !== lastDate) {
        lastDate = msgDate;
        html += `
          <div class="pharma-chat-date-separator">
            <span>${escapeHtml(msgDate)}</span>
          </div>
        `;
      }

      const isMe = m.senderId === currentUser.id;
      const timeStr = formatTime(m.timestamp);
      const roleLabel = String(m.senderRole || "Rep").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

      html += `
        <div class="d-flex mb-2 ${isMe ? "justify-content-end" : "justify-content-start"}">
          <div class="pharma-chat-bubble ${isMe ? "outgoing" : "incoming"}">
            ${!isMe ? `<div class="pharma-chat-sender-name">${escapeHtml(m.senderName)} <span class="text-muted fw-normal" style="font-size:0.68rem;">(${escapeHtml(roleLabel)})</span></div>` : ""}
            <div class="pharma-chat-text">${window.ChatService.formatMessageHtml(m.text)}</div>
            ${renderCardOrAttachment(m)}
            <div class="pharma-chat-time d-flex align-items-center justify-content-end gap-1">
              <span>${timeStr}</span>
              ${isMe ? `<span class="pharma-chat-checkmarks ${m.status === "read" ? "read" : (m.status === "failed" ? "text-danger" : "")}"${m.status === "failed" ? ` title="Failed to send"` : ""}>${m.status === "read" ? "✓✓" : (m.status === "failed" ? "!" : "✓")}</span>` : ""}
              ${isMe && m.status === "failed" ? `<button type="button" class="pharma-chat-retry-btn" data-retry-id="${escapeHtml(m.id)}" title="Retry sending">Retry</button>` : ""}
            </div>
          </div>
        </div>
      `;
    });

    area.innerHTML = html;
    area.querySelectorAll("[data-retry-id]").forEach((btn) => {
      btn.addEventListener("click", () => window.ChatService.retryMessage(btn.getAttribute("data-retry-id")));
    });
    if (nearBottom || prevScrollHeight === 0) {
      area.scrollTop = area.scrollHeight;
    } else {
      area.scrollTop = prevScrollTop + (area.scrollHeight - prevScrollHeight);
    }
  }

  function renderCardOrAttachment(m) {
    if (m.sharedCard) {
      return `
        <div class="p-2 mt-2 border rounded bg-surface text-dark small d-flex align-items-center gap-2">
          <div class="p-2 bg-primary-subtle text-primary rounded">🩺</div>
          <div>
            <strong>${escapeHtml(m.sharedCard.title)}</strong>
            <div class="text-muted small">${escapeHtml(m.sharedCard.subtitle || "")}</div>
          </div>
        </div>
      `;
    }
    return "";
  }

  function getScopedDoctorsForUser(user) {
    if (typeof window.getScopedDoctors === "function") {
      try {
        const scoped = window.getScopedDoctors(false);
        if (Array.isArray(scoped)) return scoped;
      } catch (e) {}
    }

    const allDoctors = (window.store && window.store.doctors ? window.store.doctors.getAll() : (window.MASTER_DATA && window.MASTER_DATA.doctors) || []);
    if (!user || !user.id) return [];

    const role = window.normalizeRole ? window.normalizeRole(user.role) : (user.role || "").toLowerCase();
    const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
    const allUsers = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []);

    // Full access roles (Admin / HR only)
    if (["admin", "hr"].includes(role)) {
      return allDoctors;
    }

    // General Manager / Business Unit: strictly doctors belonging to subordinates under them
    if (role === "general_manager" || role === "gm" || role === "business_unit" || role === "bu") {
      const subs = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(user.id) : [];
      const subIds = subs.map((u) => u.id);
      const isBu = role === "business_unit" || role === "bu";
      const subAreaIds = allAreas.filter((a) => (a.repId && subIds.includes(a.repId)) || (a.dmId && subIds.includes(a.dmId)) || (a.lmId && subIds.includes(a.lmId)) || (isBu && a.buId === user.id)).map((a) => a.id);
      return allDoctors.filter((d) => (d.repId && subIds.includes(d.repId)) || (d.areaId && subAreaIds.includes(d.areaId)));
    }

    // Medical Rep: only assigned doctors or doctors in user's assigned areas
    if (role === "medical_rep" || role === "rep") {
      const myAreaIds = allAreas.filter((a) => a.repId === user.id).map((a) => a.id);
      return allDoctors.filter((d) => d.repId === user.id || (d.areaId && myAreaIds.includes(d.areaId)));
    }

    // District Manager (DM): doctors of reps under this DM or areas in this DM's territory
    if (role === "district_manager" || role === "dm") {
      const subReps = allUsers.filter((u) => u.managerId === user.id || u.dmId === user.id);
      const subRepIds = subReps.map((u) => u.id);
      const dmAreaIds = allAreas.filter((a) => a.dmId === user.id || (a.repId && subRepIds.includes(a.repId))).map((a) => a.id);
      return allDoctors.filter((d) => (d.repId && subRepIds.includes(d.repId)) || (d.areaId && dmAreaIds.includes(d.areaId)));
    }

    // Line Manager (LM): scope to LM's reporting subtree (avoids cross-LM leaks on multi-LM lines)
    if (role === "line_manager" || role === "lm") {
      const subs = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(user.id) : [];
      if (subs.length > 0) {
        const subIds = subs.map((u) => u.id);
        const subAreaIds = allAreas.filter((a) => a.lmId === user.id || (a.dmId && subIds.includes(a.dmId)) || (a.repId && subIds.includes(a.repId))).map((a) => a.id);
        return allDoctors.filter((d) => (d.repId && subIds.includes(d.repId)) || (d.areaId && subAreaIds.includes(d.areaId)));
      }
      let myLineIds = typeof window.getUserLines === "function" ? (window.getUserLines(user.id) || []).map((l) => l.id) : [];
      if (myLineIds.length === 0) myLineIds = Array.isArray(user.lineIds) && user.lineIds.length > 0 ? user.lineIds : (user.lineId ? [user.lineId] : []);
      const lineAreaIds = allAreas.filter((a) => a.lineId && myLineIds.includes(a.lineId)).map((a) => a.id);
      return allDoctors.filter((d) => (d.lineId && myLineIds.includes(d.lineId)) || (d.areaId && lineAreaIds.includes(d.areaId)));
    }

    // Product Manager (PM): doctors belonging to PM's assigned product lines
    if (role === "product_manager" || role === "pm") {
      let myLineIds = typeof window.getUserLines === "function" ? (window.getUserLines(user.id) || []).map((l) => l.id) : [];
      if (myLineIds.length === 0) myLineIds = Array.isArray(user.lineIds) && user.lineIds.length > 0 ? user.lineIds : (user.lineId ? [user.lineId] : []);
      if (myLineIds.length === 0) return [];
      const lineAreaIds = allAreas.filter((a) => a.lineId && myLineIds.includes(a.lineId)).map((a) => a.id);
      return allDoctors.filter((d) => (d.lineId && myLineIds.includes(d.lineId)) || (d.areaId && lineAreaIds.includes(d.areaId)));
    }

    // Default fallback: return assigned doctors
    return allDoctors.filter((d) => d.repId === user.id);
  }

  function notifyChat(msg, type = "warning") {
    if (typeof window.showToast === "function") window.showToast(msg, type);
    else alert(msg);
  }

  function promptShareDoctorCard() {
    if (!activeConversationId || !window.ChatService) return;
    const conv = window.ChatService.getConversations(currentUser).find((c) => c.id === activeConversationId);
    if (!conv || conv.canPost === false) {
      notifyChat("You do not have permission to post in this channel.", "warning");
      return;
    }

    const docs = getScopedDoctorsForUser(currentUser);

    if (!docs || docs.length === 0) {
      notifyChat("No accessible doctors available in your territory to share.", "warning");
      return;
    }

    let filteredDocs = docs;
    if (docs.length > 15) {
      const q = prompt(`You have ${docs.length} doctors. Enter part of doctor name to filter (or leave empty to show first 25):`, "");
      if (q === null) return;
      const qt = q.trim().toLowerCase();
      if (qt) {
        filteredDocs = docs.filter((d) => String(d.name || "").toLowerCase().includes(qt) || String(d.specialty || "").toLowerCase().includes(qt));
        if (filteredDocs.length === 0) {
          notifyChat("No matching doctors found.", "info");
          return;
        }
      }
    }
    const maxItems = Math.min(25, filteredDocs.length);
    const docNames = filteredDocs.slice(0, maxItems).map((d, i) => `${i + 1}. ${d.name} (${d.specialty || "Doctor"})`).join("\n");
    const pick = prompt(`Select a doctor to share in this chat:\n\n${docNames}\n\nEnter number (1-${maxItems}):`);
    const num = parseInt(pick, 10);
    if (!isNaN(num) && num >= 1 && num <= maxItems) {
      const selectedDoc = filteredDocs[num - 1];
      try {
        window.ChatService.sendMessage(activeConversationId, `Shared doctor contact card: ${selectedDoc.name}`, {
          sharedCard: {
            type: "doctor",
            id: selectedDoc.id,
            title: selectedDoc.name,
            subtitle: `${selectedDoc.specialty || "Specialist"} - ${selectedDoc.clinicAddress || selectedDoc.area || "Clinic"}`
          }
        });
      } catch (err) {
        notifyChat(err.message || "Failed to share doctor card", "error");
      }
    }
  }

  function showEmptyState() {
    const emptyState = document.getElementById("chatEmptyState");
    const activeContent = document.getElementById("chatActiveContent");
    const shareBtn = document.getElementById("chatQuickShareDoctorBtn");
    if (emptyState) emptyState.classList.remove("d-none");
    if (activeContent) activeContent.classList.add("d-none");
    if (shareBtn) shareBtn.classList.add("d-none");
  }

  function formatListTime(isoStr) {
    if (!isoStr) return "";
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return "";
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return formatTime(isoStr);
    const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
    return d.toLocaleDateString([], { month: "short", day: "numeric" });
  }

  function formatTime(isoStr) {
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
})();
