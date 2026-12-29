/**
 * @file activities-decisions.js
 * @description Hierarchical Workflow Decision Engine: Approvals, Rejections, Disbursements & Live Notifications
 */

(function (window) {
  "use strict";

  const Core = window.ActivitiesCore;
  if (!Core) return;

  const getRole = (u) => (Core.getNormalizedRole ? Core.getNormalizedRole(u) : String((u && u.role) || "").toLowerCase().trim());

  function openDecisionModal(type, requestId, decision) {
    Core._state.pendingDecision = { type, requestId, decision };
    const modal = document.getElementById("decisionModal");
    const titleEl = document.getElementById("decisionModalTitle");
    const msgEl = document.getElementById("decisionModalMessage");
    const commentInp = document.getElementById("decisionCommentInput");
    const confirmBtn = document.getElementById("decisionConfirmBtn");

    if (!modal || !titleEl || !msgEl || !confirmBtn) return;
    confirmBtn.onclick = executeDecisionConfirm;
    const dismissBtn = typeof modal.querySelector === "function" ? modal.querySelector(".app-modal-footer .btn-secondary") : null;
    if (dismissBtn) dismissBtn.textContent = "Cancel";
    const commentLbl = document.getElementById("decisionCommentLabel");
    if (commentInp) commentInp.value = "";
    if (commentLbl) commentLbl.style.display = type === "activity" ? "none" : "block";
    if (commentInp) commentInp.style.display = type === "activity" ? "none" : "block";

    let item = null;
    let requesterName = "";
    let amount = "";

    if (type === "expense") {
      item = Core.StoreAdapter.getExpenses().find((e) => String(e.id) === String(requestId));
      if (!item) { Core._state.pendingDecision = null; return; }
      requesterName = Core.getUserDisplayName(item.requesterId);
      amount = Number(item.amount || 0).toLocaleString("en-US");
    } else if (type === "service") {
      item = Core.StoreAdapter.getServices().find((s) => String(s.id) === String(requestId));
      if (!item) { Core._state.pendingDecision = null; return; }
      requesterName = Core.getUserDisplayName(item.requesterId);
      amount = Number(item.cost || 0).toLocaleString("en-US");
    } else if (type === "location") {
      const reqs = (window.store && window.store.accountLocationRequests && typeof window.store.accountLocationRequests.getAll === "function")
        ? window.store.accountLocationRequests.getAll() : [];
      item = reqs.find((r) => String(r.id) === String(requestId));
      if (!item) { Core._state.pendingDecision = null; return; }
      requesterName = item.repName || item.requesterName || Core.getUserDisplayName(item.userId || item.repId || item.requesterId);
    } else if (type === "activity") {
      titleEl.textContent = Core.t("confirmDeleteTitle") || "Confirm Deletion";
      msgEl.textContent = Core.t("confirmDeleteActivity") || "Are you sure you want to delete this activity?";
      confirmBtn.className = "btn btn-danger";
      confirmBtn.textContent = Core.t("btnDelete") || "Delete";
      modal.style.display = "flex";
      modal.classList.add("active");
      return;
    }

    if (!item) { Core._state.pendingDecision = null; return; }

    // If shared service, clarify the manager's line share if applicable
    if (type === "service" && item.isShared && Array.isArray(item.shares)) {
      const user = Core._state.currentUser || Core.getAuthUser();
      if (user) {
        const rawRole = (user.role || "").toLowerCase().trim();
        const normRole = typeof window.normalizeRole === "function" ? window.normalizeRole(rawRole) : rawRole;
        const isUserDM = normRole === Core.ROLES.DM || normRole === "dm" || normRole === "district_manager";
        const isUserLM = normRole === Core.ROLES.LM || normRole === "lm" || normRole === "line_manager";
        const isUserBU = normRole === Core.ROLES.BU || normRole === "bu" || normRole === "business_unit";
        const isUserPM = normRole === Core.ROLES.PM || normRole === "pm" || normRole === "product_manager";
        const userLines = (isUserBU || isUserPM)
          ? (Core.getUserAssignedLines ? Core.getUserAssignedLines(user).map((l) => l.id) : (Array.isArray(user.lineIds) && user.lineIds.length > 0 ? user.lineIds : (user.lineId ? [user.lineId] : [])))
          : [];
        const isSelfRequester = item.requesterId === user.id;
        const myShares = item.shares.filter(
          (sh) =>
            (isUserDM && !isSelfRequester && sh.dmId === user.id && sh.status === Core.REQUEST_STATUS.PENDING_DM) ||
            (isUserLM && sh.lmId === user.id && sh.status === Core.REQUEST_STATUS.PENDING_LM && sh.repId !== user.id && (!isSelfRequester || Boolean(sh.dmId && sh.dmId !== user.id))) ||
            (isUserBU && userLines.includes(sh.lineId) && sh.status === Core.REQUEST_STATUS.PENDING_BU && sh.repId !== user.id && (!isSelfRequester || Boolean(sh.lmId || sh.dmId))) ||
            (isUserPM && !isSelfRequester && userLines.includes(sh.lineId) && sh.status === Core.REQUEST_STATUS.PENDING_PM && sh.repId !== user.id)
        );
        if (myShares.length > 0) {
          const round2 = (v) => (Core.roundCurrency ? Core.roundCurrency(v) : Math.round((Number(v) || 0) * 100) / 100);
          const myTotal = round2(myShares.reduce((sum, sh) => sum + (Core.getShareCost ? Core.getShareCost(item, sh) : Number(sh.shareAmount || 0)), 0));
          const myPct = round2(myShares.reduce((sum, sh) => sum + Number(sh.sharePercent || 0), 0));
          if (myTotal < Number(item.cost || 0)) {
            amount += ` (${Core.t("yourShare") || "Your Share"}: ${myPct}% - ${myTotal.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${Core.t("currency") || "EGP"})`;
          }
        }
      }
    }

    if (type === "location") {
      const locTarget = item.targetName || item.accountName || "";
      if (decision === "approve") {
        titleEl.textContent = Core.t("confirmApprovalTitle") || "Confirm Approval";
        msgEl.textContent = `Are you sure you want to approve the GPS coordinates request submitted by ${requesterName} for "${locTarget}"?`;
        confirmBtn.className = "btn btn-primary";
        confirmBtn.textContent = Core.t("btnApprove") || "Approve";
      } else {
        titleEl.textContent = Core.t("confirmRejectionTitle") || "Confirm Rejection";
        msgEl.textContent = `Are you sure you want to reject the GPS coordinates request submitted by ${requesterName} for "${locTarget}"?`;
        confirmBtn.className = "btn btn-danger";
        confirmBtn.textContent = Core.t("btnReject") || "Reject";
      }
    } else if (decision === "approve") {
      titleEl.textContent = Core.t("confirmApprovalTitle") || "Confirm Approval";
      msgEl.textContent = (Core.t("confirmApproveMsg") || "Are you sure you want to approve this request for {amount} from {name}?")
        .replace("{amount}", amount)
        .replace("{name}", requesterName);
      confirmBtn.className = "btn btn-primary";
      confirmBtn.textContent = Core.t("btnApprove") || "Approve";
    } else if (decision === "reject") {
      titleEl.textContent = Core.t("confirmRejectionTitle") || "Confirm Rejection";
      msgEl.textContent = (Core.t("confirmRejectMsg") || "Are you sure you want to reject this request submitted by {name}?")
        .replace("{name}", requesterName);
      confirmBtn.className = "btn btn-danger";
      confirmBtn.textContent = Core.t("btnReject") || "Reject";
    } else if (decision === "cancel") {
      titleEl.textContent = Core.t("confirmCancelTitle") || "Confirm Cancellation";
      msgEl.textContent = Core.t("confirmCancelMsg") || "Are you sure you want to cancel this request?";
      confirmBtn.className = "btn btn-danger";
      confirmBtn.textContent = "Cancel Request";
      if (dismissBtn) dismissBtn.textContent = "Keep Request";
    } else if (decision === "disburse") {
      titleEl.textContent = Core.t("confirmDisbursementTitle") || "Confirm Disbursement";
      msgEl.textContent = (Core.t("confirmDisburseMsg") || "Are you sure you want to disburse {amount} to employee {name}?")
        .replace("{amount}", amount)
        .replace("{name}", requesterName);
      confirmBtn.className = "btn btn-success";
      confirmBtn.textContent = Core.t("btnDisburse") || "Disburse";
    }

    modal.style.display = "flex";
    modal.classList.add("active");
  }

  function closeDecisionModal() {
    const modal = document.getElementById("decisionModal");
    if (modal) {
      modal.style.display = "none";
      modal.classList.remove("active");
    }
    const commentInp = document.getElementById("decisionCommentInput");
    const commentLbl = document.getElementById("decisionCommentLabel");
    if (commentLbl) commentLbl.style.display = "block";
    if (commentInp) commentInp.style.display = "block";
    const confirmBtn = document.getElementById("decisionConfirmBtn");
    if (confirmBtn) confirmBtn.onclick = executeDecisionConfirm;
    Core._state.pendingDecision = null;
  }

  function executeDecisionConfirm() {
    if (!Core._state.pendingDecision) return;
    const confirmBtn = document.getElementById("decisionConfirmBtn");
    if (confirmBtn && confirmBtn.disabled) return;
    if (confirmBtn) confirmBtn.disabled = true;
    try {
      executeDecisionConfirmInner();
    } finally {
      if (confirmBtn) confirmBtn.disabled = false;
    }
  }

  function executeDecisionConfirmInner() {
    if (!Core._state.pendingDecision) return;
    Core._state.currentUser = Core.getAuthUser();
    if (!Core._state.currentUser) {
      Core.safeShowToast(Core.t("sessionExpired") || "Session expired or user not authenticated. Please sign in again.", "danger");
      closeDecisionModal();
      return;
    }
    const { type, requestId, decision } = Core._state.pendingDecision;
    const comment = document.getElementById("decisionCommentInput")?.value.trim() || "";

    if (decision === "reject" && !comment) {
      Core.safeShowToast(Core.t("rejectionReasonRequired") || "Please enter rejection reason.", "warning");
      return;
    }

    if (type === "location") {
      if (!window.store || !window.store.accountLocationRequests) {
        closeDecisionModal();
        return;
      }
      const reqs = window.store.accountLocationRequests.getAll();
      const req = reqs.find((r) => String(r.id) === String(requestId));
      if (!req) {
        closeDecisionModal();
        return;
      }
      const actionKey = `${decision}_location`;
      if (!Core.isActionAuthorized(actionKey, req, Core._state.currentUser)) {
        Core.safeShowToast(Core.t("unauthorizedAction") || "You are not authorized to perform this action.", "danger");
        closeDecisionModal();
        return;
      }
      if (decision === "reject") {
        const rejectedLoc = window.store.accountLocationRequests.reject(requestId, Core._state.currentUser, comment);
        if (!rejectedLoc) {
          Core.safeShowToast("Action denied or failed to reject location request.", "danger");
          return;
        }
        Core.safeShowToast("Location request rejected.", "info");
      } else {
        const updatedLoc = window.store.accountLocationRequests.approve(requestId, Core._state.currentUser, comment);
        if (!updatedLoc) {
          Core.safeShowToast("Action denied or failed to approve location request.", "danger");
          return;
        }
        if (updatedLoc.status && updatedLoc.status !== "approved") {
          const nextSt = String(updatedLoc.status).replace("pending_", "").toUpperCase();
          Core.safeShowToast(`Stage approved! Location request forwarded to ${nextSt} review.`, "success");
        } else {
          Core.safeShowToast("Location coordinates approved and updated successfully!", "success");
        }
      }
      closeDecisionModal();
      if (typeof window.renderLocationRequestsTable === "function") window.renderLocationRequestsTable();
      return;
    }

    if (type === "activity") {
      const curDateStr = Core._state.pendingActivityDate || Core.formatDate(Core._state.currentDate);
      const period = document.getElementById("activityPeriod")?.value || Core.PERIODS.AM;
      const userId = Core._state.currentUser?.id;
      if (!userId) {
        Core.safeShowToast(Core.t("sessionExpired") || "Session expired. Please sign in.", "danger");
        closeDecisionModal();
        return;
      }
      const deleted = Core.StoreAdapter.deleteActivity(userId, curDateStr, period);
      if (!deleted) {
        Core.safeShowToast(Core.t("deleteFailed") || "Failed to delete activity. Please try again.", "danger");
        return;
      }
      if (window.ActivitiesDaily && typeof window.ActivitiesDaily.closeActivityModal === "function") {
        window.ActivitiesDaily.closeActivityModal();
      }
      if (window.ActivitiesDaily && typeof window.ActivitiesDaily.renderActivitiesView === "function") {
        window.ActivitiesDaily.renderActivitiesView();
      }
      closeDecisionModal();
      Core.safeShowToast(Core.t("activityDeleted") || "Activity deleted successfully.", "info");
      return;
    }

    if (type === "expense") {
      const expenses = Core.StoreAdapter.getExpenses();
      const exp = expenses.find((e) => String(e.id) === String(requestId));
      if (!exp) {
        closeDecisionModal();
        return;
      }

      const actionKey = `${decision}_expense`;
      if (!Core.isActionAuthorized(actionKey, exp, Core._state.currentUser)) {
        Core.safeShowToast(Core.t("unauthorizedExpenseAction") || "You are not authorized to perform this action on this expense claim.", "warning");
        closeDecisionModal();
        return;
      }

      const actorName = Core.getUserDisplayName(Core._state.currentUser.id);

      if (decision === "cancel") {
        const updatedExp = Core.StoreAdapter.updateExpenseStatus(requestId, "cancelled", Core._state.currentUser, comment, null);
        if (!updatedExp) {
          Core.safeShowToast(Core.t("saveFailed") || "Failed to cancel expense claim.", "danger");
          closeDecisionModal();
          return;
        }
      } else if (decision === "reject") {
        const updatedExp = Core.StoreAdapter.updateExpenseStatus(requestId, Core.REQUEST_STATUS.REJECTED, Core._state.currentUser, comment);
        if (!updatedExp) {
          Core.safeShowToast(Core.t("saveFailed") || "Failed to update expense status.", "danger");
          closeDecisionModal();
          return;
        }
        if (exp.requesterId && exp.requesterId !== Core._state.currentUser.id) {
          Core.dispatchWorkflowNotification({
            userId: exp.requesterId,
            type: "expense_rejected",
            title: "Expense Claim Rejected",
            message: `Expense claim of ${(exp.amount || 0).toLocaleString("en-US")} EGP was rejected by ${actorName}.${comment ? " Reason: " + comment : ""}`,
            link: "activities.html",
            icon: "❌",
            badgeClass: "bg-danger",
            actorName: actorName,
            action: "rejected",
          });
        }
      } else if (decision === "disburse") {
        const updatedExp = Core.StoreAdapter.updateExpenseStatus(requestId, Core.REQUEST_STATUS.DISBURSED, Core._state.currentUser, comment);
        if (!updatedExp) {
          Core.safeShowToast(Core.t("saveFailed") || "Failed to update expense status.", "danger");
          closeDecisionModal();
          return;
        }
        if (exp.requesterId && exp.requesterId !== Core._state.currentUser.id) {
          Core.dispatchWorkflowNotification({
            userId: exp.requesterId,
            type: "expense_disbursed",
            title: "Expense Claim Disbursed",
            message: `Expense claim of ${(exp.amount || 0).toLocaleString("en-US")} EGP has been disbursed to you.`,
            link: "activities.html",
            icon: "💰",
            badgeClass: "bg-success",
            actorName: actorName,
            action: "disbursed",
          });
        }
      } else if (decision === "approve") {
        let nextStatus = Core.REQUEST_STATUS.APPROVED;
        let nextApproverId = null;

        if (window.WorkflowEngine && typeof window.WorkflowEngine.advanceExpenseApproval === "function") {
          const adv = window.WorkflowEngine.advanceExpenseApproval(exp, Core._state.currentUser);
          nextStatus = adv.nextStatus;
          nextApproverId = adv.nextApproverId;
        } else {
          const expActorRole = getRole(Core._state.currentUser);
          if ((Core.isAdminRole && Core.isAdminRole(expActorRole)) || expActorRole === Core.ROLES.ADMIN) {
            nextStatus = Core.REQUEST_STATUS.APPROVED;
            nextApproverId = null;
          } else if (expActorRole === Core.ROLES.BU && (exp.status === Core.REQUEST_STATUS.PENDING_DM || exp.status === Core.REQUEST_STATUS.PENDING_LM || exp.status === Core.REQUEST_STATUS.PENDING_BU)) {
            nextStatus = Core.REQUEST_STATUS.PENDING_HR;
            const hr = Core.getHrUser();
            nextApproverId = hr ? hr.id : null;
          } else if (exp.status === Core.REQUEST_STATUS.PENDING_DM) {
            const allUsers = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users)) || [];
            const requester = allUsers.find((u) => u.id === exp.requesterId);
            const reqMgrId = requester && (requester.managerId || requester.dmId);
            const dm = reqMgrId ? allUsers.find((u) => u.id === reqMgrId) : Core._state.currentUser;
            const upId = (dm && dm.managerId) || null;
            const upUser = upId ? allUsers.find((u) => u.id === upId) : null;
            const upRole = upUser ? getRole(upUser) : "";
            if (upRole === Core.ROLES.BU) {
              nextStatus = Core.REQUEST_STATUS.PENDING_BU;
              nextApproverId = upId;
            } else if (upId) {
              nextStatus = Core.REQUEST_STATUS.PENDING_LM;
              nextApproverId = upId;
            } else {
              nextStatus = Core.REQUEST_STATUS.PENDING_HR;
              const hr = Core.getHrUser();
              nextApproverId = hr ? hr.id : null;
            }
          } else if (exp.status === Core.REQUEST_STATUS.PENDING_LM || exp.status === Core.REQUEST_STATUS.PENDING_BU) {
            nextStatus = Core.REQUEST_STATUS.PENDING_HR;
            const hr = Core.getHrUser();
            nextApproverId = hr ? hr.id : null;
          } else if (exp.status === Core.REQUEST_STATUS.PENDING_HR) {
            nextStatus = Core.REQUEST_STATUS.APPROVED;
            nextApproverId = null;
          }
        }

        if (String(nextStatus || "").startsWith("pending_")) {
          if (!nextApproverId) {
            Core.safeShowToast(Core.t("noNextApproverFound") || "Cannot advance request: No manager found for next approval stage. Please contact admin.", "warning");
            closeDecisionModal();
            return;
          }
        }

        const updatedExp = Core.StoreAdapter.updateExpenseStatus(requestId, nextStatus, Core._state.currentUser, comment, nextApproverId);
        if (!updatedExp) {
          Core.safeShowToast(Core.t("saveFailed") || "Failed to update expense status.", "danger");
          closeDecisionModal();
          return;
        }

        if (nextStatus === Core.REQUEST_STATUS.APPROVED) {
          if (exp.requesterId && exp.requesterId !== Core._state.currentUser.id) {
            Core.dispatchWorkflowNotification({
              userId: exp.requesterId,
              type: "expense_approved",
              title: "Expense Claim Approved",
              message: `${actorName} approved your expense claim of ${(exp.amount || 0).toLocaleString("en-US")} EGP.`,
              link: "activities.html",
              icon: "✅",
              badgeClass: "bg-success",
              actorName: actorName,
              action: "approved",
            });
          }
        } else if (String(nextStatus || "").startsWith("pending_") && nextApproverId) {
          let stepTitle = "Expense Claim Pending Review";
          if (nextStatus === Core.REQUEST_STATUS.PENDING_LM) stepTitle = "Expense Claim Pending Line Manager Approval";
          else if (nextStatus === Core.REQUEST_STATUS.PENDING_BU || nextStatus === "pending_bu") stepTitle = "Expense Claim Pending BU Manager Approval";
          else if (nextStatus === Core.REQUEST_STATUS.PENDING_HR) stepTitle = "Expense Claim Pending HR Approval";

          Core.dispatchWorkflowNotification({
            id: `notif_req_expense_${exp.id}_${nextStatus}_${nextApproverId}`,
            userId: nextApproverId,
            type: "expense_approval",
            title: stepTitle,
            message: `${actorName} approved expense claim of ${(exp.amount || 0).toLocaleString("en-US")} EGP submitted by ${Core.getUserDisplayName(exp.requesterId)}, awaiting your approval.`,
            link: "activities.html#expenses",
            icon: "⏳",
            badgeClass: "bg-warning",
            actorName: actorName,
            action: "pending_approval",
          });
          if (exp.requesterId && exp.requesterId !== Core._state.currentUser.id && exp.requesterId !== nextApproverId) {
            Core.dispatchWorkflowNotification({
              userId: exp.requesterId,
              type: "expense_forwarded",
              title: "Expense Claim Forwarded",
              message: `${actorName} approved your expense claim of ${(exp.amount || 0).toLocaleString("en-US")} EGP and forwarded it to ${Core.getUserDisplayName(nextApproverId)}.`,
              link: "activities.html#expenses",
              icon: "➡️",
              badgeClass: "bg-info",
              actorName: actorName,
              action: "forwarded",
            });
          }
        }
      }

      if (window.ActivitiesExpenses && window.ActivitiesExpenses.renderExpensesTab) {
        window.ActivitiesExpenses.renderExpensesTab();
      }
      Core.safeShowToast("Expense decision saved.", "success");
      closeDecisionModal();
    } else if (type === "service") {
      const services = Core.StoreAdapter.getServices();
      const rawSrv = services.find((s) => String(s.id) === String(requestId));
      if (!rawSrv) {
        closeDecisionModal();
        return;
      }
      const srv = JSON.parse(JSON.stringify(rawSrv));

      const actionKey = `${decision}_service`;
      if (!Core.isActionAuthorized(actionKey, srv, Core._state.currentUser)) {
        Core.safeShowToast(Core.t("unauthorizedServiceAction") || "You are not authorized to perform this action on this service request.", "warning");
        closeDecisionModal();
        return;
      }

      const actorName = Core.getUserDisplayName(Core._state.currentUser.id);

      if (decision === "cancel") {
        let updatedSrv = null;
        if (srv.isShared && Array.isArray(srv.shares) && srv.shares.length > 0) {
          srv.shares.forEach((sh) => {
            const st = String(sh.status || "").toLowerCase();
            if (st === "pending" || st.startsWith("pending_")) {
              sh.status = "cancelled";
              sh.nextApproverId = null;
            }
          });
          srv.status = "cancelled";
          srv.nextApproverId = null;
          if (!srv.history) srv.history = [];
          srv.history.push({ action: "cancelled", at: new Date().toISOString(), by: Core._state.currentUser.id, role: Core._state.currentUser.role, comment: comment || "" });
          updatedSrv = Core.StoreAdapter.updateService(srv);
        } else {
          updatedSrv = Core.StoreAdapter.updateServiceStatus(requestId, "cancelled", Core._state.currentUser, comment, null);
        }
        if (!updatedSrv) {
          Core.safeShowToast(Core.t("saveFailed") || "Failed to cancel service request.", "danger");
          closeDecisionModal();
          return;
        }
        if (window.ActivitiesServices && window.ActivitiesServices.renderServicesTab) {
          window.ActivitiesServices.renderServicesTab();
        }
        closeDecisionModal();
        Core.safeShowToast(Core.t("successAction") || "Action completed successfully.", "success");
        return;
      }

      if (srv.isShared && Array.isArray(srv.shares) && srv.shares.length > 0) {
        const userRole = getRole(Core._state.currentUser);
        const userId = Core._state.currentUser.id;
        const userLines = Core.getUserAssignedLines
          ? Core.getUserAssignedLines(Core._state.currentUser).map((l) => l.id)
          : (Array.isArray(Core._state.currentUser.lineIds) && Core._state.currentUser.lineIds.length > 0 ? Core._state.currentUser.lineIds : (Core._state.currentUser.lineId ? [Core._state.currentUser.lineId] : []));

        const isAdminActor = Core.isAdminRole ? Core.isAdminRole(userRole) : userRole === Core.ROLES.ADMIN;
        const isSelfRequester = srv.requesterId === userId;
        const shareMatcherForRole = (sh) => {
          const st = String(sh && sh.status ? sh.status : "").toLowerCase();
          if (isAdminActor) {
            return decision === "reject"
              ? (st !== "rejected" && st !== "cancelled" && st !== "approved")
              : st.startsWith("pending");
          }
          if (!st.startsWith("pending")) return false;
          if (userRole === Core.ROLES.BU) return userLines.includes(sh.lineId) && sh.status === Core.REQUEST_STATUS.PENDING_BU && sh.repId !== userId && (!isSelfRequester || Boolean(sh.lmId || sh.dmId));
          if (userRole === Core.ROLES.DM) return !isSelfRequester && sh.dmId === userId && sh.status === Core.REQUEST_STATUS.PENDING_DM;
          if (userRole === Core.ROLES.LM) return sh.lmId === userId && sh.status === Core.REQUEST_STATUS.PENDING_LM && sh.repId !== userId && (!isSelfRequester || Boolean(sh.dmId && sh.dmId !== userId));
          if (userRole === Core.ROLES.PM) return !isSelfRequester && userLines.includes(sh.lineId) && sh.status === Core.REQUEST_STATUS.PENDING_PM && sh.repId !== userId;
          return false;
        };

        if (decision === "reject") {
          const hasAuthorizedShare = (srv.shares || []).some((sh) => shareMatcherForRole(sh));
          if (!hasAuthorizedShare) {
            Core.safeShowToast(Core.t("noPendingSharesForYou") || "No pending shares matched your authorization scope.", "warning");
            closeDecisionModal();
            return;
          }

          const rejectedShareIds = [];
          const rejectedShareReps = new Set();
          (srv.shares || []).forEach((sh, shIdx) => {
            if (!shareMatcherForRole(sh)) return;
            sh.rejectedBy = userId;
            sh.rejectedByName = actorName;
            if (sh.status && sh.status !== Core.REQUEST_STATUS.REJECTED) {
              sh.previousStatus = sh.status;
            }
            sh.status = Core.REQUEST_STATUS.REJECTED;
            sh.nextApproverId = null;
            rejectedShareIds.push(sh.id != null ? String(sh.id) : `share_${shIdx}`);
            if (sh.repId) rejectedShareReps.add(sh.repId);
          });

          const nextParentStatus = Core.deriveSharedServiceStatus
            ? Core.deriveSharedServiceStatus(srv.shares)
            : Core.REQUEST_STATUS.REJECTED;
          srv.status = nextParentStatus;
          srv.nextApproverId = Core.deriveSharedServiceNextApprover
            ? Core.deriveSharedServiceNextApprover(srv.shares, nextParentStatus)
            : null;
          srv.rejectedBy = userId;
          srv.rejectedByName = actorName;
          srv.rejectedByRole = Core._state.currentUser.role;
          srv.rejectedAt = new Date().toISOString();
          srv.rejectionComment = comment || "";

          if (!srv.history) srv.history = [];
          srv.history.push({
            action: Core.REQUEST_STATUS.REJECTED,
            at: new Date().toISOString(),
            by: userId,
            byName: actorName,
            role: Core._state.currentUser.role,
            comment: comment || "",
            shareIds: rejectedShareIds,
          });
          const updatedRejectedSrv = Core.StoreAdapter.updateService(srv);
          if (!updatedRejectedSrv) {
            Core.safeShowToast(Core.t("saveFailed") || "Failed to update shared service.", "danger");
            closeDecisionModal();
            return;
          }

          const notifiedRejectUsers = new Set();
          if (srv.requesterId && srv.requesterId !== userId) {
            notifiedRejectUsers.add(srv.requesterId);
            Core.dispatchWorkflowNotification({
              userId: srv.requesterId,
              type: "service_rejected",
              title: "Shared Service Request Rejected",
              message: `Shared service request (${srv.title}) had share(s) rejected by ${actorName}.${comment ? " Reason: " + comment : ""}`,
              link: "activities.html",
              icon: "❌",
              badgeClass: "bg-danger",
              actorName: actorName,
              action: "rejected",
            });
          }
          rejectedShareReps.forEach((repUid) => {
            if (repUid && repUid !== userId && !notifiedRejectUsers.has(repUid)) {
              notifiedRejectUsers.add(repUid);
              Core.dispatchWorkflowNotification({
                userId: repUid,
                type: "service_rejected",
                title: "Shared Service Request Rejected",
                message: `Shared service request (${srv.title}) was rejected by ${actorName}.${comment ? " Reason: " + comment : ""}`,
                link: "activities.html",
                icon: "❌",
                badgeClass: "bg-danger",
                actorName: actorName,
                action: "rejected",
              });
            }
          });
        } else if (decision === "approve") {
          const modifiedShares = [];
          const isAdminActor = Core.isAdminRole ? Core.isAdminRole(userRole) : userRole === Core.ROLES.ADMIN;

          const resolveBuForLine = (lineIdForBu, fallbackMgrId) => {
            const mgr = fallbackMgrId ? Core.getUserById(fallbackMgrId) : null;
            if (mgr && Core.getNormalizedRole(mgr) === Core.ROLES.BU) return mgr.id;
            const buByLine = Core.getAllUsers().find((u) => {
              const r = getRole(u);
              const uLines = Core.getUserAssignedLines ? Core.getUserAssignedLines(u).map((l) => l.id) : (Array.isArray(u.lineIds) && u.lineIds.length > 0 ? u.lineIds : (u.lineId ? [u.lineId] : []));
              return r === Core.ROLES.BU && (!lineIdForBu || uLines.includes(lineIdForBu));
            });
            return buByLine ? buByLine.id : null;
          };

          const getDefaultNextForShare = (sh) => {
            if (userRole === Core.ROLES.DM) {
              if (sh.lmId) return { nextStatus: Core.REQUEST_STATUS.PENDING_LM, nextApproverId: sh.lmId };
              const buId = resolveBuForLine(sh.lineId, Core._state.currentUser && Core._state.currentUser.managerId);
              if (buId) return { nextStatus: Core.REQUEST_STATUS.PENDING_BU, nextApproverId: buId };
              return { nextStatus: Core.REQUEST_STATUS.APPROVED, nextApproverId: null };
            }
            if (userRole === Core.ROLES.LM || userRole === Core.ROLES.PM) {
              const buId = resolveBuForLine(sh.lineId, Core._state.currentUser && Core._state.currentUser.managerId);
              if (buId) return { nextStatus: Core.REQUEST_STATUS.PENDING_BU, nextApproverId: buId };
            }
            return { nextStatus: Core.REQUEST_STATUS.APPROVED, nextApproverId: null };
          };

          const plannedUpdates = [];
          let hasMissingApprover = false;
          (srv.shares || []).forEach((sh) => {
            if (!shareMatcherForRole(sh)) return;
            let nextStatus = Core.REQUEST_STATUS.APPROVED;
            let nextApproverId = null;

            if (!isAdminActor) {
              const fallbackNext = getDefaultNextForShare(sh);
              nextStatus = fallbackNext.nextStatus;
              nextApproverId = fallbackNext.nextApproverId;
              if (window.WorkflowEngine && typeof window.WorkflowEngine.advanceServiceApproval === "function") {
                const shareCost = Core.getShareCost ? Core.getShareCost(srv, sh) : Number(sh.shareAmount || sh.cost || 0);
                const adv = window.WorkflowEngine.advanceServiceApproval({
                  department: srv.department,
                  cost: shareCost,
                  lineId: sh.lineId,
                  areaId: sh.areaId || srv.areaId,
                  requesterId: srv.requesterId,
                  shareRepId: sh.repId || null,
                  status: sh.status
                }, Core._state.currentUser);
                nextStatus = adv.nextStatus;
                nextApproverId = adv.nextApproverId;
              }
              if (String(nextStatus || "").startsWith("pending_") && !nextApproverId) {
                hasMissingApprover = true;
                return;
              }
            }

            plannedUpdates.push({ sh, nextStatus, nextApproverId });
          });

          if (hasMissingApprover) {
            Core.safeShowToast(Core.t("noNextApproverFound") || "Cannot advance request: No manager found for next approval stage. Please contact admin.", "warning");
            closeDecisionModal();
            return;
          }

          plannedUpdates.forEach(({ sh, nextStatus, nextApproverId }) => {
            sh.status = nextStatus;
            sh.nextApproverId = nextApproverId;
            if (!Array.isArray(sh.approvedBy)) sh.approvedBy = [];
            if (!sh.approvedBy.includes(userId)) sh.approvedBy.push(userId);
            modifiedShares.push(sh);
          });

          if (modifiedShares.length === 0) {
            Core.safeShowToast(Core.t("noPendingSharesForYou") || "No pending shares matched your authorization scope.", "warning");
            closeDecisionModal();
            return;
          }

          const derivedParentStatus = Core.deriveSharedServiceStatus
            ? Core.deriveSharedServiceStatus(srv.shares)
            : (Array.isArray(srv.shares) && srv.shares.length > 0 && srv.shares.every((sh) => sh.status === Core.REQUEST_STATUS.APPROVED)
                ? Core.REQUEST_STATUS.APPROVED
                : Core.REQUEST_STATUS.PENDING_SHARED);
          const allApproved = derivedParentStatus === Core.REQUEST_STATUS.APPROVED;
          srv.status = derivedParentStatus;
          srv.nextApproverId = Core.deriveSharedServiceNextApprover
            ? Core.deriveSharedServiceNextApprover(srv.shares, derivedParentStatus)
            : null;

          if (!srv.history) srv.history = [];
          srv.history.push({
            action: allApproved ? "fully_approved" : "partially_approved",
            at: new Date().toISOString(),
            by: Core._state.currentUser.id,
            role: Core._state.currentUser.role,
            comment: comment || "",
          });
          const updatedSharedSrv = Core.StoreAdapter.updateService(srv);
          if (!updatedSharedSrv) {
            Core.safeShowToast(Core.t("saveFailed") || "Failed to update shared service.", "danger");
            closeDecisionModal();
            return;
          }

          if (allApproved) {
            const notifiedApproveUsers = new Set();
            if (srv.requesterId && srv.requesterId !== Core._state.currentUser.id) {
              notifiedApproveUsers.add(srv.requesterId);
              Core.dispatchWorkflowNotification({
                userId: srv.requesterId,
                type: "service_fully_approved",
                title: "Shared Service Request Fully Approved!",
                message: `Shared service request (${srv.title}) has been fully approved by all managers for ${Number(srv.cost || 0).toLocaleString("en-US")} EGP.`,
                link: "activities.html",
                icon: "✅",
                badgeClass: "bg-success",
                actorName: actorName,
                action: "approved",
              });
            }
            if (srv.shares) {
              srv.shares.forEach((sh) => {
                if (sh.repId && sh.repId !== Core._state.currentUser.id && !notifiedApproveUsers.has(sh.repId)) {
                  notifiedApproveUsers.add(sh.repId);
                  const shCost = Core.getShareCost ? Core.getShareCost(srv, sh) : Number(sh.shareAmount || 0);
                  Core.dispatchWorkflowNotification({
                    userId: sh.repId,
                    type: "service_fully_approved",
                    title: "Shared Service Request Approved",
                    message: `Shared service request (${srv.title}) was approved with your share (${sh.sharePercent}% - ${shCost.toLocaleString("en-US", { maximumFractionDigits: 2 })} EGP).`,
                    link: "activities.html",
                    icon: "✅",
                    badgeClass: "bg-success",
                    actorName: actorName,
                    action: "approved",
                  });
                }
              });
            }
          } else {
            const notifiedNextApprovers = new Set();
            modifiedShares.forEach((sh) => {
              if (
                String(sh.status || "").startsWith("pending_") &&
                sh.nextApproverId &&
                sh.nextApproverId !== Core._state.currentUser.id &&
                !notifiedNextApprovers.has(sh.nextApproverId)
              ) {
                notifiedNextApprovers.add(sh.nextApproverId);
                Core.dispatchWorkflowNotification({
                  id: `notif_req_service_${srv.id}_${sh.status}_${sh.nextApproverId}`,
                  userId: sh.nextApproverId,
                  type: "shared_service_approval",
                  title: "Shared Service Request Pending Approval",
                  message: `Shared service request (${srv.title}) is now awaiting your approval.`,
                  link: "activities.html#services",
                  icon: "⏳",
                  badgeClass: "bg-warning",
                  actorName: actorName,
                  action: "pending_approval",
                });
              }
            });

            if (srv.requesterId && srv.requesterId !== Core._state.currentUser.id) {
              Core.dispatchWorkflowNotification({
                userId: srv.requesterId,
                type: "service_share_approved",
                title: "Shared Service Share Approved",
                message: `${actorName} approved a share in service request (${srv.title}), moving it to next stage.`,
                link: "activities.html",
                icon: "⏳",
                badgeClass: "bg-info",
                actorName: actorName,
                action: "share_approved",
              });
            }
          }
        }
      } else {
        if (decision === "reject") {
          const updatedSrv = Core.StoreAdapter.updateServiceStatus(requestId, Core.REQUEST_STATUS.REJECTED, Core._state.currentUser, comment, null);
          if (!updatedSrv) {
            Core.safeShowToast(Core.t("saveFailed") || "Failed to reject service request.", "danger");
            closeDecisionModal();
            return;
          }
          if (srv.requesterId && srv.requesterId !== Core._state.currentUser.id) {
            Core.dispatchWorkflowNotification({
              userId: srv.requesterId,
              type: "service_rejected",
              title: "Service Request Rejected",
              message: `Service request (${srv.title}) was rejected by ${actorName}.${comment ? " Reason: " + comment : ""}`,
              link: "activities.html",
              icon: "❌",
              badgeClass: "bg-danger",
              actorName: actorName,
              action: "rejected",
            });
          }
        } else if (decision === "approve") {
          let nextStatus = Core.REQUEST_STATUS.APPROVED;
          let nextApproverId = null;

          if (window.WorkflowEngine && typeof window.WorkflowEngine.advanceServiceApproval === "function") {
            const adv = window.WorkflowEngine.advanceServiceApproval(srv, Core._state.currentUser);
            nextStatus = adv.nextStatus;
            nextApproverId = adv.nextApproverId;
          } else {
            const actorRole = getRole(Core._state.currentUser);
            if ((Core.isAdminRole && Core.isAdminRole(actorRole)) || (actorRole === Core.ROLES.BU && (srv.status === Core.REQUEST_STATUS.PENDING_DM || srv.status === Core.REQUEST_STATUS.PENDING_LM || srv.status === Core.REQUEST_STATUS.PENDING_BU))) {
              nextStatus = Core.REQUEST_STATUS.APPROVED;
              nextApproverId = null;
            } else if (srv.status === Core.REQUEST_STATUS.PENDING_PM) {
              const buUser = Core.getAllUsers().find((u) => {
                const r = getRole(u);
                const uLines = Core.getUserAssignedLines ? Core.getUserAssignedLines(u).map((l) => l.id) : (Array.isArray(u.lineIds) && u.lineIds.length > 0 ? u.lineIds : (u.lineId ? [u.lineId] : []));
                return r === Core.ROLES.BU && (!srv.lineId || uLines.includes(srv.lineId));
              }) || null;
              if (buUser) {
                nextStatus = Core.REQUEST_STATUS.PENDING_BU;
                nextApproverId = buUser.id;
              } else {
                nextStatus = Core.REQUEST_STATUS.APPROVED;
                nextApproverId = null;
              }
            } else if (srv.status === Core.REQUEST_STATUS.PENDING_DM) {
              const requester = Core.getUserById(srv.requesterId);
              const reqMgrId = requester && (requester.managerId || requester.dmId);
              const dm = reqMgrId ? Core.getUserById(reqMgrId) : Core._state.currentUser;
              const upId = (dm && dm.managerId) || (Core._state.currentUser && Core._state.currentUser.managerId) || null;
              const upUser = upId ? Core.getUserById(upId) : null;
              const upRole = upUser ? Core.getNormalizedRole(upUser) : "";
              if (upRole === Core.ROLES.LM) {
                nextStatus = Core.REQUEST_STATUS.PENDING_LM;
                nextApproverId = upId;
              } else if (upRole === Core.ROLES.BU) {
                nextStatus = Core.REQUEST_STATUS.PENDING_BU;
                nextApproverId = upId;
              } else {
                const buUser = Core.getAllUsers().find((u) => {
                  const r = getRole(u);
                  const uLines = Core.getUserAssignedLines ? Core.getUserAssignedLines(u).map((l) => l.id) : (Array.isArray(u.lineIds) && u.lineIds.length > 0 ? u.lineIds : (u.lineId ? [u.lineId] : []));
                  return r === Core.ROLES.BU && (!srv.lineId || uLines.includes(srv.lineId));
                }) || null;
                if (buUser) {
                  nextStatus = Core.REQUEST_STATUS.PENDING_BU;
                  nextApproverId = buUser.id;
                } else {
                  nextStatus = Core.REQUEST_STATUS.APPROVED;
                  nextApproverId = null;
                }
              }
            } else if (srv.status === Core.REQUEST_STATUS.PENDING_LM) {
              const lmUser = Core._state.currentUser;
              const buId = (lmUser && lmUser.managerId) || null;
              let buUser = buId ? Core.getUserById(buId) : null;
              if (!buUser || Core.getNormalizedRole(buUser) !== Core.ROLES.BU) {
                buUser = Core.getAllUsers().find((u) => {
                  const r = getRole(u);
                  const uLines = Core.getUserAssignedLines ? Core.getUserAssignedLines(u).map((l) => l.id) : (Array.isArray(u.lineIds) && u.lineIds.length > 0 ? u.lineIds : (u.lineId ? [u.lineId] : []));
                  return r === Core.ROLES.BU && (!srv.lineId || uLines.includes(srv.lineId));
                }) || null;
              }
              if (buUser && Core.getNormalizedRole(buUser) === Core.ROLES.BU) {
                nextStatus = Core.REQUEST_STATUS.PENDING_BU;
                nextApproverId = buUser.id;
              } else {
                nextStatus = Core.REQUEST_STATUS.APPROVED;
                nextApproverId = null;
              }
            } else if (srv.status === Core.REQUEST_STATUS.PENDING_BU) {
              nextStatus = Core.REQUEST_STATUS.APPROVED;
              nextApproverId = null;
            } else {
              Core.safeShowToast(Core.t("noNextApproverFound") || "Cannot advance request: WorkflowEngine unavailable for this stage.", "warning");
              closeDecisionModal();
              return;
            }
          }

          if (String(nextStatus || "").startsWith("pending_") && !nextApproverId) {
            Core.safeShowToast(Core.t("noNextApproverFound") || "Cannot advance request: No direct manager found for next approval stage. Please contact admin.", "warning");
            closeDecisionModal();
            return;
          }

          const updatedSrv = Core.StoreAdapter.updateServiceStatus(requestId, nextStatus, Core._state.currentUser, comment, nextApproverId);
          if (!updatedSrv) {
            Core.safeShowToast(Core.t("saveFailed") || "Failed to update service status.", "danger");
            closeDecisionModal();
            return;
          }

          if (nextStatus === Core.REQUEST_STATUS.APPROVED) {
            if (srv.requesterId && srv.requesterId !== Core._state.currentUser.id) {
              Core.dispatchWorkflowNotification({
                userId: srv.requesterId,
                type: "service_approved",
                title: "Service Request Approved!",
                message: `Service request (${srv.title}) was approved for ${Number(srv.cost || 0).toLocaleString("en-US")} EGP.`,
                link: "activities.html",
                icon: "✅",
                badgeClass: "bg-success",
                actorName: actorName,
                action: "approved",
              });
            }
          } else if (nextApproverId) {
            let stepTitle = "Service Request Pending Approval";
            if (nextStatus === Core.REQUEST_STATUS.PENDING_LM) stepTitle = "Service Request Pending Line Manager Approval";
            else if (nextStatus === Core.REQUEST_STATUS.PENDING_BU || nextStatus === "pending_bu") stepTitle = "Service Request Pending BU Manager Approval";
            else if (nextStatus === Core.REQUEST_STATUS.PENDING_PM || nextStatus === "pending_pm") stepTitle = "Marketing Service Request Pending PM Review";
            else if (nextStatus === Core.REQUEST_STATUS.PENDING_GM || nextStatus === "pending_gm") stepTitle = "Service Request Pending General Manager Approval";

            Core.dispatchWorkflowNotification({
              id: `notif_req_service_${srv.id}_${nextStatus}_${nextApproverId}`,
              userId: nextApproverId,
              type: "service_approval",
              title: stepTitle,
              message: `${actorName} approved service request (${srv.title}), awaiting your review.`,
              link: "activities.html",
              icon: "⏳",
              badgeClass: "bg-warning",
              actorName: actorName,
              action: "pending_approval",
            });

            if (srv.requesterId && srv.requesterId !== Core._state.currentUser.id) {
              Core.dispatchWorkflowNotification({
                userId: srv.requesterId,
                type: "service_forwarded",
                title: "Service Request Forwarded",
                message: `${actorName} approved service request (${srv.title}) and forwarded to next stage.`,
                link: "activities.html",
                icon: "⏳",
                badgeClass: "bg-info",
                actorName: actorName,
                action: "forwarded",
              });
            }
          }
        }
      }

      if (window.ActivitiesServices && window.ActivitiesServices.renderServicesTab) {
        window.ActivitiesServices.renderServicesTab();
      }
    }

    closeDecisionModal();
    Core.safeShowToast(Core.t("successAction") || "Action completed successfully.", "success");
  }

  let fallbackReceiptBlobUrl = null;
  function revokeFallbackReceiptBlobUrl() {
    if (fallbackReceiptBlobUrl) {
      try { URL.revokeObjectURL(fallbackReceiptBlobUrl); } catch (_e) {}
      fallbackReceiptBlobUrl = null;
    }
  }

  function openReceiptPreviewModal(url) {
    if (!url) return;
    const trimmedUrl = String(url).trim();
    const isSafeUrl = /^(data:image\/(jpeg|jpg|png|webp);base64,|data:application\/pdf;base64,|https?:\/\/|\/|\.\/)/i.test(trimmedUrl);
    if (!isSafeUrl) return;
    if (window.ActivitiesExpenses && typeof window.ActivitiesExpenses.openReceiptPreviewModal === "function") {
      return window.ActivitiesExpenses.openReceiptPreviewModal(trimmedUrl);
    }
    const modal = document.getElementById("receiptPreviewModal");
    const img = document.getElementById("receiptModalLargeImg");
    if (!modal) return;
    revokeFallbackReceiptBlobUrl();
    const isPdf = trimmedUrl.startsWith("data:application/pdf") || /\.pdf(\?.*)?$/i.test(trimmedUrl);
    let iframe = document.getElementById("receiptModalPdfFrame");
    let extLink = document.getElementById("receiptModalPdfExternalLink");
    if (isPdf) {
      if (img) img.style.display = "none";
      const isTrustedPdfIframeSrc = (() => {
        if (/^data:application\/pdf;base64,/i.test(trimmedUrl)) return true;
        try {
          const parsed = new URL(trimmedUrl, window.location.href);
          if (parsed.origin === window.location.origin) return true;
          if (window.PHARMA_API_BASE) {
            try { if (parsed.origin === new URL(window.PHARMA_API_BASE).origin) return true; } catch (_e) {}
          }
          if (parsed.protocol === "https:" && /\.supabase\.co$/i.test(parsed.hostname)) return true;
        } catch (_e) {}
        return false;
      })();
      if (isTrustedPdfIframeSrc) {
        if (!iframe) {
          iframe = document.createElement("iframe");
          iframe.id = "receiptModalPdfFrame";
          iframe.style.width = "100%";
          iframe.style.height = "75vh";
          iframe.style.border = "none";
          iframe.style.borderRadius = "8px";
          if (img && img.parentNode) img.parentNode.appendChild(iframe);
        }
        iframe.removeAttribute("sandbox");
        let resolvedSrc = trimmedUrl;
        if (/^data:application\/pdf;base64,/i.test(trimmedUrl)) {
          try {
            const b64 = trimmedUrl.slice(trimmedUrl.indexOf(",") + 1);
            const bin = atob(b64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            fallbackReceiptBlobUrl = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
            resolvedSrc = fallbackReceiptBlobUrl;
          } catch (_e) {}
        }
        iframe.src = resolvedSrc;
        iframe.style.display = "block";
      } else if (iframe) {
        iframe.src = "about:blank";
        iframe.style.display = "none";
      }
      if (/^https?:\/\//i.test(trimmedUrl) && img && img.parentNode) {
        if (!extLink) {
          extLink = document.createElement("a");
          extLink.id = "receiptModalPdfExternalLink";
          extLink.target = "_blank";
          extLink.rel = "noopener noreferrer";
          extLink.className = "btn btn-sm btn-outline";
          extLink.style.marginTop = "8px";
          extLink.textContent = Core.t("openInNewTab") || "Open PDF in New Tab";
          img.parentNode.appendChild(extLink);
        }
        extLink.href = trimmedUrl;
        extLink.style.display = "inline-block";
      } else if (extLink) {
        extLink.style.display = "none";
      }
    } else {
      if (iframe) iframe.style.display = "none";
      if (extLink) extLink.style.display = "none";
      if (img) {
        img.src = trimmedUrl;
        img.style.display = "block";
      }
    }
    modal.style.display = "flex";
    modal.classList.add("active");
  }

  function closeReceiptPreviewModal() {
    if (window.ActivitiesExpenses && typeof window.ActivitiesExpenses.closeReceiptPreviewModal === "function") {
      return window.ActivitiesExpenses.closeReceiptPreviewModal();
    }
    const modal = document.getElementById("receiptPreviewModal");
    if (modal) {
      modal.style.display = "none";
      modal.classList.remove("active");
    }
    revokeFallbackReceiptBlobUrl();
    const iframe = document.getElementById("receiptModalPdfFrame");
    if (iframe) iframe.src = "about:blank";
    const img = document.getElementById("receiptModalLargeImg");
    if (img) img.src = "";
  }

  
  window.ActivitiesDecisions = {
    openDecisionModal,
    closeDecisionModal,
    executeDecisionConfirm,
    openReceiptPreviewModal,
    closeReceiptPreviewModal,
  };
})(window);