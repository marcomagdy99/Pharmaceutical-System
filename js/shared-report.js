/**
 * @file shared-report.js
 * @description Shared data store, translations, page lifecycle, cascading
 * hierarchy filters, modal hierarchy helpers, and generic CSV/Excel utilities
 * used by every tab on the Reports page. MUST load before the other
 * *-report.js files (sales, timeline, coverage, doctors, pharmacies).
 *
 * Changes in this revision:
 *  - Added escapeHtml()/renderSelectOptions()/appendSelectOptions() helpers
 *    and switched every <select> population routine that used raw innerHTML
 *    string concatenation over to safe DOM construction (fixes a stored-XSS
 *    risk: doctor/rep/pharmacy names now flow through .textContent instead
 *    of being interpolated into innerHTML).
 *  - populateLinesFilter / populateDMsFilter / populateRepsFilter now share
 *    the same option-building helper instead of duplicating the loop.
 *  - syncReportsData() no longer hardcodes a rep1/rep2 name fallback; it
 *    falls back to v.repName or a generic "Unknown Rep" label so a third
 *    rep doesn't silently get mislabeled as "Ahmed Mostafa".
 */

// ============================================================================
// Section 0: Shared DOM helpers & SVG Icon Constants
// ============================================================================

var svgPill = '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px;margin-inline-end:4px;"><path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/></svg>';
var svgCalendar = '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px;margin-inline-end:3px;"><rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/></svg>';
var svgClock = '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px;margin-inline-end:3px;"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>';
var svgLocation = '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px;margin-inline-end:3px;"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>';
var svgUser = '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px;margin-inline-end:3px;"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>';
var svgInsertion = '<svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px;margin-inline-end:3px;"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';

if (typeof window !== 'undefined') {
  window.svgPill = svgPill;
  window.svgCalendar = svgCalendar;
  window.svgClock = svgClock;
  window.svgLocation = svgLocation;
  window.svgUser = svgUser;
  window.svgInsertion = svgInsertion;
}


/**
 * Clears a <select> and repopulates it from `items` using textContent
 * (never innerHTML), so option labels can never be interpreted as markup.
 */
function renderSelectOptions(selectEl, items, getValue, getLabel) {
  if (!selectEl) return;
  selectEl.replaceChildren();
  items.forEach((item) => {
    const opt = document.createElement('option');
    opt.value = getValue(item);
    opt.textContent = getLabel(item);
    selectEl.appendChild(opt);
  });
}

/**
 * Same as renderSelectOptions but appends to whatever is already in the
 * <select> (used after a fixed "All ..." option has already been set).
 */
function appendSelectOptions(selectEl, items, getValue, getLabel) {
  if (!selectEl) return;
  items.forEach((item) => {
    const opt = document.createElement('option');
    opt.value = getValue(item);
    opt.textContent = getLabel(item);
    selectEl.appendChild(opt);
  });
}

// ============================================================================
// Section 1: Reports Master Data Store
// (Sales numbers are formatted without currency symbols throughout, by design)
// ============================================================================
const REPORTS_DATA = {
  sales: [],
  visits: [],
  doctors: []
};

// ============================================================================
// Section 1.5: Automatic Data Synchronization with Master Store (MASTER_DATA)
// ============================================================================
function syncReportsData() {
  if (typeof window.MASTER_DATA !== 'undefined' && window.MASTER_DATA) {
    // 1. Sync Doctors & Hospitals (rebuild cleanly so deleted records never persist as ghosts)
    const syncDoctors = (window.store && window.store.doctors ? window.store.doctors.getAll() : (window.MASTER_DATA && window.MASTER_DATA.doctors)) || [];
    const syncHospitals = (window.store && window.store.hospitals ? window.store.hospitals.getAll() : (window.MASTER_DATA && window.MASTER_DATA.hospitals)) || [];
    const nextDoctors = [];
    const seenDocKeys = new Map();

    if (Array.isArray(syncDoctors) && syncDoctors.length > 0) {
      syncDoctors.forEach((doc) => {
        const mappedDoc = {
          id: doc.id,
          name: doc.name,
          class: doc.class || 'B',
          specialty: doc.specialty || 'General Practice',
          area: doc.clinicAddress || doc.address || '',
          areaId: doc.areaId || null,
          lineId: doc.lineId || null,
          repId: doc.repId || null,
          targetQuarterly: typeof window.getDoctorCallTarget === 'function'
            ? window.getDoctorCallTarget(doc)
            : (doc.class === 'A' ? 4 : 3)
        };
        const key = doc.id ? `id:${doc.id}` : `name:${doc.name}`;
        if (seenDocKeys.has(key)) {
          nextDoctors[seenDocKeys.get(key)] = mappedDoc;
        } else {
          seenDocKeys.set(key, nextDoctors.length);
          nextDoctors.push(mappedDoc);
        }
      });
    }
    if (Array.isArray(syncHospitals) && syncHospitals.length > 0) {
      syncHospitals.forEach((hosp) => {
        const mappedHosp = {
          id: hosp.id,
          name: hosp.name,
          class: 'hospital',
          specialty: 'Hospital (AM)',
          area: hosp.address || '',
          areaId: hosp.areaId || null,
          lineId: hosp.lineId || null,
          repId: hosp.repId || null,
          targetQuarterly: 6
        };
        const key = hosp.id ? `id:${hosp.id}` : `name:${hosp.name}`;
        if (seenDocKeys.has(key)) {
          nextDoctors[seenDocKeys.get(key)] = mappedHosp;
        } else {
          seenDocKeys.set(key, nextDoctors.length);
          nextDoctors.push(mappedHosp);
        }
      });
    }
    REPORTS_DATA.doctors = nextDoctors;

    // 2. Sync Visits from visits module or store.visits (only completed or actual visits)
    const sourceVisits = (window.store && window.store.visits ? window.store.visits.getAll() : null) ||
                         window.getVisits() || [];
    const nextVisits = [];
    if (Array.isArray(sourceVisits) && sourceVisits.length > 0) {
      const allUsers = (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users)) || [];
      const userById = new Map(allUsers.map((u) => [u.id, u]));
      const docById = new Map();
      syncDoctors.forEach((d) => { if (d && d.id) docById.set(d.id, d); });
      syncHospitals.forEach((h) => { if (h && h.id && !docById.has(h.id)) docById.set(h.id, h); });
      const seenVisitIdx = new Map();

      sourceVisits.forEach((v) => {
        const st = String(v.status || '').toLowerCase();
        if (v.isDeleted || v.deletedAt || v.archived || v.isArchived) return;
        if (['cancelled', 'canceled', 'rejected', 'missed', 'planned'].includes(st)) return;
        const isCompleted = st === 'completed' || Boolean(v.isActual) || v.source === 'actual';
        if (!isCompleted) return;

        const rep = userById.get(v.repId);
        const repName = rep ? rep.name : (v.repName || 'Unknown Rep');
        const doc = docById.get(v.doctorId || v.targetId || v.hospitalId);
        const isPharm =
          v.targetType === 'pharmacy' ||
          (v.period && v.period.toLowerCase() === 'pharmacy') ||
          (v.doctorId && String(v.doctorId).startsWith('pharm'));
        const isHosp = !isPharm && (v.targetType === 'hospital' || (v.period && v.period.toLowerCase() === 'am'));
        const mappedVisit = {
          id: v.id,
          doctorId: v.doctorId || v.targetId || v.hospitalId || (doc ? doc.id : undefined),
          targetName: v.doctorName || (doc ? doc.name : (v.targetName || 'Unknown Target')),
          class: isPharm ? 'Pharmacy' : doc ? doc.class : (isHosp ? 'Hospital' : 'B'),
          specialty: isPharm ? 'Pharmacy' : doc ? doc.specialty : (isHosp ? 'Hospital' : 'General'),
          type: isPharm ? 'pharmacy' : (isHosp ? 'hospital' : 'doctor'),
          targetType: isPharm ? 'pharmacy' : (isHosp ? 'hospital' : 'doctor'),
          date: v.date,
          time: v.time || '10:00',
          insertionDate: v.insertionDate || (v.createdAt ? v.createdAt.slice(0, 10) : v.date),
          insertionTime: v.insertionTime || (v.createdAt ? new Date(v.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) : (v.time || '10:00')),
          createdAt: v.createdAt || undefined,
          period: isPharm ? 'PHARM' : (v.period || 'PM').toUpperCase(),
          status: st || 'completed',
          source: v.source || undefined,
          planId: v.planId || undefined,
          isDeleted: Boolean(v.isDeleted),
          archived: Boolean(v.archived || v.isArchived),
          isActual: v.source === 'actual' || Boolean(v.isActual),
          repId: v.repId || null,
          repName: repName,
          areaId: v.areaId || (doc && doc.areaId) || null,
          area: v.area || (doc && doc.area) || '',
          lineId: v.lineId || (doc && doc.lineId) || null,
          doubleWithUserId: v.doubleWithUserId || null,
          doubleWithUserName: v.doubleWithUserName || null,
          doubleWithUserIds: Array.isArray(v.doubleWithUserIds) ? v.doubleWithUserIds.slice() : (v.doubleWithUserId ? [v.doubleWithUserId] : []),
          doubleWithUserNames: Array.isArray(v.doubleWithUserNames) ? v.doubleWithUserNames.slice() : (v.doubleWithUserName ? [v.doubleWithUserName] : []),
          visitType: v.visitType || 'single',
          isAccompanied: Boolean(v.isAccompanied),
          comment: v.comment || '',
          productIds: v.productIds || [],
          products: v.products || []
        };
        if (v.id && seenVisitIdx.has(v.id)) {
          nextVisits[seenVisitIdx.get(v.id)] = mappedVisit;
        } else {
          if (v.id) seenVisitIdx.set(v.id, nextVisits.length);
          nextVisits.push(mappedVisit);
        }
      });
    }
    REPORTS_DATA.visits = nextVisits;

    // Purge any legacy mock visits
    REPORTS_DATA.visits = REPORTS_DATA.visits.filter((rv) => {
      const isMock = rv.id && /^(v\d+|today_v)/i.test(rv.id) && (rv.targetName === 'Ahmed Mostafa' || rv.repName === 'Ahmed Mostafa' || rv.targetName === 'Sara Abdullah' || rv.targetName === 'Al-Salam Hospital' || rv.targetName === 'Al-Ezaby Pharmacy');
      return !isMock && (rv.status === 'completed' || rv.isActual === true || rv.source === 'actual');
    });

    // 3. Purge any legacy mock distributor sales (ds_s...) if present
    if (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.distributorSales)) {
      const initialCount = window.MASTER_DATA.distributorSales.length;
      window.MASTER_DATA.distributorSales = window.MASTER_DATA.distributorSales.filter((s) => {
        return s && s.id && !s.id.startsWith('ds_s');
      });
      if (window.MASTER_DATA.distributorSales.length !== initialCount) {
        if (typeof window.saveSalesDataToStorage === 'function') {
          window.saveSalesDataToStorage();
        }
      }
    }
    // 4. Purge any legacy mock targets (target_s...) if present
    if (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.targets)) {
      const initialTargetCount = window.MASTER_DATA.targets.length;
      window.MASTER_DATA.targets = window.MASTER_DATA.targets.filter((t) => {
        return t && t.id && !t.id.startsWith('target_s');
      });
      if (window.MASTER_DATA.targets.length !== initialTargetCount) {
        if (typeof window.saveDataToStorage === 'function') {
          window.saveDataToStorage();
        }
      }
    }
  }
}

// ============================================================================
// Section 1.6: Directory Translations (Doctors & Pharmacies)
// ============================================================================
const directoryTranslations = {
  en: {
    tabDoctorsList: 'Doctors List',
    tabHospitalsList: 'Hospitals List',
    tabPharmaciesList: 'Pharmacies List',
    tabMissingDays: 'Missing Days',
    tabSops: 'Monthly Record Analysis (SOPs)',
    doctorsDirectoryTitle: 'Doctors Directory',
    doctorsDirectorySubtitle: 'Master physician registry with contact details, specialty, and assignment.',
    hospitalsDirectoryTitle: 'Hospitals Directory',
    hospitalsDirectorySubtitle: 'Master registry of hospitals, medical centers, contact numbers, and assigned territories.',
    pharmaciesDirectoryTitle: 'Pharmacies Directory',
    pharmaciesDirectorySubtitle: 'Directory of authorized partner pharmacies, contact personnel, and assigned territories.',
    searchDoctors: 'Search Doctors:',
    searchDoctorsPlaceholder: 'Search by name, clinic, phone...',
    searchHospitals: 'Search Hospitals:',
    searchHospitalsPlaceholder: 'Search by hospital name, address, phone...',
    specialty: 'Specialty:',
    allSpecialties: 'All Specialties',
    doctorClass: 'Class:',
    allClasses: 'All Classes (A & B)',
    searchPharmacies: 'Search Pharmacies:',
    searchPharmaciesPlaceholder: 'Search by pharmacy name, address, contact...',
    addDoctor: 'Add Doctor',
    editDoctor: 'Edit Doctor',
    addDoctorSubtitle: 'Register a new healthcare professional and assign territory.',
    editDoctorSubtitle: 'Update doctor credentials, specialty, and assignment.',
    deleteDoctor: 'Delete Doctor',
    confirmDeleteDoctor: 'Are you sure you want to delete this doctor? This action cannot be undone.',
    addPharmacy: 'Add Pharmacy',
    editPharmacy: 'Edit Pharmacy',
    addPharmacySubtitle: 'Register an authorized partner pharmacy, contact pharmacist, and assigned representative.',
    editPharmacySubtitle: 'Update pharmacy details, contact person, and assignment.',
    deletePharmacy: 'Delete Pharmacy',
    confirmDeletePharmacy: 'Are you sure you want to delete this pharmacy? This action cannot be undone.',
    addHospital: 'Add Hospital',
    editHospital: 'Edit Hospital',
    addHospitalSubtitle: 'Register a new hospital or medical center and assign territory & representative.',
    editHospitalSubtitle: 'Update hospital credentials, address, and representative assignment.',
    deleteHospital: 'Delete Hospital',
    confirmDeleteHospital: 'Are you sure you want to delete this hospital? This action cannot be undone.',
    noDoctorsFound: 'No Doctors Found',
    noDoctorsDesc: 'Try adjusting search query or filters.',
    noHospitalsFound: 'No Hospitals Found',
    noHospitalsDesc: 'Try adjusting search query or filters.',
    noPharmaciesFound: 'No Pharmacies Found',
    noPharmaciesDesc: 'Try adjusting search query or filters.',
    doctorName: 'Doctor Name',
    hospitalName: 'Hospital Name',
    hospitalNameAr: 'Arabic Hospital Name',
    clinicAddress: 'Clinic Address',
    phone: 'Phone Number',
    assignedRep: 'Assigned Medical Rep',
    pharmacyName: 'Pharmacy Name',
    address: 'Address',
    contactPerson: 'Contact Person / Pharmacist',
    labelLine: 'Line / LM:',
    labelDm: 'District / DM:',
    labelRep: 'Medical Rep:',
    territoryAssignment: 'Territory & Rep Assignment',
    filterLm: 'Line Manager (LM):',
    filterDm: 'District / DM:',
    filterRep: 'Medical Rep:',
    allReps: 'All Representatives',
    doctorsCountSuffix: 'Doctors',
    hospitalsCountSuffix: 'Hospitals',
    pharmaciesCountSuffix: 'Pharmacies',
    btnEdit: 'Edit',
    btnDelete: 'Delete',
    cancel: 'Cancel',
    save: 'Save',
    delete: 'Delete',
    btnImportDoctors: 'Import Sheet (.csv)',
    btnImportPharmacies: 'Import Sheet (.csv)',
    btnExportDoctors: 'Export Directory',
    btnExportHospitals: 'Export Directory',
    btnExportPharmacies: 'Export Directory',
    btnExportCSV: 'Export CSV',
    importDoctorsTitle: 'Import Doctors from Sheet',
    importDoctorsSubtitle: 'Download our standardized English template, fill physician data, and upload for instant bulk import.',
    importPharmaciesTitle: 'Import Pharmacies from Sheet',
    importPharmaciesSubtitle: 'Download our standardized English template, fill pharmacy data, and upload for instant bulk import.',
    step1DownloadTemplate: 'Step 1: Download Official Template (English Only)',
    step1Desc: 'Use this official pre-formatted CSV template. Mandatory columns: Doctor Name, Specialty, Class, Address.',
    step1PharmDesc: 'Use this official pre-formatted CSV template. Mandatory columns: Pharmacy Name, Address.',
    btnDownloadTemplate: 'Download Template (.csv)',
    step2AssignRep: 'Step 2: Assign Medical Representative',
    step2Desc: 'Assign all imported records to a specific representative, or use the "Rep Code" specified in the sheet.',
    step3UploadFile: 'Step 3: Upload Completed Sheet (.csv)',
    dropZoneText: 'Click to browse or drag & drop CSV file here',
    dropZoneSubtext: 'Supports CSV format (Comma delimited)',
    previewTitle: 'Data Preview & Validation',
    btnConfirmImport: 'Confirm & Import',
    salesTrendTitle: 'Monthly Sales vs Target Trend',
    coverageGaugeTitle: 'Doctor Coverage Speedometer Gauge',
    doctorClassesTitle: 'Doctor Classes & Hospitals Distribution',
    promptShowSalesTitle: 'Click Show to View Sales Report',
    promptShowSalesDesc: 'Select product, month, year, distributor, or line, then click Show to display sales data.',
    promptShowAchTitle: 'Click Show to View Achievements Report',
    promptShowAchDesc: 'Select month and year then click Show to view targets, actuals, and achievement rates.',
    promptShowTimelineTitle: 'Click Show to View Daily Timeline',
    promptShowTimelineDesc: 'Choose employee and date range then click Show to display visits and activities timeline.',
    promptShowCoverageTitle: 'Click Show to View Coverage Report',
    promptShowCoverageDesc: 'Choose employee, date range, and class filter then click Show to calculate coverage and frequency.',
    promptShowDoctorsTitle: 'Click Show to View Doctors Directory',
    promptShowDoctorsDesc: 'Choose employee, specialty, class, or search query then click Show to display doctors.',
    promptShowHospitalsTitle: 'Click Show to View Hospitals Directory',
    promptShowHospitalsDesc: 'Choose employee or search query then click Show to display hospitals.',
    promptShowPharmaciesTitle: 'Click Show to View Pharmacies Directory',
    promptShowPharmaciesDesc: 'Choose employee or search query then click Show to display pharmacies.',
    timelineFrom: 'From:',
    timelineTo: 'To:',
    allTargets: 'All Targets (A, B & Hospitals)',
    allDoctorsClassAB: 'All Doctors (Class A & B)',
    classAOnly: 'Class A Only',
    classBOnly: 'Class B Only',
    hospitalsOnly: 'Hospitals Only',
    colArea: 'Area / Territory',
    allAreas: 'All Areas',
    assignedArea: 'Territory / Area',
    selectArea: '-- Select Territory / Area --',
    labelSalesType: 'Sales Type:',
    salesTypeAll: 'All',
    salesTypePrivate: 'Private',
    salesTypeBulk: 'Bulk',
    labelAchSalesType: 'Sales Type:',
    achSalesTypeTotal: 'Total',
    labelDateFrom: 'From Date:',
    labelDateTo: 'To Date:',
    colLine: 'Line',
    colAm: 'AM',
    colDm: 'DM',
    colHiring: 'Hiring Date',
    colMonth: 'Month',
    colQuarter: 'Quarter',
    colWd: 'W.D',
    colTargetFd: 'Target F.D',
    colActualFd: 'Actual F.D',
    colNonFd: 'Non F.D',
    colVacation: 'Vacation',
    colMissingDays: 'Missing Days',
    kpiTeamInScope: 'Team In Scope',
    kpiWorkingDays: 'Working Days (W.D)',
    kpiActualFieldDays: 'Actual Field Days',
    kpiMissingDaysTotal: 'Missing Days',
    missingDaysTitle: 'Field Discipline & Attendance Audit',
    missingDaysSubtitle: 'Comparing Working Days, Target Field Days, Completed Doctor Visits, Office Activities, and Official Leaves.',
    promptShowMissingTitle: 'Click Show to View Missing Days Report',
    promptShowMissingDesc: 'Select date range and team filters, then click Show to calculate working days, actual field days, and missed days.',
  }
};

