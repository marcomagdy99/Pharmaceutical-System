/**
 * @file visits.js
 * @description Visits Management Module supporting Multi-Doctor Bulk Planning, Direct Actual Logging, Co-Visiting (Double Visits), and 7-Day Auto-Expiry.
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

function handlePinClinicLocation() {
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

  if (!window.confirm(confirmMsg)) return;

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
  if (role === "product_manager") {
    const pmLines = _getUserEffectiveLineIds(user);
    return Boolean(areaObj.lineId && pmLines.includes(areaObj.lineId));
  }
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
// Section 5: Visits Data State with Local Persistence
// ============================================================================
let demoVisits = (window.MASTER_DATA && window.MASTER_DATA.visits) || [];

function getLiveVisits() {
  if (window.store && window.store.visits && typeof window.store.visits.getAll === "function") {
    demoVisits = window.store.visits.getAll();
  } else if (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.visits)) {
    demoVisits = window.MASTER_DATA.visits;
  }
  return demoVisits;
}

function persistVisits() {
  if (window.MASTER_DATA) {
    window.MASTER_DATA.visits = demoVisits;
    if (typeof window.saveDataToStorage === "function") {
      window.saveDataToStorage();
    }
    if (typeof CustomEvent !== "undefined" && typeof document !== "undefined" && typeof document.dispatchEvent === "function") {
      document.dispatchEvent(
        new CustomEvent("pharma:store:changed", {
          detail: { entity: "visits", action: "update", payload: demoVisits },
        })
      );
    }
  }
}

window.addEventListener("storage", (e) => {
  if (e.key === "pharma_master_data") {
    if (typeof window.loadDataFromStorage === "function") {
      window.loadDataFromStorage();
    }
    getLiveVisits();
    if (typeof renderVisitsTimeline === "function" && hasLoadedTimelineOnce) renderVisitsTimeline(true);
  }
});

document.addEventListener("pharma:store:changed", (e) => {
  if (e.detail && e.detail.entity === "visits") {
    getLiveVisits();
    // The server set arrived: repaint the timeline if the user is looking at it, instead
    // of leaving yesterday's rows on screen until the next click.
    if (hasLoadedTimelineOnce && typeof renderVisitsTimeline === "function") {
      renderVisitsTimeline(true);
    }
  }
});

/**
 * Plan status for a visit: a visit that came from a plan and was executed is
 * "Planned & Executed", not "Actual without Plan".
 */
function getPlanStatusLabel(v) {
  const visit = v || {};
  const fromPlan = Boolean(visit.planId) || visit.source === "plan";
  const executed = String(visit.status || "").toLowerCase() === "completed";
  if (fromPlan) return executed ? "Planned & Executed" : "Planned";
  return "Actual without Plan";
}

let currentEditVisitId = null;
const _padZ = (n) => String(n).padStart(2, "0");
// Computed on every call: a page left open overnight used to keep yesterday's date
// and stamp new visits with it.
function getTodayStr() {
  if (typeof window.getSystemTodayStr === "function") return window.getSystemTodayStr();
  const _nowDate = (window.getSystemDate && window.getSystemDate()) || new Date();
  return `${_nowDate.getFullYear()}-${_padZ(_nowDate.getMonth() + 1)}-${_padZ(_nowDate.getDate())}`;
}

function getTwoDaysAgoStr() {
  if (typeof window.getVisitBacklogMinDateStr === "function") {
    return window.getVisitBacklogMinDateStr();
  }
  const d = (window.getSystemDate && window.getSystemDate()) || new Date();
  d.setDate(d.getDate() - 2);
  return `${d.getFullYear()}-${_padZ(d.getMonth() + 1)}-${_padZ(d.getDate())}`;
}

const getSysLang = () => (window.getCurrentLang && window.getCurrentLang()) || "en";

let hasLoadedTimelineOnce = false;
window.hasLoadedTimelineOnce = false;

/**
 * Clears loaded timeline results and waits for an explicit Show button click.
 */
function resetTimelineToPrompt() {
  hasLoadedTimelineOnce = false;
  window.hasLoadedTimelineOnce = false;
  if (typeof renderVisitsTimeline === "function") {
    renderVisitsTimeline(false);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const urlParams = new URLSearchParams(window.location.search);
  const paramDate = urlParams.get("date");
  let savedTimelineDate = null;
  try {
    savedTimelineDate = sessionStorage.getItem("pharma_timeline_selected_date");
  } catch (e) {}

  const effectiveDate = (paramDate && /^\d{4}-\d{2}-\d{2}$/.test(paramDate))
    ? paramDate
    : (savedTimelineDate && /^\d{4}-\d{2}-\d{2}$/.test(savedTimelineDate))
      ? savedTimelineDate
      : getTodayStr();

  const dateInput = document.getElementById("visitDate");
  if (dateInput) dateInput.value = effectiveDate;

  const timelineDatePicker = document.getElementById("timelineDatePicker");
  if (timelineDatePicker) {
    timelineDatePicker.value = effectiveDate;
    timelineDatePicker.addEventListener("change", (e) => {
      if (e.target.value) {
        try {
          sessionStorage.setItem("pharma_timeline_selected_date", e.target.value);
        } catch (err) {}
      }
      resetTimelineToPrompt();
    });
    timelineDatePicker.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        renderVisitsTimeline(true);
      }
    });
  }

  // Changing any timeline filter resets the view until the user clicks "Show"
  ["timelineAreaFilter", "timelinePeriodFilter", "timelineStatusFilter"].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", () => {
      resetTimelineToPrompt();
    });
  });

  ["timelineEventsContainer", "timelinePharmacyEventsContainer"].forEach((cid) => {
    const cont = document.getElementById(cid);
    if (!cont) return;
    cont.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action]");
      if (!btn) return;
      const action = btn.dataset.action;
      const vid = btn.dataset.visitId || "";
      if (action === "showTimeline") {
        renderVisitsTimeline(true);
      } else if (action === "openCompleteModal" && vid) {
        openCompleteModal(vid);
      } else if (action === "openRescheduleModal" && vid && typeof openRescheduleModal === "function") {
        openRescheduleModal(vid);
      } else if (action === "confirmDeleteVisit" && vid) {
        confirmDeleteVisit(vid);
      }
    });
  });

  setupRoleBasedView();
  populateAreaFilters();
  renderVisitsTimeline(false);
  setupModalTargetFilter();
  updateTargetOptions();
});

function setupRoleBasedView() {
  updateAdminGpsButton();

  const filterBar = document.getElementById("managerFilterBar");
  const filterLine = document.getElementById("filterLine");
  const lineContainer = document.getElementById("managerLineFilterContainer");
  const filterContainer = document.getElementById("managerRepFilterContainer");
  const filterRep = document.getElementById("filterRep");
  const planVisitBtn = document.getElementById("planVisitBtn");
  const addActualVisitBtn = document.getElementById("addActualVisitBtn");
  const titleSpan = document.getElementById("visitsPageTitle");
  if (titleSpan) {
    titleSpan.setAttribute("data-i18n", "tabDailyTimeline");
    titleSpan.textContent = "Daily Visits Timeline";
  }

  // Always initialize the Line Filter for all authenticated users
  populateVisitsLineFilter();

  if (isManager) {
    if (filterBar) filterBar.style.display = "flex";
    if (lineContainer) lineContainer.style.display = "flex";
    if (filterContainer) filterContainer.style.display = "flex";
    if (filterRep) {
      filterRep.style.display = "inline-block";
      const curLine = filterLine ? filterLine.value : "";
      populateManagerRepDropdown(curLine);
    }
    populateAreaFilters();
    const canLogVisits =
      currentUserRole === "admin" ||
      currentUserRole === "district_manager" ||
      currentUserRole === "line_manager" ||
      currentUserRole === "business_unit";
    if (planVisitBtn) planVisitBtn.style.display = canLogVisits ? "inline-flex" : "none";
    if (addActualVisitBtn) addActualVisitBtn.style.display = canLogVisits ? "inline-flex" : "none";
  } else {
    // Medical Rep view: Line filter is shown as single/fixed, team selector is hidden
    if (filterBar) filterBar.style.display = "flex";
    if (lineContainer) lineContainer.style.display = "flex";
    if (filterContainer) filterContainer.style.display = "none";
    if (filterRep) filterRep.style.display = "none";
    if (planVisitBtn) planVisitBtn.style.display = "inline-flex";
    if (addActualVisitBtn) addActualVisitBtn.style.display = "inline-flex";
    populateAreaFilters();
  }
}

/**
 * Populates the Product Line filter based on the current user's role and assigned lines.
 */
function populateVisitsLineFilter() {
  const filterLine = document.getElementById("filterLine");
  if (!filterLine) return;

  const isInitialized = filterLine.dataset.initialized === "true";
  const curVal = isInitialized ? filterLine.value : "";
  filterLine.dataset.initialized = "true";
  const isFullAdmin = currentUserRole === "admin" || currentUserRole === "hr";

  filterLine.replaceChildren();

  if (isFullAdmin) {
    const allLines = window.store && window.store.productLines
      ? window.store.productLines.getAll().filter((l) => (l.status || "Active") === "Active")
      : (window.MASTER_DATA && window.MASTER_DATA.productLines) || [];

    const optPrompt = document.createElement("option");
    optPrompt.value = "";
    optPrompt.textContent = "Select Product Line first...";
    filterLine.appendChild(optPrompt);

    const optAll = document.createElement("option");
    optAll.value = "all";
    optAll.textContent = "All Product Lines";
    filterLine.appendChild(optAll);

    allLines.forEach((l) => {
      const opt = document.createElement("option");
      opt.value = l.id;
      opt.textContent = l.name;
      filterLine.appendChild(opt);
    });
    filterLine.disabled = false;
  } else if (currentUser && currentUser.id) {
    const userLines = window.getUserLines ? window.getUserLines(currentUser.id) : [];

    if (userLines.length > 1) {
      const optPrompt = document.createElement("option");
      optPrompt.value = "";
      optPrompt.textContent = "Select Product Line first...";
      filterLine.appendChild(optPrompt);

      const optAll = document.createElement("option");
      optAll.value = "all";
      optAll.textContent = "All My Lines";
      filterLine.appendChild(optAll);

      userLines.forEach((l) => {
        const opt = document.createElement("option");
        opt.value = l.id;
        opt.textContent = l.name;
        filterLine.appendChild(opt);
      });
      filterLine.disabled = false;
    } else if (userLines.length === 1) {
      const l = userLines[0];
      const opt = document.createElement("option");
      opt.value = l.id;
      opt.textContent = l.name;
      filterLine.appendChild(opt);
      filterLine.value = l.id;
      filterLine.disabled = true;
    } else {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "No Line Assigned";
      filterLine.appendChild(opt);
      filterLine.disabled = true;
    }
  } else {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "No Line Assigned";
    filterLine.appendChild(opt);
    filterLine.disabled = true;
  }

  if (curVal && Array.from(filterLine.options).some((o) => o.value === curVal)) {
    filterLine.value = curVal;
  } else if (!filterLine.disabled) {
    filterLine.value = "";
  }
}

/**
 * Determines the manager ID (typically DM) responsible for an area (delegated to app.js).
 */
function getAreaManagerId(area, allUsers = []) {
  const fn = (typeof window !== "undefined" && window.__appGetAreaManagerId);
  return (typeof fn === "function") ? fn(area, allUsers) : null;
}


/**
 * Populates Team Filter (#filterRep) cascading strictly from the selected product line.
 */
function populateManagerRepDropdown(selectedLineId = "") {
  const filterRep = document.getElementById("filterRep");
  if (!filterRep) return;
  if (!currentUser || !currentUser.id) {
    filterRep.replaceChildren();
    filterRep.disabled = true;
    return;
  }

  if (!selectedLineId) {
    filterRep.innerHTML = `<option value="">Select Product Line first...</option>`;
    filterRep.value = "";
    filterRep.disabled = true;
    return;
  }
  filterRep.disabled = false;

  const allUsers = (window.store && window.store.users ? window.store.users.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];
  const scopedTeam = window.getScopedTeamForLine
    ? window.getScopedTeamForLine(selectedLineId, currentUser)
    : [currentUser];

  filterRep.replaceChildren();

  const isDM = currentUserRole === "district_manager" || currentUserRole === "dm";
  const isAdmin = currentUserRole === "admin" || currentUserRole === "hr";

  // Option: All Team in this line
  const optAll = document.createElement("option");
  optAll.value = "all";
  optAll.textContent = "All Team in Line";
  filterRep.appendChild(optAll);

  // Self Option
  if (isManager && !isAdmin && currentUserRole !== "general_manager") {
    const optSelf = document.createElement("option");
    optSelf.value = currentUser.id;
    optSelf.textContent = `${currentUser.name} (My Visits)`;
    filterRep.appendChild(optSelf);
  }

  // Vacant Areas for managers and admin
  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
  let vacantAreas = allAreas.filter((a) => !a.repId && _isVacantAreaAuthorized(a, currentUser, currentUserRole, allUsers));
  if (selectedLineId !== "all") {
    vacantAreas = vacantAreas.filter((a) => a.lineId === selectedLineId);
  }

  if (isDM) {
    // DM only supervises Medical Reps and their assigned vacant areas
    const reps = scopedTeam.filter(
      (u) => u.id !== currentUser.id && (window.isRepRole ? window.isRepRole(u) : (u.role === "medical_rep" || u.role === "rep"))
    );
    const myVacantAreas = vacantAreas.filter((a) => {
      if (typeof window.isAreaManagedByDm === "function") {
        return window.isAreaManagedByDm(a, currentUser.id, allUsers);
      }
      const mgrId = typeof getAreaManagerId === "function" ? getAreaManagerId(a, allUsers) : null;
      if (mgrId === currentUser.id || a.dmId === currentUser.id || a.districtManagerId === currentUser.id) return true;
      if (currentUser.areaIds && currentUser.areaIds.includes(a.id)) return true;
      if (currentUser.areaId && currentUser.areaId === a.id) return true;
      return false;
    });

    if (reps.length > 0 || myVacantAreas.length > 0) {
      const repGroup = document.createElement("optgroup");
      repGroup.label = "Team Reps & Vacant Areas";
      reps.forEach((rep) => {
        const opt = document.createElement("option");
        opt.value = rep.id;
        opt.className = "filter-opt-rep";
        opt.textContent = `🩺 ${rep.name} (${rep.employeeCode || rep.code || "Rep"})`;
        repGroup.appendChild(opt);
      });
      myVacantAreas.forEach((area) => {
        const opt = document.createElement("option");
        opt.value = `vacant:${area.id}`;
        opt.className = "filter-opt-vacant";
        const areaName = area.name;
        opt.textContent = `[Vacant] ${areaName}${area.code ? ' (' + area.code + ')' : ''}`;
        repGroup.appendChild(opt);
      });
      filterRep.appendChild(repGroup);
    }
  } else {
    // For LM, BU, Admin: Group DMs first, then Reps and Vacant Areas under each DM
    const normR = (u) => (window.normalizeRole ? window.normalizeRole(u && u.role) : String((u && u.role) || "").toLowerCase());
    const dms = scopedTeam.filter(
      (u) => u.id !== currentUser.id && normR(u) === "district_manager"
    );
    const reps = scopedTeam.filter(
      (u) => u.id !== currentUser.id && (window.isRepRole ? window.isRepRole(u) : normR(u) === "medical_rep")
    );

    if (dms.length > 0) {
      const dmGroup = document.createElement("optgroup");
      dmGroup.label = "District Managers (DMs)";
      dms.forEach((dm) => {
        const opt = document.createElement("option");
        opt.value = dm.id;
        opt.className = "filter-opt-dm";
        opt.textContent = dm.name || "DM";
        dmGroup.appendChild(opt);
      });
      filterRep.appendChild(dmGroup);
    }

    const assignedVacantIds = new Set();
    const MAX_VACANT_TEAM_OPTS = 50;
    const dmVacantMap = new Map();
    const useDmAreaIndex = selectedLineId !== "all";
    if (dms.length > 0 && useDmAreaIndex) {
      const dmIdSet = new Set(dms.map((d) => d.id));
      vacantAreas.forEach((a) => {
        let mgrId = a.dmId || a.districtManagerId || null;
        if (!mgrId && typeof getAreaManagerId === "function") mgrId = getAreaManagerId(a, allUsers);
        if (mgrId && dmIdSet.has(mgrId)) {
          assignedVacantIds.add(a.id);
          if (!dmVacantMap.has(mgrId)) dmVacantMap.set(mgrId, []);
          dmVacantMap.get(mgrId).push(a);
        }
      });
    }

    if (dms.length > 0) {
      dms.forEach((dm) => {
        const dmReps = reps.filter((r) => r.managerId === dm.id || r.dmId === dm.id);
        const dmVacantAreas = useDmAreaIndex ? (dmVacantMap.get(dm.id) || []) : [];

        if (dmReps.length > 0 || dmVacantAreas.length > 0) {
          const group = document.createElement("optgroup");
          group.label = `Team ${dm.name} (Reps)`;
          dmReps.forEach((rep) => {
            const opt = document.createElement("option");
            opt.value = rep.id;
            opt.className = "filter-opt-rep";
            opt.textContent = `🩺 ${rep.name || "Rep"}`;
            group.appendChild(opt);
          });
          dmVacantAreas.slice(0, MAX_VACANT_TEAM_OPTS).forEach((area) => {
            const opt = document.createElement("option");
            opt.value = `vacant:${area.id}`;
            opt.className = "filter-opt-vacant";
            const areaName = area.name;
            opt.textContent = `[Vacant] ${areaName}${area.code ? ' (' + area.code + ')' : ''}`;
            group.appendChild(opt);
          });
          filterRep.appendChild(group);
        }
      });

      // Reps or vacant areas without matching DM in this line
      const dmIdSet = new Set(dms.map((d) => d.id));
      const directOrOtherReps = reps.filter((r) => !dmIdSet.has(r.managerId) && !dmIdSet.has(r.dmId));
      const unassignedVacant = useDmAreaIndex ? vacantAreas.filter((a) => !assignedVacantIds.has(a.id)) : [];
      if (directOrOtherReps.length > 0 || unassignedVacant.length > 0) {
        const group = document.createElement("optgroup");
        group.label = "Other Reps & Vacant Areas";
        directOrOtherReps.forEach((rep) => {
          const opt = document.createElement("option");
          opt.value = rep.id;
          opt.className = "filter-opt-rep";
          opt.textContent = `🩺 ${rep.name} (${rep.employeeCode || "Rep"})`;
          group.appendChild(opt);
        });
        unassignedVacant.slice(0, MAX_VACANT_TEAM_OPTS).forEach((area) => {
          const opt = document.createElement("option");
          opt.value = `vacant:${area.id}`;
          opt.className = "filter-opt-vacant";
          const areaName = area.name;
          opt.textContent = `[Vacant] ${areaName}${area.code ? ' (' + area.code + ')' : ''}`;
          group.appendChild(opt);
        });
        if (unassignedVacant.length > MAX_VACANT_TEAM_OPTS) {
          const hint = document.createElement("option");
          hint.value = "";
          hint.disabled = true;
          hint.textContent = `(+${unassignedVacant.length - MAX_VACANT_TEAM_OPTS} more vacant — pick Area filter)`;
          group.appendChild(hint);
        }
        filterRep.appendChild(group);
      }
      if (!useDmAreaIndex && vacantAreas.length > 0) {
        const vacantHint = document.createElement("option");
        vacantHint.value = "";
        vacantHint.disabled = true;
        vacantHint.textContent = "Select a Product Line to view vacant areas";
        filterRep.appendChild(vacantHint);
      }
    } else {
      const repGroup = document.createElement("optgroup");
      repGroup.label = "Medical Representatives & Vacant Areas";
      reps.forEach((rep) => {
        const opt = document.createElement("option");
        opt.value = rep.id;
        opt.className = "filter-opt-rep";
        opt.textContent = `🩺 ${rep.name} (${rep.employeeCode || "Rep"})`;
        repGroup.appendChild(opt);
      });
      vacantAreas.forEach((area) => {
        const opt = document.createElement("option");
        opt.value = `vacant:${area.id}`;
        opt.className = "filter-opt-vacant";
        const areaName = area.name;
        opt.textContent = `[Vacant] ${areaName}${area.code ? ' (' + area.code + ')' : ''}`;
        repGroup.appendChild(opt);
      });
      filterRep.appendChild(repGroup);
    }
  }
}

window.onVisitsLineFilterChange = function (selectedLineId) {
  populateManagerRepDropdown(selectedLineId);
  populateAreaFilters();
  resetTimelineToPrompt();
};

window.onVisitsRepFilterChange = function (selectedRepId) {
  populateAreaFilters();
  resetTimelineToPrompt();
};

