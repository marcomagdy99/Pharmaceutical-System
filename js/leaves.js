/**
 * @file leaves.js
 * @description Leaves Management Module supporting Multi-level Approvals (Rep -> DM -> LM -> HR),
 * Full/Half Day Duration, File Attachments, Dynamic Balance Deduction, and HR Public Holiday declarations.
 */

function initLeaves() {
  if (window.translations) {
    if (window.translations.en)
      Object.assign(window.translations.en, leaveTranslations.en);
    
  }
  if (window.initPage) {
    window.initPage("leaves");
  }
  if (typeof window.applyTranslations === "function") {
    window.applyTranslations();
  }
  currentUser = (window.checkAuth && window.checkAuth()) || currentUser;

  // Init leaves view state

  updateUIForUser();
  setupEventListeners();
  calculateBalances();
  if (typeof window.applyTranslations === "function") {
    window.applyTranslations();
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initLeaves);
} else {
  initLeaves();
}

function setupEventListeners() {
  const startInput = document.getElementById("startDate");
  const endInput = document.getElementById("endDate");

  const todayStr = getSysToday();
  if (startInput && !startInput.value) {
    startInput.value = todayStr;
  }
  if (endInput && !endInput.value) {
    endInput.value = todayStr;
    endInput.min = startInput ? startInput.value : todayStr;
  }

  [startInput, endInput].forEach((input) => {
    if (!input) return;
    input.addEventListener("click", () => {
      try {
        if (typeof input.showPicker === "function") {
          input.showPicker();
        }
      } catch (e) {
    console.warn("Failed to set default leave dates:", e);
  }
    });
  });

  startInput?.addEventListener("change", () => {
    if (endInput) {
      endInput.min = startInput.value;
      if (endInput.value && endInput.value < startInput.value) {
        endInput.value = startInput.value;
      }
    }
    calcDays();
  });
  endInput?.addEventListener("change", calcDays);

  calcDays();

  document.getElementById("leaveForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const formEl = e.target;
    const submitBtn = formEl?.querySelector("button[type='submit']") || document.getElementById("btnSubmitLeave");
    if (submitBtn && submitBtn.disabled) return;
    if (submitBtn) submitBtn.disabled = true;

    try {
    currentUser = (window.checkAuth && window.checkAuth()) || currentUser;
    if (!currentUser || !currentUser.id) {
      return showToast("Session expired. Please log in again.", "error");
    }

    const type = document.getElementById("leaveType").value;
    const durationType =
      document.querySelector('input[name="leaveDurationType"]:checked')
        ?.value || "full";
    const startDate = document.getElementById("startDate").value;
    const endDate = document.getElementById("endDate").value;
    const reason = (document.getElementById("reason").value || "").trim();

    if (reason.length > 1000) {
      return showToast("Comment cannot exceed 1000 characters.", "warning");
    }

    if (!startDate || !endDate) {
      return showToast(
        "Please specify both start and end dates for the leave.",
        "warning",
      );
    }

    const sDate = new Date(startDate + "T00:00:00");
    const eDate = new Date(endDate + "T00:00:00");
    if (isNaN(sDate.getTime()) || isNaN(eDate.getTime())) {
      return showToast("Invalid date format. Please select valid dates.", "error");
    }

    if (endDate < startDate) {
      return showToast(
        "End date must be on or after start date.",
        "warning",
      );
    }

    const spanCalendarDays = Math.round((eDate.getTime() - sDate.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    if (spanCalendarDays > 365) {
      return showToast(
        "A single leave request cannot exceed 365 days. Please break your request into separate periods.",
        "warning",
      );
    }

    // Policy check: Backdated leaves
    const sysNow = (window.getSystemDate && window.getSystemDate()) || new Date();
    const sysTodayStr = (window.getSystemTodayStr && window.getSystemTodayStr()) ||
      `${sysNow.getFullYear()}-${String(sysNow.getMonth() + 1).padStart(2, "0")}-${String(sysNow.getDate()).padStart(2, "0")}`;
    const diffDaysFromToday = Math.round((sDate.getTime() - new Date(sysTodayStr + "T00:00:00").getTime()) / (1000 * 60 * 60 * 24));

    const _privRole = typeof window.normalizeRole === "function" ? window.normalizeRole(currentUser.role) : String(currentUser.role || "").toLowerCase();
    const isPrivilegedRole = _privRole === "admin" || _privRole === "hr";
    // Marco, 2026-12-30: Annual at least 2 days ahead; Sick/Emergency
    // retroactive up to 7 days. The server enforces the same windows.
    if (!isPrivilegedRole && type === "annual" && diffDaysFromToday < 2) {
      return showToast(
        "Annual leave must be requested at least 2 days in advance.",
        "warning",
      );
    }
    if (!isPrivilegedRole && diffDaysFromToday < -7) {
      return showToast(
        "Sick/Emergency leave can be backdated at most 7 days. Please contact HR for older registrations.",
        "warning",
      );
    }

    // Overlap Check: Prevent submitting overlapping leaves (approved or pending)
    const effectiveReqStart = startDate;
    const effectiveReqEnd = durationType === "half" ? startDate : endDate;
    const latestLeaves = _getAllLeavesFresh();

    const requestedHalfSide = durationType === "half" ? getSelectedHalfDaySide() : null;
    const overlappingLeave = findLeaveOverlap({
      startDate: effectiveReqStart,
      endDate: effectiveReqEnd,
      isHalfDay: durationType === "half",
      halfDaySide: requestedHalfSide
    }, latestLeaves, currentUser.id);

    if (overlappingLeave) {
      const typeNamesEn = {
        annual: "Annual",
        casual: "Casual",
        sick: "Sick",
        emergency: "Casual",
        unpaid: "Unpaid",
      };
      const statusLabelsEn = {
        approved: "Approved",
        pending: "Pending Approval",
      };

      const oType = typeNamesEn[overlappingLeave.type] || overlappingLeave.type;
      const oStatus = statusLabelsEn[overlappingLeave.status] || overlappingLeave.status;

      const oStart = overlappingLeave.startDate || overlappingLeave.endDate;
      const oEnd = overlappingLeave.endDate || overlappingLeave.startDate;

      const msg = `You already have a leave request (${oStatus}: ${oType}) from ${oStart} to ${oEnd}. Cannot submit overlapping requests.`;

      return showToast(msg, "warning");
    }

    const attachmentInput = document.getElementById("leaveAttachment");
    const attachmentFile = attachmentInput && attachmentInput.files[0] ? attachmentInput.files[0] : null;
    const attachmentName = attachmentFile ? attachmentFile.name : null;
    if (type === "sick" && !attachmentFile) {
      return showToast("Sick leave requires an attachment (medical certificate).", "warning");
    }
    let attachmentUrl = null;
    let attachmentLocalKey = null;
    if (attachmentFile) {
      const allowedMimes = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
      const allowedExts = /\.(jpg|jpeg|png|webp|pdf)$/i;
      if (!allowedMimes.includes(attachmentFile.type) || !allowedExts.test(attachmentFile.name || "")) {
        return showToast("Unsupported file type. Please upload JPG, PNG, WEBP, or PDF.", "warning");
      }
      if (attachmentFile.size > 5 * 1024 * 1024) {
        return showToast("Attachment is too large. Maximum size is 5MB.", "warning");
      }
    }
    // Marco, 2026-12-30: offline attachments are kept on the device and
    // upload automatically when the network returns (flushOfflineAttachments).
    const storeAttachmentLocally = async () => {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(attachmentFile);
      });
      const key = "leave_attach_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
      const stored = window.PharmaIDB && typeof window.PharmaIDB.set === "function"
        ? await window.PharmaIDB.set(key, dataUrl) : false;
      if (!stored) return false;
      attachmentLocalKey = key;
      return true;
    };
    if (attachmentFile && !(window.USE_SUPABASE_BACKEND && window.PHARMA_API_BASE && navigator.onLine !== false)) {
      if (!(await storeAttachmentLocally())) {
        return showToast("Cannot store the attachment on this device. Reconnect or remove the file.", "error");
      }
      showToast("You are offline. The attachment will upload automatically when you reconnect.", "info");
    } else if (attachmentFile) {
      const jwt = (typeof sessionStorage !== "undefined" && sessionStorage.getItem("pharma_jwt")) ||
        (typeof localStorage !== "undefined" && localStorage.getItem("pharma_jwt"));
      if (jwt) {
        try {
          const fd = new FormData();
          fd.append("file", attachmentFile);
          const upRes = await fetch(`${window.PHARMA_API_BASE}/api/uploads/receipts`, {
            method: "POST",
            headers: { Authorization: `Bearer ${jwt}` },
            body: fd
          });
          const upData = await upRes.json().catch(() => ({}));
          if (!upRes.ok) {
            return showToast(upData.error || "Failed to upload leave attachment.", "error");
          }
          attachmentUrl = upData.url || null;
          if (!attachmentUrl) {
            return showToast("Failed to upload leave attachment.", "error");
          }
        } catch (upErr) {
          if (!(await storeAttachmentLocally())) {
            return showToast("Network error while uploading leave attachment.", "error");
          }
          showToast("Upload deferred. The attachment will upload automatically when you reconnect.", "info");
        }
      } else {
        return showToast("Cannot upload the attachment: session unavailable. Please sign in again.", "error");
      }
    }

    let calculatedDays = 1;
    if (durationType === "half") {
      const fullDayCheck = resolveLeaveDays(startDate, startDate);
      calculatedDays = fullDayCheck > 0 ? 0.5 : 0;
    } else {
      calculatedDays = resolveLeaveDays(startDate, endDate);
    }

    if (calculatedDays <= 0) {
      return showToast(
        "The selected dates contain no deductible working days (all public holidays or weekly rest days).",
        "info",
      );
    }

    // Labor Law & Pharma Policy Check: Casual Leave cannot exceed 2 consecutive days per request
    if ((type === "casual" || type === "emergency") && calculatedDays > 2) {
      return showToast(
        "Casual leave cannot exceed 2 consecutive days per request. Please submit as Annual Leave for longer periods.",
        "warning",
      );
    }

    // Balance Check: Verify that requested days do not exceed remaining leave balance for (Annual / Sick / Casual)
    const trackedBalanceTypes = ["annual", "casual", "sick", "emergency"];
    if (trackedBalanceTypes.includes(type)) {
      const allUsers = _getLeavesUsers();
      const userObj = allUsers.find((u) => u.id === currentUser.id) || currentUser;
      const userBalance = userObj.leaveBalance || currentUser.leaveBalance || {};

      let balKey = type;
      if (type === "casual" || type === "emergency") {
        balKey = "emergency";
      }

      const reqYearNum = Number(String(effectiveReqStart || "").slice(0, 4)) || ((window.getSystemDate && window.getSystemDate()) || new Date()).getFullYear();
      const rollover = balKey === "annual" ? getEmployeeLeaveRollover(currentUser.id, reqYearNum) : { isValid: false, initialCarriedOver: 0, consumedFromNewAnnual: 0 };
      // Rollover must still be alive when the leave starts, not just today
      const activeRollover = (rollover.initialCarriedOver > 0 && rollover.expiryDate && effectiveReqStart <= rollover.expiryDate) ? rollover.initialCarriedOver : 0;

      const total =
        balKey === "annual"
          ? ((userBalance.annual !== undefined ? Number(userBalance.annual) : 21) + activeRollover)
          : balKey === "sick"
            ? (userBalance.sick !== undefined ? Number(userBalance.sick) : 7)
            : userBalance.emergency !== undefined
              ? Number(userBalance.emergency)
              : userBalance.casual !== undefined
                ? Number(userBalance.casual)
                : 6;

      let approvedUsed = 0;
      let pendingUsed = 0;
      const currentYearStr = String(reqYearNum);

      latestLeaves.forEach((l) => {
        if (l.userId === currentUser.id && l.status !== "rejected" && l.status !== "cancelled") {
          // A leave that straddles New Year is charged to each year for its own days
          const daysThisYear = leaveDaysInYear(l, currentYearStr);
          const d = daysThisYear === null ? (parseFloat(l.days) || 1) : daysThisYear;
          if (!d) return;
          const isMatch =
            (balKey === "annual" && l.type === "annual") ||
            (balKey === "sick" && l.type === "sick") ||
            (balKey === "emergency" && (l.type === "casual" || l.type === "emergency"));

          if (isMatch) {
            if (l.status === "approved") {
              approvedUsed += d;
            } else if (String(l.status || "").toLowerCase().startsWith("pending")) {
              pendingUsed += d;
            }
          }
        }
      });

      if (balKey === "annual" && !rollover.isValid && rollover.initialCarriedOver > 0) {
        approvedUsed = rollover.consumedFromNewAnnual || 0;
      }

      const remainingBalance = Math.max(0, total - approvedUsed);
      const availableBalance = Math.max(0, remainingBalance - pendingUsed);

      const typeDisplayNamesEn = {
        annual: "Annual Leave",
        casual: "Casual Vacation",
        emergency: "Casual Vacation",
        sick: "Sick Leave",
      };

      const typeName = typeDisplayNamesEn[type] || type;
      const formatDays = (num) => (num === 1 ? "1 day" : `${num} days`);

      if (calculatedDays > remainingBalance) {
        const msg = `Sorry, your remaining balance for ${typeName} (${formatDays(remainingBalance)}) is not enough for (${formatDays(calculatedDays)}).`;
        return showToast(msg, "warning");
      }

      if (calculatedDays > availableBalance) {
        const msg = `Sorry, your available balance for ${typeName} is (${formatDays(availableBalance)}) due to (${formatDays(pendingUsed)}) in pending requests. Cannot request (${formatDays(calculatedDays)}).`;
        return showToast(msg, "warning");
      }
    }

    const userRole = window.normalizeRole ? window.normalizeRole(currentUser.role) : (currentUser.role || "medical_rep").toLowerCase();
    let initialApprovals = {};

    const lvsWf = (window.WorkflowEngine && typeof window.WorkflowEngine.getWorkflows === "function" && window.WorkflowEngine.getWorkflows().leaves)
      || (window.store && window.store.companySettings && typeof window.store.companySettings.get === "function" && (window.store.companySettings.get().approvalWorkflows || {}).leaves)
      || { requireDm: true, requireLm: true, requireBu: false, requireHr: true };

    const requireDm = lvsWf.requireDm !== false;
    const requireLm = lvsWf.requireLm !== false;
    const requireBu = !!lvsWf.requireBu;
    const requireHr = lvsWf.requireHr !== false;

    const allUsers = _getLeavesUsers();
    const directMgr = allUsers.find((u) => u.id === currentUser.managerId);
    const directMgrRole = directMgr ? (window.normalizeRole ? window.normalizeRole(directMgr.role) : (directMgr.role || "").toLowerCase()) : null;
    const repReportsDirectlyToLm = directMgrRole === "line_manager" || directMgrRole === "lm";
    const reportsDirectlyToBu = directMgrRole === "business_unit" || directMgrRole === "bu";

    if (userRole === "medical_rep" || userRole === "rep") {
      initialApprovals = {};
      if (requireDm && !repReportsDirectlyToLm && !reportsDirectlyToBu) {
        initialApprovals.dm = { status: "pending", approverName: null, updatedAt: null };
      }
      if (requireLm && !reportsDirectlyToBu) {
        initialApprovals.lm = { status: "pending", approverName: null, updatedAt: null };
      }
      if (requireBu || reportsDirectlyToBu) {
        initialApprovals.bu = { status: "pending", approverName: null, updatedAt: null };
      }
      if (requireHr) initialApprovals.hr = { status: "pending", approverName: null, updatedAt: null };
    } else if (userRole === "district_manager" || userRole === "dm") {
      initialApprovals = {};
      if (requireLm && !reportsDirectlyToBu) {
        initialApprovals.lm = { status: "pending", approverName: null, updatedAt: null };
      }
      if (requireBu || reportsDirectlyToBu) {
        initialApprovals.bu = { status: "pending", approverName: null, updatedAt: null };
      }
      if (requireHr) initialApprovals.hr = { status: "pending", approverName: null, updatedAt: null };
    } else if (userRole === "line_manager" || userRole === "lm") {
      initialApprovals = {};
      if (requireBu) initialApprovals.bu = { status: "pending", approverName: null, updatedAt: null };
      if (requireHr) initialApprovals.hr = { status: "pending", approverName: null, updatedAt: null };
    } else if (userRole === "product_manager" || userRole === "pm") {
      // Marco, 2026-12-30: PM leave goes to HR directly.
      initialApprovals = {
        hr: { status: "pending", approverName: null, updatedAt: null },
      };
    } else if (["hr", "admin", "general_manager", "gm", "business_unit", "bu"].includes(userRole)) {
      // Marco, 2026-12-30: HR/Admin/GM/BU leave is auto-approved.
      initialApprovals = {};
    } else {
      initialApprovals = {
        hr: { status: "pending", approverName: null, updatedAt: null },
      };
    }

    // Mirror the server rule so the user is not told "submitted" for a leave
    // the server will refuse as overlapping.
    const overlapping = (demoLeaves || []).find((lv) => {
      if (!lv || String(lv.userId || lv.requesterId || '') !== String(currentUser.id)) return false;
      const st = String(lv.status || '').toLowerCase();
      if (['rejected', 'cancelled', 'canceled', 'draft'].includes(st)) return false;
      if ((lv.isHalfDay || lv.dayDuration === 'half') && durationType === 'half' && lv.halfDaySide && requestedHalfSide && lv.halfDaySide !== requestedHalfSide) return false;
      const ls = String(lv.startDate || '').slice(0, 10);
      const le = String(lv.endDate || ls).slice(0, 10);
      return ls && le && effectiveReqStart <= le && ls <= effectiveReqEnd;
    });
    if (overlapping) {
      return showToast('This leave overlaps an existing leave request.', 'warning');
    }

    const newLeave = {
      id: (window.genId ? window.genId("l_") : "l_" + Date.now()),
      userId: currentUser.id,
      userName: currentUser.name,
      userRole: currentUser.role,
      type,
      dayDuration: durationType,
      isHalfDay: durationType === "half",
      // Which half a half-day leave takes off. Nothing for a full day.
      halfDaySide: durationType === "half" ? getSelectedHalfDaySide() : null,
      days: calculatedDays,
      startDate: effectiveReqStart,
      endDate: effectiveReqEnd,
      reason,
      attachmentName,
      attachmentUrl,
      attachmentLocalKey,
      status: Object.keys(initialApprovals).length === 0 ? "approved" : "pending",
      approvals: initialApprovals,
    };

    if (window.store && window.store.leaves && typeof window.store.leaves.add === "function") {
      window.store.leaves.add(newLeave);
      demoLeaves = window.store.leaves.getAll();
    } else {
      demoLeaves.unshift(newLeave);
    }
    if (window.MASTER_DATA) {
      window.MASTER_DATA.leaves = demoLeaves;
      if (window.saveDataToStorage) window.saveDataToStorage();
    }

    if (typeof window.addWorkflowNotification === "function") {
      const firstNotifTargets = [];
      const normR = (r) => window.normalizeRole ? window.normalizeRole(r) : String(r || "").toLowerCase();
      if (initialApprovals.dm || initialApprovals.lm) {
        const directMgrId = currentUser.managerId || currentUser.dmId;
        if (directMgrId && directMgrId !== currentUser.id) firstNotifTargets.push(directMgrId);
      } else if (initialApprovals.bu) {
        if (currentUser.managerId && currentUser.managerId !== currentUser.id) {
          firstNotifTargets.push(currentUser.managerId);
        } else {
          const myLines = _leaveUserLineIds(currentUser);
          allUsers
            .filter((u) => normR(u.role) === "business_unit" && _isActiveLeaveUser(u) && u.id !== currentUser.id && (myLines.length === 0 || _leaveUserLineIds(u).some((lid) => myLines.includes(lid))))
            .forEach((u) => firstNotifTargets.push(u.id));
        }
      } else if (initialApprovals.admin) {
        allUsers.filter((u) => normR(u.role) === "admin" && _isActiveLeaveUser(u) && u.id !== currentUser.id)
          .forEach((u) => firstNotifTargets.push(u.id));
      } else if (initialApprovals.hr) {
        allUsers.filter((u) => normR(u.role) === "hr" && _isActiveLeaveUser(u) && u.id !== currentUser.id)
          .forEach((u) => firstNotifTargets.push(u.id));
      }
      Array.from(new Set(firstNotifTargets)).forEach((targetUid) => {
        window.addWorkflowNotification({
          userId: targetUid,
          type: "leave_submission",
          title: "New Leave Request for Review",
          message: `${currentUser.name} submitted a leave request (${type}) for ${calculatedDays} days.`,
          link: "leaves.html",
          icon: "🏖️",
          badgeClass: "bg-warning",
          actorName: currentUser.name,
          action: "submitted",
        });
      });
    }

    showToast(
      newLeave.status === "approved"
        ? "Leave approved automatically."
        : "Leave request submitted for approval successfully!",
      "success",
    );
    e.target.reset();
    const resetToday = getSysToday();
    const sInp = document.getElementById("startDate");
    const eInp = document.getElementById("endDate");
    if (sInp) sInp.value = resetToday;
    if (eInp) {
      eInp.value = resetToday;
      eInp.min = resetToday;
    }
    calcDays();
    const holidayNotice = document.getElementById("leaveHolidayNotice");
    if (holidayNotice) holidayNotice.classList.add("d-none");
    calculateBalances();
    renderHistory();
    renderPendingApprovals();
    if (typeof renderHrAllLeaves === "function") renderHrAllLeaves();
    if (typeof window.renderTopbar === "function") window.renderTopbar();
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  document
    .getElementById("historyFilter")
    ?.addEventListener("change", renderHistory);
}

/**
 * A half day is one date. While Half Day is selected the end date follows the start
 * date and cannot be edited, instead of staying open and being ignored on submit.
 */
function syncLeaveEndDateToDuration() {
  const durationType =
    document.querySelector('input[name="leaveDurationType"]:checked')?.value ||
    "full";
  const startInput = document.getElementById("startDate");
  const endInput = document.getElementById("endDate");
  const sideGroup = document.getElementById("halfDaySideGroup");
  if (sideGroup) sideGroup.style.display = durationType === "half" ? "" : "none";
  if (!endInput) return;
  if (durationType === "half") {
    endInput.disabled = true;
    if (startInput) endInput.value = startInput.value || "";
  } else {
    endInput.disabled = false;
  }
}
window.syncLeaveEndDateToDuration = syncLeaveEndDateToDuration;

/**
 * The side picked in the form. Nothing picked means the afternoon, the same answer a
 * stored leave with no side gets.
 */
function getSelectedHalfDaySide() {
  const picked = String(document.querySelector('input[name="leaveHalfDaySide"]:checked')?.value || "").trim().toLowerCase();
  return picked === "am" || picked === "morning" ? "am" : "pm";
}

const leavesApp = {
  onDurationTypeChange() {
    const durationType =
      document.querySelector('input[name="leaveDurationType"]:checked')
        ?.value || "full";
    syncLeaveEndDateToDuration();
    const daysCountInput = document.getElementById("daysCount");
    if (durationType === "half") {
      daysCountInput.value = "Half Day";
    } else {
      calcDays();
    }
  },
};

window.onDurationTypeChange = function () {
  leavesApp.onDurationTypeChange();
};

function calcDays() {
  const durationType =
    document.querySelector('input[name="leaveDurationType"]:checked')?.value ||
    "full";
  syncLeaveEndDateToDuration();
  const daysCount = document.getElementById("daysCount");
  const holidayNotice = document.getElementById("leaveHolidayNotice");

  if (durationType === "half") {
    if (daysCount) daysCount.value = "Half Day";
    if (holidayNotice) holidayNotice.classList.add("d-none");
    return;
  }

  const start = document.getElementById("startDate")?.value || "";
  const end = document.getElementById("endDate")?.value || "";

  if (start && end) {
    const res = resolveLeaveDaysDetailed(start, end);
    if (!res.isValid) {
      if (daysCount) daysCount.value = res.error || "Invalid Dates";
      if (holidayNotice) holidayNotice.classList.add("d-none");
      return;
    }
    const days = res.totalDays;
    const daysWord = days === 1 ? "Day" : "Days";

    if (daysCount) daysCount.value = `${days} ${daysWord}`;

    if (holidayNotice) {
      const noticeParts = [];
      if (res.excludedFridays > 0) {
        noticeParts.push(
          `<svg class="badge-svg-icon text-primary" viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 18a8 8 0 1 1 8-8 8 8 0 0 1-8 8z"/><path d="M12 6v6l4 2"/></svg> ${res.excludedFridays} Friday(s) excluded (statutory paid rest day)`
        );
      }
      if (res.excludedThursdays > 0) {
        const companySettings = (window.store && window.store.companySettings ? window.store.companySettings.get() : {}) || {};
        const secDay = companySettings?.secondaryWeekendDay || (companySettings?.isThursdayWeekend ? "thursday" : "none");
        const secDayName = secDay === "saturday" ? "Saturday(s)" : (secDay === "thursday" ? "Thursday(s)" : "Weekly rest day(s)");
        noticeParts.push(
          `<svg class="badge-svg-icon text-info" viewBox="0 0 24 24"><rect width="18" height="18" x="3" y="4" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> ${res.excludedThursdays} ${secDayName} excluded (company weekly rest day)`
        );
      }
      if (res.excludedHolidays.length > 0) {
        const titles = res.excludedHolidays
          .map((h) => {
            const durLabel = h.duration === "half" ? "Half Day" : "Full Day";
            return `<strong>${window.escapeHtml(h.title)}</strong> (${window.escapeHtml(h.date)} - ${durLabel})`;
          })
          .join(", ");
        noticeParts.push(
          `<svg class="badge-svg-icon text-success" viewBox="0 0 24 24"><rect width="18" height="18" x="3" y="4" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="m9 16 2 2 4-4"/></svg> <strong>Official holidays:</strong> ${titles}`
        );
      }

      if (noticeParts.length > 0) {
        holidayNotice.classList.remove("d-none");
        holidayNotice.innerHTML = noticeParts.join("<br>");
      } else {
        holidayNotice.classList.add("d-none");
      }
    }
  } else {
    if (holidayNotice) holidayNotice.classList.add("d-none");
  }
}

/**
 * Resolves leave days and detects any overlapping official public holidays and weekly rest days.
 * Excludes official public holidays and Fridays (statutory paid weekly rest) from deductible leave days.
 * If a public holiday is half day, 0.5 is deducted instead of 1.0.
 */
function resolveLeaveDaysDetailed(start, end) {
  if (!start || !end) {
    return { totalDays: 0, isValid: false, excludedHolidays: [], excludedFridays: 0, excludedThursdays: 0, error: "Missing start or end date" };
  }

  const s = new Date(start + "T00:00:00");
  const e = new Date(end + "T00:00:00");
  if (isNaN(s.getTime()) || isNaN(e.getTime())) {
    return { totalDays: 0, isValid: false, excludedHolidays: [], excludedFridays: 0, excludedThursdays: 0, error: "Invalid date format" };
  }

  if (s > e) {
    return { totalDays: 0, isValid: false, excludedHolidays: [], excludedFridays: 0, excludedThursdays: 0, error: "End date must be on or after start date" };
  }

  const spanDays = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  const MAX_LEAVE_SPAN_DAYS = 366;
  if (spanDays > MAX_LEAVE_SPAN_DAYS) {
    return { totalDays: 0, isValid: false, isExceedingMaxSpan: true, excludedHolidays: [], excludedFridays: 0, excludedThursdays: 0, error: "Leave span exceeds 365 days" };
  }

  const startD = s;
  const endD = e;

  let publicHolidays =
    (window.store && window.store.publicHolidays && typeof window.store.publicHolidays.getAll === "function"
      ? window.store.publicHolidays.getAll()
      : null) ||
    (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.publicHolidays)
      ? window.MASTER_DATA.publicHolidays
      : null);
  if (!Array.isArray(publicHolidays) || publicHolidays.length === 0) {
    try {
      const rawHol = localStorage.getItem("pharma_public_holidays");
      if (rawHol) {
        const parsedHol = JSON.parse(rawHol);
        if (Array.isArray(parsedHol)) publicHolidays = parsedHol;
      }
    } catch (e) {}
  }
  if (!Array.isArray(publicHolidays)) publicHolidays = [];

  const companySettings = ((window.store && window.store.companySettings)
    ? window.store.companySettings.get()
    : (window.MASTER_DATA && window.MASTER_DATA.companySettings)) || {};
  const secDay = companySettings.secondaryWeekendDay || (companySettings.isThursdayWeekend ? "thursday" : "none");
  const secMode = companySettings.secondaryWeekendMode || "full_day";

  let count = 0;
  const excludedHolidays = [];
  let excludedFridays = 0;
  let excludedSecondaryDays = 0;

  const cur = new Date(startD);
  let loopCount = 0;
  while (cur <= endD && loopCount < MAX_LEAVE_SPAN_DAYS) {
    loopCount++;
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, "0");
    const d = String(cur.getDate()).padStart(2, "0");
    const dateStr = `${y}-${m}-${d}`;
    const dayOfWeek = cur.getDay(); // 0: Sun, 1: Mon, ..., 4: Thu, 5: Fri, 6: Sat
    const isFriday = dayOfWeek === 5;
    const isSecondary = (secDay === "saturday" && dayOfWeek === 6) || (secDay === "thursday" && dayOfWeek === 4);

    const holidayMatch = publicHolidays.find((h) => h.date === dateStr);
    if (isFriday) {
      excludedFridays++;
      if (holidayMatch) excludedHolidays.push(holidayMatch);
    } else if (isSecondary && secMode === "full_day") {
      excludedSecondaryDays++;
      if (holidayMatch) excludedHolidays.push(holidayMatch);
    } else if (holidayMatch) {
      excludedHolidays.push(holidayMatch);
      if (holidayMatch.duration === "half") {
        count += 0.5;
      }
    } else if (isSecondary) {
      if (secMode === "full_day") {
        excludedSecondaryDays++;
      } else {
        // PM Only weekend: morning is a working day, so deducting 0.5 day
        count += 0.5;
        excludedSecondaryDays += 0.5;
      }
    } else {
      count += 1;
    }

    cur.setDate(cur.getDate() + 1);
  }

  return {
    totalDays: count,
    isValid: true,
    excludedHolidays,
    excludedFridays,
    excludedThursdays: excludedSecondaryDays,
  };
}