// ============================================================================
// Section 2: Page Lifecycle Initialization & Unified Tab Configs
// ============================================================================
const REPORT_TAB_CONFIGS = {
  sales: { lmId: 'pharmSalesLmSelect', dmId: 'pharmSalesDmSelect', repId: 'pharmSalesRepSelect', hasArea: true, areaId: 'pharmSalesAreaSelect' },
  achievements: { lmId: 'achLmSelect', dmId: 'achDmSelect', repId: 'achRepSelect', hasArea: true, areaId: 'achAreaSelect' },
  timeline: { lmId: 'timelineLmSelect', dmId: 'timelineDmSelect', repId: 'timelineRepSelect' },
  coverage: { lmId: 'coverageLmSelect', dmId: 'coverageDmSelect', repId: 'coverageRepSelect' },
  sops: { lmId: 'sopsLmSelect', dmId: 'sopsDmSelect', repId: 'sopsRepSelect' },
  doctors: { lmId: 'doctorLmSelect', dmId: 'doctorDmSelect', repId: 'doctorRepSelect' },
  hospitals: { lmId: 'hospitalLmSelect', dmId: 'hospitalDmSelect', repId: 'hospitalRepSelect' },
  pharmacies: { lmId: 'pharmacyLmSelect', dmId: 'pharmacyDmSelect', repId: 'pharmacyRepSelect' },
  'missing-days': { lmId: 'missingLmSelect', dmId: 'missingDmSelect', repId: 'missingRepSelect' },
  'gps-tracing': { lmId: 'gpsLmSelect', dmId: 'gpsDmSelect', repId: 'gpsRepSelect' },
  'accounts-costing': { lmId: 'accountsCostingLmSelect', dmId: 'accountsCostingDmSelect', repId: 'accountsCostingRepSelect', hasArea: true, areaId: 'accountsCostingAreaSelect' }
};

window.REPORT_TAB_CONFIGS = REPORT_TAB_CONFIGS;

function initializeReportsPage() {
  // Merge directory translations
  if (window.translations) {
    window.translations.en = { ...window.translations.en, ...directoryTranslations.en };
      }
  initPage('reports');
  syncReportsData();
  const user = checkAuth();
  if (!user) return;
  const initRole = window.normalizeRole ? window.normalizeRole(user.role) : String(user.role || '').toLowerCase();
  setupRolePermissions(user);
  initAllFilters(user);
  const now = typeof window.getSystemDate === 'function' ? window.getSystemDate() : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const firstOfMonth = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`;
  const lastOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const lastOfMonthStr = `${lastOfMonth.getFullYear()}-${pad(lastOfMonth.getMonth() + 1)}-${pad(lastOfMonth.getDate())}`;
  const dateFrom = document.getElementById('timelineDateFrom');
  const dateTo = document.getElementById('timelineDateTo');
  if (dateFrom && !dateFrom.value) dateFrom.value = firstOfMonth;
  if (dateTo && !dateTo.value) dateTo.value = todayStr;
  const startDate = document.getElementById('coverageStartDate');
  const endDate = document.getElementById('coverageEndDate');
  if (startDate && !startDate.value) startDate.value = firstOfMonth;
  if (endDate && !endDate.value) endDate.value = lastOfMonthStr;

  // Prepare filter dropdowns without auto-rendering results
  if (typeof populateAchievementsFilters === 'function') populateAchievementsFilters();

  // Check URL query parameter for active tab
  const urlParams = new URLSearchParams(window.location.search);
  const requestedTab = urlParams.get('tab');
  if (initRole === 'hr') {
    switchReportTab('accounts-costing');
  } else if (requestedTab && ['sales', 'achievements', 'timeline', 'coverage', 'sops', 'doctors', 'hospitals', 'pharmacies', 'missing-days', 'gps-tracing', 'accounts-costing'].includes(requestedTab)) {
    switchReportTab(requestedTab);
  }

  if (typeof window.checkGpsTracingVisibility === 'function') {
    window.checkGpsTracingVisibility();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeReportsPage);
} else {
  initializeReportsPage();
}

document.addEventListener('languageChanged', () => {
  const user = checkAuth();
  if (user) {
    setupRolePermissions(user);
    initAllFilters(user);
  }
  if (typeof window.checkGpsTracingVisibility === 'function') {
    window.checkGpsTracingVisibility();
  }
});

document.addEventListener('click', (e) => {
  const achMonthContainer = document.getElementById('achMonthMultiSelectContainer');
  if (achMonthContainer && !achMonthContainer.contains(e.target) && typeof closeAchMonthDropdown === 'function') {
    closeAchMonthDropdown();
  }
  const sopsMonthContainer = document.getElementById('sopsMonthMultiSelectContainer');
  if (sopsMonthContainer && !sopsMonthContainer.contains(e.target) && typeof closeSopsMonthDropdown === 'function') {
    closeSopsMonthDropdown();
  }
  const pharmSalesMonthContainer = document.getElementById('pharmSalesMonthMultiSelectContainer');
  if (pharmSalesMonthContainer && !pharmSalesMonthContainer.contains(e.target) && typeof closePharmSalesMonthDropdown === 'function') {
    closePharmSalesMonthDropdown();
  }
});

// ============================================================================
// Section 3: Role Permissions & Mode Indicators
// ============================================================================
function setupRolePermissions(user) {
  const currentUser = user || (typeof checkAuth === 'function' ? checkAuth() : null);
  const normalizedRole = currentUser ? (window.normalizeRole ? window.normalizeRole(currentUser.role) : (currentUser.role || '').toLowerCase()) : '';
  const isAdmin = normalizedRole === 'admin';
  const isHr = normalizedRole === 'hr';

  document.querySelectorAll('.report-tab-btn').forEach((btn) => {
    if (isHr && btn.dataset.tab !== 'accounts-costing') {
      btn.style.display = 'none';
    } else if (isHr) {
      btn.style.display = '';
    }
  });
  if (isHr) {
    document.querySelectorAll('.report-content-panel').forEach((panel) => {
      if (panel.id !== 'tabPanel-accounts-costing') {
        panel.style.display = 'none';
      } else {
        panel.style.display = '';
      }
    });
  }
  
  if (isAdmin) {
    document.body.classList.add('is-admin');
  } else {
    document.body.classList.remove('is-admin');
  }

  const adminSelectors = [
    '#manageTargetsBtn',
    '#linkUploadDistributorSales',
    '#btnAddDoctor',
    '#btnImportDoctors',
    '#btnAddHospital',
    '#btnImportHospitals',
    '#btnAddPharmacy',
    '#btnImportPharmacies',
    '.admin-only-action'
  ];

  adminSelectors.forEach((selector) => {
    document.querySelectorAll(selector).forEach((el) => {
      el.style.display = isAdmin ? 'inline-flex' : 'none';
    });
  });

  const noticeBadge = document.getElementById('adminBadgeNotice');
  const noticeText = document.getElementById('roleNoticeText');
  if (noticeBadge && noticeText) {
    if (isAdmin) {
      noticeBadge.className = 'admin-notice-pill admin-mode';
      noticeText.textContent = 'Admin Role: Full Targets Management, Doctors, Hospitals & Pharmacies Management';
    } else {
      noticeBadge.className = 'admin-notice-pill';
      noticeText.textContent = 'View-Only: Targets and Directories managed by Admin';
    }
  }
}

// ============================================================================
// Section 4: Tab Switcher
// ============================================================================
function switchReportTab(tabKey) {
  const curUser = typeof checkAuth === 'function' ? checkAuth() : null;
  const curRole = curUser ? (window.normalizeRole ? window.normalizeRole(curUser.role) : String(curUser.role || '').toLowerCase()) : '';
  if (curRole === 'hr') {
    tabKey = 'accounts-costing';
  }
  document.querySelectorAll('.report-tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabKey);
  });
  document.querySelectorAll('.report-content-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tabPanel-${tabKey}`);
  });
  const currentUser = typeof checkAuth === 'function' ? checkAuth() : null;
  setupRolePermissions(currentUser);
  if (typeof populateUnifiedReportEmployeeFilters === 'function') {
    populateUnifiedReportEmployeeFilters(currentUser, window.selectedReportLineId);
  }
  // Explicitly ensure the activated tab's employee hierarchy is refreshed
  if (typeof populateTabHierarchyFilters === 'function') {
    try {
      populateTabHierarchyFilters(tabKey, currentUser, window.selectedReportLineId);
    } catch (e) {}
  }
  if (tabKey === 'sales') {
    if (typeof window.initPharmSalesFilters === 'function') window.initPharmSalesFilters(currentUser);
    if (typeof window.updatePharmSalesProductsForLine === 'function') window.updatePharmSalesProductsForLine(window.selectedReportLineId || 'all');
    if (typeof window.populatePharmSalesAreas === 'function') window.populatePharmSalesAreas(currentUser);
  }
  if (tabKey === 'achievements') {
    if (typeof populateAchFilters === 'function') populateAchFilters();
    if (typeof window.populateAchAreas === 'function') window.populateAchAreas();
  }
  if (tabKey === 'doctors') {
    if (typeof populateDoctorSpecialtyFilter === 'function') populateDoctorSpecialtyFilter();
  }
  if (tabKey === 'sops') {
    if (typeof window.initSopsReport === 'function') window.initSopsReport(currentUser);
    const sopsLine = document.getElementById('sopsLineSelect');
    if (sopsLine && window.selectedReportLineId && Array.from(sopsLine.options).some((o) => o.value === window.selectedReportLineId)) {
      sopsLine.value = window.selectedReportLineId;
    }
  }
  if (tabKey === 'missing-days') {
    if (typeof window.initMissingDaysTab === 'function') window.initMissingDaysTab();
    const missingLine = document.getElementById('missingLineSelect');
    if (missingLine && window.selectedReportLineId && Array.from(missingLine.options).some((o) => o.value === window.selectedReportLineId)) {
      missingLine.value = window.selectedReportLineId;
      try { if (typeof window.onMissingDaysLineChange === 'function') window.onMissingDaysLineChange(); } catch (e) {}
    }
  }
  if (tabKey === 'gps-tracing') {
    if (typeof window.initGpsTracingTab === 'function') window.initGpsTracingTab();
    const gpsLine = document.getElementById('gpsLineSelect');
    if (gpsLine && window.selectedReportLineId && Array.from(gpsLine.options).some((o) => o.value === window.selectedReportLineId)) {
      gpsLine.value = window.selectedReportLineId;
      try { if (typeof window.onGpsLineChange === 'function') window.onGpsLineChange(); } catch (e) {}
    }
  }
  if (tabKey === 'accounts-costing') {
    if (typeof window.initAccountsCostingTab === 'function') window.initAccountsCostingTab();
    const costingLine = document.getElementById('accountsCostingLineSelect');
    if (costingLine && window.selectedReportLineId && Array.from(costingLine.options).some((o) => o.value === window.selectedReportLineId)) {
      costingLine.value = window.selectedReportLineId;
      try { if (typeof window.onAccountsCostingLineChange === 'function') window.onAccountsCostingLineChange(); } catch (e) {}
    }
  }
  if (typeof window.refreshActiveReportIfVisible === 'function') {
    window.refreshActiveReportIfVisible();
  }
}
window.switchReportTab = switchReportTab;

// ============================================================================
// Section 6: Cascading Hierarchy Filters Setup
// ============================================================================
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
const MONTH_NAMES_AR = MONTH_NAMES;
window.MONTH_NAMES = MONTH_NAMES;
window.MONTH_NAMES_AR = MONTH_NAMES_AR;

function getSharedReportUsers() {
  return (window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []);
}

function initAllFilters(user) {
  populateReportLineFilter(user);
  if (typeof initPharmSalesFilters === 'function') {
    initPharmSalesFilters(user);
  }
  populateUnifiedReportEmployeeFilters(user, window.selectedReportLineId);
  if (typeof populateDoctorSpecialtyFilter === 'function') {
    populateDoctorSpecialtyFilter();
  }
}