function getAvailableAreas() {
  const activeUser =
    (typeof checkAuth === "function" ? checkAuth() : null) ||
    (window.checkAuth && window.checkAuth()) ||
    currentUser ||
    {};
  const activeRole = window.normalizeRole
    ? window.normalizeRole(activeUser.role)
    : (activeUser.role || currentUserRole || "").toLowerCase();
  const isMgr =
    (window.isManagerRole
      ? window.isManagerRole(activeUser)
      : activeRole !== "medical_rep" && activeRole !== "rep") ||
    activeRole === "hr";

  const allAreas =
    (window.store && window.store.areas
      ? window.store.areas.getAll()
      : (window.MASTER_DATA && window.MASTER_DATA.areas)) || [];
  const allUsers =
    (window.store && window.store.users
      ? window.store.users.getAll()
      : null) ||
    (window.MASTER_DATA && window.MASTER_DATA.users) ||
    [];

  function getRepAssignedAreas(repId) {
    if (!repId) return [];
    const repUser = allUsers.find((u) => u.id === repId);
    let rAreas =
      window.store && window.store.areas
        ? window.store.areas.getByRep(repId)
        : [];
    if (!rAreas || rAreas.length === 0) {
      rAreas = allAreas.filter((a) => a.repId === repId);
    }
    if (repUser) {
      if (
        repUser.areaIds &&
        Array.isArray(repUser.areaIds) &&
        repUser.areaIds.length > 0
      ) {
        const byIds = allAreas.filter((a) => repUser.areaIds.includes(a.id));
        rAreas = [...rAreas, ...byIds];
      }
      if (repUser.areaId) {
        const byId = allAreas.find((a) => a.id === repUser.areaId);
        if (byId) rAreas.push(byId);
      }
      if (repUser.area) {
        const names = repUser.area
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);
        const byName = allAreas.filter((a) =>
          names.includes((a.name || "").trim().toLowerCase()),
        );
        rAreas = [...rAreas, ...byName];
      }
    }
    if (!rAreas || rAreas.length === 0) {
      const myDocs = (typeof getMockDoctors === "function" ? getMockDoctors() : []).filter(
        (d) => d.repId === repId,
      );
      const docAreaIds = [...new Set(myDocs.map((d) => d.areaId).filter(Boolean))];
      const docAreaNames = [
        ...new Set(myDocs.map((d) => (d.area || "").trim().toLowerCase()).filter(Boolean)),
      ];
      rAreas = allAreas.filter(
        (a) =>
          docAreaIds.includes(a.id) ||
          docAreaNames.includes((a.name || "").trim().toLowerCase()),
      );
    }
    const seen = new Set();
    return rAreas.filter((a) => {
      if (!a || !a.id || seen.has(a.id)) return false;
      seen.add(a.id);
      return true;
    });
  }

  if (!isMgr) {
    const repLineIds = _getUserEffectiveLineIds(activeUser);
    let repAreas = getRepAssignedAreas(activeUser.id);

    // STRICT ISOLATION: If the rep has NO assigned area or doctors, return empty array
    if (!repAreas || repAreas.length === 0) {
      return [];
    }

    // STRICT LINE ISOLATION: Scope strictly to the rep's assigned product line(s)
    if (repLineIds.length > 0) {
      repAreas = repAreas.filter((a) => !a.lineId || repLineIds.includes(a.lineId));
    }

    const filterLineVal = document.getElementById("filterLine")?.value || "all";
    if (filterLineVal !== "all") {
      repAreas = repAreas.filter((a) => !a.lineId || a.lineId === filterLineVal);
    }

    return repAreas;
  }

  let finalAreas = allAreas;
  const filterRepVal = document.getElementById("filterRep")?.value || "all";

  if (filterRepVal.startsWith("vacant:")) {
    const vAreaId = filterRepVal.split(":")[1];
    finalAreas = allAreas.filter((a) => a.id === vAreaId && _isVacantAreaAuthorized(a, activeUser, activeRole, allUsers));
  } else if (filterRepVal !== "all" && !filterRepVal.startsWith("all_")) {
    if (filterRepVal === activeUser.id) {
      let myDirectAreas = getRepAssignedAreas(activeUser.id);
      if (myDirectAreas.length === 0) {
        const teamSubs = allUsers.filter((u) => u.managerId === activeUser.id);
        teamSubs.forEach((sub) => {
          myDirectAreas.push(...getRepAssignedAreas(sub.id));
        });
      }
      finalAreas = myDirectAreas;
    } else {
      finalAreas = getRepAssignedAreas(filterRepVal);
    }
  } else {
    // All Team in Line view (or all_reps / all_dms / all_lms)
    if (activeRole === "admin" || activeRole === "hr") {
      finalAreas = allAreas;
    } else if (activeRole === "district_manager" || activeRole === "dm") {
      const myReps = allUsers.filter((u) => u.managerId === activeUser.id || u.dmId === activeUser.id);
      let dmAreas = [];
      myReps.forEach((r) => {
        dmAreas.push(...getRepAssignedAreas(r.id));
      });
      const directDmAreas = allAreas.filter(
        (a) =>
          a.repId === activeUser.id ||
          a.dmId === activeUser.id ||
          a.districtManagerId === activeUser.id ||
          (activeUser.areaIds && activeUser.areaIds.includes(a.id)) ||
          (activeUser.areaId && activeUser.areaId === a.id),
      );
      dmAreas.push(...directDmAreas);

      const vacantAreas = allAreas.filter((a) => !a.repId && _isVacantAreaAuthorized(a, activeUser, "district_manager", allUsers));
      dmAreas.push(...vacantAreas);
      finalAreas = dmAreas;
    } else if (activeRole === "line_manager" || activeRole === "lm") {
      const { dmIds: myDmIds, repIds: myRepIds } = _getLmTeamIds(activeUser.id, allUsers);
      const myDMs = allUsers.filter((u) => myDmIds.includes(u.id));
      const myReps = allUsers.filter((u) => myRepIds.includes(u.id));
      let lmAreas = [];
      [...myDMs, ...myReps].forEach((u) => {
        lmAreas.push(...getRepAssignedAreas(u.id));
      });
      const directLmAreas = allAreas.filter(
        (a) =>
          a.repId === activeUser.id ||
          (activeUser.areaIds && activeUser.areaIds.includes(a.id)) ||
          (activeUser.areaId && activeUser.areaId === a.id),
      );
      lmAreas.push(...directLmAreas);

      const vacantAreas = allAreas.filter((a) => !a.repId && _isVacantAreaAuthorized(a, activeUser, "line_manager", allUsers));
      lmAreas.push(...vacantAreas);
      finalAreas = lmAreas;
    } else if (activeRole === "business_unit" || activeRole === "bu" || activeRole === "general_manager" || activeRole === "gm") {
      const subordinates = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(activeUser.id) : [];
      let buAreas = [];
      subordinates.forEach((sub) => {
        buAreas.push(...getRepAssignedAreas(sub.id));
      });
      const vacantAreas = allAreas.filter((a) => !a.repId && _isVacantAreaAuthorized(a, activeUser, activeRole === "general_manager" || activeRole === "gm" ? "general_manager" : "business_unit", allUsers));
      buAreas.push(...vacantAreas);
      finalAreas = buAreas;
    } else if (activeRole === "product_manager" || activeRole === "pm") {
      const pmLineIds = _getUserEffectiveLineIds(activeUser);
      finalAreas = pmLineIds.length > 0
        ? allAreas.filter((a) => a.lineId && pmLineIds.includes(a.lineId))
        : [];
    } else {
      finalAreas = [];
    }
  }

  // Filter by selected Line in the Line Filter dropdown
  const filterLineVal = document.getElementById("filterLine")?.value || "all";
  if (filterLineVal !== "all") {
    finalAreas = finalAreas.filter((a) => !a.lineId || a.lineId === filterLineVal);
  }

  // Deduplicate by area ID
  const seenAreaIds = new Set();
  return finalAreas.filter((a) => {
    if (!a || !a.id || seenAreaIds.has(a.id)) return false;
    seenAreaIds.add(a.id);
    return true;
  });
}

const MAX_AREA_OPTIONS = 100;
let _timelineAreaSource = [];

function renderTimelineAreaOptions(filterEl, uniqueAreas, curVal, searchQuery) {
  const useRichOptions = uniqueAreas.length <= 200;
  const triggerHead = `<button type="button"><selectedcontent></selectedcontent></button>`;
  if (uniqueAreas.length === 0) {
    filterEl.innerHTML = `<button type="button"><span class="area-opt-name">No Assigned Areas</span></button><option value="" selected><span class="area-opt-name">No Assigned Areas</span></option>`;
    return;
  }
  const q = String(searchQuery || "").trim().toLowerCase();
  let matched = uniqueAreas;
  if (!useRichOptions && q) {
    matched = uniqueAreas.filter((a) => {
      const n = String(a.name || "").toLowerCase();
      const c = String(a.code || "").toLowerCase();
      return n.includes(q) || c.includes(q);
    });
  }
  const capped = !useRichOptions && matched.length > MAX_AREA_OPTIONS ? matched.slice(0, MAX_AREA_OPTIONS) : matched;
  // Keep currently selected area visible even if outside the first 100
  if (!useRichOptions && curVal && curVal !== "all" && !capped.some((a) => a.id === curVal || a.name === curVal)) {
    const selectedObj = uniqueAreas.find((a) => a.id === curVal || a.name === curVal);
    if (selectedObj) capped.unshift(selectedObj);
  }
  const parts = [useRichOptions
    ? `${triggerHead}<option value="all"><span class="area-opt-name">All Areas</span></option>`
    : `<option value="all">All Areas</option>`];
  for (let i = 0; i < capped.length; i++) {
    const a = capped[i];
    const isSelected = (curVal === a.id || curVal === a.name) ? " selected" : "";
    const escapedId = window.escapeHtml(a.id);
    const escapedName = window.escapeHtml(a.name);
    const codeTag = a.code ? ` (${window.escapeHtml(a.code)})` : "";
    if (useRichOptions) {
      const labelHtml = `<span class="area-opt-name">${escapedName}${codeTag}</span>`;
      const vacantHtml = !a.repId
        ? `<span class="area-opt-spacer" aria-hidden="true"> </span><span class="area-opt-vacant">Vacant</span>`
        : "";
      parts.push(`<option value="${escapedId}" data-name="${escapedName}"${isSelected}>${labelHtml}${vacantHtml}</option>`);
    } else {
      const vacantTag = !a.repId ? " - Vacant" : "";
      parts.push(`<option value="${escapedId}" data-name="${escapedName}"${isSelected}>${escapedName}${codeTag}${vacantTag}</option>`);
    }
  }
  if (!useRichOptions && matched.length > MAX_AREA_OPTIONS) {
    parts.push(`<option value="" disabled>Showing ${MAX_AREA_OPTIONS} of ${matched.length} — type to filter</option>`);
  }
  filterEl.innerHTML = parts.join("");
}

function populateAreaFilters(includeBulk = false) {
  const areas = getAvailableAreas();

  // Deduplicate by normalized area name + brick code so bricks sharing a CRM name stay distinct
  const seenKeys = new Set();
  const uniqueAreas = [];
  areas.forEach((a) => {
    const nameKey = (a.name || "").trim().toLowerCase();
    const codeKey = (a.code || "").trim().toLowerCase();
    const key = `${nameKey}::${codeKey}`;
    if (nameKey && !seenKeys.has(key)) {
      seenKeys.add(key);
      uniqueAreas.push(a);
    }
  });
  _timelineAreaSource = uniqueAreas;

  const useRichOptions = uniqueAreas.length <= 200;
  const searchEl = document.getElementById("timelineAreaSearch");
  const bulkSearchEl = document.getElementById("bulkAreaSearch");
  const bindAreaSearch = (inputEl, selectId) => {
    if (!inputEl) return;
    if (!useRichOptions) {
      inputEl.style.display = "block";
      inputEl.placeholder = `Search ${uniqueAreas.length.toLocaleString()} areas...`;
      if (!inputEl.dataset.boundAreaSearch) {
        inputEl.dataset.boundAreaSearch = "true";
        inputEl.addEventListener("input", () => {
          const el = document.getElementById(selectId);
          if (!el) return;
          const prev = el.value || "all";
          renderTimelineAreaOptions(el, _timelineAreaSource, prev, inputEl.value);
          el.value = prev;
        });
      }
    } else {
      inputEl.style.display = "none";
      inputEl.value = "";
    }
  };
  bindAreaSearch(searchEl, "timelineAreaFilter");
  if (includeBulk) bindAreaSearch(bulkSearchEl, "bulkAreaFilter");

  const filterLineEl = document.getElementById("filterLine");
  const timelineLineLocked = Boolean(filterLineEl && !filterLineEl.disabled && !filterLineEl.value);
  const bulkModal = document.getElementById("bulkPlanModal");
  const bulkOpen = Boolean(includeBulk || (bulkModal && (bulkModal.classList.contains("show") || bulkModal.style.display === "block" || bulkModal.style.display === "flex")));
  const targets = [document.getElementById("timelineAreaFilter")];
  if (bulkOpen) targets.push(document.getElementById("bulkAreaFilter"));

  targets.forEach((filterEl) => {
    if (!filterEl) return;
    filterEl.classList.toggle("area-brick-select", useRichOptions);
    if (filterEl.id === "timelineAreaFilter" && timelineLineLocked) {
      filterEl.innerHTML = `<button type="button"><span class="area-opt-name">Select Product Line first...</span></button><option value="" selected><span class="area-opt-name">Select Product Line first...</span></option>`;
      filterEl.value = "";
      filterEl.disabled = true;
      return;
    }
    const curVal = filterEl.value || "all";
    const activeSearchEl = filterEl.id === "bulkAreaFilter" ? bulkSearchEl : searchEl;
    const q = (activeSearchEl && !useRichOptions) ? activeSearchEl.value : "";
    renderTimelineAreaOptions(filterEl, uniqueAreas, curVal, q);
    if (uniqueAreas.length === 0) {
      filterEl.disabled = true;
      filterEl.value = "";
    } else {
      filterEl.disabled = false;
      if (curVal && curVal !== "all" && !uniqueAreas.some((a) => a.id === curVal || a.name === curVal)) {
        filterEl.value = "all";
      } else if (curVal) {
        filterEl.value = curVal;
      }
    }
  });
}

window.populateAreaFilters = populateAreaFilters;
window.getAvailableAreas = getAvailableAreas;

function getScopedVisits() {
  if (!currentUser || !currentUser.id) return [];
  let list = getLiveVisits();
  const allUsers = (window.store && window.store.users ? window.store.users.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];
  const normRoleFn = (u) => (window.normalizeRole ? window.normalizeRole(u && u.role) : String((u && u.role) || "").toLowerCase());
  const isRepUser = window.isRepRole ? window.isRepRole(currentUser) : currentUserRole === "medical_rep";
  const hasComp = (v, uid) => v.doubleWithUserId === uid || (Array.isArray(v.doubleWithUserIds) && v.doubleWithUserIds.includes(uid));
  const hasAnyComp = (v, idArr) => idArr.includes(v.doubleWithUserId) || (Array.isArray(v.doubleWithUserIds) && v.doubleWithUserIds.some((cid) => idArr.includes(cid)));

  if (!isManager || isRepUser) {
    list = list.filter(
      (v) => v.repId === currentUser.id || hasComp(v, currentUser.id),
    );
  } else if (document.getElementById("filterRep")?.value?.startsWith("vacant:")) {
    const vAreaId = document.getElementById("filterRep").value.split(":")[1];
    const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
    const vArea = allAreas.find((a) => a.id === vAreaId);
    if (!vArea || !_isVacantAreaAuthorized(vArea, currentUser, currentUserRole, allUsers)) {
      list = [];
    } else {
      const vNameLower = vArea && vArea.name ? vArea.name.toLowerCase().trim() : null;
      list = list.filter((v) => {
        if (v.areaId) return v.areaId === vAreaId;
        if (vNameLower && v.area && v.area.toLowerCase().trim() === vNameLower) {
          if (vArea && vArea.lineId && v.lineId) return v.lineId === vArea.lineId;
          return true;
        }
        return false;
      });
    }
  } else if (currentUserRole === "admin" || currentUserRole === "hr") {
    const selectedRepFilter =
      document.getElementById("filterRep")?.value || "all";
    if (selectedRepFilter === "all") {
      // Keep all
    } else if (selectedRepFilter === "all_lms") {
      const lmIds = allUsers
        .filter((u) => normRoleFn(u) === "line_manager")
        .map((u) => u.id);
      list = list.filter(
        (v) => lmIds.includes(v.repId) || hasAnyComp(v, lmIds),
      );
    } else if (selectedRepFilter === "all_dms") {
      const dmIds = allUsers
        .filter((u) => normRoleFn(u) === "district_manager")
        .map((u) => u.id);
      list = list.filter(
        (v) => dmIds.includes(v.repId) || hasAnyComp(v, dmIds),
      );
    } else if (selectedRepFilter === "all_reps") {
      const repIds = allUsers
        .filter((u) => window.isRepRole ? window.isRepRole(u) : normRoleFn(u) === "medical_rep")
        .map((u) => u.id);
      list = list.filter((v) => repIds.includes(v.repId));
    } else {
      list = list.filter(
        (v) =>
          v.repId === selectedRepFilter ||
          hasComp(v, selectedRepFilter),
      );
    }
  } else if (currentUserRole === "business_unit" || currentUserRole === "general_manager") {
    const myDownstream = window.getAllSubordinates
      ? window.getAllSubordinates(currentUser.id)
      : [];
    const lmIds = myDownstream
      .filter((u) => normRoleFn(u) === "line_manager")
      .map((u) => u.id);
    const dmIds = myDownstream
      .filter((u) => normRoleFn(u) === "district_manager")
      .map((u) => u.id);
    const repIds = myDownstream
      .filter((u) => window.isRepRole ? window.isRepRole(u) : normRoleFn(u) === "medical_rep")
      .map((u) => u.id);
    const allAllowedSubordinateIds = Array.from(new Set([currentUser.id, ...lmIds, ...dmIds, ...repIds, ...myDownstream.map((u) => u.id)]));

    const selectedRepFilter =
      document.getElementById("filterRep")?.value || "all";

    if (selectedRepFilter === "all") {
      list = list.filter(
        (v) =>
          allAllowedSubordinateIds.includes(v.repId) ||
          hasAnyComp(v, allAllowedSubordinateIds),
      );
    } else if (selectedRepFilter === "all_lms") {
      list = list.filter(
        (v) => lmIds.includes(v.repId) || hasAnyComp(v, lmIds),
      );
    } else if (selectedRepFilter === "all_dms") {
      list = list.filter(
        (v) => dmIds.includes(v.repId) || hasAnyComp(v, dmIds),
      );
    } else if (selectedRepFilter === "all_reps") {
      list = list.filter((v) => repIds.includes(v.repId));
    } else if (allAllowedSubordinateIds.includes(selectedRepFilter)) {
      list = list.filter(
        (v) =>
          (v.repId === selectedRepFilter || hasComp(v, selectedRepFilter)) &&
          (allAllowedSubordinateIds.includes(v.repId) || hasAnyComp(v, allAllowedSubordinateIds)),
      );
    } else {
      list = [];
    }
  } else if (currentUserRole === "line_manager") {
    const { dmIds, repIds, allIds: allowedLmFilter } = _getLmTeamIds(currentUser.id, allUsers);

    const selectedFilter = document.getElementById("filterRep")?.value || "all";

    if (selectedFilter === "all") {
      list = list.filter(
        (v) =>
          allowedLmFilter.includes(v.repId) ||
          hasAnyComp(v, allowedLmFilter),
      );
    } else if (selectedFilter === "all_dms") {
      list = list.filter(
        (v) => dmIds.includes(v.repId) || hasAnyComp(v, dmIds),
      );
    } else if (selectedFilter === "all_reps") {
      list = list.filter((v) => repIds.includes(v.repId));
    } else if (allowedLmFilter.includes(selectedFilter)) {
      list = list.filter(
        (v) => v.repId === selectedFilter || hasComp(v, selectedFilter),
      );
    } else {
      list = [];
    }
  } else if (currentUserRole === "product_manager") {
    const pmLineIds = _getUserEffectiveLineIds(currentUser);
    if (pmLineIds.length === 0) {
      list = [];
    } else {
      const lineUsers = allUsers.filter((u) => {
        const uLineIds = _getUserEffectiveLineIds(u);
        return uLineIds.some((lid) => pmLineIds.includes(lid));
      });
      const lineUserIds = Array.from(new Set([...lineUsers.map((u) => u.id), currentUser.id]));

      const selectedRepFilter = document.getElementById("filterRep")?.value || "all";
      if (selectedRepFilter === "all") {
        list = list.filter(
          (v) => (lineUserIds.includes(v.repId) || hasAnyComp(v, lineUserIds)) &&
                 (!v.lineId || pmLineIds.includes(v.lineId)),
        );
      } else if (lineUserIds.includes(selectedRepFilter)) {
        list = list.filter(
          (v) => (v.repId === selectedRepFilter || hasComp(v, selectedRepFilter)) &&
                 (!v.lineId || pmLineIds.includes(v.lineId)),
        );
      } else {
        list = [];
      }
    }
  } else if (currentUserRole === "district_manager") {
    const myRepsIds = getReportingReps().map((r) => r.id);
    const allowedDmFilter = [...myRepsIds, currentUser.id];
    const selectedRepFilter =
      document.getElementById("filterRep")?.value || "all";

    if (selectedRepFilter === "all") {
      list = list.filter(
        (v) =>
          myRepsIds.includes(v.repId) ||
          v.repId === currentUser.id ||
          hasComp(v, currentUser.id),
      );
    } else if (selectedRepFilter === currentUser.id) {
      list = list.filter(
        (v) =>
          v.repId === currentUser.id || hasComp(v, currentUser.id),
      );
    } else if (allowedDmFilter.includes(selectedRepFilter)) {
      list = list.filter(
        (v) =>
          v.repId === selectedRepFilter ||
          hasComp(v, selectedRepFilter),
      );
    } else {
      list = [];
    }
  } else {
    // Unknown role: Fail-Closed
    list = [];
  }

  // Filter visits strictly by the selected Product Line if specific line is selected
  const filterLineVal = document.getElementById("filterLine")?.value || "all";
  if (filterLineVal !== "all") {
    const scopedUserIds = window.getScopedTeamForLine
      ? window.getScopedTeamForLine(filterLineVal, currentUser).map((u) => u.id)
      : [];
    const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
    const allDocs = getMockDoctors();
    const allHosps = getMockHospitals();
    const allPharms = getMockPharmacies();

    list = list.filter((v) => {
      if (v.lineId) {
        return v.lineId === filterLineVal;
      }
      const target = allDocs.find((d) => d.id === v.doctorId) || allHosps.find((h) => h.id === v.doctorId) || allPharms.find((p) => p.id === v.doctorId);
      if (target && typeof doctorMatchesLine === "function") {
        return doctorMatchesLine(target, filterLineVal, allAreas);
      }
      if (v.areaId) {
        const a = allAreas.find((x) => x.id === v.areaId);
        if (a && a.lineId) return a.lineId === filterLineVal;
      }
      return !!(v.repId && scopedUserIds.includes(v.repId));
    });
  }

  return list.filter((v) => {
    const st = String(v.status || "").toLowerCase();
    if (st === "cancelled" || st === "canceled") return false;
    return st === "completed" || !isPlannedVisitExpired(v.date);
  });
}

