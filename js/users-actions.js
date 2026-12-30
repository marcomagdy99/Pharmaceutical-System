// Action methods for userMgmt, split verbatim from users.js.
// Loaded after users.js; attaches to the same object.
userMgmt.openResetPwdModal = function (id) {
    const authUser = (window.checkAuth && window.checkAuth()) || {};
    const isRealAdmin = this._isRealAdmin(authUser);
    if (!isRealAdmin) {
      if (typeof showToast === "function") showToast("Permission Denied: Only Administrator can reset passwords.", "error");
      return;
    }
    this.selectedUserId = id;
    const user = this.users.find((u) => u.id === id) || (window.store && window.store.users && window.store.users.getById(id));
    const nameEl = document.getElementById("resetPwdUserName");
    if (nameEl) nameEl.textContent = user ? user.name : "this user";
    this.showModal("resetPwd");
};
userMgmt.confirmResetPassword = async function () {
    if (!this.selectedUserId) return;
    const authUser = (window.checkAuth && window.checkAuth()) || {};
    const isRealAdmin = this._isRealAdmin(authUser);
    if (!isRealAdmin) {
      this.closeModal("resetPwd");
      if (typeof showToast === "function") showToast("Permission Denied: Only Administrator can reset passwords.", "error");
      return;
    }

    const rawUser = (window.store && window.store.users && typeof window.store.users.getById === "function"
      ? window.store.users.getById(this.selectedUserId)
      : null) || (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.users)
      ? window.MASTER_DATA.users.find((u) => u.id === this.selectedUserId)
      : null);
    const uiUser = this.users.find((u) => u.id === this.selectedUserId);
    const targetUser = rawUser || uiUser;
    if (!targetUser) {
      this.closeModal("resetPwd");
      return;
    }

    const targetEmail = (targetUser.email || "").trim().toLowerCase();
    if (!targetEmail) {
      this.closeModal("resetPwd");
      if (typeof showToast === "function") showToast("User does not have a valid email address.", "error");
      return;
    }

    let resetSuccessMsg = `Password reset initiated for ${targetEmail}.`;
    if (window.USE_SUPABASE_BACKEND && window.PHARMA_API_BASE) {
      if (navigator.onLine === false) {
        this.closeModal("resetPwd");
        if (typeof showToast === "function") showToast("Internet connection required to reset password on server.", "error");
        return;
      }
      try {
        const jwt = (typeof sessionStorage !== "undefined" && sessionStorage.getItem("pharma_jwt")) ||
          (typeof localStorage !== "undefined" && localStorage.getItem("pharma_jwt"));
        const res = await fetch(`${window.PHARMA_API_BASE}/api/users/${encodeURIComponent(targetUser.id)}/reset-password`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}) },
          body: JSON.stringify({ email: targetEmail })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          this.closeModal("resetPwd");
          if (typeof showToast === "function") showToast(data.error || "Failed to reset password on server.", "error");
          return;
        }
        resetSuccessMsg = data.resetToken
          ? `One-time reset token generated for ${targetEmail} (valid 30m).`
          : `Password reset initiated for ${targetEmail} via Backend API.`;
      } catch (apiResetErr) {
        this.closeModal("resetPwd");
        if (typeof showToast === "function") showToast("Network error while resetting password.", "error");
        return;
      }
    } else if (typeof firebase !== "undefined" && typeof firebase.auth === "function" && navigator.onLine !== false) {
      try {
        if ((!firebase.apps || !firebase.apps.length) && window.firebaseConfig) {
          firebase.initializeApp(window.firebaseConfig);
        }
        await firebase.auth().sendPasswordResetEmail(targetEmail);
        resetSuccessMsg = `Password reset email sent to ${targetEmail} via Firebase Auth.`;
      } catch (resetErr) {
        this.closeModal("resetPwd");
        const msg = (resetErr && resetErr.message) ? resetErr.message : "Failed to send Firebase password reset email.";
        if (typeof showToast === "function") showToast(msg, "error");
        return;
      }
    }

    targetUser.mustChangePassword = true;
    delete targetUser.password;
    if (uiUser && uiUser !== targetUser) {
      uiUser.mustChangePassword = true;
      delete uiUser.password;
    }

    if (window.store && window.store.users && typeof window.store.users.save === "function") {
      window.store.users.save(targetUser);
    } else if (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.users)) {
      const idx = window.MASTER_DATA.users.findIndex((u) => u.id === targetUser.id);
      if (idx !== -1) window.MASTER_DATA.users[idx] = { ...window.MASTER_DATA.users[idx], mustChangePassword: true };
    }

    this.closeModal("resetPwd");
    showToast(resetSuccessMsg, "success");
};