function populateReportLineFilter(user) {
  const lineSelect = document.getElementById('reportLineFilter');
  if (!lineSelect) return;

  const currentUser = user || (typeof checkAuth === 'function' ? checkAuth() : null);
  lineSelect.replaceChildren();

  if (!currentUser) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'No Line Assigned';
    lineSelect.appendChild(opt);
    window.selectedReportLineId = '';
    lineSelect.disabled = true;
    return;
  }

  const role = window.normalizeRole ? window.normalizeRole(currentUser.role) : (currentUser.role || '').toLowerCase();
  const isRep = window.isRepRole ? window.isRepRole(currentUser) : (role === 'medical_rep' || role === 'rep');
  const allLines = (window.store && window.store.productLines ? window.store.productLines.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.productLines) || [];
  const userLines = window.getUserLines ? window.getUserLines(currentUser.id) : [];
  const curVal = lineSelect.value;

  if (isRep) {
    if (userLines.length > 0) {
      userLines.forEach((l) => {
        const opt = document.createElement('option');
        opt.value = l.id;
        opt.textContent = l.name;
        lineSelect.appendChild(opt);
      });
      lineSelect.value = userLines[0].id;
      window.selectedReportLineId = userLines[0].id;
      lineSelect.disabled = true;
    } else {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'No Line Assigned';
      lineSelect.appendChild(opt);
      window.selectedReportLineId = '';
      lineSelect.disabled = true;
    }
    return;
  }

  // Managers & Admin (Fail-Closed: only Admin/HR get allLines; GM is scoped via getUserLines)
  const isFullAdmin = role === 'admin' || role === 'hr';
  const linesToDisplay = isFullAdmin ? allLines : (Array.isArray(userLines) ? userLines : []);

  if (linesToDisplay.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'No Line Assigned';
    lineSelect.appendChild(opt);
    window.selectedReportLineId = '';
    lineSelect.disabled = true;
    return;
  }

  lineSelect.disabled = false;

  if (isFullAdmin || linesToDisplay.length > 1) {
    const optAll = document.createElement('option');
    optAll.value = 'all';
    optAll.textContent = 'All Product Lines';
    lineSelect.appendChild(optAll);
  }

  linesToDisplay.forEach((l) => {
    const opt = document.createElement('option');
    opt.value = l.id;
    opt.textContent = l.name;
    lineSelect.appendChild(opt);
  });

  if (curVal && Array.from(lineSelect.options).some((o) => o.value === curVal)) {
    lineSelect.value = curVal;
  } else {
    lineSelect.value = lineSelect.options[0]?.value || 'all';
  }
  window.selectedReportLineId = lineSelect.value;
}

window.populateReportLineFilter = populateReportLineFilter;

if (typeof document !== 'undefined') {
  document.addEventListener('pharma:store:changed', (e) => {
    if (e && e.detail && (e.detail.entity === 'productLines' || e.detail.entity === 'all')) {
      const u = typeof checkAuth === 'function' ? checkAuth() : null;
      populateReportLineFilter(u);
    }
  });
  let _sharedReportSyncTimer = null;
  document.addEventListener('pharma:storage:synced', () => {
    clearTimeout(_sharedReportSyncTimer);
    _sharedReportSyncTimer = setTimeout(() => {
      const u = typeof checkAuth === 'function' ? checkAuth() : null;
      syncReportsData();
      populateReportLineFilter(u);
      const lineParam = window.selectedReportLineId !== undefined ? window.selectedReportLineId : 'all';
      populateUnifiedReportEmployeeFilters(u, lineParam);
    }, 120);
  });
}

window.onReportLineFilterChange = function (selectedLineId) {
  window.selectedReportLineId = selectedLineId;
  const user = typeof checkAuth === 'function' ? checkAuth() : null;
  populateUnifiedReportEmployeeFilters(user, selectedLineId);
  if (typeof window.updatePharmSalesProductsForLine === 'function') {
    window.updatePharmSalesProductsForLine(selectedLineId);
  }
  if (typeof window.populatePharmSalesAreas === 'function') {
    window.populatePharmSalesAreas(user);
  }
  if (typeof window.populateAchAreas === 'function') {
    window.populateAchAreas();
  }

  const sopsLine = document.getElementById('sopsLineSelect');
  if (sopsLine && !sopsLine.disabled) {
    if (Array.from(sopsLine.options).some((o) => o.value === selectedLineId)) {
      sopsLine.value = selectedLineId;
    }
  }
  const missingLine = document.getElementById('missingLineSelect');
  if (missingLine && !missingLine.disabled) {
    if (Array.from(missingLine.options).some((o) => o.value === selectedLineId)) {
      missingLine.value = selectedLineId;
      try { if (typeof window.onMissingDaysLineChange === 'function') window.onMissingDaysLineChange(); } catch (e) {}
    }
  }
  const gpsLine = document.getElementById('gpsLineSelect');
  if (gpsLine && !gpsLine.disabled) {
    if (Array.from(gpsLine.options).some((o) => o.value === selectedLineId)) {
      gpsLine.value = selectedLineId;
      try { if (typeof window.onGpsLineChange === 'function') window.onGpsLineChange(); } catch (e) {}
    }
  }
  const costingLine = document.getElementById('accountsCostingLineSelect');
  if (costingLine && !costingLine.disabled) {
    if (Array.from(costingLine.options).some((o) => o.value === selectedLineId)) {
      costingLine.value = selectedLineId;
      try { if (typeof window.onAccountsCostingLineChange === 'function') window.onAccountsCostingLineChange(); } catch (e) {}
    }
  }

  // If the active tab has already been rendered (results are visible), refresh it with the new line
  if (typeof window.refreshActiveReportIfVisible === 'function') {
    window.refreshActiveReportIfVisible();
  }
};

window.refreshActiveReportIfVisible = function () {
  const activeBtn = document.querySelector('.report-tab-btn.active');
  const activeTab = activeBtn ? activeBtn.dataset.tab : 'sales';

  switch (activeTab) {
    case 'sales': {
      const res = document.getElementById('salesResultsContainer');
      if (res && res.style.display === 'block') {
        if (typeof window.renderSalesReport === 'function') window.renderSalesReport();
      }
      break;
    }
    case 'achievements': {
      const res = document.getElementById('achievementsResultsContainer');
      if (res && res.style.display === 'block') {
        if (typeof window.renderAchievementsReport === 'function') window.renderAchievementsReport();
      }
      break;
    }
    case 'timeline': {
      const res = document.getElementById('timelineResultsContainer');
      if (res && res.style.display === 'block') {
        if (typeof window.renderDailyTimeline === 'function') window.renderDailyTimeline();
      }
      break;
    }
    case 'coverage': {
      const res = document.getElementById('coverageResultsContainer');
      if (res && res.style.display === 'block') {
        if (typeof window.renderCoverageReport === 'function') window.renderCoverageReport();
      }
      break;
    }
    case 'doctors': {
      const res = document.getElementById('doctorsResultsContainer');
      if (res && res.style.display === 'block') {
        if (typeof window.renderDoctorsReport === 'function') window.renderDoctorsReport();
      }
      break;
    }
    case 'hospitals': {
      const res = document.getElementById('hospitalsResultsContainer');
      if (res && res.style.display === 'block') {
        if (typeof window.renderHospitalsReport === 'function') window.renderHospitalsReport();
      }
      break;
    }
    case 'pharmacies': {
      const res = document.getElementById('pharmaciesResultsContainer');
      if (res && res.style.display === 'block') {
        if (typeof window.renderPharmaciesReport === 'function') window.renderPharmaciesReport();
      }
      break;
    }
    case 'missing-days': {
      const res = document.getElementById('missingDaysResultsContainer');
      if (res && res.style.display === 'block') {
        if (typeof window.renderMissingDaysReport === 'function') window.renderMissingDaysReport();
      }
      break;
    }
    case 'gps-tracing': {
      const res = document.getElementById('gpsTracingResultsContainer');
      if (res && res.style.display === 'block') {
        if (typeof window.renderGpsTracingReport === 'function') window.renderGpsTracingReport();
      }
      break;
    }
    case 'accounts-costing': {
      const res = document.getElementById('accountsCostingResultsContainer');
      if (res && res.style.display === 'block') {
        if (typeof window.renderAccountsCostingReport === 'function') window.renderAccountsCostingReport();
      }
      break;
    }
    case 'sops': {
      const res = document.getElementById('sopsResultsContainer');
      if (res && res.style.display === 'block') {
        if (typeof window.renderSopsReport === 'function') window.renderSopsReport();
      }
      break;
    }
  }
};

/**
 * Determines the manager ID (typically DM) responsible for an area.
 * NOTE: Do NOT declare a local getAreaManagerId here — app.js defines the
 * canonical implementation and exports it as window.getAreaManagerId.
 * A local function with the same name shadows window.getAreaManagerId,
 * causing infinite recursion (Maximum call stack size exceeded).
 */

// ============================================================================
// Section 4.5: Unified 4-Tier Cascading Hierarchy Engine (Line -> LM -> DM -> Rep)
// Across all 10 Report Tabs
// ============================================================================

// REPORT_TAB_CONFIGS is declared above before initializeReportsPage

function isInactiveReportUser(u) {
  if (!u) return true;
  const st = String(u.status || '').toLowerCase().trim();
  return st === 'inactive' || st === 'disabled' || st === 'suspended' || u.isActive === false;
}

function _srUserLineIds(u) {
  if (!u) return [];
  return Array.isArray(u.lineIds) && u.lineIds.length > 0 ? u.lineIds : (u.lineId ? [u.lineId] : []);
}

function isUserInLine(userObj, targetLineId) {
  if (targetLineId === '') return false;
  if (!targetLineId || targetLineId === 'all') return true;
  if (!userObj) return false;
  const uLines = window.getUserLines ? window.getUserLines(userObj.id).map(l => l.id) : _srUserLineIds(userObj);
  return uLines.includes(targetLineId);
}

function isUserInAnyLine(userObj, allowedLineIdsSet) {
  if (!userObj || !allowedLineIdsSet || allowedLineIdsSet.size === 0) return false;
  const uLines = window.getUserLines
    ? window.getUserLines(userObj.id).map((l) => l.id)
    : _srUserLineIds(userObj);
  return uLines.some((lid) => allowedLineIdsSet.has(lid));
}

function getEffectiveLineIdsForUser(userObj) {
  if (!userObj) return new Set();
  const lines = window.getUserLines ? window.getUserLines(userObj.id) : [];
  if (lines && lines.length > 0) return new Set(lines.map((l) => l.id));
  const fallback = _srUserLineIds(userObj);
  return new Set(fallback);
}

function getLmTeamUserIds(allUsers, lmId) {
  const subs = typeof window.getAllSubordinates === 'function' ? window.getAllSubordinates(lmId) : null;
  if (Array.isArray(subs) && subs.length > 0) {
    return new Set(subs.map((u) => u.id));
  }
  const dmIds = new Set(allUsers.filter((u) => u.managerId === lmId || u.dmId === lmId).map((u) => u.id));
  const teamIds = new Set(dmIds);
  allUsers.forEach((u) => {
    if (u.managerId === lmId || u.dmId === lmId || dmIds.has(u.managerId) || dmIds.has(u.dmId)) {
      teamIds.add(u.id);
    }
  });
  return teamIds;
}

function populateTabLmOptions(tabKey, user, lineId) {
  const cfg = REPORT_TAB_CONFIGS[tabKey];
  if (!cfg) return;
  const lmSelect = document.getElementById(cfg.lmId);
  if (!lmSelect) return;

  const prevVal = lmSelect.value;
  lmSelect.replaceChildren();

  const effectiveUser = user || (typeof checkAuth === 'function' ? checkAuth() : null);
  if (!effectiveUser) {
    lmSelect.disabled = true;
    return;
  }
  const role = window.normalizeRole ? window.normalizeRole(effectiveUser.role) : (effectiveUser.role || '').toLowerCase();
  const isRep = window.isRepRole ? window.isRepRole(effectiveUser) : (role === 'medical_rep' || role === 'rep');
  const isDM = role === 'district_manager' || role === 'dm';
  const isLM = role === 'line_manager' || role === 'lm';
  const isBU = role === 'business_unit' || role === 'bu' || role === 'general_manager' || role === 'gm';
  const isPM = window.isPMRole ? window.isPMRole(effectiveUser) : (role === 'product_manager' || role === 'pm');
  const isOpenRole = role === 'admin' || role === 'hr';

  const allUsers = typeof getSharedReportUsers === 'function' ? getSharedReportUsers() : ((window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []));
  const allLms = allUsers.filter(u => {
    const r = window.normalizeRole ? window.normalizeRole(u.role) : (u.role || '').toLowerCase();
    return r === 'line_manager' || r === 'lm';
  });

  if (isRep) {
    const repDmId = effectiveUser.dmId || effectiveUser.managerId;
    const myDm = allUsers.find(u => u.id === repDmId);
    const myLm = myDm ? allUsers.find(u => u.id === myDm.managerId) : null;
    const opt = document.createElement('option');
    // A DM is not a line manager: leave the field empty rather than name one.
    opt.value = myLm ? myLm.id : '';
    opt.textContent = myLm ? `${myLm.name} (${myLm.employeeCode || 'LM'})` : 'No line manager';
    opt.selected = true;
    lmSelect.appendChild(opt);
    lmSelect.value = opt.value;
    lmSelect.disabled = true;
    return;
  }

  if (isDM) {
    const myLm = allUsers.find(u => u.id === effectiveUser.managerId);
    const opt = document.createElement('option');
    opt.value = myLm ? myLm.id : '';
    opt.textContent = myLm ? `${myLm.name} (${myLm.employeeCode || 'LM'})` : 'Line Manager';
    opt.selected = true;
    lmSelect.appendChild(opt);
    lmSelect.value = opt.value;
    lmSelect.disabled = true;
    return;
  }

  if (isLM) {
    const opt = document.createElement('option');
    opt.value = effectiveUser.id;
    opt.textContent = `${effectiveUser.name} (${effectiveUser.employeeCode || 'LM'})`;
    opt.selected = true;
    lmSelect.appendChild(opt);
    lmSelect.value = opt.value;
    lmSelect.disabled = true;
    return;
  }

  if (!isOpenRole && !isBU && !isPM) {
    lmSelect.disabled = true;
    return;
  }

  // Admin / GM / HR / BU / PM:
  lmSelect.disabled = false;
  let availableLms = allLms.filter(lm => isUserInLine(lm, lineId));

  if (isBU) {
    const subs = typeof window.getAllSubordinates === 'function' ? window.getAllSubordinates(effectiveUser.id) : [];
    const subIds = new Set(subs.map(s => s.id));
    availableLms = availableLms.filter(lm => subIds.has(lm.id) || lm.managerId === effectiveUser.id);
  } else if (isPM) {
    const pmLineIds = getEffectiveLineIdsForUser(effectiveUser);
    // No lines means no scope, not every line manager in the company
    availableLms = pmLineIds.length === 0 ? [] : availableLms.filter(lm => isUserInAnyLine(lm, pmLineIds));
  }

  // If a specific line has only 1 LM: lock/select that LM
  if (lineId && lineId !== 'all' && availableLms.length === 1) {
    const opt = document.createElement('option');
    opt.value = availableLms[0].id;
    opt.textContent = `${availableLms[0].name} (${availableLms[0].employeeCode || 'LM'})`;
    opt.selected = true;
    lmSelect.appendChild(opt);
    lmSelect.value = availableLms[0].id;
    lmSelect.disabled = true;
    return;
  }

  const optAll = document.createElement('option');
  optAll.value = 'all';
  optAll.textContent = 'All Line Managers';
  lmSelect.appendChild(optAll);

  availableLms.forEach(lm => {
    const opt = document.createElement('option');
    opt.value = lm.id;
    opt.textContent = `${lm.name} (${lm.employeeCode || 'LM'})`;
    lmSelect.appendChild(opt);
  });

  if (prevVal && Array.from(lmSelect.options).some(o => o.value === prevVal)) {
    lmSelect.value = prevVal;
  } else {
    lmSelect.value = 'all';
  }
}