// ============================================================================
// Section 6: Bulk Multi-Doctor Planning Engine (Delegated to js/visits-bulk-planner.js)
// ============================================================================
// The bulk multi-doctor planning modal engine is now modularized in js/visits-bulk-planner.js.
// All global handlers (openBulkPlanModal, closeBulkPlanModal, etc.) are bound on window.

function _callFormatVisitDateTime(dateStr, timeStr, lang) {
  const appFn = (typeof window !== "undefined" && typeof window.formatVisitDateTime === "function" && window.formatVisitDateTime !== _callFormatVisitDateTime)
    ? window.formatVisitDateTime
    : null;
  if (appFn) {
    return appFn(dateStr, timeStr, lang);
  }
  const d = dateStr ? new Date(String(dateStr).slice(0, 10) + "T00:00:00") : null;
  const dayNamesEn = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const dayNamesAr = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
  const dayName = d && !isNaN(d.getTime()) ? ((lang === "ar" ? dayNamesAr : dayNamesEn)[d.getDay()] || "") : "";
  return { dayName, date: dateStr || "", time: timeStr || "10:00", displayWithDay: dateStr || "", dayAndTime: timeStr || "" };
}

function updateVisitModalDayDisplay() {
  const dateInput = document.getElementById("visitDate");
  const displayEl = document.getElementById("visitModalDayName");
  if (!dateInput || !displayEl) return;
  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const dt = _callFormatVisitDateTime(dateInput.value, null, lang);
  displayEl.textContent = dt.dayName ? dt.dayName : "";
}

window.updateVisitModalDayDisplay = updateVisitModalDayDisplay;

// ============================================================================
// Section 7: Visit Deletion & Role-Based Authorization
// ============================================================================
function isSameDayVisit(v) {
  if (!v) return false;

  const now = (window.getSystemDate && window.getSystemDate()) || new Date();
  const realToday = _getLocalDateStr(now);
  const currentSysDate =
    (typeof window.getSystemTodayStr === "function" && window.getSystemTodayStr()) ||
    (getTodayStr() || realToday);

  let visitEntryDate = v.entryDate || "";
  if (!visitEntryDate && v.createdAt) {
    visitEntryDate = v.createdAt.slice(0, 10);
  }
  if (!visitEntryDate) {
    visitEntryDate = v.date || "";
  }

  return visitEntryDate === currentSysDate || visitEntryDate === realToday;
}

window.isSameDayVisit = isSameDayVisit;

function isPlanApproved(v) {
  if (!v) return false;
  if (v.approvedBy || v.approvedAt) return true;
  if (
    (v.source === "plan" || v.source === "planned") &&
    (v.status === "planned" || v.status === "completed")
  ) {
    return true;
  }
  return false;
}

function canDeleteVisit(v) {
  if (!v || !currentUser || !currentUser.id) return false;

  if (currentUserRole === "admin") return true;

  const targetRepId = v.repId;
  if (!targetRepId) return false;

  if (targetRepId !== currentUser.id) {
    return false;
  }

  if (isPlanApproved(v)) {
    return false;
  }

  return isSameDayVisit(v);
}

window.canDeleteVisit = canDeleteVisit;

function confirmDeleteVisit(visitId) {
  if (typeof executeDeleteVisit === "function") {
    executeDeleteVisit(visitId);
  } else if (window.visitsApp && typeof window.visitsApp.confirmDeleteVisit === "function") {
    window.visitsApp.confirmDeleteVisit(visitId);
  }
}

// ============================================================================
// Section 8: Standard Rendering & Single Visit Execution
// ============================================================================
function renderVisits(triggeredByShow = false) {
  if (!triggeredByShow && !hasLoadedTimelineOnce) {
    renderVisitsTimeline(false);
    return;
  }
  renderVisitsTimeline(triggeredByShow);
}

function renderVisitsTimeline(triggeredByShow = false) {
  const container = document.getElementById("timelineEventsContainer");
  const summaryBar = document.getElementById("timelineSummaryBar");
  if (!container) return;

  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const trans = visitTranslations[lang] || visitTranslations.en;

  const datePicker = document.getElementById("timelineDatePicker");
  if (datePicker && !datePicker.value) {
    datePicker.value = getTodayStr();
  }
  const selectedDate = (datePicker && datePicker.value) ? datePicker.value : getTodayStr();

  if (!triggeredByShow && !hasLoadedTimelineOnce) {
    if (summaryBar) summaryBar.innerHTML = "";
    const promptHtml = `
      <div class="timeline-prompt-card">
        <div class="timeline-prompt-card-icon"><svg viewBox="0 0 24 24" width="36" height="36" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg></div>
        <h4 class="timeline-prompt-title" data-i18n="promptSelectDateAndShow">
          ${trans.promptSelectDateAndShow || 'Select a date and click "Show" to view visits'}
        </h4>
        <p class="timeline-prompt-sub" data-i18n="promptSelectDateSub">
          ${trans.promptSelectDateSub || "Choose your desired date and filters above, then click the Show button to load the daily visits timeline."}
        </p>
        <button type="button" class="btn btn-primary timeline-show-btn" data-action="showTimeline">
          <svg class="btn-svg-icon" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg> <span data-i18n="btnShow">${trans.btnShow || "Show"}</span>
        </button>
      </div>
    `;
    container.innerHTML = promptHtml;
    const pContainer = document.getElementById("timelinePharmacyEventsContainer");
    if (pContainer) {
      pContainer.innerHTML = promptHtml;
    }
    hasLoadedTimelineOnce = false;
    window.hasLoadedTimelineOnce = false;
    return;
  }

  if (triggeredByShow) {
    const fl = document.getElementById("filterLine");
    if (fl && !fl.disabled && !fl.value) {
      if (typeof showToast === "function") {
        showToast("Please select a Product Line first.", "warning");
      }
      fl.focus();
      return;
    }
  }

  hasLoadedTimelineOnce = true;
  window.hasLoadedTimelineOnce = true;
  container.replaceChildren();

  const showBtn = document.getElementById("btnShowVisits");
  if (showBtn) {
    showBtn.classList.add("active");
    setTimeout(() => showBtn.classList.remove("active"), 200);
  }

  const selectedRepFilter =
    document.getElementById("filterRep")?.value || "all";
  const selectedAreaFilter =
    document.getElementById("timelineAreaFilter")?.value || "all";
  const selectedPeriodFilter =
    document.getElementById("timelinePeriodFilter")?.value || "all";
  const selectedStatusFilter =
    document.getElementById("timelineStatusFilter")?.value || "all";

  const allUsers = (window.MASTER_DATA && window.MASTER_DATA.users) || [];
  const allDocs = getMockDoctors();
  const allHosps = getMockHospitals();
  const allPharms = getMockPharmacies();
  const allAreas =
    (window.store && window.store.areas
      ? window.store.areas.getAll()
      : (window.MASTER_DATA && window.MASTER_DATA.areas)) || [];

  const selectedAreaObj = allAreas.find(
    (a) => a.id === selectedAreaFilter || a.name === selectedAreaFilter,
  );
  const selectedAreaName = selectedAreaObj
    ? selectedAreaObj.name.toLowerCase().trim()
    : selectedAreaFilter.toLowerCase().trim();
  const selectedAreaCode = selectedAreaObj && selectedAreaObj.code
    ? selectedAreaObj.code.toLowerCase().trim()
    : "";
  const matchingAreaIds = new Set(
    selectedAreaCode
      ? allAreas
          .filter((a) => (a.code || "").toLowerCase().trim() === selectedAreaCode)
          .map((a) => a.id)
      : [selectedAreaFilter],
  );
  matchingAreaIds.add(selectedAreaFilter);
  const areaCodeById = new Map(
    allAreas.map((a) => [a.id, (a.code || "").toLowerCase().trim()]),
  );

  function visitMatchesArea(v) {
    if (selectedAreaFilter === "all") return true;
    if (v.areaId && matchingAreaIds.has(v.areaId)) return true;
    // Do not fall back to name/address if the visit explicitly belongs to a different brick code
    const visitCode = v.areaId ? areaCodeById.get(v.areaId) : "";
    if (selectedAreaCode && visitCode && visitCode !== selectedAreaCode) return false;

    const target =
      allDocs.find((d) => d.id === v.doctorId || d.name === v.doctorName) ||
      allHosps.find((h) => h.id === v.doctorId || h.name === v.doctorName) ||
      allPharms.find((p) => p.id === v.doctorId || p.name === v.doctorName);

    if (target) {
      if (target.areaId && matchingAreaIds.has(target.areaId)) return true;
      const targetCode = target.areaId ? areaCodeById.get(target.areaId) : "";
      if (selectedAreaCode && targetCode && targetCode !== selectedAreaCode) return false;
      if (target.area && target.area.toLowerCase().trim() === selectedAreaName) return true;
      if (selectedAreaName) {
        const addr = (target.clinicAddress || target.address || "").toLowerCase();
        if (addr.includes(selectedAreaName)) return true;
      }
    }
    return !!(v.area && v.area.toLowerCase().trim() === selectedAreaName);
  }

  function visitMatchesPeriod(v) {
    if (selectedPeriodFilter === "all") return true;
    const isPharm =
      v.targetType === "pharmacy" ||
      (v.period || "").toLowerCase() === "pharmacy" ||
      (v.doctorId && String(v.doctorId).startsWith("pharm"));
    if (selectedPeriodFilter === "pharmacy") return isPharm;
    if (isPharm) return false;
    const p = (v.period || "pm").toLowerCase();
    return p === selectedPeriodFilter.toLowerCase();
  }

  function visitMatchesStatus(v) {
    if (selectedStatusFilter === "all") return true;
    const isAct =
      v.source === "actual" || v.isActual || v.status === "completed";
    if (selectedStatusFilter === "actual") return isAct;
    if (selectedStatusFilter === "plan") return !isAct && v.status !== "completed";
    return true;
  }

  let scopedVisits = getScopedVisits().filter((v) => v.date === selectedDate);
  scopedVisits = scopedVisits.filter(
    (v) => visitMatchesArea(v) && visitMatchesPeriod(v) && visitMatchesStatus(v),
  );

  const activityEvents = [];
  const shouldIncludeActivities =
    selectedAreaFilter === "all" &&
    selectedStatusFilter !== "plan" &&
    selectedPeriodFilter !== "pharmacy";

  if (shouldIncludeActivities) {
    let targetActUserIds = [];
    const normRoleFn = (u) => (window.normalizeRole ? window.normalizeRole(u && u.role) : String((u && u.role) || "").toLowerCase());
    const isRepUser = currentUser && currentUser.id && (window.isRepRole ? window.isRepRole(currentUser) : currentUserRole === "medical_rep");

    if (!currentUser || !currentUser.id) {
      targetActUserIds = [];
    } else if (!isManager || isRepUser) {
      targetActUserIds = [currentUser.id];
    } else {
      // Build authorized team ID set based on role (Fail-Closed)
      let allowedActSet = new Set();
      if (currentUserRole === "admin" || currentUserRole === "hr") {
        allowedActSet = new Set(allUsers.map((u) => u.id));
        allowedActSet.add(currentUser.id);
      } else if (currentUserRole === "business_unit" || currentUserRole === "general_manager") {
        const downstream = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(currentUser.id) : [];
        allowedActSet = new Set([currentUser.id, ...downstream.map((u) => u.id)]);
      } else if (currentUserRole === "line_manager") {
        const { allIds } = _getLmTeamIds(currentUser.id, allUsers);
        allowedActSet = new Set(allIds);
      } else if (currentUserRole === "district_manager") {
        const dmReps = allUsers.filter((u) => u.managerId === currentUser.id || u.dmId === currentUser.id).map((u) => u.id);
        allowedActSet = new Set([currentUser.id, ...dmReps]);
      } else if (currentUserRole === "product_manager") {
        const pmLineIds = _getUserEffectiveLineIds(currentUser);
        if (pmLineIds.length > 0) {
          allUsers.forEach((u) => {
            if (_getUserEffectiveLineIds(u).some((lid) => pmLineIds.includes(lid))) {
              allowedActSet.add(u.id);
            }
          });
          allowedActSet.add(currentUser.id);
        }
      }

      if (selectedRepFilter && selectedRepFilter.startsWith("vacant:")) {
        targetActUserIds = [];
      } else if (selectedRepFilter === "all_lms") {
        targetActUserIds = allUsers
          .filter((u) => allowedActSet.has(u.id) && normRoleFn(u) === "line_manager")
          .map((u) => u.id);
      } else if (selectedRepFilter === "all_dms") {
        targetActUserIds = allUsers
          .filter((u) => allowedActSet.has(u.id) && normRoleFn(u) === "district_manager")
          .map((u) => u.id);
      } else if (selectedRepFilter === "all_reps") {
        targetActUserIds = allUsers
          .filter((u) => allowedActSet.has(u.id) && (window.isRepRole ? window.isRepRole(u) : normRoleFn(u) === "medical_rep"))
          .map((u) => u.id);
      } else if (selectedRepFilter && selectedRepFilter !== "all") {
        targetActUserIds = allowedActSet.has(selectedRepFilter) ? [selectedRepFilter] : [];
      } else {
        targetActUserIds = Array.from(allowedActSet);
      }

      const filterLineVal = document.getElementById("filterLine")?.value || "all";
      if (filterLineVal && filterLineVal !== "all") {
        targetActUserIds = targetActUserIds.filter((uid) => _getUserEffectiveLineIds(uid).includes(filterLineVal));
      }
    }

    targetActUserIds.forEach((uId) => {
      let userActs = {};
      try {
        if (window.store && window.store.activities && typeof window.store.activities.getAllForUser === "function") {
          userActs = window.store.activities.getAllForUser(uId) || {};
        } else {
          const raw = localStorage.getItem(`pharma_activities_data_${uId}`);
          if (raw) userActs = JSON.parse(raw);
        }
      } catch (e) {}

      const dayActs = userActs[selectedDate] || {};
      const uObj = allUsers.find((u) => u.id === uId) || { id: uId, name: uId };

      const amAct = dayActs.AM || dayActs.am;
      const amActStatus = amAct && amAct.status ? String(amAct.status).toLowerCase() : "";
      if ((selectedPeriodFilter === "all" || selectedPeriodFilter === "am") && amAct && amAct.type && amActStatus !== "rejected" && amActStatus !== "cancelled") {
        activityEvents.push({
          id: `act_${uId}_${selectedDate}_am`,
          doctorName: `${amAct.type} (AM Activity)`,
          activityType: amAct.type,
          class: "Activity",
          specialty: amAct.notes || "Routine Activity",
          type: "activity",
          date: selectedDate,
          time: "09:00",
          period: "AM",
          repId: uId,
          repName: uObj.name || uId,
          isActual: true,
          source: "actual",
          status: "completed",
        });
      }

      const pmAct = dayActs.PM || dayActs.pm;
      const pmActStatus = pmAct && pmAct.status ? String(pmAct.status).toLowerCase() : "";
      if ((selectedPeriodFilter === "all" || selectedPeriodFilter === "pm") && pmAct && pmAct.type && pmActStatus !== "rejected" && pmActStatus !== "cancelled") {
        activityEvents.push({
          id: `act_${uId}_${selectedDate}_pm`,
          doctorName: `${pmAct.type} (PM Activity)`,
          activityType: pmAct.type,
          class: "Activity",
          specialty: pmAct.notes || "Routine Activity",
          type: "activity",
          date: selectedDate,
          time: "14:00",
          period: "PM",
          repId: uId,
          repName: uObj.name || uId,
          isActual: true,
          source: "actual",
          status: "completed",
        });
      }
    });
  }

  const combined = [...scopedVisits, ...activityEvents];
  const totalItems = combined.length;
  const actualCount = combined.filter(
    (v) => v.source === "actual" || v.isActual || v.status === "completed",
  ).length;
  const plannedCount = combined.filter(
    (v) => (v.source === "plan" || v.source === "planned") && !v.isActual,
  ).length;
  const jointCount = combined.filter(
    (v) => v.visitType === "double" || v.doubleWithUserId === currentUser.id,
  ).length;

  if (summaryBar) {
    const isMgr = Boolean(isManager);
    summaryBar.className = `timeline-summary-bar ${isMgr ? "is-manager" : "is-rep"}`;
    const cleanLabel = (s) => (s ? String(s).replace(/:$/, "").trim() : "");
    summaryBar.innerHTML = `
      <div class="timeline-stat-chip">
        <strong class="stat-value stat-value-primary">${totalItems}</strong>
        <span class="stat-label">${cleanLabel(trans.totalEventsToday)}</span>
      </div>
      <div class="timeline-stat-chip">
        <strong class="stat-value stat-value-actual">${actualCount}</strong>
        <span class="stat-label">
          <span class="legend-dot actual legend-dot-sm"></span>
          ${cleanLabel(trans.actualActivities)}
        </span>
      </div>
      <div class="timeline-stat-chip">
        <strong class="stat-value stat-value-planned">${plannedCount}</strong>
        <span class="stat-label">
          <span class="legend-dot planned legend-dot-sm"></span>
          ${cleanLabel(trans.fromPlanStat)}
        </span>
      </div>
      ${
        isMgr
          ? `
      <div class="timeline-stat-chip">
        <strong class="stat-value stat-value-joint">${jointCount}</strong>
        <span class="stat-label">
          <span class="legend-dot joint legend-dot-sm"></span>
          ${cleanLabel(trans.jointVisitsCount)}
        </span>
      </div>`
          : ""
      }
    `;
  }

  if (combined.length === 0) {
    const emptyDayHtml = `
      <div class="timeline-empty-card timeline-empty-card-wrapper">
        <span class="timeline-empty-icon"><svg class="header-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></span>
        <h4 class="timeline-target-title timeline-empty-title">${trans.noTimelineEvents}</h4>
      </div>
    `;
    container.innerHTML = emptyDayHtml;
    const pContEmpty = document.getElementById("timelinePharmacyEventsContainer");
    if (pContEmpty) pContEmpty.innerHTML = emptyDayHtml;
    return;
  }

  const sortedTimeline = combined.sort((a, b) =>
    (a.time || "00:00").localeCompare(b.time || "00:00"),
  );

  let medicalCount = 0;
  let pharmacyCount = 0;
  const pContainer = document.getElementById("timelinePharmacyEventsContainer");
  if (pContainer) pContainer.replaceChildren();

  sortedTimeline.forEach((v) => {
    const isActivity = v.type === "activity";
    const isJoint = v.visitType === "double" || !!v.doubleWithUserId;
    const isActual = v.source === "actual" || !!v.isActual;

    let borderClass = "planned-border";
    let dotClass = "planned";
    let badgeClass = "planned";
    let badgeLabel = trans.plannedExecuted;

    if (v.status === "missed") {
      borderClass = "missed-border";
      dotClass = "missed";
      badgeClass = "missed";
      badgeLabel = "Missed Call";
    } else if (isActivity) {
      borderClass = "actual-border";
      dotClass = "actual";
      badgeClass = "actual";
      badgeLabel = trans.loggedActivity;
    } else if (isJoint) {
      borderClass = "joint-border";
      dotClass = "joint";
      badgeClass = "joint";
      badgeLabel = trans.jointVisitBadge;
    } else if (isActual) {
      borderClass = "actual-border";
      dotClass = "actual";
      badgeClass = "actual";
      badgeLabel = trans.directActual;
    }

    const doc =
      allDocs.find((d) => d.name === v.doctorName || d.id === v.doctorId) ||
      allHosps.find((h) => h.name === v.doctorName || h.id === v.doctorId);

    const specialtyText =
      v.specialty || (doc ? doc.specialty || doc.address : "General");
    const classText = v.class || (doc ? doc.class : "A");

    const repUser = allUsers.find((u) => u.id === v.repId);
    const repDisplayName =
      v.repName || (repUser ? repUser.name : "Medical Rep");

    const repRoleLabel =
      repUser && repUser.role === "district_manager"
        ? "DM"
        : repUser && repUser.role === "line_manager"
          ? "LM"
          : "Rep";

    let accompanimentNote = "";
    if (isJoint) {
      let partnerName = v.doubleWithUserName;
      if (!partnerName && v.doubleWithUserId) {
        const partnerUser = allUsers.find((u) => u.id === v.doubleWithUserId);
        if (partnerUser) partnerName = partnerUser.name;
      }
      if (!partnerName) {
        partnerName =
          v.repId === currentUser.id ? "Team Rep" : currentUser.name;
      }
      accompanimentNote = ` • <span class="accompaniment-note-joint"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg> Co-visiting with: ${window.escapeHtml(partnerName)}</span>`;
    } else if (repUser && repUser.role === "district_manager") {
      accompanimentNote = ` • <span class="accompaniment-note-mgr"><svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/><path d="M12 11v4"/><path d="m10 13 2 2 2-2"/></svg> ${trans.supervisoryVisit}</span>`;
    } else if (repUser && repUser.role === "line_manager") {
      accompanimentNote = ` • <span class="accompaniment-note-mgr"><svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/><path d="M12 11v4"/><path d="m10 13 2 2 2-2"/></svg> Supervisory Visit (LM)</span>`;
    } else if (v.repId === currentUser.id && isManager) {
      accompanimentNote = ` • <span class="accompaniment-note-mgr"><svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/><path d="M12 11v4"/><path d="m10 13 2 2 2-2"/></svg> ${trans.supervisoryVisit}</span>`;
    }

    const isPharmVisit =
      v.targetType === "pharmacy" ||
      (v.period || "").toLowerCase() === "pharmacy" ||
      (v.doctorId && String(v.doctorId).startsWith("pharm"));
    const periodDisplay = isPharmVisit ? "PHARM" : (v.period || "PM").toUpperCase();

    let targetArea = v.area;
    if (!targetArea) {
      const foundTarget =
        allDocs.find((d) => d.name === v.doctorName || d.id === v.doctorId) ||
        allHosps.find((h) => h.name === v.doctorName || h.id === v.doctorId) ||
        allPharms.find((p) => p.name === v.doctorName || p.id === v.doctorId);
      if (foundTarget) {
        targetArea = foundTarget.area;
        if (!targetArea && foundTarget.areaId) {
          const fa = allAreas.find((a) => a.id === foundTarget.areaId);
          if (fa) targetArea = fa.name;
        }
      }
    }

    const card = document.createElement("div");
    card.className = "timeline-event-card";
    card.innerHTML = `
      <div class="timeline-time-col">
        <span>${window.escapeHtml(v.time || "10:00")}</span>
        <span class="timeline-period-label">${window.escapeHtml(periodDisplay)}</span>
        <div class="timeline-icon-dot ${dotClass}"></div>
      </div>
      <div class="timeline-content-box ${borderClass}">
        <div class="timeline-card-header">
          <strong class="timeline-target-title">${window.escapeHtml(v.doctorName)}</strong>
          <div class="timeline-card-badges">
            ${renderGpsBadge(v, lang)}
            ${renderOfflineBadge(v)}
            ${renderTimeTamperedBadge(v, lang)}
            <span class="visit-badge-pill ${badgeClass}">${badgeLabel}</span>
          </div>
        </div>
        <div class="timeline-meta-row">
          <span>${window.escapeHtml(specialtyText)}</span> • <span>Class: <strong>${window.escapeHtml(classText)}</strong></span>${targetArea ? ` • <span class="badge bg-secondary bg-opacity-10 text-secondary timeline-target-area-badge">${window.escapeHtml(targetArea)}</span>` : ""} • <span>${repRoleLabel}: <strong>${window.escapeHtml(repDisplayName)}</strong></span>${accompanimentNote}
        </div>
        ${
          (() => {
            const cardProds = window.getVisitDisplayProducts ? window.getVisitDisplayProducts(v) : (v.products || []);
            return cardProds.length > 0
              ? `<div class="timeline-products-row"><strong>Products:</strong> ${cardProds.map((p) => window.escapeHtml(p)).join(", ")}</div>`
              : "";
          })()
        }
        ${
          v.giveawaySamples
            ? `<div class="timeline-samples-row"><strong>Giveaway Samples:</strong> ${window.escapeHtml(v.giveawaySamples)}</div>`
            : ""
        }
        ${
          v.comment
            ? `<div class="timeline-comment-text">"${window.escapeHtml(v.comment)}"</div>`
            : ""
        }
        ${
          v.status === "missed" && v.missedReason
            ? `<div class="timeline-missed-reason"><strong>Missed Reason:</strong> "${window.escapeHtml(v.missedReason)}"</div>`
            : ""
        }
        ${
          v.lastRescheduleReason
            ? `<div class="timeline-rescheduled-reason"><strong>Rescheduled Reason:</strong> "${window.escapeHtml(v.lastRescheduleReason)}"</div>`
            : ""
        }
        ${(() => {
          const insDate = v.insertionDate || (v.createdAt ? v.createdAt.slice(0, 10) : v.date);
          const insTime = v.insertionTime || (v.createdAt ? new Date(v.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) : (v.time || "10:00"));
          return `
            <div class="timeline-timestamp-chip" style="display: flex; gap: 8px 14px; flex-wrap: wrap; align-items: center;">
              <span><strong><svg class="header-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> Visit Day:</strong> ${window.escapeHtml(v.date)} ${window.escapeHtml(periodDisplay)}</span>
              <span><strong>⏰ Visit Time:</strong> ${window.escapeHtml(v.time || "10:00")}</span>
              <span style="opacity: 0.95; border-inline-start: 1px solid currentColor; padding-inline-start: 10px;">
                <strong><svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg> Insertion Date:</strong> ${window.escapeHtml(insDate)}
                • <strong>Time:</strong> ${window.escapeHtml(insTime)}
              </span>
            </div>
          `;
        })()}
        ${
          !isActivity &&
          (v.status === "planned" || v.status === "approved" || v.status === "pending_approval" || v.status === "pending") &&
          (!isManager || v.repId === currentUser.id)
            ? `
          <div class="timeline-card-actions">
            ${(v.status === "planned" || v.status === "approved") ? `
            <button type="button" class="btn btn-primary btn-timeline-complete" data-action="openCompleteModal" data-visit-id="${window.escapeHtml(v.id)}">
              <svg class="btn-svg-icon" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg> ${trans.btnComplete}
            </button>` : ""}
            <button type="button" class="btn btn-timeline-reschedule" data-action="openRescheduleModal" data-visit-id="${window.escapeHtml(v.id)}">
              <svg class="btn-svg-icon" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> Reschedule
            </button>
            ${
              canDeleteVisit(v)
                ? `<button type="button" class="btn-outline-danger btn-timeline-danger" data-action="confirmDeleteVisit" data-visit-id="${window.escapeHtml(v.id)}"><svg class="btn-svg-icon" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg> ${trans.btnDelete}</button>`
                : ""
            }
          </div>
        `
            : !isActivity && canDeleteVisit(v)
              ? `
          <div class="timeline-card-actions">
            <button type="button" class="btn-outline-danger btn-timeline-danger" data-action="confirmDeleteVisit" data-visit-id="${window.escapeHtml(v.id)}"><svg class="btn-svg-icon" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg> ${trans.btnDelete}</button>
          </div>
        `
              : ""
        }
    `;

    if (isPharmVisit) {
      pharmacyCount++;
      const pharmContainer = document.getElementById("timelinePharmacyEventsContainer");
      if (pharmContainer) pharmContainer.appendChild(card);
      else container.appendChild(card);
    } else {
      medicalCount++;
      container.appendChild(card);
    }
  });

  // Empty states per section
  if (medicalCount === 0) {
    container.innerHTML = `
      <div class="timeline-empty-card timeline-empty-card-wrapper" style="text-align: center; padding: 32px 16px;">
        <span class="timeline-empty-icon">🩺</span>
        <h4 class="timeline-target-title timeline-empty-title">No Doctor or Hospital visits on this day</h4>
      </div>
    `;
  }
  const pharmContainer = document.getElementById("timelinePharmacyEventsContainer");
  if (pharmContainer && pharmacyCount === 0) {
    pharmContainer.innerHTML = `
      <div class="timeline-empty-card timeline-empty-card-wrapper" style="text-align: center; padding: 32px 16px;">
        <span class="timeline-empty-icon"><svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><line x1="10.5" y1="4.5" x2="19.5" y2="13.5"/><path d="m8.5 8.5-4 4a6.36 6.36 0 0 0 9 9l4-4"/></svg></span>
        <h4 class="timeline-target-title timeline-empty-title">No Pharmacy visits recorded on this day</h4>
      </div>
    `;
  }

  updateAdminGpsButton();
}