userMgmt.openDeactivateModal = function (id) {
    const authUser = (window.checkAuth && window.checkAuth()) || null;
    if (!this._isAdminOrHr(authUser)) {
      if (typeof showToast === "function") showToast("Permission Denied: Admins & HR only.", "error");
      return;
    }
    this.selectedUserId = id;
    const storeUser = window.store && window.store.users ? window.store.users.getById(id) : null;
    const user = storeUser || this.users.find((u) => u.id === id);
    if (!user) return;
    if (!this._isRealAdmin(authUser) && this._rawRole(user) === "admin") {
      if (typeof showToast === "function") showToast("Permission Denied: HR cannot deactivate or activate Administrator accounts.", "error");
      return;
    }
    if (String(id) === String(authUser.id) && (user.status || "Active") === "Active") {
      if (typeof showToast === "function") showToast("You cannot deactivate your own active account.", "warning");
      return;
    }
    const isActivating = (user.status || "Active") !== "Active";

    if (document.getElementById("deactivateModalTitle")) {
      document.getElementById("deactivateModalTitle").textContent = isActivating
        ? "Activate User"
        : "Deactivate User";
      document.getElementById("deactivateModalTitle").className = isActivating
        ? "modal-title fw-bold text-success"
        : "modal-title fw-bold text-danger";
    }
    if (document.getElementById("deactivateModalBody")) {
      document.getElementById("deactivateModalBody").textContent = isActivating
        ? "Are you sure you want to reactivate this user account?"
        : "Are you sure you want to deactivate this user? They will no longer be able to log in.";
    }
    if (document.getElementById("deactivateConfirmBtn")) {
      document.getElementById("deactivateConfirmBtn").textContent = isActivating
        ? "Activate"
        : "Deactivate";
      document.getElementById("deactivateConfirmBtn").className = isActivating
        ? "btn btn-success px-4"
        : "btn btn-danger px-4";
    }
    this.showModal("deactivate");
};