function populateTabDmOptions(tabKey, user, lineId) {
  const cfg = REPORT_TAB_CONFIGS[tabKey];
  if (!cfg) return;
  const dmSelect = document.getElementById(cfg.dmId);
  if (!dmSelect) return;
  const lmSelect = document.getElementById(cfg.lmId);
  const selectedLmId = lmSelect ? lmSelect.value : 'all';

  const prevVal = dmSelect.value;
  dmSelect.replaceChildren();

  const effectiveUser = user || (typeof checkAuth === 'function' ? checkAuth() : null);
  if (!effectiveUser) {
    dmSelect.disabled = true;
    return;
  }
  const role = window.normalizeRole ? window.normalizeRole(effectiveUser.role) : (effectiveUser.role || '').toLowerCase();
  const isRep = window.isRepRole ? window.isRepRole(effectiveUser) : (role === 'medical_rep' || role === 'rep');
  const isDM = role === 'district_manager' || role === 'dm';
  const isLM = role === 'line_manager' || role === 'lm';
  const isBU = role === 'business_unit' || role === 'bu' || role === 'general_manager' || role === 'gm';
  const isPM = window.isPMRole ? window.isPMRole(effectiveUser) : (role === 'product_manager' || role === 'pm');
  const isOpenRole = role === 'admin' || role === 'hr';

  const allUsers = typeof getSharedReportUsers === 'function' ? getSharedReportUsers() : ((window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []));
  const allDms = allUsers.filter(u => {
    const r = window.normalizeRole ? window.normalizeRole(u.role) : (u.role || '').toLowerCase();
    return r === 'district_manager' || r === 'dm';
  });

  if (isRep) {
    const repDmId = effectiveUser.dmId || effectiveUser.managerId;
    const myDm = allUsers.find(u => u.id === repDmId);
    const opt = document.createElement('option');
    opt.value = myDm ? myDm.id : (repDmId || '');
    opt.textContent = myDm ? `${myDm.name} (${myDm.employeeCode || 'DM'})` : 'District Manager';
    opt.selected = true;
    dmSelect.appendChild(opt);
    dmSelect.value = opt.value;
    dmSelect.disabled = true;
    return;
  }

  if (isDM) {
    const opt = document.createElement('option');
    opt.value = effectiveUser.id;
    opt.textContent = `${effectiveUser.name} (${effectiveUser.employeeCode || 'DM'})`;
    opt.selected = true;
    dmSelect.appendChild(opt);
    dmSelect.value = opt.value;
    dmSelect.disabled = true;
    return;
  }

  if (!isOpenRole && !isBU && !isLM && !isPM) {
    dmSelect.disabled = true;
    return;
  }

  dmSelect.disabled = false;
  let availableDms = allDms.filter(dm => isUserInLine(dm, lineId));

  if (isLM) {
    availableDms = availableDms.filter(dm => dm.managerId === effectiveUser.id);
  } else if (isBU) {
    const subs = typeof window.getAllSubordinates === 'function' ? window.getAllSubordinates(effectiveUser.id) : [];
    const subIds = new Set(subs.map(s => s.id));
    availableDms = availableDms.filter(dm => subIds.has(dm.id));
    if (selectedLmId && selectedLmId !== 'all') {
      availableDms = availableDms.filter(dm => dm.managerId === selectedLmId);
    }
  } else if (isPM) {
    const pmLineIds = getEffectiveLineIdsForUser(effectiveUser);
    // No lines means no scope, not every DM in the company
    availableDms = pmLineIds.length === 0 ? [] : availableDms.filter(dm => isUserInAnyLine(dm, pmLineIds));
    if (selectedLmId && selectedLmId !== 'all') {
      availableDms = availableDms.filter(dm => dm.managerId === selectedLmId);
    }
  } else if (selectedLmId && selectedLmId !== 'all') {
    availableDms = availableDms.filter(dm => dm.managerId === selectedLmId);
  }

  const optAll = document.createElement('option');
  optAll.value = 'all';
  optAll.textContent = 'All District Managers';
  dmSelect.appendChild(optAll);

  availableDms.forEach(dm => {
    const opt = document.createElement('option');
    opt.value = dm.id;
    opt.textContent = `${dm.name} (${dm.employeeCode || 'DM'})`;
    dmSelect.appendChild(opt);
  });

  if (prevVal && Array.from(dmSelect.options).some(o => o.value === prevVal)) {
    dmSelect.value = prevVal;
  } else {
    dmSelect.value = 'all';
  }
}

function populateTabRepOptions(tabKey, user, lineId) {
  const cfg = REPORT_TAB_CONFIGS[tabKey];
  if (!cfg) return;
  const repSelect = document.getElementById(cfg.repId);
  if (!repSelect) return;
  const lmSelect = document.getElementById(cfg.lmId);
  const dmSelect = document.getElementById(cfg.dmId);
  const selectedLmId = lmSelect ? lmSelect.value : 'all';
  const selectedDmId = dmSelect ? dmSelect.value : 'all';

  const prevVal = repSelect.value;
  repSelect.replaceChildren();

  const effectiveUser = user || (typeof checkAuth === 'function' ? checkAuth() : null);
  if (!effectiveUser) {
    repSelect.disabled = true;
    return;
  }
  const role = window.normalizeRole ? window.normalizeRole(effectiveUser.role) : (effectiveUser.role || '').toLowerCase();
  const isRep = window.isRepRole ? window.isRepRole(effectiveUser) : (role === 'medical_rep' || role === 'rep');
  const isDM = role === 'district_manager' || role === 'dm';
  const isLM = role === 'line_manager' || role === 'lm';
  const isBU = role === 'business_unit' || role === 'bu' || role === 'general_manager' || role === 'gm';
  const isPM = window.isPMRole ? window.isPMRole(effectiveUser) : (role === 'product_manager' || role === 'pm');
  const isOpenRole = role === 'admin' || role === 'hr';

  const allUsers = typeof getSharedReportUsers === 'function' ? getSharedReportUsers() : ((window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []));
  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
  const allReps = allUsers.filter(u => {
    if (isInactiveReportUser(u)) return false;
    return window.isRepRole ? window.isRepRole(u) : (u.role === 'medical_rep' || u.role === 'rep');
  });

  if (isRep) {
    const opt = document.createElement('option');
    opt.value = effectiveUser.id;
    opt.textContent = `🩺 ${effectiveUser.name} (${effectiveUser.employeeCode || 'Rep'})`;
    opt.selected = true;
    repSelect.appendChild(opt);
    repSelect.value = opt.value;
    repSelect.disabled = true;
    return;
  }

  if (!isOpenRole && !isBU && !isLM && !isDM && !isPM) {
    repSelect.disabled = true;
    return;
  }

  repSelect.disabled = false;
  let availableReps = allReps.filter(rep => isUserInLine(rep, lineId));

  if (isDM) {
    availableReps = availableReps.filter(rep => rep.managerId === effectiveUser.id || rep.dmId === effectiveUser.id);
  } else if (isLM) {
    const lmTeamIds = getLmTeamUserIds(allUsers, effectiveUser.id);
    availableReps = availableReps.filter(rep => lmTeamIds.has(rep.id));
    if (selectedDmId && selectedDmId !== 'all') {
      availableReps = availableReps.filter(rep => rep.managerId === selectedDmId || rep.dmId === selectedDmId);
    }
  } else if (isBU) {
    const subs = typeof window.getAllSubordinates === 'function' ? window.getAllSubordinates(effectiveUser.id) : [];
    const subIds = new Set(subs.map(s => s.id));
    availableReps = availableReps.filter(rep => subIds.has(rep.id));
    if (selectedDmId && selectedDmId !== 'all') {
      availableReps = availableReps.filter(rep => rep.managerId === selectedDmId || rep.dmId === selectedDmId);
    } else if (selectedLmId && selectedLmId !== 'all') {
      const lmTeamIds = getLmTeamUserIds(allUsers, selectedLmId);
      availableReps = availableReps.filter(rep => lmTeamIds.has(rep.id));
    }
  } else if (isPM) {
    const pmLineIds = getEffectiveLineIdsForUser(effectiveUser);
    availableReps = availableReps.filter(rep => isUserInAnyLine(rep, pmLineIds));
    if (selectedDmId && selectedDmId !== 'all') {
      availableReps = availableReps.filter(rep => rep.managerId === selectedDmId || rep.dmId === selectedDmId);
    } else if (selectedLmId && selectedLmId !== 'all') {
      const lmTeamIds = getLmTeamUserIds(allUsers, selectedLmId);
      availableReps = availableReps.filter(rep => lmTeamIds.has(rep.id));
    }
  } else if (selectedDmId && selectedDmId !== 'all') {
    availableReps = availableReps.filter(rep => rep.managerId === selectedDmId || rep.dmId === selectedDmId);
  } else if (selectedLmId && selectedLmId !== 'all') {
    const lmTeamIds = getLmTeamUserIds(allUsers, selectedLmId);
    availableReps = availableReps.filter(rep => lmTeamIds.has(rep.id));
  }

  const optAll = document.createElement('option');
  optAll.value = 'all';
  optAll.textContent = 'All Medical Reps in Line';
  repSelect.appendChild(optAll);

  availableReps.sort((a, b) => (a.name || '').localeCompare(b.name || ''));

  availableReps.forEach(rep => {
    const opt = document.createElement('option');
    opt.value = rep.id;
    const dm = allUsers.find(u => u.id === (rep.dmId || rep.managerId));
    const dmSuffix = (selectedDmId === 'all' && dm) ? ` - DM: ${dm.name}` : '';
    opt.textContent = `🩺 ${rep.name} (${rep.employeeCode || 'Rep'}${dmSuffix})`;
    repSelect.appendChild(opt);
  });

  // Vacant territory areas (for tabs with areas or Sales/Achievements)
  if (cfg.hasArea || tabKey === 'sales' || tabKey === 'achievements') {
    try {
      let vacantAreas = allAreas.filter(a => !a.repId);
      if (lineId && lineId !== 'all') {
        vacantAreas = vacantAreas.filter(a => a.lineId === lineId);
      }
      if (isPM) {
        const pmLineIds = getEffectiveLineIdsForUser(effectiveUser);
        vacantAreas = vacantAreas.filter(a => a.lineId && pmLineIds.has(a.lineId));
      } else if (isBU) {
        const subs = typeof window.getAllSubordinates === 'function' ? window.getAllSubordinates(effectiveUser.id) : [];
        const subIds = new Set([effectiveUser.id, ...subs.map(s => s.id)]);
        vacantAreas = vacantAreas.filter(a => {
          const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsers) : null;
          return (mgrId && subIds.has(mgrId)) || (a.dmId && subIds.has(a.dmId)) || (a.lmId && subIds.has(a.lmId)) || (a.buId && subIds.has(a.buId));
        });
      } else if (isLM) {
        const lmTeamIds = getLmTeamUserIds(allUsers, effectiveUser.id);
        vacantAreas = vacantAreas.filter(a => {
          const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsers) : null;
          return a.lmId === effectiveUser.id || (mgrId && (mgrId === effectiveUser.id || lmTeamIds.has(mgrId))) || (a.dmId && lmTeamIds.has(a.dmId));
        });
      }

      if (selectedDmId && selectedDmId !== 'all') {
        vacantAreas = vacantAreas.filter(a => {
          const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsers) : null;
          return mgrId === selectedDmId || a.dmId === selectedDmId;
        });
      } else if (selectedLmId && selectedLmId !== 'all' && !isDM) {
        const selLmTeamIds = getLmTeamUserIds(allUsers, selectedLmId);
        vacantAreas = vacantAreas.filter(a => {
          const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsers) : null;
          return a.lmId === selectedLmId || (mgrId && (mgrId === selectedLmId || selLmTeamIds.has(mgrId))) || (a.dmId && selLmTeamIds.has(a.dmId));
        });
      } else if (isDM) {
        vacantAreas = vacantAreas.filter(a => {
          const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(a, allUsers) : null;
          return mgrId === effectiveUser.id || a.dmId === effectiveUser.id;
        });
      }

      if (vacantAreas.length > 0) {
        const vacantGroup = document.createElement('optgroup');
        vacantGroup.label = 'Vacant Territory Areas';
        vacantAreas.forEach(a => {
          const opt = document.createElement('option');
          opt.value = `vacant:${a.id}`;
          opt.textContent = `[Vacant] ${a.name}${a.code ? ' (' + a.code + ')' : ''}`;
          vacantGroup.appendChild(opt);
        });
        repSelect.appendChild(vacantGroup);
      }
    } catch (vacantErr) {
      console.warn('[Vacant Territory Warning] Tab ' + tabKey + ':', vacantErr);
    }
  }

  if (prevVal && Array.from(repSelect.options).some(o => o.value === prevVal)) {
    repSelect.value = prevVal;
  } else {
    repSelect.value = 'all';
  }
}

function populateTabHierarchyFilters(tabKey, user, selectedLineId) {
  const lineId = selectedLineId !== undefined && selectedLineId !== null ? selectedLineId : (window.selectedReportLineId !== undefined && window.selectedReportLineId !== null ? window.selectedReportLineId : (document.getElementById('reportLineFilter')?.value ?? 'all'));
  try { populateTabLmOptions(tabKey, user, lineId); } catch (e) { console.warn('[LM Option Warning] ' + tabKey + ':', e); }
  try { populateTabDmOptions(tabKey, user, lineId); } catch (e) { console.warn('[DM Option Warning] ' + tabKey + ':', e); }
  try { populateTabRepOptions(tabKey, user, lineId); } catch (e) { console.warn('[Rep Option Warning] ' + tabKey + ':', e); }
}
window.populateTabHierarchyFilters = populateTabHierarchyFilters;

function populateUnifiedReportEmployeeFilters(user, selectedLineId) {
  const lineId = selectedLineId !== undefined && selectedLineId !== null ? selectedLineId : (window.selectedReportLineId !== undefined && window.selectedReportLineId !== null ? window.selectedReportLineId : (document.getElementById('reportLineFilter')?.value ?? 'all'));
  const effectiveUser = user || (typeof checkAuth === 'function' ? checkAuth() : null);

  Object.keys(REPORT_TAB_CONFIGS).forEach(tabKey => {
    try {
      populateTabHierarchyFilters(tabKey, effectiveUser, lineId);
    } catch (tabErr) {
      console.warn('[Report Hierarchy Warning] Tab ' + tabKey + ':', tabErr);
    }
  });

  if (!effectiveUser) return;

  try {
    if (typeof window.populatePharmSalesAreas === 'function') {
      window.populatePharmSalesAreas(effectiveUser);
    }
  } catch (e) {
    console.warn('[Pharm Sales Areas Warning]:', e);
  }

  try {
    if (typeof window.populateAchAreas === 'function') {
      window.populateAchAreas(effectiveUser);
    }
  } catch (e) {
    console.warn('[Ach Areas Warning]:', e);
  }
}
window.populateUnifiedReportEmployeeFilters = populateUnifiedReportEmployeeFilters;

window.onReportLmChange = function (tabKey) {
  const user = typeof checkAuth === 'function' ? checkAuth() : null;
  const lineId = window.selectedReportLineId !== undefined && window.selectedReportLineId !== null ? window.selectedReportLineId : (document.getElementById('reportLineFilter')?.value ?? 'all');
  populateTabDmOptions(tabKey, user, lineId);
  populateTabRepOptions(tabKey, user, lineId);

  if (tabKey === 'sales' && typeof window.populatePharmSalesAreas === 'function') {
    window.populatePharmSalesAreas(user);
  }
  if (tabKey === 'achievements' && typeof window.populateAchAreas === 'function') {
    window.populateAchAreas(user);
  }
  if (tabKey === 'accounts-costing') {
    if (typeof window.onAccountsCostingLmChange === 'function') {
      window.onAccountsCostingLmChange();
    } else if (typeof window.onAccountsCostingLineChange === 'function') {
      window.onAccountsCostingLineChange();
    }
  }

  if (typeof window.refreshActiveReportIfVisible === 'function') {
    window.refreshActiveReportIfVisible();
  }
};

window.onReportDmChange = function (tabKey) {
  const user = typeof checkAuth === 'function' ? checkAuth() : null;
  const lineId = window.selectedReportLineId !== undefined && window.selectedReportLineId !== null ? window.selectedReportLineId : (document.getElementById('reportLineFilter')?.value ?? 'all');
  populateTabRepOptions(tabKey, user, lineId);

  if (tabKey === 'sales' && typeof window.populatePharmSalesAreas === 'function') {
    window.populatePharmSalesAreas(user);
  }
  if (tabKey === 'achievements' && typeof window.populateAchAreas === 'function') {
    window.populateAchAreas(user);
  }
  if (tabKey === 'accounts-costing' && typeof window.onAccountsCostingDmChange === 'function') {
    window.onAccountsCostingDmChange();
  }

  if (typeof window.refreshActiveReportIfVisible === 'function') {
    window.refreshActiveReportIfVisible();
  }
};

window.onReportRepChange = function (tabKey) {
  const user = typeof checkAuth === 'function' ? checkAuth() : null;
  if (tabKey === 'sales' && typeof window.populatePharmSalesAreas === 'function') {
    window.populatePharmSalesAreas(user);
  }
  if (tabKey === 'achievements' && typeof window.populateAchAreas === 'function') {
    window.populateAchAreas(user);
  }
  if (tabKey === 'accounts-costing' && typeof window.onAccountsCostingRepChange === 'function') {
    window.onAccountsCostingRepChange();
  }

  if (typeof window.refreshActiveReportIfVisible === 'function') {
    window.refreshActiveReportIfVisible();
  }
};

