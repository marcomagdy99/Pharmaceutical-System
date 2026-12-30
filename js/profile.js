/**
 * @file profile.js
 * @description Profile management module displaying user info and dynamically computing leave balances.
 */

const profileTranslations = {
  en: {
    upload_photo: "Upload Photo",
    role_rep: "Medical Rep",
    personal_info: "Personal Information",
    full_name: "Full Name",
    email: "Email",
    phone: "Phone",
    employee_code: "Employee Code",
    hire_date: "Hire Date",
    product_line: "Product Line",
    manager: "Manager",
    save_changes: "Save Changes",
    leave_balance: "Leave Balance",
    annual_leave: "Annual Leave",
    sick_leave: "Sick Leave",
    emergency_leave: "Emergency Leave",
    unpaid_leave: "Unpaid Leave",
    days: "Days",
    language: "Language",
    change_password: "Change Password",
    current_password: "Current Password",
    new_password: "New Password",
    confirm_password: "Confirm New Password",
    update_password: "Update Password",
    req_length: "At least 8 characters",
    req_upper: "At least one uppercase letter",
    req_number: "At least one number",
    managed_by_admin_hint: "Official personal & employee details are managed by the System Administrator or HR.",
    manage_users_link: "Manage in Users Module",
    photo_updated: "Profile photo updated successfully!",
    companyGovernanceTitle: "Company Field Governance & Policies",
    adminExclusive: "Admin Exclusive",
    companyGovernanceDesc: "Configure organizational policies that apply across all Medical Representatives and Managers in the field.",
    toggleGpsLabel: "Enforce GPS Location Verification for Visits",
    toggleGpsHint: "When enabled, reps must record visits within the clinic geofence. If rep disables GPS, an audit flag is reported to the manager.",
    gpsRadiusLabel: "Geofencing Validation Radius (Meters)",
    defaultDailyVisitsLabel: "Default Daily Visits Target (Total Visits/Day)",
    defaultDailyVisitsHint: "Company-wide standard daily visits quota per rep used in Monthly Record Analysis (SOPs).",
    minPmVisitsLabel: "Minimum Evening Visits (PM Visits/Day)",
    minPmVisitsHint: "Visits still count in Actual, but a day counts as a Daily Report Day in SOPs only when evening (PM) clinic visits reach this minimum.",
    workSchedulePolicyTitle: "Work Schedule & Weekly Rest Days",
    secondaryWeekendDayLabel: "Secondary Rest Day (Alongside Friday)",
    secondaryWeekendDayHint: "Friday is statutory rest day. Choose additional day off if applicable.",
    secondaryWeekendModeLabel: "Rest Day Coverage Mode",
    secondaryWeekendModeHint: "Full Day: complete day off. PM Only: AM work allowed, evening clinic quota exempted.",
    toggleThursdayWeekendLabel: "Designate Thursday as Official Weekend (Thursday & Friday)",
    toggleThursdayWeekendHint: "When enabled, Thursday is treated as an official day off alongside Friday across all visits, daily activities, and leave balances. If disabled, only Friday is the statutory rest day.",
    saveCompanyPolicies: "Save Company Policies",
    companyPoliciesSaved: "Company field policies updated successfully!",
    companyBrandingTitle: "Company Branding & Login Customization",
    companyBrandingDesc: "Customize the right-hand panel of the login screen with your company logo, slogan, description, and brand colors.",
    companyLogoLabel: "Company Brand Logo (Login Showcase)",
    uploadLogo: "Upload Logo",
    resetDefault: "Reset Default",
    logoConstraintHint: "PNG, JPG, or SVG. Auto-scaled & optimized to fit perfectly within standard 96x96 box without distortion.",
    taglineEnLabel: "Slogan / Tagline",
    descEnLabel: "Description",
    bannerThemeLabel: "Login Panel Theme Color & Gradient",
    saveBrandingSettings: "Save Branding Settings",
    brandingSettingsSaved: "Company branding & login appearance saved successfully!",
    approvalSequenceTitle: "Approval Sequence & Multi-Tier Workflows",
    approvalSequenceDesc: "Configure multi-tier authorization chains, manager escalations, and budget thresholds across operational modules.",
    wfCommTitle: "1. Commercial & Sales Services Workflow",
    wfMktTitle: "2. Marketing & Scientific Services Workflow",
    wfExpTitle: "3. Monthly Expense Claims Workflow",
    wfLeaveTitle: "4. Leaves & Vacations Workflow",
    wfPlansTitle: "5. Visit Plans Approval Workflow",
    wfRelocTitle: "6. Clinic GPS Relocation Workflow",
    btnSaveApprovalWorkflows: "Save Approval Sequence Workflows",
    approvalWorkflowsSaved: "Approval sequence workflows updated successfully!",
    sysMgmtTitle: "System Lifecycle & Data Management",
    sysMgmtDesc: "Manage system backups, database snapshots, and production launch transitions for organizational onboarding.",
    backupSectionTitle: "Database Snapshots & Disaster Recovery",
    backupSectionDesc: "Export a complete JSON archive of all catalog and operational data, or restore from a previous verified snapshot.",
    exportBackupBtn: "Export Full Database (JSON)",
    restoreBackupBtn: "Restore Database from Backup",
    goLiveCardTitle: "Official Production Launch (Go-Live)",
    goLiveCardDesc: "Transition the system from test/demo mode to real operational production. This will archive test records, prepare a clean slate for the company, and lock the system into active production mode.",
    launchProdBtn: "Launch Production",
    goLiveModalTitle: "Production Launch & Clean Slate",
    goLiveModalSubtitle: "Transition to Live Enterprise Environment",
    goLiveSafetyNotice: "Automatic Safety Net: A full backup JSON file of all current database records will be automatically downloaded to your computer before any data is cleared.",
    selectLaunchMode: "Select Launch Transition Mode:",
    optionKeepTitle: "Option A: Clear Test Records & Keep Company Setup (Recommended)",
    optionKeepDesc: "Use this if you already configured your real company employees, lines, products, and doctors, and want to wipe only test transactions before going live.",
    optionBlankTitle: "Option B: Complete Clean Slate for New Company (Blank Canvas)",
    optionBlankDesc: "Use this when delivering the software to a completely new client who wants to start from 0 records and upload their own rosters.",
    goLiveWarning: "Permanent Action: Once launched, this button will disappear forever and the system will remain in Active Production mode.",
    confirmLaunchBtn: "Confirm & Launch Production",
  },
};