window.currentVisitsScope = "medical";
window.switchVisitsScope = function (scope) {
  window.currentVisitsScope = scope;
  const btnMedical = document.getElementById("btnScopeMedical");
  const btnPharm = document.getElementById("btnScopePharmacy");
  const secMedical = document.getElementById("medicalVisitsSection");
  const secPharm = document.getElementById("pharmacyVisitsSection");

  if (scope === "pharmacy") {
    if (btnPharm) { btnPharm.classList.add("active"); btnPharm.classList.remove("btn-outline"); }
    if (btnMedical) { btnMedical.classList.remove("active"); btnMedical.classList.add("btn-outline"); }
    if (secPharm) secPharm.style.display = "block";
    if (secMedical) secMedical.style.display = "none";
  } else {
    if (btnMedical) { btnMedical.classList.add("active"); btnMedical.classList.remove("btn-outline"); }
    if (btnPharm) { btnPharm.classList.remove("active"); btnPharm.classList.add("btn-outline"); }
    if (secMedical) secMedical.style.display = "block";
    if (secPharm) secPharm.style.display = "none";
  }
};


function populateVisitProducts(selectedProducts = [], targetRepId = null) {
  const container = document.getElementById("visitProducts");
  if (!container) return;

  container.replaceChildren();

  const allLines = window.store && window.store.productLines
    ? window.store.productLines.getAll()
    : (window.MASTER_DATA && window.MASTER_DATA.productLines) || [];

  const currentUser = window.checkAuth ? window.checkAuth() : null;
  const role = window.normalizeRole
    ? window.normalizeRole(currentUser?.role)
    : (currentUser?.role || "").toLowerCase();

  const filterRep = document.getElementById("filterRep");
  const effectiveRepId = targetRepId ||
    (currentEditVisitId && window.store && window.store.visits ? window.store.visits.getById(currentEditVisitId)?.repId : null) ||
    (filterRep && filterRep.value && filterRep.value !== "all" && !filterRep.value.startsWith("vacant:") ? filterRep.value : null) ||
    currentUser?.id;

  let linesToShow = allLines;
  const repLines = (effectiveRepId && typeof window.getUserLines === "function")
    ? window.getUserLines(effectiveRepId)
    : [];

  if (repLines.length > 0) {
    const allowedLineIds = repLines.map((l) => l.id);
    linesToShow = allLines.filter((l) => allowedLineIds.includes(l.id));
  } else if (!currentUser || !currentUser.id) {
    linesToShow = [];
  } else if (role !== "admin" && role !== "hr") {
    const userLines = typeof window.getUserLines === "function" ? window.getUserLines(currentUser.id) : [];
    if (userLines.length > 0) {
      linesToShow = userLines;
    } else {
      linesToShow = [];
    }
  }

  const activeLineId = document.getElementById("filterLine")?.value || "all";
  if (activeLineId !== "all") {
    linesToShow = linesToShow.filter((l) => l.id === activeLineId);
  }

  let productsToShow = [];
  linesToShow.forEach((line) => {
    if (line.products) productsToShow.push(...line.products);
  });

  if (productsToShow.length === 0) {
    container.innerHTML =
      '<span class="products-empty-msg">No products available. Add some in the Products page.</span>';
    return;
  }

  const selectedList = Array.isArray(selectedProducts) ? selectedProducts : [];

  productsToShow.forEach((prod) => {
    const label = document.createElement("label");
    label.className = "checkbox-label product-chip";
    const displayName =
      prod.dosage &&
      !prod.name.toLowerCase().includes(prod.dosage.toLowerCase())
        ? `${prod.name} ${prod.dosage}`
        : prod.name;
    const isChecked =
      selectedList.includes(prod.id) ||
      selectedList.includes(displayName) ||
      selectedList.includes(prod.name);
    const safeProdId = window.escapeHtml(prod.id);
    const safeDisplayName = window.escapeHtml(displayName);
    label.innerHTML = `<input type="checkbox" value="${safeProdId}" data-name="${safeDisplayName}" ${isChecked ? "checked" : ""}> ${safeDisplayName}`;
    container.appendChild(label);
  });
}

function populateVisitCompanions(targetId, selectedCompanions = []) {
  const container = document.getElementById("visitManagersGroup");
  if (!container) return;
  container.replaceChildren();
  if (!currentUser || !currentUser.id) return;

  const users = (window.store && window.store.users ? window.store.users.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];
  const effectiveId = targetId || currentUser.id;
  let candidates = [];

  const currentUserObj = users.find((u) => u.id === currentUser.id) || currentUser;
  const role = currentUserRole;
  const normRoleFn = (u) => (window.normalizeRole ? window.normalizeRole(u && u.role) : String((u && u.role) || "").toLowerCase());

  if (role === "product_manager") {
    // Product Manager double visits: LMs, DMs, Reps, and BU of the PM's lines (Fail-Closed if 0 lines)
    const pmLineIds = _getUserEffectiveLineIds(currentUserObj);
    if (pmLineIds.length > 0) {
      const lmsInLine = users.filter((u) => {
        if (normRoleFn(u) !== "line_manager") return false;
        const uLineIds = _getUserEffectiveLineIds(u);
        return uLineIds.some((lid) => pmLineIds.includes(lid));
      });
      const buManagerIds = lmsInLine.map((lm) => lm.managerId).filter(Boolean);

      candidates = users.filter((u) => {
        if (u.id === currentUser.id || u.status === "Inactive") return false;
        const uRole = normRoleFn(u);
        const uLineIds = _getUserEffectiveLineIds(u);
        const matchesLine = uLineIds.some((lid) => pmLineIds.includes(lid));

        if (uRole === "line_manager" || uRole === "district_manager" || uRole === "medical_rep") {
          return matchesLine;
        }
        if (uRole === "business_unit") {
          return matchesLine || buManagerIds.includes(u.id);
        }
        return false;
      });
    }
  } else if (role === "business_unit") {
    const subs = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(currentUser.id) : [];
    const subIds = new Set(subs.map((s) => s.id));
    const buLineIds = _getUserEffectiveLineIds(currentUser);
    candidates = users.filter((u) => {
      if (u.id === currentUser.id || u.id === effectiveId || u.status === "Inactive") return false;
      const uRole = normRoleFn(u);
      if (uRole === "line_manager" || uRole === "district_manager") return subIds.has(u.id);
      if (uRole === "product_manager") {
        const uLineIds = _getUserEffectiveLineIds(u);
        return buLineIds.length > 0 && uLineIds.some((lid) => buLineIds.includes(lid));
      }
      return false;
    });
  } else if (role === "general_manager") {
    const subs = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(currentUser.id) : [];
    candidates = subs.filter((u) => u.id !== currentUser.id && u.id !== effectiveId && u.status !== "Inactive");
  } else if (role === "admin" || role === "hr") {
    candidates = users.filter(
      (u) =>
        u.id !== currentUser.id &&
        u.id !== effectiveId &&
        u.status !== "Inactive" &&
        !["admin", "hr"].includes(normRoleFn(u)),
    );
  } else if (role === "line_manager") {
    const dms = users.filter(
      (u) => u.managerId === currentUser.id && normRoleFn(u) === "district_manager",
    );
    let chain = [];
    if (typeof window.getManagerChain === "function") {
      chain = window.getManagerChain(currentUser.id);
    }
    const higherManagers = chain.filter(
      (u) => normRoleFn(u) === "business_unit" || normRoleFn(u) === "general_manager",
    );
    const lmLineIds = _getUserEffectiveLineIds(currentUserObj);
    const linePMs = users.filter((u) => {
      if (u.status === "Inactive" || normRoleFn(u) !== "product_manager" || u.id === currentUser.id) return false;
      const pmLineIds = _getUserEffectiveLineIds(u);
      return lmLineIds.length > 0 && pmLineIds.some((lid) => lmLineIds.includes(lid));
    });
    candidates = [...dms, ...higherManagers, ...linePMs].filter(
      (u, idx, arr) =>
        u.id !== currentUser.id &&
        u.status !== "Inactive" &&
        normRoleFn(u) !== "admin" &&
        arr.findIndex((x) => x.id === u.id) === idx,
    );
  } else if (role === "district_manager") {
    const myReps = getReportingReps();
    let chain = [];
    if (typeof window.getManagerChain === "function") {
      chain = window.getManagerChain(currentUser.id);
    }
    const dmLineIds = _getUserEffectiveLineIds(currentUserObj);
    const linePMs = users.filter((u) => {
      if (u.status === "Inactive" || normRoleFn(u) !== "product_manager" || u.id === currentUser.id) return false;
      const pmLineIds = _getUserEffectiveLineIds(u);
      return dmLineIds.length > 0 && pmLineIds.some((lid) => dmLineIds.includes(lid));
    });
    candidates = [...myReps, ...chain, ...linePMs].filter(
      (u, idx, arr) =>
        u.id !== currentUser.id &&
        u.status !== "Inactive" &&
        !["admin", "hr"].includes(normRoleFn(u)) &&
        arr.findIndex((x) => x.id === u.id) === idx,
    );
  } else {
    let chain = [];
    if (typeof window.getManagerChain === "function") {
      chain = window.getManagerChain(effectiveId);
    } else {
      let curr = users.find((u) => u.id === effectiveId);
      while (curr && curr.managerId) {
        curr = users.find((u) => u.id === curr.managerId);
        if (curr) chain.push(curr);
      }
    }
    const repLineIds = _getUserEffectiveLineIds(currentUserObj);
    const linePMs = users.filter((u) => {
      if (u.status === "Inactive" || normRoleFn(u) !== "product_manager" || u.id === currentUser.id || u.id === effectiveId) return false;
      const pmLineIds = _getUserEffectiveLineIds(u);
      return repLineIds.length > 0 && pmLineIds.some((lid) => repLineIds.includes(lid));
    });
    candidates = [...chain, ...linePMs].filter(
      (u, idx, arr) =>
        u.status !== "Inactive" &&
        u.id !== effectiveId &&
        u.id !== currentUser.id &&
        !["admin", "hr"].includes(normRoleFn(u)) &&
        arr.findIndex((x) => x.id === u.id) === idx,
    );
  }

  if (candidates.length === 0) {
    const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
    container.innerHTML = `<span class="candidates-empty-msg">No colleagues or managers available for companion selection.</span>`;
    return;
  }

  const roleTags = {
    district_manager: "DM",
    line_manager: "LM",
    business_unit: "BU",
    general_manager: "GM",
    medical_rep: "Rep",
    rep: "Rep",
    product_manager: "PM",
    admin: "Admin",
  };

  candidates.forEach((m) => {
    const tag = roleTags[normRoleFn(m)] || roleTags[m.role] || "User";
    const val = `${m.name} (${tag})`;
    const isChecked =
      Array.isArray(selectedCompanions) &&
      selectedCompanions.some((c) => c.includes(m.name) || c.includes(m.id));
    const lbl = document.createElement("label");
    lbl.className = "checkbox-label companion-chip";
    const safeVal = window.escapeHtml(val);
    const safeUserId = window.escapeHtml(m.id);
    lbl.innerHTML = `<input type="checkbox" name="doubleCompanion" value="${safeVal}" data-user-id="${safeUserId}" ${isChecked ? "checked" : ""}> ${safeVal}`;
    container.appendChild(lbl);
  });
}