// Legacy backward-compatibility aliases (do not overwrite dedicated tab handlers if already loaded)
if (typeof window.onMissingDaysLineChange !== 'function') window.onMissingDaysLineChange = function () { window.onReportLmChange('missing-days'); };
if (typeof window.onMissingDaysDmChange !== 'function') window.onMissingDaysDmChange = function () { window.onReportDmChange('missing-days'); };
if (typeof window.onGpsLineChange !== 'function') window.onGpsLineChange = function () { window.onReportLmChange('gps-tracing'); };
if (typeof window.onGpsDmChange !== 'function') window.onGpsDmChange = function () { window.onReportDmChange('gps-tracing'); };
window.onDoctorLmChange = function () { window.onReportLmChange('doctors'); };
window.onDoctorDmChange = function () { window.onReportDmChange('doctors'); };
window.onPharmacyLmChange = function () { window.onReportLmChange('pharmacies'); };
window.onPharmacyDmChange = function () { window.onReportDmChange('pharmacies'); };

window.getReportHierarchyFilterScope = function (tabKey) {
  const cfg = REPORT_TAB_CONFIGS[tabKey];
  const user = (typeof checkAuth === 'function' ? checkAuth() : null);
  const lineId = window.selectedReportLineId !== undefined && window.selectedReportLineId !== null ? window.selectedReportLineId : (document.getElementById('reportLineFilter')?.value ?? 'all');

  const lmSelect = cfg ? document.getElementById(cfg.lmId) : null;
  const dmSelect = cfg ? document.getElementById(cfg.dmId) : null;
  const repSelect = cfg ? document.getElementById(cfg.repId) : null;

  const lmId = lmSelect ? lmSelect.value : 'all';
  const dmId = dmSelect ? dmSelect.value : 'all';
  const repId = repSelect ? repSelect.value : 'all';

  if (!user) {
    return {
      lineId,
      lmId,
      dmId,
      repId,
      isAllReps: false,
      isSingleRep: false,
      singleRepId: null,
      vacantAreaId: null,
      allowedReps: [],
      allowedRepIds: new Set()
    };
  }

  const role = window.normalizeRole ? window.normalizeRole(user.role) : (user.role || '').toLowerCase();
  const allUsers = typeof getSharedReportUsers === 'function' ? getSharedReportUsers() : ((window.store && window.store.users ? window.store.users.getAll() : (window.MASTER_DATA && window.MASTER_DATA.users) || []));

  const isRep = window.isRepRole ? window.isRepRole(user) : (role === 'medical_rep' || role === 'rep');
  const isDM = role === 'district_manager' || role === 'dm';
  const isLM = role === 'line_manager' || role === 'lm';
  const isBU = role === 'business_unit' || role === 'bu' || role === 'general_manager' || role === 'gm';
  const isPM = window.isPMRole ? window.isPMRole(user) : (role === 'product_manager' || role === 'pm');
  const isOpenRole = role === 'admin' || role === 'hr';

  let allowedReps = allUsers.filter(u => {
    if (isInactiveReportUser(u)) return false;
    return window.isRepRole ? window.isRepRole(u) : (u.role === 'medical_rep' || u.role === 'rep');
  });

  if (isRep) {
    allowedReps = allowedReps.filter(u => u.id === user.id);
  } else if (isDM) {
    allowedReps = allowedReps.filter(u => u.managerId === user.id || u.dmId === user.id);
  } else if (isLM) {
    const lmTeamIds = getLmTeamUserIds(allUsers, user.id);
    allowedReps = allowedReps.filter(u => lmTeamIds.has(u.id));
  } else if (isBU) {
    const subs = typeof window.getAllSubordinates === 'function' ? window.getAllSubordinates(user.id) : [];
    const subIds = new Set(subs.map(s => s.id));
    allowedReps = allowedReps.filter(u => subIds.has(u.id));
  } else if (isPM) {
    const pmLineIds = getEffectiveLineIdsForUser(user);
    allowedReps = allowedReps.filter(u => isUserInAnyLine(u, pmLineIds));
  } else if (!isOpenRole) {
    allowedReps = [];
  }

  allowedReps = allowedReps.filter(r => isUserInLine(r, lineId));

  if (lmId && lmId !== 'all') {
    const lmTeamIds = getLmTeamUserIds(allUsers, lmId);
    allowedReps = allowedReps.filter(r => lmTeamIds.has(r.id));
  }

  if (dmId && dmId !== 'all') {
    allowedReps = allowedReps.filter(r => r.managerId === dmId || r.dmId === dmId);
  }

  const isVacant = Boolean(repId && repId.startsWith('vacant:'));
  let vacantAreaId = isVacant ? repId.split(':')[1] : null;
  if (vacantAreaId && !isOpenRole) {
    const allAreasScope = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
    const targetVacant = allAreasScope.find(a => a && a.id === vacantAreaId);
    let canAccessVacant = false;
    if (targetVacant && !isRep) {
      const mgrId = typeof window.getAreaManagerId === 'function' ? window.getAreaManagerId(targetVacant, allUsers) : null;
      if (isPM) {
        const pmLineIds = getEffectiveLineIdsForUser(user);
        canAccessVacant = Boolean(targetVacant.lineId && pmLineIds.has(targetVacant.lineId));
      } else if (isBU) {
        const subs = typeof window.getAllSubordinates === 'function' ? window.getAllSubordinates(user.id) : [];
        const subIds = new Set([user.id, ...subs.map(s => s.id)]);
        canAccessVacant = Boolean((mgrId && subIds.has(mgrId)) || (targetVacant.dmId && subIds.has(targetVacant.dmId)) || (targetVacant.lmId && subIds.has(targetVacant.lmId)) || (targetVacant.buId && subIds.has(targetVacant.buId)));
      } else if (isLM) {
        const lmTeamIds = getLmTeamUserIds(allUsers, user.id);
        canAccessVacant = Boolean(targetVacant.lmId === user.id || (mgrId && (mgrId === user.id || lmTeamIds.has(mgrId))) || (targetVacant.dmId && lmTeamIds.has(targetVacant.dmId)));
      } else if (isDM) {
        canAccessVacant = Boolean(mgrId === user.id || targetVacant.dmId === user.id || targetVacant.managerId === user.id);
      }
    }
    if (!canAccessVacant) {
      vacantAreaId = null;
      allowedReps = [];
    }
  }

  if (repId && repId !== 'all' && !isVacant) {
    allowedReps = allowedReps.filter(r => r.id === repId);
  }

  const repIdsSet = new Set(allowedReps.map(r => r.id));

  return {
    lineId,
    lmId,
    dmId,
    repId,
    isAllReps: repId === 'all',
    isSingleRep: Boolean(repId && repId !== 'all' && !isVacant),
    singleRepId: (!isVacant && repId !== 'all') ? repId : null,
    vacantAreaId,
    allowedReps,
    allowedRepIds: repIdsSet
  };
};

function populateLinesFilter(lineSelect, user = null) {
  if (!lineSelect) return;
  const allLinesLabel = 'All Lines (Select All)';
  lineSelect.innerHTML = `<option value="all">${allLinesLabel}</option>`;
  const currentUser = user || (typeof checkAuth === 'function' ? checkAuth() : null);
  if (!currentUser) return;

  const allLines = (window.store && window.store.productLines ? window.store.productLines.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.productLines) || [];
  const allUsers = getSharedReportUsers();
  const role = window.normalizeRole ? window.normalizeRole(currentUser.role) : (currentUser.role || '').toLowerCase();
  const isOpenRole = role === 'admin' || role === 'hr';
  const lines = isOpenRole
    ? allLines
    : (typeof window.getUserLines === 'function' ? window.getUserLines(currentUser.id) : []);

  appendSelectOptions(lineSelect, lines, (l) => l.id, (l) => {
    const lm = allUsers.find((u) => u.id === l.lineManagerId);
    return `${l.name} ${lm ? `(${lm.name})` : ''}`;
  });
}

function populateDMsFilter(dmSelect, lmId = null, lineId = null) {
  if (!dmSelect) return;
  const allDMsLabel = 'All Districts & DMs';
  dmSelect.innerHTML = `<option value="all">${allDMsLabel}</option>`;
  const currentUser = typeof checkAuth === 'function' ? checkAuth() : null;
  if (!currentUser) return;

  const allUsers = getSharedReportUsers();
  const role = window.normalizeRole ? window.normalizeRole(currentUser.role) : (currentUser.role || '').toLowerCase();
  const isOpenRole = role === 'admin' || role === 'hr';

  let dms = allUsers.filter((u) => (window.normalizeRole ? window.normalizeRole(u.role) === 'district_manager' : (u.role === 'district_manager' || u.role === 'dm')));

  if (role === 'business_unit' || role === 'general_manager') {
    const mySubordinates = typeof window.getAllSubordinates === 'function'
      ? window.getAllSubordinates(currentUser.id)
      : [];
    const mySubordinateIds = mySubordinates.map((u) => u.id);
    dms = dms.filter((u) => mySubordinateIds.includes(u.id));
  } else if (role === 'line_manager') {
    dms = dms.filter((u) => u.managerId === currentUser.id);
  } else if (role === 'district_manager') {
    dms = dms.filter((u) => u.id === currentUser.id);
  } else if (role === 'product_manager') {
    const pmLineIds = getEffectiveLineIdsForUser(currentUser);
    dms = dms.filter((u) => isUserInAnyLine(u, pmLineIds));
  } else if (!isOpenRole) {
    dms = [];
  }

  if (lmId && lmId !== 'all') {
    dms = dms.filter((u) => u.managerId === lmId);
  }
  if (lineId && lineId !== 'all') {
    dms = dms.filter((u) => isUserInLine(u, lineId));
  }
  appendSelectOptions(dmSelect, dms, (d) => d.id, (d) => `${d.name} (${d.employeeCode || d.code || 'DM'})`);
}

function populateRepsFilter(repSelect, dmId = null, lineId = null) {
  if (!repSelect) return;
  const allRepsLabel = 'All Representatives';
  repSelect.innerHTML = `<option value="all">${allRepsLabel}</option>`;
  const currentUser = typeof checkAuth === 'function' ? checkAuth() : null;
  if (!currentUser) return;

  const allUsers = getSharedReportUsers();
  const role = window.normalizeRole ? window.normalizeRole(currentUser.role) : (currentUser.role || '').toLowerCase();
  const isOpenRole = role === 'admin' || role === 'hr';

  let reps = allUsers.filter((u) => !isInactiveReportUser(u) && (window.isRepRole ? window.isRepRole(u) : (u.role === 'medical_rep' || u.role === 'rep')));

  if (role === 'business_unit' || role === 'general_manager') {
    const mySubordinates = typeof window.getAllSubordinates === 'function'
      ? window.getAllSubordinates(currentUser.id)
      : [];
    const mySubordinateIds = mySubordinates.map((u) => u.id);
    reps = reps.filter((u) => mySubordinateIds.includes(u.id));
  } else if (role === 'line_manager') {
    const lmTeamIds = getLmTeamUserIds(allUsers, currentUser.id);
    reps = reps.filter((u) => lmTeamIds.has(u.id));
  } else if (role === 'district_manager') {
    reps = reps.filter((u) => u.managerId === currentUser.id || u.dmId === currentUser.id);
  } else if (role === 'medical_rep') {
    reps = reps.filter((u) => u.id === currentUser.id);
  } else if (role === 'product_manager') {
    const pmLineIds = getEffectiveLineIdsForUser(currentUser);
    reps = reps.filter((u) => isUserInAnyLine(u, pmLineIds));
  } else if (!isOpenRole) {
    reps = [];
  }

  if (dmId && dmId !== 'all') {
    reps = reps.filter((u) => u.managerId === dmId || u.dmId === dmId);
  }
  if (lineId && lineId !== 'all') {
    reps = reps.filter((u) => isUserInLine(u, lineId));
  }
  appendSelectOptions(repSelect, reps, (r) => r.id, (r) => `${r.name} (${r.employeeCode || r.code || 'Rep'})`);
}

// ============================================================================
function printCurrentReport() {
  window.print();
}

// ============================================================================
// Section 13: Modal Cascading Hierarchy (Line/LM -> District/DM -> Med Rep -> Area)
// ============================================================================
function populateModalHierarchy(lmSelectId, dmSelectId, repSelectId, targetRepId = null, areaSelectId = null, targetAreaId = null) {
  const allUsers = getSharedReportUsers();
  const lines = (window.store && window.store.productLines ? window.store.productLines.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.productLines) || [];
  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);
  const lmSelect = document.getElementById(lmSelectId);
  if (!lmSelect) return;

  // 1. Populate Line / LM options (safe: textContent, not innerHTML)
  renderSelectOptions(
    lmSelect,
    lines,
    (l) => l.id,
    (l) => {
      const lm = allUsers.find((u) => u.id === l.lineManagerId);
      return `${l.name} (${lm ? lm.name : 'LM'})`;
    }
  );

  // 2. Resolve selected Line / LM and District / DM from targetAreaId or targetRepId
  let selectedLineId = lines[0]?.id || '';
  let resolvedFromArea = false;
  let selectedDmId = null;

  if (targetAreaId) {
    const area = allAreas.find((a) => a.id === targetAreaId);
    if (area) {
      if (area.lineId) {
        selectedLineId = area.lineId;
        resolvedFromArea = true;
      }
      if (!targetRepId && area.repId) targetRepId = area.repId;
    }
  }

  if (targetRepId) {
    const rep = allUsers.find((u) => u.id === targetRepId);
    const repDmId = rep ? (rep.dmId || rep.managerId) : null;
    if (repDmId) {
      selectedDmId = repDmId;
      if (!resolvedFromArea) {
        const dm = allUsers.find((u) => u.id === selectedDmId);
        if (dm && (dm.lineId || dm.managerId)) {
          const line = (dm.lineId && lines.find((l) => l.id === dm.lineId)) || lines.find((l) => l.lineManagerId === dm.managerId);
          if (line) selectedLineId = line.id;
        }
      }
    }
  }
  lmSelect.value = selectedLineId;
  updateModalDMs(lmSelectId, dmSelectId, repSelectId, selectedDmId, targetRepId, areaSelectId, targetAreaId);
}

function updateModalDMs(lmSelectId, dmSelectId, repSelectId, selectedDmId = null, targetRepId = null, areaSelectId = null, targetAreaId = null) {
  const allUsers = getSharedReportUsers();
  const lines = (window.store && window.store.productLines ? window.store.productLines.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.productLines) || [];
  const lmSelect = document.getElementById(lmSelectId);
  const dmSelect = document.getElementById(dmSelectId);
  if (!dmSelect) return;
  const currentLineId = lmSelect ? lmSelect.value : (lines[0]?.id || '');
  const lineObj = lines.find((l) => l.id === currentLineId);
  const lmUserId = lineObj ? lineObj.lineManagerId : currentLineId;
  const lineLmIds = new Set();
  if (lmUserId) lineLmIds.add(lmUserId);
  allUsers.forEach((u) => {
    const r = window.normalizeRole ? window.normalizeRole(u.role) : (u.role || '').toLowerCase();
    if (r === 'line_manager' && currentLineId) {
      const uLines = typeof window.getUserLines === 'function' ? window.getUserLines(u.id).map((l) => l.id) : _srUserLineIds(u);
      if (uLines.includes(currentLineId)) lineLmIds.add(u.id);
    }
  });

  // Filter DMs under selected line / LM(s)
  const dms = allUsers.filter((u) => {
    const isDm = window.normalizeRole ? window.normalizeRole(u.role) === 'district_manager' : (u.role === 'district_manager' || u.role === 'dm');
    if (!isDm) return false;
    if (lineLmIds.size > 0 && lineLmIds.has(u.managerId)) return true;
    if (currentLineId) {
      const dmLines = typeof window.getUserLines === 'function' ? window.getUserLines(u.id).map((l) => l.id) : _srUserLineIds(u);
      return dmLines.includes(currentLineId);
    }
    return lineLmIds.size === 0;
  });
  renderSelectOptions(dmSelect, dms, (d) => d.id, (d) => `${d.name} (${d.employeeCode || 'DM'})`);

  let activeDmId = selectedDmId && dms.some((d) => d.id === selectedDmId) ? selectedDmId : (dms[0]?.id || '');
  dmSelect.value = activeDmId;
  updateModalReps(dmSelectId, repSelectId, targetRepId, areaSelectId, targetAreaId, lmSelectId);
}