document.addEventListener("DOMContentLoaded", () => {
  // Password changes are refused server-side while impersonating; say so up front.
  try {
    if (sessionStorage.getItem("impersonating_admin") || localStorage.getItem("impersonating_admin")) {
      const pf = document.getElementById("passwordForm");
      if (pf) {
        pf.querySelectorAll("input, button").forEach((el) => { el.disabled = true; });
        const note = document.createElement("p");
        note.textContent = "Password cannot be changed while impersonating a user. Exit impersonation first.";
        note.style.cssText = "color:#b45309;font-weight:600;margin:0 0 12px;";
        pf.prepend(note);
      }
    }
  } catch (e) {}
  if (window.translations) {
    Object.keys(profileTranslations).forEach((lang) => {
      if (!window.translations[lang]) window.translations[lang] = {};
      Object.assign(window.translations[lang], profileTranslations[lang]);
    });
  }

  const photoInput = document.getElementById("photoInput");
  const profileImagePreview = document.getElementById("profileImagePreview");
  const profileInitials = document.getElementById("profileInitials");

  if (photoInput) {
    photoInput.addEventListener("change", function (e) {
      const file = e.target.files[0];
      if (file) {
        if (!file.type.startsWith("image/")) {
          const msg = "Please select a valid image file.";
          if (typeof showToast === "function") showToast(msg, "warning");
          return;
        }
        if (file.size > 5 * 1024 * 1024) {
          const msg = "Image file is too large. Please select an image under 5MB.";
          if (typeof showToast === "function") showToast(msg, "warning");
          return;
        }

        const reader = new FileReader();
        reader.onerror = function () {
          if (typeof showToast === "function") showToast("Failed to read the selected image file.", "error");
          if (e && e.target) e.target.value = "";
        };
        reader.onload = function (ev) {
          const rawDataUrl = ev.target.result;
          const img = new Image();
          img.onerror = function () {
            if (typeof showToast === "function") showToast("Failed to read the selected image file.", "error");
            if (e && e.target) e.target.value = "";
          };
          img.onload = function () {
            // Compress hard before saving on the server: max 256px keeps the
            // stored photo around 20-30KB so it costs almost no DB space.
            const maxDim = 256;
            let width = img.width || maxDim;
            let height = img.height || maxDim;

            if (width > maxDim || height > maxDim) {
              if (width > height) {
                height = Math.round((height * maxDim) / width);
                width = maxDim;
              } else {
                width = Math.round((width * maxDim) / height);
                height = maxDim;
              }
            }

            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, width, height);
            ctx.drawImage(img, 0, 0, width, height);
            const photoData = canvas.toDataURL("image/jpeg", 0.8);

            if (profileImagePreview) {
              profileImagePreview.src = photoData;
              profileImagePreview.style.display = "block";
            }
            if (profileInitials) profileInitials.style.display = "none";
            if (e && e.target) e.target.value = "";

            // Marco, 2026-12-30: the photo lives on the server (compressed
            // small), so it follows the user to any device and the Topbar.
            const currentUser = (window.checkAuth && window.checkAuth()) || null;
            const jwt = (typeof sessionStorage !== "undefined" && sessionStorage.getItem("pharma_jwt")) ||
              (typeof localStorage !== "undefined" && localStorage.getItem("pharma_jwt"));
            if (!currentUser || !window.PHARMA_API_BASE || !jwt) {
              if (typeof showToast === "function") showToast("Session expired. Please log out and log back in.", "error");
              return;
            }
            fetch(`${window.PHARMA_API_BASE}/api/users/me`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
              body: JSON.stringify({ photoURL: photoData })
            }).then(async (res) => {
              const data = await res.json().catch(() => ({}));
              if (!res.ok) throw new Error(data.error || "Failed to save photo.");
              const rec = window.store && window.store.users && window.store.users.getById(currentUser.id);
              if (rec) rec.photoURL = photoData;
              if (typeof window.renderTopbar === "function") window.renderTopbar(true);
              const currentLang = (window.getCurrentLang && window.getCurrentLang()) || "en";
              const msg = (window.translations && window.translations[currentLang]?.photo_updated) ||
                "Profile photo updated successfully!";
              if (typeof showToast === "function") showToast(msg, "success");
            }).catch((err) => {
              if (typeof showToast === "function") showToast(err.message || "Failed to save photo.", "error");
            });
          };
          img.src = rawDataUrl;
        };
        reader.readAsDataURL(file);
      }
    });
  }

  function isSafeAssetUrl(url) {
    if (!url || typeof url !== "string") return false;
    const trimmed = url.trim();
    if (!trimmed) return false;
    if (/^https:\/\//i.test(trimmed) || /^http:\/\//i.test(trimmed)) return true;
    if (/^data:image\/(png|jpeg|jpg|gif|webp|svg\+xml);base64,/i.test(trimmed)) return true;
    if (/^[a-zA-Z0-9_.\-/]+$/.test(trimmed) && !trimmed.startsWith("//")) return true;
    return false;
  }
  window._isSafeProfileAssetUrl = isSafeAssetUrl;

  document
    .getElementById("personalInfoForm")
    ?.addEventListener("submit", (e) => {
      e.preventDefault();
    });

  let _pwdSubmitInFlight = false;
  document.getElementById("passwordForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (_pwdSubmitInFlight) return;
    const submitBtn = e.target.querySelector('button[type="submit"]');
    _pwdSubmitInFlight = true;
    if (submitBtn) submitBtn.disabled = true;
    try {
    
    const currentPass = document.getElementById("currentPassword")?.value || "";
    const newPass = document.getElementById("newPassword")?.value || "";
    const confirmPass = document.getElementById("confirmPassword")?.value || "";

    if (newPass.length < 8) {
      const msg = "Password must be at least 8 characters.";
      if (typeof showToast === "function") showToast(msg, "warning");
      return;
    }

    if (!/[A-Z]/.test(newPass)) {
      const msg = "Password must contain at least one uppercase letter (A-Z).";
      if (typeof showToast === "function") showToast(msg, "warning");
      return;
    }

    if (!/[0-9]/.test(newPass)) {
      const msg = "Password must contain at least one number (0-9).";
      if (typeof showToast === "function") showToast(msg, "warning");
      return;
    }

    if (newPass !== confirmPass) {
      const msg = "New password and confirmation do not match.";
      if (typeof showToast === "function") showToast(msg, "error");
      return;
    }

    const currentUser = (window.checkAuth && window.checkAuth()) || null;
    if (!currentUser || !currentUser.id || !window.store || !window.store.users) {
      if (typeof showToast === "function") showToast("Authentication or user store unavailable.", "error");
      return;
    }

    const userObj = window.store.users.getById(currentUser.id);
    if (!userObj) {
      if (typeof showToast === "function") showToast("User record not found.", "error");
      return;
    }

    if (typeof window.hashPassword !== "function") {
      if (typeof showToast === "function") showToast("Security hashing service unavailable. Please reload the page.", "error");
      return;
    }

    if (currentPass && newPass === currentPass) {
      if (typeof showToast === "function") showToast("New password must be different from your current password.", "warning");
      return;
    }

    const newHash = await window.hashPassword(newPass);
    if (userObj.passwordHash && newHash === userObj.passwordHash) {
      if (typeof showToast === "function") showToast("New password must be different from your current password.", "warning");
      return;
    }

    const isApiPwdMode = Boolean(window.USE_SUPABASE_BACKEND && window.PHARMA_API_BASE);
    // Update password via Backend API (Supabase) or legacy Firebase Auth
    if (isApiPwdMode) {
      if (!currentPass) {
        if (typeof showToast === "function") showToast("Current password is required.", "error");
        return;
      }
      const jwt = (typeof sessionStorage !== "undefined" && sessionStorage.getItem("pharma_jwt")) ||
        (typeof localStorage !== "undefined" && localStorage.getItem("pharma_jwt"));
      if (!jwt) {
        if (typeof showToast === "function") showToast("Session expired. Please log out and log back in.", "error");
        return;
      }
      try {
        const res = await fetch(`${window.PHARMA_API_BASE}/api/auth/password`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
          body: JSON.stringify({ currentPassword: currentPass, newPassword: newPass })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (typeof showToast === "function") showToast(data.error || "Failed to update password.", "error");
          return;
        }
      } catch (apiPwdErr) {
        if (typeof showToast === "function") showToast("Network error while updating password.", "error");
        return;
      }
    } else if (typeof firebase !== "undefined" && typeof firebase.auth === "function" && firebase.auth().currentUser) {
      if (!currentPass) {
        if (typeof showToast === "function") showToast("Current password is required.", "error");
        return;
      }
      try {
        const fbUser = firebase.auth().currentUser;
        const cred = firebase.auth.EmailAuthProvider.credential(fbUser.email || userObj.email, currentPass);
        await fbUser.reauthenticateWithCredential(cred);
        await fbUser.updatePassword(newPass);
      } catch (fbPwdErr) {
        const code = fbPwdErr && fbPwdErr.code ? String(fbPwdErr.code) : "";
        let msg = (fbPwdErr && fbPwdErr.message) ? fbPwdErr.message : "Failed to update password.";
        if (code === "auth/wrong-password" || code === "auth/invalid-credential") {
          msg = "Current password is incorrect.";
        } else if (code === "auth/requires-recent-login") {
          msg = "Session expired. Please log out and log back in before changing your password.";
        }
        if (typeof showToast === "function") showToast(msg, "error");
        return;
      }
    } else {
      if (!userObj.passwordHash && !userObj.password) {
        if (typeof showToast === "function") showToast("Current password verification unavailable. Please contact an administrator.", "error");
        return;
      }
      if (!currentPass) {
        if (typeof showToast === "function") showToast("Current password is required.", "error");
        return;
      }
      const checkHash = await window.hashPassword(currentPass);
      const hashMatches = userObj.passwordHash && checkHash === userObj.passwordHash;
      const legacyMatches = !userObj.passwordHash && userObj.password && userObj.password === currentPass;
      if (!hashMatches && !legacyMatches) {
        const msg = "Current password is incorrect.";
        if (typeof showToast === "function") showToast(msg, "error");
        return;
      }
    }

    if (isApiPwdMode) {
      delete userObj.passwordHash;
    } else {
      userObj.passwordHash = newHash;
    }
    delete userObj.password; // Never retain or re-store plaintext passwords
    userObj.mustChangePassword = false;
    window.store.users.save(userObj);

    const syncSessionStorage = (storage) => {
      try {
        const raw = storage.getItem("pharmaUser");
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed && parsed.id === userObj.id) {
          delete parsed.passwordHash;
          delete parsed.password;
          parsed.mustChangePassword = false;
          storage.setItem("pharmaUser", JSON.stringify(parsed));
        }
      } catch (err) {}
    };
    syncSessionStorage(sessionStorage);
    syncSessionStorage(localStorage);

    const successMsg = "Password updated successfully!";
    if (typeof showToast === "function") showToast(successMsg, "success");
    e.target.reset();
    const ind = document.getElementById("strengthIndicator");
    if (ind) ind.style.width = "0";
    document
      .querySelectorAll(".req-list li")
      .forEach((li) => li.classList.remove("valid"));
    } finally {
      _pwdSubmitInFlight = false;
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  const newPassword = document.getElementById("newPassword");
  const strengthIndicator = document.getElementById("strengthIndicator");
  const reqLength = document.getElementById("req-length");
  const reqUpper = document.getElementById("req-upper");
  const reqNumber = document.getElementById("req-number");

  if (newPassword) {
    newPassword.addEventListener("input", (e) => {
      const val = e.target.value;
      let score = 0;

      if (val.length >= 8) {
        score++;
        reqLength?.classList.add("valid");
      } else {
        reqLength?.classList.remove("valid");
      }

      if (/[A-Z]/.test(val)) {
        score++;
        reqUpper?.classList.add("valid");
      } else {
        reqUpper?.classList.remove("valid");
      }

      if (/[0-9]/.test(val)) {
        score++;
        reqNumber?.classList.add("valid");
      } else {
        reqNumber?.classList.remove("valid");
      }

      let width = "0%";
      let color = "var(--gray-200)";
      if (score === 1) {
        width = "33%";
        color = "var(--danger)";
      } else if (score === 2) {
        width = "66%";
        color = "var(--warning)";
      } else if (score === 3) {
        width = "100%";
        color = "var(--success)";
      }

      if (strengthIndicator) {
        strengthIndicator.style.width = width;
        strengthIndicator.style.background = color;
      }
    });
  }

  loadUserProfile();

  let _profileSyncTimer = null;
  document.addEventListener("pharma:storage:synced", (e) => {
    if (e.detail && e.detail.key === "pharma_master_data") {
      clearTimeout(_profileSyncTimer);
      _profileSyncTimer = setTimeout(() => {
        try { loadUserProfile(); } catch (_) {}
      }, 100);
    }
  });
});

/**
 * Computes employee rollover balance dynamically using centralized utility in app.js.
 * @param {string} userId - Employee ID.
 * @param {number} [targetYear] - Target year.
 * @returns {object} Rollover summary and balances.
 */
function _getProfileLeaveRollover(userId, targetYear) {
  if (typeof window !== "undefined" && typeof window.getEmployeeLeaveRollover === "function") {
    return window.getEmployeeLeaveRollover(userId, targetYear);
  }
  return {
    initialCarriedOver: 0,
    consumedFromRollover: 0,
    remainingRollover: 0,
    carriedOver: 0,
    isValid: false,
    isExpired: false,
    expiryDate: null,
    maxCap: 0,
    graceMonths: 0,
    consumedFromNewAnnual: 0,
  };
}

/**
 * Loads dynamic profile data and computes leave balances programmatically.
 */
