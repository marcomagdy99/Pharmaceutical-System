/**
 * @file visits-core.js
 * @description Visits localization, governance, session scope, and target getters.
 * Extracted verbatim from visits.js; loaded before visits.js.
 */

// ============================================================================
// Section 1: Localization Dictionary
// ============================================================================
const visitTranslations = {
  en: {
    visitsTitle: "Visits",
    addVisit: "Add Visit",
    logActualVisit: "Log Actual Visit",
    planVisit: "Plan Visits (Bulk)",
    statTotal: "Total:",
    statCompleted: "Completed:",
    statPending: "Active Pending:",
    tabToday: "Today's Plan",
    tabAll: "All Visits",
    amHospitals: "Hospitals",
    pmDoctors: "Doctors",
    filterAll: "All Statuses",
    filterPlanned: "Planned",
    filterCompleted: "Completed",
    filterAllPeriod: "All Periods",
    filterAM: "AM",
    filterPM: "PM",
    allReps: "All Team Reps",
    colDocHosp: "Doctor/Hospital",
    colDate: "Date",
    colPeriod: "Period",
    colType: "Type",
    colStatus: "Status",
    colProducts: "Products",
    colActions: "Actions",
    colVisitDay: "Visit Day",
    colVisitTime: "Visit Time",
    colInsertionDate: "Insertion Date",
    colInsertionTime: "Insertion Time",
    modalAddVisit: "Add New Visit",
    modalCompleteVisit: "Complete Visit",
    modalDate: "Visit Day",
    modalVisitDay: "Visit Day",
    modalVisitTime: "Visit Time (HH:MM)",
    modalInsertionDate: "Insertion Date:",
    modalInsertionTime: "Insertion Time:",
    modalPeriod: "Target Type / Period",
    modalAM: "AM (Hospital)",
    modalPM: "PM (Doctor)",
    modalPharmacy: '<svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/></svg> Pharmacy',
    filterPharmacies: "Pharmacies",
    targetPharmacy: "Pharmacy",
    targetHospital: "Hospital",
    targetDoctor: "Doctor",
    modalTarget: "Doctor/Hospital/Pharmacy",
    modalFilterDoctor: "Filter Doctor by Team Member",
    modalAccompaniedRep: "Accompanied Rep",
    modalType: "Visit Type",
    modalSingle: "Single",
    modalDouble: "Double",
    modalSelectManager: "Accompanied By",
    modalProducts: "Products Discussed",
    modalGiveawaySamples: "Giveaway Samples",
    modalComment: "Comment",
    modalGpsTitle: "GPS Geofencing Verification",
    gpsBadgePending: "Pending Check",
    gpsBadgeChecking: '<svg class="badge-svg-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49m11.31-2.82a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14"/></svg> Checking GPS...',
    gpsBadgeInRange: '<svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg> In Range',
    gpsBadgeOutOfRange: '<svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg> Out of Range',
    gpsBadgeDenied: '<svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg> GPS Denied',
    gpsInfoDefault: "Verifying your presence within the clinic geofence radius (200m).",
    gpsInfoInRange: "You are verified within the clinic radius (less than 200m).",
    gpsInfoOutOfRange: "You are outside the clinic radius. Visit will be recorded with an audit flag.",
    gpsInfoDenied: "Location permission denied. Visit will be recorded with an audit flag for your manager.",
    btnCheckGps: '<svg class="btn-svg-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49m11.31-2.82a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14"/></svg> Check Location Now',
    btnCancel: "Cancel",
    btnSaveVisit: "Save Visit",
    btnComplete: "Complete Visit",
    btnDelete: "Delete",
    confirmDeleteVisitPrompt:
      "Are you sure you want to permanently delete this visit?",
    visitDeletedSuccess: "Visit deleted successfully.",
    noDeletePermission: "You do not have permission to delete this visit.",
    statusPlanned: "Planned",
    statusPending_approval: "Pending Approval",
    statusCompleted: "Completed",
    statusRejected: "Rejected",
    filterPendingApproval: "Pending Approval",
    typeSingle: "Single",
    typeDouble: "Double",
    directActual: "Actual without Plan",
    fromPlan: "From Plan",
    selectAll: "Select All",
    btnExportCSV: "Export CSV",
    btnPrint: "Print",
    filterAllClasses: "All Target Classes",
    teamFilterLabel: "Team Filter:",
    tabDailyTimeline: "Daily Visits Timeline",
    timelineSelectDate: "Select Date:",
    btnShow: "Show",
    plannedExecuted: "Planned & Executed",
    jointVisitBadge: "Joint Visit (Co-Visiting)",
    totalEventsToday: "Total Events Today:",
    actualActivities: "Actual / Activities:",
    fromPlanStat: "From Plan:",
    jointVisitsCount: "Joint Visits:",
    noTimelineEvents: "No visits or activities recorded on this date",
    entryTimestamp: "Entry Timestamp:",
    loggedActivity: "Logged Activity",
    supervisoryVisit: "DM Single",
    jointVisitWithRep: "Joint Visit (Co-Visiting with Rep)",
    promptSelectDateAndShow: 'Select a date and click "Show" to view visits',
    promptSelectDateSub:
      "Choose your desired date and filters above, then click the Show button to load the daily visits timeline.",
    filterArea: "Area:",
    allAreas: "All Areas",
    filterPeriod: "Period:",
    allPeriods: "All Periods",
    periodAM: "AM (Hospitals)",
    periodPM: "PM (Doctors)",
    periodPharm: "Pharmacy",
    filterStatus: "Status:",
    allStatuses: "All Statuses",
    statusExecuted: "Executed / Actual",
    statusPlannedOnly: "Planned",
  }
};