function updateModalReps(dmSelectId, repSelectId, targetRepId = null, areaSelectId = null, targetAreaId = null, lmSelectId = null) {
  const allUsers = getSharedReportUsers();
  const dmSelect = document.getElementById(dmSelectId);
  const repSelect = document.getElementById(repSelectId);
  if (!repSelect) return;
  const currentDmId = dmSelect ? dmSelect.value : '';

  // Filter active Medical Reps under selected DM (preserve targetRepId if editing an inactive rep's record)
  const reps = allUsers.filter((u) => (!isInactiveReportUser(u) || u.id === targetRepId) && (window.isRepRole ? window.isRepRole(u) : (u.role === 'medical_rep' || u.role === 'rep')) && (!currentDmId || u.managerId === currentDmId || u.dmId === currentDmId));
  renderSelectOptions(repSelect, reps, (r) => r.id, (r) => `${r.name} (${r.employeeCode || 'Rep'})`);

  if (targetRepId && reps.some((r) => r.id === targetRepId)) {
    repSelect.value = targetRepId;
  } else if (reps.length > 0) {
    repSelect.value = reps[0].id;
  }

  if (areaSelectId) {
    const effLmId = lmSelectId || dmSelectId.replace('DmSelect', 'LmSelect');
    const lmSelect = document.getElementById(effLmId);
    const currentLineId = lmSelect ? lmSelect.value : null;
    updateModalAreas(repSelectId, areaSelectId, targetAreaId, currentLineId);
  }
}

function updateModalAreas(repSelectId, areaSelectId, targetAreaId = null, currentLineId = null) {
  const areaSelect = document.getElementById(areaSelectId);
  if (!areaSelect) return;
  const repSelect = document.getElementById(repSelectId);
  const repId = repSelect ? repSelect.value : null;

  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas) || []);

  let matchingAreas = [];
  if (repId) {
    matchingAreas = allAreas.filter((a) => a.repId === repId);
  }
  if (matchingAreas.length === 0 && currentLineId) {
    matchingAreas = allAreas.filter((a) => a.lineId === currentLineId);
  }
  if (matchingAreas.length === 0 && !repId && !currentLineId) {
    matchingAreas = allAreas;
  }

  const defaultLabel = '-- Select Territory / Area --';
  areaSelect.innerHTML = `<option value="">${defaultLabel}</option>`;

  matchingAreas.forEach((a) => {
    const opt = document.createElement('option');
    opt.value = a.id;
    opt.textContent = `${a.name}${a.code ? ' (' + a.code + ')' : ''}`;
    areaSelect.appendChild(opt);
  });

  if (targetAreaId && matchingAreas.some((a) => a.id === targetAreaId)) {
    areaSelect.value = targetAreaId;
  } else if (targetAreaId && allAreas.some((a) => a.id === targetAreaId)) {
    const extArea = allAreas.find((a) => a.id === targetAreaId);
    const opt = document.createElement('option');
    opt.value = extArea.id;
    opt.textContent = `${extArea.name}${extArea.code ? ' (' + extArea.code + ')' : ''}`;
    areaSelect.appendChild(opt);
    areaSelect.value = targetAreaId;
  } else if (matchingAreas.length === 1) {
    areaSelect.value = matchingAreas[0].id;
  }
}

function onDoctorModalLmChange() {
  updateModalDMs('doctorModalLmSelect', 'doctorModalDmSelect', 'doctorRepInput', null, null, 'doctorAreaInput');
}

function onDoctorModalDmChange() {
  updateModalReps('doctorModalDmSelect', 'doctorRepInput', null, 'doctorAreaInput', null, 'doctorModalLmSelect');
}

function onDoctorModalRepChange() {
  updateModalAreas('doctorRepInput', 'doctorAreaInput', null, document.getElementById('doctorModalLmSelect')?.value);
}

function onDoctorModalAreaChange() {
  const areaSelect = document.getElementById('doctorAreaInput');
  const repSelect = document.getElementById('doctorRepInput');
  if (areaSelect && repSelect && areaSelect.value) {
    const area = window.store && window.store.areas ? window.store.areas.getById(areaSelect.value) : null;
    if (area && area.repId) {
      if (repSelect.value !== area.repId && Array.from(repSelect.options).some((o) => o.value === area.repId)) {
        repSelect.value = area.repId;
      }
    }
  }
}

function onPharmacyModalLmChange() {
  updateModalDMs('pharmacyModalLmSelect', 'pharmacyModalDmSelect', 'pharmacyRepInput', null, null, 'pharmacyAreaInput');
}

function onPharmacyModalDmChange() {
  updateModalReps('pharmacyModalDmSelect', 'pharmacyRepInput', null, 'pharmacyAreaInput', null, 'pharmacyModalLmSelect');
}

function onPharmacyModalRepChange() {
  updateModalAreas('pharmacyRepInput', 'pharmacyAreaInput', null, document.getElementById('pharmacyModalLmSelect')?.value);
}

function onPharmacyModalAreaChange() {
  const areaSelect = document.getElementById('pharmacyAreaInput');
  const repSelect = document.getElementById('pharmacyRepInput');
  if (areaSelect && repSelect && areaSelect.value) {
    const area = window.store && window.store.areas ? window.store.areas.getById(areaSelect.value) : null;
    if (area && area.repId) {
      if (repSelect.value !== area.repId && Array.from(repSelect.options).some((o) => o.value === area.repId)) {
        repSelect.value = area.repId;
      }
    }
  }
}

function onHospitalModalLmChange() {
  updateModalDMs('hospitalModalLmSelect', 'hospitalModalDmSelect', 'hospitalRepInput', null, null, 'hospitalAreaInput');
}

function onHospitalModalDmChange() {
  updateModalReps('hospitalModalDmSelect', 'hospitalRepInput', null, 'hospitalAreaInput', null, 'hospitalModalLmSelect');
}

function onHospitalModalRepChange() {
  updateModalAreas('hospitalRepInput', 'hospitalAreaInput', null, document.getElementById('hospitalModalLmSelect')?.value);
}

function onHospitalModalAreaChange() {
  const areaSelect = document.getElementById('hospitalAreaInput');
  const repSelect = document.getElementById('hospitalRepInput');
  if (areaSelect && repSelect && areaSelect.value) {
    const area = window.store && window.store.areas ? window.store.areas.getById(areaSelect.value) : null;
    if (area && area.repId) {
      if (repSelect.value !== area.repId && Array.from(repSelect.options).some((o) => o.value === area.repId)) {
        repSelect.value = area.repId;
      }
    }
  }
}

window.populateModalHierarchy = populateModalHierarchy;
window.updateModalDMs = updateModalDMs;
window.updateModalReps = updateModalReps;
window.updateModalAreas = updateModalAreas;
window.onDoctorModalLmChange = onDoctorModalLmChange;
window.onDoctorModalDmChange = onDoctorModalDmChange;
window.onDoctorModalRepChange = onDoctorModalRepChange;
window.onDoctorModalAreaChange = onDoctorModalAreaChange;
window.onPharmacyModalLmChange = onPharmacyModalLmChange;
window.onPharmacyModalDmChange = onPharmacyModalDmChange;
window.onPharmacyModalRepChange = onPharmacyModalRepChange;
window.onPharmacyModalAreaChange = onPharmacyModalAreaChange;
window.onHospitalModalLmChange = onHospitalModalLmChange;
window.onHospitalModalDmChange = onHospitalModalDmChange;
window.onHospitalModalRepChange = onHospitalModalRepChange;
window.onHospitalModalAreaChange = onHospitalModalAreaChange;


// ============================================================================
// Section 14: Excel / CSV Bulk Import Engine (Admin Only)
// ============================================================================
// Global cache for parsed records awaiting import
let pendingDoctorsImport = [];
let pendingPharmaciesImport = [];

/**
 * Universal CSV Parser handling escaped commas and quotes
 */
function parseCSV(text) {
  const src = String(text || '').trim();
  if (!src) return [];
  const rows = [];
  let row = [];
  let currentCell = '';
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const char = src[i];
    const nextChar = src[i + 1];
    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        currentCell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      row.push(currentCell.trim());
      currentCell = '';
    } else if ((char === '\r' || char === '\n') && !inQuotes) {
      if (char === '\r' && nextChar === '\n') i++;
      row.push(currentCell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      currentCell = '';
    } else {
      currentCell += char;
    }
  }
  row.push(currentCell.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  if (!rows.length) return [];
  const headers = rows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]/g, ''));
  const data = [];
  for (let i = 1; i < rows.length; i++) {
    const values = rows[i];
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = values[idx] || '';
    });
    data.push(obj);
  }
  return data;
}

/**
 * Helper to download binary Base64 files as authentic XLSX
 */