function loadUserProfile() {
  const user = (window.requireAuth ? window.requireAuth() : (window.checkAuth && window.checkAuth())) || {};
  if (!user || !user.id) return;

  const allUsers = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users)) || [];
  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas)) || [];
  const allLines = (window.store && window.store.productLines ? window.store.productLines.getAll() : (window.MASTER_DATA && window.MASTER_DATA.productLines)) || [];
  const allLeaves = (window.store && window.store.leaves ? window.store.leaves.getAll() : (window.MASTER_DATA && window.MASTER_DATA.leaves)) || [];

  const freshUser = allUsers.find((u) => u.id === user.id) || user;
  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const displayName = freshUser.name || freshUser.nameAr || user.name || "";

  const profileNameDisplay = document.getElementById("profileNameDisplay");
  const fullName = document.getElementById("fullName");
  const email = document.getElementById("email");
  const phone = document.getElementById("phone");
  const empCodeInput = document.getElementById("empCodeInput");
  const hireDateInput = document.getElementById("hireDateInput");
  const productLineInput = document.getElementById("productLineInput");
  const managerInput = document.getElementById("managerInput");
  const profileInitials = document.getElementById("profileInitials");

  if (profileNameDisplay) profileNameDisplay.textContent = displayName;
  if (fullName) fullName.value = displayName;
  if (email) email.value = freshUser.email || user.email || "";
  if (phone) phone.value = freshUser.phone || user.phone || "";
  if (empCodeInput) empCodeInput.value = freshUser.employeeCode || freshUser.code || user.employeeCode || user.code || "—";
  if (hireDateInput) hireDateInput.value = freshUser.hireDate || user.hireDate || "";

  const profileRoleBadge = document.getElementById("profileRoleBadge");
  const profileEmpBadge = document.getElementById("profileEmpBadge");
  const profileAreaBadge = document.getElementById("profileAreaBadge");

  if (profileEmpBadge) profileEmpBadge.textContent = freshUser.employeeCode || freshUser.code || user.employeeCode || user.code || "—";

  const roleLabels = {
    medical_rep: "Medical Rep",
    district_manager: "District Manager",
    line_manager: "Line Manager",
    business_unit: "Business Unit Head",
    product_manager: "Product Manager",
    general_manager: "General Manager",
    admin: "System Admin",
    hr: "HR Manager"
  };
  const normRole = window.normalizeRole ? window.normalizeRole(freshUser.role || user.role) : String(freshUser.role || user.role || "").toLowerCase();
  if (profileRoleBadge) {
    profileRoleBadge.textContent = freshUser.title || user.title || roleLabels[normRole] || freshUser.role || user.role || "";
  }

  const userAreaIdSet = new Set(
    [freshUser.areaId, ...(Array.isArray(freshUser.areaIds) ? freshUser.areaIds : [])].filter(Boolean)
  );
  const matchedAreas = allAreas.filter((a) => a && (userAreaIdSet.has(a.id) || a.repId === freshUser.id));
  if (profileAreaBadge) {
    profileAreaBadge.textContent = matchedAreas.length > 0
      ? matchedAreas.map((a) => `${a.name}${a.code ? ` (${a.code})` : ""}`).join(", ")
      : "Headquarters";
  }

  const userLinesList = typeof window.getUserLines === "function"
    ? window.getUserLines(freshUser.id)
    : allLines.filter((l) => l.id === freshUser.lineId || (Array.isArray(freshUser.lineIds) && freshUser.lineIds.includes(l.id)));
  if (productLineInput) {
    productLineInput.value = userLinesList.length > 0 ? userLinesList.map((l) => l.name).filter(Boolean).join(", ") : "All Product Lines";
  }

  const activeManagerId = freshUser.managerId || freshUser.dmId || user.managerId || user.dmId;
  const manager = activeManagerId ? allUsers.find((u) => u.id === activeManagerId) : null;
  if (managerInput) {
    if (manager) {
      const mgrNormRole = window.normalizeRole ? window.normalizeRole(manager.role) : String(manager.role || "").toLowerCase();
      const managerRole = roleLabels[mgrNormRole] || manager.title || manager.role || "";
      const managerLine = allLines.find((l) => l.id === manager.lineId || (Array.isArray(manager.lineIds) && manager.lineIds.includes(l.id)));
      const lineSuffix = managerLine ? ` - ${managerLine.name}` : "";
      const roleText = managerRole ? ` (${managerRole}${lineSuffix})` : "";
      managerInput.value = `${manager.name}${roleText}`;
    } else {
      managerInput.value = "Executive Management";
    }
  }

  if (profileInitials && displayName.trim()) {
    const parts = displayName.trim().split(/\s+/);
    let inits = parts[0] ? parts[0][0] : "";
    if (parts.length > 1 && parts[parts.length - 1]) inits += parts[parts.length - 1][0];
    profileInitials.textContent = inits.toUpperCase();
  }

  const profileImagePreview = document.getElementById("profileImagePreview");
  const storedPhoto = freshUser.photoURL || user.photoURL ||
    localStorage.getItem("user_photo_" + (user.id || user.employeeCode || "current"));
  if (storedPhoto && storedPhoto.startsWith("data:image/") && profileImagePreview) {
    profileImagePreview.src = storedPhoto;
    profileImagePreview.style.display = "block";
    if (profileInitials) profileInitials.style.display = "none";
  }


  const isUserAdmin = typeof window.isAdmin === "function" ? window.isAdmin(user) : normRole === "admin";
  const adminShortcut = document.getElementById("adminManageUsersShortcut");
  if (adminShortcut) {
    adminShortcut.style.display = isUserAdmin ? "block" : "none";
  }

  // Dynamic leave balances calculation synchronized with store leaves & rollover policy
  const sysNow = typeof window.getSystemDate === "function" ? window.getSystemDate() : new Date();
  const currentYearNum = sysNow.getFullYear();
  const currentYearStr = String(currentYearNum);
  const yearStartStr = `${currentYearStr}-01-01`;
  const yearEndStr = `${currentYearStr}-12-31`;
  const approvedLeaves = allLeaves.filter((l) => {
    if (!l || l.userId !== user.id || String(l.status || "").toLowerCase() !== "approved") return false;
    const sStr = l.startDate ? String(l.startDate).slice(0, 10) : "";
    const eStr = l.endDate ? String(l.endDate).slice(0, 10) : sStr;
    if (!sStr) return true;
    return sStr <= yearEndStr && eStr >= yearStartStr;
  });
  const used = { annual: 0, sick: 0, emergency: 0, unpaid: 0 };
  approvedLeaves.forEach((l) => {
    const parsedDays = l.days !== undefined && l.days !== null && l.days !== "" ? parseFloat(l.days) : NaN;
    let d = !isNaN(parsedDays) ? parsedDays : (l.dayDuration === "half" || l.type === "half_day" ? 0.5 : 1);
    const sStr = l.startDate ? String(l.startDate).slice(0, 10) : "";
    const eStr = l.endDate ? String(l.endDate).slice(0, 10) : sStr;
    if (sStr && eStr && (sStr.slice(0, 4) !== currentYearStr || eStr.slice(0, 4) !== currentYearStr)) {
      const sMs = new Date(`${sStr}T12:00:00`).getTime();
      const eMs = new Date(`${eStr}T12:00:00`).getTime();
      const cStart = Math.max(sMs, new Date(`${yearStartStr}T12:00:00`).getTime());
      const cEnd = Math.min(eMs, new Date(`${yearEndStr}T12:00:00`).getTime());
      if (!isNaN(sMs) && !isNaN(eMs) && eMs >= sMs && cEnd >= cStart) {
        const totalSpan = Math.round((eMs - sMs) / 86400000) + 1;
        const inYearSpan = Math.round((cEnd - cStart) / 86400000) + 1;
        d = totalSpan > 0 ? Math.round((d * (inYearSpan / totalSpan)) * 2) / 2 : 0;
      } else {
        d = 0;
      }
    }
    const effectiveType = l.type === "half_day" ? (l.subType || "annual") : l.type;
    if (effectiveType === "annual") used.annual += d;
    else if (effectiveType === "sick") used.sick += d;
    else if (effectiveType === "emergency" || effectiveType === "casual") used.emergency += d;
    else if (effectiveType === "unpaid") used.unpaid += d;
  });

  const userBalance = freshUser.leaveBalance || user.leaveBalance || {};
  const rollover = _getProfileLeaveRollover(user.id);
  const isWithinGrace = rollover && rollover.isValid;
  const baseAnnual = userBalance.annual !== undefined ? Number(userBalance.annual) : 21;
  const activeAnnualTotal = isWithinGrace ? (baseAnnual + (rollover.initialCarriedOver || 0)) : baseAnnual;

  // After grace period ends, days consumed from rollover are not charged against new annual quota
  if (rollover && !isWithinGrace && rollover.initialCarriedOver > 0) {
    used.annual = rollover.consumedFromNewAnnual || 0;
  }

  const totals = {
    annual: activeAnnualTotal,
    sick: userBalance.sick !== undefined ? Number(userBalance.sick) : 7,
    emergency: userBalance.emergency !== undefined ? Number(userBalance.emergency) : (userBalance.casual !== undefined ? Number(userBalance.casual) : 6),
    unpaid: userBalance.unpaid || 0
  };
  const daysSuffix = "Days";

  const updateLeaveEl = (textId, progId, usedVal, totalVal, badgeHtml = "") => {
    const textEl = document.getElementById(textId);
    const progEl = document.getElementById(progId);
    if (textEl) {
      textEl.innerHTML = `${usedVal} / ${totalVal} <span>${daysSuffix}</span>${badgeHtml}`;
    }
    if (progEl) {
      const pct = totalVal > 0 ? Math.min(100, Math.round((usedVal / totalVal) * 100)) : 0;
      progEl.style.width = `${pct}%`;
    }
  };

  const rolloverBadge = (rollover && isWithinGrace && rollover.initialCarriedOver > 0)
    ? ` <span class="badge bg-success-subtle text-success border ms-1" style="font-size:0.75rem; vertical-align:middle;">+${rollover.carriedOver} Rollover</span>`
    : "";

  updateLeaveEl("annualLeaveText", "annualLeaveProgress", used.annual, totals.annual, rolloverBadge);
  updateLeaveEl("sickLeaveText", "sickLeaveProgress", used.sick, totals.sick);
  updateLeaveEl("emergencyLeaveText", "emergencyLeaveProgress", used.emergency, totals.emergency);

  const unpaidText = document.getElementById("unpaidLeaveText");
  const unpaidProg = document.getElementById("unpaidLeaveProgress");
  if (unpaidText) unpaidText.innerHTML = `${used.unpaid} <span>${daysSuffix}</span>`;
  if (unpaidProg) unpaidProg.style.width = used.unpaid > 0 ? "100%" : "0%";

  const adminSysCard = document.getElementById("adminSystemManagementCard");
  if (adminSysCard) {
    const isUserAdmin = typeof window.isAdmin === "function" ? window.isAdmin(user) : (user && String(user.role).toLowerCase() === "admin");
    if (isUserAdmin) {
      adminSysCard.style.display = "block";
      renderSystemManagementCard();
    } else {
      adminSysCard.style.display = "none";
    }
  }

  const adminCompanyCard = document.getElementById("adminCompanySettingsCard");
  if (adminCompanyCard) {
    const isUserAdmin = typeof window.isAdmin === "function" ? window.isAdmin(user) : (user && String(user.role).toLowerCase() === "admin");
    if (isUserAdmin) {
      adminCompanyCard.style.display = "block";
      const currentSettings = ((window.store && window.store.companySettings)
        ? window.store.companySettings.get()
        : { requireGpsValidation: true, gpsMaxDistanceMeters: 200, minPmVisitsPerDay: 4 }) || {};

      const toggleInput = document.getElementById("toggleGpsValidation");
      const radiusInput = document.getElementById("gpsMaxRadiusInput");
      const minPmInput = document.getElementById("minPmVisitsInput");
      const rolloverToggle = document.getElementById("toggleLeaveRollover");
      const rolloverGrace = document.getElementById("leaveRolloverGraceSelect");
      const rolloverMax = document.getElementById("leaveRolloverMaxDaysInput");
      const rolloverOpts = document.getElementById("leaveRolloverOptionsContainer");
      const thursdayToggle = document.getElementById("toggleThursdayWeekend");

      const backlogSelect = document.getElementById("visitBacklogLimitSelect");
      const expirySelect = document.getElementById("plannedVisitExpirySelect");

      const secondaryDaySelect = document.getElementById("secondaryWeekendDaySelect");
      const secondaryModeSelect = document.getElementById("secondaryWeekendModeSelect");
      const secondaryModeGroup = document.getElementById("secondaryWeekendModeGroup");

      if (toggleInput) toggleInput.checked = !!currentSettings.requireGpsValidation;
      const conflictToggle = document.getElementById("toggleVisitTimeConflict");
      if (conflictToggle) conflictToggle.checked = currentSettings.enforceVisitTimeConflict !== false;
      if (radiusInput) radiusInput.value = currentSettings.gpsMaxDistanceMeters !== undefined ? currentSettings.gpsMaxDistanceMeters : 200;
      const defaultDailyInput = document.getElementById("defaultDailyVisitsTargetInput");
      if (defaultDailyInput) defaultDailyInput.value = currentSettings.defaultDailyVisitsTarget !== undefined ? currentSettings.defaultDailyVisitsTarget : 8;
      if (minPmInput) minPmInput.value = currentSettings.minPmVisitsPerDay !== undefined ? currentSettings.minPmVisitsPerDay : 4;

      // Weekend Policy: backwards compatibility with isThursdayWeekend
      let secDay = currentSettings.secondaryWeekendDay;
      if (!secDay) {
        secDay = currentSettings.isThursdayWeekend ? "thursday" : "none";
      }
      if (secondaryDaySelect) secondaryDaySelect.value = secDay;
      if (secondaryModeSelect) secondaryModeSelect.value = currentSettings.secondaryWeekendMode || "full_day";
      if (secondaryModeGroup) secondaryModeGroup.style.display = secDay === "none" ? "none" : "block";

      if (thursdayToggle) thursdayToggle.checked = secDay === "thursday";
      if (backlogSelect) backlogSelect.value = String(currentSettings.visitBacklogLimitDays !== undefined ? currentSettings.visitBacklogLimitDays : 2);
      if (expirySelect) expirySelect.value = String(currentSettings.plannedVisitExpiryDays !== undefined ? currentSettings.plannedVisitExpiryDays : 7);
      const missingDeductionInput = document.getElementById("missingDaysTargetDeductionInput");
      if (missingDeductionInput) missingDeductionInput.value = currentSettings.missingDaysTargetDeduction !== undefined ? currentSettings.missingDaysTargetDeduction : 0;

      const allowRollover = currentSettings.allowLeaveRollover !== false;
      if (rolloverToggle) rolloverToggle.checked = allowRollover;
      if (rolloverGrace) rolloverGrace.value = String(currentSettings.leaveRolloverGraceMonths !== undefined ? currentSettings.leaveRolloverGraceMonths : 3);
      if (rolloverMax) rolloverMax.value = currentSettings.leaveRolloverMaxDays !== undefined ? currentSettings.leaveRolloverMaxDays : 5;
      if (rolloverOpts) rolloverOpts.style.display = allowRollover ? "block" : "none";
      renderTargetPrivateDefaults(currentSettings);
    } else {
      adminCompanyCard.style.display = "none";
    }
  }

  const adminBrandingCard = document.getElementById("adminBrandingCard");
  if (adminBrandingCard) {
    const isUserAdmin = typeof window.isAdmin === "function" ? window.isAdmin(user) : (user && String(user.role).toLowerCase() === "admin");
    if (isUserAdmin) {
      adminBrandingCard.style.display = "block";
      const currentSettings = ((window.store && window.store.companySettings)
        ? window.store.companySettings.get()
        : {}) || {};
      const branding = currentSettings.branding || {
        logoUrl: "images/pharma-icon-192.png",
        taglineEn: "Empowering Medical Representatives",
        
        descEn: "Streamline your workflow, manage relationships, and drive performance with our comprehensive CRM solution.",
        
        gradient: "linear-gradient(135deg, #0d6efd 0%, #4dabf7 100%)"
      };

      const rawLogo = branding.logoUrl || "images/pharma-icon-192.png";
      currentBrandLogoData = (typeof window._isSafeProfileAssetUrl === "function" && window._isSafeProfileAssetUrl(rawLogo))
        ? rawLogo
        : "images/pharma-icon-192.png";
      const previewEl = document.getElementById("brandLogoPreview");
      if (previewEl) previewEl.src = currentBrandLogoData;

      const previewBox = document.getElementById("brandLogoPreviewContainer");
      if (previewBox && branding.gradient) previewBox.style.background = branding.gradient;

      const taglineEn = document.getElementById("brandTaglineEn");
      const descEn = document.getElementById("brandDescEn");
      const gradInput = document.getElementById("brandGradientValue");

      if (taglineEn) taglineEn.value = branding.taglineEn || branding.taglineAr || "";
      if (descEn) descEn.value = branding.descEn || branding.descAr || "";
      if (gradInput) gradInput.value = branding.gradient || "linear-gradient(135deg, #0d6efd 0%, #4dabf7 100%)";

      document.querySelectorAll(".gradient-preset-btn").forEach((btn) => {
        if (btn.getAttribute("data-gradient") === branding.gradient) {
          btn.classList.add("active");
        } else {
          btn.classList.remove("active");
        }
      });
      syncCustomGradientInputsFromCss(branding.gradient || "linear-gradient(135deg, #0d6efd 0%, #4dabf7 100%)");
    } else {
      adminBrandingCard.style.display = "none";
    }
  }

  const adminApprovalCard = document.getElementById("adminApprovalSequenceCard");
  if (adminApprovalCard) {
    const isUserAdmin = typeof window.isAdmin === "function" ? window.isAdmin(user) : (user && String(user.role).toLowerCase() === "admin");
    if (isUserAdmin) {
      adminApprovalCard.style.display = "block";
      loadApprovalWorkflows();
    } else {
      adminApprovalCard.style.display = "none";
    }
  }
}

