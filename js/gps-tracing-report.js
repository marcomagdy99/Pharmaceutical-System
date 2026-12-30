/**
 * @file gps-tracing-report.js
 * @description GPS Route & Employee Tracing Report Module.
 * Mirrors PulpoPharma's employee GPS tracking and daily itinerary route.
 * Strictly scoped by role hierarchy and visible only when requireGpsValidation is enabled.
 */

(function () {
  "use strict";

  var svgLocation = (typeof window !== "undefined" && window.svgLocation) || '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px;margin-inline-end:3px;"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>';
  var svgClock = (typeof window !== "undefined" && window.svgClock) || '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px;margin-inline-end:3px;"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>';
  var svgUser = (typeof window !== "undefined" && window.svgUser) || '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px;margin-inline-end:3px;"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>';

  // ============================================================================
  // Translations for GPS Tracing Module
  // ============================================================================
  const gpsTranslations = {
    en: {
      tabGpsTracing: "GPS Route & Employee Tracing",
      gpsTracingTitle: "GPS Route & Employee Tracing",
      gpsTracingSubtitle: "Chronological daily field visit path, device geofence coordinates, location accuracy, and transit itinerary.",
      labelGpsDate: "Visit Date:",
      labelGpsShift: "Shift / Period:",
      shiftAll: "All Shifts (AM & PM)",
      shiftAM: "AM (Hospitals & Morning)",
      shiftPM: "PM (Doctors & Evening)",
      labelGpsStatusFilter: "GPS Verification:",
      allGpsStatuses: "All Verification Statuses",
      gpsStatusVerified: "In Geofence (< Max Radius)",
      gpsStatusOutRange: "Out of Geofence (> Max Radius)",
      gpsStatusNoTarget: "No Target Coords",
      gpsStatusDenied: "GPS Disabled / Denied",
      btnOpenFullRouteMap: "Open Daily Route in Google Maps",
      btnShowGpsReport: "Show Tracing",
      promptGpsTitle: "Click Show to View GPS Route & Tracing",
      promptGpsDesc: "Select date, representative, and shift filter to inspect chronological GPS field trajectory and geofence audit.",
      kpiGpsTotalVisits: "Total Route Visits",
      kpiGpsVerified: "Geofence Verified",
      kpiGpsOutRange: "Out of Bounds",
      kpiGpsDisabled: "GPS Disabled / Denied",
      colGpsOrder: "#",
      colGpsTime: "Visit Time",
      colGpsTarget: "Account / Doctor",
      colGpsTargetType: "Target Type",
      colGpsArea: "Territory / Area",
      colGpsRepCoords: "Device Captured GPS",
      colGpsTargetCoords: "Account Baseline GPS",
      colGpsDistance: "Geofence Deviation",
      colGpsStatus: "Audit Status",
      colGpsAction: "Map View",
      viewOnMapBtn: "View on Map",
      openFullRouteWarning: "No valid GPS coordinates captured for this itinerary to build a map route.",
      noGpsEventsFound: "No visits recorded for the selected employee, date, and shift.",
      noGpsEventsDesc: "Try choosing another date or select another team member.",
      noTargetCoordsText: "No registered coords",
      deviceCapturedText: "Captured",
      deviationExact: "Inside Clinic",
      badgeVerified: "Verified",
      badgeOutOfRange: "Out of Range",
      badgeNoCoords: "No Target Coords",
      badgeDenied: "Disabled by Rep",
      gpsTrackingPeriodPill: "Daily Field Route & Geofencing Audit"
    }
  };

  // Merge translations
  if (window.translations && window.translations.en) {
    Object.assign(window.translations.en, gpsTranslations.en);
  }

  // ============================================================================
  // GPS Tracing Tab Visibility & Governance Controller
  // ============================================================================
  window.checkGpsTracingVisibility = function () {
    const companySettings = ((window.store && window.store.companySettings)
      ? window.store.companySettings.get()
      : (window.MASTER_DATA && window.MASTER_DATA.companySettings)) || {};

    const curUser = typeof checkAuth === "function" ? checkAuth() : null;
    const curRole = curUser ? (window.normalizeRole ? window.normalizeRole(curUser.role) : String(curUser.role || "").toLowerCase()) : "";
    const isHrRole = curRole === "hr";

    const gpsFlag = companySettings.requireGpsValidation !== undefined
      ? Boolean(companySettings.requireGpsValidation)
      : Boolean(companySettings.enforceGpsVerification);
    const isGpsEnforced = !isHrRole && gpsFlag;

    const tabBtn = document.getElementById("tabBtn-gps-tracing");
    const tabPanel = document.getElementById("tabPanel-gps-tracing");

    if (tabBtn) {
      tabBtn.style.display = isGpsEnforced ? "inline-flex" : "none";
    }

    // If disabled and currently active, switch back to sales tab
    if (!isGpsEnforced && tabPanel && tabPanel.classList.contains("active")) {
      if (typeof window.switchReportTab === "function") {
        window.switchReportTab("sales");
      }
    }

    return isGpsEnforced;
  };

  // ============================================================================
  // Preset Buttons Helper
  // ============================================================================
  window.setGpsDatePreset = function (preset) {
    const dateInput = document.getElementById("gpsTracingDate");
    if (!dateInput) return;
    const now = (window.getSystemDate && window.getSystemDate()) || new Date();

    if (preset === "today") {
      dateInput.value = formatDateForInput(now);
    } else if (preset === "yesterday") {
      const y = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      dateInput.value = formatDateForInput(y);
    }

    // Preset updated; render strictly on Show button click
  };

  /**
   * The shift a visit belongs to, taken from the visit's own data: the period it was
   * planned in, or the time it was made at. A visit that carries neither belongs to
   * no shift at all, and the report shows it under both rather than reading a shift
   * off the kind of account it was made at.
   */
  function getGpsVisitShift(v) {
    const period = String((v && v.period) || "").trim().toLowerCase();
    if (period === "am" || period === "morning") return "am";
    if (period === "pm" || period === "evening") return "pm";
    if (period === "pharmacy") return null;
    const rawTime = String((v && (v.time || v.insertionTime)) || "").trim();
    const hm = rawTime.match(/^(\d{1,2}):(\d{2})/);
    if (hm) {
      let hour = Number(hm[1]);
      const suffix = rawTime.match(/(am|pm)\b/i);
      if (suffix) {
        const isPm = suffix[1].toLowerCase() === "pm";
        if (hour === 12) hour = isPm ? 12 : 0;
        else if (isPm) hour += 12;
      }
      if (!isNaN(hour)) return hour < 12 ? "am" : "pm";
    }
    return null;
  }

  /**
   * The kind of account a visit was made at, from the visit itself. The shift it was
   * planned in is not evidence of that, so it is not used as one.
   */
  function getGpsVisitTargetTypeLabel(v) {
    if (v && v.targetType) return v.targetType;
    if (v && (v.hospitalId || String(v.doctorId || "").startsWith("hosp"))) return "Hospital";
    return "Doctor";
  }

  function hasValidCoordPair(lat, lng) {
    if (lat == null || lng == null || lat === "" || lng === "") return false;
    const nLat = Number(lat);
    const nLng = Number(lng);
    return Number.isFinite(nLat) && Number.isFinite(nLng) && Math.abs(nLat) <= 90 && Math.abs(nLng) <= 180 && !(nLat === 0 && nLng === 0);
  }

  function formatDateForInput(d) {
    if (window.formatDate) return window.formatDate(d);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function resolveGpsSelectedLine(lineSelect) {
    if (typeof window.selectedReportLineId === "string") return window.selectedReportLineId;
    if (lineSelect) return lineSelect.value;
    return "all";
  }

  function normalizeTimeSortKey(raw) {
    const s = String(raw || "00:00").trim();
    const m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i);
    if (m) {
      let h = parseInt(m[1], 10);
      const ap = (m[4] || "").toUpperCase();
      if (ap === "PM" && h < 12) h += 12;
      if (ap === "AM" && h === 12) h = 0;
      return `${String(h).padStart(2, "0")}:${m[2]}:${m[3] || "00"}`;
    }
    return s;
  }

  // ============================================================================
  // Hierarchy Dropdowns for GPS Tracing
  // ============================================================================
  window.initGpsTracingTab = function () {
    if (!window.checkGpsTracingVisibility()) return;

    const dateInput = document.getElementById("gpsTracingDate");
    if (dateInput && !dateInput.value) {
      const now = (window.getSystemDate && window.getSystemDate()) || new Date();
      dateInput.value = formatDateForInput(now);
    }

    window.populateGpsTracingFilters();
  };

  window.populateGpsTracingFilters = function () {
    const user = (typeof checkAuth === "function" ? checkAuth() : null);
    if (!user || !user.id) return;
    const role = window.normalizeRole ? window.normalizeRole(user.role) : (user.role || "").toLowerCase();
    if (role === "hr") return;
    const isRep = role === "medical_rep" || role === "rep";
    const isDM = role === "district_manager" || role === "dm";
    const isLM = role === "line_manager" || role === "lm";
    const isBU = role === "business_unit" || role === "bu";
    const isGM = role === "general_manager" || role === "gm";
    const isPM = role === "product_manager" || role === "pm";
    const isAdminOrHR = role === "admin" || role === "administrator" || role === "hr";
    const lang = "en";

    const lineSelect = document.getElementById("gpsLineSelect");
    const dmSelect = document.getElementById("gpsDmSelect");
    const repSelect = document.getElementById("gpsRepSelect");

    const allUsers = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []);
    const allLines = (window.store && window.store.productLines ? window.store.productLines.getAll() : (window.MASTER_DATA && window.MASTER_DATA.productLines) || []);

    // 1. Line Filter
    if (lineSelect) {
      lineSelect.replaceChildren();
      const userLines = window.getUserLines ? window.getUserLines(user.id) : [];

      if (isRep) {
        if (userLines.length > 0) {
          const opt = document.createElement("option");
          opt.value = userLines[0].id;
          opt.textContent = userLines[0].name || userLines[0].nameAr;
          lineSelect.appendChild(opt);
          lineSelect.value = userLines[0].id;
        } else {
          const opt = document.createElement("option");
          opt.value = "";
          opt.textContent = "No Line Assigned";
          lineSelect.appendChild(opt);
        }
        lineSelect.disabled = true;
      } else if (isDM || isLM || isBU || isGM || isPM) {
        if (userLines.length === 0) {
          const opt = document.createElement("option");
          opt.value = "";
          opt.textContent = "No Line Assigned";
          lineSelect.appendChild(opt);
          lineSelect.disabled = true;
        } else {
          if (userLines.length > 1) {
            const optAll = document.createElement("option");
            optAll.value = "all";
            optAll.textContent = "All My Lines";
            lineSelect.appendChild(optAll);
          }
          userLines.forEach((l) => {
            const opt = document.createElement("option");
            opt.value = l.id;
            opt.textContent = l.name || l.nameAr;
            lineSelect.appendChild(opt);
          });
          lineSelect.disabled = userLines.length <= 1;
          if (typeof window.selectedReportLineId === "string" && Array.from(lineSelect.options).some((o) => o.value === window.selectedReportLineId)) {
            lineSelect.value = window.selectedReportLineId;
          } else {
            lineSelect.value = userLines[0]?.id || "all";
          }
        }
      } else if (isAdminOrHR) {
        // Admin / HR
        const optAll = document.createElement("option");
        optAll.value = "all";
        optAll.textContent = "All Product Lines";
        lineSelect.appendChild(optAll);

        allLines.forEach((l) => {
          const opt = document.createElement("option");
          opt.value = l.id;
          opt.textContent = `${l.name || l.nameAr}`;
          lineSelect.appendChild(opt);
        });
        lineSelect.disabled = false;
        if (window.selectedReportLineId && window.selectedReportLineId !== "all" && Array.from(lineSelect.options).some((o) => o.value === window.selectedReportLineId)) {
          lineSelect.value = window.selectedReportLineId;
        } else {
          lineSelect.value = "all";
        }
      } else {
        lineSelect.disabled = true;
      }
    }

    // Populate Cascading DMs & Reps
    window.onGpsLineChange();
  };

  window.onGpsLineChange = function () {
    const user = (typeof checkAuth === "function" ? checkAuth() : null);
    if (!user || !user.id) return;
    const role = window.normalizeRole ? window.normalizeRole(user.role) : (user.role || "").toLowerCase();
    if (role === "hr") return;
    const isRep = role === "medical_rep" || role === "rep";
    const isDM = role === "district_manager" || role === "dm";
    const lang = "en";

    const lineSelect = document.getElementById("gpsLineSelect");
    const dmSelect = document.getElementById("gpsDmSelect");
    const selectedLineId = resolveGpsSelectedLine(lineSelect);

    const allUsers = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []);

    if (dmSelect) {
      dmSelect.replaceChildren();

      if (isRep) {
        const myDm = allUsers.find((u) => u.id === (user.dmId || user.managerId));
        const opt = document.createElement("option");
        opt.value = myDm ? myDm.id : "";
        opt.textContent = myDm ? myDm.name : "District Manager";
        dmSelect.appendChild(opt);
        dmSelect.disabled = true;
      } else if (isDM) {
        const opt = document.createElement("option");
        opt.value = user.id;
        opt.textContent = `${user.name} (My Team)`;
        dmSelect.appendChild(opt);
        dmSelect.disabled = true;
      } else {
        // Line Manager / Admin / BU
        let eligibleDMs = allUsers.filter((u) => {
          const r = window.normalizeRole ? window.normalizeRole(u.role) : (u.role || "").toLowerCase();
          return r === "district_manager" || r === "dm";
        });

        if (role === "line_manager" || role === "lm") {
          eligibleDMs = eligibleDMs.filter((dm) => dm.managerId === user.id);
        } else if (role === "business_unit" || role === "bu" || role === "general_manager" || role === "gm") {
          const subs = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(user.id) : [];
          const subIds = new Set(subs.map((s) => s.id));
          eligibleDMs = eligibleDMs.filter((dm) => subIds.has(dm.id));
        } else if (role === "product_manager" || role === "pm") {
          const pmLines = window.getUserLines ? window.getUserLines(user.id).map(l => l.id) : [];
          eligibleDMs = eligibleDMs.filter((dm) => {
            const lines = window.getUserLines ? window.getUserLines(dm.id) : [];
            return lines.some((l) => pmLines.includes(l.id));
          });
        } else if (role !== "admin" && role !== "administrator" && role !== "hr") {
          eligibleDMs = [];
        }

        if (selectedLineId !== "all") {
          eligibleDMs = eligibleDMs.filter((dm) => {
            const lines = window.getUserLines ? window.getUserLines(dm.id) : [];
            return lines.some((l) => l.id === selectedLineId);
          });
        }

        const optAll = document.createElement("option");
        optAll.value = "all";
        optAll.textContent = "All District Managers";
        dmSelect.appendChild(optAll);

        eligibleDMs.forEach((dm) => {
          const opt = document.createElement("option");
          opt.value = dm.id;
          opt.textContent = `${dm.name} (${dm.employeeCode || "DM"})`;
          dmSelect.appendChild(opt);
        });
        dmSelect.disabled = false;
        dmSelect.value = "all";
      }
    }

    window.onGpsDmChange();
  };

  window.onGpsDmChange = function () {
    const user = (typeof checkAuth === "function" ? checkAuth() : null);
    if (!user || !user.id) return;
    const role = window.normalizeRole ? window.normalizeRole(user.role) : (user.role || "").toLowerCase();
    if (role === "hr") return;
    const isRep = role === "medical_rep" || role === "rep";
    const lang = "en";

    const lineSelect = document.getElementById("gpsLineSelect");
    const dmSelect = document.getElementById("gpsDmSelect");
    const repSelect = document.getElementById("gpsRepSelect");

    const selectedLineId = resolveGpsSelectedLine(lineSelect);
    const selectedDmId = dmSelect ? dmSelect.value : "all";

    const allUsers = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []);

    if (repSelect) {
      repSelect.replaceChildren();

      if (isRep) {
        const opt = document.createElement("option");
        opt.value = user.id;
        opt.textContent = `${user.name} (${user.employeeCode || "Rep"})`;
        repSelect.appendChild(opt);
        repSelect.disabled = true;
      } else {
        let eligibleReps = allUsers.filter((u) => {
          const r = window.normalizeRole ? window.normalizeRole(u.role) : (u.role || "").toLowerCase();
          return r === "medical_rep" || r === "rep";
        });

        if (role === "admin" || role === "administrator" || role === "hr") {
          // Organization-wide access: keep all reps in scope
        } else if (role === "district_manager" || role === "dm") {
          eligibleReps = eligibleReps.filter((r) => r.managerId === user.id || r.dmId === user.id);
        } else if (role === "line_manager" || role === "lm") {
          const myDMs = allUsers.filter((u) => u.managerId === user.id).map((u) => u.id);
          // Include reps reporting to DMs under this LM as well as reps reporting directly to LM
          eligibleReps = eligibleReps.filter((r) => r.managerId === user.id || r.dmId === user.id || myDMs.includes(r.managerId) || myDMs.includes(r.dmId));
        } else if (role === "business_unit" || role === "bu" || role === "general_manager" || role === "gm") {
          const subs = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(user.id) : [];
          const subIds = new Set(subs.map((s) => s.id));
          eligibleReps = eligibleReps.filter((r) => subIds.has(r.id));
        } else if (role === "product_manager" || role === "pm") {
          const pmLines = window.getUserLines ? window.getUserLines(user.id).map(l => l.id) : [];
          eligibleReps = eligibleReps.filter((r) => {
            const lines = window.getUserLines ? window.getUserLines(r.id) : [];
            return lines.some((l) => pmLines.includes(l.id));
          });
        } else {
          // Fail-closed: unauthenticated or unknown roles cannot inspect medical reps
          eligibleReps = [];
        }

        if (selectedDmId !== "all") {
          eligibleReps = eligibleReps.filter((r) => r.managerId === selectedDmId || r.dmId === selectedDmId);
        }

        if (selectedLineId !== "all") {
          eligibleReps = eligibleReps.filter((r) => {
            const lines = window.getUserLines ? window.getUserLines(r.id) : [];
            return lines.some((l) => l.id === selectedLineId);
          });
        }

        const optAll = document.createElement("option");
        optAll.value = "all";
        optAll.textContent = "All Reps In Scope";
        repSelect.appendChild(optAll);

        eligibleReps.forEach((r) => {
          const opt = document.createElement("option");
          opt.value = r.id;
          opt.textContent = `${r.name} (${r.employeeCode || "Rep"})`;
          repSelect.appendChild(opt);
        });
        repSelect.disabled = false;
        repSelect.value = "all";
      }
    }

    // cascading filter updated
  };

  window.onGpsFilterChange = function () {
    // Filter updated; render strictly on Show button click
  };

  // Keep reference of current filtered rows for full route mapping
  let currentFilteredGpsVisits = [];

  // ============================================================================
  // Core Calculation & Render Engine
  // ============================================================================
  window.renderGpsTracingReport = function () {
    const user = (typeof checkAuth === "function" ? checkAuth() : null);
    if (!user || !user.id) return;
    const role = window.normalizeRole ? window.normalizeRole(user.role) : (user.role || "").toLowerCase();
    if (role === "hr") return;
    if (typeof window.checkGpsTracingVisibility === "function" && !window.checkGpsTracingVisibility()) return;

    const promptContainer = document.getElementById("gpsTracingPromptContainer");
    const resultsContainer = document.getElementById("gpsTracingResultsContainer");
    const tbody = document.getElementById("gpsTracingReportTbody");

    if (promptContainer) promptContainer.style.display = "none";
    if (resultsContainer) resultsContainer.style.display = "block";
    if (tbody) tbody.replaceChildren();

    if (typeof window.syncReportsData === "function") {
      window.syncReportsData();
    }

    const lang = "en";
    const isRep = role === "medical_rep" || role === "rep";

    const dateInput = document.getElementById("gpsTracingDate");
    const shiftSelect = document.getElementById("gpsShiftSelect");
    const gpsStatusSelect = document.getElementById("gpsStatusFilterSelect");
    const lineSelect = document.getElementById("gpsLineSelect");
    const dmSelect = document.getElementById("gpsDmSelect");
    const repSelect = document.getElementById("gpsRepSelect");

    const targetDate = dateInput ? dateInput.value : "";
    const selectedShift = shiftSelect ? shiftSelect.value : "all";
    const selectedGpsFilter = gpsStatusSelect ? gpsStatusSelect.value : "all";
    const lmSelect = document.getElementById("gpsLmSelect");
    const selectedLm = lmSelect ? lmSelect.value : "all";
    const selectedLine = resolveGpsSelectedLine(lineSelect);
    const selectedDm = dmSelect ? dmSelect.value : "all";
    const selectedRep = repSelect ? repSelect.value : (isRep ? user.id : "all");

    const allUsers = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []);
    const allDoctors = (window.store && window.store.doctors ? window.store.doctors.getAll() : (window.MASTER_DATA && window.MASTER_DATA.doctors) || []);
    const allHospitals = (window.store && window.store.hospitals ? window.store.hospitals.getAll() : (window.MASTER_DATA && window.MASTER_DATA.hospitals)) || [];
    const allPharmacies = (window.store && window.store.pharmacies ? window.store.pharmacies.getAll() : (window.MASTER_DATA && window.MASTER_DATA.pharmacies) || []);

    const companySettings = ((window.store && window.store.companySettings)
      ? window.store.companySettings.get()
      : { requireGpsValidation: true, gpsMaxDistanceMeters: 200 }) || {};
    const rawMaxRadius = Number(companySettings.gpsMaxDistanceMeters);
    const maxRadius = (Number.isFinite(rawMaxRadius) && rawMaxRadius > 0) ? rawMaxRadius : 200;

    // Retrieve all completed or actual visits for target date (excluding pharmacies: pharmacies have NO GPS requirement)
    const allVisits = (window.store && window.store.visits ? window.store.visits.getAll() : window.getVisits() || []);
    
    let visits = allVisits.filter((v) => {
      const vStat = String(v.status || "").toLowerCase();
      if (v.isDeleted || v.deletedAt || v.archived || v.isArchived) return false;
      if (vStat === "cancelled" || vStat === "canceled" || vStat === "planned") return false;
      const isCompleted = vStat === "completed" || vStat === "executed" || Boolean(v.isActual) || v.source === "actual";
      if (!isCompleted) return false;
      // Pharmacies are strictly excluded from GPS tracing & audits
      const targetRef = String(v.doctorId || v.targetId || v.pharmacyId || "");
      if (v.targetType === "pharmacy" || v.period === "pharmacy" || targetRef.startsWith("pharm")) {
        return false;
      }
      return String(v.date || "").slice(0, 10) === targetDate;
    }).map((v) => ({ ...v }));

    // 1. Filter by Role & Hierarchy
    if (isRep) {
      visits = visits.filter((v) => v.repId === user.id);
    } else if (role !== "admin" && role !== "administrator" && role !== "hr") {
      let allowedRepIds = new Set();
      if (role === "product_manager" || role === "pm") {
        const pmLines = window.getUserLines ? window.getUserLines(user.id).map((l) => l.id) : [];
        const pmReps = allUsers.filter((u) => {
          const uLines = window.getUserLines ? window.getUserLines(u.id) : [];
          return uLines.some((l) => pmLines.includes(l.id));
        });
        allowedRepIds = new Set(pmReps.map((r) => r.id));
      } else {
        const subs = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(user.id) : [];
        allowedRepIds = new Set([user.id, ...subs.map((s) => s.id)]);
      }

      if (selectedRep !== "all") {
        if (!allowedRepIds.has(selectedRep)) {
          visits = []; // Disallow unauthorized inspection
        } else {
          visits = visits.filter((v) => v.repId === selectedRep);
        }
      } else {
        visits = visits.filter((v) => allowedRepIds.has(v.repId));
      }
    } else if (selectedRep !== "all") {
      visits = visits.filter((v) => v.repId === selectedRep);
    }

    if (selectedLm !== "all" && selectedDm === "all" && selectedRep === "all") {
      const lmSubs = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(selectedLm) : [];
      const lmDms = allUsers.filter((u) => u.managerId === selectedLm).map((u) => u.id);
      const lmReps = allUsers.filter((u) => lmDms.includes(u.managerId) || lmDms.includes(u.dmId) || u.managerId === selectedLm || u.dmId === selectedLm).map((u) => u.id);
      const lmTeamIds = new Set([selectedLm, ...lmSubs.map((s) => s.id), ...lmDms, ...lmReps]);
      visits = visits.filter((v) => lmTeamIds.has(v.repId));
    }

    if (selectedDm !== "all" && selectedRep === "all") {
      const dmSubs = typeof window.getAllSubordinates === "function" ? window.getAllSubordinates(selectedDm) : [];
      const dmRepIds = new Set([
        selectedDm,
        ...dmSubs.map((s) => s.id),
        ...allUsers.filter((u) => u.managerId === selectedDm || u.dmId === selectedDm).map((u) => u.id)
      ]);
      visits = visits.filter((v) => dmRepIds.has(v.repId));
    }

    if (selectedLine !== "all") {
      visits = visits.filter((v) => {
        if (v.lineId) return v.lineId === selectedLine;
        const repLines = window.getUserLines ? window.getUserLines(v.repId) : [];
        return repLines.some((l) => l.id === selectedLine);
      });
    }
    // 2. Filter by Shift (AM / PM). A visit with no shift of its own is shown under
    // both, so an executed visit never disappears from a shift view.
    if (selectedShift === "am") {
      visits = visits.filter((v) => getGpsVisitShift(v) !== "pm");
    } else if (selectedShift === "pm") {
      visits = visits.filter((v) => getGpsVisitShift(v) !== "am");
    }

    // Enrich each visit with account coordinates and geofence distance if not stored
    // Work on copies: this report decides a verdict for display and must never
    // write it back into the stored visit.
    visits = visits.map((visit) => {
      const v = { ...visit };
      // Find matching target account
      const findUniqueByName = (list, name) => {
        if (!name) return null;
        const n = String(name).trim().toLowerCase();
        const matches = list.filter((item) => String(item.name || "").trim().toLowerCase() === n);
        return matches.length === 1 ? matches[0] : null;
      };
      const refId = v.doctorId || v.targetId || v.hospitalId || "";
      const refName = v.doctorName || v.targetName || "";
      const doc = (refId ? allDoctors.find((d) => d.id === refId) : null) || (!refId ? findUniqueByName(allDoctors, refName) : null);
      const hosp = (refId ? allHospitals.find((h) => h.id === refId) : null) || (!refId ? findUniqueByName(allHospitals, refName) : null);
      const pharm = (refId ? allPharmacies.find((p) => p.id === refId) : null) || (!refId ? findUniqueByName(allPharmacies, refName) : null);
      const targetObj = v.targetType === "hospital" ? (hosp || doc || pharm) : (doc || hosp || pharm);

      if (!hasValidCoordPair(v.targetLat, v.targetLng) && targetObj && hasValidCoordPair(targetObj.lat, targetObj.lng)) {
        v.targetLat = targetObj.lat;
        v.targetLng = targetObj.lng;
      }

      const hasDeviceCoords = hasValidCoordPair(v.deviceLat, v.deviceLng);
      const hasTargetCoords = hasValidCoordPair(v.targetLat, v.targetLng);

      // Recalculate distance & status whenever all 4 coordinates are present (unless denied)
      if (hasTargetCoords && hasDeviceCoords) {
        const calcFn = typeof window.calculateDistanceMeters === "function"
          ? window.calculateDistanceMeters
          : (window.GpsService && typeof window.GpsService.calculateDistanceMeters === "function"
            ? window.GpsService.calculateDistanceMeters.bind(window.GpsService)
            : null);
        if (calcFn) {
          v.distanceMeters = calcFn(Number(v.deviceLat), Number(v.deviceLng), Number(v.targetLat), Number(v.targetLng));
        }
        if (v.gpsStatus === "verified") v.gpsStatus = "in_range";
        if (v.gpsStatus !== "permission_denied" && v.distanceMeters != null) {
          v.gpsStatus = v.distanceMeters <= maxRadius ? "in_range" : "out_of_range";
        }
      } else if (!v.gpsStatus) {
        if (!hasDeviceCoords) {
          v.gpsStatus = "no_coords";
        } else if (!hasTargetCoords && v.targetUnresolved) {
          v.gpsStatus = "target_unresolved";
        } else if (!hasTargetCoords) {
          v.gpsStatus = "no_target_coords";
        } else {
          v.gpsStatus = "in_range";
        }
      }
      return v;
    });

    // 3. Filter by GPS Status if specified
    if (selectedGpsFilter === "verified") {
      visits = visits.filter((v) => v.gpsStatus === "in_range");
    } else if (selectedGpsFilter === "out_of_range") {
      visits = visits.filter((v) => v.gpsStatus === "out_of_range");
    } else if (selectedGpsFilter === "target_unresolved") {
      visits = visits.filter((v) => v.gpsStatus === "target_unresolved");
    } else if (selectedGpsFilter === "no_target_coords") {
      visits = visits.filter((v) => v.gpsStatus === "no_target_coords");
    } else if (selectedGpsFilter === "permission_denied") {
      visits = visits.filter((v) => v.gpsStatus === "permission_denied");
    } else if (selectedGpsFilter !== "all") {
      visits = visits.filter((v) => v.gpsStatus === selectedGpsFilter);
    }

    // Sort Chronologically by Visit Time (Ascending) to build daily route
    visits.sort((a, b) => {
      const timeA = normalizeTimeSortKey(a.time || a.insertionTime);
      const timeB = normalizeTimeSortKey(b.time || b.insertionTime);
      return timeA.localeCompare(timeB);
    });

    currentFilteredGpsVisits = visits;

    // Update KPI Cards
    const totalCount = visits.length;
    const verifiedCount = visits.filter((v) => v.gpsStatus === "in_range").length;
    const outRangeCount = visits.filter((v) => v.gpsStatus === "out_of_range").length;
    const deniedCount = visits.filter((v) => v.gpsStatus === "permission_denied").length;

    const kpiTotalEl = document.getElementById("kpiGpsTotalVisits");
    const kpiVerifiedEl = document.getElementById("kpiGpsVerified");
    const kpiOutRangeEl = document.getElementById("kpiGpsOutRange");
    const kpiDeniedEl = document.getElementById("kpiGpsDisabled");

    if (kpiTotalEl) kpiTotalEl.textContent = totalCount;
    if (kpiVerifiedEl) kpiVerifiedEl.textContent = verifiedCount;
    if (kpiOutRangeEl) kpiOutRangeEl.textContent = outRangeCount;
    if (kpiDeniedEl) kpiDeniedEl.textContent = deniedCount;

    // Render Table Rows
    if (!tbody) return;

    if (visits.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="10" style="text-align: center; padding: 48px 16px; color: var(--gray-500);">
            <div style="font-size: 2.2rem; margin-bottom: 8px;"><svg style="width:40px;height:40px;stroke:currentColor;fill:none;stroke-width:1.85;" viewBox="0 0 24 24"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg></div>
            <div style="font-weight: 700; font-size: 1.05rem; color: var(--gray-700);">
              ${gpsTranslations.en.noGpsEventsFound}
            </div>
            <div style="font-size: 0.85rem; margin-top: 4px;">
              ${gpsTranslations.en.noGpsEventsDesc}
            </div>
          </td>
        </tr>
      `;
      return;
    }

    visits.forEach((v, idx) => {
      const rep = allUsers.find((u) => u.id === v.repId);
      const repName = rep ? rep.name : (v.repName || "Medical Rep");

      const timeStr = v.time || v.insertionTime || "--:--";
      const targetName = v.doctorName || v.targetName || "Target Account";
      const targetType = getGpsVisitTargetTypeLabel(v);
      const area = v.area || (rep ? rep.area : "Territory");

      // Coordinates strings with finite numeric validation and attribute escaping
      let repCoordsStr = "";
      if (hasValidCoordPair(v.deviceLat, v.deviceLng)) {
        const dLat = Number(v.deviceLat);
        const dLng = Number(v.deviceLng);
        repCoordsStr = `<code class="gps-coord-code" title="${dLat.toFixed(6)}, ${dLng.toFixed(6)}"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg> ${dLat.toFixed(4)}, ${dLng.toFixed(4)}</code>`;
      } else if (v.gpsStatus === "permission_denied") {
        repCoordsStr = `<span class="badge badge-gps-denied">GPS Denied</span>`;
      } else {
        repCoordsStr = `<span class="text-muted small">--</span>`;
      }

      let targetCoordsStr = "";
      if (hasValidCoordPair(v.targetLat, v.targetLng)) {
        const tLat = Number(v.targetLat);
        const tLng = Number(v.targetLng);
        targetCoordsStr = `<code class="gps-coord-code" title="${tLat.toFixed(6)}, ${tLng.toFixed(6)}"><svg class="badge-svg-icon" viewBox="0 0 24 24"><rect width="16" height="20" x="4" y="2" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="8" y1="10" x2="16" y2="10"/><line x1="8" y1="14" x2="16" y2="14"/><line x1="8" y1="18" x2="16" y2="18"/></svg> ${tLat.toFixed(4)}, ${tLng.toFixed(4)}</code>`;
      } else {
        targetCoordsStr = `<span class="text-muted small">Not set</span>`;
      }

      // Deviation & Status Badge
      let deviationStr = "--";
      let statusBadgeHtml = "";

      if (v.gpsStatus === "permission_denied") {
        statusBadgeHtml = `<span class="badge badge-gps-denied"><svg class="badge-svg-icon text-danger" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg> GPS Disabled</span>`;
      } else if (v.gpsStatus === "target_unresolved") {
        statusBadgeHtml = `<span class="badge badge-gps-target-unresolved" title="The device recorded a position, but the target is not on the server: deleted, or not synced yet.">${svgLocation} Target Not Confirmed</span>`;
      } else if (v.gpsStatus === "no_target_coords") {
        statusBadgeHtml = `<span class="badge badge-gps-no-coords">${svgLocation} No Baseline</span>`;
      } else if (v.gpsStatus === "in_range") {
        const dist = v.distanceMeters != null ? Math.round(v.distanceMeters) : 0;
        deviationStr = `<span class="text-success fw-bold">${dist} m</span>`;
        statusBadgeHtml = `<span class="badge badge-gps-in-range"><svg class="badge-svg-icon text-success" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg> Verified (<${maxRadius}m)</span>`;
      } else if (v.gpsStatus === "out_of_range") {
        const dist = v.distanceMeters != null ? Math.round(v.distanceMeters) : 0;
        deviationStr = `<span class="text-danger fw-bold">${dist} m</span>`;
        statusBadgeHtml = `<span class="badge badge-gps-out-of-range"><svg class="badge-svg-icon text-danger" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg> Out of Bounds</span>`;
      } else {
        statusBadgeHtml = `<span class="badge badge-secondary">--</span>`;
      }

      // Action link: single visit map direction
      let actionBtnHtml = "";
      if (hasValidCoordPair(v.deviceLat, v.deviceLng)) {
        const dLat = Number(v.deviceLat);
        const dLng = Number(v.deviceLng);
        let singleMapUrl = "";
        if (hasValidCoordPair(v.targetLat, v.targetLng)) {
          const tLat = Number(v.targetLat);
          const tLng = Number(v.targetLng);
          singleMapUrl = `https://www.google.com/maps/dir/?api=1&origin=${tLat},${tLng}&destination=${dLat},${dLng}`;
        } else {
          singleMapUrl = `https://www.google.com/maps/search/?api=1&query=${dLat},${dLng}`;
        }
        actionBtnHtml = `
          <a href="${singleMapUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline gps-action-map-btn" title="View visit coordinates on Google Maps">
            <svg class="btn-svg-icon" viewBox="0 0 24 24"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/></svg> Map
          </a>
        `;
      } else if (hasValidCoordPair(v.targetLat, v.targetLng)) {
        const tLat = Number(v.targetLat);
        const tLng = Number(v.targetLng);
        const singleMapUrl = `https://www.google.com/maps/search/?api=1&query=${tLat},${tLng}`;
        actionBtnHtml = `
          <a href="${singleMapUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline gps-action-map-btn" title="View Target on Google Maps">
            <svg class="btn-svg-icon" viewBox="0 0 24 24"><rect width="16" height="20" x="4" y="2" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="8" y1="10" x2="16" y2="10"/><line x1="8" y1="14" x2="16" y2="14"/><line x1="8" y1="18" x2="16" y2="18"/></svg> Clinic
          </a>
        `;
      } else {
        actionBtnHtml = `<span class="text-muted small">--</span>`;
      }

      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td style="text-align: center; font-weight: 700; color: var(--gray-600);">${idx + 1}</td>
        <td style="font-weight: 600; font-family: monospace;">${svgClock} ${window.escapeHtml(timeStr)}</td>
        <td>
          <div style="font-weight: 700; color: var(--gray-900);">${window.escapeHtml(targetName)}</div>
          <div class="text-muted small">${svgUser} ${window.escapeHtml(repName)}</div>
        </td>
        <td style="text-align: center;"><span class="badge badge-soft-primary">${window.escapeHtml(targetType)}</span></td>
        <td>${window.escapeHtml(area)}</td>
        <td style="text-align: center;">${repCoordsStr}</td>
        <td style="text-align: center;">${targetCoordsStr}</td>
        <td style="text-align: center;">${deviationStr}</td>
        <td style="text-align: center;">${statusBadgeHtml}</td>
        <td style="text-align: center;">${actionBtnHtml}</td>
      `;
      tbody.appendChild(tr);
    });
  };

  // ============================================================================
  // Open Full Daily Route in Google Maps (Interactive Multi-Stop Itinerary)
  // ============================================================================
  window.openFullDailyGpsRouteMap = function () {
    const lang = "en";

    if (!currentFilteredGpsVisits || currentFilteredGpsVisits.length === 0) {
      if (typeof showToast === "function") {
        showToast(gpsTranslations.en.openFullRouteWarning, "warning");
      }
      return;
    }

    // Extract valid coordinate waypoints in chronological order
    const validWaypoints = [];
    currentFilteredGpsVisits.forEach((v) => {
      if (hasValidCoordPair(v.deviceLat, v.deviceLng)) {
        validWaypoints.push(`${Number(v.deviceLat)},${Number(v.deviceLng)}`);
      } else if (hasValidCoordPair(v.targetLat, v.targetLng)) {
        validWaypoints.push(`${Number(v.targetLat)},${Number(v.targetLng)}`);
      }
    });

    if (validWaypoints.length === 0) {
      const warnMsg = gpsTranslations.en.openFullRouteWarning;
      if (typeof showToast === "function") {
        showToast(warnMsg, "warning");
      }
      return;
    }

    // If only 1 point, open search map
    if (validWaypoints.length === 1) {
      const singleUrl = `https://www.google.com/maps/search/?api=1&query=${validWaypoints[0]}`;
      window.open(singleUrl, "_blank", "noopener,noreferrer");
      return;
    }

    // Multi-stop directions
    const origin = validWaypoints[0];
    const destination = validWaypoints[validWaypoints.length - 1];
    let routeUrl = `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}`;

    const repSel = document.getElementById("gpsRepSelect");
    const uniqueRepIds = new Set(currentFilteredGpsVisits.map((v) => v.repId).filter(Boolean));
    if (repSel && repSel.value === "all" && uniqueRepIds.size > 1) {
      if (typeof showToast === "function") {
        showToast("Please select a specific representative to view their individual daily route.", "warning");
      }
      return;
    }

    if (validWaypoints.length > 2) {
      const stops = validWaypoints.slice(1, validWaypoints.length - 1);
      // Google Maps supports up to 9 waypoints in the dir URL
      if (stops.length > 9 && typeof showToast === "function") {
        showToast(`Route has ${validWaypoints.length} stops; Google Maps URL displays up to 9 intermediate stops.`, "info");
      }
      const cappedStops = stops.slice(0, 9);
      routeUrl += `&waypoints=${encodeURIComponent(cappedStops.join("|"))}`;
    }

    window.open(routeUrl, "_blank", "noopener,noreferrer");
  };

  // Export CSV
  window.exportGpsTracingReport = function () {
    if (!currentFilteredGpsVisits || currentFilteredGpsVisits.length === 0) return;
    const lang = "en";
    const allUsers = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []);

    const headers = [
      "#", "Time", "Medical Rep", "Account Name", "Target Type", "Territory",
      "Rep Lat", "Rep Lng", "Target Lat", "Target Lng", "Deviation (Meters)", "GPS Status"
    ];

    const rows = currentFilteredGpsVisits.map((v, i) => {
      const rep = allUsers.find((u) => u.id === v.repId);
      return [
        i + 1,
        v.time || v.insertionTime || "",
        rep ? rep.name : (v.repName || ""),
        v.doctorName || v.targetName || "",
        getGpsVisitTargetTypeLabel(v),
        v.area || "",
        v.deviceLat ?? "",
        v.deviceLng ?? "",
        v.targetLat ?? "",
        v.targetLng ?? "",
        v.distanceMeters != null ? Math.round(v.distanceMeters) : "",
        v.gpsStatus || ""
      ];
    });

    if (typeof window.downloadExcelOrCsv === "function") {
      window.downloadExcelOrCsv("GPS_Employee_Tracing_Report", "GPS_Tracing", rows, headers);
    }
  };

  // Hook into initial page ready
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      window.checkGpsTracingVisibility();
    });
  } else {
    window.checkGpsTracingVisibility();
  }

})();

// A finished visits refresh repaints this report too, not just the visits page: the
// store dispatches pharma:store:changed when the server set lands, and a report left
// open used to keep showing the old rows until the user clicked Show again.
if (typeof window.onVisitsStoreChanged === "function") {
  window.onVisitsStoreChanged(function () {
    var box = document.getElementById("gpsTracingResultsContainer");
    if (!box || box.style.display === "none") return;
    if (typeof window.renderGpsTracingReport === "function") window.renderGpsTracingReport();
  });
}// end visits listener