if (typeof translations !== "undefined") {
  if (translations.en && visitTranslations.en)
    Object.assign(translations.en, visitTranslations.en);
  } else {
  window.translations = visitTranslations;
}

// ============================================================================
// Section 2: Visit Governance & Validation (Single Source of Truth in app.js)
// ============================================================================
var isPlannedVisitExpired = (typeof window !== "undefined" && window.isPlannedVisitExpired) || function (dateStr) {
  return false;
};

var isDoctorAlreadyVisitedToday = (typeof window !== "undefined" && window.isDoctorAlreadyVisitedToday) || function (doctorId, visitDate, repId, currentVisitId = null) {
  return false;
};

var parseTimeToMinutes = (typeof window !== "undefined" && window.parseTimeToMinutes) || function (timeStr) {
  if (!timeStr) return null;
  const parts = timeStr.split(":");
  return parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
};

var checkVisitTimeConflict = (typeof window !== "undefined" && window.checkVisitTimeConflict) || function (repId, visitDate, visitTime, currentVisitId = null) {
  return { hasConflict: false };
};

var checkVisitDateAllowed = (typeof window !== "undefined" && window.checkVisitDateAllowed) || function (dateStr, repId, lang) {
  return { allowed: true };
};

function isWorkdayExemptFromMinVisits(dateStr, repId) {
  if (!dateStr) return { exempt: false };

  // 1. Weekend check: Friday (5) is statutory; Saturday (6) or Thursday (4) configurable
  const dateObj = new Date(dateStr + "T00:00:00");
  const dayOfWeek = dateObj.getDay();
  const companySettings = (window.store && window.store.companySettings)
    ? window.store.companySettings.get()
    : (window.MASTER_DATA && window.MASTER_DATA.companySettings) || {};

  const secDay = companySettings.secondaryWeekendDay || (companySettings.isThursdayWeekend ? "thursday" : "none");
  const secMode = companySettings.secondaryWeekendMode || "full_day";

  // Friday is statutory full weekend
  if (dayOfWeek === 5) {
    return { exempt: true, reason: "weekend", mode: "full_day" };
  }

  // Check Secondary Day
  const isSecondaryDay = (secDay === "saturday" && dayOfWeek === 6) || (secDay === "thursday" && dayOfWeek === 4);
  if (isSecondaryDay) {
    return { exempt: true, reason: "secondary_weekend", mode: secMode };
  }

  // 2. Official public holidays check
  const storeHolidays = (window.store && window.store.publicHolidays && typeof window.store.publicHolidays.getAll === "function")
    ? window.store.publicHolidays.getAll()
    : ((window.MASTER_DATA && window.MASTER_DATA.publicHolidays) || []);
  const holidays = Array.isArray(storeHolidays) ? [...storeHolidays] : [];
  try {
    const cachedHolidays = localStorage.getItem("pharma_public_holidays");
    if (cachedHolidays) {
      const parsed = JSON.parse(cachedHolidays);
      if (Array.isArray(parsed)) holidays.push(...parsed);
    }
  } catch (e) {}

  if (holidays.some((h) => h.date === dateStr)) {
    return { exempt: true, reason: "public_holiday" };
  }

  // 3. Employee leave in system (approved or pending, non-rejected)
  const leaves = (window.store && window.store.leaves
    ? window.store.leaves.getAll()
    : (window.MASTER_DATA && window.MASTER_DATA.leaves)) || [];

  const matchedLeave = leaves.find((l) => {
    const lSt = String((l && l.status) || "").toLowerCase();
    if (!l || l.userId !== repId || lSt === "rejected" || lSt === "cancelled") return false;
    const sStr = String(l.startDate || "").slice(0, 10);
    const eStr = String(l.endDate || l.startDate || "").slice(0, 10);
    return sStr && eStr && dateStr >= sStr && dateStr <= eStr;
  });

  if (matchedLeave) {
    return { exempt: true, reason: "employee_leave", leave: matchedLeave };
  }

  return { exempt: false };
}