function loadApprovalWorkflows() {
  const workflows = (window.WorkflowEngine && typeof window.WorkflowEngine.getWorkflows === "function")
    ? window.WorkflowEngine.getWorkflows()
    : ((window.store && window.store.companySettings && (window.store.companySettings.get() || {}).approvalWorkflows) || {});

  const comm = workflows.commercialServices || {};
  const mkt = workflows.marketingServices || {};
  const exp = workflows.expenses || {};
  const lvs = workflows.leaves || {};
  const pln = workflows.plans || {};
  const rel = workflows.relocation || {};

  // Commercial Services
  const wfCommDm = document.getElementById("wf_comm_dm");
  const wfCommLm = document.getElementById("wf_comm_lm");
  const wfCommBu = document.getElementById("wf_comm_bu");
  const wfCommThreshold = document.getElementById("wf_comm_bu_threshold");
  const wfCommSkip = document.getElementById("wf_comm_skip");

  if (wfCommDm) wfCommDm.checked = comm.requireDm !== false;
  if (wfCommLm) wfCommLm.checked = comm.requireLm !== false;
  if (wfCommBu) wfCommBu.checked = comm.requireBu !== false;
  if (wfCommThreshold) wfCommThreshold.value = comm.buThresholdAmount !== undefined && comm.buThresholdAmount !== null ? comm.buThresholdAmount : 5000;
  if (wfCommSkip) wfCommSkip.checked = comm.autoSkipSubmitterRole !== false;

  const commMode = comm.buThresholdMode || "all";
  const commRadios = document.querySelectorAll('input[name="wf_comm_bu_mode"]');
  commRadios.forEach((r) => { r.checked = (r.value === commMode); });

  // Marketing Services
  const wfMktPm = document.getElementById("wf_mkt_pm");
  const wfMktDm = document.getElementById("wf_mkt_dm");
  const wfMktLm = document.getElementById("wf_mkt_lm");
  const wfMktBu = document.getElementById("wf_mkt_bu");
  const wfMktThreshold = document.getElementById("wf_mkt_bu_threshold");

  if (wfMktPm) wfMktPm.checked = mkt.requirePm !== false;
  if (wfMktDm) wfMktDm.checked = !!mkt.requireDm;
  if (wfMktLm) wfMktLm.checked = !!mkt.requireLm;
  if (wfMktBu) wfMktBu.checked = mkt.requireBu !== false;
  if (wfMktThreshold) wfMktThreshold.value = mkt.buThresholdAmount !== undefined && mkt.buThresholdAmount !== null ? mkt.buThresholdAmount : 10000;

  const mktMode = mkt.buThresholdMode || "all";
  const mktRadios = document.querySelectorAll('input[name="wf_mkt_bu_mode"]');
  mktRadios.forEach((r) => { r.checked = (r.value === mktMode); });

  // Expenses
  const wfExpDm = document.getElementById("wf_exp_dm");
  const wfExpLm = document.getElementById("wf_exp_lm");
  const wfExpHr = document.getElementById("wf_exp_hr");
  const wfExpDisburse = document.getElementById("wf_exp_disburse");
  const wfExpBuEnabled = document.getElementById("wf_exp_bu_threshold_enabled");
  const wfExpThreshold = document.getElementById("wf_exp_bu_threshold");

  if (wfExpDm) wfExpDm.checked = exp.requireDm !== false;
  if (wfExpLm) wfExpLm.checked = exp.requireLm !== false;
  if (wfExpHr) wfExpHr.checked = exp.requireHr !== false;
  if (wfExpDisburse) wfExpDisburse.checked = exp.requireDisbursement !== false;
  if (wfExpBuEnabled) wfExpBuEnabled.checked = !!exp.requireBuThreshold;
  if (wfExpThreshold) wfExpThreshold.value = exp.buThresholdAmount !== undefined && exp.buThresholdAmount !== null ? exp.buThresholdAmount : 10000;

  // Leaves
  const wfLeaveDm = document.getElementById("wf_leave_dm");
  const wfLeaveLm = document.getElementById("wf_leave_lm");
  const wfLeaveBu = document.getElementById("wf_leave_bu");
  const wfLeaveHr = document.getElementById("wf_leave_hr");

  if (wfLeaveDm) wfLeaveDm.checked = lvs.requireDm !== false;
  if (wfLeaveLm) wfLeaveLm.checked = lvs.requireLm !== false;
  if (wfLeaveBu) wfLeaveBu.checked = !!lvs.requireBu;
  if (wfLeaveHr) wfLeaveHr.checked = lvs.requireHr !== false;

  // Plans
  const wfPlanDm = document.getElementById("wf_plan_dm");
  const wfPlanLm = document.getElementById("wf_plan_lm");
  const wfPlanBu = document.getElementById("wf_plan_bu");

  if (wfPlanDm) wfPlanDm.checked = pln.requireDm !== false;
  if (wfPlanLm) wfPlanLm.checked = !!pln.requireLm;
  if (wfPlanBu) wfPlanBu.checked = !!pln.requireBu;

  // Relocation
  const wfRelocDm = document.getElementById("wf_reloc_dm");
  const wfRelocLm = document.getElementById("wf_reloc_lm");
  const wfRelocBu = document.getElementById("wf_reloc_bu");

  if (wfRelocDm) wfRelocDm.checked = rel.requireDm !== false;
  if (wfRelocLm) wfRelocLm.checked = !!rel.requireLm;
  if (wfRelocBu) wfRelocBu.checked = !!rel.requireBu;

  if (typeof window.toggleCommBuOptions === "function") window.toggleCommBuOptions();
  if (typeof window.onCommBuModeChange === "function") window.onCommBuModeChange();
  if (typeof window.toggleMktBuOptions === "function") window.toggleMktBuOptions();
  if (typeof window.onMktBuModeChange === "function") window.onMktBuModeChange();
  if (typeof window.toggleExpBuThreshold === "function") window.toggleExpBuThreshold();
}

window.loadApprovalWorkflows = loadApprovalWorkflows;

window.toggleCommBuOptions = function() {
  const chk = document.getElementById("wf_comm_bu");
  const container = document.getElementById("commBuOptionsContainer");
  if (container) container.style.display = (chk && chk.checked) ? "block" : "none";
};

window.onCommBuModeChange = function() {
  const checked = document.querySelector('input[name="wf_comm_bu_mode"]:checked');
  const wrap = document.getElementById("commBuThresholdWrap");
  if (wrap) wrap.style.display = (checked && checked.value === "threshold") ? "inline-flex" : "none";
};

window.toggleMktBuOptions = function() {
  const chk = document.getElementById("wf_mkt_bu");
  const container = document.getElementById("mktBuOptionsContainer");
  if (container) container.style.display = (chk && chk.checked) ? "block" : "none";
};

window.onMktBuModeChange = function() {
  const checked = document.querySelector('input[name="wf_mkt_bu_mode"]:checked');
  const wrap = document.getElementById("mktBuThresholdWrap");
  if (wrap) wrap.style.display = (checked && checked.value === "threshold") ? "inline-flex" : "none";
};

window.toggleExpBuThreshold = function() {
  const chk = document.getElementById("wf_exp_bu_threshold_enabled");
  const wrap = document.getElementById("expBuThresholdWrap");
  if (wrap) wrap.style.display = (chk && chk.checked) ? "inline-flex" : "none";
};

window.handleSaveApprovalWorkflows = async function(e) {
  if (e) e.preventDefault();
  const user = (window.checkAuth && window.checkAuth()) || {};
  const isUserAdmin = typeof window.isAdmin === "function" ? window.isAdmin(user) : (user && String(user.role).toLowerCase() === "admin");
  if (!isUserAdmin) {
    if (typeof showToast === "function") showToast("Access Denied: Admins only.", "error");
    return;
  }

  const commBuModeRadio = document.querySelector('input[name="wf_comm_bu_mode"]:checked');
  const mktBuModeRadio = document.querySelector('input[name="wf_mkt_bu_mode"]:checked');

  const parseNonNegInt = (id, fallback) => {
    const raw = document.getElementById(id)?.value;
    if (raw === undefined || raw === null || String(raw).trim() === "") return fallback;
    const n = parseInt(raw, 10);
    return isNaN(n) ? fallback : Math.max(0, n);
  };

  const prevWorkflows = (window.store && window.store.companySettings)
    ? (window.store.companySettings.get().approvalWorkflows || {}) : {};
  const approvalWorkflows = {
    ...prevWorkflows,
    commercialServices: {
      ...(prevWorkflows.commercialServices || {}),
      requireDm: !!document.getElementById("wf_comm_dm")?.checked,
      requireLm: !!document.getElementById("wf_comm_lm")?.checked,
      requireBu: !!document.getElementById("wf_comm_bu")?.checked,
      buThresholdMode: commBuModeRadio ? commBuModeRadio.value : "all",
      buThresholdAmount: parseNonNegInt("wf_comm_bu_threshold", 5000),
      autoSkipSubmitterRole: !!document.getElementById("wf_comm_skip")?.checked,
    },
    marketingServices: {
      ...(prevWorkflows.marketingServices || {}),
      requirePm: !!document.getElementById("wf_mkt_pm")?.checked,
      requireDm: !!document.getElementById("wf_mkt_dm")?.checked,
      requireLm: !!document.getElementById("wf_mkt_lm")?.checked,
      requireBu: !!document.getElementById("wf_mkt_bu")?.checked,
      buThresholdMode: mktBuModeRadio ? mktBuModeRadio.value : "all",
      buThresholdAmount: parseNonNegInt("wf_mkt_bu_threshold", 10000),
      autoSkipSubmitterRole: true,
    },
    expenses: {
      ...(prevWorkflows.expenses || {}),
      requireDm: !!document.getElementById("wf_exp_dm")?.checked,
      requireLm: !!document.getElementById("wf_exp_lm")?.checked,
      requireHr: !!document.getElementById("wf_exp_hr")?.checked,
      requireDisbursement: !!document.getElementById("wf_exp_disburse")?.checked,
      requireBuThreshold: !!document.getElementById("wf_exp_bu_threshold_enabled")?.checked,
      buThresholdAmount: parseNonNegInt("wf_exp_bu_threshold", 10000),
      autoSkipSubmitterRole: true,
    },
    leaves: {
      ...(prevWorkflows.leaves || {}),
      requireDm: !!document.getElementById("wf_leave_dm")?.checked,
      requireLm: !!document.getElementById("wf_leave_lm")?.checked,
      requireBu: !!document.getElementById("wf_leave_bu")?.checked,
      requireHr: !!document.getElementById("wf_leave_hr")?.checked,
      autoSkipSubmitterRole: true,
    },
    plans: {
      ...(prevWorkflows.plans || {}),
      requireDm: !!document.getElementById("wf_plan_dm")?.checked,
      requireLm: !!document.getElementById("wf_plan_lm")?.checked,
      requireBu: !!document.getElementById("wf_plan_bu")?.checked,
    },
    relocation: {
      ...(prevWorkflows.relocation || {}),
      requireDm: !!document.getElementById("wf_reloc_dm")?.checked,
      requireLm: !!document.getElementById("wf_reloc_lm")?.checked,
      requireBu: !!document.getElementById("wf_reloc_bu")?.checked,
    },
  };

  if (window.store && window.store.companySettings) {
    const updatedSettings = window.store.companySettings.update({
      approvalWorkflows: approvalWorkflows,
    });
    try {
      localStorage.setItem("pharma_company_settings", JSON.stringify(updatedSettings));
    } catch (err) {}
  }

  if (typeof window.pushLocalToCloud === "function") {
    await window.pushLocalToCloud(true);
  }

  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const t = profileTranslations[lang] || profileTranslations.en;
  if (window.__saveFailed || window.__masterPushDirty) {
    showToast((window.__saveFailed && window.__saveFailed.message) || "Saved locally only — server sync failed.", "error");
    return;
  }
  const msg = t.approvalWorkflowsSaved || "Approval sequence workflows updated successfully!";

  showToast(msg, "success");
};