function openVisitModal(isActual = false) {
  const _allowedLogRoles = ["admin", "business_unit", "line_manager", "district_manager", "medical_rep"];
  if (!currentUser || !currentUser.id || !_allowedLogRoles.includes(currentUserRole)) {
    if (typeof showToast === "function") {
      showToast("Permission Denied: You do not have permission to log or plan visits.", "error");
    }
    return;
  }
  currentEditVisitId = null;
  lastCapturedGpsResult = null;

  // 1. Immediately open modal so user gets instant visual response
  const modal = document.getElementById("visitModal");
  if (modal) {
    modal.dataset.source = isActual ? "actual" : "plan";
    modal.classList.add("active");
    modal.style.display = "flex";
  }

  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const trans = visitTranslations[lang] || visitTranslations.en;

  const titleEl = document.getElementById("visitModalTitle");
  if (titleEl) {
    titleEl.innerText = isActual ? trans.logActualVisit : trans.modalAddVisit;
  }

  const saveBtn = document.getElementById("btnSaveVisit") || document.querySelector("#visitModal button[onclick*='saveVisit']");
  if (saveBtn) {
    saveBtn.disabled = false;
    saveBtn.innerText = isActual ? "Log & Save Visit" : "Save Visit";
  }
  const checkGpsBtn = document.getElementById("btnCheckMyGps");
  if (checkGpsBtn) checkGpsBtn.disabled = false;

  const dateInput = document.getElementById("visitDate");
  const liveTodayStr = (window.getSystemTodayStr && window.getSystemTodayStr()) || _getLocalDateStr();
  const twoDaysAgoStr = getTwoDaysAgoStr();
  if (dateInput) {
    if (isActual) {
      dateInput.max = liveTodayStr;
      dateInput.min = twoDaysAgoStr;
      dateInput.value = liveTodayStr;
    } else {
      dateInput.removeAttribute("max");
      dateInput.min = liveTodayStr;
      dateInput.value = liveTodayStr;
    }
  }

  const now = (window.getSystemDate && window.getSystemDate()) || new Date();
  const timeInput = document.getElementById("visitTime");
  if (timeInput) {
    timeInput.value = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  }
  try {
    updateVisitModalDayDisplay();
  } catch (e) {}

  const insertionMeta = document.getElementById("visitInsertionMetaContainer");
  const insDateEl = document.getElementById("visitInsertionDateDisplay");
  const insTimeEl = document.getElementById("visitInsertionTimeDisplay");
  if (insertionMeta) {
    insertionMeta.style.display = "block";
    const curDate = _getLocalDateStr(now);
    const curTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    if (insDateEl) insDateEl.innerText = `${curDate} (Auto on Save)`;
    if (insTimeEl) insTimeEl.innerText = `${curTime} (Auto on Save)`;
  }

  const commentEl = document.getElementById("visitComment");
  if (commentEl) commentEl.value = "";
  const samplesInput = document.getElementById("visitGiveawaySamples");
  if (samplesInput) samplesInput.value = "";
  document
    .querySelectorAll('#visitProducts input[type="checkbox"]')
    .forEach((cb) => (cb.checked = false));

  const singleRadio = document.querySelector(
    'input[name="visitType"][value="single"]',
  );
  if (singleRadio) singleRadio.checked = true;
  try {
    toggleDoubleVisit();
  } catch (e) {}

  const radioPharm = document.getElementById("radioPharmacyLabel");
  if (radioPharm) {
    radioPharm.style.display = "inline-flex";
  }

  const pmRadio = document.querySelector(
    'input[name="visitPeriod"][value="pm"]',
  );
  if (pmRadio) pmRadio.checked = true;

  const filterRep = document.getElementById("filterRep");
  const repScope = (filterRep && filterRep.value && filterRep.value !== "all" && !filterRep.value.startsWith("vacant:")) ? filterRep.value : currentUser.id;

  try {
    populateVisitProducts([], repScope);
  } catch (e) {
    console.error("Error populating visit products:", e);
  }
  try {
    populateVisitCompanions(repScope, []);
  } catch (e) {
    console.error("Error populating visit companions:", e);
  }

  try {
    setupModalTargetFilter();
  } catch (e) {
    console.error("Error in setupModalTargetFilter:", e);
  }
  try {
    updateTargetOptions();
  } catch (e) {
    console.error("Error in updateTargetOptions:", e);
  }

  const companySettings = (window.store && window.store.companySettings)
    ? window.store.companySettings.get()
    : { requireGpsValidation: true, gpsMaxDistanceMeters: 200 };
  const isGpsActive = !!companySettings.requireGpsValidation;

  const gpsSec = document.getElementById("visitGpsSection");
  if (gpsSec) {
    gpsSec.style.display = (isActual && isGpsActive) ? "block" : "none";
    if (isActual && isGpsActive) {
      try {
        triggerManualGpsCheck();
      } catch (e) {}
    }
  }
}

function setupModalTargetFilter() {
  const filterSelect = document.getElementById("modalTargetFilterSelect");
  const filterLabel = document.getElementById("modalTargetFilterLabel");
  const filterContainer = document.getElementById("modalTargetFilterContainer");
  if (!filterSelect || !filterContainer) return;

  const role = window.normalizeRole
    ? window.normalizeRole(currentUser.role)
    : (currentUser.role || "").toLowerCase();
  const isManager = [
    "district_manager",
    "line_manager",
    "business_unit",
    "general_manager",
    "product_manager",
    "admin",
  ].includes(role);

  if (!isManager) {
    filterContainer.style.display = "none";
    return;
  }

  const allUsers =
    (window.store && window.store.users
      ? window.store.users.getAll()
      : (window.MASTER_DATA && window.MASTER_DATA.users) || []);

  filterSelect.replaceChildren();

  const allOpt = document.createElement("option");
  allOpt.value = "all";

  const activeLineId = document.getElementById("filterLine")?.value || "all";
  const normRoleFn = (u) => (window.normalizeRole ? window.normalizeRole(u && u.role) : String((u && u.role) || "").toLowerCase());
  const isRepFn = (u) => (window.isRepRole ? window.isRepRole(u) : normRoleFn(u) === "medical_rep");

  if (role === "district_manager") {
    if (filterLabel) {
      filterLabel.textContent = "Filter Doctors by Medical Rep:";
    }
    allOpt.textContent = "All My Team Doctors";
    filterSelect.appendChild(allOpt);

    let myReps = allUsers.filter(
      (u) =>
        (u.managerId === currentUser.id || u.dmId === currentUser.id) &&
        isRepFn(u) &&
        u.status !== "Inactive",
    );
    if (activeLineId !== "all") {
      myReps = myReps.filter((r) => {
        const rLines = window.getUserLines ? window.getUserLines(r.id) : [];
        return rLines.some((l) => l.id === activeLineId);
      });
    }
    myReps.forEach((rep) => {
      const opt = document.createElement("option");
      opt.value = rep.id;
      const repName = rep.name;
      opt.textContent = repName;
      filterSelect.appendChild(opt);
    });

    const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
    const mgrLines = window.getUserLines ? window.getUserLines(currentUser.id) : [];
    const mgrLineIds = mgrLines.map((l) => l.id);
    let dmVacant = allAreas.filter((a) => !a.repId);
    if (activeLineId !== "all") {
      dmVacant = dmVacant.filter((a) => a.lineId === activeLineId);
    } else if (mgrLineIds.length > 0) {
      dmVacant = dmVacant.filter((a) => !a.lineId || mgrLineIds.includes(a.lineId));
    }
    const myVacantAreas = dmVacant.filter((a) => {
      if (typeof window.isAreaManagedByDm === "function") {
        return window.isAreaManagedByDm(a, currentUser.id, allUsers);
      }
      const mgrId = typeof getAreaManagerId === "function" ? getAreaManagerId(a, allUsers) : null;
      return mgrId === currentUser.id;
    });
    myVacantAreas.forEach((va) => {
      const opt = document.createElement("option");
      opt.value = `vacant:${va.id}`;
      const vaName = va.name;
      opt.textContent = `[Vacant] ${vaName}${va.code ? ' (' + va.code + ')' : ''}`;
      filterSelect.appendChild(opt);
    });
  } else if (role === "line_manager") {
    if (filterLabel) {
      filterLabel.textContent = "Filter Doctors by District Manager (DM):";
    }
    allOpt.textContent = "All Line Doctors";
    filterSelect.appendChild(allOpt);

    const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
    const mgrLines = window.getUserLines ? window.getUserLines(currentUser.id) : [];
    const mgrLineIds = mgrLines.map((l) => l.id);
    let lmVacant = allAreas.filter((a) => !a.repId && _isVacantAreaAuthorized(a, currentUser, role, allUsers));
    if (activeLineId !== "all") {
      lmVacant = lmVacant.filter((a) => a.lineId === activeLineId);
    } else if (mgrLineIds.length > 0) {
      lmVacant = lmVacant.filter((a) => !a.lineId || mgrLineIds.includes(a.lineId));
    }

    let myDms = allUsers.filter(
      (u) =>
        u.managerId === currentUser.id &&
        normRoleFn(u) === "district_manager" &&
        u.status !== "Inactive",
    );
    if (activeLineId !== "all") {
      myDms = myDms.filter((dm) => {
        const dmLines = window.getUserLines ? window.getUserLines(dm.id) : [];
        if (dmLines.some((l) => l.id === activeLineId)) return true;
        const dmReps = allUsers.filter((u) => u.managerId === dm.id || u.dmId === dm.id);
        return dmReps.some((r) => {
          const rLines = window.getUserLines ? window.getUserLines(r.id) : [];
          return rLines.some((l) => l.id === activeLineId);
        });
      });
    }
    const assignedVacant = new Set();
    const MAX_MODAL_VACANT = 50;
    const lmDmIdSet = new Set(myDms.map((d) => d.id));
    const lmDmVacantMap = new Map();
    lmVacant.forEach((a) => {
      let mgrId = a.dmId || a.districtManagerId || null;
      if (!mgrId && typeof getAreaManagerId === "function") mgrId = getAreaManagerId(a, allUsers);
      if (mgrId && lmDmIdSet.has(mgrId)) {
        assignedVacant.add(a.id);
        if (!lmDmVacantMap.has(mgrId)) lmDmVacantMap.set(mgrId, []);
        lmDmVacantMap.get(mgrId).push(a);
      }
    });

    myDms.forEach((dm) => {
      const dmName = dm.name;
      const opt = document.createElement("option");
      opt.value = `dm:${dm.id}`;
      opt.textContent = `${dmName} (DM)`;
      filterSelect.appendChild(opt);

      let dmReps = allUsers.filter(
        (u) =>
          (u.managerId === dm.id || u.dmId === dm.id) &&
          isRepFn(u) &&
          u.status !== "Inactive",
      );
      if (activeLineId !== "all") {
        dmReps = dmReps.filter((r) => {
          const rLines = window.getUserLines ? window.getUserLines(r.id) : [];
          return rLines.some((l) => l.id === activeLineId);
        });
      }
      dmReps.forEach((rep) => {
        const repName = rep.name;
        const repOpt = document.createElement("option");
        repOpt.value = `rep:${rep.id}`;
        repOpt.textContent = `　↳ ${repName}`;
        filterSelect.appendChild(repOpt);
      });

      const dmVacant = lmDmVacantMap.get(dm.id) || [];
      dmVacant.slice(0, MAX_MODAL_VACANT).forEach((va) => {
        const vaName = va.name;
        const vaOpt = document.createElement("option");
        vaOpt.value = `vacant:${va.id}`;
        vaOpt.textContent = `  ↳ [Vacant] ${vaName}${va.code ? ' (' + va.code + ')' : ''}`;
        filterSelect.appendChild(vaOpt);
      });
    });

    const unassignedVacant = lmVacant.filter((a) => !assignedVacant.has(a.id));
    unassignedVacant.slice(0, MAX_MODAL_VACANT).forEach((va) => {
      const opt = document.createElement("option");
      opt.value = `vacant:${va.id}`;
      const vaName = va.name;
      opt.textContent = `[Vacant] ${vaName}${va.code ? ' (' + va.code + ')' : ''}`;
      filterSelect.appendChild(opt);
    });
  } else if (role === "business_unit" || role === "admin" || role === "general_manager") {
    if (filterLabel) {
      filterLabel.textContent = "Filter Doctors by Manager (LM / DM):";
    }
    allOpt.textContent = "All Doctors";
    filterSelect.appendChild(allOpt);

    const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
    let buVacant = allAreas.filter((a) => !a.repId && _isVacantAreaAuthorized(a, currentUser, role, allUsers));
    if (activeLineId !== "all") {
      buVacant = buVacant.filter((a) => a.lineId === activeLineId);
    }

    const gmDownstream = role === "general_manager" && typeof window.getAllSubordinates === "function"
      ? window.getAllSubordinates(currentUser.id)
      : [];
    const gmDownstreamIds = new Set(gmDownstream.map((u) => u.id));

    let lms =
      role === "business_unit"
        ? allUsers.filter(
            (u) =>
              u.managerId === currentUser.id &&
              normRoleFn(u) === "line_manager" &&
              u.status !== "Inactive",
          )
        : role === "general_manager"
        ? allUsers.filter(
            (u) =>
              gmDownstreamIds.has(u.id) &&
              normRoleFn(u) === "line_manager" &&
              u.status !== "Inactive",
          )
        : allUsers.filter(
            (u) => normRoleFn(u) === "line_manager" && u.status !== "Inactive",
          );
    if (activeLineId !== "all") {
      lms = lms.filter((lm) => {
        const lmLines = window.getUserLines ? window.getUserLines(lm.id) : [];
        if (lmLines.some((l) => l.id === activeLineId)) return true;
        const downstream = window.getAllSubordinates ? window.getAllSubordinates(lm.id) : [];
        return downstream.some((sub) => {
          const sLines = window.getUserLines ? window.getUserLines(sub.id) : [];
          return sLines.some((l) => l.id === activeLineId);
        });
      });
    }

    if (lms.length > 0) {
      const lmGrp = document.createElement("optgroup");
      lmGrp.label = "Line Managers (LMs)";
      lms.forEach((lm) => {
        const lmName = lm.name;
        const opt = document.createElement("option");
        opt.value = `lm:${lm.id}`;
        opt.textContent = `${lmName} (LM)`;
        lmGrp.appendChild(opt);
      });
      filterSelect.appendChild(lmGrp);
    }

    const lmIds = lms.map((l) => l.id);
    let dms =
      role === "business_unit"
        ? allUsers.filter(
            (u) =>
              lmIds.includes(u.managerId) &&
              normRoleFn(u) === "district_manager" &&
              u.status !== "Inactive",
          )
        : role === "general_manager"
        ? allUsers.filter(
            (u) =>
              gmDownstreamIds.has(u.id) &&
              normRoleFn(u) === "district_manager" &&
              u.status !== "Inactive",
          )
        : allUsers.filter(
            (u) => normRoleFn(u) === "district_manager" && u.status !== "Inactive",
          );
    if (activeLineId !== "all") {
      dms = dms.filter((dm) => {
        const dmLines = window.getUserLines ? window.getUserLines(dm.id) : [];
        if (dmLines.some((l) => l.id === activeLineId)) return true;
        const dmReps = allUsers.filter((u) => u.managerId === dm.id || u.dmId === dm.id);
        return dmReps.some((r) => {
          const rLines = window.getUserLines ? window.getUserLines(r.id) : [];
          return rLines.some((l) => l.id === activeLineId);
        });
      });
    }

    const assignedVacant = new Set();
    const MAX_MODAL_VACANT = 50;
    const includeBuVacant = activeLineId !== "all";
    const buDmVacantMap = new Map();
    if (includeBuVacant && dms.length > 0) {
      const dmIdSet = new Set(dms.map((d) => d.id));
      buVacant.forEach((a) => {
        let mgrId = a.dmId || a.districtManagerId || null;
        if (!mgrId && typeof getAreaManagerId === "function") mgrId = getAreaManagerId(a, allUsers);
        if (mgrId && dmIdSet.has(mgrId)) {
          assignedVacant.add(a.id);
          if (!buDmVacantMap.has(mgrId)) buDmVacantMap.set(mgrId, []);
          buDmVacantMap.get(mgrId).push(a);
        }
      });
    }
    const userById = new Map(allUsers.map((u) => [u.id, u]));
    if (dms.length > 0) {
      const dmGrp = document.createElement("optgroup");
      dmGrp.label = "District Managers (DMs)";
      dms.forEach((dm) => {
        const dmName = dm.name;
        const parentLm = userById.get(dm.managerId);
        const parentName = parentLm ? parentLm.name : "";
        const opt = document.createElement("option");
        opt.value = `dm:${dm.id}`;
        opt.textContent = `${dmName} (DM${parentName ? " - " + parentName : ""})`;
        dmGrp.appendChild(opt);

        const dmVacant = includeBuVacant ? (buDmVacantMap.get(dm.id) || []) : [];
        dmVacant.slice(0, MAX_MODAL_VACANT).forEach((va) => {
          const vaName = va.name;
          const vaOpt = document.createElement("option");
          vaOpt.value = `vacant:${va.id}`;
          vaOpt.textContent = `  ↳ [Vacant] ${vaName}${va.code ? ' (' + va.code + ')' : ''}`;
          dmGrp.appendChild(vaOpt);
        });
      });
      filterSelect.appendChild(dmGrp);
    }

    const unassignedVacant = includeBuVacant ? buVacant.filter((a) => !assignedVacant.has(a.id)) : [];
    if (unassignedVacant.length > 0) {
      const vaGrp = document.createElement("optgroup");
      vaGrp.label = "Other Vacant Areas";
      unassignedVacant.slice(0, MAX_MODAL_VACANT).forEach((va) => {
        const vaName = va.name;
        const vaOpt = document.createElement("option");
        vaOpt.value = `vacant:${va.id}`;
        vaOpt.textContent = `[Vacant] ${vaName}${va.code ? ' (' + va.code + ')' : ''}`;
        vaGrp.appendChild(vaOpt);
      });
      filterSelect.appendChild(vaGrp);
    } else if (!includeBuVacant && buVacant.length > 0) {
      const hintOpt = document.createElement("option");
      hintOpt.value = "";
      hintOpt.disabled = true;
      hintOpt.textContent = "Select a Product Line to view vacant areas";
      filterSelect.appendChild(hintOpt);
    }
  } else if (role === "product_manager") {
    if (filterLabel) {
      filterLabel.textContent = "Filter Targets by Line Team Member:";
    }
    allOpt.textContent = "All Line Targets";
    filterSelect.appendChild(allOpt);

    const currentUserObj = allUsers.find((u) => u.id === currentUser.id) || currentUser;
    const pmLineIds = _getUserEffectiveLineIds(currentUserObj);
    const effectiveLines = (activeLineId !== "all")
      ? (pmLineIds.includes(activeLineId) ? [activeLineId] : [])
      : pmLineIds;
    const normRoleFn = (u) => (window.normalizeRole ? window.normalizeRole(u && u.role) : String((u && u.role) || "").toLowerCase());

    if (effectiveLines.length > 0) {
      // 1. Line Managers in PM's line
      const lineLMs = allUsers.filter((u) => {
        if (u.status === "Inactive" || normRoleFn(u) !== "line_manager") return false;
        const uLines = _getUserEffectiveLineIds(u);
        return uLines.some((l) => effectiveLines.includes(l));
      });
      if (lineLMs.length > 0) {
        const lmGrp = document.createElement("optgroup");
        lmGrp.label = "Line Managers (LMs)";
        lineLMs.forEach((lm) => {
          const opt = document.createElement("option");
          opt.value = `lm:${lm.id}`;
          opt.textContent = `${lm.name} (LM)`;
          lmGrp.appendChild(opt);
        });
        filterSelect.appendChild(lmGrp);
      }

      // 2. District Managers in PM's line
      const lineDMs = allUsers.filter((u) => {
        if (u.status === "Inactive" || normRoleFn(u) !== "district_manager") return false;
        const uLines = _getUserEffectiveLineIds(u);
        return uLines.some((l) => effectiveLines.includes(l));
      });
      if (lineDMs.length > 0) {
        const dmGrp = document.createElement("optgroup");
        dmGrp.label = "District Managers (DMs)";
        lineDMs.forEach((dm) => {
          const opt = document.createElement("option");
          opt.value = `dm:${dm.id}`;
          opt.textContent = `${dm.name} (DM)`;
          dmGrp.appendChild(opt);
        });
        filterSelect.appendChild(dmGrp);
      }

      // 3. Medical Reps in PM's line
      const lineReps = allUsers.filter((u) => {
        if (u.status === "Inactive" || !(window.isRepRole ? window.isRepRole(u) : normRoleFn(u) === "medical_rep")) return false;
        const uLines = _getUserEffectiveLineIds(u);
        return uLines.some((l) => effectiveLines.includes(l));
      });
      if (lineReps.length > 0) {
        const repGrp = document.createElement("optgroup");
        repGrp.label = "Medical Reps";
        lineReps.forEach((rep) => {
          const opt = document.createElement("option");
          opt.value = `rep:${rep.id}`;
          opt.textContent = rep.name;
          repGrp.appendChild(opt);
        });
        filterSelect.appendChild(repGrp);
      }

      // 4. Vacant areas in PM's line
      const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
      const pmVacant = allAreas.filter((a) => !a.repId && a.lineId && effectiveLines.includes(a.lineId));
      if (pmVacant.length > 0) {
        const vaGrp = document.createElement("optgroup");
        vaGrp.label = "Vacant Areas";
        pmVacant.forEach((va) => {
          const vaOpt = document.createElement("option");
          vaOpt.value = `vacant:${va.id}`;
          vaOpt.textContent = `[Vacant] ${va.name}${va.code ? ' (' + va.code + ')' : ''}`;
          vaGrp.appendChild(vaOpt);
        });
        filterSelect.appendChild(vaGrp);
      }
    }
  }
}

function doctorMatchesLine(d, lineId, allAreas) {
  if (!lineId || lineId === "all") return true;
  if (d.lineId) return d.lineId === lineId;
  if (Array.isArray(d.lineIds) && d.lineIds.length > 0) return d.lineIds.includes(lineId);
  if (d.areaId && allAreas) {
    const a = allAreas.find((x) => x.id === d.areaId);
    if (a && a.lineId) return a.lineId === lineId;
  }
  if (d.repId) {
    const repLines = window.getUserLines ? window.getUserLines(d.repId) : [];
    if (repLines.some((l) => l.id === lineId)) return true;
  }
  return false;
}
window.doctorMatchesLine = doctorMatchesLine;