// ============================================================================
// GPS Service Delegation (Centralized in js/gps-service.js)
// ============================================================================
function calculateDistanceMeters(lat1, lon1, lat2, lon2) {
  if (window.GpsService && typeof window.GpsService.calculateDistanceMeters === "function") {
    return window.GpsService.calculateDistanceMeters(lat1, lon1, lat2, lon2);
  }
  return null;
}

function captureVisitLocation(callback) {
  if (window.GpsService && typeof window.GpsService.captureVisitLocation === "function") {
    return window.GpsService.captureVisitLocation(callback);
  }
  return callback({ required: false });
}

function renderGpsBadge(v, lang = "en") {
  if (window.GpsService && typeof window.GpsService.renderGpsBadge === "function") {
    return window.GpsService.renderGpsBadge(v, lang);
  }
  return "";
}

function renderTimeTamperedBadge(v) {
  if (!v || !v.timeTampered) return "";
  const drift = Number(v.clockDriftMinutes) || 0;
  const sign = drift > 0 ? "+" : "";
  const text = `<svg class="badge-svg-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> Time Drift (${sign}${drift}m)`;
  const title = `Device clock differed from verified network time by ${sign}${drift} minutes. Stamped with official network time.`;
  return `<span class="badge bg-warning text-dark border border-warning ms-1" title="${title}" style="font-size:0.75rem; vertical-align:middle;">${text}</span>`;
}

function renderOfflineBadge(v) {
  if (!v || !v.isOffline) return "";
  if (!v.syncedToCloud) {
    return '<span class="badge badge-offline-pending" title="Saved locally on device (offline) • Waiting for connection to sync"><svg class="badge-svg-icon" viewBox="0 0 24 24"><rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg> Offline Pending</span>';
  }
  const syncTimeStr = v.syncedAt ? ` (Synced: ${new Date(v.syncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})` : "";
  return `<span class="badge badge-offline-synced" title="Logged offline on device and synced to cloud${syncTimeStr}"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 10 10"/><path d="m18 8 4 4-4 4"/></svg> Offline Synced</span>`;
}
window.renderOfflineBadge = renderOfflineBadge;

let lastCapturedGpsResult = null;