window.onToggleLeaveRolloverChange = function() {
  const toggle = document.getElementById("toggleLeaveRollover");
  const opts = document.getElementById("leaveRolloverOptionsContainer");
  if (toggle && opts) {
    opts.style.display = toggle.checked ? "block" : "none";
  }
};

window.onSecondaryWeekendChange = function() {
  const daySelect = document.getElementById("secondaryWeekendDaySelect");
  const modeGroup = document.getElementById("secondaryWeekendModeGroup");
  if (daySelect && modeGroup) {
    modeGroup.style.display = daySelect.value === "none" ? "none" : "block";
  }
};

function renderTargetPrivateDefaults(settings) {
  const container = document.getElementById("targetPrivateDefaultsContainer");
  if (!container) return;
  const lines = (window.store && window.store.productLines ? window.store.productLines.getAll() : (window.MASTER_DATA && window.MASTER_DATA.productLines) || []);
  const defaults = (settings && settings.targetPrivatePercentByLine) || {};
  container.replaceChildren();
  lines.forEach((line) => {
    const group = document.createElement("div");
    group.className = "form-group";
    const label = document.createElement("label");
    label.className = "form-label";
    label.style.cssText = "font-size: 0.85rem; font-weight: 600;";
    label.textContent = line.name + " — Private %";
    const wrap = document.createElement("div");
    wrap.style.cssText = "display: flex; align-items: center; gap: 8px;";
    const input = document.createElement("input");
    input.type = "number";
    input.className = "form-control target-private-default-input";
    input.dataset.lineId = line.id;
    input.min = "0"; input.max = "100"; input.step = "0.5";
    input.placeholder = "e.g. 60";
    if (defaults[line.id] !== undefined && defaults[line.id] !== null) input.value = defaults[line.id];
    const pct = document.createElement("span");
    pct.style.cssText = "font-weight: 700; color: var(--gray-600);";
    pct.textContent = "%";
    wrap.append(input, pct);
    group.append(label, wrap);
    container.appendChild(group);
  });
}

function collectTargetPrivateDefaults() {
  const out = {};
  let invalid = false;
  document.querySelectorAll(".target-private-default-input").forEach((input) => {
    const raw = String(input.value || "").trim();
    if (raw === "") return;
    const val = parseFloat(raw);
    if (!Number.isFinite(val) || val < 0 || val > 100) { invalid = true; return; }
    out[input.dataset.lineId] = val;
  });
  return invalid ? null : out;
}

async function handleSaveCompanySettings(e) {
  if (e) e.preventDefault();
  const user = (window.checkAuth && window.checkAuth()) || {};
  const isUserAdmin = typeof window.isAdmin === "function" ? window.isAdmin(user) : (user && String(user.role).toLowerCase() === "admin");
  if (!isUserAdmin) {
    if (typeof showToast === "function") showToast("Access Denied: Admins only.", "error");
    return;
  }
  const toggleInput = document.getElementById("toggleGpsValidation");
  const radiusInput = document.getElementById("gpsMaxRadiusInput");
  const minPmInput = document.getElementById("minPmVisitsInput");
  const rolloverToggle = document.getElementById("toggleLeaveRollover");
  const rolloverGrace = document.getElementById("leaveRolloverGraceSelect");
  const rolloverMax = document.getElementById("leaveRolloverMaxDaysInput");
  const secondaryDaySelect = document.getElementById("secondaryWeekendDaySelect");
  const secondaryModeSelect = document.getElementById("secondaryWeekendModeSelect");
  const backlogSelect = document.getElementById("visitBacklogLimitSelect");
  const expirySelect = document.getElementById("plannedVisitExpirySelect");

  const requireGpsValidation = toggleInput ? toggleInput.checked : true;
  const conflictToggleEl = document.getElementById("toggleVisitTimeConflict");
  const enforceVisitTimeConflict = conflictToggleEl ? conflictToggleEl.checked : true;
  const parsedRadius = radiusInput ? parseInt(radiusInput.value, 10) : NaN;
  const gpsMaxDistanceMeters = !isNaN(parsedRadius) ? Math.min(2000, Math.max(50, parsedRadius)) : 200;
  const defaultDailyInput = document.getElementById("defaultDailyVisitsTargetInput");
  const parsedDaily = defaultDailyInput ? parseFloat(defaultDailyInput.value) : NaN;
  const defaultDailyVisitsTarget = !isNaN(parsedDaily) ? Math.min(30, Math.max(1, parsedDaily)) : 8;
  const parsedMinPm = minPmInput ? parseInt(minPmInput.value, 10) : NaN;
  const minPmVisitsPerDay = !isNaN(parsedMinPm) ? Math.min(20, Math.max(0, parsedMinPm)) : 4;
  const allowLeaveRollover = rolloverToggle ? rolloverToggle.checked : true;
  const parsedGrace = rolloverGrace ? parseInt(rolloverGrace.value, 10) : NaN;
  const leaveRolloverGraceMonths = !isNaN(parsedGrace) ? Math.max(0, parsedGrace) : 3;
  const parsedMaxDays = rolloverMax ? parseInt(rolloverMax.value, 10) : NaN;
  const leaveRolloverMaxDays = !isNaN(parsedMaxDays) ? Math.max(0, parsedMaxDays) : 5;

  const thursdayToggle = document.getElementById("toggleThursdayWeekend");
  const secondaryWeekendDay = secondaryDaySelect
    ? secondaryDaySelect.value
    : (thursdayToggle ? (thursdayToggle.checked ? "thursday" : "none") : "saturday");
  const secondaryWeekendMode = secondaryModeSelect ? secondaryModeSelect.value : "full_day";
  const isThursdayWeekend = secondaryWeekendDay === "thursday";

  const visitBacklogLimitDays = backlogSelect ? Math.max(0, parseInt(backlogSelect.value, 10) || 0) : 2;
  const targetPrivatePercentByLine = collectTargetPrivateDefaults();
  if (targetPrivatePercentByLine === null) {
    if (typeof showToast === "function") showToast("Private % defaults must be between 0 and 100.", "error");
    return;
  }
  const plannedVisitExpiryDays = expirySelect ? Math.max(1, parseInt(expirySelect.value, 10) || 7) : 7;
  const missingDeductionInput = document.getElementById("missingDaysTargetDeductionInput");
  const parsedMissingDeduction = missingDeductionInput ? parseFloat(missingDeductionInput.value) : NaN;
  if (missingDeductionInput && (!Number.isFinite(parsedMissingDeduction) || parsedMissingDeduction < 0 || parsedMissingDeduction > 31)) {
    if (typeof showToast === "function") showToast("Missing Days Target F.D Deduction must be between 0 and 31 days.", "error");
    return;
  }
  const missingDaysTargetDeduction = Number.isFinite(parsedMissingDeduction)
    ? Math.round(parsedMissingDeduction * 10) / 10
    : 0;

  const rawPrev = ((window.store && window.store.companySettings)
    ? window.store.companySettings.get()
    : (window.MASTER_DATA && window.MASTER_DATA.companySettings)) || {};
  const prevSettings = JSON.parse(JSON.stringify(rawPrev));

  if (window.store && window.store.companySettings) {
    const updatedSettings = window.store.companySettings.update({
      requireGpsValidation,
      enforceVisitTimeConflict,
      gpsMaxDistanceMeters,
      defaultDailyVisitsTarget,
      dailyTarget: defaultDailyVisitsTarget,
      minPmVisitsPerDay,
      allowLeaveRollover,
      leaveRolloverGraceMonths,
      leaveRolloverMaxDays,
      isThursdayWeekend,
      secondaryWeekendDay,
      secondaryWeekendMode,
      visitBacklogLimitDays,
      pastVisitGraceDays: visitBacklogLimitDays,
      plannedVisitExpiryDays,
      plannedExpiryDays: plannedVisitExpiryDays,
      missingDaysTargetDeduction,
      targetPrivatePercentByLine,
    });
    try {
      localStorage.setItem("pharma_company_settings", JSON.stringify(updatedSettings));
    } catch (_) {}
  }
  if (typeof window.pushLocalToCloud === "function") {
    await window.pushLocalToCloud(true);
  }
  if (window.__saveFailed || window.__masterPushDirty) {
    showToast((window.__saveFailed && window.__saveFailed.message) || "Saved locally only — server sync failed.", "error");
    return;
  }
  function broadcastPolicyNotification(notifData) {
    if (typeof window.addWorkflowNotification !== "function") return;
    const userMap = new Map();
    const sourceUsers = (window.store && window.store.users)
      ? window.store.users.getAll()
      : (window.MASTER_DATA && window.MASTER_DATA.users) || [];
    sourceUsers.forEach((u) => { if (u && u.id) userMap.set(u.id, u); });
    if (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.users)) {
      window.MASTER_DATA.users.forEach((u) => { if (u && u.id) userMap.set(u.id, u); });
    }
    userMap.forEach((u) => {
      if (String(u.status || "").toLowerCase() === "inactive" || u.isActive === false) return;
      window.addWorkflowNotification({
        userId: u.id,
        type: "policy_update",
        ...notifData,
      });
    });
  }

  const policyChanges = [];

  // 0. Default Daily Visits Target Change
  const prevDefaultDaily = prevSettings.defaultDailyVisitsTarget !== undefined
    ? Number(prevSettings.defaultDailyVisitsTarget)
    : (prevSettings.dailyTarget !== undefined ? Number(prevSettings.dailyTarget) : 8);
  if (prevDefaultDaily !== defaultDailyVisitsTarget) {
    policyChanges.push({
      icon: "🎯",
      badgeClass: "bg-primary",
      title: "Daily Visits Target Policy Update",
      message: `Default daily visits target updated to ${defaultDailyVisitsTarget} visits/day.`,
      link: "reports.html",
    });
  }

  // 1. Visit Backlog Grace Period Change
  const prevBacklog = prevSettings.visitBacklogLimitDays !== undefined ? prevSettings.visitBacklogLimitDays : 2;
  if (prevBacklog !== visitBacklogLimitDays) {
    const backlogLabelsEn = {
      0: "Same Day Only (0 Days)",
      1: "1 Day (24 Hours)",
      2: "2 Days (48 Hours)",
      3: "3 Days (72 Hours)",
      5: "5 Days (Working Week)",
      7: "7 Days (Full Week)",
      14: "14 Days (2 Weeks)",
      30: "30 Days (1 Month)",
    };
    const bEn = backlogLabelsEn[visitBacklogLimitDays] || `${visitBacklogLimitDays} day(s)`;
    policyChanges.push({
      icon: "⏱️",
      badgeClass: "bg-warning",
      title: "Visit Logging Limit Policy Update",
      message: `Past visit logging grace period: ${bEn}.`,
      link: "visits.html",
    });
  }

  // 2. Planned Visit Expiry Change
  const prevExpiry = prevSettings.plannedVisitExpiryDays !== undefined ? prevSettings.plannedVisitExpiryDays : 7;
  if (prevExpiry !== plannedVisitExpiryDays) {
    policyChanges.push({
      icon: "🗓️",
      badgeClass: "bg-info",
      title: "Planned Visits Expiry Policy Update",
      message: `Planned visits auto-expire after ${plannedVisitExpiryDays} days.`,
      link: "visits.html",
    });
  }

  // 3. GPS Validation Change (strictly on state change)
  const prevGps = prevSettings.requireGpsValidation !== undefined ? !!prevSettings.requireGpsValidation : true;
  if (prevGps !== requireGpsValidation) {
    policyChanges.push({
      icon: "📍",
      badgeClass: requireGpsValidation ? "bg-primary" : "bg-warning",
      title: "GPS Location Policy Update",
      message: requireGpsValidation
        ? "GPS geofence verification is now required."
        : "Mandatory GPS verification has been relaxed.",
      link: "visits.html",
    });
  }

  // 4. Geofence Radius Change
  const prevRadius = prevSettings.gpsMaxDistanceMeters !== undefined ? prevSettings.gpsMaxDistanceMeters : 200;
  if (prevRadius !== gpsMaxDistanceMeters) {
    policyChanges.push({
      icon: "🎯",
      badgeClass: "bg-info",
      title: "Geofence Radius Policy Update",
      message: `Clinic geofence radius updated to ${gpsMaxDistanceMeters}m.`,
      link: "visits.html",
    });
  }

  // 5. Min PM Visits Target Change
  const prevMinPm = prevSettings.minPmVisitsPerDay !== undefined ? prevSettings.minPmVisitsPerDay : 4;
  if (prevMinPm !== minPmVisitsPerDay) {
    policyChanges.push({
      icon: "🩺",
      badgeClass: "bg-primary",
      title: "Daily PM Visits Target Policy Update",
      message: `Daily minimum PM clinic visits: ${minPmVisitsPerDay}/day.`,
      link: "dashboard.html",
    });
  }

  // 6. Weekly Rest Day & Mode Change (covers Thursday, Saturday, None, and PM-Only mode)
  const prevSecDay = prevSettings.secondaryWeekendDay || (prevSettings.isThursdayWeekend ? "thursday" : "none");
  const prevSecMode = prevSettings.secondaryWeekendMode || "full_day";
  if (prevSecDay !== secondaryWeekendDay || (secondaryWeekendDay !== "none" && prevSecMode !== secondaryWeekendMode)) {
    const dayLabels = { thursday: "Thursday", saturday: "Saturday", none: "None (Friday Only)" };
    const modeLabel = secondaryWeekendMode === "pm_only" ? "PM Clinic Exempted (Morning Work Allowed)" : "Full Day Off";
    const dayLabel = dayLabels[secondaryWeekendDay] || secondaryWeekendDay;
    policyChanges.push({
      icon: "📅",
      badgeClass: "bg-info",
      title: "Work Schedule Policy Update",
      message: secondaryWeekendDay === "none"
        ? "Statutory weekend is now Friday only."
        : `Secondary rest day: ${dayLabel} (${modeLabel}).`,
      link: "profile.html",
    });
  }

  // 7. Leave Rollover Policy Change
  const prevRollover = prevSettings.allowLeaveRollover !== undefined ? !!prevSettings.allowLeaveRollover : true;
  const prevMaxDays = prevSettings.leaveRolloverMaxDays !== undefined ? prevSettings.leaveRolloverMaxDays : 5;
  if (prevRollover !== allowLeaveRollover || (allowLeaveRollover && prevMaxDays !== leaveRolloverMaxDays)) {
    policyChanges.push({
      icon: "🏖️",
      badgeClass: "bg-info",
      title: "Leave Balance Rollover Policy Update",
      message: allowLeaveRollover
        ? `Annual leave rollover enabled up to ${leaveRolloverMaxDays} days.`
        : "Annual leave balance rollover disabled.",
      link: "leaves.html",
    });
  }

  if (policyChanges.length === 1) {
    broadcastPolicyNotification(policyChanges[0]);
  } else if (policyChanges.length > 1) {
    broadcastPolicyNotification({
      icon: "⚙️",
      badgeClass: "bg-info",
      title: "Company Policies Updated",
      message: policyChanges.map((c) => c.message).join(" • "),
      link: "profile.html",
    });
  }

  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const t = profileTranslations[lang] || profileTranslations.en;
  const msg = t.companyPoliciesSaved || "Company field policies updated successfully!";

  showToast(msg, "success");
}