function updateTargetOptions() {
  const period =
    document.querySelector('input[name="visitPeriod"]:checked')?.value || "pm";
  const targetSelect = document.getElementById("visitTarget");
  const targetLabel = document.getElementById("visitTargetLabel");
  const filterContainer = document.getElementById("modalTargetFilterContainer");
  const filterSelect = document.getElementById("modalTargetFilterSelect");
  if (!targetSelect) return;
  targetSelect.replaceChildren();
  if (!currentUser || !currentUser.id) {
    if (filterContainer) filterContainer.style.display = "none";
    const emptyOpt = document.createElement("option");
    emptyOpt.value = "";
    emptyOpt.textContent = "-- No targets found --";
    emptyOpt.disabled = true;
    emptyOpt.selected = true;
    targetSelect.appendChild(emptyOpt);
    return;
  }

  const role = window.normalizeRole
    ? window.normalizeRole(currentUser.role)
    : (currentUser.role || "").toLowerCase();
  const isModalManager = [
    "district_manager",
    "line_manager",
    "business_unit",
    "product_manager",
    "general_manager",
    "admin",
  ].includes(role);

  if (filterContainer) {
    filterContainer.style.display = isModalManager ? "block" : "none";
  }

  const allUsers =
    (window.store && window.store.users
      ? window.store.users.getAll()
      : (window.MASTER_DATA && window.MASTER_DATA.users) || []);
  const normRoleFn = (u) => (window.normalizeRole ? window.normalizeRole(u && u.role) : String((u && u.role) || "").toLowerCase());
  const isOpenRole = role === "admin" || role === "hr";
  const currentUserObj = allUsers.find((u) => u.id === currentUser.id) || currentUser;
  const pmLineIds = role === "product_manager" ? _getUserEffectiveLineIds(currentUserObj) : [];

  let allowedRepIds = [currentUser.id];
  if (isOpenRole) {
    allowedRepIds = null;
  } else if (role === "product_manager") {
    if (pmLineIds.length === 0) {
      allowedRepIds = [];
    } else {
      const lineUsers = allUsers.filter((u) => _getUserEffectiveLineIds(u).some((l) => pmLineIds.includes(l)));
      allowedRepIds = Array.from(new Set([currentUser.id, ...lineUsers.map((u) => u.id)]));
    }
  } else if (role === "district_manager") {
    const myRepIds = allUsers.filter((u) => u.managerId === currentUser.id || u.dmId === currentUser.id).map((u) => u.id);
    allowedRepIds = [currentUser.id, ...myRepIds];
  } else if (role === "line_manager") {
    const { allIds } = _getLmTeamIds(currentUser.id, allUsers);
    allowedRepIds = allIds;
  } else if (role === "business_unit" || role === "general_manager") {
    const downstream = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(currentUser.id) : [];
    allowedRepIds = Array.from(new Set([currentUser.id, ...downstream.map((u) => u.id)]));
  } else if (role !== "medical_rep") {
    allowedRepIds = [];
  }

  let options = [];
  const selectedFilter = filterSelect ? filterSelect.value : "all";
  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);

  const filterVacantTargets = (allTargets) => {
    const vAreaId = selectedFilter.split(":")[1];
    const vArea = allAreas.find((a) => a.id === vAreaId);
    if (!vArea || !_isVacantAreaAuthorized(vArea, currentUser, role, allUsers)) return [];
    const vNameLower = vArea && vArea.name ? vArea.name.toLowerCase().trim() : null;
    return allTargets.filter((item) => {
      let matchesArea = false;
      if (item.areaId) {
        matchesArea = item.areaId === vAreaId;
      } else if (vNameLower && item.area && item.area.toLowerCase().trim() === vNameLower) {
        matchesArea = true;
      }
      if (!matchesArea) return false;
      if (vArea && vArea.lineId) {
        return doctorMatchesLine(item, vArea.lineId, allAreas);
      }
      return true;
    });
  };

  const filterPmTargets = (allTargets) => {
    if (pmLineIds.length === 0) return [];
    const lineScopedTargets = allTargets.filter((t) => pmLineIds.some((lId) => doctorMatchesLine(t, lId, allAreas)));
    if (selectedFilter && selectedFilter.startsWith("rep:")) {
      const repId = selectedFilter.split(":")[1];
      return allowedRepIds.includes(repId) ? lineScopedTargets.filter((t) => t.repId === repId) : [];
    }
    if (selectedFilter && selectedFilter.startsWith("dm:")) {
      const dmId = selectedFilter.split(":")[1];
      if (!allowedRepIds.includes(dmId)) return [];
      const dmReps = allUsers.filter((u) => u.managerId === dmId || u.dmId === dmId).map((u) => u.id);
      const allowed = [dmId, ...dmReps];
      return lineScopedTargets.filter((t) => allowed.includes(t.repId));
    }
    if (selectedFilter && selectedFilter.startsWith("lm:")) {
      const lmId = selectedFilter.split(":")[1];
      if (!allowedRepIds.includes(lmId)) return [];
      const { allIds } = _getLmTeamIds(lmId, allUsers);
      return lineScopedTargets.filter((t) => allIds.includes(t.repId));
    }
    return lineScopedTargets;
  };

  if (period.toLowerCase() === "am") {
    const allHosps = getMockHospitals();
    if (targetLabel) targetLabel.textContent = "Hospital";
    if (selectedFilter && selectedFilter.startsWith("vacant:")) {
      options = filterVacantTargets(allHosps);
    } else if (role === "product_manager") {
      options = filterPmTargets(allHosps);
    } else if (!isModalManager) {
      if (role === "medical_rep") {
        const repAreas = window.store && window.store.areas ? window.store.areas.getByRep(currentUser.id) : [];
        const repAreaIds = repAreas.map((a) => a.id);
        options = allHosps.filter((h) => h.areaId && repAreaIds.includes(h.areaId));
      } else {
        options = [];
      }
    } else if (allowedRepIds) {
      options = allHosps.filter((h) => allowedRepIds.includes(h.repId));
    } else {
      options = allHosps;
    }
  } else if (period.toLowerCase() === "pharmacy") {
    const allPharms = getMockPharmacies();
    if (targetLabel) targetLabel.textContent = "Pharmacy";
    if (selectedFilter && selectedFilter.startsWith("vacant:")) {
      options = filterVacantTargets(allPharms);
    } else if (role === "product_manager") {
      options = filterPmTargets(allPharms);
    } else if (!isModalManager) {
      if (role === "medical_rep") {
        const repAreas = window.store && window.store.areas ? window.store.areas.getByRep(currentUser.id) : [];
        const repAreaIds = repAreas.map((a) => a.id);
        options = allPharms.filter((p) => p.areaId && repAreaIds.includes(p.areaId));
      } else {
        options = [];
      }
    } else if (allowedRepIds) {
      options = allPharms.filter((p) => allowedRepIds.includes(p.repId));
    } else {
      options = allPharms;
    }
  } else {
    if (targetLabel) targetLabel.textContent = "Doctor";
    const allDocs = getMockDoctors();

    const inactiveUserIds = allUsers
      .filter((u) => u.status === "Inactive")
      .map((u) => u.id);

    if (!isModalManager) {
      if (role === "medical_rep") {
        const repAreas = window.store && window.store.areas ? window.store.areas.getByRep(currentUser.id) : [];
        const repAreaIds = repAreas.map((a) => a.id);
        options = allDocs.filter((d) => d.areaId && repAreaIds.includes(d.areaId));
      } else {
        options = [];
      }
    } else if (selectedFilter && selectedFilter.startsWith("vacant:")) {
      options = filterVacantTargets(allDocs);
    } else if (selectedFilter === "vacant") {
      if (role === "district_manager") {
        const myRepIds = allUsers.filter((u) => u.managerId === currentUser.id || u.dmId === currentUser.id).map((u) => u.id);
        const myInactiveRepIds = myRepIds.filter((id) => inactiveUserIds.includes(id));
        const dmAreaIds = allAreas
          .filter((a) => {
            const mgrId = typeof window.getAreaManagerId === "function" ? window.getAreaManagerId(a) : (a.managerId || a.dmId);
            return mgrId === currentUser.id;
          })
          .map((a) => a.id);
        options = allDocs.filter((d) => (!d.repId && d.areaId && dmAreaIds.includes(d.areaId)) || myInactiveRepIds.includes(d.repId));
      } else if (role === "line_manager") {
        const { dmIds, repIds } = _getLmTeamIds(currentUser.id, allUsers);
        const myTeamRepIds = [...dmIds, ...repIds];
        const myInactiveRepIds = myTeamRepIds.filter((id) => inactiveUserIds.includes(id));
        const lmAreaIds = allAreas
          .filter((a) => {
            const mgrId = typeof window.getAreaManagerId === "function" ? window.getAreaManagerId(a) : (a.managerId || a.dmId);
            return dmIds.includes(mgrId) || mgrId === currentUser.id;
          })
          .map((a) => a.id);
        options = allDocs.filter((d) => (!d.repId && d.areaId && lmAreaIds.includes(d.areaId)) || myInactiveRepIds.includes(d.repId));
      } else if (role === "product_manager") {
        options = pmLineIds.length > 0
          ? allDocs.filter((d) => (!d.repId || inactiveUserIds.includes(d.repId)) && pmLineIds.some((lId) => doctorMatchesLine(d, lId, allAreas)))
          : [];
      } else if (role === "business_unit") {
        const buLineIds = _getUserEffectiveLineIds(currentUserObj);
        const buSubIds = new Set((window.getAllSubordinates ? window.getAllSubordinates(currentUser.id) : []).map((u) => u.id));
        buSubIds.add(currentUser.id);
        const buAreaIds = allAreas
          .filter((a) => {
            const mgrId = typeof window.getAreaManagerId === "function" ? window.getAreaManagerId(a) : (a.managerId || a.dmId);
            return buSubIds.has(mgrId) || (a.repId && buSubIds.has(a.repId));
          })
          .map((a) => a.id);
        options = buLineIds.length > 0
          ? allDocs.filter((d) => ((!d.repId && d.areaId && buAreaIds.includes(d.areaId)) || (inactiveUserIds.includes(d.repId) && buSubIds.has(d.repId))) && buLineIds.some((lId) => doctorMatchesLine(d, lId, allAreas)))
          : [];
      } else {
        options = allDocs.filter((d) => !d.repId || inactiveUserIds.includes(d.repId));
      }
    } else if (role === "district_manager") {
      const myRepIds = allUsers.filter((u) => u.managerId === currentUser.id || u.dmId === currentUser.id).map((u) => u.id);
      const dmAllowedIds = [...myRepIds, currentUser.id];
      const dmAreaIds = allAreas
        .filter((a) => {
          const mgrId = typeof window.getAreaManagerId === "function" ? window.getAreaManagerId(a) : (a.managerId || a.dmId);
          return mgrId === currentUser.id;
        })
        .map((a) => a.id);
      if (!selectedFilter || selectedFilter === "all") {
        options = allDocs.filter((d) => dmAllowedIds.includes(d.repId) || (!d.repId && d.areaId && dmAreaIds.includes(d.areaId)));
      } else {
        const cleanSel = selectedFilter.startsWith("rep:") ? selectedFilter.split(":")[1] : selectedFilter;
        options = dmAllowedIds.includes(cleanSel) ? allDocs.filter((d) => d.repId === cleanSel) : [];
      }
    } else if (role === "line_manager") {
      const { dmIds, allIds: allowedTeamIds } = _getLmTeamIds(currentUser.id, allUsers);
      const lmAreaIds = allAreas
        .filter((a) => {
          const mgrId = typeof window.getAreaManagerId === "function" ? window.getAreaManagerId(a) : (a.managerId || a.dmId);
          return dmIds.includes(mgrId) || mgrId === currentUser.id;
        })
        .map((a) => a.id);

      if (!selectedFilter || selectedFilter === "all") {
        options = allDocs.filter((d) => allowedTeamIds.includes(d.repId) || (!d.repId && d.areaId && lmAreaIds.includes(d.areaId)));
      } else if (selectedFilter.startsWith("dm:")) {
        const dmId = selectedFilter.split(":")[1];
        if (!allowedTeamIds.includes(dmId)) {
          options = [];
        } else {
          const dmRepIds = allUsers.filter((u) => u.managerId === dmId || u.dmId === dmId).map((u) => u.id);
          const allowed = [dmId, ...dmRepIds];
          options = allDocs.filter((d) => allowed.includes(d.repId));
        }
      } else if (selectedFilter.startsWith("rep:")) {
        const repId = selectedFilter.split(":")[1];
        options = allowedTeamIds.includes(repId) ? allDocs.filter((d) => d.repId === repId) : [];
      } else {
        options = allowedTeamIds.includes(selectedFilter) ? allDocs.filter((d) => d.repId === selectedFilter) : [];
      }
    } else if (role === "business_unit") {
      const myLMs = allUsers.filter((u) => u.managerId === currentUser.id && normRoleFn(u) === "line_manager");
      const myLmIds = myLMs.map((u) => u.id);
      const myDownstream = window.getAllSubordinates ? window.getAllSubordinates(currentUser.id) : [];
      const allowedTeamIds = Array.from(new Set([currentUser.id, ...myLmIds, ...myDownstream.map((u) => u.id)]));
      const buAreaIds = allAreas
        .filter((a) => {
          const mgrId = typeof window.getAreaManagerId === "function" ? window.getAreaManagerId(a) : (a.managerId || a.dmId);
          return allowedTeamIds.includes(mgrId) || (a.repId && allowedTeamIds.includes(a.repId));
        })
        .map((a) => a.id);

      if (!selectedFilter || selectedFilter === "all") {
        options = allDocs.filter((d) => allowedTeamIds.includes(d.repId) || (!d.repId && d.areaId && buAreaIds.includes(d.areaId)));
      } else if (selectedFilter.startsWith("lm:")) {
        const lmId = selectedFilter.split(":")[1];
        if (!allowedTeamIds.includes(lmId)) {
          options = [];
        } else {
          const { allIds: lmAllowed } = _getLmTeamIds(lmId, allUsers);
          options = allDocs.filter((d) => lmAllowed.includes(d.repId));
        }
      } else if (selectedFilter.startsWith("dm:")) {
        const dmId = selectedFilter.split(":")[1];
        if (!allowedTeamIds.includes(dmId)) {
          options = [];
        } else {
          const dmRepIds = allUsers.filter((u) => u.managerId === dmId || u.dmId === dmId).map((u) => u.id);
          const allowed = [dmId, ...dmRepIds];
          options = allDocs.filter((d) => allowed.includes(d.repId));
        }
      } else {
        options = allDocs.filter((d) => allowedTeamIds.includes(d.repId));
      }
    } else if (role === "product_manager") {
      if (!selectedFilter || selectedFilter === "all") {
        options = filterPmTargets(allDocs);
      } else if (selectedFilter.startsWith("rep:") || selectedFilter.startsWith("dm:") || selectedFilter.startsWith("lm:")) {
        options = filterPmTargets(allDocs);
      } else {
        options = (pmLineIds.length > 0 && allowedRepIds.includes(selectedFilter))
          ? allDocs.filter((d) => d.repId === selectedFilter && pmLineIds.some((lId) => doctorMatchesLine(d, lId, allAreas)))
          : [];
      }
    } else if (isOpenRole) {
      if (!selectedFilter || selectedFilter === "all") {
        options = allDocs;
      } else if (selectedFilter.startsWith("lm:")) {
        const lmId = selectedFilter.split(":")[1];
        const { allIds: lmAllowed } = _getLmTeamIds(lmId, allUsers);
        options = allDocs.filter((d) => lmAllowed.includes(d.repId));
      } else if (selectedFilter.startsWith("dm:")) {
        const dmId = selectedFilter.split(":")[1];
        const dmRepIds = allUsers.filter((u) => u.managerId === dmId || u.dmId === dmId).map((u) => u.id);
        const allowed = [dmId, ...dmRepIds];
        options = allDocs.filter((d) => allowed.includes(d.repId));
      } else if (selectedFilter.startsWith("rep:")) {
        const repId = selectedFilter.split(":")[1];
        options = allDocs.filter((d) => d.repId === repId);
      } else {
        options = allDocs;
      }
    } else {
      options = [];
    }
  }

  const activeLineId = document.getElementById("filterLine")?.value || "all";
  if (activeLineId !== "all") {
    options = options.filter((target) => doctorMatchesLine(target, activeLineId, allAreas));
  }

  if (options.length === 0) {
    const emptyOpt = document.createElement("option");
    emptyOpt.value = "";
    emptyOpt.textContent = "-- No targets found --";
    emptyOpt.disabled = true;
    emptyOpt.selected = true;
    targetSelect.appendChild(emptyOpt);
    return;
  }

  options.sort(window.sortBilingualByName || ((a, b) => {
    const nA = (a.name || a.nameAr || "").trim();
    const nB = (b.name || b.nameAr || "").trim();
    return nA.localeCompare(nB, ["en", "ar"], { numeric: true, sensitivity: "base" });
  }));

  options.forEach((opt) => {
    const o = document.createElement("option");
    o.value = opt.id;
    const displayName = opt.name || opt.nameAr || "";
    o.textContent = displayName;
    targetSelect.appendChild(o);
  });

  // Pharmacies are strictly exempt from GPS tracking & location validation
  const gpsSec = document.getElementById("visitGpsSection");
  if (gpsSec) {
    if (period.toLowerCase() === "pharmacy") {
      gpsSec.style.display = "none";
    } else {
      const companySettings = (window.store && window.store.companySettings)
        ? window.store.companySettings.get()
        : { requireGpsValidation: true, gpsMaxDistanceMeters: 200 };
      const isActualModal = document.getElementById("visitModal")?.dataset.source === "actual";
      if (companySettings.requireGpsValidation && isActualModal) {
        gpsSec.style.display = "block";
      } else {
        gpsSec.style.display = "none";
      }
    }
  }
}

function toggleDoubleVisit() {
  const checked = document.querySelector('input[name="visitType"]:checked');
  const doubleSection = document.getElementById("doubleManagerSection");
  if (checked && doubleSection) {
    doubleSection.style.display = checked.value === "double" ? "block" : "none";
  }
}

function openCompleteModal(visitId) {
  currentEditVisitId = visitId;
  lastCapturedGpsResult = null;
  const visit = getLiveVisits().find((v) => v.id === visitId);
  if (!visit) return;
  const editSelectedProds = (visit.productIds && visit.productIds.length > 0) ? visit.productIds : (visit.products || []);
  populateVisitProducts(editSelectedProds, visit.repId);
  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const trans = visitTranslations[lang] || visitTranslations.en;
  document.getElementById("visitModalTitle").innerText =
    trans.modalCompleteVisit;

  const saveBtn = document.getElementById("btnSaveVisit") || document.querySelector("#visitModal button[onclick*='saveVisit']");
  if (saveBtn) {
    saveBtn.disabled = false;
    saveBtn.innerText = "Complete Visit";
  }
  const checkGpsBtn = document.getElementById("btnCheckMyGps");
  if (checkGpsBtn) checkGpsBtn.disabled = false;

  const dateInput = document.getElementById("visitDate");
  const liveTodayStr = (window.getSystemTodayStr && window.getSystemTodayStr()) || _getLocalDateStr(new Date());
  const twoDaysAgoStr = getTwoDaysAgoStr();
  if (dateInput) {
    dateInput.max = liveTodayStr;
    dateInput.min = twoDaysAgoStr;
    if (visit.date && visit.date >= twoDaysAgoStr && visit.date <= liveTodayStr) {
      dateInput.value = visit.date;
    } else {
      dateInput.value = liveTodayStr;
    }
  }
  const timeInput = document.getElementById("visitTime");
  if (timeInput) {
    const now = (window.getSystemDate && window.getSystemDate()) || new Date();
    timeInput.value = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  }
  updateVisitModalDayDisplay();

  const insertionMeta = document.getElementById("visitInsertionMetaContainer");
  const insDateEl = document.getElementById("visitInsertionDateDisplay");
  const insTimeEl = document.getElementById("visitInsertionTimeDisplay");
  if (insertionMeta) {
    insertionMeta.style.display = "block";
    const now = (window.getSystemDate && window.getSystemDate()) || new Date();
    const curDate = _getLocalDateStr(now);
    const curTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    if (insDateEl) insDateEl.innerText = `${curDate} (Auto on Complete)`;
    if (insTimeEl) insTimeEl.innerText = `${curTime} (Auto on Complete)`;
  }

  const periodValue =
    visit.targetType === "pharmacy" ||
    (visit.doctorId && String(visit.doctorId).startsWith("pharm"))
      ? "pharmacy"
      : (visit.period || "pm").toLowerCase();

  const periodEl = document.querySelector(
    `input[name="visitPeriod"][value="${periodValue}"]`,
  );
  if (periodEl) periodEl.checked = true;
  setupModalTargetFilter();
  updateTargetOptions();

  const visitTargetEl = document.getElementById("visitTarget");
  if (visitTargetEl) {
    if (visit.doctorId && !Array.from(visitTargetEl.options).some((o) => o.value === visit.doctorId)) {
      const preservedOpt = document.createElement("option");
      preservedOpt.value = visit.doctorId;
      preservedOpt.textContent = visit.doctorName || visit.doctorId;
      visitTargetEl.appendChild(preservedOpt);
    }
    visitTargetEl.value = visit.doctorId || "";
  }

  if (visit.visitType) {
    const typeEl = document.querySelector(
      `input[name="visitType"][value="${visit.visitType}"]`,
    );
    if (typeEl) typeEl.checked = true;
  } else {
    const singleRadio = document.querySelector('input[name="visitType"][value="single"]');
    if (singleRadio) singleRadio.checked = true;
  }
  toggleDoubleVisit();

  const compList = visit.doubleWithUserName
    ? visit.doubleWithUserName.split(", ")
    : [];
  populateVisitCompanions(visit.repId || currentUser?.id, compList);

  const commentInput = document.getElementById("visitComment");
  if (commentInput) commentInput.value = visit.comment || "";
  const samplesInput = document.getElementById("visitGiveawaySamples");
  if (samplesInput) samplesInput.value = visit.giveawaySamples || "";

  const modal = document.getElementById("visitModal");
  if (modal) {
    modal.dataset.source = "plan";
    modal.classList.add("active");
    modal.style.display = "flex";
  }

  const companySettings = (window.store && window.store.companySettings)
    ? window.store.companySettings.get()
    : { requireGpsValidation: true, gpsMaxDistanceMeters: 200 };
  const isGpsActive = !!companySettings.requireGpsValidation;

  const isPharmComplete = visit.targetType === "pharmacy" || (visit.period || "").toLowerCase() === "pharmacy" || (visit.doctorId && String(visit.doctorId).startsWith("pharm"));
  const gpsSec = document.getElementById("visitGpsSection");
  if (gpsSec) {
    const showGps = isGpsActive && !isPharmComplete;
    gpsSec.style.display = showGps ? "block" : "none";
    if (showGps) triggerManualGpsCheck();
  }
}