userMgmt.confirmDeactivate = async function () {
    const authUser = (window.checkAuth && window.checkAuth()) || null;
    if (!this._isAdminOrHr(authUser)) {
      if (typeof showToast === "function") showToast("Permission Denied: Admins & HR only.", "error");
      return;
    }
    if (!this.selectedUserId) return;
    if (!window.store || !window.store.users) {
      this.closeModal("deactivate");
      if (typeof showToast === "function") showToast("Data store is not ready. Please reload the page.", "error");
      return;
    }
    const rawUser = window.store.users.getById(this.selectedUserId);
    if (rawUser) {
      if (!this._isRealAdmin(authUser) && this._rawRole(rawUser) === "admin") {
        this.closeModal("deactivate");
        if (typeof showToast === "function") showToast("Permission Denied: HR cannot modify Administrator status.", "error");
        return;
      }
      const willBeInactive = (rawUser.status || "Active") === "Active";
      if (willBeInactive && String(rawUser.id) === String(authUser.id)) {
        this.closeModal("deactivate");
        if (typeof showToast === "function") showToast("You cannot deactivate your own active account.", "warning");
        return;
      }
      const nextStatus = willBeInactive ? "Inactive" : "Active";

      if (window.USE_SUPABASE_BACKEND && window.PHARMA_API_BASE) {
        if (navigator.onLine === false) {
          this.closeModal("deactivate");
          if (typeof showToast === "function") showToast("Internet connection required to update user status on server.", "error");
          return;
        }
        try {
          const jwt = (typeof sessionStorage !== "undefined" && sessionStorage.getItem("pharma_jwt")) ||
            (typeof localStorage !== "undefined" && localStorage.getItem("pharma_jwt"));
          if (!jwt) {
            this.closeModal("deactivate");
            if (typeof showToast === "function") showToast("Session token missing. Please log in again.", "error");
            return;
          }
          const stRes = await fetch(`${window.PHARMA_API_BASE}/api/users/${encodeURIComponent(rawUser.id)}/status`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
            body: JSON.stringify({ status: nextStatus, email: rawUser.email || "" })
          });
          if (!stRes.ok) {
            const errBody = await stRes.json().catch(() => ({}));
            this.closeModal("deactivate");
            if (typeof showToast === "function") showToast(errBody.error || "Failed to update user status on server.", "error");
            return;
          }
        } catch (stErr) {
          this.closeModal("deactivate");
          if (typeof showToast === "function") showToast("Network error while updating user status.", "error");
          return;
        }
      }

      const updatedUserPayload = { ...rawUser, status: nextStatus };

      const allSystemUsers = (window.MASTER_DATA && window.MASTER_DATA.users) || [];
      let hasSubordinateUpdates = false;

      if (willBeInactive) {
        const assignedAreas = window.store.areas ? window.store.areas.getByRep(rawUser.id) : [];
        assignedAreas.forEach((assignedArea) => {
          updatedUserPayload.vacantArea = assignedArea.name;
          window.store.areas.unassignRep(assignedArea.id);
        });
        updatedUserPayload.area = null;
        updatedUserPayload.areaId = null;
        updatedUserPayload.areaIds = [];

        this.lines.forEach((l) => {
          if (l.lineManagerId === rawUser.id) {
            l.previousLineManagerId = rawUser.id;
            l.lineManagerId = null;
            window.store.productLines.save(l);
          }
        });

        const updatedSubs = [];
        allSystemUsers.forEach((u) => {
          if (u.managerId === rawUser.id || u.dmId === rawUser.id) {
            const nextSub = { ...u };
            if (!nextSub.previousManagerId) nextSub.previousManagerId = rawUser.id;
            if (nextSub.managerId === rawUser.id) nextSub.managerId = rawUser.managerId || null;
            if (nextSub.dmId === rawUser.id) nextSub.dmId = null;
            hasSubordinateUpdates = true;
            updatedSubs.push(nextSub);
          }
        });
        updatedSubs.forEach((u) => window.store.users.save(u));
      } else {
        this.lines.forEach((l) => {
          if (l.previousLineManagerId === rawUser.id && !l.lineManagerId) {
            l.lineManagerId = rawUser.id;
            delete l.previousLineManagerId;
            window.store.productLines.save(l);
          }
        });

        const restoredSubs = [];
        const isRestoredDm = this._rawRole(rawUser) === "district_manager";
        allSystemUsers.forEach((u) => {
          if (u.previousManagerId === rawUser.id) {
            const nextSub = { ...u, managerId: rawUser.id };
            if (isRestoredDm && this._rawRole(u) === "medical_rep") {
              nextSub.dmId = rawUser.id;
            }
            delete nextSub.previousManagerId;
            hasSubordinateUpdates = true;
            restoredSubs.push(nextSub);
          }
        });
        restoredSubs.forEach((u) => window.store.users.save(u));
      }

      window.store.users.save(updatedUserPayload);
      if (typeof window.store.users.syncAreasFromStore === "function") {
        window.store.users.syncAreasFromStore();
      }

      if (hasSubordinateUpdates && typeof document !== "undefined") {
        document.dispatchEvent(
          new CustomEvent("pharma:store:changed", {
            detail: { entity: "users", action: "bulkUpdate", payload: null },
          }),
        );
      }

      this.render();
      const msg = willBeInactive
        ? "User deactivated. Territory preserved as Vacant and subordinates successfully transferred to upper manager."
        : "User is now Active. Former subordinates successfully restored to their team.";
      showToast(msg, "info");
    }
    this.closeModal("deactivate");
};