function triggerManualGpsCheck() {
  const badge = document.getElementById("visitGpsBadge");
  const infoText = document.getElementById("visitGpsInfoText");
  const distText = document.getElementById("visitGpsDistanceText");
  const btn = document.getElementById("btnCheckMyGps");


  const companySettings = (window.store && window.store.companySettings)
    ? window.store.companySettings.get()
    : { requireGpsValidation: true, gpsMaxDistanceMeters: 200 };

  if (!companySettings.requireGpsValidation) {
    const gpsSec = document.getElementById("visitGpsSection");
    if (gpsSec) gpsSec.style.display = "none";
    return;
  }

  if (badge) {
    badge.innerHTML = '<svg class="badge-svg-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49m11.31-2.82a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14"/></svg> Checking GPS...';
    badge.style.background = "#e0f2fe";
    badge.style.color = "#0369a1";
  }
  if (btn) btn.disabled = true;

  captureVisitLocation((loc) => {
    if (btn) btn.disabled = false;
    lastCapturedGpsResult = loc;

    const companySettings = (window.store && window.store.companySettings)
      ? window.store.companySettings.get()
      : { requireGpsValidation: true, gpsMaxDistanceMeters: 200 };
    const maxDist = companySettings.gpsMaxDistanceMeters || 200;

    if (loc.status === "permission_denied") {
      if (badge) {
        badge.innerHTML = '<svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg> GPS Denied';
        badge.style.background = "#fef3c7";
        badge.style.color = "#92400e";
      }
      if (infoText) {
        infoText.textContent = "Location permission denied. Visit will be recorded with an audit flag for your manager.";
      }
      if (distText) distText.textContent = "";
      return;
    }

    if (loc.status === "obtained" && loc.lat != null && loc.lng != null) {
      const targetSelect = document.getElementById("visitTarget");
      const targetId = targetSelect ? targetSelect.value : null;
      const allDocs = getMockDoctors();
      const allHosps = getMockHospitals();
      const allPharms = getMockPharmacies();
      const targetItem = allDocs.find((d) => d.id === targetId) || allHosps.find((h) => h.id === targetId) || allPharms.find((p) => p.id === targetId);

      let distance = 0;
      let hasTargetCoords = false;
      if (targetItem && targetItem.lat != null && targetItem.lng != null) {
        distance = calculateDistanceMeters(loc.lat, loc.lng, targetItem.lat, targetItem.lng);
        hasTargetCoords = distance !== null;
      }

      if (!hasTargetCoords) {
        if (badge) {
          badge.innerHTML = '<svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg> No Coordinates';
          badge.style.background = "#f1f5f9";
          badge.style.color = "#475569";
        }
        if (infoText) {
          infoText.textContent = "No pre-registered coordinates found. You can pin your current location as verified clinic coords.";
        }
        if (distText) distText.textContent = "";

        // Show Pin button, hide Relocate button
        const pinBar = document.getElementById("visitGpsPinBar");
        const btnPin = document.getElementById("btnPinClinicLocation");
        const btnRelocate = document.getElementById("btnRelocateClinicLocation");
        if (pinBar) pinBar.style.display = "flex";
        if (btnPin) btnPin.style.display = "inline-flex";
        if (btnRelocate) btnRelocate.style.display = "none";
        return;
      }

      if (distance <= maxDist) {
        if (badge) {
          badge.innerHTML = '<svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg> In Range';
          badge.style.background = "#dcfce7";
          badge.style.color = "#166534";
        }
        if (infoText) {
          infoText.textContent = `You are verified within the clinic radius (less than ${maxDist}m).`;
        }
        if (distText) {
          distText.textContent = `Current Distance: ${distance}m`;
          distText.style.color = "#10b981";
        }
        // Hide Pin bar if already in range
        const pinBar = document.getElementById("visitGpsPinBar");
        if (pinBar) pinBar.style.display = "none";
      } else {
        if (badge) {
          badge.innerHTML = `<svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg> Out of Range (${distance}m)`;
          badge.style.background = "#fee2e2";
          badge.style.color = "#991b1b";
        }
        if (infoText) {
          infoText.textContent = `You are ${distance}m away (max allowed ${maxDist}m). If clinic relocated, you can request re-pin.`;
        }
        if (distText) {
          distText.textContent = `Current Distance: ${distance}m`;
          distText.style.color = "#ef4444";
        }
        // Show Relocate button, hide Pin button
        const pinBar = document.getElementById("visitGpsPinBar");
        const btnPin = document.getElementById("btnPinClinicLocation");
        const btnRelocate = document.getElementById("btnRelocateClinicLocation");
        if (pinBar) pinBar.style.display = "flex";
        if (btnPin) btnPin.style.display = "none";
        if (btnRelocate) btnRelocate.style.display = "inline-flex";
      }
    }
  });
}

