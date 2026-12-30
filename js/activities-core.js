/**
 * @file activities-core.js
 * @description Core State, Constants, Bilingual Dictionary, Store Integration & Security Guard
 */

(function (window) {
  "use strict";

  // ============================================================================
  // 1. Semantic Enums & Constants
  // ============================================================================
  const DAYS_OF_WEEK = Object.freeze({
    SUNDAY: 0,
    MONDAY: 1,
    TUESDAY: 2,
    WEDNESDAY: 3,
    THURSDAY: 4,
    FRIDAY: 5,
    SATURDAY: 6,
  });

  const WEEK_DAY_KEYS = Object.freeze(["sat", "sun", "mon", "tue", "wed", "thu", "fri"]);

  const REQUEST_STATUS = Object.freeze({
    PENDING_DM: "pending_dm",
    PENDING_LM: "pending_lm",
    PENDING_HR: "pending_hr",
    PENDING_BU: "pending_bu",
    PENDING_PM: "pending_pm",
    PENDING_GM: "pending_gm",
    PENDING_ADMIN: "pending_admin",
    PENDING_SHARED: "pending_shared",
    APPROVED: "approved",
    REJECTED: "rejected",
    CANCELLED: "cancelled",
    DISBURSED: "disbursed",
  });

  const ACTIVITY_TYPES = Object.freeze({
    VISIT: "Visit",
    OFFICE_WORK: "Office Work",
    TRAINING: "Training",
    MEETING: "Meeting",
    CONFERENCE: "Conference",
  });

  const PERIODS = Object.freeze({
    AM: "AM",
    PM: "PM",
  });

  const TABS = Object.freeze({
    ACTIVITIES: "tab-activities",
    EXPENSES: "tab-expenses",
    SERVICES: "tab-services",
    BUDGET: "tab-budget",
  });

  const ROLES = Object.freeze({
    REP: "medical_rep",
    REP_ALT: "rep",
    DM: "district_manager",
    LM: "line_manager",
    BU: "business_unit",
    GM: "general_manager",
    HR: "hr",
    ADMIN: "admin",
    PM: "product_manager",
  });

  // ============================================================================
  // 2. Comprehensive Bilingual Dictionary
  // ============================================================================
  const activityTranslations = {
    en: {
      "activitiesTitle": "PharmaCare - Field Requests",
      "dailyActivities": "Daily Activities",
      "tabDailyActivities": "Daily Activities",
      "tabExpenses": "Request Expenses",
      "tabServices": "Request Services",
      "tabSalesBudget": "Sales Budget",
      "today": "Today",
      "amPeriod": "AM Period",
      "pmPeriod": "PM Period",
      "logActivity": "Log Activity",
      "logActivityTitle": "Log Activity",
      "weeklyOverview": "Weekly Overview (Sat - Fri)",
      "period": "Period",
      "activityType": "Activity Type",
      "selectActivity": "Select Activity...",
      "typeVisit": "Visit",
      "typeOfficeWork": "Office Work",
      "typeTraining": "Training",
      "typeMeeting": "Meeting",
      "typeConference": "Conference",
      "notes": "Notes",
      "cancel": "Cancel",
      "save": "Save",
      "deleteActivity": "Delete Activity",
      "confirmDeleteActivity": "Are you sure you want to delete this activity?",
      "activityDeleted": "Activity deleted successfully.",
      "selectActivityTypeWarning": "Please select an activity type.",
      "statusLogged": "Logged",
      "statusNotLogged": "Not Logged",
      "goToVisits": "Open Visits Planner",
      "noActivityLogged": "No activity logged for this period.",
      "sat": "Saturday",
      "sun": "Sunday",
      "mon": "Monday",
      "tue": "Tuesday",
      "wed": "Wednesday",
      "thu": "Thursday",
      "fri": "Friday",
      "expensesTitle": "Travel & Field Expenses",
      "expensesSubtitle": "Manage field travel, fuel, tolls, and hospitality claims with hierarchical approval.",
      "btnNewExpense": "New Expense Claim",
      "pendingApproval": "Pending Approvals",
      "approvedExpenses": "Approved Claims",
      "disbursedExpenses": "Disbursed / Paid",
      "allStatuses": "All Statuses",
      "filterPending": "Pending Review",
      "filterApproved": "Approved",
      "filterRejected": "Rejected",
      "filterDisbursed": "Disbursed",
      "allCategories": "All Categories",
      "catTravel": "Travel & Transportation",
      "catFuelTolls": "Fuel & Road Tolls",
      "catHospitality": "Hospitality & Meetings",
      "catHotel": "Hotel Accommodation",
      "colDate": "Date",
      "colEmployee": "Employee",
      "colCategory": "Category",
      "colAmount": "Amount",
      "colReceipt": "Receipt",
      "colStatus": "Status",
      "colActions": "Actions",
      "modalNewExpenseTitle": "Submit Travel & Field Expense",
      "receiptHelp": "Take photo or attach clear invoice image.",
      "btnSubmitClaim": "Submit Claim",
      "noExpensesFound": "No expense claims found matching your filter.",
      "servicesTitle": "Doctor & Hospital Services",
      "servicesSubtitle": "Sponsor medical congresses, clinic awareness materials, and round table discussions.",
      "btnNewService": "New Service Request",
      "unassignedAccount": "Account / Facility",
      "weekendHolidayNotice": "Selected date is a weekend/holiday. Only emergency activities allowed.",
      "weekendPmNotice": "Night activities on weekends require line manager approval.",
      "allocatedBudgetOverview": "Allocated Promo Budget",
      "lineFilterLabel": "Line:",
      "filterEmployee": "Employee:",
      "totalAllocatedBudget": "Total Budget",
      "districtBudget": "District Budget",
      "distributedToDms": "Distributed to DMs",
      "approvedSpent": "Approved & Utilized",
      "pendingServices": "Pending In Requests",
      "remainingBudget": "Remaining Balance",
      "distributeToDmsTitle": "Distribute Line Budget to District Managers (DMs)",
      "distributeToDmsSubtitle": "Allocate portions of your received line budget to each DM under your line.",
      "saveAllocations": "Save Allocations",
      "distributeToRepsTitle": "Distribute District Budget to Medical Reps",
      "distributeToRepsSubtitle": "Allocate portions of your received district budget to each Medical Rep under your district.",
      "saveRepsAllocations": "Save Reps Allocations",
      "colDm": "District Manager (DM)",
      "colRep": "Medical Rep",
      "colCode": "Code",
      "colAllocatedAmount": "Allocated Budget (EGP)",
      "colUtilized": "Utilized",
      "distributedToReps": "Distributed to Reps",
      "myAllocatedBudget": "My Allocated Budget",
      "savedRepBudgetMessage": "Rep allocations saved successfully.",
      "unauthorizedRepBudgetAction": "You are not authorized to edit representative allocations.",
      "allDepts": "All Departments",
      "deptSales": "Sales Services",
      "deptMarketing": "Marketing Services",
      "colLine": "Line",
      "colDept": "Dept",
      "colArea": "Area",
      "colShiftTarget": "Shift & Target",
      "colService": "Service Title",
      "colCost": "Cost",
      "colShift": "Shift Period",
      "modalNewServiceTitle": "New Doctor / Hospital Service Request",
      "targetHospital": "Target Hospital / Center",
      "targetDoctor": "Target Doctor",
      "serviceCategoryLabel": "Service Category",
      "selectCategoryPrompt": "Select Service Category...",
      "serviceTitleLabel": "Event Title / Purpose",
      "serviceDateLabel": "Expected Execution Date",
      "btnSubmitService": "Submit Service Request",
      "noServicesFound": "No service requests found matching your filter.",
      "sharedServiceToggleLabel": "Split Cost across Multiple Lines / Territories",
      "sharedSubtitle": "Distribute cost percentage across participating lines or territories",
      "btnAddSharedLine": "Add Participating Line / Area",
      "sharedPrimaryTitle": "Primary Line (Request Initiator)",
      "sharedParticipatingTitle": "Participating Line",
      "sharedLineLabel": "Product Line",
      "sharedAreaLabel": "Territory / Area",
      "sharedTotalCost": "Total Cost",
      "sharedAllocated": "Allocated",
      "sharedRemaining": "Remaining",
      "sharedSelectLinePrompt": "-- Select Product Line --",
      "sharedSelectAreaPrompt": "-- Select Area / Territory --",
      "sharedAssignedRep": "Assigned Rep",
      "sharedNoRepAssigned": "No Rep Assigned",
      "sharedShare": "Share",
      "sharedValidationComplete": "100% Fully Allocated",
      "sharedValidationIncomplete": "Current Sum {pct}% (Remaining {rem}%)",
      "sharedExceedsNotice": "Total share percentages must equal exactly 100%.",
      "sharedBadge": "Shared Service",
      "partnerBadge": "Partner Share",
      "currency": "EGP",
      "attachmentLabel": "Attachment",
      "viewAttachment": "View Attachment",
      "yourShare": "Your Share",
      "sharedIntraLineBadge": "Intra-Line Share",
      "serviceAttachmentLabel": "Quotation / Invoice Attachment (Optional)",
      "noBudgetAllocated": "Doctor services budget has not been allocated for this product line yet. Please consult your manager.",
      "budgetExceededNotice": "Requested service cost exceeds remaining promotional budget.",
      "buBudgetTitle": "Sales Budget Allocation",
      "buBudgetSubtitle": "Assign and allocate sales promo budgets per product line to Line Managers (LMs).",
      "selectProductLine": "Product Line:",
      "totalLineBudget": "Total Line Budget",
      "allocatedToLms": "Allocated to LMs",
      "unallocatedRemaining": "Remaining Balance",
      "colLm": "Line Manager (LM)",
      "colDistributedToDms": "Distributed to DMs",
      "waitingDmPrefix": "Pending DM: ",
      "waitingLmPrefix": "Pending LM: ",
      "waitingHr": "Waiting for HR",
      "approvedLabel": "Approved",
      "rejectedLabel": "Rejected",
      "statusCancelled": "Cancelled",
      "btnCancelRequest": "Cancel",
      "confirmCancelTitle": "Confirm Cancellation",
      "confirmCancelMsg": "Are you sure you want to cancel this request?",
      "disbursedLabel": "Disbursed",
      "statusPending": "Pending",
      "confirmApprovalTitle": "Confirm Approval",
      "confirmRejectionTitle": "Confirm Rejection",
      "confirmDisbursementTitle": "Confirm Disbursement",
      "confirmApproveMsg": "Are you sure you want to approve this request of {amount} EGP submitted by {name}?",
      "confirmRejectMsg": "Are you sure you want to reject this request submitted by {name}?",
      "confirmDisburseMsg": "Confirm disbursement of {amount} EGP to {name}?",
      "reasonLabel": "Reason / Notes:",
      "reasonPlaceholder": "Enter reason or comments...",
      "btnApprove": "Approve",
      "btnReject": "Reject",
      "btnDisburse": "Disburse",
      "rejectionReasonRequired": "Please provide a rejection reason.",
      "successAction": "Operation completed successfully!",
      "savedBudgetMessage": "Budget allocations saved successfully.",
      "insufficientBudgetNotice": "Notice: Requested cost exceeds the current remaining balance.",
      "noReceipt": "No receipt attached",
      "allLines": "All Product Lines",
      "allEmployees": "All Employees",
      "myRequestsOnly": "My Requests Only",
      "dayOff": "Day Off",
      "noPendingSharesForYou": "No pending shares matched your authorization scope.",
      "noNextApproverFound": "Cannot advance request: No manager found for next approval stage. Please contact admin.",
      "unauthorizedExpenseAction": "You are not authorized to perform this action on this expense claim.",
      "unauthorizedServiceAction": "You are not authorized to perform this action on this service request.",
      "statusApproved": "Approved",
      "statusRejected": "Rejected",
      "statusPendingDM": "Pending DM Approval",
      "statusPendingLM": "Pending Line Manager Approval",
      "statusPendingHR": "Pending HR Approval",
      "statusDisbursed": "Disbursed",
      "badgePendingShared": "Pending Shared Approvals",
      "expenseClaims": "Expense Claims",
      "newExpenseBtn": "New Expense Claim",
      "filterStatusAll": "All Statuses",
      "filterLineAll": "All Lines",
      "colId": "ID",
      "colRequester": "Requester",
      "btnViewReceipt": "View Receipt",
      "btnApproveDM": "Approve (DM)",
      "btnApproveLM": "Approve (LM)",
      "btnApproveHR": "Approve (HR)",
      "btnDisburseHR": "Disburse",
      "btnRejectDM": "Reject",
      "newExpenseModalTitle": "Submit Expense Claim",
      "expenseCategoryTravel": "Travel & Transportation",
      "expenseCategoryMeals": "Meals & Subsistence",
      "expenseCategoryHospitality": "Client Hospitality",
      "expenseCategorySupplies": "Office & Field Supplies",
      "expenseCategoryOther": "Other Expenses",
      "amountLabel": "Amount (EGP):",
      "receiptUploadLabel": "Receipt Image / Invoice:",
      "saveExpenseSuccess": "Expense claim submitted successfully!",
      "serviceRequests": "Service Requests & Clinical Events",
      "newServiceBtn": "New Service Request",
      "colServiceTitle": "Service Title",
      "colServiceTarget": "Target (Doctor/Clinic)",
      "colDepartment": "Department",
      "colShares": "Split Details",
      "btnApproveService": "Approve Service",
      "newServiceModalTitle": "Request Doctor Service / Support",
      "serviceTargetDoctor": "Doctor / Healthcare Professional",
      "serviceTargetHospital": "Hospital / Healthcare Account",
      "serviceCategoryEquipment": "Medical Equipment Support",
      "serviceCategorySponsorship": "Scientific Conference Sponsorship",
      "serviceCategoryCME": "Continuing Medical Education (CME)",
      "serviceCategoryWorkshop": "Clinical Workshop",
      "serviceCategoryOther": "Other Practice Support",
      "sharedServiceToggle": "Split cost across multiple product lines (Shared Service)",
      "sharedLinesTitle": "Line Cost Allocations",
      "addLineShareBtn": "+ Add Line Allocation",
      "saveServiceSuccess": "Service request submitted successfully!",
      "salesBudgetTitle": "Promotional & Field Activity Budget",
      "budgetRemaining": "Remaining Balance",
      "budgetTotal": "Total Allocated",
      "budgetSpent": "Spent to Date",
      "budgetUtilization": "Utilization Rate",
      "updateBudgetBtn": "Adjust Line Budget",
      "budgetModalTitle": "Adjust Product Line Budget",
      "totalBudgetLabel": "Total Annual Budget (EGP):",
      "shiftAM": "Morning Shift (AM)",
      "shiftPM": "Evening Shift (PM)",
      "unauthorizedBudgetAction": "You are not authorized to edit business unit budget.",
      "unauthorizedDmBudgetAction": "You are not authorized to edit district manager allocations.",
      "noApproverConfigured": "No direct manager or approver configured for this request.",
      "noLmsForLine": "No Line Managers found for this line.",
      "inspectDms": "Inspect DMs",
      "budgetOverAllocated": "Total allocated exceeds available budget!",
      "dmsUnderLm": "District Managers under",
      "noDmsUnderLm": "No District Managers found under this Line Manager for the selected line.",
      "totalDmAllocation": "Total allocated to DMs",
      "name": "Name",
      "code": "Code",
      "allocation": "Allocation",
      "savedDmBudgetMessage": "District manager allocations saved successfully.",
      "noRepsFound": "No medical reps found assigned under your district for this product line.",
      "unauthorizedAction": "You are not authorized to perform this action.",
      "budgetExceedsDistributed": "Cannot reduce budget below already distributed amount.",
      "fridayHolidayNotice": "Friday is an official company holiday. No field visits can be scheduled.",
      "fileTooLarge": "Receipt file is too large. Maximum size is 800KB.",
      "invalidDate": "Invalid activity date.",
      "invalidExpenseCategory": "Please select a valid expense category.",
      "invalidAmount": "Please enter a valid expense amount between 1 and 500,000 EGP.",
      "invalidDateRange": "Expense date must be within the last 90 days and not in the future.",
      "notesTooLong": "Notes cannot exceed 1000 characters.",
      "invalidNumber": "Please enter valid positive numbers.",
      "receiptAttachment": "Receipt attachment",
      "selectValidLineWarning": "Please select a specific valid product line.",
      "unauthorizedLineAction": "You are not authorized for this product line.",
      "cannotReduceBelowUtilized": "Cannot reduce allocation below already spent/utilized amount.",
      "serviceSubmittedSuccess": "Service request submitted successfully.",
      "serviceDeletedSuccess": "Service request deleted successfully.",
      "invalidServiceCost": "Please enter a valid service cost between 1 and 1,000,000 EGP.",
      "invalidServiceDate": "Service date must be within the last 90 days and not in the distant future.",
      "notesMaxLimit": "Notes cannot exceed 1000 characters.",
      "serviceTitleRequired": "Please enter a valid service title (up to 200 characters).",
      "waitingBuPrefix": "Pending BU: ",
      "waitingPmPrefix": "Pending PM: ",
      "waitingGmPrefix": "Pending GM: ",
      "intraLineSplit": "Intra-Line",
      "multiLineSplit": "Lines Split",
      "confirmDeleteTitle": "Confirm Deletion",
      "btnDelete": "Delete",
      "unknownUser": "Unknown",
      "signInCostingPrompt": "Please sign in with an authorized account to view costing data.",
      "excelExportLoading": "Excel export library is loading. Please try again in a moment.",
      "noDataToExport": "No data to export.",
      "sessionExpired": "Your session has expired. Please sign in again.",
      "unassignedTerritory": "Unassigned Territory",
      "unassigned": "Unassigned",
      "budgetUsedLabel": "Used",
      "budgetCommittedLabel": "Committed",
      "receiptUnavailableExpired": "Receipt unavailable, link expired",
      "pendingInRequests": "Pending in Requests",
      "saveFailed": "Failed to save. Please try again.",
      "btnGetReceiptLink": "Get link"
    }
  };

  // ============================================================================
  // 3. Pure Helpers & Utilities
  // ============================================================================
  function t(key, fallback) {
    const dict = activityTranslations.en;
    const v = dict?.[key];
    return v !== undefined ? v : (fallback !== undefined ? fallback : key);
  }

  function escapeHTML(str) {
    if (str === null || str === undefined) return "";
    if (typeof window.escapeHtml === "function" && window.escapeHtml !== escapeHTML) return window.escapeHtml(String(str));
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  if (typeof window.escapeHtml !== "function") {
    window.escapeHtml = escapeHTML;
  }

  function safeShowToast(msg, type = "info") {
    if (typeof showToast === "function") {
      showToast(msg, type);
    } else if (typeof window.showToast === "function") {
      window.showToast(msg, type);
    } else {
      console.warn(msg);
    }
  }

  function addDays(date, days) {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
  }

  function getWeekStart(date) {
    const d = new Date(date);
    const day = d.getDay();
    const diff = (day + 1) % 7;
    d.setDate(d.getDate() - diff);
    d.setHours(0, 0, 0, 0);
    return d;
  }

  function formatDate(date) {
    const d = new Date(date);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function formatDateShort(date) {
    const d = new Date(date);
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${day}/${m}`;
  }

  function getCategoryLabel(cat) {
    switch (cat) {
      case "travel": return t("catTravel");
      case "fuel_tolls": return t("catFuelTolls");
      case "hospitality": return t("catHospitality");
      case "hotel": return t("catHotel");
      default: return String(cat || "");
    }
  }

  // ============================================================================
  // 4. In-Memory Reactive Application State
  // ============================================================================
  const _state = {
    currentUser: null,
    currentDate: (window.getSystemDate && window.getSystemDate()) || new Date(),
    activeTab: TABS.ACTIVITIES,
    modalState: {
      isOpen: false,
      period: PERIODS.AM,
      date: null,
      type: "",
      notes: "",
      isEdit: false,
    },
    expenseFilter: {
      status: "all",
      category: "all",
    },
    serviceFilter: {
      dept: "all",
      status: "all",
      lineId: "all",
    },
    currentReceiptBase64: null,
    currentReceiptPath: null,
    currentReceiptLocalKey: null,
    currentReceiptLocalMime: null,
    currentServiceFileBase64: null,
    pendingDecision: null,
    sharedLines: [],
  };

  // ============================================================================
  // 5. Store Integration Layer
  // NOTE: Client-side StoreAdapter & isActionAuthorized checks are defensive UI/console
  // mitigations only. Real authorization & concurrency safety must be enforced server-side
  // (localStorage read-modify-write fallback is not safe for concurrent writes).
  // ============================================================================
  const StoreAdapter = {
    getActivities(userId, dateStr) {
      if (window.store && window.store.activities) {
        return window.store.activities.get(userId, dateStr);
      }
      try {
        const raw = localStorage.getItem(`pharma_activities_data_${userId}`);
        const data = raw ? JSON.parse(raw) : {};
        return data[dateStr] || {};
      } catch (e) {
        return {};
      }
    },

    getAllActivitiesForUser(userId) {
      if (window.store && window.store.activities) {
        return window.store.activities.getAllForUser(userId);
      }
      try {
        const raw = localStorage.getItem(`pharma_activities_data_${userId}`);
        return raw ? JSON.parse(raw) : {};
      } catch (e) {
        return {};
      }
    },

    saveActivity(userId, dateStr, period, activityData) {
      const authUser = getAuthUser();
      if (!authUser) {
        console.warn("[ActivitiesCore] Blocked saveActivity: unauthenticated");
        return null;
      }
      const authRole = getNormalizedRole(authUser);
      if (!isAdminRole(authRole) && authUser.id !== userId) {
        console.warn("[ActivitiesCore] Blocked saveActivity: unauthorized userId", userId);
        return null;
      }
      if (window.store && window.store.activities) {
        return window.store.activities.save(userId, dateStr, period, activityData);
      }
      const all = this.getAllActivitiesForUser(userId);
      if (!all[dateStr]) all[dateStr] = {};
      all[dateStr][period] = activityData;
      try {
        localStorage.setItem(`pharma_activities_data_${userId}`, JSON.stringify(all));
      } catch (e) { console.warn("[ActivitiesCore] Storage save warning:", e); return null; }
      return activityData;
    },

    deleteActivity(userId, dateStr, period) {
      const authUser = getAuthUser();
      if (!authUser) {
        console.warn("[ActivitiesCore] Blocked deleteActivity: unauthenticated");
        return false;
      }
      const authRole = getNormalizedRole(authUser);
      if (!isAdminRole(authRole) && authUser.id !== userId) {
        console.warn("[ActivitiesCore] Blocked deleteActivity: unauthorized userId", userId);
        return false;
      }
      if (window.store && window.store.activities) {
        return window.store.activities.delete(userId, dateStr, period);
      }
      const all = this.getAllActivitiesForUser(userId);
      if (all[dateStr] && all[dateStr][period]) {
        delete all[dateStr][period];
        if (Object.keys(all[dateStr]).length === 0) delete all[dateStr];
        try {
          localStorage.setItem(`pharma_activities_data_${userId}`, JSON.stringify(all));
        } catch (e) {
          console.error("[ActivitiesCore] Failed to save deleted activity to storage:", e);
          return false;
        }
        return true;
      }
      return false;
    },

    getExpenses() {
      if (window.store && window.store.expenses) {
        return window.store.expenses.getAll();
      }
      try {
        const raw = localStorage.getItem("pharma_expenses_data");
        return raw ? JSON.parse(raw) : [];
      } catch (e) {
        return [];
      }
    },

    saveExpense(expObj) {
      if (!expObj) return null;
      const actor = getAuthUser();
      if (!actor) {
        console.warn("[ActivitiesCore] Denied saveExpense: unauthenticated session.");
        return null;
      }
      if (!isAdminRole(actor) && expObj.requesterId && expObj.requesterId !== actor.id) {
        console.warn(`[ActivitiesCore] Denied saveExpense: requesterId mismatch for '${actor.id}'.`);
        return null;
      }
      const existingList = this.getExpenses();
      const dupIdx = expObj.id ? existingList.findIndex((e) => String(e.id) === String(expObj.id)) : -1;
      if (dupIdx !== -1) {
        console.warn(`[ActivitiesCore] Denied saveExpense overwrite on existing expense '${expObj.id}' by '${actor.id}'.`);
        return null;
      }
      if (window.store && window.store.expenses) {
        const saved = window.store.expenses.add(expObj);
        if (saved && window.ClaimsApi && typeof window.ClaimsApi.isEnabled === "function" && window.ClaimsApi.isEnabled()) {
          Promise.resolve(window.ClaimsApi.createExpense(saved)).catch((err) => {
            console.warn("[ClaimsApi] Failed to mirror createExpense:", err && err.message ? err.message : err);
            if (typeof window.showToast === "function") {
              window.showToast("Expense saved locally, but failed to sync to the server. Please retry when online.", "warning");
            }
          });
        }
        return saved;
      }
      existingList.unshift(expObj);
      try {
        localStorage.setItem("pharma_expenses_data", JSON.stringify(existingList));
      } catch (e) { console.warn("[ActivitiesCore] Storage quota exceeded while saving expenses:", e); return null; }
      return expObj;
    },

    updateExpenseStatus(id, newStatus, _user, comment, nextApproverId = null) {
      const actor = getAuthUser();
      if (!actor) {
        console.warn("[ActivitiesCore] Denied updateExpenseStatus: unauthenticated session.");
        return null;
      }
      const list = this.getExpenses();
      const existing = list.find((e) => String(e.id) === String(id));
      if (!existing) return null;
      const stLower = String(newStatus || "").toLowerCase();
      const validStatuses = new Set(Object.values(REQUEST_STATUS));
      if (!validStatuses.has(stLower)) {
        console.warn(`[ActivitiesCore] Denied updateExpenseStatus: invalid status '${newStatus}'.`);
        return null;
      }
      const action = stLower === "rejected"
        ? "reject_expense"
        : (stLower === "cancelled" ? "cancel_expense" : (stLower === "disbursed" ? "disburse_expense" : "approve_expense"));
      if (!isActionAuthorized(action, existing, actor)) {
        console.warn(`[ActivitiesCore] Denied updateExpenseStatus(${action}) for user '${actor.id}'.`);
        return null;
      }
      const actorNormRole = getNormalizedRole(actor);
      if (!isAdminRole(actor) && (actorNormRole === ROLES.DM || actorNormRole === ROLES.LM) && stLower === REQUEST_STATUS.APPROVED) {
        console.warn(`[ActivitiesCore] Denied updateExpenseStatus: ${actorNormRole} '${actor.id}' cannot directly approve expense.`);
        return null;
      }
      if (window.store && window.store.expenses) {
        const prevExpenseStatus = existing.status;
        const updated = window.store.expenses.updateStatus(existing.id, stLower, actor, comment, nextApproverId);
        if (updated && window.ClaimsApi && typeof window.ClaimsApi.isEnabled === "function" && window.ClaimsApi.isEnabled()) {
          Promise.resolve(window.ClaimsApi.decideExpense(existing.id, stLower, prevExpenseStatus, comment)).catch((err) => {
            console.warn("[ClaimsApi] Failed to mirror decideExpense:", err && err.message ? err.message : err);
            if (typeof window.showToast === "function") {
              window.showToast("Expense decision saved locally, but failed to sync to the server. Please retry.", "warning");
            }
          });
        }
        return updated;
      }
      const nextItem = {
        ...existing,
        status: stLower,
        nextApproverId: nextApproverId !== undefined ? nextApproverId : existing.nextApproverId,
        history: [
          ...(Array.isArray(existing.history) ? existing.history : []),
          {
            action: stLower,
            at: new Date().toISOString(),
            by: actor.id,
            role: actor.role,
            comment: comment || "",
            nextApproverId: nextApproverId || null,
          }
        ]
      };
      const nextList = list.map((item) => (String(item.id) === String(existing.id) ? nextItem : item));
      try {
        localStorage.setItem("pharma_expenses_data", JSON.stringify(nextList));
      } catch (e) { console.warn("[ActivitiesCore] Storage quota exceeded while saving expenses:", e); return null; }
      return nextItem;
    },

    getServices() {
      if (window.store && window.store.services) {
        return window.store.services.getAll();
      }
      try {
        const raw = localStorage.getItem("pharma_services_data");
        return raw ? JSON.parse(raw) : [];
      } catch (e) {
        return [];
      }
    },

    saveService(srvObj) {
      if (!srvObj) return null;
      const actor = getAuthUser();
      if (!actor) {
        console.warn("[ActivitiesCore] Denied saveService: unauthenticated session.");
        return null;
      }
      const existing = srvObj.id ? this.getServices().find((s) => String(s.id) === String(srvObj.id)) : null;
      if (!existing && !isAdminRole(actor) && srvObj.requesterId && srvObj.requesterId !== actor.id) {
        console.warn(`[ActivitiesCore] Denied saveService: requesterId mismatch for '${actor.id}'.`);
        return null;
      }
      if (existing) {
        const sharesChanged = Array.isArray(srvObj.shares) && Array.isArray(existing.shares) && (
          srvObj.shares.length !== existing.shares.length ||
          srvObj.shares.some((sh, i) => existing.shares[i] && sh.status !== existing.shares[i].status)
        );
        const statusChanged = srvObj.status && srvObj.status !== existing.status;
        if (statusChanged || sharesChanged) {
          const stLower = String(srvObj.status || "").toLowerCase();
          const anyShareRejected = Array.isArray(srvObj.shares) && Array.isArray(existing.shares) &&
            srvObj.shares.some((sh, i) => existing.shares[i] && sh.status === REQUEST_STATUS.REJECTED && existing.shares[i].status !== REQUEST_STATUS.REJECTED);
          const action = stLower === "cancelled" ? "cancel_service" : ((stLower === "rejected" || anyShareRejected) ? "reject_service" : "approve_service");
          if (!isActionAuthorized(action, existing, actor)) {
            console.warn(`[ActivitiesCore] Denied saveService status transition (${action}) for user '${actor.id}'.`);
            return null;
          }
        } else if (!isAdminRole(actor)) {
          console.warn(`[ActivitiesCore] Denied saveService overwrite on existing service '${existing.id}' by non-admin '${actor.id}'.`);
          return null;
        }
      }
      if (window.store && window.store.services) {
        if (srvObj.id && typeof window.store.services.getById === "function" && window.store.services.getById(srvObj.id)) {
          const before = JSON.parse(JSON.stringify(window.store.services.getById(srvObj.id) || {}));
          const updatedSrv = window.store.services.update(srvObj.id, srvObj);
          // Mirror share decisions through the dedicated API so the server
          // chain guard sees them; a failure is surfaced, not swallowed.
          if (updatedSrv && String(srvObj.status || "").toLowerCase() === "cancelled" && String(before.status || "").toLowerCase() !== "cancelled" && window.ClaimsApi && typeof window.ClaimsApi.isEnabled === "function" && window.ClaimsApi.isEnabled()) {
            // Parent cancel closes every share server-side; mirroring each
            // share would fail the share-owner check for other lines' shares.
            Promise.resolve(window.ClaimsApi.decideService(srvObj.id, "cancelled", before.status)).catch((err) => {
              console.warn("[ClaimsApi] Failed to mirror cancelService:", err && err.message ? err.message : err);
              if (typeof window.showToast === "function") {
                window.showToast("Service cancellation saved locally, but the server did not confirm it. Please retry.", "warning");
              }
            });
          } else if (updatedSrv && Array.isArray(srvObj.shares) && window.ClaimsApi && typeof window.ClaimsApi.isEnabled === "function" && window.ClaimsApi.isEnabled()) {
            const beforeById = new Map((Array.isArray(before.shares) ? before.shares : []).map((sh) => [String(sh && sh.id), sh]));
            srvObj.shares.forEach((sh) => {
              const prev = sh && beforeById.get(String(sh.id));
              if (!prev || prev.status === sh.status) return;
              const decision = String(sh.status || "").toLowerCase();
              Promise.resolve(window.ClaimsApi.decideServiceShare(srvObj.id, sh.id, decision, prev.status)).catch((err) => {
                console.warn("[ClaimsApi] Failed to mirror decideServiceShare:", err && err.message ? err.message : err);
                if (typeof window.showToast === "function") {
                  window.showToast("Share decision saved locally, but the server did not confirm it. Please retry.", "warning");
                }
              });
            });
          }
          return updatedSrv;
        }
        const saved = window.store.services.add(srvObj);
        if (saved && window.ClaimsApi && typeof window.ClaimsApi.isEnabled === "function" && window.ClaimsApi.isEnabled()) {
          Promise.resolve(window.ClaimsApi.createService(saved)).catch((err) => {
            console.warn("[ClaimsApi] Failed to mirror createService:", err && err.message ? err.message : err);
            if (typeof window.showToast === "function") {
              window.showToast("Service saved locally, but failed to sync to the server. Please retry when online.", "warning");
            }
          });
        }
        return saved;
      }
      const list = this.getServices();
      const existingIdx = srvObj.id ? list.findIndex((s) => String(s.id) === String(srvObj.id)) : -1;
      if (existingIdx !== -1) {
        list[existingIdx] = Object.assign({}, list[existingIdx], srvObj);
      } else {
        list.unshift(srvObj);
      }
      try {
        localStorage.setItem("pharma_services_data", JSON.stringify(list));
      } catch (e) { console.warn("[ActivitiesCore] Storage quota exceeded while saving services:", e); return null; }
      return srvObj;
    },

    updateService(srvObj) {
      return this.saveService(srvObj);
    },

    updateServiceStatus(id, newStatus, _user, comment, nextApproverId) {
      const actor = getAuthUser();
      if (!actor) {
        console.warn("[ActivitiesCore] Denied updateServiceStatus: unauthenticated session.");
        return null;
      }
      const list = this.getServices();
      const existing = list.find((s) => String(s.id) === String(id));
      if (!existing) return null;
      const stLower = String(newStatus || "").toLowerCase();
      const validStatuses = new Set(Object.values(REQUEST_STATUS));
      if (!validStatuses.has(stLower)) {
        console.warn(`[ActivitiesCore] Denied updateServiceStatus: invalid status '${newStatus}'.`);
        return null;
      }
      const action = stLower === "rejected" ? "reject_service" : (stLower === "cancelled" ? "cancel_service" : "approve_service");
      if (!isActionAuthorized(action, existing, actor)) {
        console.warn(`[ActivitiesCore] Denied updateServiceStatus(${action}) for user '${actor.id}'.`);
        return null;
      }
      if (window.store && window.store.services) {
        const prevServiceStatus = existing.status;
        const updated = window.store.services.updateStatus(existing.id, stLower, actor, comment, nextApproverId);
        if (updated && window.ClaimsApi && typeof window.ClaimsApi.isEnabled === "function" && window.ClaimsApi.isEnabled()) {
          Promise.resolve(window.ClaimsApi.decideService(existing.id, stLower, prevServiceStatus)).catch((err) => {
            console.warn("[ClaimsApi] Failed to mirror decideService:", err && err.message ? err.message : err);
            if (typeof window.showToast === "function") {
              window.showToast("Service decision saved locally, but failed to sync to the server. Please retry.", "warning");
            }
          });
        }
        return updated;
      }
      const nextItem = {
        ...existing,
        status: stLower,
        nextApproverId: nextApproverId !== undefined ? nextApproverId : existing.nextApproverId,
        history: [
          ...(Array.isArray(existing.history) ? existing.history : []),
          {
            action: stLower,
            at: new Date().toISOString(),
            by: actor.id,
            role: actor.role,
            comment: comment || "",
            nextApproverId: nextApproverId || null,
          }
        ]
      };
      const nextList = list.map((item) => (String(item.id) === String(existing.id) ? nextItem : item));
      try {
        localStorage.setItem("pharma_services_data", JSON.stringify(nextList));
      } catch (e) { console.warn("[ActivitiesCore] Storage quota exceeded while saving services:", e); return null; }
      return nextItem;
    },

    getBudgets() {
      let b = null;
      if (window.store && window.store.budgets) {
        b = window.store.budgets.getAll();
      }
      if (!b) {
        try {
          const raw = localStorage.getItem("pharma_sales_budgets");
          if (raw) b = JSON.parse(raw);
        } catch (e) {
          console.warn("[ActivitiesCore] Failed to parse pharma_sales_budgets from localStorage:", e);
        }
      }
      if (!b) {
        b = {};
      }
      return b;
    },

    saveBudgets(budgetsObj) {
      const authUser = getAuthUser();
      if (!authUser) {
        console.warn("[ActivitiesCore] Blocked saveBudgets: unauthenticated");
        return null;
      }
      const authRole = getNormalizedRole(authUser);
      if (!isAdminRole(authRole) && authRole !== ROLES.BU && authRole !== ROLES.LM && authRole !== ROLES.DM) {
        console.warn("[ActivitiesCore] Blocked saveBudgets: unauthorized role", authRole);
        return null;
      }
      if (window.store && window.store.budgets) {
        return window.store.budgets.saveAll(budgetsObj);
      }
      try {
        localStorage.setItem("pharma_sales_budgets", JSON.stringify(budgetsObj));
      } catch (e) {
        console.error("[ActivitiesCore] Failed to save pharma_sales_budgets to localStorage:", e);
        return null;
      }
      return budgetsObj;
    }
  };

  // ============================================================================
  // 6. User, Line & Hierarchy Helpers with Role Tampering Protection
  // ============================================================================
  function getAllUsers() {
    return (window.store && window.store.users && window.store.users.getAll()) ||
           (window.MASTER_DATA && window.MASTER_DATA.users) || [];
  }

  function getUserById(id) {
    return getAllUsers().find((u) => u.id === id);
  }

  function normalizeRole(role) {
    if (typeof window !== "undefined" && typeof window.normalizeRole === "function") {
      return window.normalizeRole(role);
    }
    if (!role) return "";
    const r = String(role).toLowerCase().trim();
    if (r === "dm" || r === "district_manager" || r === "district manager") return ROLES.DM;
    if (r === "lm" || r === "line_manager" || r === "line manager") return ROLES.LM;
    if (r === "bu" || r === "business_unit" || r === "business unit") return ROLES.BU;
    if (r === "rep" || r === "medical_rep" || r === "medical rep") return ROLES.REP;
    if (r === "pm" || r === "product_manager" || r === "product manager") return ROLES.PM;
    if (r === "admin" || r === "administrator") return ROLES.ADMIN;
    if (r === "hr" || r === "human_resources" || r === "human resources") return ROLES.HR;
    if (r === "gm" || r === "general_manager" || r === "general manager") return "general_manager";
    return r;
  }

  function getNormalizedRole(userOrRole) {
    if (!userOrRole) return "";
    if (typeof userOrRole === "object") return normalizeRole(userOrRole.role);
    return normalizeRole(userOrRole);
  }

  function isAdminRole(u) { const r = getNormalizedRole(u); return r === ROLES.ADMIN || r === "administrator"; }
  function isRepRole(u) { const r = getNormalizedRole(u); return r === ROLES.REP || r === ROLES.REP_ALT; }
  function isDmRole(u) { return getNormalizedRole(u) === ROLES.DM; }
  function isLmRole(u) { return getNormalizedRole(u) === ROLES.LM; }
  function isBuRole(u) { return getNormalizedRole(u) === ROLES.BU; }
  function isGmRole(u) { const r = getNormalizedRole(u); return r === ROLES.GM || r === "gm"; }
  function isHrRole(u) { return getNormalizedRole(u) === ROLES.HR; }
  function isPmRole(u) { return getNormalizedRole(u) === ROLES.PM; }

  function getShareCost(srv, sh) {
    if (!sh) return 0;
    const totalServiceCost = Number((srv && (srv.cost || srv.amount)) || 0) || 0;
    const hasShareAmt = sh.shareAmount !== undefined && sh.shareAmount !== null && sh.shareAmount !== "";
    const rawShareCost = hasShareAmt
      ? Number(sh.shareAmount)
      : (sh.sharePercent ? (totalServiceCost * Number(sh.sharePercent)) / 100 : Number(sh.cost || 0));
    if (!isFinite(rawShareCost)) return 0;
    return Math.round(rawShareCost * 100) / 100;
  }

  const SHARED_PENDING_ORDER = [
    "pending",
    "pending_dm",
    "pending_lm",
    "pending_bu",
    "pending_pm",
    "pending_hr",
    "pending_admin",
    "pending_shared"
  ];

  function deriveSharedServiceStatus(shares) {
    const list = Array.isArray(shares) ? shares.filter((sh) => sh && typeof sh === "object") : [];
    if (list.length === 0) return REQUEST_STATUS.REJECTED;
    const pendingStatuses = [];
    let hasApproved = false;
    list.forEach((sh) => {
      const st = String(sh.status || "").trim().toLowerCase();
      if (st === "pending" || st.startsWith("pending_")) {
        pendingStatuses.push(st === "pending" ? REQUEST_STATUS.PENDING_DM : st);
      } else if (st === "approved" || st === "accepted") {
        hasApproved = true;
      }
    });
    if (pendingStatuses.length > 0) {
      let best = pendingStatuses[0];
      let bestRank = SHARED_PENDING_ORDER.indexOf(best);
      if (bestRank === -1) bestRank = SHARED_PENDING_ORDER.length;
      for (let i = 1; i < pendingStatuses.length; i++) {
        const cand = pendingStatuses[i];
        let rank = SHARED_PENDING_ORDER.indexOf(cand);
        if (rank === -1) rank = SHARED_PENDING_ORDER.length;
        if (rank < bestRank) {
          best = cand;
          bestRank = rank;
        }
      }
      return best;
    }
    return hasApproved ? REQUEST_STATUS.APPROVED : REQUEST_STATUS.REJECTED;
  }

  function deriveSharedServiceNextApprover(shares, derivedStatus) {
    const st = String(derivedStatus || "").trim().toLowerCase();
    if (st !== "pending" && !st.startsWith("pending_")) return null;
    const list = Array.isArray(shares) ? shares.filter((sh) => sh && typeof sh === "object") : [];
    const matching = list.find((sh) => {
      const shSt = String(sh.status || "").trim().toLowerCase();
      return shSt === st || (st === "pending_dm" && shSt === "pending");
    }) || list.find((sh) => {
      const shSt = String(sh.status || "").trim().toLowerCase();
      return shSt === "pending" || shSt.startsWith("pending_");
    });
    if (!matching) return null;
    if (matching.nextApproverId) return matching.nextApproverId;
    if (st === "pending_dm") return matching.dmId || null;
    if (st === "pending_lm") return matching.lmId || null;
    return null;
  }

  function getShareMoneyState(service, share) {
    const parentSt = String((service && service.status) || "").trim().toLowerCase();
    const shareSt = String((share && share.status) || "").trim().toLowerCase();
    if (
      parentSt === "rejected" ||
      parentSt === "cancelled" ||
      parentSt === "canceled" ||
      shareSt === "rejected" ||
      shareSt === "cancelled" ||
      shareSt === "canceled"
    ) {
      return "excluded";
    }
    if (shareSt === "approved" || shareSt === "accepted") {
      return "approved";
    }
    return "pending";
  }

  function getAuthUser() {
    let u = null;
    if (typeof window.requireAuth === "function") {
      u = window.requireAuth();
    } else if (typeof window.checkAuth === "function") {
      u = window.checkAuth();
    }
    if (!u) {
      _state.currentUser = null;
      return null;
    }

    // =========================================================================
    // SECURITY INTEGRITY CHECK: Prevent Client-side Role Tampering
    // =========================================================================
    const canonicalUsers = getAllUsers();
    if (canonicalUsers.length === 0) {
      _state.currentUser = null;
      return null;
    }
    if (u && u.id) {
      const canonical = canonicalUsers.find((user) => user.id === u.id);
      if (!canonical) {
        console.warn(`[SECURITY VIOLATION] User ID '${u.id}' not found in canonical store. Rejecting unauthorized access.`);
        _state.currentUser = null;
        return null;
      }

      if (normalizeRole(canonical.role) !== normalizeRole(u.role)) {
        console.warn(`[SECURITY VIOLATION] Role tampering detected for user '${u.id}'. Attempted: '${u.role}', Authentic: '${canonical.role}'. Enforcing authoritative role.`);
      }
      const sanitizedUser = {
        ...u,
        ...canonical,
        role: normalizeRole(canonical.role),
        lineIds: canonical.lineIds && canonical.lineIds.length > 0
          ? [...canonical.lineIds]
          : (canonical.lineId ? [canonical.lineId] : []),
        managerId: canonical.managerId || null,
        areaId: canonical.areaId || null,
        areaIds: Array.isArray(canonical.areaIds) ? [...canonical.areaIds] : (canonical.areaId ? [canonical.areaId] : []),
      };
      _state.currentUser = sanitizedUser;
      return sanitizedUser;
    }

    _state.currentUser = null;
    return null;
  }

  function isActionAuthorized(action, resource, user) {
    if (!user) return false;
    const role = getNormalizedRole(user);
    const isAdmin = role === ROLES.ADMIN || role === "admin" || role === "administrator";

    // Prevent self-approval strictly for all users, including Admin
    // Exception: LM or BU who initiated a shared service may act on subordinate shares (enforced below / in WorkflowEngine)
    const resourceOwnerId = resource && (resource.requesterId || resource.repId || resource.userId);
    const isLmSharedBypass = role === ROLES.LM && (action === "approve_service" || action === "reject_service") && resource && resource.isShared && Array.isArray(resource.shares);
    const isBuSharedBypass = role === ROLES.BU && (action === "approve_service" || action === "reject_service") && resource && resource.isShared && Array.isArray(resource.shares);
    if (action === "cancel_expense" || action === "cancel_service") {
      const st = String((resource && resource.status) || "").toLowerCase();
      return Boolean(resourceOwnerId && resourceOwnerId === user.id && (st === "pending" || st.startsWith("pending_")));
    }
    if (resourceOwnerId && resourceOwnerId === user.id && !isLmSharedBypass && !isBuSharedBypass) {
      return false;
    }

    // Enforce strict State Machine status transitions even for Admin
    if (resource) {
      const status = String(resource.status || "").toLowerCase();
      if (action === "approve_expense") {
        if (!status.startsWith("pending")) return false;
      } else if (action === "disburse_expense") {
        if (status !== REQUEST_STATUS.APPROVED && status !== "approved") return false;
      } else if (action === "reject_expense") {
        if (status === REQUEST_STATUS.REJECTED || status === "rejected" || status === REQUEST_STATUS.DISBURSED || status === "disbursed" || status === REQUEST_STATUS.APPROVED || status === "approved") return false;
      } else if (action === "approve_service") {
        if (!status.startsWith("pending")) return false;
      } else if (action === "reject_service") {
        if (status === REQUEST_STATUS.REJECTED || status === "rejected" || status === "cancelled" || status === REQUEST_STATUS.APPROVED || status === "approved") return false;
      } else if (action === "approve_location" || action === "reject_location") {
        if (status !== "pending" && !status.startsWith("pending_")) return false;
      }
    }

    if (isAdmin) {
      if (action === "approve_service" || action === "reject_service" ||
          action === "approve_expense" || action === "reject_expense" || action === "disburse_expense" ||
          action === "approve_location" || action === "reject_location" ||
          action === "allocate_bu_budget" || action === "allocate_lm_budget" || action === "allocate_dm_budget" || action === "allocate_rep_budget") {
        return true;
      }
      return false;
    }

    if (action === "approve_service" || action === "reject_service") {
      if (window.WorkflowEngine && typeof window.WorkflowEngine.isServiceAuthorized === "function") {
        return window.WorkflowEngine.isServiceAuthorized(resource, user, action);
      }
      if (!resource) return false;
      const isSelfRequester = resource.requesterId === user.id;
      if (role === ROLES.REP || role === ROLES.REP_ALT) return false;
      if (role === ROLES.DM) {
        if (isSelfRequester) return false;
        if (resource.isShared && Array.isArray(resource.shares)) {
          return resource.shares.some(sh => sh.dmId === user.id && sh.status === REQUEST_STATUS.PENDING_DM);
        }
        return resource.status === REQUEST_STATUS.PENDING_DM && resource.nextApproverId === user.id;
      }
      if (role === ROLES.LM) {
        if (resource.isShared && Array.isArray(resource.shares)) {
          // Allow LM who initiated an intra-line shared service to approve subordinate DM shares at PENDING_LM (never own share)
          return resource.shares.some(sh =>
            sh.lmId === user.id &&
            sh.status === REQUEST_STATUS.PENDING_LM &&
            sh.repId !== user.id &&
            (!isSelfRequester || Boolean(sh.dmId && sh.dmId !== user.id))
          );
        }
        if (isSelfRequester) return false;
        return resource.status === REQUEST_STATUS.PENDING_LM && resource.nextApproverId === user.id;
      }
      if (role === "general_manager" || role === "gm") {
        return false;
      }
      if (role === ROLES.BU) {
        const uLines = typeof window.getUserLines === "function" ? window.getUserLines(user.id).map(l => l.id) : ((Array.isArray(user.lineIds) && user.lineIds.length > 0) ? user.lineIds : (user.lineId ? [user.lineId] : []));
        if (uLines.length === 0) return false;
        if (resource.isShared && Array.isArray(resource.shares)) {
          return resource.shares.some(sh => uLines.includes(sh.lineId) && sh.status === REQUEST_STATUS.PENDING_BU && sh.repId !== user.id && (!isSelfRequester || Boolean(sh.lmId || sh.dmId)));
        }
        if (isSelfRequester) return false;
        if (typeof window.canApproveFor !== "function" || !window.canApproveFor(resource.requesterId)) return false;
        return uLines.includes(resource.lineId) && resource.status === REQUEST_STATUS.PENDING_BU;
      }
      if (role === ROLES.PM) {
        if (isSelfRequester) return false;
        const userLines = getUserAssignedLines(user).map(l => l.id);
        if (String(resource.department || "").toLowerCase() === "marketing") {
          if (resource.isShared && Array.isArray(resource.shares)) {
            return resource.shares.some(sh => userLines.includes(sh.lineId) && sh.status === REQUEST_STATUS.PENDING_PM && sh.repId !== user.id);
          }
          return userLines.includes(resource.lineId) && resource.status === REQUEST_STATUS.PENDING_PM;
        }
      }
      return false;
    }

    if (action === "approve_expense" || action === "reject_expense" || action === "disburse_expense") {
      if (window.WorkflowEngine && typeof window.WorkflowEngine.isExpenseAuthorized === "function") {
        return window.WorkflowEngine.isExpenseAuthorized(resource, user, action);
      }
      if (!resource) return false;
      if (resource.requesterId === user.id) return false;
      if (role === ROLES.REP || role === ROLES.REP_ALT) return false;
      if (role === ROLES.DM) return resource.status === REQUEST_STATUS.PENDING_DM && resource.nextApproverId === user.id;
      if (role === ROLES.LM) return resource.status === REQUEST_STATUS.PENDING_LM && resource.nextApproverId === user.id;
      if (role === ROLES.HR) {
        if (action === "disburse_expense") {
          const cs = (window.MASTER_DATA && window.MASTER_DATA.companySettings) || {};
          const expCfg = cs.approvalWorkflows && cs.approvalWorkflows.expenses;
          if (expCfg && expCfg.requireDisbursement === false) return false;
          return resource.status === REQUEST_STATUS.APPROVED;
        }
        return resource.status === REQUEST_STATUS.PENDING_HR;
      }
      if (role === "general_manager" || role === "gm") {
        return false;
      }
      if (role === ROLES.BU) {
        if (typeof window.canApproveFor !== "function" || !window.canApproveFor(resource.requesterId)) return false;
        const st = String(resource.status || "").toLowerCase();
        return st.startsWith("pending") && st !== REQUEST_STATUS.PENDING_HR;
      }
      return false;
    }

    if (action === "allocate_bu_budget") {
      return role === ROLES.BU || role === ROLES.ADMIN;
    }

    if (action === "allocate_lm_budget") {
      return role === ROLES.BU || role === ROLES.ADMIN;
    }

    if (action === "allocate_dm_budget") {
      // LM, BU, and ADMIN can allocate budget to DMs. DM and GM cannot allocate to DMs.
      return role === ROLES.LM || role === ROLES.BU || role === ROLES.ADMIN;
    }

    if (action === "allocate_rep_budget") {
      // DM, LM, BU, and ADMIN can allocate budget to Reps. GM has read-only visibility.
      return role === ROLES.DM || role === ROLES.LM || role === ROLES.BU || role === ROLES.ADMIN;
    }

    if (action === "approve_location" || action === "reject_location") {
      if (!resource) return false;
      const status = String(resource.status || "").toLowerCase();
      if (status !== "pending" && !status.startsWith("pending_")) return false;
      if (isAdmin) return true;
      if (role === "general_manager" || role === "gm") return false;
      const targetRepId = resource.repId || resource.userId || resource.requesterId;
      if (!targetRepId) return false;
      if (typeof window.canApproveFor === "function" && window.canApproveFor(targetRepId)) {
        if (role === ROLES.DM) return resource.status === "pending" || resource.status === "pending_dm";
        if (role === ROLES.LM) {
          if (resource.status === "pending_lm") return true;
          if (resource.status !== "pending" && resource.status !== "pending_dm") return false;
          const wf = (window.store && window.store.companySettings && typeof window.store.companySettings.get === "function"
            && window.store.companySettings.get() && window.store.companySettings.get().approvalWorkflows
            && window.store.companySettings.get().approvalWorkflows.relocation) || {};
          if (wf.requireDm === false || wf.requireDM === false) return true;
          const targetUser = getUserById(targetRepId);
          const dmId = targetUser && (targetUser.dmId || targetUser.managerId);
          const dmUser = dmId ? getUserById(dmId) : null;
          const hasActiveDm = Boolean(dmUser && getNormalizedRole(dmUser) === ROLES.DM && String(dmUser.status || "Active").toLowerCase() === "active");
          return !hasActiveDm;
        }
        if (role === ROLES.BU) return resource.status === "pending_bu";
      }
      return false;
    }

    // Fail-closed authorization: any unhandled action or role is strictly denied
    return false;
  }

  function getUserDisplayName(id) {
    const user = getUserById(id);
    if (!user) return id || "-";
    return user.name || id;
  }

  function getUserRoleLabel(role) {
    const r = (role || "").toLowerCase().trim();
    switch (r) {
      case ROLES.REP:
      case ROLES.REP_ALT:
      case "rep":
      case "medical_rep":
      case "medical rep":
        return "Medical Rep";
      case ROLES.DM:
      case "dm":
      case "district_manager":
      case "district manager":
        return "District Manager (DM)";
      case ROLES.LM:
      case "lm":
      case "line_manager":
      case "line manager":
        return "Line Manager (LM)";
      case ROLES.BU:
      case "bu":
      case "business_unit":
      case "business unit":
        return "Business Unit Head (BU)";
      case ROLES.HR:
      case "hr":
      case "human_resources":
      case "human resources":
        return "Human Resources (HR)";
      case ROLES.ADMIN:
      case "admin":
      case "administrator":
        return "Administrator";
      case "pm":
      case "product_manager":
      case "product manager":
        return "Product Manager (PM)";
      case "gm":
      case "general_manager":
      case "general manager":
        return "General Manager (GM)";
      case "commercial_director":
      case "commercial director":
        return "Commercial Director";
      case "finance":
      case "finance_manager":
      case "finance manager":
        return "Finance Manager";
      default:
        return role || "Employee";
    }
  }

  function getAllProductLines() {
    const storeLines = window.store && window.store.productLines && typeof window.store.productLines.getAll === "function"
      ? window.store.productLines.getAll()
      : null;
    return storeLines || (window.MASTER_DATA && window.MASTER_DATA.productLines) || [];
  }

  function getProductLineById(lineId) {
    return getAllProductLines().find((l) => l.id === lineId);
  }

  function getLineName(lineId) {
    const line = getProductLineById(lineId);
    return line ? line.name : (lineId || "-");
  }

  function getUserAssignedLines(user) {
    const allLines = getAllProductLines();
    if (!user) return [];
    const role = getNormalizedRole(user);
    if (role === ROLES.ADMIN || role === ROLES.HR || role === "admin" || role === "hr") {
      return allLines;
    }
    if (typeof window.getUserLines === "function") {
      const resolved = window.getUserLines(user.id);
      if (Array.isArray(resolved) && resolved.length > 0) return resolved;
    }
    const userLineIds = (Array.isArray(user.lineIds) && user.lineIds.length > 0) ? user.lineIds : (user.lineId ? [user.lineId] : []);
    if (userLineIds.length === 0) return [];
    return allLines.filter((l) => userLineIds.includes(l.id));
  }

  function getLiveAreaById(areaId) {
    if (!areaId) return null;
    const allAreas = (window.store && window.store.areas && window.store.areas.getAll()) ||
                     (window.MASTER_DATA && window.MASTER_DATA.areas) || [];
    return allAreas.find((a) => a.id === areaId) || null;
  }

  function getLiveRepForArea(areaId) {
    if (!areaId) return null;
    const area = getLiveAreaById(areaId);
    const allUsers = getAllUsers();
    if (area && area.repId) {
      const rep = allUsers.find((u) => u.id === area.repId);
      if (rep) return rep;
    }
    const repByArea = allUsers.find(
      (u) => (getNormalizedRole(u) === ROLES.REP || getNormalizedRole(u) === ROLES.REP_ALT) &&
        (u.areaId === areaId || (Array.isArray(u.areaIds) && u.areaIds.includes(areaId)))
    );
    if (repByArea) return repByArea;
    return null;
  }

  function getLiveHierarchyForArea(areaId, fallbackUserId) {
    const allUsers = getAllUsers();
    const area = getLiveAreaById(areaId);
    const liveRep = getLiveRepForArea(areaId);
    const creatorUser = fallbackUserId ? allUsers.find(u => u.id === fallbackUserId) : null;
    const rep = liveRep || creatorUser;

    let repId = rep ? rep.id : null;
    let dmId = null;
    let lmId = null;

    if (rep) {
      const repRole = getNormalizedRole(rep);
      if (repRole === ROLES.DM) {
        dmId = rep.id;
        lmId = rep.managerId || null;
      } else if (repRole === ROLES.LM) {
        dmId = null;
        lmId = rep.id;
      } else if (repRole !== ROLES.BU && !isAdminRole(repRole)) {
        const directMgrId = rep.managerId || rep.dmId || null;
        const mgr = directMgrId ? allUsers.find((u) => u.id === directMgrId) : null;
        const mgrRole = mgr ? getNormalizedRole(mgr) : null;
        if (mgrRole === ROLES.LM) {
          // Rep reports directly to Line Manager (no intermediary DM)
          dmId = null;
          lmId = mgr.id;
        } else if (mgrRole === ROLES.BU) {
          // Never place a BU ID into dmId
          dmId = null;
          lmId = null;
        } else {
          dmId = mgr ? mgr.id : directMgrId;
          const dmMgr = mgr && mgr.managerId ? allUsers.find((u) => u.id === mgr.managerId) : null;
          lmId = dmMgr && getNormalizedRole(dmMgr) === ROLES.LM ? dmMgr.id : null;
        }
      }
    }

    // Check explicit area.dmId / area.managerId when rep-based lookup left dmId or lmId unresolved
    if (area && (!dmId || !lmId)) {
      const areaMgrId = area.dmId || area.managerId || null;
      if (areaMgrId) {
        const areaMgr = allUsers.find((u) => u.id === areaMgrId);
        const areaMgrRole = areaMgr ? getNormalizedRole(areaMgr) : null;
        if (areaMgrRole === ROLES.LM) {
          if (!lmId) lmId = areaMgr.id;
        } else if (areaMgrRole && areaMgrRole !== ROLES.BU && !isAdminRole(areaMgrRole)) {
          if (!dmId) dmId = areaMgr.id;
          if (!lmId && areaMgr.managerId) {
            const lmCandidate = allUsers.find((u) => u.id === areaMgr.managerId);
            if (!lmCandidate || getNormalizedRole(lmCandidate) === ROLES.LM) {
              lmId = areaMgr.managerId;
            }
          }
        }
      }
    }

    // Defensive fallback: only attempt line-level derivation if NEITHER DM nor LM could be determined
    if (!dmId && !lmId) {
      if (area && area.lineId) {
        const dmsInLine = allUsers.filter(u => getNormalizedRole(u) === ROLES.DM && ((u.lineIds && u.lineIds.includes(area.lineId)) || u.lineId === area.lineId));
        const lmsInLine = allUsers.filter(u => getNormalizedRole(u) === ROLES.LM && ((u.lineIds && u.lineIds.includes(area.lineId)) || u.lineId === area.lineId));
        if (dmsInLine.length === 1 && lmsInLine.length <= 1) {
          dmId = dmsInLine[0].id;
          lmId = dmsInLine[0].managerId || (lmsInLine[0] ? lmsInLine[0].id : null);
        } else {
          // Multiple DMs or multiple LMs on this line: do not guess arbitrarily!
          dmId = null;
        }
      }
    }

    if (!lmId) {
      if (area && area.lineId) {
        const lmsInLine = allUsers.filter(u => getNormalizedRole(u) === ROLES.LM && ((u.lineIds && u.lineIds.includes(area.lineId)) || u.lineId === area.lineId));
        if (lmsInLine.length === 1) {
          lmId = lmsInLine[0].id;
        } else {
          // Multiple LMs on this line: do not guess arbitrarily!
          lmId = null;
        }
      }
    }

    return {
      repId: repId || fallbackUserId || null,
      dmId: dmId || null,
      lmId: lmId || null
    };
  }

  function getAreaName(areaId) {
    const area = getLiveAreaById(areaId);
    return area ? area.name : (areaId || "-");
  }

  function getAreasForLine(lineId, user) {
    const allAreas = (window.store && window.store.areas && window.store.areas.getAll()) || (window.MASTER_DATA && window.MASTER_DATA.areas) || [];
    let areas = allAreas.filter((a) => !lineId || !a.lineId || a.lineId === lineId);
    if (!user) return [];

    const role = getNormalizedRole(user);

    if (isAdminRole(role) || isHrRole(role)) {
      return areas;
    }

    if (isRepRole(role)) {
      const assignedAreaIdSet = new Set();
      if (user.areaId) assignedAreaIdSet.add(user.areaId);
      if (Array.isArray(user.areaIds)) {
        user.areaIds.forEach((id) => assignedAreaIdSet.add(id));
      }

      // Check active territory history assignments
      if (window.store && window.store.territoryHistory && typeof window.store.territoryHistory.getByUser === "function") {
        const hist = window.store.territoryHistory.getByUser(user.id) || [];
        hist.forEach((h) => {
          if (!h.endDate && h.areaId) {
            assignedAreaIdSet.add(h.areaId);
          }
        });
      }

      const repAreas = areas.filter(
        (a) => a.repId === user.id || assignedAreaIdSet.has(a.id)
      );

      const uniqueMap = new Map();
      repAreas.forEach((a) => {
        if (!uniqueMap.has(a.id)) uniqueMap.set(a.id, a);
      });

      return Array.from(uniqueMap.values());
    }

    if (isDmRole(role)) {
      const allUsers = getAllUsers();
      const subUsers = allUsers.filter((u) => u.dmId === user.id || u.managerId === user.id || u.id === user.id);
      const subUserIds = new Set(subUsers.map((u) => u.id));
      const dmAreas = areas.filter(
        (a) => a.dmId === user.id || a.managerId === user.id || subUserIds.has(a.repId)
      );
      const dmMap = new Map();
      dmAreas.forEach((a) => {
        if (!dmMap.has(a.id)) dmMap.set(a.id, a);
      });
      return Array.from(dmMap.values());
    }

    if (isLmRole(role)) {
      const subs = getSubordinatesForUser(user, lineId);
      const subIds = new Set([user.id, ...subs.map((u) => u.id)]);
      const scoped = areas.filter(
        (a) =>
          subIds.has(a.repId) ||
          subIds.has(a.dmId) ||
          subIds.has(a.lmId) ||
          subIds.has(a.managerId)
      );
      const map = new Map();
      scoped.forEach((a) => { if (!map.has(a.id)) map.set(a.id, a); });
      return Array.from(map.values());
    }

    if (isBuRole(role) || isGmRole(role)) {
      const subs = getSubordinatesForUser(user, lineId);
      const subIds = new Set([user.id, ...subs.map((u) => u.id)]);
      const assignedLineIds = new Set(getUserAssignedLines(user).map((l) => l.id));
      const scoped = areas.filter(
        (a) =>
          subIds.has(a.repId) ||
          subIds.has(a.dmId) ||
          subIds.has(a.lmId) ||
          subIds.has(a.managerId) ||
          subIds.has(a.buId) ||
          (a.lineId && assignedLineIds.has(a.lineId))
      );
      const map = new Map();
      scoped.forEach((a) => { if (!map.has(a.id)) map.set(a.id, a); });
      return Array.from(map.values());
    }

    if (isPmRole(role)) {
      const assignedLineIds = new Set(getUserAssignedLines(user).map((l) => l.id));
      if (assignedLineIds.size === 0) return [];
      return areas.filter((a) => a.lineId && assignedLineIds.has(a.lineId));
    }

    // Fail-closed for unknown roles
    return [];
  }

  function getDmsUnderLmForLine(lmId, lineId) {
    const allUsers = getAllUsers();
    return allUsers.filter((u) => {
      if (getNormalizedRole(u) !== ROLES.DM) return false;
      if (u.managerId !== lmId) return false;
      if (typeof window.getUserLines === "function") {
        const dynLines = window.getUserLines(u.id);
        if (Array.isArray(dynLines) && dynLines.length > 0) {
          return dynLines.some((l) => l && l.id === lineId);
        }
      }
      const lines = (Array.isArray(u.lineIds) && u.lineIds.length > 0) ? u.lineIds : (u.lineId ? [u.lineId] : []);
      return lines.includes(lineId);
    });
  }

  function getHrUser() {
    return getAllUsers().find((u) => getNormalizedRole(u) === ROLES.HR) || null;
  }

  function getGmUser() {
    const allUsers = getAllUsers();
    return allUsers.find((u) => {
      const r = getNormalizedRole(u);
      return r === ROLES.GM || (u.role || "").toLowerCase() === "general_manager" || (u.role || "").toLowerCase() === "gm";
    }) || null;
  }

  function getSubordinatesForUser(user, lineId) {
    if (!user) return [];
    const allUsers = getAllUsers();
    const role = getNormalizedRole(user);

    function matchLine(u) {
      if (!lineId || lineId === "all") return true;
      if (typeof window.getUserLines === "function") {
        const dynLines = window.getUserLines(u.id);
        if (Array.isArray(dynLines) && dynLines.length > 0) {
          return dynLines.some(l => l && l.id === lineId);
        }
      }
      const uLines = (Array.isArray(u.lineIds) && u.lineIds.length > 0) ? u.lineIds : (u.lineId ? [u.lineId] : []);
      return uLines.includes(lineId);
    }

    if (role === ROLES.ADMIN || role === ROLES.HR || role === "finance" || role === "finance_manager") {
      return allUsers.filter(u => u.id !== user.id && matchLine(u));
    }
    if (role === ROLES.BU || role === ROLES.GM) {
      const subs = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(user.id) : [];
      return subs.filter(u => u.id !== user.id && matchLine(u));
    }
    if (role === ROLES.LM) {
      const treeSubs = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(user.id) : [];
      if (treeSubs.length > 0) {
        return treeSubs.filter(u => u.id !== user.id && matchLine(u));
      }
      const myDms = allUsers.filter(u => isDmRole(u) && u.managerId === user.id);
      const dmIds = myDms.map(d => d.id);
      const myReps = allUsers.filter(u => isRepRole(u) && (u.managerId === user.id || dmIds.includes(u.managerId) || dmIds.includes(u.dmId)));
      return [...myDms, ...myReps].filter(matchLine);
    }
    if (role === ROLES.DM) {
      return allUsers.filter(u => isRepRole(u) && (u.managerId === user.id || u.dmId === user.id) && matchLine(u));
    }
    if (role === ROLES.PM) {
      const pmLines = getUserAssignedLines(user).map(l => l.id);
      if (pmLines.length === 0) return [];
      return allUsers.filter(u => {
        if (u.id === user.id) return false;
        const dynLines = typeof window.getUserLines === "function" ? window.getUserLines(u.id) : null;
        const uLines = (Array.isArray(dynLines) && dynLines.length > 0)
          ? dynLines.map(l => l && l.id).filter(Boolean)
          : ((Array.isArray(u.lineIds) && u.lineIds.length > 0) ? u.lineIds : (u.lineId ? [u.lineId] : []));
        return uLines.some(l => pmLines.includes(l)) && matchLine(u);
      });
    }
    return [];
  }

  function roundCurrency(val) {
    return Math.round((Number(val) || 0) * 100) / 100;
  }

  function dispatchWorkflowNotification(notif) {
    if (!notif || !notif.userId) return;
    try {
      if (typeof window.addWorkflowNotification === "function") {
        window.addWorkflowNotification(notif);
      } else if (window.store && window.store.notifications && typeof window.store.notifications.add === "function") {
        window.store.notifications.add(notif);
      }
    } catch (e) {
      console.warn("Could not dispatch notification:", e);
    }
  }

  // Export Core namespace
  window.ActivitiesCore = {
    DAYS_OF_WEEK,
    WEEK_DAY_KEYS,
    REQUEST_STATUS,
    ACTIVITY_TYPES,
    PERIODS,
    TABS,
    ROLES,
    activityTranslations,
    t,
    escapeHTML,
    safeShowToast,
    addDays,
    getWeekStart,
    formatDate,
    formatDateShort,
    getCategoryLabel,
    _state,
    StoreAdapter,
    getAllUsers,
    getUserById,
    getAuthUser,
    isActionAuthorized,
    getUserDisplayName,
    getUserRoleLabel,
    getAllProductLines,
    getProductLineById,
    getLineName,
    getUserAssignedLines,
    getLiveAreaById,
    getLiveRepForArea,
    getLiveHierarchyForArea,
    getAreaName,
    getAreasForLine,
    getDmsUnderLmForLine,
    getSubordinatesForUser,
    getHrUser,
    getGmUser,
    dispatchWorkflowNotification,
    normalizeRole,
    getNormalizedRole,
    isAdminRole,
    isRepRole,
    isDmRole,
    isLmRole,
    isBuRole,
    isGmRole,
    isHrRole,
    isPmRole,
    getShareCost,
    deriveSharedServiceStatus,
    deriveSharedServiceNextApprover,
    getShareMoneyState,
    roundCurrency,
  };
})(window);