userMgmt.impersonateUser = async function (targetUserId) {
    const authUser = (window.checkAuth && window.checkAuth()) || {};
    const originalAdmin = sessionStorage.getItem("impersonating_admin") || localStorage.getItem("impersonating_admin");
    const isRealAdmin = this._isRealAdmin(authUser);

    if (!isRealAdmin) {
      if (typeof showToast === "function") {
        showToast("Permission Denied: Only Admins can log in as other users.", "error");
      }
      return;
    }

    if (authUser.id === targetUserId) {
      if (typeof showToast === "function") {
        showToast("You are already viewing this account.", "info");
      }
      return;
    }

    const targetUser = window.store && window.store.users ? window.store.users.getById(targetUserId) : null;
    if (!targetUser) {
      if (typeof showToast === "function") {
        showToast("Target user not found.", "error");
      }
      return;
    }
    if (String(targetUser.status || "Active").toLowerCase() !== "active" || targetUser.isActive === false) {
      if (typeof showToast === "function") {
        showToast("Cannot log in as an inactive user.", "warning");
      }
      return;
    }

    if (window.USE_SUPABASE_BACKEND && window.PHARMA_API_BASE) {
      const adminJwt = sessionStorage.getItem("impersonating_admin_jwt")
        || localStorage.getItem("impersonating_admin_jwt")
        || sessionStorage.getItem("pharma_jwt")
        || localStorage.getItem("pharma_jwt");
      if (!adminJwt) {
        if (typeof showToast === "function") showToast("Admin session token missing. Please log in again.", "error");
        return;
      }
      try {
          const res = await fetch(`${window.PHARMA_API_BASE}/api/auth/impersonate`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminJwt}` },
            body: JSON.stringify({ targetUserId })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.token) {
            if (typeof showToast === "function") showToast(data.error || "Failed to switch session on server.", "error");
            return;
          }
          const storedAdmin = window.PHARMA_COOKIE_MODE ? window.PHARMA_SESSION_SENTINEL : adminJwt;
          const storedTarget = window.PHARMA_COOKIE_MODE ? window.PHARMA_SESSION_SENTINEL : data.token;
          if (!sessionStorage.getItem("impersonating_admin_jwt")) {
            sessionStorage.setItem("impersonating_admin_jwt", storedAdmin);
            localStorage.setItem("impersonating_admin_jwt", storedAdmin);
          }
          sessionStorage.setItem("pharma_jwt", storedTarget);
          if (localStorage.getItem("pharma_jwt") !== null) {
            localStorage.setItem("pharma_jwt", storedTarget);
          }
        } catch (err) {
          if (typeof showToast === "function") showToast("Network error while switching user session.", "error");
          return;
        }
    }

    // Save the original admin session (without secrets) if not already in impersonation mode
    if (!originalAdmin) {
      const safeAdmin = this._sanitizeSessionUser(authUser);
      sessionStorage.setItem("impersonating_admin", JSON.stringify(safeAdmin));
      localStorage.setItem("impersonating_admin", JSON.stringify(safeAdmin));
    }

    const targetSession = {
      id: targetUser.id,
      email: targetUser.email,
      role: targetUser.role,
      title: targetUser.title || this.normalizeRole(targetUser.role),
      status: targetUser.status || "Active",
      name: targetUser.name,
      nameAr: targetUser.nameAr,
      employeeCode: targetUser.employeeCode || targetUser.code,
      managerId: targetUser.managerId || null,
      dmId: targetUser.dmId || null,
      areaId: targetUser.areaId || null,
      areaIds: Array.isArray(targetUser.areaIds) && targetUser.areaIds.length > 0 ? targetUser.areaIds : (targetUser.areaId ? [targetUser.areaId] : []),
      phone: targetUser.phone || null,
      hireDate: targetUser.hireDate || null,
      leaveBalance: targetUser.leaveBalance || null,
      lineId: targetUser.lineId || null,
      lineIds: this._userLineIds(targetUser),
      productIds: targetUser.productIds || [],
      token: "impersonated_" + Date.now()
    };

    // Scoped data belongs to the previous identity; keeping it let the
    // admin-scoped master survive into the impersonated session (and back).
    if (window.AuthService && typeof window.AuthService.purgeScopedData === "function") window.AuthService.purgeScopedData();
    sessionStorage.removeItem("pharma_logged_out");
    sessionStorage.setItem("pharmaUser", JSON.stringify(targetSession));
    localStorage.setItem("pharmaUser", JSON.stringify(targetSession));
    localStorage.setItem("userRole", targetUser.role);
    localStorage.setItem("userId", targetUser.id);
    window.currentUser = targetSession;

    window.location.href = "index.html";
};