async function handlePinClinicLocation() {
  const _pinRole = typeof window.normalizeRole === "function" ? window.normalizeRole(currentUser?.role) : String(currentUser?.role || "").toLowerCase();
  if (!["admin", "business_unit", "line_manager", "district_manager", "medical_rep"].includes(_pinRole)) {
    showToast("You do not have permission to pin clinic locations.", "warning");
    return;
  }
  const allDocs = getMockDoctors();
  const allHosps = getMockHospitals();
  const targetSelect = document.getElementById("visitTarget");
  const targetId = targetSelect ? targetSelect.value : null;
  if (!targetId) {
    showToast("Please select target account first.", "warning");
    return;
  }
  const docMatch = allDocs.find((d) => d.id === targetId);
  const hospMatch = docMatch ? null : allHosps.find((h) => h.id === targetId);
  const targetItem = docMatch || hospMatch;
  if (!targetItem) {
    showToast("Pharmacies are exempt from location pinning.", "info");
    return;
  }
  const targetName = targetItem.name || "Target";
  const targetType = hospMatch ? "hospital" : "doctor";

  if (!lastCapturedGpsResult || lastCapturedGpsResult.status !== "obtained" || lastCapturedGpsResult.lat == null) {
    showToast("Please capture your GPS location first.", "warning");
    return;
  }

  const confirmMsg = `Are you currently at "${targetName}" to pin this as the verified location?`;

  if (!(await window.pharmaConfirm(confirmMsg, { title: "Pin clinic location?", confirmText: "Pin Location", cancelText: "Cancel", danger: false }))) return;

  if (window.store && window.store.accountLocationRequests) {
    window.store.accountLocationRequests.submit({
      targetId: targetId,
      targetType: targetType,
      targetName: targetName,
      requestType: "initial_pin",
      newLat: lastCapturedGpsResult.lat,
      newLng: lastCapturedGpsResult.lng,
      repId: currentUser.id,
      repName: currentUser.name,
      reason: "Initial GPS Pin on first visit"
    });
    showToast("Location pin request submitted for manager approval!", "success");
    const pinBar = document.getElementById("visitGpsPinBar");
    if (pinBar) pinBar.style.display = "none";
  }
}

function openRelocationModal() {
  const targetSelect = document.getElementById("visitTarget");
  const targetId = targetSelect ? targetSelect.value : null;
  const allDocs = getMockDoctors();
  const allHosps = getMockHospitals();
  const allPharms = getMockPharmacies();
  const targetItem = allDocs.find((d) => d.id === targetId) || allHosps.find((h) => h.id === targetId) || allPharms.find((p) => p.id === targetId);
  if (!targetItem) return;

  const modal = document.getElementById("relocationModal");
  const nameDisp = document.getElementById("relocateTargetNameDisplay");
  const addrInput = document.getElementById("relocateNewAddressInput");
  const reasonInput = document.getElementById("relocateReasonInput");

  if (nameDisp) nameDisp.value = targetItem.name || "";
  if (addrInput) addrInput.value = targetItem.clinicAddress || targetItem.address || "";
  if (reasonInput) reasonInput.value = "";
  if (modal) {
    modal.classList.add("active");
    modal.style.zIndex = "10050";
    modal.style.display = "flex";
  }
}

function closeRelocationModal() {
  const modal = document.getElementById("relocationModal");
  if (modal) {
    modal.classList.remove("active");
    modal.style.display = "none";
  }
}

