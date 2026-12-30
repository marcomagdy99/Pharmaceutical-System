/**
 * @file visits-export.js
 * @description Export visits to CSV/Excel and print. Extracted verbatim from visits.js;
 * loaded after visits.js.
 */

// ============================================================================
// Section 9: Export Visits to CSV/Excel & Print
// ============================================================================
async function exportVisitsToCSV() {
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

  // Respect the active Medical / Pharmacy scope tab.
  const exportScope = window.currentVisitsScope === "pharmacy" ? "pharmacy" : "medical";
  const _isPharmExport = (v) => v.targetType === "pharmacy" || (v.period || "").toLowerCase() === "pharmacy" || (v.doctorId && String(v.doctorId).startsWith("pharm"));
  filtered = filtered.filter((v) => (exportScope === "pharmacy" ? _isPharmExport(v) : !_isPharmExport(v)));

  let exportDate = null;

  if (fDate) {
    const exportDayOnly = await window.pharmaConfirm(
      `Do you want to export visits for the selected date (${fDate}) only, or all historical visits across all dates?`,
      { title: "Export visits", confirmText: "Selected Date Only", cancelText: "All Dates", danger: false }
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
    "Joint With",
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
    const _statusLabels = { planned: "Planned", pending_approval: "Pending Approval", pending: "Pending Approval", pending_admin: "Pending Admin", approved: "Approved", completed: "Completed", rejected: "Rejected", missed: "Missed", cancelled: "Cancelled", canceled: "Cancelled" };
    const statusLabel = _statusLabels[String(v.status || "").toLowerCase()] || v.status || "";
    const _gpsLabels = { in_range: "Verified (In Range)", verified: "Verified (In Range)", out_of_range: "Out of Range", permission_denied: "GPS Disabled by Rep", no_target_coords: "No Target Coords", target_unresolved: "Target Not Confirmed", unverified: "Unverified", none: "No GPS" };
    const gpsStatusLabel = _gpsLabels[String(v.gpsStatus || "none").toLowerCase()] || v.gpsStatus;
    const _compIds = (Array.isArray(v.doubleWithUserIds) && v.doubleWithUserIds.length ? v.doubleWithUserIds : (v.doubleWithUserId ? [v.doubleWithUserId] : []));
    const jointWith = v.doubleWithUserName || _compIds.map((id) => userNameMapCsv.get(id) || id).join(", ");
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
      v.visitType === "double" ? "Joint (Double)" : "Single",
      statusLabel,
      planStatusLabel,
      gpsStatusLabel,
      devMeters,
      repDisplay,
      jointWith,
      prods,
      v.comment || "",
    ];
  });

  // Include logged daily activities when exporting (skip if filtered strictly to pharmacy, planned-only, or specific area)
  if (exportScope === "medical" && (!activePeriod || activePeriod.toLowerCase() !== "pharmacy") && activeStatus !== "planned" && activeStatus !== "plan" && (!fArea || fArea === "all")) {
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
            "No GPS",
            "",
            repDisplay,
            "",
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

async function executeDeleteVisit(visitId) {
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
    ? `${repUser.name} (${({ admin: "Admin", business_unit: "BU", general_manager: "GM", product_manager: "PM", hr: "HR", district_manager: "DM", line_manager: "LM" })[window.normalizeRole ? window.normalizeRole(repUser.role) : repUser.role] || "Rep"})`
    : visit.repId || "";

  const confirmMsg = `Are you sure you want to permanently delete this visit record?\n\n• Target: ${visit.doctorName || "Visit"}\n• Logged by: ${repName}\n• Date: ${visit.date}`;

  if (!(await window.pharmaConfirm(confirmMsg, { title: "Delete visit?", confirmText: "Delete", cancelText: "Keep Visit" }))) return;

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