function downloadBase64Excel(base64Data, filename) {
  try {
    const byteCharacters = atob(base64Data);
    const byteNumbers = new Array(byteCharacters.length);
    for (let i = 0; i < byteCharacters.length; i++) {
      byteNumbers[i] = byteCharacters.charCodeAt(i);
    }
    const byteArray = new Uint8Array(byteNumbers);
    const blob = new Blob([byteArray], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const link = document.createElement('a');
    const objUrl = URL.createObjectURL(blob);
    link.href = objUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(objUrl), 1000);
  } catch (err) {
    console.error('Download base64 failed, falling back to direct link:', err);
    const link = document.createElement('a');
    link.href = `templates/${filename}`;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}

/**
 * Official Template Download Handlers
 */
function downloadDoctorsTemplate() {
  if (window.EXCEL_TEMPLATES && window.EXCEL_TEMPLATES.doctors) {
    downloadBase64Excel(window.EXCEL_TEMPLATES.doctors, 'PharmaCare_Doctors_Template.xlsx');
  } else {
    const link = document.createElement('a');
    link.href = 'templates/PharmaCare_Doctors_Template.xlsx';
    link.download = 'PharmaCare_Doctors_Template.xlsx';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}
window.downloadDoctorsTemplate = downloadDoctorsTemplate;

function downloadPharmaciesTemplate() {
  if (window.EXCEL_TEMPLATES && window.EXCEL_TEMPLATES.pharmacies) {
    downloadBase64Excel(window.EXCEL_TEMPLATES.pharmacies, 'PharmaCare_Pharmacies_Template.xlsx');
  } else {
    const link = document.createElement('a');
    link.href = 'templates/PharmaCare_Pharmacies_Template.xlsx';
    link.download = 'PharmaCare_Pharmacies_Template.xlsx';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}
window.downloadPharmaciesTemplate = downloadPharmaciesTemplate;

/**
 * Import Modal Controls & Handlers
 */
function openImportDoctorsModal() {
  const user = checkAuth();
  const isAdmin = window.isAdmin ? window.isAdmin(user) : ((user && user.role) === 'admin');
  if (!isAdmin) {
    if (typeof showToast === 'function') {
      showToast('Permission Denied: Admin only.', 'error');
    }
    return;
  }
  const modal = document.getElementById('importDoctorsModal');
  if (modal) modal.style.display = 'flex';

  pendingDoctorsImport = [];
  const fileInput = document.getElementById('doctorsFileInput');
  if (fileInput) fileInput.value = '';
  const fileNameDisplay = document.getElementById('doctorsSelectedFileName');
  if (fileNameDisplay) {
    fileNameDisplay.style.display = 'none';
    fileNameDisplay.textContent = '';
  }
  const previewContainer = document.getElementById('doctorsPreviewContainer');
  if (previewContainer) previewContainer.style.display = 'none';
  const tableBody = document.getElementById('doctorsPreviewTableBody');
  if (tableBody) tableBody.innerHTML = '';
  const badges = document.getElementById('doctorsValidationBadges');
  if (badges) badges.innerHTML = '';
  const confirmBtn = document.getElementById('btnConfirmImportDoctors');
  if (confirmBtn) confirmBtn.disabled = true;
  const resultBox = document.getElementById('doctorsImportResult');
  if (resultBox) {
    resultBox.style.display = 'none';
    resultBox.innerHTML = '';
  }

  populateModalHierarchy('importDoctorsLmSelect', 'importDoctorsDmSelect', 'importDoctorsRepSelect');
}
window.openImportDoctorsModal = openImportDoctorsModal;

function closeImportDoctorsModal() {
  const modal = document.getElementById('importDoctorsModal');
  if (modal) modal.style.display = 'none';
  pendingDoctorsImport = [];
}
window.closeImportDoctorsModal = closeImportDoctorsModal;

function onDoctorsImportLmChange() {
  updateModalDMs('importDoctorsLmSelect', 'importDoctorsDmSelect', 'importDoctorsRepSelect');
}
window.onDoctorsImportLmChange = onDoctorsImportLmChange;

function onDoctorsImportDmChange() {
  updateModalReps('importDoctorsDmSelect', 'importDoctorsRepSelect');
}
window.onDoctorsImportDmChange = onDoctorsImportDmChange;

function onDoctorsImportRepChange() {}
window.onDoctorsImportRepChange = onDoctorsImportRepChange;

function handleDoctorsFileSelected(event) {
  const file = event && event.target && event.target.files && event.target.files[0];
  if (!file) return;

  const fileNameDisplay = document.getElementById('doctorsSelectedFileName');
  if (fileNameDisplay) {
    fileNameDisplay.style.display = 'block';
    fileNameDisplay.textContent = file.name;
  }

  

  const processRows = (rows) => {
    if (!rows || !rows.length) {
      if (typeof showToast === 'function') {
        showToast('Selected file is empty or incompatible.', 'warning');
      }
      return;
    }

    const allUsers = getSharedReportUsers();
    const defaultRepSelect = document.getElementById('importDoctorsRepSelect');
    const defaultRepId = defaultRepSelect ? defaultRepSelect.value : '';

    pendingDoctorsImport = [];
    let validCount = 0;
    let invalidCount = 0;
    const tableRowsHtml = [];

    rows.forEach((r, idx) => {
      const name = String(r.doctorname || r.name || r.doctor || r['اسمالطبيب'] || r['الطبيب'] || '').trim();
      const specialty = String(r.specialty || r.speciality || r.spec || r['التخصص'] || 'Internal Medicine').trim();
      let docClass = String(r.class || r.classification || r['الفئة'] || 'A').trim().toUpperCase();
      if (!['A', 'B', 'C'].includes(docClass)) docClass = 'A';
      const address = String(r.address || r.clinicaddress || r['العنوان'] || '').trim();
      const phone = String(r.phone || r.mobile || r.telephone || r['الهاتف'] || '').trim();
      const rowAreaText = String(r.area || r.areaName || r.territory || r.brick || r['المنطقة'] || '').trim();

      const repKey = String(r.repcode || r.repid || r.rep || r.assignedrep || r['المندوب'] || '').trim();
      let matchedRep = null;
      if (repKey) {
        matchedRep = allUsers.find((u) => 
          String(u.id).toLowerCase() === repKey.toLowerCase() ||
          String(u.employeeCode || '').toLowerCase() === repKey.toLowerCase() ||
          String(u.code || '').toLowerCase() === repKey.toLowerCase() ||
          String(u.name || '').toLowerCase() === repKey.toLowerCase()
        );
      }
      if (!matchedRep && defaultRepId) {
        matchedRep = allUsers.find((u) => u.id === defaultRepId);
      }

      const isValid = Boolean(name && address);
      if (isValid) {
        validCount++;
        pendingDoctorsImport.push({
          rowNumber: idx + 1,
          name,
          specialty,
          class: docClass,
          address,
          phone,
          area: rowAreaText,
          repId: matchedRep ? matchedRep.id : (defaultRepId || null)
        });
      } else {
        invalidCount++;
      }

      const statusBadge = isValid
        ? `<span class="badge badge-import-valid">Valid</span>`
        : `<span class="badge badge-import-invalid">Missing Data</span>`;

      const repName = matchedRep ? matchedRep.name : 'Unassigned';

      tableRowsHtml.push(`
        <tr>
          <td>${idx + 1}</td>
          <td>${statusBadge}</td>
          <td><strong>${window.escapeHtml(name || '-')}</strong></td>
          <td>${window.escapeHtml(specialty || '-')}</td>
          <td>${window.escapeHtml(docClass)}</td>
          <td>${window.escapeHtml(address || '-')}</td>
          <td>${window.escapeHtml(phone || '-')}</td>
          <td>${window.escapeHtml(repName)}</td>
        </tr>
      `);
    });

    const tableBody = document.getElementById('doctorsPreviewTableBody');
    if (tableBody) tableBody.innerHTML = tableRowsHtml.slice(0, 200).join('') + (tableRowsHtml.length > 200 ? `<tr><td colspan="8">Preview shows first 200 of ${tableRowsHtml.length} rows.</td></tr>` : '');

    const badgesContainer = document.getElementById('doctorsValidationBadges');
    if (badgesContainer) {
      badgesContainer.innerHTML = `
        <span class="badge badge-import-total">Total: ${rows.length}</span>
        <span class="badge badge-import-valid-pill">Valid: ${validCount}</span>
        ${invalidCount > 0 ? `<span class="badge badge-import-invalid-pill">Invalid: ${invalidCount}</span>` : ''}
      `;
    }

    const previewContainer = document.getElementById('doctorsPreviewContainer');
    if (previewContainer) previewContainer.style.display = 'block';

    const confirmBtn = document.getElementById('btnConfirmImportDoctors');
    if (confirmBtn) confirmBtn.disabled = (validCount === 0);
  };

  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!['csv', 'xlsx', 'xls'].includes(ext)) {
    if (typeof showToast === 'function') showToast('Invalid file format. Only .csv, .xlsx, and .xls files are supported.', 'error');
    if (event && event.target) event.target.value = '';
    return;
  }
  if (ext === 'csv') {
    if (file.size > 10 * 1024 * 1024) {
      if (typeof showToast === 'function') showToast('Import file is too large (max 10 MB). Split it and retry.', 'error');
      if (event && event.target) event.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onerror = function() {
      if (typeof showToast === 'function') showToast('Failed to read CSV file.', 'error');
      if (event && event.target) event.target.value = '';
    };
    reader.onload = function(e) {
      try {
        const text = e.target.result;
        const rows = parseCSV(text);
        if (rows.length > 20000) {
          if (typeof showToast === 'function') showToast(`Import file has too many rows (${rows.length}; max 20000). Split it and retry.`, 'error');
          return;
        }
        processRows(rows);
      } catch (err) {
        console.error('CSV parse error:', err);
        if (typeof showToast === 'function') showToast('Error parsing CSV file', 'error');
      } finally {
        if (event && event.target) event.target.value = '';
      }
    };
    reader.readAsText(file);
  } else {
    parseExcelFile(file, (rows) => {
      processRows(rows);
      if (event && event.target) event.target.value = '';
    }, () => {
      if (event && event.target) event.target.value = '';
    });
  }
}
window.handleDoctorsFileSelected = handleDoctorsFileSelected;

function resolveImportHierarchyBindings(repId, defaultArea, allUsers, allLines) {
  let dmId = null;
  let lmId = null;
  const repObj = repId ? allUsers.find((u) => u.id === repId) : null;
  const lineId = (defaultArea && defaultArea.lineId)
    || (repObj && (repObj.lineId || (Array.isArray(repObj.lineIds) && repObj.lineIds[0])))
    || null;

  if (repId) {
    const directMgrId = repObj ? (repObj.dmId || repObj.managerId) : null;
    if (directMgrId) {
      const directMgr = allUsers.find((u) => u.id === directMgrId);
      if (directMgr) {
        const mgrRole = window.normalizeRole ? window.normalizeRole(directMgr.role) : (directMgr.role || '').toLowerCase();
        if (mgrRole === 'district_manager' || mgrRole === 'dm') {
          dmId = directMgr.id;
          if (directMgr.managerId) {
            const lmObj = allUsers.find((u) => u.id === directMgr.managerId);
            if (lmObj) lmId = lmObj.id;
          }
        } else if (mgrRole === 'line_manager' || mgrRole === 'lm') {
          lmId = directMgr.id;
        }
      }
    }
  } else if (defaultArea) {
    const areaDmId = typeof window.getAreaManagerId === 'function'
      ? window.getAreaManagerId(defaultArea, allUsers)
      : (defaultArea.dmId || defaultArea.districtManagerId || null);
    if (areaDmId) {
      dmId = areaDmId;
      const dmObj = allUsers.find((u) => u.id === areaDmId);
      if (dmObj && dmObj.managerId) {
        const lmObj = allUsers.find((u) => u.id === dmObj.managerId);
        if (lmObj) lmId = lmObj.id;
      }
    } else if (defaultArea.lmId || defaultArea.managerId) {
      const lmCandidate = allUsers.find((u) => u.id === (defaultArea.lmId || defaultArea.managerId));
      if (lmCandidate) {
        const r = window.normalizeRole ? window.normalizeRole(lmCandidate.role) : (lmCandidate.role || '').toLowerCase();
        if (r === 'line_manager' || r === 'lm') lmId = lmCandidate.id;
      }
    }
  }

  if (!lmId && lineId) {
    const lineObj = allLines.find((l) => l.id === lineId);
    if (lineObj && lineObj.lineManagerId) lmId = lineObj.lineManagerId;
  }

  return { dmId, lmId, lineId };
}

/**
 * The existing doctor an imported row duplicates, or null.
 * A row with a rep or a phone is matched by that. A row with neither is matched by
 * name, and by name plus area when the row names an area, so two doctors who share a
 * name in two different areas stay two doctors instead of one being dropped.
 */
function doctorImportAreaMatches(record, rowAreaName, allAreas) {
  if (!rowAreaName) return true;
  const direct = String((record && record.area) || '').trim().toLowerCase();
  if (direct && direct === rowAreaName) return true;
  const areaObj = (record && record.areaId) ? (allAreas || []).find((a) => a.id === record.areaId) : null;
  if (areaObj) {
    const n = String(areaObj.name || '').trim().toLowerCase();
    const c = String(areaObj.code || '').trim().toLowerCase();
    if ((n && n === rowAreaName) || (c && c === rowAreaName)) return true;
  }
  return false;
}

function findDuplicateDoctor(item, existingDocs, rowAreaName, allAreas) {
  const normName = String((item && item.name) || '').trim().toLowerCase();
  const normPhone = String((item && item.phone) || '').trim();
  const repId = item && item.repId;
  const areaName = String(rowAreaName || '').trim().toLowerCase();
  return (existingDocs || []).find((d) => {
    if (String((d && d.name) || '').trim().toLowerCase() !== normName) return false;
    if (repId && d.repId === repId) return true;
    if (normPhone && String(d.phone || '').trim() === normPhone) return true;
    if (!repId && !normPhone) {
      if (!areaName) return true;
      return doctorImportAreaMatches(d, areaName, allAreas);
    }
    return false;
  }) || null;
}

/**
 * Why an imported row was treated as a duplicate, in the words the summary shows.
 */
function describeImportSkip(item, match, rowAreaName) {
  const normPhone = String((item && item.phone) || '').trim();
  if (item && item.repId && match && match.repId === item.repId) return 'Same name and rep';
  if (normPhone && match && String(match.phone || '').trim() === normPhone) return 'Same phone number';
  if (rowAreaName) return 'Same name in the same area';
  return 'Same name, and no rep, phone or area to tell them apart';
}

/**
 * The keys an imported pharmacy row is matched by, and the keys an existing pharmacy
 * record answers to. Name plus rep, then name plus address, then name plus area, and
 * name alone only when the row carries none of the three.
 */
function getPharmacyImportKeys(item) {
  const n = String((item && item.name) || '').trim().toLowerCase();
  if (!n) return [];
  const a = String((item && item.address) || '').trim().toLowerCase();
  const area = String((item && (item.area || item.areaName || item.brick)) || '').trim().toLowerCase();
  const keys = [];
  if (item && item.repId) keys.push(`rep:${n}::${item.repId}`);
  if (a) keys.push(`addr:${n}::${a}`);
  else if (area) keys.push(`area:${n}::${area}`);
  else keys.push(`name:${n}`);
  return keys;
}

function describePharmacySkip(item) {
  const a = String((item && item.address) || '').trim().toLowerCase();
  const area = String((item && (item.area || item.areaName || item.brick)) || '').trim().toLowerCase();
  if (item && item.repId) return 'Same name and rep';
  if (a) return 'Same name and address';
  if (area) return 'Same name and area';
  return 'Same name, and no rep, address or area to tell them apart';
}

/**
 * Shows what an import did in the modal that ran it: how many rows landed, and every
 * row that was skipped with its row number and name, so whoever uploaded the file can
 * see what did not come through instead of finding out later.
 */
function renderImportResult(resultId, previewContainerId, confirmBtnId, importedCount, skippedRows, entityLabel) {
  const preview = document.getElementById(previewContainerId);
  if (preview) preview.style.display = 'none';
  const confirmBtn = document.getElementById(confirmBtnId);
  if (confirmBtn) confirmBtn.disabled = true;
  const box = document.getElementById(resultId);
  if (!box) return;
  const skipped = Array.isArray(skippedRows) ? skippedRows : [];
  const total = importedCount + skipped.length;
  const headline = skipped.length
    ? `<strong>${importedCount}</strong> of <strong>${total}</strong> rows imported, <strong>${skipped.length}</strong> skipped.`
    : `<strong>${importedCount}</strong> ${window.escapeHtml(entityLabel)} imported. No rows were skipped.`;
  const tableHtml = skipped.length
    ? `<div class="import-result-table-wrapper" style="margin-top: 10px;">
        <table class="report-table" style="width: 100%; font-size: 0.82rem;">
          <thead>
            <tr><th>Row</th><th>Name</th><th>Why it was skipped</th></tr>
          </thead>
          <tbody>
            ${skipped.map((row) => `<tr>
              <td>${window.escapeHtml(row.row)}</td>
              <td>${window.escapeHtml(row.name || '-')}</td>
              <td>${window.escapeHtml(row.reason || 'Already in the directory')}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>`
    : '';
  box.innerHTML = `
    <div class="alert ${skipped.length ? 'alert-warning' : 'alert-success'}" style="margin-bottom: 12px;">
      <div style="font-weight: 700; margin-bottom: 6px;">Import finished</div>
      <div>${headline}</div>
      ${tableHtml}
    </div>`;
  box.style.display = 'block';
  if (typeof box.scrollIntoView === 'function') {
    try { box.scrollIntoView({ block: 'nearest' }); } catch (e) {}
  }
}

async function confirmImportDoctors() {
  const user = checkAuth();
  const isAdmin = window.isAdmin ? window.isAdmin(user) : ((user && user.role) === 'admin');
  if (!isAdmin) {
    if (typeof showToast === 'function') showToast('Permission Denied: Admin only.', 'error');
    return;
  }

  if (!pendingDoctorsImport || !pendingDoctorsImport.length) {
    if (typeof showToast === 'function') showToast('No valid records to import.', 'warning');
    return;
  }

  const allSpecs = (window.store && window.store.specialties ? window.store.specialties.getAll() : (window.MASTER_DATA && window.MASTER_DATA.specialties)) || [];
  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas)) || [];
  const allUsers = getSharedReportUsers();
  const allLines = (window.store && window.store.productLines ? window.store.productLines.getAll() : (window.MASTER_DATA && window.MASTER_DATA.productLines)) || [];

  let importedCount = 0;
  const skippedRows = [];
  pendingDoctorsImport.forEach((item, index) => {
    const rawSpec = String(item.specialty || "").trim().toLowerCase();
    const foundSpec = allSpecs.find((s) => 
      (s.name && s.name.toLowerCase() === rawSpec) || 
      (s.id && s.id.toLowerCase() === rawSpec) || 
      (s.code && s.code.toLowerCase() === rawSpec) || 
      (Array.isArray(s.aliases) && s.aliases.some((a) => a.toLowerCase() === rawSpec))
    );
    const specialtyId = foundSpec ? foundSpec.id : 'spec_other';
    const specialty = foundSpec ? foundSpec.name : (item.specialty || 'Other');
    const specialtyAr = foundSpec ? (foundSpec.nameAr || foundSpec.name) : specialty;

    const existingDocs = (window.store && window.store.doctors ? window.store.doctors.getAll() : (window.MASTER_DATA && window.MASTER_DATA.doctors)) || [];
    const rowAreaName = String(item.area || item.areaName || item.brick || '').trim().toLowerCase();
    // A row with neither a rep nor a phone is matched by name, and by name plus area
    // when it names an area; without any fallback every re-import added the row again.
    const duplicateDoctor = findDuplicateDoctor(item, existingDocs, rowAreaName, allAreas);
    if (duplicateDoctor) {
      skippedRows.push({
        row: item.rowNumber || (index + 1),
        name: item.name || '',
        reason: describeImportSkip(item, duplicateDoctor, rowAreaName)
      });
      return;
    }

    const repAreas = item.repId ? allAreas.filter((a) => a.repId === item.repId) : [];
    // Use the area named on the row when it matches one of the rep's areas; only
    // fall back to the rep's area when it is unambiguous, never to "the first one".
    const rowArea = rowAreaName
      ? repAreas.find((a) => String(a.name || '').trim().toLowerCase() === rowAreaName || String(a.code || '').trim().toLowerCase() === rowAreaName)
      : null;
    const defaultArea = rowArea || (repAreas.length === 1 ? repAreas[0] : null);
    const { dmId, lmId, lineId } = resolveImportHierarchyBindings(item.repId, defaultArea, allUsers, allLines);

    const doctorObj = {
      id: typeof window.genId === 'function' ? window.genId('doc_') : ('doc_' + Date.now() + '_' + index + '_' + Math.random().toString(36).slice(2, 6)),
      name: item.name,
      specialtyId,
      specialty,
      specialtyAr,
      class: item.class || 'A',
      address: item.address,
      clinicAddress: item.address,
      phone: item.phone || '',
      repId: item.repId,
      dmId,
      lmId,
      areaId: defaultArea ? defaultArea.id : null,
      // The territory named on the row is a better answer than the address when no
      // area record matches it, and it is what the duplicate check compares.
      area: defaultArea ? defaultArea.name : (String(item.area || '').trim() || item.address || ''),
      lineId,
      visitsThisQuarter: 0
    };

    if (window.store && window.store.doctors && typeof window.store.doctors.save === 'function') {
      window.store.doctors.save(doctorObj);
    } else {
      if (!window.MASTER_DATA) window.MASTER_DATA = {};
      if (!Array.isArray(window.MASTER_DATA.doctors)) window.MASTER_DATA.doctors = [];
      window.MASTER_DATA.doctors.unshift(doctorObj);
    }
    importedCount++;
  });

  if (typeof window.saveDataToStorage === 'function') window.saveDataToStorage();
  if (typeof window.pushLocalToCloud === 'function') {
    try { await window.pushLocalToCloud(true); } catch (e) {}
  }
  if (typeof document !== 'undefined' && typeof CustomEvent === 'function') {
    document.dispatchEvent(new CustomEvent('pharma:store:changed', { detail: { entity: 'doctors', action: 'import' } }));
  }

  pendingDoctorsImport = [];
  renderImportResult('doctorsImportResult', 'doctorsPreviewContainer', 'btnConfirmImportDoctors', importedCount, skippedRows, 'doctors');

  if (typeof showToast === 'function') {
    if (window.__saveFailed || window.__masterPushDirty) {
      showToast((window.__saveFailed && window.__saveFailed.message) || `Imported ${importedCount} doctors locally only — server sync failed.`, 'error');
    } else if (skippedRows.length) {
      showToast(`Imported ${importedCount} doctors. ${skippedRows.length} row(s) skipped - see the summary.`, 'warning');
    } else {
      showToast(`Successfully imported ${importedCount} doctors!`, 'success');
    }
  }

  if (typeof renderDoctorsReport === 'function') {
    renderDoctorsReport();
  }
}
window.confirmImportDoctors = confirmImportDoctors;

function openImportPharmaciesModal() {
  const user = checkAuth();
  const isAdmin = window.isAdmin ? window.isAdmin(user) : ((user && user.role) === 'admin');
  if (!isAdmin) {
    if (typeof showToast === 'function') {
      showToast('Permission Denied: Admin only.', 'error');
    }
    return;
  }
  const modal = document.getElementById('importPharmaciesModal');
  if (modal) modal.style.display = 'flex';

  pendingPharmaciesImport = [];
  const fileInput = document.getElementById('pharmaciesFileInput');
  if (fileInput) fileInput.value = '';
  const fileNameDisplay = document.getElementById('pharmaciesSelectedFileName');
  if (fileNameDisplay) {
    fileNameDisplay.style.display = 'none';
    fileNameDisplay.textContent = '';
  }
  const previewContainer = document.getElementById('pharmaciesPreviewContainer');
  if (previewContainer) previewContainer.style.display = 'none';
  const tableBody = document.getElementById('pharmaciesPreviewTableBody');
  if (tableBody) tableBody.innerHTML = '';
  const badges = document.getElementById('pharmaciesValidationBadges');
  if (badges) badges.innerHTML = '';
  const confirmBtn = document.getElementById('btnConfirmImportPharmacies');
  if (confirmBtn) confirmBtn.disabled = true;
  const resultBox = document.getElementById('pharmaciesImportResult');
  if (resultBox) {
    resultBox.style.display = 'none';
    resultBox.innerHTML = '';
  }

  populateModalHierarchy('importPharmaciesLmSelect', 'importPharmaciesDmSelect', 'importPharmaciesRepSelect');
}
window.openImportPharmaciesModal = openImportPharmaciesModal;

function closeImportPharmaciesModal() {
  const modal = document.getElementById('importPharmaciesModal');
  if (modal) modal.style.display = 'none';
  pendingPharmaciesImport = [];
}
window.closeImportPharmaciesModal = closeImportPharmaciesModal;

function onPharmaciesImportLmChange() {
  updateModalDMs('importPharmaciesLmSelect', 'importPharmaciesDmSelect', 'importPharmaciesRepSelect');
}
window.onPharmaciesImportLmChange = onPharmaciesImportLmChange;

function onPharmaciesImportDmChange() {
  updateModalReps('importPharmaciesDmSelect', 'importPharmaciesRepSelect');
}
window.onPharmaciesImportDmChange = onPharmaciesImportDmChange;

function onPharmaciesImportRepChange() {}
window.onPharmaciesImportRepChange = onPharmaciesImportRepChange;

function handlePharmaciesFileSelected(event) {
  const file = event && event.target && event.target.files && event.target.files[0];
  if (!file) return;

  const fileNameDisplay = document.getElementById('pharmaciesSelectedFileName');
  if (fileNameDisplay) {
    fileNameDisplay.style.display = 'block';
    fileNameDisplay.textContent = file.name;
  }

  

  const processRows = (rows) => {
    if (!rows || !rows.length) {
      if (typeof showToast === 'function') {
        showToast('Selected file is empty or incompatible.', 'warning');
      }
      return;
    }

    const allUsers = getSharedReportUsers();
    const defaultRepSelect = document.getElementById('importPharmaciesRepSelect');
    const defaultRepId = defaultRepSelect ? defaultRepSelect.value : '';

    pendingPharmaciesImport = [];
    let validCount = 0;
    let invalidCount = 0;
    const tableRowsHtml = [];

    rows.forEach((r, idx) => {
      const name = String(r.pharmacyname || r.name || r.pharmacy || r['اسمالصيدلية'] || r['الصيدلية'] || '').trim();
      const address = String(r.address || r['العنوان'] || '').trim();
      const contactPerson = String(r.contactperson || r.contact || r['المسؤول'] || '').trim();
      const phone = String(r.phone || r.mobile || r.telephone || r['الهاتف'] || '').trim();
      const rowAreaText = String(r.area || r.areaName || r.territory || r.brick || r['المنطقة'] || '').trim();

      const repKey = String(r.repcode || r.repid || r.rep || r.assignedrep || r['المندوب'] || '').trim();
      let matchedRep = null;
      if (repKey) {
        matchedRep = allUsers.find((u) => 
          String(u.id).toLowerCase() === repKey.toLowerCase() ||
          String(u.employeeCode || '').toLowerCase() === repKey.toLowerCase() ||
          String(u.code || '').toLowerCase() === repKey.toLowerCase() ||
          String(u.name || '').toLowerCase() === repKey.toLowerCase()
        );
      }
      if (!matchedRep && defaultRepId) {
        matchedRep = allUsers.find((u) => u.id === defaultRepId);
      }

      const isValid = Boolean(name && address);
      if (isValid) {
        validCount++;
        pendingPharmaciesImport.push({
          rowNumber: idx + 1,
          name,
          address,
          contactPerson,
          phone,
          area: rowAreaText,
          repId: matchedRep ? matchedRep.id : (defaultRepId || null)
        });
      } else {
        invalidCount++;
      }

      const statusBadge = isValid
        ? `<span class="badge badge-import-valid">Valid</span>`
        : `<span class="badge badge-import-invalid">Missing Data</span>`;

      const repName = matchedRep ? matchedRep.name : 'Unassigned';

      tableRowsHtml.push(`
        <tr>
          <td>${idx + 1}</td>
          <td>${statusBadge}</td>
          <td><strong>${window.escapeHtml(name || '-')}</strong></td>
          <td>${window.escapeHtml(address || '-')}</td>
          <td>${window.escapeHtml(contactPerson || '-')}</td>
          <td>${window.escapeHtml(phone || '-')}</td>
          <td>${window.escapeHtml(repName)}</td>
        </tr>
      `);
    });

    const tableBody = document.getElementById('pharmaciesPreviewTableBody');
    if (tableBody) tableBody.innerHTML = tableRowsHtml.slice(0, 200).join('') + (tableRowsHtml.length > 200 ? `<tr><td colspan="8">Preview shows first 200 of ${tableRowsHtml.length} rows.</td></tr>` : '');

    const badgesContainer = document.getElementById('pharmaciesValidationBadges');
    if (badgesContainer) {
      badgesContainer.innerHTML = `
        <span class="badge badge-import-total">Total: ${rows.length}</span>
        <span class="badge badge-import-valid-pill">Valid: ${validCount}</span>
        ${invalidCount > 0 ? `<span class="badge badge-import-invalid-pill">Invalid: ${invalidCount}</span>` : ''}
      `;
    }

    const previewContainer = document.getElementById('pharmaciesPreviewContainer');
    if (previewContainer) previewContainer.style.display = 'block';

    const confirmBtn = document.getElementById('btnConfirmImportPharmacies');
    if (confirmBtn) confirmBtn.disabled = (validCount === 0);
  };

  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!['csv', 'xlsx', 'xls'].includes(ext)) {
    if (typeof showToast === 'function') showToast('Invalid file format. Only .csv, .xlsx, and .xls files are supported.', 'error');
    if (event && event.target) event.target.value = '';
    return;
  }
  if (ext === 'csv') {
    if (file.size > 10 * 1024 * 1024) {
      if (typeof showToast === 'function') showToast('Import file is too large (max 10 MB). Split it and retry.', 'error');
      if (event && event.target) event.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onerror = function() {
      if (typeof showToast === 'function') showToast('Failed to read CSV file.', 'error');
      if (event && event.target) event.target.value = '';
    };
    reader.onload = function(e) {
      try {
        const text = e.target.result;
        const rows = parseCSV(text);
        if (rows.length > 20000) {
          if (typeof showToast === 'function') showToast(`Import file has too many rows (${rows.length}; max 20000). Split it and retry.`, 'error');
          return;
        }
        processRows(rows);
      } catch (err) {
        console.error('CSV parse error:', err);
        if (typeof showToast === 'function') showToast('Error parsing CSV file', 'error');
      } finally {
        if (event && event.target) event.target.value = '';
      }
    };
    reader.readAsText(file);
  } else {
    parseExcelFile(file, (rows) => {
      processRows(rows);
      if (event && event.target) event.target.value = '';
    }, () => {
      if (event && event.target) event.target.value = '';
    });
  }
}
window.handlePharmaciesFileSelected = handlePharmaciesFileSelected;

async function confirmImportPharmacies() {
  const user = checkAuth();
  const isAdmin = window.isAdmin ? window.isAdmin(user) : ((user && user.role) === 'admin');
  if (!isAdmin) {
    if (typeof showToast === 'function') showToast('Permission Denied: Admin only.', 'error');
    return;
  }

  if (!pendingPharmaciesImport || !pendingPharmaciesImport.length) {
    if (typeof showToast === 'function') showToast('No valid records to import.', 'warning');
    return;
  }

  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas)) || [];
  const allUsers = getSharedReportUsers();
  const allLines = (window.store && window.store.productLines ? window.store.productLines.getAll() : (window.MASTER_DATA && window.MASTER_DATA.productLines)) || [];

  const existingPharms = (window.store && window.store.pharmacies ? window.store.pharmacies.getAll() : (window.MASTER_DATA && window.MASTER_DATA.pharmacies)) || [];
  const seenPharmKeys = new Set();
  existingPharms.forEach((p) => {
    if (!String(p.name || '').trim()) return;
    getPharmacyImportKeys(p).forEach((k) => seenPharmKeys.add(k));
  });
  let importedCount = 0;
  const skippedRows = [];
  pendingPharmaciesImport.forEach((item, index) => {
    const rowAreaName = String(item.area || item.areaName || item.brick || '').trim().toLowerCase();
    const itemKeys = getPharmacyImportKeys(item);
    if (itemKeys.some((k) => seenPharmKeys.has(k))) {
      skippedRows.push({
        row: item.rowNumber || (index + 1),
        name: item.name || '',
        reason: describePharmacySkip(item)
      });
      return;
    }
    itemKeys.forEach((k) => seenPharmKeys.add(k));
    importedCount++;
    const repAreas = item.repId ? allAreas.filter((a) => a.repId === item.repId) : [];
    // Same rule as the doctor import: the row's own area when it names one of the
    // rep's areas, then the rep's area only when there is just one to choose from.
    const rowArea = rowAreaName
      ? repAreas.find((a) => String(a.name || '').trim().toLowerCase() === rowAreaName || String(a.code || '').trim().toLowerCase() === rowAreaName)
      : null;
    const defaultArea = rowArea || (repAreas.length === 1 ? repAreas[0] : null);
    const { dmId, lmId, lineId } = resolveImportHierarchyBindings(item.repId, defaultArea, allUsers, allLines);

    const pharmacyObj = {
      id: typeof window.genId === 'function' ? window.genId('pharm_') : ('pharm_' + Date.now() + '_' + index + '_' + Math.random().toString(36).slice(2, 6)),
      name: item.name,
      address: item.address,
      contactPerson: item.contactPerson || '',
      phone: item.phone || '',
      repId: item.repId,
      dmId,
      lmId,
      areaId: defaultArea ? defaultArea.id : null,
      area: defaultArea ? defaultArea.name : (String(item.area || '').trim() || item.address || ''),
      lineId
    };

    if (window.store && window.store.pharmacies && typeof window.store.pharmacies.save === 'function') {
      window.store.pharmacies.save(pharmacyObj);
    } else {
      if (!window.MASTER_DATA) window.MASTER_DATA = {};
      if (!Array.isArray(window.MASTER_DATA.pharmacies)) window.MASTER_DATA.pharmacies = [];
      window.MASTER_DATA.pharmacies.unshift(pharmacyObj);
    }
  });

  if (typeof window.saveDataToStorage === 'function') window.saveDataToStorage();
  if (typeof window.pushLocalToCloud === 'function') {
    try { await window.pushLocalToCloud(true); } catch (e) {}
  }
  if (typeof document !== 'undefined' && typeof CustomEvent === 'function') {
    document.dispatchEvent(new CustomEvent('pharma:store:changed', { detail: { entity: 'pharmacies', action: 'import' } }));
  }

  pendingPharmaciesImport = [];
  renderImportResult('pharmaciesImportResult', 'pharmaciesPreviewContainer', 'btnConfirmImportPharmacies', importedCount, skippedRows, 'pharmacies');

  if (typeof showToast === 'function') {
    if (window.__saveFailed || window.__masterPushDirty) {
      showToast((window.__saveFailed && window.__saveFailed.message) || `Imported ${importedCount} pharmacies locally only — server sync failed.`, 'error');
    } else if (skippedRows.length) {
      showToast(`Imported ${importedCount} pharmacies. ${skippedRows.length} row(s) skipped - see the summary.`, 'warning');
    } else {
      showToast(`Successfully imported ${importedCount} pharmacies!`, 'success');
    }
  }

  if (typeof renderPharmaciesReport === 'function') {
    renderPharmaciesReport();
  }
}
window.confirmImportPharmacies = confirmImportPharmacies;

/**
 * Parse an Excel file (.xlsx, .xls) using SheetJS into normalized objects
 */
const IMPORT_MAX_FILE_BYTES = 10 * 1024 * 1024;
const IMPORT_MAX_ROWS = 20000;

function parseExcelFile(file, callback, onDone) {
  if (file && file.size > IMPORT_MAX_FILE_BYTES) {
    const msg = 'Import file is too large (max 10 MB). Split it and retry.';
    if (typeof showToast === 'function') showToast(msg, 'error');
    if (typeof onDone === 'function') onDone();
    return;
  }
  const reader = new FileReader();
  reader.onerror = function () {
    const errMsg = 'Failed to read Excel file.';
    if (typeof showToast === 'function') showToast(errMsg, 'error');
    else if (typeof window.showToast === 'function') window.showToast(errMsg, 'error');
    if (typeof onDone === 'function') onDone();
  };
  reader.onload = async function (e) {
    try {
      if (typeof XLSX === 'undefined' && typeof window.ensureXlsxLoaded === 'function') {
        await window.ensureXlsxLoaded();
      }
      const data = new Uint8Array(e.target.result);
      if (typeof XLSX === 'undefined') {
        const msg = 'SheetJS library not loaded. Please ensure you are connected to the internet.';
        if (typeof showToast === 'function') showToast(msg, 'error');
        else if (typeof window.showToast === 'function') window.showToast(msg, 'error');
        return;
      }
      const workbook = XLSX.read(data, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[firstSheetName];
      const matrix = XLSX.utils.sheet_to_json(worksheet, { header: 1, blankrows: true, defval: '' });
      const headerKeywords = ['name', 'doctor', 'pharmacy', 'specialty', 'class', 'address', 'phone', 'contact', 'rep', 'code', 'الاسم', 'الدكتور', 'الصيدلية', 'التخصص', 'العنوان', 'الهاتف'];
      let headerRowIdx = 0;
      let bestScore = -1;
      const limit = Math.min(15, matrix.length);
      for (let i = 0; i < limit; i++) {
        const r = matrix[i];
        if (!Array.isArray(r)) continue;
        const filled = r.filter((c) => c !== null && c !== undefined && String(c).trim() !== '');
        let kwHits = 0;
        filled.forEach((c) => {
          const lc = String(c).trim().toLowerCase();
          if (headerKeywords.some((kw) => lc.includes(kw))) kwHits++;
        });
        const score = kwHits * 100 + filled.length;
        if (score > bestScore) {
          bestScore = score;
          headerRowIdx = i;
        }
      }
      const refStartRow = worksheet['!ref'] ? XLSX.utils.decode_range(worksheet['!ref']).s.r : 0;
      const rawJson = XLSX.utils.sheet_to_json(worksheet, { range: refStartRow + headerRowIdx, defval: '' });
      if (rawJson.length > IMPORT_MAX_ROWS) {
        const msg = `Import file has too many rows (${rawJson.length}; max ${IMPORT_MAX_ROWS}). Split it and retry.`;
        if (typeof showToast === 'function') showToast(msg, 'error');
        return;
      }
      // Normalize object keys to lowercase alphanumeric (same as parseCSV)
      const normalizedRows = rawJson.map((row) => {
        const cleanObj = {};
        Object.keys(row).forEach((k) => {
          const cleanKey = k.toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]/g, '');
          cleanObj[cleanKey] = String(row[k] || '').trim();
        });
        return cleanObj;
      });
      callback(normalizedRows);
    } catch (err) {
      console.error('Error parsing Excel file:', err);
      const errMsg = 'Error parsing Excel file. Please make sure the file is a valid spreadsheet.';
      if (typeof showToast === 'function') showToast(errMsg, 'error');
      else if (typeof window.showToast === 'function') window.showToast(errMsg, 'error');
    } finally {
      if (typeof onDone === 'function') onDone();
    }
  };
  reader.readAsArrayBuffer(file);
}

/**
 * Generic Excel (.xlsx) or UTF-8 CSV exporter with BOM (Delegated to js/export-service.js)
 */
function downloadExcelOrCsv(filename, sheetName, dataRows, headers) {
  if (window.ExportService && typeof window.ExportService.downloadExcelOrCsv === "function") {
    return window.ExportService.downloadExcelOrCsv(filename, sheetName, dataRows, headers);
  }
}
window.downloadExcelOrCsv = downloadExcelOrCsv;