function submitRelocationRequest() {
  const _relocRole = typeof window.normalizeRole === "function" ? window.normalizeRole(currentUser?.role) : String(currentUser?.role || "").toLowerCase();
  if (!["admin", "business_unit", "line_manager", "district_manager", "medical_rep"].includes(_relocRole)) {
    showToast("You do not have permission to submit relocation requests.", "warning");
    return;
  }
  const targetSelect = document.getElementById("visitTarget");
  const targetId = targetSelect ? targetSelect.value : null;
  const allDocs = getMockDoctors();
  const allHosps = getMockHospitals();
  const allPharms = getMockPharmacies();
  const docReloc = allDocs.find((d) => d.id === targetId);
  const hospReloc = docReloc ? null : allHosps.find((h) => h.id === targetId);
  const pharmReloc = (docReloc || hospReloc) ? null : allPharms.find((p) => p.id === targetId);
  const targetItem = docReloc || hospReloc || pharmReloc;
  if (!targetItem) return;

  if (!lastCapturedGpsResult || lastCapturedGpsResult.status !== "obtained" || lastCapturedGpsResult.lat == null) {
    showToast("Please capture your GPS location first.", "warning");
    return;
  }

  const newAddress = document.getElementById("relocateNewAddressInput")?.value.trim() || "";
  const reason = document.getElementById("relocateReasonInput")?.value.trim() || "";

  if (window.store && window.store.accountLocationRequests) {
    const dist = (targetItem.lat != null && targetItem.lng != null)
      ? calculateDistanceMeters(lastCapturedGpsResult.lat, lastCapturedGpsResult.lng, targetItem.lat, targetItem.lng)
      : null;

    window.store.accountLocationRequests.submit({
      targetId: targetId,
      targetType: docReloc ? "doctor" : (hospReloc ? "hospital" : "pharmacy"),
      targetName: targetItem.name,
      requestType: "relocation",
      newLat: lastCapturedGpsResult.lat,
      newLng: lastCapturedGpsResult.lng,
      oldLat: targetItem.lat || null,
      oldLng: targetItem.lng || null,
      distanceMeters: dist,
      newAddress: newAddress,
      reason: reason,
      repId: currentUser.id,
      repName: currentUser.name
    });

    closeRelocationModal();
    showToast("Relocation request submitted to manager successfully!", "success");
  }
}

window.handlePinClinicLocation = handlePinClinicLocation;
window.openRelocationModal = openRelocationModal;
window.closeRelocationModal = closeRelocationModal;
window.submitRelocationRequest = submitRelocationRequest;

function onVisitTargetChange() {
  const modal = document.getElementById("visitModal");
  if (modal && modal.style.display !== "none") {
    const source = modal.dataset.source || "actual";
    if (source === "actual" || currentEditVisitId) {
      triggerManualGpsCheck();
    }
  }
}

window.triggerManualGpsCheck = triggerManualGpsCheck;
window.onVisitTargetChange = onVisitTargetChange;


function toggleCompanyGpsPolicy() {
  if (currentUserRole !== "admin") return;
  const current = (window.store && window.store.companySettings)
    ? window.store.companySettings.get()
    : { requireGpsValidation: true, gpsMaxDistanceMeters: 200 };

  const updatedVal = !current.requireGpsValidation;
  if (window.store && window.store.companySettings) {
    window.store.companySettings.update({ requireGpsValidation: updatedVal });
  }

  updateAdminGpsButton();
  const msg = updatedVal
    ? "GPS verification policy enabled for all reps!"
    : "GPS verification policy disabled for the company.";

  if (typeof showToast === "function") showToast(msg, "info");
}
window.toggleCompanyGpsPolicy = toggleCompanyGpsPolicy;

function updateAdminGpsButton() {
  const btn = document.getElementById("adminGpsPolicyBtn");
  const label = document.getElementById("adminGpsPolicyLabel");
  if (!btn || !label) return;

  if (currentUserRole !== "admin") {
    btn.classList.add("d-none");
    btn.style.display = "none";
    return;
  }

  btn.classList.remove("d-none");
  btn.style.display = "inline-flex";
  const current = (window.store && window.store.companySettings)
    ? window.store.companySettings.get()
    : { requireGpsValidation: true, gpsMaxDistanceMeters: 200 };

  const isDark = document.documentElement.getAttribute("data-theme") === "dark";
  if (current.requireGpsValidation) {
    label.textContent = "GPS Policy: Active";
    btn.style.borderColor = isDark ? "rgba(52, 211, 153, 0.45)" : "#166534";
    btn.style.color = isDark ? "#6ee7b7" : "#166534";
    btn.style.background = isDark ? "rgba(16, 185, 129, 0.16)" : "#dcfce7";
  } else {
    label.textContent = "GPS Policy: Paused";
    btn.style.borderColor = isDark ? "rgba(148, 163, 184, 0.35)" : "#6b7280";
    btn.style.color = isDark ? "#cbd5e1" : "#4b5563";
    btn.style.background = isDark ? "rgba(148, 163, 184, 0.14)" : "#f3f4f6";
  }
}