function resolveLeaveDays(start, end) {
  const res = resolveLeaveDaysDetailed(start, end);
  return res.isValid ? res.totalDays : 0;
}

/**
 * The leave-day rules are implemented once, in js/app.js, and exposed as
 * window.PharmaLeaveRules. They used to be declared here too: a top-level function
 * declaration in this file overwrote the global app.js had set, so each guard
 * ("use app.js's version if it exists") found itself and called itself until the stack
 * ran out. These wrappers keep the call sites readable and cannot shadow anything.
 */
function leaveDaysInRange(leave, fromStr, toStr) {
  return window.PharmaLeaveRules.daysInRange(leave, fromStr, toStr);
}

function leaveDaysInYear(leave, year) {
  return window.PharmaLeaveRules.daysInYear(leave, year);
}

function updateUIForUser() {
  const roleDisplay = document.getElementById("currentUserRoleBadge");
  const nameDisplay = document.getElementById("currentUserNameDisplay");
  if (roleDisplay) roleDisplay.textContent = currentUser.role || "Medical Rep";
  if (nameDisplay) nameDisplay.textContent = currentUser.name;

  const role = window.normalizeRole
    ? window.normalizeRole(currentUser.role)
    : (currentUser.role || "medical_rep").toLowerCase();
  const isManager = window.isManagerRole
    ? window.isManagerRole(currentUser) ||
      window.hasAnyRole(["hr", "admin"], currentUser)
    : role !== "medical_rep";

  const managerSection = document.getElementById("managerSection");
  if (managerSection) {
    // Marco, 2026-12-30: a PM does not see their line's leaves.
    managerSection.classList.toggle("d-none", !isManager || role === "product_manager");
  }

  const hrHolidaySection = document.getElementById("hrHolidaySection");
  if (hrHolidaySection) {
    const isHrOrAdmin = role === "hr" || role === "admin";
    hrHolidaySection.classList.toggle("d-none", !isHrOrAdmin);
    if (isHrOrAdmin) {
      try {
        renderDeclaredHolidaysList();
        initHrBalanceControl();
      } catch (err) {
        console.error("Error in HR holiday/balance control:", err);
      }
    }
  }

  const hrAllLeavesSection = document.getElementById("hrAllLeavesSection");
  if (hrAllLeavesSection) {
    const isHrOrAdmin = role === "hr" || role === "admin";
    hrAllLeavesSection.classList.toggle("d-none", !isHrOrAdmin);
    if (isHrOrAdmin) {
      try {
        initHrAllLeavesControl();
        renderHrAllLeaves();
      } catch (err) {
        console.error("Error in HR all leaves section:", err);
      }
    }
  }

  try {
    renderHistory();
  } catch (err) {
    console.error("Error in renderHistory:", err);
  }

  if (isManager) {
    try {
      renderPendingApprovals();
    } catch (err) {
      console.error("Error in renderPendingApprovals:", err);
    }
  }
}