window.handleSaveCompanySettings = handleSaveCompanySettings;

let currentBrandLogoData = null;

function handleBrandLogoUpload(e) {
  if (!requireAdminProfileAction()) {
    if (e && e.target) e.target.value = "";
    return;
  }
  const file = e.target.files && e.target.files[0];
  if (!file) return;

  if (!file.type.startsWith("image/")) {
    const msg = "Please select a valid image file (PNG, JPG, SVG).";
    if (typeof showToast === "function") showToast(msg, "warning");
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    if (typeof showToast === "function") showToast("Logo image size must be 5 MB or less.", "warning");
    return;
  }

  const reader = new FileReader();
  reader.onerror = function() {
    if (typeof showToast === "function") showToast("Failed to read the selected logo image.", "error");
    if (e && e.target) e.target.value = "";
  };
  reader.onload = function(evt) {
    const img = new Image();
    img.onerror = function() {
      if (typeof showToast === "function") showToast("Failed to read the selected logo image.", "error");
    };
    img.onload = function() {
      const maxDim = 256;
      let width = img.width || maxDim;
      let height = img.height || maxDim;

      if (width > height) {
        if (width > maxDim) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        }
      } else {
        if (height > maxDim) {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);

      const optimizedBase64 = canvas.toDataURL("image/png");
      currentBrandLogoData = optimizedBase64;

      const previewEl = document.getElementById("brandLogoPreview");
      if (previewEl) previewEl.src = optimizedBase64;

      const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
      const msg = "Logo auto-scaled and optimized successfully!";
      if (typeof showToast === "function") showToast(msg, "info");
    };
    img.src = evt.target.result;
  };
  reader.readAsDataURL(file);
}

function resetBrandLogoToDefault() {
  currentBrandLogoData = "images/pharma-icon-192.png";
  const previewEl = document.getElementById("brandLogoPreview");
  if (previewEl) previewEl.src = currentBrandLogoData;
  const fileInput = document.getElementById("brandLogoFileInput");
  if (fileInput) fileInput.value = "";
}

function _extractGradientHexColors(gradStr) {
  const tokens = String(gradStr || "").match(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b|rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(?:\s*,\s*[\d.]+)?\s*\)/gi) || [];
  const norm = tokens.map((tok) => {
    if (tok.startsWith("#")) {
      return tok.length === 4 ? `#${tok[1]}${tok[1]}${tok[2]}${tok[2]}${tok[3]}${tok[3]}`.toLowerCase() : tok.toLowerCase();
    }
    const nums = tok.match(/\d+/g);
    if (!nums || nums.length < 3) return "#0d6efd";
    return "#" + [0, 1, 2].map((i) => Math.min(255, Number(nums[i]) || 0).toString(16).padStart(2, "0")).join("");
  });
  return {
    start: norm[0] || "#0d6efd",
    end: norm.length > 1 ? norm[norm.length - 1] : (norm[0] || "#4dabf7")
  };
}

function syncCustomGradientInputsFromCss(gradStr) {
  const { start, end } = _extractGradientHexColors(gradStr);
  const startInp = document.getElementById("brandCustomColorStart");
  const endInp = document.getElementById("brandCustomColorEnd");
  const startHex = document.getElementById("brandCustomStartHex");
  const endHex = document.getElementById("brandCustomEndHex");
  const swatch = document.getElementById("brandCustomSwatchPreview");
  if (startInp) startInp.value = start;
  if (endInp) endInp.value = end;
  if (startHex) startHex.textContent = start;
  if (endHex) endHex.textContent = end;
  if (swatch) swatch.style.background = `linear-gradient(135deg, ${start} 0%, ${end} 100%)`;
}

function selectGradientPreset(btn) {
  document.querySelectorAll(".gradient-preset-btn").forEach((b) => b.classList.remove("active"));
  btn.classList.add("active");
  const grad = btn.getAttribute("data-gradient");
  const hiddenInput = document.getElementById("brandGradientValue");
  if (hiddenInput) hiddenInput.value = grad;

  const previewBox = document.getElementById("brandLogoPreviewContainer");
  if (previewBox) previewBox.style.background = grad;
  syncCustomGradientInputsFromCss(grad);
}