// ============================================================================
// Section 3: Active User Session & Role Scope
// ============================================================================
const currentUser = (window.requireAuth ? window.requireAuth() : (window.checkAuth && window.checkAuth())) || null;

const currentUserRole = currentUser && currentUser.role
  ? (window.normalizeRole ? window.normalizeRole(currentUser.role) : String(currentUser.role).toLowerCase())
  : "";

const isManager = Boolean(
  currentUser &&
    currentUser.id &&
    ((window.isManagerRole
      ? window.isManagerRole(currentUser)
      : ["admin", "general_manager", "business_unit", "line_manager", "district_manager", "product_manager", "hr"].includes(currentUserRole)) ||
      currentUserRole === "hr"),
);

function _getUserEffectiveLineIds(userOrId) {
  if (!userOrId) return [];
  const uid = typeof userOrId === "object" ? userOrId.id : userOrId;
  const userObj = typeof userOrId === "object"
    ? userOrId
    : (((window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || [])).find((u) => u.id === uid) || null);
  if (uid && typeof window.getUserLines === "function") {
    const derived = window.getUserLines(uid);
    if (Array.isArray(derived) && derived.length > 0) {
      return Array.from(new Set(derived.map((l) => l.id).filter(Boolean)));
    }
  }
  if (!userObj) return [];
  const raw = Array.isArray(userObj.lineIds) && userObj.lineIds.length > 0
    ? userObj.lineIds
    : (userObj.lineId ? [userObj.lineId] : []);
  return Array.from(new Set(raw.filter(Boolean)));
}

function _getLmTeamIds(lmId, allUsers) {
  if (!lmId) return { dmIds: [], repIds: [], allIds: [] };
  const usersList = Array.isArray(allUsers) ? allUsers : [];
  const dmIds = usersList
    .filter((u) => {
      const r = window.normalizeRole ? window.normalizeRole(u.role) : String(u.role || "").toLowerCase();
      return u.managerId === lmId && r === "district_manager";
    })
    .map((d) => d.id);
  const directSubIds = usersList.filter((u) => u.managerId === lmId).map((u) => u.id);
  const dmSubRepIds = usersList.filter((u) => dmIds.includes(u.managerId) || dmIds.includes(u.dmId)).map((u) => u.id);
  const repIds = Array.from(new Set([...directSubIds.filter((id) => !dmIds.includes(id)), ...dmSubRepIds]));
  const allIds = Array.from(new Set([lmId, ...dmIds, ...repIds]));
  return { dmIds, repIds, allIds };
}