/**
 * Dynamically computes employee rollover balance from previous year based on companySettings.
 * Real-world policy: Leaves taken in the new year consume carried-over balance FIRST before deducting from new year quota.
 */
function getEmployeeLeaveRollover(userId, targetYear) {
  const companySettings = ((window.store && window.store.companySettings)
    ? window.store.companySettings.get()
    : (window.MASTER_DATA && window.MASTER_DATA.companySettings)) || {};

  if (companySettings.allowLeaveRollover === false) {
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

  const allUsers = _getLeavesUsers();
  const userObj = allUsers.find((u) => u.id === userId) || {};
  const userBalance = userObj.leaveBalance || {};
  const annualTotal = userBalance.annual !== undefined ? Number(userBalance.annual) : 21;

  const currentYear = targetYear || (window.getSystemDate ? window.getSystemDate() : new Date()).getFullYear();
  const prevYearStr = String(currentYear - 1);
  const currentYearStr = String(currentYear);
  const _lNow = (window.getSystemDate && window.getSystemDate()) || new Date();
  const todayStr = (typeof window.getSystemTodayStr === "function")
    ? window.getSystemTodayStr()
    : `${_lNow.getFullYear()}-${String(_lNow.getMonth() + 1).padStart(2, "0")}-${String(_lNow.getDate()).padStart(2, "0")}`;

  const allLeaves = (window.store && window.store.leaves
    ? (typeof window.store.leaves.getAll === "function" ? window.store.leaves.getAll() : window.store.leaves)
    : (window.MASTER_DATA && window.MASTER_DATA.leaves)) || (typeof demoLeaves !== "undefined" ? demoLeaves : []) || [];

  let prevYearUsed = 0;
  allLeaves.forEach((l) => {
    if (l.userId === userId && l.status === "approved" && l.type === "annual" && l.startDate) {
      // Only the days that actually fall in the previous year are charged to it
      const daysInPrevYear = leaveDaysInYear(l, prevYearStr);
      if (daysInPrevYear) prevYearUsed += daysInPrevYear;
    }
  });

  // Hired in (or after) the target year: there is no previous year to carry from
  const hireYear = Number(String(userObj.hireDate || "").slice(0, 4)) || 0;
  const leftover = hireYear >= currentYear ? 0 : Math.max(0, annualTotal - prevYearUsed);
  const maxCap = companySettings.leaveRolloverMaxDays !== undefined ? Number(companySettings.leaveRolloverMaxDays) : 5;
  const initialCarriedOver = maxCap > 0 ? Math.min(leftover, maxCap) : leftover;

  const graceMonths = Number(companySettings.leaveRolloverGraceMonths) || 3;
  let expiryDate = `${currentYear}-03-31`;
  if (graceMonths === 1) expiryDate = `${currentYear}-01-31`;
  else if (graceMonths === 3) expiryDate = `${currentYear}-03-31`;
  else if (graceMonths === 6) expiryDate = `${currentYear}-06-30`;
  else if (graceMonths === 12) expiryDate = `${currentYear}-12-31`;

  let gracePeriodApprovedTaken = 0;
  let postGraceApprovedTaken = 0;
  allLeaves.forEach((l) => {
    if (l.userId === userId && l.status === "approved" && l.type === "annual" && l.startDate) {
      const daysThisYear = leaveDaysInYear(l, currentYearStr);
      if (!daysThisYear) return;
      // Classify the days, not the leave: one that crosses the expiry date has days
      // on both sides of it
      const daysInGrace = Math.min(leaveDaysInRange(l, `${currentYearStr}-01-01`, expiryDate), daysThisYear);
      gracePeriodApprovedTaken += daysInGrace;
      postGraceApprovedTaken += Math.max(0, daysThisYear - daysInGrace);
    }
  });

  const consumedFromRollover = Math.min(initialCarriedOver, gracePeriodApprovedTaken);
  const remainingRollover = Math.max(0, initialCarriedOver - consumedFromRollover);
  const consumedFromNewAnnual = Math.max(0, gracePeriodApprovedTaken - initialCarriedOver) + postGraceApprovedTaken;

  const isValid = initialCarriedOver > 0 && todayStr <= expiryDate;
  const isExpired = remainingRollover > 0 && todayStr > expiryDate;

  return {
    initialCarriedOver,
    consumedFromRollover,
    remainingRollover,
    carriedOver: remainingRollover,
    isValid,
    isExpired,
    expiryDate,
    maxCap,
    graceMonths,
    consumedFromNewAnnual,
  };
}
window.getEmployeeLeaveRollover = getEmployeeLeaveRollover;

/**
 * Dynamically computes and updates leave balances based on approved leaves.
 * Real-world policy: Approved leaves are only deducted from 'Used' once their start date has actually arrived.
 * FIFO Rule: Leaves taken in the new year consume carried-over balance FIRST before deducting from new year quota.
 */
function calculateBalances() {
  const allUsers = _getLeavesUsers();
  const userObj = allUsers.find((u) => u.id === currentUser.id) || currentUser;
  const userBalance = userObj.leaveBalance || currentUser.leaveBalance || {};
  const rollover = getEmployeeLeaveRollover(currentUser.id);
  const baseAnnual = userBalance.annual !== undefined ? Number(userBalance.annual) : 21;

  const isWithinGrace = rollover.isValid;
  const activeAnnualTotal = isWithinGrace ? (baseAnnual + rollover.initialCarriedOver) : baseAnnual;

  const totals = {
    annual: activeAnnualTotal,
    sick: userBalance.sick !== undefined ? Number(userBalance.sick) : 7,
    emergency:
      userBalance.emergency !== undefined
        ? Number(userBalance.emergency)
        : userBalance.casual !== undefined
          ? Number(userBalance.casual)
          : 6,
  };
  let used = { annual: 0, sick: 0, emergency: 0 };
  let pendingCounts = { annual: 0, sick: 0, emergency: 0 };

  const allLeaves =
    (window.store && window.store.leaves
      ? window.store.leaves.getAll()
      : (window.MASTER_DATA && window.MASTER_DATA.leaves)) || demoLeaves;

  const currentYearStr = String(((window.getSystemDate && window.getSystemDate()) || new Date()).getFullYear());

  allLeaves.forEach((l) => {
    if (l.userId === currentUser.id) {
      // A leave that straddles New Year is charged to each year for its own days
      const daysThisYear = leaveDaysInYear(l, currentYearStr);
      const d = daysThisYear === null ? (parseFloat(l.days) || 1) : daysThisYear;
      if (!d) return;
      if (l.status === "approved") {
        if (l.type === "annual") {
          used.annual += d;
        } else if (l.type === "casual" || l.type === "emergency") {
          used.emergency += d;
        } else if (l.type === "sick") {
          used.sick += d;
        }
      } else if (String(l.status || "").toLowerCase().startsWith("pending")) {
        if (l.type === "annual") {
          pendingCounts.annual += d;
        } else if (l.type === "casual" || l.type === "emergency") {
          pendingCounts.emergency += d;
        } else if (l.type === "sick") {
          pendingCounts.sick += d;
        }
      }
    }
  });

  // After grace period ends, any days paid from rollover are NOT charged against the new annual quota
  if (!isWithinGrace && rollover.initialCarriedOver > 0) {
    used.annual = rollover.consumedFromNewAnnual;
  }

  const badgeEl = document.getElementById("annualRolloverBadge");
  if (badgeEl) {
    if (rollover.isValid && rollover.initialCarriedOver > 0) {
      badgeEl.classList.remove("d-none");
      const remainingMsgEn = rollover.consumedFromRollover > 0
        ? `${rollover.remainingRollover} left of ${rollover.initialCarriedOver} (${rollover.consumedFromRollover} consumed first)`
        : `+${rollover.initialCarriedOver} days`;

      badgeEl.innerHTML = `
        <div class="mt-2 pt-2 border-top rollover-border-active">
          <div class="p-2 rounded-3 rollover-banner-active">
            <div class="d-flex justify-content-between align-items-center mb-1">
              <span class="fw-bold text-success-emphasis d-flex align-items-center gap-1">
                <i class="fas fa-rotate"></i> Carried Over (Deducted First):
              </span>
              <span class="badge bg-success text-white fw-bold px-2 py-1">${remainingMsgEn}</span>
            </div>
            <div class="text-danger fw-semibold d-flex align-items-center gap-1 rollover-expiry-countdown">
              <i class="fas fa-hourglass-half"></i> Expires on: ${rollover.expiryDate}
            </div>
          </div>
        </div>`;
    } else if (rollover.isExpired) {
      badgeEl.classList.remove("d-none");
      badgeEl.innerHTML = `
        <div class="mt-2 pt-2 border-top rollover-border-expired">
          <div class="p-2 rounded-3 rollover-banner-expired">
            <div class="d-flex justify-content-between align-items-center">
              <span class="rollover-expired-label"><i class="fas fa-clock-rotate-left me-1"></i>Rollover expired (${rollover.remainingRollover}d forfeited)</span>
              <span class="fw-semibold rollover-expiry-date">${rollover.expiryDate}</span>
            </div>
          </div>
        </div>`;
    } else {
      badgeEl.classList.add("d-none");
    }
  }

  ["annual", "sick", "emergency"].forEach((type) => {
    const rem = Math.max(0, totals[type] - used[type]);
    const elRem = document.getElementById(`${type}Remaining`);
    const elUsed = document.getElementById(`${type}Used`);
    const elTotal = document.getElementById(`${type}Total`);
    const elProg = document.getElementById(`${type}Progress`);
    const elPending = document.getElementById(`${type}PendingNote`);

    if (elRem) elRem.textContent = rem;
    if (elUsed) elUsed.textContent = used[type];
    if (elTotal) elTotal.textContent = totals[type];
    if (elProg)
      elProg.style.width = `${totals[type] > 0 ? Math.min(100, (used[type] / totals[type]) * 100) : 0}%`;

    if (elPending) {
      if (pendingCounts[type] > 0) {
        elPending.textContent = `(${pendingCounts[type]} pending)`;
        elPending.className = "ms-1 badge bg-warning-subtle text-warning border leave-pending-chip";
      } else {
        elPending.textContent = "";
        elPending.className = "";
      }
    }
  });
}


/**
 * Resolves the actual manager/approver display name for a specific approval tier.
 */
function resolveApproverDisplayName(leave, level, lang) {
  const allUsers = (window.store && window.store.users ? window.store.users.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];
  const app = (leave && leave.approvals && leave.approvals[level]) || {};

  if (app.approverId) {
    const foundById = allUsers.find((u) => u && u.id === app.approverId);
    if (foundById && foundById.name) {
      return foundById.name;
    }
  }

  if (app.approverName && typeof app.approverName === "string") {
    let clean = app.approverName
      .replace(/\s*\((?:DM|LM|HR|Self)\)/gi, "")
      .trim();
    if (
      clean &&
      clean.toLowerCase() !== "self" &&
      clean.toLowerCase() !== "dm" &&
      clean.toLowerCase() !== "lm" &&
      clean.toLowerCase() !== "hr"
    ) {
      const foundUser = allUsers.find(
        (u) =>
          (u && u.name && u.name.toLowerCase() === clean.toLowerCase()) ||
          (u && u.nameAr && u.nameAr === clean),
      );
      if (foundUser) {
        return foundUser.name;
      }
      return clean;
    }
  }

  const applicantUser = allUsers.find((u) => u && u.id === leave.userId) || {};

  if (level === "dm") {
    const dmUser = allUsers.find((u) => u && u.id === applicantUser.managerId);
    if (dmUser) {
      return dmUser.name;
    }
    return "District Manager";
  }

  if (level === "lm") {
    let lmUser = null;
    if (
      applicantUser.role === "district_manager" ||
      applicantUser.role === "dm"
    ) {
      lmUser = allUsers.find((u) => u && u.id === applicantUser.managerId);
    } else {
      const dmUser = allUsers.find((u) => u && u.id === applicantUser.managerId);
      if (dmUser && dmUser.managerId) {
        lmUser = allUsers.find((u) => u && u.id === dmUser.managerId);
      }
    }
    if (lmUser) {
      return lmUser.name;
    }
    return "Line Manager";
  }

  if (level === "bu") {
    let buUser = allUsers.find((u) => u && (u.role === "business_unit" || u.role === "bu"));
    if (buUser) {
      return buUser.name;
    }
    return "Business Unit Head";
  }

  if (level === "hr") {
    const hrUser = allUsers.find((u) => u && (u.role === "hr" || u.role === "HR"));
    if (hrUser) {
      return hrUser.name;
    }
    return "HR Department";
  }

  return level.toUpperCase();
}

function getApproverDisplayName(leave, level, lang) {
  return resolveApproverDisplayName(leave, level, lang);
}

window.getApproverDisplayName = resolveApproverDisplayName;

function renderHistory() {
  const filter = document.getElementById("historyFilter")?.value || "all";
  const tbody = document.getElementById("historyTableBody");
  if (!tbody) return;
  tbody.replaceChildren();

  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const isAdminViewer = (window.normalizeRole ? window.normalizeRole(currentUser.role) : (currentUser.role || "").toLowerCase()) === "admin";
  const freshLeaves = _getAllLeavesFresh();
  const myLeaves = freshLeaves.filter(
    (l) =>
      (l.userId === currentUser.id || isAdminViewer) &&
      (filter === "all" || (filter === "pending" ? String(l.status || "").toLowerCase().startsWith("pending") : l.status === filter)),
  );

  if (myLeaves.length === 0) {
    const noHistoryTxt = leaveTranslations[lang]?.noHistory || leaveTranslations.en?.noHistory || "No leave history found.";
    tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-4">${noHistoryTxt}</td></tr>`;
    return;
  }

  myLeaves.forEach((l) => {
    const typeKey = l.type === "maternityPaternity" ? "maternityPaternity" : l.type + "Leave";
    const typeLabel = leaveTranslations[lang]?.[typeKey] || l.type;
    const durationLabel = formatLeaveDurationText(l, lang);

    const app = l.approvals || {};
    let stepsHtml = "";

    const dmName = getApproverDisplayName(l, "dm", lang);
    const lmName = getApproverDisplayName(l, "lm", lang);
    const buName = getApproverDisplayName(l, "bu", lang);
    const hrName = getApproverDisplayName(l, "hr", lang);

    if (app.dm && app.dm.status) {
      stepsHtml += `
        <div>
          <span class="approval-step-tag ${window.escapeHtml(app.dm.status)}">
            ${window.escapeHtml(dmName)}: ${window.escapeHtml((app.dm.status || "").toUpperCase())} ${app.dm.updatedAt ? `(${window.escapeHtml(app.dm.updatedAt)})` : ""}
          </span>
        </div>
      `;
    }

    if (app.lm && app.lm.status) {
      stepsHtml += `
        <div>
          <span class="approval-step-tag ${window.escapeHtml(app.lm.status)}">
            ${window.escapeHtml(lmName)}: ${window.escapeHtml((app.lm.status || "").toUpperCase())} ${app.lm.updatedAt ? `(${window.escapeHtml(app.lm.updatedAt)})` : ""}
          </span>
        </div>
      `;
    }

    if (app.bu && app.bu.status) {
      stepsHtml += `
        <div>
          <span class="approval-step-tag ${window.escapeHtml(app.bu.status)}">
            ${window.escapeHtml(buName)}: ${window.escapeHtml((app.bu.status || "").toUpperCase())} ${app.bu.updatedAt ? `(${window.escapeHtml(app.bu.updatedAt)})` : ""}
          </span>
        </div>
      `;
    }

    if (app.hr && app.hr.status) {
      stepsHtml += `
        <div>
          <span class="approval-step-tag ${window.escapeHtml(app.hr.status)}">
            ${window.escapeHtml(hrName)}: ${window.escapeHtml((app.hr.status || "").toUpperCase())} ${app.hr.updatedAt ? `(${window.escapeHtml(app.hr.updatedAt)})` : ""}
          </span>
        </div>
      `;
    }

    if (app.gm && app.gm.status) {
      stepsHtml += `
        <div>
          <span class="approval-step-tag ${window.escapeHtml(app.gm.status)}">
            General Manager: ${window.escapeHtml((app.gm.status || "").toUpperCase())} ${app.gm.updatedAt ? `(${window.escapeHtml(app.gm.updatedAt)})` : ""}
          </span>
        </div>
      `;
    }

    if (app.admin && app.admin.status) {
      stepsHtml += `
        <div>
          <span class="approval-step-tag ${window.escapeHtml(app.admin.status)}">
            Admin: ${window.escapeHtml((app.admin.status || "").toUpperCase())} ${app.admin.updatedAt ? `(${window.escapeHtml(app.admin.updatedAt)})` : ""}
          </span>
        </div>
      `;
    }

    const todayStr = getSysToday();
    const isFuture = l.startDate && l.startDate > todayStr;
    const stLower = String(l.status || "").toLowerCase();
    const canDelete = (stLower.startsWith("pending") || (stLower === "approved" && isFuture)) && (l.userId === currentUser.id || isAdminViewer);

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>
        <strong class="leave-item-title">${window.escapeHtml(typeLabel)}</strong>
      </td>
      <td>
        <div class="d-flex flex-column align-items-start gap-1">
          ${formatLeaveDateDisplay(l.startDate, l.endDate, lang)}
          <span class="badge duration-badge mt-1">${window.escapeHtml(durationLabel)}</span>
        </div>
      </td>
      <td>
        ${_renderLeaveAttachmentHtml(l)}
      </td>
      <td>
        <div class="approval-steps-flow">
          ${stepsHtml}
        </div>
      </td>
      <td>
          ${window.renderStatusBadge ? window.renderStatusBadge(l.status) : `<span class="badge status-badge ${l.status === "approved" ? "bg-success" : l.status === "rejected" ? "bg-danger" : "bg-warning text-dark"}">${window.escapeHtml((l.status || "").toUpperCase())}</span>`}
          ${
            canDelete
              ? `<button type="button" class="btn btn-sm btn-outline-danger py-0 px-2 mt-1 leave-delete-btn" data-action="delete-leave" data-leave-id="${window.escapeHtml(l.id)}">
                   <i class="fas fa-trash me-1"></i>Delete
                 </button>`
              : ""
          }
          ${
            l.status === "rejected" && l.rejectionReason
              ? `<div class="mt-1 small text-danger rejection-reason-box" title="${window.escapeHtml(l.rejectionReason)}">
                   <i class="fas fa-comment-dots me-1"></i><strong>Reason:</strong> ${window.escapeHtml(l.rejectionReason)}
                 </div>`
              : ""
          }
      </td>
    `;
    tbody.appendChild(tr);
  });

  if (tbody && !tbody.dataset.deleteBound) {
    tbody.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action='delete-leave']");
      if (!btn) return;
      const leaveId = btn.getAttribute("data-leave-id");
      if (leaveId && typeof window.deleteMyLeave === "function") {
        window.deleteMyLeave(leaveId);
      }
    });
    tbody.dataset.deleteBound = "true";
  }
}

window.deleteMyLeave = async function(leaveId) {
  const todayStr = getSysToday();
  demoLeaves = _getAllLeavesFresh();

  const idx = demoLeaves.findIndex((l) => l.id === leaveId);
  if (idx < 0) return;
  const l = demoLeaves[idx];

  const isOwner = currentUser && l.userId === currentUser.id;
  const isAdmin = currentUser && (window.normalizeRole ? window.normalizeRole(currentUser.role) : (currentUser.role || "").toLowerCase()) === "admin";
  if (!isOwner && !isAdmin) {
    showToast("Permission denied: You can only delete your own leave requests.", "error");
    return;
  }

  const isFuture = l.startDate && String(l.startDate).slice(0, 10) > todayStr;
  const stLower = String(l.status || "").toLowerCase();
  const canDelete = stLower.startsWith("pending") || (stLower === "approved" && isFuture) || isAdmin;

  if (!canDelete) {
    showToast(
      "Cannot delete an approved leave that has already started or passed.",
      "warning"
    );
    return;
  }

  const confirmMsg = l.status === "approved"
    ? "Are you sure you want to cancel and delete this approved leave? The days will remain in your balance."
    : "Are you sure you want to delete this leave request?";

  if (!(await window.pharmaConfirm(confirmMsg, { title: "Delete leave request?", confirmText: "Delete", cancelText: "Keep Leave" }))) return;

  if (window.store && window.store.leaves && typeof window.store.leaves.delete === "function") {
    window.store.leaves.delete(leaveId);
    demoLeaves = window.store.leaves.getAll();
  } else {
    demoLeaves.splice(idx, 1);
  }
  if (window.MASTER_DATA) {
    window.MASTER_DATA.leaves = demoLeaves;
    if (typeof window.saveDataToStorage === "function") window.saveDataToStorage();
  }

  renderHistory();
  calculateBalances();
  if (typeof renderPendingApprovals === "function") renderPendingApprovals();
  if (typeof renderHrAllLeaves === "function") renderHrAllLeaves();

  showToast(
    "Leave deleted successfully and balance updated.",
    "success"
  );
};

function renderPendingApprovals() {
  const container = document.getElementById("pendingApprovalsContainer");
  if (!container) return;
  container.replaceChildren();

  currentUser = (window.checkAuth && window.checkAuth()) || currentUser;
  const role = window.normalizeRole
    ? window.normalizeRole(currentUser.role)
    : (currentUser.role || "medical_rep").toLowerCase().replace(/\s+/g, "_");

  const allLeaves =
    (window.store && window.store.leaves
      ? window.store.leaves.getAll()
      : (window.MASTER_DATA && window.MASTER_DATA.leaves)) || demoLeaves;

  const pending = allLeaves.filter((l) => {
    if (!l || l.status === "rejected" || l.status === "approved") return false;
    // Strict self-approval prevention: never show own requests in pending approvals
    if (l.userId === currentUser.id) return false;

    const app = l.approvals || {};

    const hrStatus = (app.hr && app.hr.status ? app.hr.status : "").toLowerCase();
    const gmStatus = (app.gm && app.gm.status ? app.gm.status : "").toLowerCase();
    const buStatus = (app.bu && app.bu.status ? app.bu.status : "").toLowerCase();
    const lmStatus = (app.lm && app.lm.status ? app.lm.status : "").toLowerCase();
    const dmStatus = (app.dm && app.dm.status ? app.dm.status : "").toLowerCase();
    const adminStatus = (app.admin && app.admin.status ? app.admin.status : "").toLowerCase();

    const dmDone = !app.dm || app.dm.status === "approved" || app.dm.status === "skipped";
    const lmDone = !app.lm || app.lm.status === "approved" || app.lm.status === "skipped";
    const buDone = !app.bu || app.bu.status === "approved" || app.bu.status === "skipped";
    const gmDone = !app.gm || app.gm.status === "approved" || app.gm.status === "skipped";
    const adminDone = !app.admin || app.admin.status === "approved" || app.admin.status === "skipped";

    // General Manager (GM) is strictly view-only and does not approve leaves
    if (role === "general_manager" || role === "gm") {
      return false;
    }

    // System Administrator review check
    if (role === "admin") {
      if (adminStatus === "pending") return true;
      if (gmStatus === "pending" && dmDone && lmDone && buDone) return true;
      if (hrStatus === "pending" && dmDone && lmDone && buDone && gmDone && adminDone) return true;
      return false;
    }

    // HR organization-wide review check (only when previous managerial steps are complete)
    if (role === "hr") {
      return hrStatus === "pending" && dmDone && lmDone && buDone && gmDone && adminDone;
    }

    // BU Manager approval check (fail-closed)
    if (role === "business_unit" || role === "bu") {
      if (typeof window.canApproveFor !== "function" || !window.canApproveFor(l.userId)) {
        return false;
      }
      return buStatus === "pending" && dmDone && lmDone;
    }

    // Verify applicant is in current manager's hierarchy to prevent unauthorized approvals
    let isSubordinate = false;
    if (typeof window.canApproveFor === "function" && window.canApproveFor(l.userId)) {
      isSubordinate = true;
    } else {
      const allUsers = (window.store && window.store.users ? window.store.users.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];
      const applicant = allUsers.find((u) => u && u.id === l.userId);
      if (applicant && (applicant.managerId === currentUser.id || applicant.dmId === currentUser.id || applicant.districtManagerId === currentUser.id)) {
        isSubordinate = true;
      }
    }

    if (!isSubordinate) return false;

    if (role === "district_manager" || role === "dm") {
      return dmStatus === "pending";
    }
    if (role === "line_manager" || role === "lm") {
      return lmStatus === "pending" && dmDone;
    }
    return false;
  });

  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";

  const countBadge = document.getElementById("pendingApprovalsBadge");
  if (countBadge) {
    countBadge.textContent = pending.length;
    countBadge.className = pending.length > 0
      ? "badge rounded-pill bg-primary text-white"
      : "badge rounded-pill bg-secondary-subtle text-muted border";
  }

  if (pending.length === 0) {
    container.innerHTML = `
      <div class="no-pending-box py-4 text-center text-muted w-100">
        <svg class="mb-2 opacity-50" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="22 12 16 12 14 15 10 15 8 12 2 12"></polyline>
          <path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"></path>
        </svg>
        <div class="small fw-medium">${leaveTranslations[lang]?.noPending || leaveTranslations.en?.noPending || "No pending leave requests."}</div>
      </div>
    `;
    return;
  }

  pending.forEach((l) => {
    const card = document.createElement("div");
    card.className = "card border-0 pending-approval-card shadow-sm";

    const typeKey = (l.type || "annual") + "Leave";
    const typeLabel = leaveTranslations[lang]?.[typeKey] || (l.type ? l.type.toUpperCase() : "ANNUAL");
    const durationLabel = formatLeaveDurationText(l, lang);
    const roleLabel = formatLeaveUserRole(l.userRole, lang);

    card.innerHTML = `
      <div class="card-body">
        <div class="approval-header-row mb-3">
          <div class="approval-user-info">
            <div class="approval-user-avatar">
              ${window.escapeHtml((getLeaveApplicantName(l) || "U").charAt(0).toUpperCase())}
            </div>
            <div class="approval-user-details">
              <div class="approval-user-name">${window.escapeHtml(getLeaveApplicantName(l))}</div>
              <div class="approval-user-role">${window.escapeHtml(roleLabel)}</div>
            </div>
          </div>
          <div class="approval-badge-wrap">
            <span class="badge approval-type-badge">${window.escapeHtml(typeLabel)}</span>
          </div>
        </div>

        <div class="approval-meta-grid mb-3">
          <div class="approval-meta-item">
            <span class="approval-meta-label">
              <svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="4" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
              <span>Dates</span>
            </span>
            <div class="approval-meta-val">
              ${formatLeaveDateDisplay(l.startDate, l.endDate, lang)}
            </div>
          </div>
          <div class="approval-meta-item">
            <span class="approval-meta-label">
              <svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
              <span>Duration</span>
            </span>
            <span class="badge duration-badge">${durationLabel}</span>
          </div>
        </div>

        <div class="approval-reason-box mb-3">
          <div class="approval-reason-header">
            <svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
            <span>Reason</span>
          </div>
          <div class="approval-reason-content leave-reason-text"></div>
        </div>

        ${
          (l.attachmentName || l.attachmentUrl)
            ? `<div class="mb-3">${_renderLeaveAttachmentHtml(l)}</div>`
            : ""
        }

        <div class="approval-actions-row">
          <button type="button" class="btn btn-sm btn-success approval-btn approval-btn-approve" data-action="approve-leave" data-leave-id="${window.escapeHtml(l.id)}">
            <svg class="btn-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
            <span>Approve</span>
          </button>
          <button type="button" class="btn btn-sm btn-outline-danger approval-btn approval-btn-reject" data-action="reject-leave" data-leave-id="${window.escapeHtml(l.id)}">
            <svg class="btn-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
            <span>Reject</span>
          </button>
        </div>
      </div>
    `;

    const reasonEl = card.querySelector(".leave-reason-text");
    if (reasonEl) {
      reasonEl.textContent = l.reason || "No reason provided";
    }

    container.appendChild(card);
  });

  if (container && !container.dataset.decisionBound) {
    container.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action]");
      if (!btn) return;
      const act = btn.getAttribute("data-action");
      const id = btn.getAttribute("data-leave-id");
      if (act === "approve-leave" && id) {
        window.handleDecisionStep(id, "approved");
      } else if (act === "reject-leave" && id) {
        window.openRejectLeaveModal(id);
      }
    });
    container.dataset.decisionBound = "true";
  }
}

function handleDecisionStep(leaveId, decision, rejectionReason = "") {
  leavesApp.handleDecisionStep(leaveId, decision, rejectionReason);
}

function reloadLeavesData() {
  if (window.store && window.store.leaves && typeof window.store.leaves.getAll === "function") {
    demoLeaves = window.store.leaves.getAll();
  } else if (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.leaves)) {
    demoLeaves = window.MASTER_DATA.leaves;
  }
  try {
    if (typeof calculateBalances === "function") calculateBalances();
    if (typeof renderHistory === "function") renderHistory();
    if (typeof renderPendingApprovals === "function") renderPendingApprovals();
    const role = window.normalizeRole
      ? window.normalizeRole(currentUser.role)
      : (currentUser.role || "medical_rep").toLowerCase();
    if ((role === "hr" || role === "admin") && typeof renderHrAllLeaves === "function") {
      if (typeof populateHrEmployeeSelect === "function") populateHrEmployeeSelect();
      if (typeof populateHrAllLeavesFilter === "function") populateHrAllLeavesFilter();
      renderHrAllLeaves();
    }
  } catch (err) {
    console.error("Error refreshing leaves on cloud/store sync:", err);
  }
}

document.addEventListener("pharma:storage:synced", reloadLeavesData);
document.addEventListener("pharma:store:changed", (e) => {
  const ent = e && e.detail && e.detail.entity;
  if (!ent || ent === "leaves" || ent === "users" || ent === "publicHolidays" || ent === "companySettings") {
    reloadLeavesData();
  }
});