function onCustomGradientColorChange() {
  const startInp = document.getElementById("brandCustomColorStart");
  const endInp = document.getElementById("brandCustomColorEnd");
  const c1 = (startInp && /^#[0-9a-fA-F]{6}$/.test(startInp.value)) ? startInp.value.toLowerCase() : "#0d6efd";
  const c2 = (endInp && /^#[0-9a-fA-F]{6}$/.test(endInp.value)) ? endInp.value.toLowerCase() : "#4dabf7";
  const grad = `linear-gradient(135deg, ${c1} 0%, ${c2} 100%)`;

  const hiddenInput = document.getElementById("brandGradientValue");
  if (hiddenInput) hiddenInput.value = grad;

  const previewBox = document.getElementById("brandLogoPreviewContainer");
  if (previewBox) previewBox.style.background = grad;

  const startHex = document.getElementById("brandCustomStartHex");
  const endHex = document.getElementById("brandCustomEndHex");
  const swatch = document.getElementById("brandCustomSwatchPreview");
  if (startHex) startHex.textContent = c1;
  if (endHex) endHex.textContent = c2;
  if (swatch) swatch.style.background = grad;

  document.querySelectorAll(".gradient-preset-btn").forEach((b) => {
    b.classList.toggle("active", (b.getAttribute("data-gradient") || "").toLowerCase() === grad);
  });
}

async function handleSaveBrandingSettings(e) {
  if (e) e.preventDefault();
  const user = (window.checkAuth && window.checkAuth()) || {};
  const isUserAdmin = typeof window.isAdmin === "function" ? window.isAdmin(user) : (user && String(user.role).toLowerCase() === "admin");
  if (!isUserAdmin) {
    if (typeof showToast === "function") showToast("Access Denied: Admins only.", "error");
    return;
  }

  const tagline = (document.getElementById("brandTaglineEn")?.value || "").trim();
  const desc = (document.getElementById("brandDescEn")?.value || "").trim();
  const rawGradient = (document.getElementById("brandGradientValue")?.value || "").trim();
  const safeGradientRe = /^linear-gradient\(\s*\d+deg\s*(,\s*#[0-9a-fA-F]{3,8}\s+\d+%\s*){2,4}\)$/i;
  const gradient = safeGradientRe.test(rawGradient)
    ? rawGradient
    : "linear-gradient(135deg, #0d6efd 0%, #4dabf7 100%)";

  const safeLogoUrl = (typeof window._isSafeProfileAssetUrl === "function" && window._isSafeProfileAssetUrl(currentBrandLogoData))
    ? currentBrandLogoData
    : "images/pharma-icon-192.png";

  const prevBranding = (window.store && window.store.companySettings)
    ? (window.store.companySettings.get().branding || {}) : {};
  const brandingObj = {
    ...prevBranding,
    logoUrl: safeLogoUrl,
    taglineEn: tagline || "Empowering Medical Representatives",
    taglineAr: tagline || "Empowering Medical Representatives",
    descEn: desc || "Streamline your workflow, manage relationships, and drive performance with our comprehensive CRM solution.",
    descAr: desc || "Streamline your workflow, manage relationships, and drive performance with our comprehensive CRM solution.",
    gradient: gradient
  };

  if (window.store && window.store.companySettings) {
    const updatedSettings = window.store.companySettings.update({
      branding: brandingObj
    });
    try {
      localStorage.setItem("pharma_company_settings", JSON.stringify(updatedSettings));
    } catch (e) {}
  }

  if (typeof window.pushLocalToCloud === "function") {
    await window.pushLocalToCloud(true);
  }
  if (typeof window.applyBrandSettings === "function") {
    try { window.applyBrandSettings(); } catch (e) {}
  }

  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const t = profileTranslations[lang] || profileTranslations.en;
  if (window.__saveFailed || window.__masterPushDirty) {
    showToast((window.__saveFailed && window.__saveFailed.message) || "Saved locally only — server sync failed.", "error");
    return;
  }
  const msg = t.brandingSettingsSaved || "Company branding & login appearance saved successfully!";

  showToast(msg, "success");
}

window.handleBrandLogoUpload = handleBrandLogoUpload;
window.resetBrandLogoToDefault = resetBrandLogoToDefault;
window.selectGradientPreset = selectGradientPreset;
window.onCustomGradientColorChange = onCustomGradientColorChange;
window.handleSaveBrandingSettings = handleSaveBrandingSettings;

// =============================================================================
// System Lifecycle & Data Management Engine (Go-Live & Backup/Restore)
// =============================================================================

function renderSystemManagementCard() {
  const bannerEl = document.getElementById("systemStatusBanner");
  const launchSectionEl = document.getElementById("goLiveLaunchSection");
  if (!bannerEl) return;

  const currentSettings = ((window.store && window.store.companySettings)
    ? window.store.companySettings.get()
    : (window.MASTER_DATA && window.MASTER_DATA.companySettings)) || {};

  const isLaunched = Boolean(currentSettings.isProductionLaunched);
  const launchDate = currentSettings.productionLaunchDate
    ? new Date(currentSettings.productionLaunchDate).toLocaleDateString()
    : "";
  const isAr = (localStorage.getItem("pharmaLang") || "en") === "ar";

  if (isLaunched) {
    bannerEl.className = "sys-mgmt-banner sys-mgmt-banner-prod";
    bannerEl.innerHTML = `
      <div class="d-flex align-items-center gap-3">
        <div class="sys-mgmt-icon-prod">
          <svg class="header-svg-icon" viewBox="0 0 24 24" width="22" height="22" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
        </div>
        <div>
          <div class="d-flex align-items-center gap-2 flex-wrap">
            <strong class="sys-mgmt-status-title-prod">Active Production Environment (Live)</strong>
            <span class="badge sys-mgmt-tag-prod">Official Live</span>
          </div>
          <small class="text-muted d-block mt-1">
            Officially launched on: <strong>${launchDate || "Active"}</strong> — Transactional resets are permanently locked.
          </small>
        </div>
      </div>
      <div>
        <span class="sys-mgmt-status-pill-prod">
          <span class="sys-mgmt-dot-prod"></span>
          Production 100%
        </span>
      </div>
    `;

    // Permanently remove/hide the Go-Live Launch section!
    if (launchSectionEl) {
      launchSectionEl.style.display = "none";
    }
  } else {
    bannerEl.className = "sys-mgmt-banner sys-mgmt-banner-demo";
    bannerEl.innerHTML = `
      <div class="d-flex align-items-center gap-3">
        <div class="sys-mgmt-icon-demo">
          <svg class="header-svg-icon" viewBox="0 0 24 24" width="22" height="22" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
        </div>
        <div>
          <div class="d-flex align-items-center gap-2 flex-wrap">
            <strong class="sys-mgmt-status-title-demo">Demo & Staging Environment</strong>
            <span class="badge sys-mgmt-tag-demo">Pre-Launch</span>
          </div>
          <small class="text-muted d-block mt-1">
            The system is running with test records. Use the Launch button below when ready to go live.
          </small>
        </div>
      </div>
      <div>
        <span class="sys-mgmt-status-pill-demo">
          <span class="sys-mgmt-dot-demo"></span>
          Demo Mode
        </span>
      </div>
    `;

    // Show the Go-Live Launch section
    if (launchSectionEl) {
      launchSectionEl.style.display = "block";
    }
  }
}

window.renderSystemManagementCard = renderSystemManagementCard;

function requireAdminProfileAction() {
  const user = (window.requireAuth ? window.requireAuth() : (window.checkAuth && window.checkAuth())) || null;
  if (!user || !user.id) {
    if (typeof showToast === "function") showToast("Authentication required.", "error");
    return false;
  }
  const normRole = window.normalizeRole ? window.normalizeRole(user.role) : String(user.role || "").toLowerCase();
  const isUserAdmin = typeof window.isAdmin === "function" ? window.isAdmin(user) : normRole === "admin";
  if (!isUserAdmin) {
    if (typeof showToast === "function") showToast("Access Denied: System Admin privileges required.", "error");
    return false;
  }
  return true;
}

window.exportDatabaseBackup = function () {
  if (!requireAdminProfileAction()) return null;
  try {
    const isAr = (localStorage.getItem("pharmaLang") || "en") === "ar";
    const masterData = window.MASTER_DATA ? JSON.parse(JSON.stringify(window.MASTER_DATA)) : {};
    let salesData = [];
    if (window.store && window.store.distributorSales && typeof window.store.distributorSales.getAll === "function") {
      salesData = window.store.distributorSales.getAll();
    } else {
      salesData = masterData.distributorSales || [];
    }
    delete masterData.distributorSales;

    const exporter = (typeof window.checkAuth === "function" ? window.checkAuth() : null) || window.currentUser;
    const fullSnapshot = {
      pharmaCareVersion: "v270",
      exportedAt: new Date().toISOString(),
      exportedBy: (exporter && (exporter.email || exporter.name)) || "Admin",
      masterData: masterData,
      salesData: salesData,
    };

    const jsonString = JSON.stringify(fullSnapshot, null, 2);
    const blob = new Blob([jsonString], { type: "application/json;charset=utf-8;" });
    const now = new Date();
    const pad2 = (n) => String(n).padStart(2, "0");
    const dateStr = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}T${pad2(now.getHours())}-${pad2(now.getMinutes())}-${pad2(now.getSeconds())}`;
    const filename = `PharmaCare_Database_Backup_${dateStr}.json`;

    const downloadLink = document.createElement("a");
    downloadLink.href = URL.createObjectURL(blob);
    downloadLink.download = filename;
    document.body.appendChild(downloadLink);
    downloadLink.click();
    setTimeout(() => {
      document.body.removeChild(downloadLink);
      URL.revokeObjectURL(downloadLink.href);
    }, 1000);

    if (typeof showToast === "function") {
      showToast("Database backup exported successfully!", "success");
    }
    return fullSnapshot;
  } catch (err) {
    console.error("Backup export error:", err);
    if (typeof showToast === "function") {
      showToast("Failed to export database backup: " + (err.message || err), "error");
    }
  }
};

window.handleDatabaseRestore = async function (event) {
  if (!requireAdminProfileAction()) {
    if (event && event.target) event.target.value = "";
    return;
  }
  const file = event && event.target && event.target.files && event.target.files[0];
  if (!file) return;

  if (!(await window.pharmaConfirm("Are you sure you want to restore this backup? This will replace all current system data.", { title: "Restore backup?", confirmText: "Restore Backup", cancelText: "Cancel" }))) {
    if (event.target) event.target.value = "";
    return;
  }

  const isAr = (localStorage.getItem("pharmaLang") || "en") === "ar";
  const reader = new FileReader();
  reader.onerror = function () {
    if (typeof showToast === "function") showToast("Failed to read the selected backup file.", "error");
    if (event && event.target) event.target.value = "";
  };
  reader.onload = async function (e) {
    try {
      const parsed = JSON.parse(e.target.result);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Invalid backup JSON format.");
      }

      // Support both structured snapshots { masterData, salesData } and raw masterData dumps
      const rawMaster = parsed.masterData || parsed;
      if (!rawMaster || typeof rawMaster !== "object" || Array.isArray(rawMaster)) {
        throw new Error("Invalid masterData structure.");
      }
      // Strip dangerous prototype pollution keys recursively before merging
      const sanitizeRestoreNode = (val) => {
        if (Array.isArray(val)) return val.map(sanitizeRestoreNode);
        if (val && typeof val === "object") {
          const out = {};
          Object.keys(val).forEach((k) => {
            if (k === "__proto__" || k === "constructor" || k === "prototype") return;
            out[k] = sanitizeRestoreNode(val[k]);
          });
          return out;
        }
        return val;
      };
      const restoredMaster = sanitizeRestoreNode(rawMaster);
      const restoredSales = Array.isArray(parsed.salesData)
        ? sanitizeRestoreNode(parsed.salesData)
        : (Array.isArray(restoredMaster.distributorSales) ? restoredMaster.distributorSales : []);

      if (!restoredMaster.users && !restoredMaster.doctors && !restoredMaster.companySettings) {
        throw new Error("Backup file does not contain recognized PharmaCare database tables.");
      }
      const arrayTables = ["users", "doctors", "hospitals", "pharmacies", "areas", "productLines", "visits", "leaves"];
      for (const tbl of arrayTables) {
        if (restoredMaster[tbl] !== undefined && !Array.isArray(restoredMaster[tbl])) {
          throw new Error(`Invalid backup table format for "${tbl}".`);
        }
      }

      const allArrayTables = arrayTables.concat(["bulkWeights", "pharmacyOverrides", "targets", "dailyActivities", "requestExpenses", "expenses", "requestServices", "services", "distributors", "specialties", "notifications", "workflowNotifications", "sales", "accountLocationRequests", "importBatches", "quizzes", "quizScores", "publicHolidays", "announcements", "territoryHistory"]);
      const presentArrayTables = allArrayTables.filter((tbl) => Array.isArray(restoredMaster[tbl]));
      const missingArrayTables = allArrayTables.filter((tbl) => !Array.isArray(restoredMaster[tbl]));
      if (presentArrayTables.length < 4) {
        throw new Error(`Backup file is too incomplete (${presentArrayTables.length} tables present; minimum 4 required). Missing: ${missingArrayTables.slice(0, 8).join(", ")}.`);
      }

      const replaceSummary = presentArrayTables.map((tbl) => `${tbl} (${restoredMaster[tbl].length})`).join(", ");
      const confirmPrompt = `The following tables will be replaced:\n${replaceSummary}\n\nTables absent from the backup (${missingArrayTables.length}) will keep their current data. Continue?`;
      if (!(await window.pharmaConfirm(confirmPrompt, { title: "Replace these tables?", confirmText: "Restore Backup", cancelText: "Cancel" }))) {
        if (event && event.target) event.target.value = "";
        return;
      }

      // A restore must never lock everyone out: if it replaces users, at
      // least one admin account has to survive in the file.
      if (Array.isArray(restoredMaster.users)) {
        const hasAdmin = restoredMaster.users.some((u) => u && String(u.role || "").toLowerCase() === "admin");
        if (!hasAdmin) {
          throw new Error("Backup users table contains no admin account; restore refused to avoid locking the system.");
        }
      }

      // Safety net, same as Go-Live: download a full backup of the current
      // data before replacing anything, and abort if that export fails.
      if (typeof window.exportDatabaseBackup === "function") {
        const preRestoreSnapshot = window.exportDatabaseBackup();
        if (!preRestoreSnapshot) {
          throw new Error("Pre-restore backup failed. Restore aborted to protect current data.");
        }
      }

      // Preserve existing tables absent from partial/older backups instead of zeroing them
      const currentDemo = (window.MASTER_DATA && typeof window.MASTER_DATA === "object") ? window.MASTER_DATA : {};
      const mergedMaster = Object.assign({}, currentDemo, restoredMaster);
      const keptTables = [];
      allArrayTables.forEach((tbl) => {
        if (Array.isArray(restoredMaster[tbl])) {
          mergedMaster[tbl] = restoredMaster[tbl];
        } else {
          keptTables.push(tbl);
          mergedMaster[tbl] = Array.isArray(currentDemo[tbl]) ? currentDemo[tbl] : [];
        }
      });
      if (!mergedMaster.activities || typeof mergedMaster.activities !== "object" || Array.isArray(mergedMaster.activities)) mergedMaster.activities = (currentDemo.activities && typeof currentDemo.activities === "object" && !Array.isArray(currentDemo.activities)) ? currentDemo.activities : {};
      if (!mergedMaster._activitiesByUser || typeof mergedMaster._activitiesByUser !== "object" || Array.isArray(mergedMaster._activitiesByUser)) mergedMaster._activitiesByUser = (currentDemo._activitiesByUser && typeof currentDemo._activitiesByUser === "object" && !Array.isArray(currentDemo._activitiesByUser)) ? currentDemo._activitiesByUser : {};
      if (!mergedMaster.dmAccompaniments || typeof mergedMaster.dmAccompaniments !== "object" || Array.isArray(mergedMaster.dmAccompaniments)) mergedMaster.dmAccompaniments = (currentDemo.dmAccompaniments && typeof currentDemo.dmAccompaniments === "object" && !Array.isArray(currentDemo.dmAccompaniments)) ? currentDemo.dmAccompaniments : {};
      if (!mergedMaster.salesBudgets || typeof mergedMaster.salesBudgets !== "object" || Array.isArray(mergedMaster.salesBudgets)) mergedMaster.salesBudgets = (currentDemo.salesBudgets && typeof currentDemo.salesBudgets === "object" && !Array.isArray(currentDemo.salesBudgets)) ? currentDemo.salesBudgets : {};
      window.MASTER_DATA = mergedMaster;
      window.MASTER_DATA.distributorSales = restoredSales.length > 0 || Array.isArray(parsed.salesData)
        ? restoredSales
        : (Array.isArray(currentDemo.distributorSales) ? currentDemo.distributorSales : []);

      // Update local storage & IndexedDB before reload
      if (typeof window.saveDataToStorage === "function") window.saveDataToStorage();
      if (typeof window.saveSalesDataToStorage === "function") window.saveSalesDataToStorage();
      if (window.PharmaIDB && typeof window.PharmaIDB.set === "function") {
        try { await window.PharmaIDB.set("distributor_sales_v1", restoredSales.length > 5000 ? restoredSales : null); } catch (_) {}
      }

      try {
        localStorage.setItem("pharma_sales_data", JSON.stringify(restoredSales));
        localStorage.setItem("pharma_expenses_data", JSON.stringify(window.MASTER_DATA.expenses.length ? window.MASTER_DATA.expenses : window.MASTER_DATA.requestExpenses));
        localStorage.setItem("pharma_services_data", JSON.stringify(window.MASTER_DATA.services.length ? window.MASTER_DATA.services : window.MASTER_DATA.requestServices));
        localStorage.setItem("pharma_sales_budgets", JSON.stringify(window.MASTER_DATA.salesBudgets));
        localStorage.setItem("pharma_quizzes", JSON.stringify(window.MASTER_DATA.quizzes));
        localStorage.setItem("pharma_quiz_scores", JSON.stringify(window.MASTER_DATA.quizScores));
        localStorage.setItem("pharma_dm_accompaniments", JSON.stringify(window.MASTER_DATA.dmAccompaniments));
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const k = localStorage.key(i);
          if (k && k.startsWith("pharma_activities_data_")) localStorage.removeItem(k);
        }
        Object.keys(window.MASTER_DATA._activitiesByUser).forEach((uid) => {
          localStorage.setItem(`pharma_activities_data_${uid}`, JSON.stringify(window.MASTER_DATA._activitiesByUser[uid]));
        });
        if (window.MASTER_DATA.companySettings) {
          localStorage.setItem("pharma_company_settings", JSON.stringify(window.MASTER_DATA.companySettings));
        }
      } catch (err) {}

      // Sync to cloud (await before reload)
      let masterPushOk = true;
      if (typeof window.pushLocalToCloud === "function") {
        try {
          const pushRes = await window.pushLocalToCloud(true);
          if (pushRes === false || window.__saveFailed || window.__masterPushDirty || window.__masterPendingOffline) {
            masterPushOk = false;
          }
        } catch (e) {
          masterPushOk = false;
        }
      }
      if (!masterPushOk) {
        if (typeof showToast === "function") {
          showToast("Restore applied locally, but failed to sync to the server. Do not refresh until the save succeeds.", "error");
        }
        return;
      }
      if (typeof window.pushSalesToCloud === "function") {
        try {
          const salesPushRes = await window.pushSalesToCloud(true);
          if (salesPushRes === false) throw new Error("sales push returned false");
        } catch (e) {
          if (typeof showToast === "function") {
            showToast("Restore applied, but sales data failed to sync to the server. Do not refresh until the save succeeds.", "error");
          }
          return;
        }
      }

      if (typeof showToast === "function") {
        showToast("Database restored successfully! Refreshing...", "success");
      }

      setTimeout(() => {
        window.location.reload();
      }, 1200);

    } catch (err) {
      console.error("Restore error:", err);
      if (typeof showToast === "function") {
        showToast("Failed to restore backup: " + (err.message || err), "error");
      }
    } finally {
      if (event.target) event.target.value = "";
    }
  };
  reader.readAsText(file);
};

window.openGoLiveModal = function () {
  if (!requireAdminProfileAction()) return;
  const currentSettings = ((window.store && window.store.companySettings && typeof window.store.companySettings.get === "function")
    ? window.store.companySettings.get()
    : (window.MASTER_DATA && window.MASTER_DATA.companySettings)) || {};
  if (currentSettings.isProductionLaunched) {
    if (typeof showToast === "function") showToast("System is already in Active Production mode.", "warning");
    return;
  }
  const modal = document.getElementById("goLiveModal");
  if (modal) {
    modal.style.display = "flex";
    selectGoLiveOption("keep_setup");
  }
};

window.closeGoLiveModal = function () {
  const modal = document.getElementById("goLiveModal");
  if (modal) {
    modal.style.display = "none";
  }
};

window.selectGoLiveOption = function (optionValue) {
  const radioKeep = document.getElementById("radioKeepSetup");
  const radioBlank = document.getElementById("radioBlankSlate");
  const labelKeep = document.getElementById("labelOptionKeep");
  const labelBlank = document.getElementById("labelOptionBlank");

  if (optionValue === "keep_setup") {
    if (radioKeep) radioKeep.checked = true;
    if (radioBlank) radioBlank.checked = false;
    if (labelKeep) {
      labelKeep.classList.add("active");
      labelKeep.style.border = "2px solid #0d6efd";
    }
    if (labelBlank) {
      labelBlank.classList.remove("active");
      labelBlank.style.border = "2px solid var(--border-color, #e2e8f0)";
      labelBlank.style.background = "transparent";
    }
  } else {
    if (radioKeep) radioKeep.checked = false;
    if (radioBlank) radioBlank.checked = true;
    if (labelBlank) {
      labelBlank.classList.add("active");
      labelBlank.style.border = "2px solid #0d6efd";
    }
    if (labelKeep) {
      labelKeep.classList.remove("active");
      labelKeep.style.border = "2px solid var(--border-color, #e2e8f0)";
      labelKeep.style.background = "transparent";
    }
  }
};

window.confirmAndExecuteGoLive = async function () {
  if (!requireAdminProfileAction()) return;
  const preCheckSettings = ((window.store && window.store.companySettings && typeof window.store.companySettings.get === "function")
    ? window.store.companySettings.get()
    : (window.MASTER_DATA && window.MASTER_DATA.companySettings)) || {};
  if (preCheckSettings.isProductionLaunched) {
    if (typeof showToast === "function") showToast("Go-Live blocked: Production is already active and locked.", "error");
    return;
  }
  const confirmBtn = document.getElementById("btnConfirmGoLive");
  if (confirmBtn) {
    confirmBtn.disabled = true;
    confirmBtn.innerHTML = `<span>⏳ Processing Go-Live...</span>`;
  }

  try {
    const selectedMode = document.querySelector('input[name="goLiveOption"]:checked')?.value || "keep_setup";

    // Pre-validate blank_slate admin BEFORE wiping any data
    let activeAdminForBlankSlate = null;
    if (selectedMode === "blank_slate") {
      const authUser = (window.checkAuth && window.checkAuth()) || window.currentUser || {};
      const storeUsersList = (window.store && window.store.users && typeof window.store.users.getAll === "function")
        ? window.store.users.getAll()
        : ((window.MASTER_DATA && Array.isArray(window.MASTER_DATA.users)) ? window.MASTER_DATA.users : []);
      activeAdminForBlankSlate = storeUsersList.find((u) => u.id === authUser.id);
      if (!activeAdminForBlankSlate) {
        activeAdminForBlankSlate = storeUsersList.find((u) => {
          const r = window.normalizeRole ? window.normalizeRole(u.role) : String(u.role || "").toLowerCase();
          return r === "admin";
        }) || null;
      }
      const isApiBackend = Boolean(window.USE_SUPABASE_BACKEND && window.PHARMA_API_BASE);
      if (!activeAdminForBlankSlate || (!isApiBackend && !activeAdminForBlankSlate.passwordHash && !activeAdminForBlankSlate.password)) {
        throw new Error("Cannot perform Blank Slate Go-Live: active Admin record with valid credentials not found in store.");
      }
    }

    // 1. Mandatory Auto-Backup before doing anything destructive
    if (typeof window.exportDatabaseBackup === "function") {
      const backupSnapshot = window.exportDatabaseBackup();
      if (!backupSnapshot) {
        throw new Error("Mandatory pre-launch backup failed. Go-Live aborted to protect your data.");
      }
    }

    // 2. Wipe transactional records
    if (!window.MASTER_DATA) window.MASTER_DATA = {};
    window.MASTER_DATA.visits = [];
    window.MASTER_DATA.leaves = [];
    window.MASTER_DATA.sales = [];
    window.MASTER_DATA.notifications = [];
    window.MASTER_DATA.workflowNotifications = [];
    window.MASTER_DATA.announcements = [];
    window.MASTER_DATA.dailyActivities = [];
    window.MASTER_DATA.activities = {};
    window.MASTER_DATA._activitiesByUser = {};
    window.MASTER_DATA.requestExpenses = [];
    window.MASTER_DATA.expenses = [];
    window.MASTER_DATA.requestServices = [];
    window.MASTER_DATA.services = [];
    window.MASTER_DATA.salesBudgets = {};
    window.MASTER_DATA.accountLocationRequests = [];
    window.MASTER_DATA.importBatches = [];
    window.MASTER_DATA.quizzes = [];
    window.MASTER_DATA.quizScores = [];
    window.MASTER_DATA.dmAccompaniments = {};

    // Wipe distributor sales, IndexedDB, and auxiliary localStorage caches
    window.MASTER_DATA.distributorSales = [];
    if (window.PharmaIDB && typeof window.PharmaIDB.set === "function") {
      try { await window.PharmaIDB.set("distributor_sales_v1", null); } catch (_) {}
    }
    try {
      localStorage.setItem("pharma_sales_data", "[]");
      localStorage.setItem("pharma_expenses_data", "[]");
      localStorage.setItem("pharma_services_data", "[]");
      localStorage.setItem("pharma_sales_budgets", "{}");
      localStorage.removeItem("pharma_quizzes");
      localStorage.removeItem("pharma_quiz_scores");
      localStorage.removeItem("pharma_dm_accompaniments");
      localStorage.removeItem("pharma_chat_messages_v1");
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && (k.startsWith("user_photo_") || k.startsWith("user_prefs_") || k.startsWith("pharma_activities_data_"))) {
          localStorage.removeItem(k);
        }
      }
    } catch (e) {}

    if (selectedMode === "keep_setup") {
      // Reset each user's leave balance to clean yearly balance
      if (Array.isArray(window.MASTER_DATA.users)) {
        window.MASTER_DATA.users.forEach((u) => {
          u.leaveBalance = {
            annual: 21,
            sick: 7,
            emergency: 6,
            unpaid: 0,
            maternity: 90,
          };
        });
      }
    } else if (selectedMode === "blank_slate") {
      // White-label fresh start: keep only the pre-validated active Super Admin account
      const activeAdmin = { ...activeAdminForBlankSlate };
      activeAdmin.areaIds = [];
      activeAdmin.areaId = null;
      activeAdmin.area = null;
      activeAdmin.lineIds = [];
      activeAdmin.lineId = null;
      activeAdmin.leaveBalance = { annual: 21, sick: 7, emergency: 6, unpaid: 0, maternity: 90 };

      window.MASTER_DATA.users = [activeAdmin];
      [sessionStorage, localStorage].forEach((st) => {
        try {
          const rawU = st.getItem("pharmaUser");
          if (rawU) {
            const parsedU = JSON.parse(rawU);
            if (parsedU && parsedU.id === activeAdmin.id) {
              parsedU.areaIds = [];
              parsedU.areaId = null;
              parsedU.area = null;
              parsedU.lineIds = [];
              parsedU.lineId = null;
              parsedU.leaveBalance = activeAdmin.leaveBalance;
              st.setItem("pharmaUser", JSON.stringify(parsedU));
            }
          }
        } catch (e) {}
      });
      window.MASTER_DATA.doctors = [];
      window.MASTER_DATA.pharmacies = [];
      window.MASTER_DATA.hospitals = [];
      window.MASTER_DATA.territoryHistory = [];
      window.MASTER_DATA.productLines = [];
      window.MASTER_DATA.distributors = [];
      window.MASTER_DATA.bulkWeights = [];
      window.MASTER_DATA.pharmacyOverrides = [];
      window.MASTER_DATA.targets = [];
    }

    // 3. Mark production launch in company settings
    const currentSettings = ((window.store && window.store.companySettings && typeof window.store.companySettings.get === "function")
      ? window.store.companySettings.get()
      : (window.MASTER_DATA && window.MASTER_DATA.companySettings)) || {};

    currentSettings.isProductionLaunched = true;
    currentSettings.productionLaunchDate = new Date().toISOString();
    currentSettings.productionLaunchMode = selectedMode;

    if (window.store && window.store.companySettings && typeof window.store.companySettings.update === "function") {
      window.store.companySettings.update(currentSettings);
    } else {
      window.MASTER_DATA.companySettings = currentSettings;
      try {
        localStorage.setItem("pharma_company_settings", JSON.stringify(currentSettings));
      } catch (e) {}
    }

    // 4. Persist to storage & push to Firebase Firestore Cloud
    if (typeof window.saveDataToStorage === "function") window.saveDataToStorage();
    if (typeof window.saveSalesDataToStorage === "function") window.saveSalesDataToStorage();

    window.__saveFailed = null;
    window.__masterPushDirty = false;
    if (typeof window.pushLocalToCloud === "function") {
      try { await window.pushLocalToCloud(true); } catch (e) {}
    }
    if (typeof window.pushSalesToCloud === "function") {
      try { await window.pushSalesToCloud(true); } catch (e) {}
    }

    if (window.__saveFailed || window.__masterPushDirty) {
      if (typeof showToast === "function") {
        showToast("Go-Live data was cleared locally but the server did not confirm the sync. Do not use the system until the banner above is resolved.", "error");
      }
      if (confirmBtn) confirmBtn.disabled = false;
      return;
    }

    closeGoLiveModal();

    const isAr = (localStorage.getItem("pharmaLang") || "en") === "ar";
    if (typeof showToast === "function") {
      showToast("Congratulations! Production launched successfully!", "success");
    }

    renderSystemManagementCard();

    setTimeout(() => {
      window.location.reload();
    }, 1500);

  } catch (err) {
    console.error("Go-Live execution error:", err);
    if (typeof showToast === "function") {
      showToast("Production launch failed: " + (err.message || err), "error");
    }
    if (confirmBtn) {
      confirmBtn.disabled = false;
      confirmBtn.innerHTML = `<svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"/><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/></svg> Confirm & Launch Production`;
    }
  }
};