function _isVacantAreaAuthorized(areaObj, user, role, allUsers) {
  if (!areaObj || !user || !user.id) return false;
  if (role === "admin" || role === "hr") return true;
  // Own lines only, BU/GM included: the same area exists per line and
  // manager matching by area name leaks across lines, so gate on line first.
  if (!areaObj.lineId || !_getUserEffectiveLineIds(user).includes(areaObj.lineId)) return false;
  if (role === "product_manager") return true;
  const mgrId = typeof getAreaManagerId === "function" ? getAreaManagerId(areaObj, allUsers) : null;
  if (role === "general_manager") {
    const downstream = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(user.id) : [];
    const subIds = new Set(downstream.map((s) => s.id));
    return Boolean(
      (areaObj.buId && subIds.has(areaObj.buId)) ||
      (mgrId && (mgrId === user.id || subIds.has(mgrId))),
    );
  }
  if (role === "business_unit") {
    const buLines = _getUserEffectiveLineIds(user);
    const downstream = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(user.id) : [];
    const subIds = new Set(downstream.map((s) => s.id));
    return Boolean(
      areaObj.buId === user.id ||
      (mgrId && (mgrId === user.id || subIds.has(mgrId))) ||
      (areaObj.lineId && buLines.includes(areaObj.lineId)),
    );
  }
  if (role === "line_manager") {
    const lmLines = _getUserEffectiveLineIds(user);
    const { allIds } = _getLmTeamIds(user.id, allUsers);
    if (
      areaObj.managerId === user.id ||
      areaObj.lmId === user.id ||
      (mgrId && allIds.includes(mgrId))
    ) {
      return true;
    }
    if (!mgrId && areaObj.lineId && lmLines.includes(areaObj.lineId)) {
      const lmsInAreaLine = (Array.isArray(allUsers) ? allUsers : []).filter((u) => {
        const r = window.normalizeRole ? window.normalizeRole(u.role) : String(u.role || "").toLowerCase();
        return r === "line_manager" && _getUserEffectiveLineIds(u).includes(areaObj.lineId);
      });
      return lmsInAreaLine.length <= 1;
    }
    return false;
  }
  if (role === "district_manager") {
    if (typeof window.isAreaManagedByDm === "function") {
      return window.isAreaManagedByDm(areaObj, user.id, allUsers);
    }
    return Boolean(
      mgrId === user.id ||
      areaObj.dmId === user.id ||
      areaObj.districtManagerId === user.id ||
      (Array.isArray(user.areaIds) && user.areaIds.includes(areaObj.id)) ||
      user.areaId === areaObj.id,
    );
  }
  return false;
}

function _getLocalDateStr(dObj) {
  const d = dObj || ((window.getSystemDate && window.getSystemDate()) || new Date());
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function getReportingReps() {
  if (!currentUser || !currentUser.id) return [];
  const allUsers = (window.store && window.store.users ? window.store.users.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];
  const checkIsRep = (u) => window.isRepRole ? window.isRepRole(u) : (u.role === "medical_rep" || u.role === "rep");
  if (currentUserRole === "admin" || currentUserRole === "hr") {
    return allUsers.filter(checkIsRep);
  }
  if (currentUserRole === "business_unit" || currentUserRole === "general_manager") {
    const downstream = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(currentUser.id) : [];
    return downstream.filter(checkIsRep);
  }
  if (currentUserRole === "district_manager") {
    return allUsers.filter((u) => u.managerId === currentUser.id || u.dmId === currentUser.id);
  }
  if (currentUserRole === "line_manager") {
    const { repIds } = _getLmTeamIds(currentUser.id, allUsers);
    return allUsers.filter((u) => repIds.includes(u.id));
  }
  if (currentUserRole === "product_manager") {
    const pmLineIds = _getUserEffectiveLineIds(currentUser);
    if (pmLineIds.length === 0) return [];
    return allUsers.filter((u) => {
      if (!checkIsRep(u)) return false;
      const uLineIds = _getUserEffectiveLineIds(u);
      return uLineIds.some((lid) => pmLineIds.includes(lid));
    });
  }
  if (checkIsRep(currentUser)) {
    return allUsers.filter((u) => u.id === currentUser.id);
  }
  return [];
}

// ============================================================================
// Section 4: Dynamic Master Target Getters
// ============================================================================
function getMockDoctors() {
  if (window.store && window.store.doctors) {
    return window.store.doctors.getAll();
  }
  return (window.MASTER_DATA && window.MASTER_DATA.doctors) || [];
}

function getMockHospitals() {
  if (window.store && window.store.hospitals) {
    return window.store.hospitals.getAll();
  }
  return (window.MASTER_DATA && window.MASTER_DATA.hospitals) || [];
}

function getMockPharmacies() {
  if (window.store && window.store.pharmacies) {
    return window.store.pharmacies.getAll();
  }
  if (
    window.MASTER_DATA &&
    Array.isArray(window.MASTER_DATA.pharmacies) &&
    window.MASTER_DATA.pharmacies.length > 0
  ) {
    return window.MASTER_DATA.pharmacies;
  }
  return [];
}

// ============================================================================