function closeVisitModal() {
  lastCapturedGpsResult = null;
  const modal = document.getElementById("visitModal");
  if (modal) {
    modal.classList.remove("active");
    modal.style.display = "none";
  }
  const insertionMeta = document.getElementById("visitInsertionMetaContainer");
  if (insertionMeta) insertionMeta.style.display = "none";
  const saveBtn = document.getElementById("btnSaveVisit") || document.querySelector("#visitModal button[onclick*='saveVisit']");
  if (saveBtn) {
    saveBtn.disabled = false;
    const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
    saveBtn.innerText = "Save Visit";
  }
}

function saveVisit() {
  const _allowedLogRoles = ["admin", "business_unit", "line_manager", "district_manager", "medical_rep"];
  if (!currentUser || !currentUser.id || !_allowedLogRoles.includes(currentUserRole)) {
    if (typeof showToast === "function") showToast("Permission Denied: You do not have permission to save visits.", "error");
    return;
  }
  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const saveBtn = document.getElementById("btnSaveVisit") || document.querySelector("#visitModal button[onclick*='saveVisit']");
  if (saveBtn) {
    if (saveBtn.disabled) return;
    saveBtn.disabled = true;
    saveBtn.innerText = "Saving... ⏳";
  }

  const resetSaveBtn = () => {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.innerText = "Save Visit";
    }
  };

  try {
    _saveVisitInner(lang, resetSaveBtn);
  } catch (err) {
    console.error("Error saving visit:", err);
    resetSaveBtn();
    if (typeof showToast === "function") showToast("Failed to save visit. Please try again.", "error");
  }
}

function _saveVisitInner(lang, resetSaveBtn) {

  const todayStrNow = getTodayStr();
  const timeInput = document.getElementById("visitTime");
  const visitTime = timeInput && timeInput.value ? timeInput.value : "11:00";
  const dateInput = document.getElementById("visitDate");
  const visitDate = dateInput && dateInput.value ? dateInput.value : todayStrNow;

  // Anti-Timestamp Tampering Check
  let isTimeTampered = false;
  let clockDriftMinutes = 0;
  if (window.NetworkTime && typeof window.NetworkTime.checkTampering === "function") {
    const timeCheck = window.NetworkTime.checkTampering(5);
    if (timeCheck.isTampered) {
      isTimeTampered = true;
      clockDriftMinutes = timeCheck.driftMinutes;
      const driftText = Math.abs(timeCheck.driftMinutes) + " min";
      const msg = `Security Notice: Device clock out of sync (${driftText}). Visit stamped with official network time.`;
      if (typeof showToast === "function") {
        showToast(msg, "warning");
      }
    }
  }
  const modalSource =
    document.getElementById("visitModal").dataset.source || "actual";

  if (modalSource === "plan" && !currentEditVisitId) {
    if (visitDate < todayStrNow) {
      resetSaveBtn();
      const msg = "Cannot plan visits in the past. Please select today or a future date.";
      showToast(msg, "warning");
      return;
    }
  } else {
    const twoDaysAgoStr = getTwoDaysAgoStr();
    if (visitDate > todayStrNow) {
      resetSaveBtn();
      const msg = "Cannot log an actual visit in a future date.";
      showToast(msg, "warning");
      return;
    }
    const minBacklogDate = (typeof window.getVisitBacklogMinDateStr === "function")
      ? window.getVisitBacklogMinDateStr()
      : twoDaysAgoStr;
    const limitDays = (typeof window.getVisitBacklogLimitDays === "function")
      ? window.getVisitBacklogLimitDays()
      : 2;

    if (visitDate < minBacklogDate) {
      resetSaveBtn();
      const msg = limitDays === 0
        ? "Company policy requires same-day visit logging only."
        : `Company policy does not allow logging visits older than ${limitDays} day(s).`;
      showToast(msg, "warning");
      return;
    }
  }

  const targetRepId = currentEditVisitId
    ? (getLiveVisits().find((v) => v.id === currentEditVisitId)?.repId || currentUser.id)
    : currentUser.id;

  const dateCheck = checkVisitDateAllowed(visitDate, targetRepId, lang);
  if (!dateCheck.allowed) {
    resetSaveBtn();
    showToast(dateCheck.message, "warning");
    return;
  }

  // SFE Audit Check: Prevent time conflicts / enforce minimum buffer between visits when GPS is active
  const timeConflict = checkVisitTimeConflict(targetRepId, visitDate, visitTime, currentEditVisitId);
  if (timeConflict.hasConflict) {
    resetSaveBtn();
    const conflictingTarget = timeConflict.conflictingVisit.doctorName || timeConflict.conflictingVisit.doctorId || "";
    const conflictingTime = timeConflict.conflictingVisit.time || visitTime;
    let conflictMsg;
    if (timeConflict.exactMatch) {
      conflictMsg = `A visit is already recorded at the exact same time (${visitTime}) for another target (${conflictingTarget}). Please adjust visit time.`;
    } else {
      conflictMsg = `Minimum time between visits must be at least ${timeConflict.minRequired} minutes when location tracking is active. Another visit exists at (${conflictingTime}) for (${conflictingTarget}).`;
    }
    showToast(conflictMsg, "warning");
    return;
  }

  const typeChecked = document.querySelector('input[name="visitType"]:checked');
  const visitType = typeChecked ? typeChecked.value : "single";
  let doubleWithUserName = "";
  let doubleWithUserId = null;
  let doubleWithUserIds = [];

  if (visitType === "double") {
    const companionCbs = Array.from(
      document.querySelectorAll('#visitManagersGroup input[name="doubleCompanion"]:checked'),
    );
    if (companionCbs.length === 0) {
      resetSaveBtn();
      const msg = "Please select at least one companion for the double visit.";
      showToast(msg, "warning");
      return;
    }
    doubleWithUserName = companionCbs.map((cb) => cb.value).join(", ");
    const allUsers = (window.MASTER_DATA && window.MASTER_DATA.users) || [];
    doubleWithUserIds = companionCbs.map((cb) => {
      if (cb.dataset && cb.dataset.userId) return cb.dataset.userId;
      const m = allUsers.find((u) => cb.value.includes(u.name));
      return m ? m.id : null;
    }).filter(Boolean);
    doubleWithUserId = doubleWithUserIds[0] || null;

    for (const compId of doubleWithUserIds) {
      const compCheck = checkVisitDateAllowed(visitDate, compId, lang);
      if (!compCheck.allowed) {
        resetSaveBtn();
        const cMsg = `The companion selected for this double visit has a registered leave or holiday on this date (${visitDate}).`;
        showToast(cMsg, "warning");
        return;
      }
      try {
        const rawAcc = localStorage.getItem("pharma_dm_accompaniments");
        if (rawAcc) {
          const accMap = JSON.parse(rawAcc);
          const bookedRep = accMap && accMap[compId] ? accMap[compId][visitDate] : null;
          if (bookedRep && bookedRep !== targetRepId) {
            resetSaveBtn();
            showToast(`Companion is already booked with another rep on ${visitDate}.`, "warning");
            return;
          }
        }
      } catch (e) {}
    }
  }

  const syncDoubleAccompanimentSlot = (repIdForSlot, dateForSlot, newCompIds, prevCompIds, prevDate) => {
    try {
      const storageKey = "pharma_dm_accompaniments";
      const raw = localStorage.getItem(storageKey);
      const cached = raw ? JSON.parse(raw) : {};
      let changed = false;

      const toIdList = (val) => Array.isArray(val) ? val.filter(Boolean) : (val ? [val] : []);
      const newIds = toIdList(newCompIds);
      const prevIds = toIdList(prevCompIds);
      const newIdSet = new Set(newIds);

      if (prevIds.length > 0 && prevDate) {
        const liveList = getLiveVisits();
        prevIds.forEach((prevCompId) => {
          if (newIdSet.has(prevCompId) && prevDate === dateForSlot) return;
          const stillHasDouble = liveList.some(
            (item) =>
              item.date === prevDate &&
              item.repId === repIdForSlot &&
              (item.doubleWithUserId === prevCompId || (Array.isArray(item.doubleWithUserIds) && item.doubleWithUserIds.includes(prevCompId))) &&
              item.status !== "rejected" &&
              item.status !== "missed",
          );
          if (!stillHasDouble && cached[prevCompId] && cached[prevCompId][prevDate] === repIdForSlot) {
            delete cached[prevCompId][prevDate];
            if (Object.keys(cached[prevCompId]).length === 0) delete cached[prevCompId];
            changed = true;
          }
        });
      }

      if (newIds.length > 0 && dateForSlot && repIdForSlot) {
        newIds.forEach((newCompId) => {
          if (!cached[newCompId]) cached[newCompId] = {};
          if (cached[newCompId][dateForSlot] !== repIdForSlot) {
            cached[newCompId][dateForSlot] = repIdForSlot;
            changed = true;
          }
        });
      }

      if (changed) {
        localStorage.setItem(storageKey, JSON.stringify(cached));
        if (window.MASTER_DATA) {
          window.MASTER_DATA.dmAccompaniments = cached;
          if (typeof window.saveDataToStorage === "function") window.saveDataToStorage();
        }
      }
    } catch (e) {}
  };

  const checkedBoxes = Array.from(
    document.querySelectorAll('#visitProducts input[type="checkbox"]:checked'),
  );
  const selectedProductIds = checkedBoxes.map((cb) => cb.value);
  const selectedProductNames = checkedBoxes.map((cb) => cb.dataset.name || cb.value);

  const giveawaySamples = document.getElementById("visitGiveawaySamples")?.value.trim() || "";
  const commentValue = document.getElementById("visitComment")?.value || "";

  if (currentEditVisitId) {
    const visit = getLiveVisits().find((v) => v.id === currentEditVisitId);
    if (!visit) {
      resetSaveBtn();
      return;
    }
    const canModifyVisit =
      visit.repId === currentUser.id ||
      currentUserRole === "admin";
    if (!canModifyVisit) {
      resetSaveBtn();
      showToast("Permission Denied: You can only complete or update your own visits.", "error");
      return;
    }
    const editVisitStatus = String(visit.status || "").toLowerCase();
    if (currentUserRole !== "admin" && editVisitStatus !== "planned" && editVisitStatus !== "approved") {
      resetSaveBtn();
      showToast("Only approved planned visits can be completed.", "warning");
      return;
    }

    const prevDoubleCompIds = (Array.isArray(visit.doubleWithUserIds) && visit.doubleWithUserIds.length > 0)
      ? visit.doubleWithUserIds
      : (visit.doubleWithUserId ? [visit.doubleWithUserId] : []);
    const prevVisitDate = visit.date || null;

    if (visitDate !== prevVisitDate && visit.doctorId && typeof isDoctorAlreadyVisitedToday === "function") {
      if (isDoctorAlreadyVisitedToday(visit.doctorId, visitDate, visit.repId || currentUser.id, visit.id)) {
        resetSaveBtn();
        showToast("A visit for this account already exists on the selected date.", "warning");
        return;
      }
    }

    const nowStamp = (window.NetworkTime && window.NetworkTime.now)
      ? window.NetworkTime.now()
      : ((window.getSystemDate && window.getSystemDate()) || new Date());

    const isPharmVisit =
      visit.targetType === "pharmacy" ||
      (visit.period || "").toLowerCase() === "pharmacy" ||
      (visit.doctorId && String(visit.doctorId).startsWith("pharm"));

    const companySettings = (window.store && window.store.companySettings)
      ? window.store.companySettings.get()
      : { requireGpsValidation: true, gpsMaxDistanceMeters: 200 };

    const finalizeEdit = (gpsPayload) => {
      resetSaveBtn();
      if (!visit.planId && visit.source === "plan") {
        visit.planId = "plan_" + (visit.id || Date.now());
      }
      visit.status = "completed";
      visit.date = visitDate;
      visit.time = visitTime;
      if (isTimeTampered) {
        visit.timeTampered = true;
        visit.clockDriftMinutes = clockDriftMinutes;
        visit.verifiedNetworkTime = nowStamp.toISOString();
      }
      visit.insertionDate = _getLocalDateStr(nowStamp);
      visit.insertionTime = `${String(nowStamp.getHours()).padStart(2, "0")}:${String(nowStamp.getMinutes()).padStart(2, "0")}`;
      visit.completedAt = nowStamp.toISOString();
      if (!visit.createdAt) visit.createdAt = nowStamp.toISOString();
      visit.entryDate = visit.insertionDate;
      visit.comment = commentValue;
      visit.giveawaySamples = giveawaySamples;
      visit.visitType = visitType;
      visit.doubleWithUserName = doubleWithUserName;
      if (visitType === "double" && doubleWithUserId) {
        visit.doubleWithUserId = doubleWithUserId;
        visit.doubleWithUserIds = doubleWithUserIds;
      } else {
        delete visit.doubleWithUserId;
        delete visit.doubleWithUserIds;
      }
      visit.productIds = selectedProductIds;
      visit.products = selectedProductNames;
      if (isPharmVisit) {
        visit.targetType = "pharmacy";
        visit.period = "pharmacy";
      }
      const isCurrentlyOffline = !navigator.onLine;
      if (isCurrentlyOffline) {
        visit.isOffline = true;
        if (!visit.offlineLoggedAt) visit.offlineLoggedAt = nowStamp.toISOString();
        visit.syncedToCloud = false;
      } else {
        visit.isOffline = false;
      }
      if (gpsPayload) {
        visit.gpsStatus = gpsPayload.status;
        if (gpsPayload.distanceMeters != null) visit.distanceMeters = gpsPayload.distanceMeters;
        if (gpsPayload.deviceLat != null) visit.deviceLat = gpsPayload.deviceLat;
        if (gpsPayload.deviceLng != null) visit.deviceLng = gpsPayload.deviceLng;
        if (gpsPayload.targetLat != null) visit.targetLat = gpsPayload.targetLat;
        if (gpsPayload.targetLng != null) visit.targetLng = gpsPayload.targetLng;
      }
      if (window.store && window.store.visits && typeof window.store.visits.update === "function") {
        window.store.visits.update(visit.id, visit);
        getLiveVisits();
      } else {
        persistVisits();
      }
      syncDoubleAccompanimentSlot(
        visit.repId || currentUser.id,
        visit.date,
        visitType === "double" ? doubleWithUserIds : [],
        prevDoubleCompIds,
        prevVisitDate,
      );
      closeVisitModal();
      renderVisits(true);
      const successMsg = isCurrentlyOffline
        ? "Visit saved locally offline with GPS. It will automatically sync once online."
        : "Visit saved successfully.";
      showToast(successMsg, isCurrentlyOffline ? "info" : "success");
    };

    if (companySettings.requireGpsValidation && !isPharmVisit) {
      captureVisitLocation((loc) => {
        let gpsPayload = { status: "permission_denied" };
        if (loc.status === "obtained" && loc.lat != null && loc.lng != null) {
          const allDocs = getMockDoctors();
          const allHosps = getMockHospitals();
          const allPharms = getMockPharmacies();
          const targetItem = allDocs.find((d) => d.id === visit.doctorId) || allHosps.find((h) => h.id === visit.doctorId) || allPharms.find((p) => p.id === visit.doctorId);
          if (targetItem && targetItem.lat != null && targetItem.lng != null) {
            const dist = calculateDistanceMeters(loc.lat, loc.lng, targetItem.lat, targetItem.lng);
            const maxDist = companySettings.gpsMaxDistanceMeters ?? 200;
            gpsPayload = dist === null
              ? { status: "no_target_coords", distanceMeters: null, deviceLat: loc.lat, deviceLng: loc.lng }
              : (dist <= maxDist
                ? { status: "in_range", distanceMeters: dist, deviceLat: loc.lat, deviceLng: loc.lng, targetLat: targetItem.lat, targetLng: targetItem.lng }
                : { status: "out_of_range", distanceMeters: dist, deviceLat: loc.lat, deviceLng: loc.lng, targetLat: targetItem.lat, targetLng: targetItem.lng });
          } else {
            gpsPayload = { status: "no_target_coords", distanceMeters: null, deviceLat: loc.lat, deviceLng: loc.lng };
          }
        }
        finalizeEdit(gpsPayload);
      });
    } else {
      finalizeEdit(null);
    }
    return;
  } else {
    const period =
      document.querySelector('input[name="visitPeriod"]:checked')?.value ||
      "pm";
    const targetSelect = document.getElementById("visitTarget");
    const targetId = targetSelect ? targetSelect.value : "";
    if (!targetId) {
      resetSaveBtn();
      showToast("Please select a target first", "warning");
      return;
    }

    // Duplicate check on same date for same rep (excluding rejected visits)
    if (isDoctorAlreadyVisitedToday(targetId, visitDate, currentUser.id, currentEditVisitId)) {
      resetSaveBtn();
      const msg = "A visit for this target is already logged or scheduled today. Duplicate visits to the same target on the same day are not allowed.";
      return showToast(msg, "warning");
    }

    let targetName =
      targetSelect.options[targetSelect.selectedIndex]?.text ||
      "Doctor/Hospital/Pharmacy";
    if (period.toLowerCase() === "pm") {
      const doc = getMockDoctors().find((d) => d.id === targetId);
      if (doc) targetName = doc.name;
    } else if (period.toLowerCase() === "am") {
      const hosp = getMockHospitals().find((h) => h.id === targetId);
      if (hosp) targetName = hosp.name;
    } else if (period.toLowerCase() === "pharmacy") {
      const pharm = getMockPharmacies().find((p) => p.id === targetId);
      if (pharm) targetName = pharm.name;
    }

    let assignedRepId = currentUser.id;
    const isPharmacy = period.toLowerCase() === "pharmacy";

    const allDocs = getMockDoctors();
    const allHosps = getMockHospitals();
    const allPharms = getMockPharmacies();
    const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
    const targetDoc = allDocs.find((d) => d.id === targetId) || allHosps.find((h) => h.id === targetId) || allPharms.find((p) => p.id === targetId);

    const activeFilterLine = document.getElementById("filterLine")?.value;
    let resolvedLineId = targetDoc ? targetDoc.lineId : undefined;
    if (!resolvedLineId && targetDoc && targetDoc.areaId) {
      const a = allAreas.find((x) => x.id === targetDoc.areaId);
      if (a && a.lineId) resolvedLineId = a.lineId;
    }
    if (!resolvedLineId && activeFilterLine && activeFilterLine !== "all") {
      resolvedLineId = activeFilterLine;
    }
    if (!resolvedLineId && typeof window.getUserLines === "function") {
      const repLines = window.getUserLines(assignedRepId);
      if (repLines.length > 0) resolvedLineId = repLines[0].id;
    }

    const nowStamp = (window.NetworkTime && window.NetworkTime.now)
      ? window.NetworkTime.now()
      : ((window.getSystemDate && window.getSystemDate()) || new Date());
    const insDate = _getLocalDateStr(nowStamp);
    const insTime = `${String(nowStamp.getHours()).padStart(2, "0")}:${String(nowStamp.getMinutes()).padStart(2, "0")}`;

    const plansWfSingle = (window.WorkflowEngine && typeof window.WorkflowEngine.getWorkflows === "function")
      ? window.WorkflowEngine.getWorkflows().plans
      : null;
    const requirePlanApprovalSingle = !plansWfSingle || plansWfSingle.requireDm !== false || Boolean(plansWfSingle.requireLm) || Boolean(plansWfSingle.requireBu);

    const newVisit = {
      id: typeof window.genId === "function" ? window.genId("v") : ("v_" + Date.now()),
      repId: assignedRepId,
      lineId: resolvedLineId,
      areaId: targetDoc ? targetDoc.areaId : undefined,
      area: targetDoc ? (targetDoc.area || targetDoc.clinicAddress || targetDoc.address) : undefined,
      doctorId: targetId,
      doctorName: targetName,
      date: visitDate,
      time: visitTime,
      period: isPharmacy ? "pharmacy" : period,
      targetType: isPharmacy
        ? "pharmacy"
        : period.toLowerCase() === "am"
          ? "hospital"
          : "doctor",
      visitType: visitType,
      doubleWithUserName: doubleWithUserName,
      doubleWithUserId: (visitType === "double" && doubleWithUserId) ? doubleWithUserId : undefined,
      doubleWithUserIds: (visitType === "double" && doubleWithUserIds.length > 0) ? doubleWithUserIds : undefined,
      productIds: selectedProductIds,
      products: selectedProductNames,
      comment: commentValue,
      giveawaySamples: giveawaySamples,
      status: modalSource === "plan" ? ((currentUserRole === "admin" || !requirePlanApprovalSingle) ? "planned" : "pending_approval") : "completed",
      timeTampered: isTimeTampered,
      clockDriftMinutes: clockDriftMinutes,
      verifiedNetworkTime: nowStamp.toISOString(),
      source: modalSource,
      createdAt: nowStamp.toISOString(),
      insertionDate: insDate,
      insertionTime: insTime,
      entryDate: insDate,
    };

    const finalizeNewSave = (gpsPayload) => {
      resetSaveBtn();
      const isCurrentlyOffline = !navigator.onLine;
      if (isCurrentlyOffline) {
        newVisit.isOffline = true;
        newVisit.offlineLoggedAt = nowStamp.toISOString();
        newVisit.syncedToCloud = false;
      } else {
        newVisit.syncedToCloud = true;
      }
      if (gpsPayload) {
        newVisit.gpsStatus = gpsPayload.status;
        if (gpsPayload.distanceMeters != null) newVisit.distanceMeters = gpsPayload.distanceMeters;
        if (gpsPayload.deviceLat != null) newVisit.deviceLat = gpsPayload.deviceLat;
        if (gpsPayload.deviceLng != null) newVisit.deviceLng = gpsPayload.deviceLng;
        if (gpsPayload.targetLat != null) newVisit.targetLat = gpsPayload.targetLat;
        if (gpsPayload.targetLng != null) newVisit.targetLng = gpsPayload.targetLng;
      }
      if (window.store && window.store.visits && typeof window.store.visits.add === "function") {
        window.store.visits.add(newVisit);
        getLiveVisits();
      } else {
        getLiveVisits();
        demoVisits.unshift(newVisit);
        persistVisits();
      }
      if (visitType === "double" && doubleWithUserIds.length > 0) {
        syncDoubleAccompanimentSlot(assignedRepId, visitDate, doubleWithUserIds, [], null);
      }
      closeVisitModal();
      renderVisits(true);

      const successMsg = modalSource === "plan"
        ? "Visit planned and submitted for approval successfully."
        : (isCurrentlyOffline
            ? "Visit saved locally offline with GPS. It will automatically sync once online."
            : "Visit saved successfully.");
      showToast(successMsg, isCurrentlyOffline ? "info" : "success");
    };

    const companySettings = (window.store && window.store.companySettings)
      ? window.store.companySettings.get()
      : { requireGpsValidation: true, gpsMaxDistanceMeters: 200 };

    const isNewPharmVisit = (period || "").toLowerCase() === "pharmacy" || (targetId && String(targetId).startsWith("pharm"));
    if (modalSource === "actual" && companySettings.requireGpsValidation && !isNewPharmVisit) {
      captureVisitLocation((loc) => {
        let gpsPayload = { status: "permission_denied" };
        if (loc.status === "obtained" && loc.lat != null && loc.lng != null) {
          const allDocs = getMockDoctors();
          const allHosps = getMockHospitals();
          const allPharms = getMockPharmacies();
          const targetItem = allDocs.find((d) => d.id === targetId) || allHosps.find((h) => h.id === targetId) || allPharms.find((p) => p.id === targetId);
          if (targetItem && targetItem.lat != null && targetItem.lng != null) {
            const dist = calculateDistanceMeters(loc.lat, loc.lng, targetItem.lat, targetItem.lng);
            const maxDist = companySettings.gpsMaxDistanceMeters ?? 200;
            gpsPayload = dist === null
              ? { status: "no_target_coords", distanceMeters: null, deviceLat: loc.lat, deviceLng: loc.lng }
              : (dist <= maxDist
                ? { status: "in_range", distanceMeters: dist, deviceLat: loc.lat, deviceLng: loc.lng, targetLat: targetItem.lat, targetLng: targetItem.lng }
                : { status: "out_of_range", distanceMeters: dist, deviceLat: loc.lat, deviceLng: loc.lng, targetLat: targetItem.lat, targetLng: targetItem.lng });
          } else {
            gpsPayload = { status: "no_target_coords", distanceMeters: null, deviceLat: loc.lat, deviceLng: loc.lng };
          }
        }
        finalizeNewSave(gpsPayload);
      });
    } else {
      finalizeNewSave(null);
    }
  }
}

// ============================================================================
// Section 9: Export Visits to CSV/Excel & Print
// ============================================================================
function exportVisitsToCSV() {
  const dateInput =
    document.getElementById("timelineDatePicker") ||
    document.getElementById("filterDate");
  const fDate = dateInput ? dateInput.value : null;
  const repSelect = document.getElementById("filterRep");
  const fRep = repSelect ? repSelect.value : "all";

  const fStatus = document.getElementById("filterStatus")?.value;
  const fPeriod = document.getElementById("filterPeriod")?.value;
  const fClass = document.getElementById("filterClass")?.value;
  const fArea = document.getElementById("timelineAreaFilter")?.value || "all";
  const fTimelinePeriod = document.getElementById("timelinePeriodFilter")?.value;
  const fTimelineStatus = document.getElementById("timelineStatusFilter")?.value;

  const allDocs = getMockDoctors();
  const allHosps = getMockHospitals();
  const allPharms = getMockPharmacies();
  const allAreas =
    (window.store && window.store.areas
      ? window.store.areas.getAll()
      : (window.MASTER_DATA && window.MASTER_DATA.areas)) || [];

  let filtered = getScopedVisits();

  let exportDate = null;

  if (fDate) {
    const exportDayOnly = confirm(
      `Do you want to export visits for the selected date (${fDate}) only?\n\n• Click (OK) to export visits for this date only.\n• Click (Cancel) to export all historical visits across all dates.`
    );
    if (exportDayOnly) {
      exportDate = fDate;
      filtered = filtered.filter((v) => v.date === fDate);
    }
  }

  // Status Filter (table or timeline filter)
  const activeStatus = (fStatus && fStatus !== "all") ? fStatus : (fTimelineStatus && fTimelineStatus !== "all" ? fTimelineStatus : null);
  if (activeStatus) {
    if (activeStatus === "completed" || activeStatus === "executed" || activeStatus === "actual") {
      filtered = filtered.filter((v) => v.source === "actual" || v.isActual || v.status === "completed");
    } else if (activeStatus === "planned" || activeStatus === "plan") {
      filtered = filtered.filter((v) => (v.source === "plan" || v.source === "planned") && !v.isActual && v.status !== "completed");
    } else {
      filtered = filtered.filter((v) => v.status === activeStatus);
    }
  }

  // Period Filter (table or timeline filter)
  const activePeriod = (fPeriod && fPeriod !== "all") ? fPeriod : (fTimelinePeriod && fTimelinePeriod !== "all" ? fTimelinePeriod : null);
  if (activePeriod) {
    if (activePeriod.toLowerCase() === "pharmacy") {
      filtered = filtered.filter(
        (v) =>
          v.targetType === "pharmacy" ||
          (v.period || "").toLowerCase() === "pharmacy" ||
          (v.doctorId && String(v.doctorId).startsWith("pharm")),
      );
    } else {
      filtered = filtered.filter((v) => {
        const isPharm =
          v.targetType === "pharmacy" ||
          (v.period || "").toLowerCase() === "pharmacy" ||
          (v.doctorId && String(v.doctorId).startsWith("pharm"));
        if (isPharm) return false;
        return (v.period || "pm").toLowerCase() === activePeriod.toLowerCase();
      });
    }
  }

  // Area Filter
  if (fArea && fArea !== "all") {
    const selAreaObj = allAreas.find((a) => a.id === fArea || a.name === fArea);
    const selAreaName = selAreaObj
      ? selAreaObj.name.toLowerCase().trim()
      : fArea.toLowerCase().trim();

    filtered = filtered.filter((v) => {
      if (v.areaId && v.areaId === fArea) return true;
      if (v.area && v.area.toLowerCase().trim() === selAreaName) return true;
      const target =
        allDocs.find((d) => d.id === v.doctorId || d.name === v.doctorName) ||
        allHosps.find((h) => h.id === v.doctorId || h.name === v.doctorName) ||
        allPharms.find((p) => p.id === v.doctorId || p.name === v.doctorName);
      if (target) {
        if (target.areaId && target.areaId === fArea) return true;
        if (target.area && target.area.toLowerCase().trim() === selAreaName) return true;
        if (selAreaName) {
          const addr = (target.clinicAddress || target.address || "").toLowerCase();
          if (addr.includes(selAreaName)) return true;
        }
      }
      return false;
    });
  }

  if (fClass && fClass !== "all") {
    filtered = filtered.filter((v) => {
      const doc = allDocs.find(
        (d) => d.name === v.doctorName || d.id === v.doctorId,
      );
      const hosp = allHosps.find(
        (h) => h.name === v.doctorName || h.id === v.doctorId,
      );
      if (fClass === "all_doctors") {
        return !!doc && (doc.class === "A" || doc.class === "B");
      }
      if (fClass === "hospital") {
        return (
          v.targetType !== "pharmacy" &&
          (v.period || "").toLowerCase() !== "pharmacy" &&
          (!!hosp ||
            (v.period && v.period.toLowerCase() === "am") ||
            (v.doctorId && v.doctorId.toString().startsWith("h")))
        );
      }
      if (fClass === "pharmacy") {
        return (
          v.targetType === "pharmacy" ||
          (v.period && v.period.toLowerCase() === "pharmacy") ||
          (v.doctorId && v.doctorId.toString().startsWith("pharm"))
        );
      }
      return doc && doc.class === fClass;
    });
  }

  const headers = [
    "Target Name",
    "Area",
    "Visit Day",
    "Visit Time",
    "Insertion Date",
    "Insertion Time",
    "Period",
    "Type",
    "Status",
    "Plan Status",
    "GPS Status",
    "Deviation (m)",
    "Rep",
    "Products",
    "Comment",
  ];

  const allUsersCsv = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users)) || [];
  const userNameMapCsv = new Map(allUsersCsv.map((u) => [u.id, u.name || u.id]));

  const dataRows = filtered.map((v) => {
    let areaName = v.area || "";
    if (!areaName) {
      const foundTarget =
        allDocs.find((d) => d.name === v.doctorName || d.id === v.doctorId) ||
        allHosps.find((h) => h.name === v.doctorName || h.id === v.doctorId) ||
        allPharms.find((p) => p.name === v.doctorName || p.id === v.doctorId);
      if (foundTarget) {
        areaName = foundTarget.area || "";
        if (!areaName && foundTarget.areaId) {
          const fa = allAreas.find((a) => a.id === foundTarget.areaId);
          if (fa) areaName = fa.name;
        }
      }
    }
    const insDate = v.insertionDate || (v.createdAt ? String(v.createdAt).slice(0, 10) : v.date) || "";
    const insTime = v.insertionTime || (v.createdAt ? new Date(v.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) : (v.time || "10:00")) || "";
    const prods = (window.getVisitDisplayProducts ? window.getVisitDisplayProducts(v) : (v.products || [])).join("; ");
    const planStatusLabel = getPlanStatusLabel(v);
    const gpsStatusLabel = v.gpsStatus || "none";
    const devMeters = v.distanceMeters != null ? Math.round(v.distanceMeters) : "";
    const repDisplay = v.repName || userNameMapCsv.get(v.repId) || v.repId || "";
    return [
      v.doctorName || "",
      areaName || "",
      v.date || "",
      v.time || "",
      insDate,
      insTime,
      (v.period || "").toUpperCase(),
      v.visitType || "single",
      v.status || "",
      planStatusLabel,
      gpsStatusLabel,
      devMeters,
      repDisplay,
      prods,
      v.comment || "",
    ];
  });

  // Include logged daily activities when exporting (skip if filtered strictly to pharmacy, planned-only, or specific area)
  if ((!activePeriod || activePeriod.toLowerCase() !== "pharmacy") && activeStatus !== "planned" && activeStatus !== "plan" && (!fArea || fArea === "all")) {
    const allowedExportUsers = new Set();
    const isRepCsv = currentUser && currentUser.id && (window.isRepRole ? window.isRepRole(currentUser) : currentUserRole === "medical_rep");
    if (!currentUser || !currentUser.id) {
      // Fail-closed
    } else if (!isManager || isRepCsv) {
      allowedExportUsers.add(currentUser.id);
    } else if (currentUserRole === "admin" || currentUserRole === "hr") {
      allUsersCsv.forEach((u) => { if (u && u.id) allowedExportUsers.add(u.id); });
      allowedExportUsers.add(currentUser.id);
    } else if (currentUserRole === "business_unit" || currentUserRole === "general_manager") {
      const subs = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(currentUser.id) : [];
      allowedExportUsers.add(currentUser.id);
      subs.forEach((su) => { if (su && su.id) allowedExportUsers.add(su.id); });
    } else if (currentUserRole === "line_manager") {
      _getLmTeamIds(currentUser.id, allUsersCsv).allIds.forEach((id) => allowedExportUsers.add(id));
    } else if (currentUserRole === "district_manager") {
      allowedExportUsers.add(currentUser.id);
      allUsersCsv.filter((u) => u.managerId === currentUser.id || u.dmId === currentUser.id).forEach((u) => allowedExportUsers.add(u.id));
    } else if (currentUserRole === "product_manager") {
      const pmLines = _getUserEffectiveLineIds(currentUser);
      if (pmLines.length > 0) {
        allUsersCsv.forEach((u) => {
          if (_getUserEffectiveLineIds(u).some((lid) => pmLines.includes(lid))) allowedExportUsers.add(u.id);
        });
        allowedExportUsers.add(currentUser.id);
      }
    }

    const actUserSet = new Set();
    const normRoleCsv = (u) => (window.normalizeRole ? window.normalizeRole(u && u.role) : String((u && u.role) || "").toLowerCase());
    if (fRep && fRep.startsWith("vacant:")) {
      // Vacant areas have no user-level activities
    } else if (fRep === "all_lms") {
      allUsersCsv.filter((u) => allowedExportUsers.has(u.id) && normRoleCsv(u) === "line_manager").forEach((u) => actUserSet.add(u.id));
    } else if (fRep === "all_dms") {
      allUsersCsv.filter((u) => allowedExportUsers.has(u.id) && normRoleCsv(u) === "district_manager").forEach((u) => actUserSet.add(u.id));
    } else if (fRep === "all_reps") {
      allUsersCsv.filter((u) => allowedExportUsers.has(u.id) && (window.isRepRole ? window.isRepRole(u) : normRoleCsv(u) === "medical_rep")).forEach((u) => actUserSet.add(u.id));
    } else if (fRep && fRep !== "all") {
      if (allowedExportUsers.has(fRep)) {
        actUserSet.add(fRep);
        if (window.store && window.store.users && typeof window.store.users.getSubordinates === "function") {
          (window.store.users.getSubordinates(fRep) || []).forEach((su) => {
            if (su && su.id && allowedExportUsers.has(su.id)) actUserSet.add(su.id);
          });
        }
      }
    } else {
      allowedExportUsers.forEach((id) => actUserSet.add(id));
    }
    const filterLineCsv = document.getElementById("filterLine")?.value || "all";
    if (filterLineCsv && filterLineCsv !== "all") {
      Array.from(actUserSet).forEach((uid) => {
        if (!_getUserEffectiveLineIds(uid).includes(filterLineCsv)) actUserSet.delete(uid);
      });
    }
    actUserSet.forEach((uid) => {
      const actsObj = (window.store && window.store.activities && typeof window.store.activities.getAllForUser === "function")
        ? (window.store.activities.getAllForUser(uid) || {})
        : {};
      const repDisplay = userNameMapCsv.get(uid) || uid;
      Object.keys(actsObj).forEach((dKey) => {
        if (exportDate && dKey !== exportDate) return;
        const dayActs = actsObj[dKey] || {};
        ["AM", "PM"].forEach((per) => {
          if (activePeriod && activePeriod.toLowerCase() !== per.toLowerCase()) return;
          const act = dayActs[per] || dayActs[per.toLowerCase()];
          if (!act || !act.type) return;
          const st = String(act.status || "logged").toLowerCase();
          if (st === "rejected" || st === "cancelled") return;
          dataRows.push([
            `${act.type} (${per} Activity)`,
            "",
            dKey,
            per === "AM" ? "09:00" : "14:00",
            dKey,
            "",
            per,
            "activity",
            act.status || "logged",
            "Activity",
            "none",
            "",
            repDisplay,
            "",
            act.notes || "",
          ]);
        });
      });
    });
  }

  const fileName = `PharmaCare_Visits_${exportDate || "All_Dates"}`;
  if (typeof window.downloadExcelOrCsv === "function") {
    window.downloadExcelOrCsv(fileName, "Visits", dataRows, headers);
    return;
  }

  const safeCsvCell = (val) => {
    const s = String(val === null || val === undefined ? "" : val);
    const neutralized = /^\s*[=+\-@\t\r]/.test(s) ? "'" + s : s;
    return `"${neutralized.replace(/"/g, '""')}"`;
  };
  let csv = headers.map(safeCsvCell).join(",") + "\n";
  dataRows.forEach((row) => {
    csv += row.map(safeCsvCell).join(",") + "\n";
  });

  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${fileName}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}


function printVisitsReport() {
  window.print();
}

function executeDeleteVisit(visitId) {
  const visit = demoVisits.find((v) => v.id === visitId) ||
    (window.MASTER_DATA && window.MASTER_DATA.visits && window.MASTER_DATA.visits.find((v) => v.id === visitId)) ||
    (window.store && window.store.visits && window.store.visits.getById(visitId));
  if (!visit) return;

  if (!canDeleteVisit(visit)) {
    if (typeof showToast === "function") {
      showToast("You do not have permission to delete this visit.", "warning");
    }
    return;
  }

  const allUsers = (window.MASTER_DATA && window.MASTER_DATA.users) || [];
  const repUser = allUsers.find((u) => u.id === visit.repId);
  const repName = repUser
    ? `${repUser.name} (${repUser.role === "line_manager" ? "LM" : repUser.role === "district_manager" ? "DM" : "Rep"})`
    : visit.repId || "";

  const confirmMsg = `Are you sure you want to permanently delete this visit record?\n\n• Target: ${visit.doctorName || "Visit"}\n• Logged by: ${repName}\n• Date: ${visit.date}`;

  if (!confirm(confirmMsg)) return;

  demoVisits = demoVisits.filter((v) => v.id !== visitId);
  if (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.visits)) {
    window.MASTER_DATA.visits = window.MASTER_DATA.visits.filter((v) => v.id !== visitId);
  }
  if (window.store && window.store.visits && typeof window.store.visits.delete === "function") {
    window.store.visits.delete(visitId);
    getLiveVisits();
  } else {
    persistVisits();
  }

  try {
    const repDataStr = localStorage.getItem("pharma_reports_data");
    if (repDataStr) {
      const repData = JSON.parse(repDataStr);
      if (Array.isArray(repData.visits)) {
        repData.visits = repData.visits.filter((v) => v.id !== visitId);
        localStorage.setItem("pharma_reports_data", JSON.stringify(repData));
      }
    }
  } catch (e) {
    console.error("Error updating pharma_reports_data on visit deletion:", e);
  }

  try {
    const dmIds = (Array.isArray(visit.doubleWithUserIds) && visit.doubleWithUserIds.length > 0)
      ? visit.doubleWithUserIds
      : (visit.doubleWithUserId ? [visit.doubleWithUserId] : []);
    const visitDate = visit.date;
    const repId = visit.repId;
    if (dmIds.length > 0 && visitDate) {
      const storageKey = "pharma_dm_accompaniments";
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const cached = JSON.parse(raw);
        let accChanged = false;
        dmIds.forEach((dmId) => {
          const remainingDouble = demoVisits.filter(
            (v) =>
              v.date === visitDate &&
              v.repId === repId &&
              (v.doubleWithUserId === dmId || (Array.isArray(v.doubleWithUserIds) && v.doubleWithUserIds.includes(dmId)))
          );
          if (remainingDouble.length === 0 && cached[dmId] && cached[dmId][visitDate] === repId) {
            delete cached[dmId][visitDate];
            if (Object.keys(cached[dmId]).length === 0) {
              delete cached[dmId];
            }
            accChanged = true;
          }
        });
        if (accChanged) {
          localStorage.setItem(storageKey, JSON.stringify(cached));
          if (window.MASTER_DATA) {
            window.MASTER_DATA.dmAccompaniments = cached;
            if (typeof window.saveDataToStorage === "function") window.saveDataToStorage();
          }
        }
      }
    }
  } catch (e) {
    console.error("Error updating pharma_dm_accompaniments on visit deletion:", e);
  }

  renderVisits(true);
  if (typeof showToast === "function") {
    showToast("Visit deleted successfully.", "success");
  }
}

var visitsApp = window.visitsApp || {};
Object.assign(visitsApp, {
  confirmDeleteVisit: executeDeleteVisit,

  openVisitModal,
  closeVisitModal,
  openCompleteModal,
  saveVisit,
  exportVisitsToCSV,
  printVisitsReport,
  renderVisits,
  renderVisitsTimeline,
});

window.visitsApp = visitsApp;

window.confirmDeleteVisit = confirmDeleteVisit;
window.openVisitModal = openVisitModal;
window.closeVisitModal = closeVisitModal;
window.openCompleteModal = openCompleteModal;
window.saveVisit = saveVisit;
window.exportVisitsToCSV = exportVisitsToCSV;
window.printVisitsReport = printVisitsReport;
window.renderVisits = renderVisits;
window.renderVisitsTimeline = renderVisitsTimeline;
window.updateTargetOptions = updateTargetOptions;
window.setupModalTargetFilter = setupModalTargetFilter;
window.toggleDoubleVisit = toggleDoubleVisit;
window.updateVisitModalDayDisplay = updateVisitModalDayDisplay;
