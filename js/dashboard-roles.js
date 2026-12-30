/**
 * @file dashboard-roles.js
 * @description Role dashboards: rep, DM, LM, PM, BU, admin, HR.
 * Extracted verbatim from dashboard.js; loaded before dashboard.js.
 */

function renderRepDashboard(userName, user) {
  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const t = dashboardTranslations[lang] || dashboardTranslations.en;
  const currentUserId = user?.id || "";

  const allVisits = getDashboardVisits();
  const allDoctors = getDashboardDoctors();

  // Single Source of Truth for sales records
  const allSales = getDashboardSalesData();

  const repAreas =
    window.store && window.store.areas
      ? window.store.areas.getByRep(currentUserId)
      : ((window.MASTER_DATA && window.MASTER_DATA.areas)
          ? window.MASTER_DATA.areas.filter((a) => a.repId === currentUserId)
          : []);
  const repAreaIds = repAreas.map((a) => a.id).filter(Boolean);

  const repLineIdsForDoctors = (typeof window.getUserLines === "function" ? window.getUserLines(currentUserId) : []).map((l) => l.id);
  const repAreaLineById = new Map(repAreas.map((a) => [a.id, a.lineId]));
  const unassignedInOwnAreaLine = (d) => {
    if (d.repId || !d.areaId || !repAreaIds.includes(d.areaId)) return false;
    const lineId = d.lineId || repAreaLineById.get(d.areaId);
    return !lineId || repLineIdsForDoctors.length === 0 || repLineIdsForDoctors.includes(lineId);
  };
  const repDoctors = allDoctors.filter(
    (d) => d.repId === currentUserId || unassignedInOwnAreaLine(d),
  );
  const totalDoctorsCount = repDoctors.length;

  const allHospitals = getDashboardHospitals();
  const repHospitals = allHospitals.filter(
    (h) => h.repId === currentUserId || unassignedInOwnAreaLine(h),
  );
  const totalHospitalsCount = repHospitals.length;

  const now = _dashNow();
  const pad = (n) => String(n).padStart(2, "0");
  const todayStr = _dashTodayStr(now);

  const tomorrowDate = new Date(now);
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrowStr = `${tomorrowDate.getFullYear()}-${pad(tomorrowDate.getMonth() + 1)}-${pad(tomorrowDate.getDate())}`;

  // All valid approved planned visits for this representative
  const allRepPlannedVisits = allVisits.filter(
    (v) =>
      v.repId === currentUserId &&
      v.status === "planned" &&
      v.date &&
      !isPlannedVisitExpired(v.date) &&
      !isPlanVisitAlreadyCompleted(v, allVisits),
  );
  allRepPlannedVisits.sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.time || "").localeCompare(b.time || ""));

  const overduePlanned = allRepPlannedVisits.filter(
    (v) => v.date < todayStr && !isPlannedVisitExpired(v.date),
  );
  const todayPlanned = allRepPlannedVisits.filter((v) => v.date === todayStr);
  const tomorrowPlanned = allRepPlannedVisits.filter((v) => v.date === tomorrowStr);
  const upcomingPlanned = allRepPlannedVisits.filter((v) => v.date > todayStr);

  let activeTab = window.currentRepPlanTab || "auto";
  if (activeTab === "auto") {
    if (todayPlanned.length > 0) activeTab = "today";
    else if (overduePlanned.length > 0) activeTab = "overdue";
    else if (tomorrowPlanned.length > 0) activeTab = "tomorrow";
    else if (upcomingPlanned.length > 0) activeTab = "upcoming";
    else activeTab = "today";
  }

  let activePlanned = [];
  if (activeTab === "today") {
    activePlanned = todayPlanned;
  } else if (activeTab === "overdue") {
    activePlanned = overduePlanned;
  } else if (activeTab === "tomorrow") {
    activePlanned = tomorrowPlanned;
  } else if (activeTab === "upcoming") {
    activePlanned = upcomingPlanned;
  } else if (activeTab === "all") {
    activePlanned = allRepPlannedVisits;
  } else if (activeTab === "date" && window.currentRepPlanDate) {
    activePlanned = allRepPlannedVisits.filter((v) => v.date === window.currentRepPlanDate);
  } else {
    activePlanned = todayPlanned;
  }

  const isPharmVisit = (v) =>
    v.targetType === "pharmacy" ||
    (v.period || "").toLowerCase() === "pharmacy" ||
    (v.doctorId && String(v.doctorId).startsWith("pharm"));

  const plannedAM = activePlanned.filter(
    (v) =>
      !isPharmVisit(v) &&
      (v.period === "am" || v.period === "AM" || v.type === "hospital" || v.targetType === "hospital"),
  );
  const plannedPM = activePlanned.filter(
    (v) =>
      !isPharmVisit(v) &&
      (v.period === "pm" || v.period === "PM" || v.type === "doctor" || v.targetType === "doctor" || (!v.type && !v.period)),
  );
  const plannedPharm = activePlanned.filter((v) => isPharmVisit(v));

  const completedVisits = allVisits
    .filter((v) => _dashVisitCreditedTo(v, currentUserId) && v.status === "completed" && v.date && v.date <= todayStr)
    .sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.time || "").localeCompare(a.time || ""));

  const currentMonthNum = now.getMonth();
  const currentQuarterNum = Math.floor(currentMonthNum / 3) + 1;
  const quarterStartMonth = (currentQuarterNum - 1) * 3;
  const quarterEndMonth = quarterStartMonth + 2;
  const quarterLabel = `Q${currentQuarterNum}`;

  const currentQuarterCompletedVisits = allVisits.filter((v) => {
    if (
      !(
        _dashVisitCreditedTo(v, currentUserId) &&
        v.status === "completed" &&
        v.date &&
        v.date <= todayStr
      )
    ) {
      return false;
    }
    const parts = String(v.date).split("-");
    const vYear = parseInt(parts[0], 10);
    const vMonth = parseInt(parts[1], 10) - 1;
    if (isNaN(vYear) || isNaN(vMonth)) return false;
    return (
      vYear === now.getFullYear() &&
      vMonth >= quarterStartMonth &&
      vMonth <= quarterEndMonth
    );
  });

  const quarterCompletedVisitsAM = currentQuarterCompletedVisits.filter(
    (v) =>
      !isPharmVisit(v) &&
      (v.period === "am" || v.period === "AM" || v.type === "hospital" || v.targetType === "hospital"),
  );
  const quarterCompletedVisitsPM = currentQuarterCompletedVisits.filter(
    (v) =>
      !isPharmVisit(v) &&
      (v.period === "pm" || v.period === "PM" || v.type === "doctor" || v.targetType === "doctor" || (!v.type && !v.period && v.targetType !== "hospital")),
  );

  // PM Clinics Quarterly Target: Dynamically calculated per doctor via getDoctorCallTarget based on assigned product line & class
  const quarterlyVisitTargetPM = repDoctors.reduce((sum, d) => {
      const quarterlyTarget =
        (typeof window.getDoctorCallTarget === "function" && window.getDoctorCallTarget(d)) ||
        (d.class === "A" ? 4 : (d.class === "B" ? 3 : 1));
      return sum + quarterlyTarget;
    }, 0);

  // AM Hospitals Quarterly Target: 6 visits per hospital per quarter (2 visits per month * 3 months)
  const quarterlyVisitTargetAM = totalHospitalsCount * 6;

  const currentMonthStr = todayStr.slice(0, 7);
  const currentMonthCompletedVisits = allVisits.filter(
    (v) =>
      _dashVisitCreditedTo(v, currentUserId) &&
      v.status === "completed" &&
      v.date &&
      v.date.startsWith(currentMonthStr) &&
      v.date <= todayStr,
  );

  // doctorId only: a pharmacy (or same-named doctor) never counts as a doctor.
  const coveredDoctorIds = new Set();
  currentMonthCompletedVisits.forEach((v) => {
    if (v.doctorId && !isPharmVisit(v)) coveredDoctorIds.add(v.doctorId);
  });
  const coveredDoctorsCount = repDoctors.filter((d) =>
    coveredDoctorIds.has(d.id),
  ).length;
  const overallCoveragePct =
    totalDoctorsCount > 0
      ? Math.round((coveredDoctorsCount / totalDoctorsCount) * 100)
      : 0;

  const repYTDSales = allSales.filter(
    (s) =>
      s.repId === currentUserId &&
      _dashIsYtdMonth(s.month, now) &&
      (repLineIdsForDoctors.length === 0 || repLineIdsForDoctors.includes(s.lineId)),
  );
  const actualSalesTotal = repYTDSales.reduce(
    (sum, s) => sum + (parseFloat(s.actual) || parseFloat(s.amount) || 0),
    0,
  );
  const targetSalesTotal = repYTDSales.reduce(
    (sum, s) => sum + (parseFloat(s.target) || 0),
    0,
  );
  const salesAchievementPct = _dashAchPct(actualSalesTotal, targetSalesTotal);

  const userLines = typeof window.getUserLines === "function" ? window.getUserLines(user.id) : [];
  const lineNames = userLines.map((l) => l.name).join(", ");

  const planSectionTitle =
    activeTab === "overdue"
      ? "Overdue Visits"
      : activeTab === "tomorrow"
      ? "Tomorrow's Plan"
      : activeTab === "upcoming"
      ? "Upcoming Visits"
      : activeTab === "all"
      ? "All Active Planned Visits"
      : activeTab === "date"
      ? `Plan for: ${window.escapeHtml(window.currentRepPlanDate)}`
      : t.todays_plan;

  const expiryDays = (typeof window.getPlannedVisitExpiryDays === "function")
    ? window.getPlannedVisitExpiryDays()
    : 7;
  const planExpiryNote = `Auto-expires after ${expiryDays} day${expiryDays > 1 ? "s" : ""} if not executed`;

  return `
    <div class="flex-col">
      <div class="welcome-banner rep">
        <h2 class="welcome-title">${t.welcome_back}, Medical Representative ${window.escapeHtml(userName)}!</h2>
        <div class="welcome-subtitle">${window.escapeHtml(lineNames || "Medical Representative")}</div>
      </div>

      ${getActiveCycleCampaignBanner(user, lang)}

        <div class="stat-grid">
          <div class="stat-card">
            <div class="stat-label">${t.total_doctors}</div>
            <div class="stat-value primary counter" data-target="${totalDoctorsCount}">${totalDoctorsCount}</div>
            <div class="stat-subtext">
              Assigned Doctor List
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Clinics (PM - ${quarterLabel})</div>
            <div class="stat-value success">
              <span class="counter" data-target="${quarterCompletedVisitsPM.length}">${quarterCompletedVisitsPM.length}</span>
              <span class="stat-target-ratio"> / ${quarterlyVisitTargetPM}</span>
            </div>
            <div class="stat-subtext">
              Target Visits / Quarter (${totalDoctorsCount} Doctors)
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Hospitals (AM - ${quarterLabel})</div>
            <div class="stat-value info">
              <span class="counter" data-target="${quarterCompletedVisitsAM.length}">${quarterCompletedVisitsAM.length}</span>
              <span class="stat-target-ratio"> / ${quarterlyVisitTargetAM}</span>
            </div>
            <div class="stat-subtext">
              Target Visits / Quarter (${totalHospitalsCount} Hospitals)
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Doctors Visited (This Month)</div>
            <div class="stat-value success">
              <span class="counter" data-target="${coveredDoctorsCount}">${coveredDoctorsCount}</span>
              <span class="stat-target-ratio"> / ${totalDoctorsCount}</span>
            </div>
            <div class="stat-subtext">
              Reach: ${overallCoveragePct}% • ${Math.max(0, totalDoctorsCount - coveredDoctorsCount)} Left
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-label">${t.sales_achievement || "Sales Target %"}</div>
            <div class="stat-value warning">${salesAchievementPct === null ? "\u2014" : `<span class="counter" data-target="${salesAchievementPct}">${salesAchievementPct}</span>%`}</div>
            <div class="stat-subtext">
              ${actualSalesTotal > 0 ? `${actualSalesTotal.toLocaleString()} / ${targetSalesTotal.toLocaleString()} EGP` : "0 EGP"}
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-label">${t.active_planned}</div>
            <div class="stat-value danger counter" data-target="${allRepPlannedVisits.length}">${allRepPlannedVisits.length}</div>
            <div class="stat-subtext">
              ${todayPlanned.length} Today${overduePlanned.length > 0 ? ` • ${overduePlanned.length} Overdue` : ""} • ${upcomingPlanned.length} Upcoming
            </div>
          </div>
        </div>

        <div class="dashboard-card">
          <div class="plan-section-header">
            <div>
              <h3 class="card-title plan-section-title">${planSectionTitle}</h3>
              <small class="plan-expiry-note">⏰ ${planExpiryNote}</small>
            </div>
            <a href="visits.html" class="btn btn-sm btn-primary btn-plan-new">
              + ${t.new_visit}
            </a>
          </div>

          <div class="rep-plan-filter-toolbar">
            <div class="rep-plan-tabs">
              <button type="button" class="rep-plan-tab-btn ${activeTab === 'today' ? 'active' : ''}" data-dash-action="switch-rep-plan-tab" data-tab="today">
                <svg class="nav-svg-icon me-1" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><circle cx="12" cy="15" r="1.5" fill="currentColor"/></svg> ${t.filter_today} <span class="badge">${todayPlanned.length}</span>
              </button>
              ${overduePlanned.length > 0 ? `
              <button type="button" class="rep-plan-tab-btn tab-btn-overdue ${activeTab === 'overdue' ? 'active' : ''}" data-dash-action="switch-rep-plan-tab" data-tab="overdue">
                <svg class="nav-svg-icon me-1" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg> Overdue <span class="badge badge-overdue">${overduePlanned.length}</span>
              </button>` : ''}
              <button type="button" class="rep-plan-tab-btn ${activeTab === 'tomorrow' ? 'active' : ''}" data-dash-action="switch-rep-plan-tab" data-tab="tomorrow">
                <svg class="nav-svg-icon me-1" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg> ${t.filter_tomorrow} <span class="badge">${tomorrowPlanned.length}</span>
              </button>
              <button type="button" class="rep-plan-tab-btn ${activeTab === 'upcoming' ? 'active' : ''}" data-dash-action="switch-rep-plan-tab" data-tab="upcoming">
                <svg class="nav-svg-icon me-1" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> ${t.filter_upcoming} <span class="badge">${upcomingPlanned.length}</span>
              </button>
              <button type="button" class="rep-plan-tab-btn ${activeTab === 'all' ? 'active' : ''}" data-dash-action="switch-rep-plan-tab" data-tab="all">
                <svg class="nav-svg-icon me-1" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg> ${t.filter_all_planned} <span class="badge">${allRepPlannedVisits.length}</span>
              </button>
            </div>
            <div class="rep-plan-date-picker-wrap">
              <label class="rep-plan-date-label"><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> ${t.specific_date}:</label>
              <input type="date" class="form-control form-control-sm rep-plan-date-input" value="${window.escapeHtml(window.currentRepPlanDate || '')}" onchange="switchRepPlanDate(this.value)">
            </div>
          </div>

          <div class="plan-list">
            <div class="plan-item am">
              <div class="plan-item-header">
                <strong class="plan-header-title am">${t.am_hospitals}</strong>
                <span class="badge badge-plan-count am">${plannedAM.length}</span>
              </div>
              <div>
                ${
                  plannedAM.length > 0
                    ? plannedAM
                        .map(
                          (h) => `
                    <div class="planned-target-row">
                      <div class="planned-target-info">
                        <strong class="planned-target-name">${window.escapeHtml(h.doctorName || h.targetName || "Hospital")}</strong>
                        <div class="planned-target-date">
                          <span class="date-icon"><svg class="badge-svg-icon" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></span> ${window.escapeHtml(h.date)} ${h.time ? `• <svg class="badge-svg-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> ${window.escapeHtml(h.time)}` : ""}
                          ${h.date === todayStr ? `<span class="badge badge-plan-today">Today</span>` : (h.date === tomorrowStr ? `<span class="badge badge-plan-tomorrow">Tomorrow</span>` : (h.date > todayStr ? `<span class="badge badge-plan-upcoming">Upcoming</span>` : `<span class="badge badge-plan-overdue">Overdue</span>`))}
                          ${h.visitType === "double" ? `<span class="badge badge-plan-double"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg> Double</span>` : ""}
                        </div>
                      </div>
                      <div class="d-flex gap-2 align-items-center flex-wrap">
                        <button class="btn-convert-action" data-dash-action="complete-plan" data-visit-id="${window.escapeHtml(h.id)}" data-join-double="false">
                          <svg class="btn-svg-icon" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg> ${t.convert_to_actual}
                        </button>
                        <button type="button" class="btn-plan-reschedule" data-dash-action="reschedule" data-visit-id="${window.escapeHtml(h.id)}" title="Reschedule or Missed Call">
                          <svg class="btn-svg-icon" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> Reschedule
                        </button>
                      </div>
                    </div>
                  `,
                        )
                        .join("")
                    : `<p class="plan-empty-text">${t.no_planned_visits}</p>`
                }
              </div>
            </div>

            <div class="plan-item pm">
              <div class="plan-item-header">
                <strong class="plan-header-title pm">${t.pm_doctors}</strong>
                <span class="badge badge-plan-count pm">${plannedPM.length}</span>
              </div>
              <div>
                ${
                  plannedPM.length > 0
                    ? plannedPM
                        .map(
                          (d) => `
                    <div class="planned-target-row">
                      <div class="planned-target-info">
                        <strong class="planned-target-name">${window.escapeHtml(d.doctorName || d.targetName || "Doctor")}</strong>
                        <div class="planned-target-date">
                          <span class="date-icon"><svg class="badge-svg-icon" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></span> ${window.escapeHtml(d.date)} ${d.time ? `• <svg class="badge-svg-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> ${window.escapeHtml(d.time)}` : ""}
                          ${d.date === todayStr ? `<span class="badge badge-plan-today">Today</span>` : (d.date === tomorrowStr ? `<span class="badge badge-plan-tomorrow">Tomorrow</span>` : (d.date > todayStr ? `<span class="badge badge-plan-upcoming">Upcoming</span>` : `<span class="badge badge-plan-overdue">Overdue</span>`))}
                          ${d.visitType === "double" ? `<span class="badge badge-plan-double"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg> Double</span>` : ""}
                        </div>
                      </div>
                      <div class="d-flex gap-2 align-items-center flex-wrap">
                        <button class="btn-convert-action" data-dash-action="complete-plan" data-visit-id="${window.escapeHtml(d.id)}" data-join-double="false">
                          <svg class="btn-svg-icon" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg> ${t.convert_to_actual}
                        </button>
                        <button type="button" class="btn-plan-reschedule" data-dash-action="reschedule" data-visit-id="${window.escapeHtml(d.id)}" title="Reschedule or Missed Call">
                          <svg class="btn-svg-icon" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> Reschedule
                        </button>
                      </div>
                    </div>
                  `,
                        )
                        .join("")
                    : `<p class="plan-empty-text">${t.no_planned_visits}</p>`
                }
              </div>
            </div>

            ${plannedPharm.length > 0 ? `
            <div class="plan-item pharm">
              <div class="plan-item-header">
                <strong class="plan-header-title pharm"><svg class="nav-svg-icon me-1" viewBox="0 0 24 24"><path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/></svg> ${t.pharm_planned}</strong>
                <span class="badge badge-plan-count pharm">${plannedPharm.length}</span>
              </div>
              <div>
                ${plannedPharm
                  .map(
                    (p) => `
                  <div class="planned-target-row">
                    <div class="planned-target-info">
                      <strong class="planned-target-name">${window.escapeHtml(p.doctorName || p.targetName || "Pharmacy")}</strong>
                      <div class="planned-target-date">
                        <span class="date-icon"><svg class="badge-svg-icon" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></span> ${window.escapeHtml(p.date)} ${p.time ? `• <svg class="badge-svg-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> ${window.escapeHtml(p.time)}` : ""}
                        ${p.date === todayStr ? `<span class="badge badge-plan-today">Today</span>` : (p.date === tomorrowStr ? `<span class="badge badge-plan-tomorrow">Tomorrow</span>` : (p.date > todayStr ? `<span class="badge badge-plan-upcoming">Upcoming</span>` : `<span class="badge badge-plan-overdue">Overdue</span>`))}
                        ${p.visitType === "double" ? `<span class="badge badge-plan-double"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg> Double</span>` : ""}
                      </div>
                    </div>
                    <div class="d-flex gap-2 align-items-center flex-wrap">
                      <button class="btn-convert-action" data-dash-action="complete-plan" data-visit-id="${window.escapeHtml(p.id)}" data-join-double="false">
                        <svg class="btn-svg-icon" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg> ${t.convert_to_actual}
                      </button>
                      <button type="button" class="btn-plan-reschedule" data-dash-action="reschedule" data-visit-id="${window.escapeHtml(p.id)}" title="Reschedule or Missed Call">
                          <svg class="btn-svg-icon" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> Reschedule
                        </button>
                    </div>
                  </div>
                `,
                  )
                  .join("")}
              </div>
            </div>
            ` : ""}
          </div>
        </div>

        <div class="dashboard-card">
          <div class="table-header-row">
            <h3 class="table-header-title">${t.recent_visits}</h3>
            <a href="visits.html" class="action-btn primary">${t.view_all_visits}</a>
          </div>
          <div class="table-container">
            <table class="data-table">
              <thead>
                <tr>
                  <th>${t.target_doctor}</th>
                  <th>${t.date_time}</th>
                  <th>${t.entry_type}</th>
                  <th>${t.status}</th>
                </tr>
              </thead>
              <tbody>
                ${completedVisits.length === 0 ? `<tr><td colspan="4" class="feed-empty-cell">No completed visits yet.</td></tr>` : ""}
                ${completedVisits
                  .slice(0, 5)
                  .map((v) => {
                    const dt =
                      typeof window.formatVisitDateTime === "function"
                        ? window.formatVisitDateTime(v.date, v.time, lang)
                        : { dayName: "", time: v.time || "10:00" };
                    return `
                  <tr>
                    <td class="cell-doctor-name">${window.escapeHtml(v.doctorName || v.targetName)}</td>
                    <td class="cell-date-time">
                      <div class="dt-day-name">${dt.dayName}</div>
                      <div class="dt-date-line"><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> ${window.escapeHtml(v.date)}</div>
                      <div class="dt-time-line">⏰ ${window.escapeHtml(dt.time)}</div>
                      ${(() => {
                        const insD = v.insertionDate || (v.createdAt ? v.createdAt.slice(0, 10) : v.date);
                        const _insDate = v.createdAt ? new Date(v.createdAt) : null;
                        const insT = v.insertionTime || (_insDate && !isNaN(_insDate.getTime()) ? _insDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Cairo' }) : (v.time || "10:00"));
                        return `<div class="dt-ins-line" title="Insertion Date & Time"><svg class="header-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg> Ins: ${window.escapeHtml(insD)} ${window.escapeHtml(insT)}</div>`;
                      })()}
                    </td>
                    <td>
                      <span class="entry-type-badge ${v.source === "actual" ? "actual" : "plan"}">
                        ${v.source === "actual" ? t.direct_actual : t.from_plan}
                      </span>
                      ${v.visitType === "double" ? `<div class="double-companion-tag">[Double: ${window.escapeHtml(v.doubleWithUserName || "Companion")}]</div>` : ""}
                    </td>
                    <td>
                      <span class="status-badge completed">
                        ${t.completed}
                      </span>
                      ${typeof window.renderOfflineBadge === "function" ? window.renderOfflineBadge(v) : ""}
                    </td>
                  </tr>
                `;
                  })
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>

        ${renderDashboardChartsMarkup(lang)}
      </div>
    `;
}

/**
 * Renders the District Manager (DM) Live Follow-up Feed Card showing
 * recent visits completed by team medical reps with real-time feedback & notes.
 */
function renderDmFollowUpSection(myReps, allVisits, lang, todayStr) {
  const filterMode = window.dmFollowUpFilter || "all";
  const myRepIds = (myReps || []).map((r) => r.id);
  const allUsers = getDashboardUsers();

  // Filter completed/actual visits by this DM's reps
  const teamCompleted = (allVisits || []).filter(
    (v) =>
      myRepIds.includes(v.repId) &&
      (v.status === "completed" || v.status === "actual")
  );

  const todayCount = teamCompleted.filter((v) => v.date === todayStr).length;

  let filtered = teamCompleted.slice();
  if (filterMode === "today") {
    filtered = filtered.filter((v) => v.date === todayStr);
  }

  // Sort descending by date and time (newest first)
  filtered.sort((a, b) => {
    const dtA = (a.date || "") + " " + (a.time || "00:00");
    const dtB = (b.date || "") + " " + (b.time || "00:00");
    return dtB.localeCompare(dtA);
  });

  const displayVisits = filterMode === "today" ? filtered : filtered.slice(0, 15);

  return `
    <div class="dashboard-card dm-followup-card">
      <div class="dm-followup-header">
        <div>
          <div class="dm-followup-title-wrap">
            <span class="dm-followup-icon"><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M4.93 19.07a10 10 0 0 1 0-14.14"/><path d="M7.76 16.24a6 6 0 0 1 0-8.48"/><circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.48"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg></span>
            <h3 class="card-title dm-followup-title">
              Team Live Follow-up Feed
            </h3>
            <span class="badge badge-feed-count">
              ${displayVisits.length} visits shown
            </span>
          </div>
          <p class="text-muted small mt-1 mb-0">
            Real-time feed of completed visits and field notes logged by your medical reps across territories.
          </p>
        </div>

        <div class="d-flex gap-2 align-items-center flex-wrap">
          <button type="button" class="btn btn-sm ${filterMode === "all" ? "btn-primary" : "btn-outline"} feed-filter-btn" data-dash-action="switch-dm-followup-filter" data-mode="all">
            <svg class="btn-svg-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> Latest 15 Visits (${teamCompleted.length})
          </button>
          <button type="button" class="btn btn-sm ${filterMode === "today" ? "btn-primary" : "btn-outline"} feed-filter-btn" data-dash-action="switch-dm-followup-filter" data-mode="today">
            <svg class="btn-svg-icon" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> Today's Visits (${todayCount})
          </button>
          <a href="visits.html" class="btn btn-sm btn-outline feed-filter-btn">
            <svg class="btn-svg-icon" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg> All Visits
          </a>
        </div>
      </div>

      <div class="table-container">
        <table class="data-table">
          <thead>
            <tr>
              <th class="feed-th-cell">Time & Date</th>
              <th class="feed-th-cell">Rep & Territory</th>
              <th class="feed-th-cell">Target Account</th>
              <th class="feed-th-cell">Promoted Products</th>
              <th class="feed-th-cell feed-th-notes">Rep Feedback / Notes</th>
            </tr>
          </thead>
          <tbody>
            ${
              displayVisits.length > 0
                ? displayVisits
                    .map((v) => {
                      const rep = (myReps || []).find((r) => r.id === v.repId) || allUsers.find((u) => u.id === v.repId);
                      const repName = rep ? rep.name : (v.repName || "Rep");
                      const repTerritory = v.area || (rep ? (rep.territory || rep.area) : "") || "-";

                      const isPharm =
                        v.targetType === "pharmacy" ||
                        (v.period || "").toLowerCase() === "pharmacy" ||
                        (v.doctorId && String(v.doctorId).startsWith("pharm")) ||
                        v.targetType === "pharmacy" ||
                        (v.doctorId && String(v.doctorId).startsWith("pharm"));
                      const isHospital =
                        !isPharm &&
                        (v.targetType === "hospital" ||
                          (v.doctorName || "").toLowerCase().includes("hospital") ||
                          (v.doctorName || "").toLowerCase().includes("hospital"));

                      const targetBadge = isPharm
                        ? `<span class="badge badge-target-pharmacy"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/></svg> Pharmacy</span>`
                        : isHospital
                          ? `<span class="badge badge-target-hospital"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M3 21h18"/><path d="M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16"/><path d="M9 10h6"/><path d="M12 7v6"/></svg> Hospital</span>`
                          : `<span class="badge badge-target-doctor">🩺 Doctor</span>`;

                      const targetClassBadge = v.doctorClass || v.class
                        ? `<span class="badge badge-target-class">Class ${window.escapeHtml(v.doctorClass || v.class)}</span>`
                        : "";

                      const prods = window.getVisitDisplayProducts ? window.getVisitDisplayProducts(v) : (v.products || []);
                      const productsHtml = prods && prods.length
                        ? prods.map((p) => `<span class="badge badge-product m-1"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg> ${window.escapeHtml(p)}</span>`).join("")
                        : `<span class="text-muted small">-</span>`;

                      const notesText = (v.comment || v.feedback || v.notes || "").trim();
                      const notesHtml = notesText
                        ? `
                          <div class="feed-notes-box">
                            <span class="feed-notes-icon"><svg class="header-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg></span>
                            ${window.escapeHtml(notesText)}
                          </div>
                        `
                        : `<span class="feed-no-notes">No notes recorded</span>`;

                      const rawSamples = Array.isArray(v.giveawaySamples) && v.giveawaySamples.length
                        ? v.giveawaySamples.map((x) => typeof x === "string" ? x : `${x.name || x.productName || "Sample"} (${x.quantity || x.qty || 1})`).join(", ")
                        : (typeof v.giveawaySamples === "string" ? v.giveawaySamples.trim() : "");
                      const samplesHtml = rawSamples
                        ? `<div class="feed-samples-box"><svg class="badge-svg-icon" viewBox="0 0 24 24"><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/></svg> <strong>Samples:</strong> ${window.escapeHtml(rawSamples)}</div>`
                        : "";

                      const isDouble = v.visitType === "double" || !!v.doubleWithUserId || !!v.doubleWithUserName;
                      const doubleBadge = isDouble
                        ? `<span class="badge badge-feed-double"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg> Double</span>`
                        : "";

                      const isToday = v.date === todayStr;

                      return `
                        <tr class="feed-row ${isToday ? "feed-row-today" : ""}">
                          <td class="feed-td-cell text-nowrap">
                            <div class="feed-cell-primary">
                              ${v.time || "11:00"}
                            </div>
                            <div class="feed-cell-secondary">
                              ${isToday ? `<span class="feed-today-text"><svg class="badge-svg-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3" fill="currentColor"/></svg> Today</span>` : (v.date || "-")}
                            </div>
                          </td>
                          <td class="feed-td-cell">
                            <div class="feed-cell-primary">
                              <svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg> ${window.escapeHtml(repName)}
                            </div>
                            <div class="feed-cell-secondary">
                              <svg class="header-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg> ${window.escapeHtml(repTerritory)}
                            </div>
                            ${doubleBadge}
                          </td>
                          <td class="feed-td-cell">
                            <div class="feed-cell-primary">
                              ${window.escapeHtml(v.doctorName || v.targetName || (v.doctorId ? "Dr. " + v.doctorId : "Target"))}
                            </div>
                            <div class="feed-badges-wrap">
                              ${targetBadge}
                              ${targetClassBadge}
                            </div>
                          </td>
                          <td class="feed-td-cell">
                            <div class="feed-prods-wrap">
                              ${productsHtml}
                            </div>
                          </td>
                          <td class="feed-td-cell">
                            ${notesHtml}
                            ${samplesHtml}
                          </td>
                        </tr>
                      `;
                    })
                    .join("")
                : `
                  <tr>
                    <td colspan="5" class="feed-empty-cell">
                      ${
                        filterMode === "today"
                          ? "No visits logged by your team today yet ⏳"
                          : "No completed visits recorded for your team yet."
                      }
                    </td>
                  </tr>
                `
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
}

/**
 * Renders the District Manager (DM) Dashboard.
 */
function renderDMDashboard(userName, user) {
  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const t = dashboardTranslations[lang] || dashboardTranslations.en;
  const allUsers = getDashboardUsers();
  const allVisits = getDashboardVisits();

  const dmLines = typeof window.getUserLines === "function" ? window.getUserLines(user.id) : [];
  const lineNames = dmLines.map((l) => l.name).join(", ");
  const activeDmLine = _dashValidLineFilter(window.dmActiveLineFilter || "all", dmLines);
  window.dmActiveLineFilter = activeDmLine;

  const allMyReps = allUsers.filter(
    (u) =>
      (u.managerId === user.id || u.dmId === user.id) &&
      (u.role === "medical_rep" || u.role === "rep"),
  );
  const allMyRepIds = allMyReps.map((r) => r.id);
  // Inactive reps leave the team counts/performance/feed; their pending
  // approvals below still count, and pending is never hidden by the line filter.
  const activeMyReps = allMyReps.filter(_dashIsActiveUser);
  const myReps = activeDmLine === "all"
    ? activeMyReps
    : activeMyReps.filter((r) => _dashUserLineIds(r).includes(activeDmLine));
  const myRepIds = myReps.map((r) => r.id);

  const allLeaves = getDashboardLeaves();
  const pendingLeavesCount = allLeaves.filter((l) => {
    const st = String(l.status || "").toLowerCase().trim();
    return (
      (st === "pending" || st === "pending_approval") &&
      allMyRepIds.includes(l.userId) &&
      Boolean(l.approvals && l.approvals.dm && l.approvals.dm.status === "pending")
    );
  }).length;

  const plansWf = (window.WorkflowEngine && typeof window.WorkflowEngine.getWorkflows === "function" && window.WorkflowEngine.getWorkflows().plans)
    || (window.store && window.store.companySettings && typeof window.store.companySettings.get === "function" && (window.store.companySettings.get().approvalWorkflows || {}).plans)
    || (window.MASTER_DATA && window.MASTER_DATA.companySettings && window.MASTER_DATA.companySettings.approvalWorkflows && window.MASTER_DATA.companySettings.approvalWorkflows.plans)
    || {};
  const pendingPlansCount = allVisits.filter((v) => {
    if (!allMyRepIds.includes(v.repId)) return false;
    if (v.status !== "pending_approval" && v.status !== "pending") return false;
    if (v.nextApproverId) return v.nextApproverId === user.id;
    const stage = v.planStage || (Array.isArray(v.planChain) ? (v.planChain[0] || "final") : (plansWf.requireDm !== false ? "dm" : (plansWf.requireLm ? "lm" : (plansWf.requireBu ? "bu" : "final"))));
    return stage === "dm" && plansWf.requireDm !== false;
  }).length;

  const now = _dashNow();
  const todayStr = _dashTodayStr(now);
  const currentYearMonth = todayStr.slice(0, 7);
  // Marco 2026-12-30: Team Visits counts doctor/hospital visits only,
  // never Pharmacy (weekend doctor visits still count, as before).
  const monthlyTeamCompletedVisits = allVisits.filter(
    (v) =>
      myRepIds.includes(v.repId) &&
      v.status === "completed" &&
      !_dashIsPharmacyVisit(v) &&
      v.date &&
      v.date.startsWith(currentYearMonth) &&
      v.date <= todayStr,
  ).length;
  const selectedDate = getDmSelectedDate();

  const storedSchedule = getDmAccompanimentSchedule(user.id);
  const storedRepIdForDate = storedSchedule
    ? storedSchedule[selectedDate]
    : null;

  const isConfirmedForSelectedDate =
    (window.currentDmConfirmedDate === selectedDate &&
      !!window.currentDmConfirmedRepId) ||
    !!storedRepIdForDate;

  const activeConfirmedRepId = isConfirmedForSelectedDate
    ? window.currentDmConfirmedRepId || storedRepIdForDate
    : null;

  if (isConfirmedForSelectedDate && activeConfirmedRepId) {
    window.currentDmConfirmedDate = selectedDate;
    window.currentDmConfirmedRepId = activeConfirmedRepId;
  }

  const accompaniedRep =
    isConfirmedForSelectedDate && activeConfirmedRepId !== "none"
      ? myReps.find((r) => r.id === activeConfirmedRepId)
      : null;
  const isOfficeDay =
    isConfirmedForSelectedDate && activeConfirmedRepId === "none";

  const rawAccompaniedVisits = accompaniedRep
    ? allVisits.filter(
        (v) =>
          v.repId === accompaniedRep.id &&
          v.date === selectedDate &&
          v.targetType !== "pharmacy" &&
          !(v.doctorId && v.doctorId.toString().startsWith("pharm")) &&
          v.targetType !== "pharmacy" &&
          !(v.doctorId && v.doctorId.toString().startsWith("pharm")),
      )
    : [];

  const pendingAccompaniedVisits = rawAccompaniedVisits.filter(
    (v) =>
      (v.status === "planned" || v.status === "pending_approval") &&
      !isPlannedVisitExpired(v.date) &&
      !isPlanVisitAlreadyCompleted(v, allVisits),
  );
  pendingAccompaniedVisits.sort((a, b) => {
    const pA = (a.period || "").toLowerCase();
    const pB = (b.period || "").toLowerCase();
    if (pA === "am" && pB !== "am") return -1;
    if (pA !== "am" && pB === "am") return 1;
    return (a.time || "00:00").localeCompare(b.time || "00:00");
  });

  const dtSelected =
    typeof window.formatVisitDateTime === "function"
      ? window.formatVisitDateTime(selectedDate, "09:00", lang)
      : { dayName: "" };

  const activeTab = window.dmScheduleActiveTab || "all";

  const scheduledDates = Object.keys(storedSchedule)
    .filter((dateStr) => {
      if (isPlannedVisitExpired(dateStr)) return false;
      const repIdForDate = storedSchedule[dateStr];
      if (repIdForDate && repIdForDate !== "none" && !myRepIds.includes(repIdForDate)) return false;
      if (repIdForDate === "none") return dateStr >= todayStr;
      const hasActiveVisits = allVisits.some(
        (v) =>
          v.repId === repIdForDate &&
          v.date === dateStr &&
          (v.status === "planned" || v.status === "pending_approval") &&
          !isPlannedVisitExpired(v.date) &&
          !isPlanVisitAlreadyCompleted(v, allVisits)
      );
      return hasActiveVisits || dateStr >= todayStr;
    })
    .sort();

  const allScheduledVisits = [];
  scheduledDates.forEach((dateStr) => {
    const repIdForDate = storedSchedule[dateStr];
    if (repIdForDate && repIdForDate !== "none") {
      const repObj = myReps.find((r) => r.id === repIdForDate);
      if (!repObj) return;
      const repVisits = allVisits.filter(
        (v) =>
          v.repId === repIdForDate &&
          v.date === dateStr &&
          (v.status === "planned" || v.status === "pending_approval") &&
          v.targetType !== "pharmacy" &&
          !(v.doctorId && v.doctorId.toString().startsWith("pharm")) &&
          v.targetType !== "pharmacy" &&
          !(v.doctorId && v.doctorId.toString().startsWith("pharm")) &&
          !isPlannedVisitExpired(v.date) &&
          !isPlanVisitAlreadyCompleted(v, allVisits),
      );
      repVisits.forEach((rv) => {
        allScheduledVisits.push({
          ...rv,
          repName: repObj ? repObj.name : "Rep",
          repCode: (repObj && (repObj.employeeCode || repObj.code)) || "Rep",
        });
      });
    }
  });

  allScheduledVisits.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    const pA = (a.period || "").toLowerCase();
    const pB = (b.period || "").toLowerCase();
    if (pA === "am" && pB !== "am") return -1;
    if (pA !== "am" && pB === "am") return 1;
    return (a.time || "00:00").localeCompare(b.time || "00:00");
  });

  return `
    <div class="flex-col">
      <div class="welcome-banner dm">
        <h2 class="welcome-title">${t.welcome_back}, District Manager ${window.escapeHtml(userName)}!</h2>
        <div class="welcome-subtitle">${window.escapeHtml(lineNames || "District Management")}</div>
      </div>

      ${getActiveCycleCampaignBanner(user, lang)}

      ${
        dmLines.length > 1
          ? `
        <div class="dashboard-line-filter">
          <span class="line-filter-label"><svg class="header-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"/><circle cx="7" cy="7" r=".5" fill="currentColor"/></svg> Filter by Line:</span>
          <button type="button" class="line-filter-btn ${activeDmLine === "all" ? "active" : ""}" data-dash-action="switch-line-filter" data-line-scope="dm" data-line-id="all">
            All Lines (${dmLines.length})
          </button>
          ${dmLines
            .map(
              (l) => `
            <button type="button" class="line-filter-btn ${activeDmLine === l.id ? "active" : ""}" data-dash-action="switch-line-filter" data-line-scope="dm" data-line-id="${window.escapeHtml(l.id)}">
              ${window.escapeHtml(l.name)}
            </button>
          `,
            )
            .join("")}
        </div>
      `
          : ""
      }

      <div class="stat-grid">
        <div class="stat-card">
          <div class="stat-label">${t.total_reps}</div>
          <div class="stat-value primary counter" data-target="${myReps.length}">${myReps.length}</div>
        </div>
        <a href="visits.html" class="stat-card stat-card-link-card stat-card-border-success">
          <div class="stat-label stat-label-flex">
            <span>Team Visits (This Month)</span>
            <span><svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg></span>
          </div>
          <div class="stat-value success counter" data-target="${monthlyTeamCompletedVisits}">${monthlyTeamCompletedVisits}</div>
          <div class="stat-card-link stat-card-link-text">
            View Team Visits →
          </div>
        </a>
        <a href="plans-review.html" class="stat-card stat-card-link-card stat-card-border-warning">
          <div class="stat-label stat-label-flex">
            <span>${t.plans_review || "Plans to Review"}</span>
            <span><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg></span>
          </div>
          <div class="stat-value warning counter" data-target="${pendingPlansCount}">${pendingPlansCount}</div>
          <div class="stat-card-link stat-card-link-text">
            Review & Approve Plans →
          </div>
        </a>
        <a href="leaves.html" class="stat-card stat-card-link-card stat-card-border-danger">
          <div class="stat-label stat-label-flex">
            <span>${t.leave_requests || "Leave Requests to Approve"}</span>
            <span><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg></span>
          </div>
          <div class="stat-value danger counter" data-target="${pendingLeavesCount}">${pendingLeavesCount}</div>
          <div class="stat-card-link stat-card-link-text">
            Review & Approve Leaves →
          </div>
        </a>
      </div>

      <div class="dashboard-card dm-schedule-card">
        <div class="dm-schedule-header">
          <div class="dm-schedule-header-title-wrap">
            <span class="dm-followup-icon"><svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="m11 17 2 2a1 1 0 0 0 1.4 0l4.3-4.3a1 1 0 0 0 0-1.4l-3-3a1 1 0 0 0-1.4 0l-1.3 1.3"/><path d="m14.7 6.3 3.6 3.6a2 2 0 0 1 0 2.8l-1.6 1.6"/><path d="m3 14 3.7-3.7a2 2 0 0 1 2.8 0l1.5 1.5"/><path d="m7 18 2 2a1 1 0 0 0 1.4 0l1.3-1.3"/></svg></span>
            <h3 class="card-title dm-followup-title">
              Field Accompaniment Schedule (Co-Visiting)
            </h3>
          </div>

          <div class="dm-schedule-nav-btn">
            <a href="plans-review.html" class="btn btn-sm btn-primary">
              <svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg> <span>Review Plans & Schedule Accompaniment</span>
            </a>
          </div>
        </div>

        <div class="dm-schedule-tabs-wrap">
          <button type="button" class="dm-schedule-tab-btn ${activeTab === "all" ? "active" : ""}" data-dash-action="switch-dm-schedule-tab" data-tab="all">
            <svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg> All Scheduled Days (${scheduledDates.length})
          </button>
          <button type="button" class="dm-schedule-tab-btn ${activeTab === "daily" ? "active" : ""}" data-dash-action="switch-dm-schedule-tab" data-tab="daily">
            <svg class="btn-svg-icon" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> Daily View
          </button>
        </div>

        ${
          activeTab === "all"
            ? `
          ${
            scheduledDates.length === 0
              ? `
            <div class="dm-prompt-banner">
              <div class="prompt-icon"><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg></div>
              <strong class="prompt-title">
                No field accompaniment days scheduled yet
              </strong>
              <p class="prompt-desc">
                Go to "Plans to Review" to review your team's planned schedules and choose full days to accompany them.
              </p>
              <a href="plans-review.html" class="btn btn-primary btn-sm">
                <svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg> Go to Plans to Review
              </a>
            </div>
          `
              : `
            <div class="dm-schedule-pills-container">
              ${scheduledDates
                .map((dateStr) => {
                  const repIdVal = storedSchedule[dateStr];
                  const repObj = allMyReps.find((r) => r.id === repIdVal);
                  const dt =
                    typeof window.formatVisitDateTime === "function"
                      ? window.formatVisitDateTime(dateStr, null, lang)
                      : { dayName: "" };
                  const isOffice = repIdVal === "none";
                  return `
                  <div class="dm-schedule-pill">
                    <span class="pill-date"><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> ${window.escapeHtml(dt.dayName)} ${window.escapeHtml(dateStr)}</span>
                    <span class="pill-divider">|</span>
                    ${
                      isOffice
                        ? `<span class="pill-office"><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><rect x="4" y="2" width="16" height="20" rx="2" ry="2"/><line x1="9" y1="22" x2="9" y2="22.01"/><line x1="15" y1="22" x2="15" y2="22.01"/><line x1="9" y1="6" x2="9" y2="6.01"/><line x1="15" y1="6" x2="15" y2="6.01"/><line x1="9" y1="10" x2="9" y2="10.01"/><line x1="15" y1="10" x2="15" y2="10.01"/><line x1="9" y1="14" x2="9" y2="14.01"/><line x1="15" y1="14" x2="15" y2="14.01"/><line x1="9" y1="18" x2="9" y2="18.01"/><line x1="15" y1="18" x2="15" y2="18.01"/></svg> Office</span>`
                        : `<span class="pill-rep"><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg> ${window.escapeHtml(repObj ? repObj.name : "Rep")}</span>`
                    }
                  </div>
                `;
                })
                .join("")}
            </div>

            <div class="table-container">
              <table class="data-table dm-covisit-table">
                <thead>
                  <tr>
                    <th class="dm-covisit-sticky-col">Date & Day</th>
                    <th>Accompanied Rep</th>
                    <th>Planned Target</th>
                    <th class="dm-covisit-products-col">Products</th>
                    <th class="text-end covisit-action-cell">Co-Visit Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    allScheduledVisits.length > 0
                      ? allScheduledVisits
                          .map((sv) => {
                            const dt =
                              typeof window.formatVisitDateTime === "function"
                                ? window.formatVisitDateTime(
                                    sv.date,
                                    sv.time,
                                    lang,
                                  )
                                : { dayName: "", time: sv.time || "10:00" };
                            const isPharm =
                              sv.targetType === "pharmacy" ||
                              (sv.period || "").toLowerCase() === "pharmacy" ||
                              (sv.doctorId && String(sv.doctorId).startsWith("pharm"));
                            const isHospital =
                              !isPharm && (sv.period || "").toUpperCase() === "AM";
                            const targetTypeBadge = isPharm
                              ? "Pharmacy"
                              : isHospital
                                ? "Hospital"
                                : "Clinic Visit";
                            const periodBadge = isPharm
                              ? `<span class="badge badge-period-pharm"><svg class="badge-svg-icon" viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="1.85" fill="none"><line x1="10.5" y1="4.5" x2="19.5" y2="13.5"/><path d="m8.5 8.5-4 4a6.36 6.36 0 0 0 9 9l4-4"/></svg> PHARM</span>`
                              : isHospital
                                ? `<span class="badge badge-period-am">AM</span>`
                                : `<span class="badge badge-period-pm">PM</span>`;

                            return `
                      <tr>
                        <td class="dm-covisit-sticky-col">
                          <div class="dt-day-name"><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> ${dt.dayName}</div>
                          <div class="dt-date-line">${window.escapeHtml(sv.date)}</div>
                        </td>
                        <td>
                          <strong class="cell-doctor-name"><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg> ${window.escapeHtml(sv.repName)}</strong>
                          <div class="feed-cell-secondary">${window.escapeHtml(sv.repCode)}</div>
                        </td>
                        <td>
                          <div class="d-flex align-items-center gap-1 flex-wrap">
                            <strong class="visit-doc-name">${window.escapeHtml(sv.doctorName || sv.targetName || "Doctor")}</strong>
                            ${periodBadge}
                          </div>
                          <div class="target-type-badge">${targetTypeBadge}</div>
                        </td>
                        <td class="dm-covisit-products-col">
                          ${(() => {
                            const prods = window.getVisitDisplayProducts ? window.getVisitDisplayProducts(sv) : (sv.products || []);
                            return prods.length ? `<span class="badge badge-product"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg> ${prods.map((p) => window.escapeHtml(p)).join(", ")}</span>` : '<span class="text-muted">-</span>';
                          })()}
                        </td>
                        <td class="text-end covisit-action-cell">
                          ${sv.status === "planned" ? `<button class="btn-convert-action" data-dash-action="complete-plan" data-visit-id="${window.escapeHtml(sv.id)}" data-join-double="true">
                            <svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg> Log Double Visit
                          </button>` : `<span class="text-muted small">Pending Approval</span>`}
                        </td>
                      </tr>
                    `;
                          })
                          .join("")
                      : `
                    <tr>
                      <td colspan="5" class="empty-table-msg">
                        No planned visits scheduled by reps on the confirmed dates, or the days are set as office days.
                      </td>
                    </tr>
                  `
                  }
                </tbody>
              </table>
            </div>
          `
          }
        `
            : `
          ${
            scheduledDates.length === 0
              ? `
            <div class="dm-prompt-banner">
              <div class="prompt-icon"><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg></div>
              <strong class="prompt-title">
                No field accompaniment days scheduled yet
              </strong>
              <p class="prompt-desc">
                Go to "Plans to Review" to review your team's planned schedules and choose full days to accompany them.
              </p>
              <a href="plans-review.html" class="btn btn-primary btn-sm">
                <svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg> Go to Plans to Review
              </a>
            </div>
          `
              : `
            <div class="dm-schedule-pills-container dm-schedule-pills-wrap">
              <span class="dm-schedule-pills-label"><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> Scheduled Days:</span>
              ${scheduledDates
                .map((dateStr) => {
                  const repIdVal = storedSchedule[dateStr];
                  const repObj = allMyReps.find((r) => r.id === repIdVal);
                  const dt =
                    typeof window.formatVisitDateTime === "function"
                      ? window.formatVisitDateTime(dateStr, null, lang)
                      : { dayName: "" };
                  const isAct = dateStr === selectedDate;
                  return `
                  <button type="button" class="btn btn-sm ${isAct ? "btn-primary" : "btn-outline"} dm-schedule-date-btn" data-dash-action="change-dm-date" data-date="${window.escapeHtml(dateStr)}">
                    <svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> ${dt.dayName ? window.escapeHtml(dt.dayName) + " " : ""}${window.escapeHtml(dateStr)} (${repObj ? window.escapeHtml(repObj.name.split(" ")[0]) : "Rep"})
                  </button>
                `;
                })
                .join("")}
            </div>

            ${
              !isConfirmedForSelectedDate
                ? `
              <div class="dm-prompt-banner">
                <div class="prompt-icon"><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></div>
                <strong class="prompt-title">
                  Date ${window.escapeHtml(selectedDate)}: No field accompaniment scheduled for this day
                </strong>
                <span>
                  Select a date from the scheduled days above or go to Plans to Review to schedule new days.
                </span>
              </div>
            `
                : isOfficeDay
                  ? `
              <div class="dm-office-banner">
                <div class="prompt-icon"><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><rect x="4" y="2" width="16" height="20" rx="2" ry="2"/><line x1="9" y1="22" x2="9" y2="22.01"/><line x1="15" y1="22" x2="15" y2="22.01"/><line x1="9" y1="6" x2="9" y2="6.01"/><line x1="15" y1="6" x2="15" y2="6.01"/><line x1="9" y1="10" x2="9" y2="10.01"/><line x1="15" y1="10" x2="15" y2="10.01"/><line x1="9" y1="14" x2="9" y2="14.01"/><line x1="15" y1="14" x2="15" y2="14.01"/><line x1="9" y1="18" x2="9" y2="18.01"/><line x1="15" y1="18" x2="15" y2="18.01"/></svg></div>
                <strong class="dm-office-title">Date ${window.escapeHtml(selectedDate)}: Office Work / Administrative Day</strong>
              </div>
            `
                  : accompaniedRep
                    ? `
              <div class="dm-accompanied-banner">
                <div class="d-flex align-items-center gap-3">
                  <div class="dm-team-rep-avatar">
                    ${window.escapeHtml(accompaniedRep.name.charAt(0))}
                  </div>
                  <div>
                    <div class="dm-accompanied-title">
                      <span>Joint Field Accompaniment with: ${window.escapeHtml(accompaniedRep.name)}</span>
                      <span class="badge badge-primary dm-team-rep-badge">${window.escapeHtml(accompaniedRep.employeeCode || "Rep")}</span>
                    </div>
                    <div class="dm-accompanied-sub">
                      <svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> ${window.escapeHtml(dtSelected.dayName)} ${window.escapeHtml(selectedDate)} ${selectedDate === todayStr ? "• (Today)" : ""} • ${pendingAccompaniedVisits.length} planned joint visits
                    </div>
                  </div>
                </div>
                <div>
                  <a href="visits.html" class="btn btn-sm btn-primary">
                    <svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg> Open in Visits Page
                  </a>
                </div>
              </div>

              <div class="table-container">
                <table class="data-table dm-covisit-table">
                  <thead>
                    <tr>
                      <th>Planned Target</th>
                      <th>Period</th>
                      <th class="dm-covisit-products-col">Products</th>
                      <th class="text-end covisit-action-cell">Co-Visit Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${
                      pendingAccompaniedVisits.length > 0
                        ? pendingAccompaniedVisits
                            .map((pv) => {
                              const isPharm =
                                pv.targetType === "pharmacy" ||
                                (pv.period || "").toLowerCase() === "pharmacy" ||
                                (pv.doctorId && String(pv.doctorId).startsWith("pharm"));
                              const isHospital =
                                !isPharm && (pv.period || "").toUpperCase() === "AM";
                              const targetTypeBadge = isPharm
                                ? "Pharmacy"
                                : isHospital
                                  ? "Hospital"
                                  : "Clinic Visit";
                              const periodBadge = isPharm
                                ? `<span class="badge badge-period-pharm"><svg class="badge-svg-icon" viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="1.85" fill="none"><line x1="10.5" y1="4.5" x2="19.5" y2="13.5"/><path d="m8.5 8.5-4 4a6.36 6.36 0 0 0 9 9l4-4"/></svg> PHARM</span>`
                                : isHospital
                                  ? `<span class="badge badge-period-am">AM</span>`
                                  : `<span class="badge badge-period-pm">PM</span>`;

                              return `
                        <tr>
                          <td>
                            <strong class="visit-doc-name">${window.escapeHtml(pv.doctorName || pv.targetName || "Doctor")}</strong>
                            <div class="target-type-badge">${targetTypeBadge}</div>
                          </td>
                          <td>
                            ${periodBadge}
                          </td>
                          <td class="dm-covisit-products-col">
                            ${(() => {
                              const prods = window.getVisitDisplayProducts ? window.getVisitDisplayProducts(pv) : (pv.products || []);
                              return prods.length ? `<span class="badge badge-product"><svg class="badge-svg-icon" viewBox="0 0 24 24"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg> ${prods.map((p) => window.escapeHtml(p)).join(", ")}</span>` : '<span class="text-muted">-</span>';
                            })()}
                          </td>
                          <td class="text-end covisit-action-cell">
${pv.status === "planned" ? `                            <button class="btn-convert-action" data-dash-action="complete-plan" data-visit-id="${window.escapeHtml(pv.id)}" data-join-double="true">
                              <svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg> Log Double Visit
                            </button>` : `<span class="text-muted small">Pending Approval</span>`}
                          </td>
                        </tr>
                      `;
                            })
                            .join("")
                        : `
                      <tr>
                        <td colspan="4" class="empty-table-msg">
                          No planned visits scheduled by ${window.escapeHtml(accompaniedRep ? accompaniedRep.name : "Rep")} on ${window.escapeHtml(selectedDate)}.
                        </td>
                      </tr>
                    `
                    }
                  </tbody>
                </table>
              </div>
            `
                    : ""
            }
          `
          }
        `
        }
      </div>

      ${renderDmFollowUpSection(myReps, allVisits, lang, todayStr)}

      <div class="dashboard-card">
        <div class="team-perf-header">
          <h3 class="card-title team-perf-title">${t.team_performance}</h3>
          <span class="team-perf-subtitle">
            ${now.getFullYear()} YTD (Value)
          </span>
        </div>
        <div class="table-container">
          <table class="data-table">
            <thead>
              <tr>
                <th>${t.rep_name}</th>
                <th class="text-end">${t.achievement}</th>
              </tr>
            </thead>
            <tbody>
              ${(() => {
                const allAreas =
                  (window.store && window.store.areas ? window.store.areas.getAll() : null) ||
                  (window.MASTER_DATA && window.MASTER_DATA.areas) || [];
                const dmAreas = allAreas.filter(
                  (a) => (a.dmId === user.id || myRepIds.includes(a.repId)) &&
                    (activeDmLine === "all" || a.lineId === activeDmLine),
                );

                const salesStore = getDashboardSalesData();

                const rowsHtml = [];

                myReps.forEach((r) => {
                  const repYTDSales = salesStore.filter((s) =>
                    s.repId === r.id &&
                    _dashIsYtdMonth(s.month, now) &&
                    (activeDmLine === "all" || s.lineId === activeDmLine));

                  let totalActual = 0;
                  let totalTarget = 0;
                  repYTDSales.forEach((s) => {
                    totalActual +=
                      parseFloat(s.actual) || parseFloat(s.amount) || 0;
                    totalTarget += parseFloat(s.target) || 0;
                  });

                  rowsHtml.push(`
                    <tr>
                      <td class="dm-rep-name">${window.escapeHtml(r.name)}</td>
                      <td class="dm-ach-pct text-end">${_dashAchLabel(totalActual, totalTarget)}</td>
                    </tr>
                  `);
                });

                dmAreas.forEach((area) => {
                  // Only a truly vacant area (no repId) is a vacant row; an
                  // area whose rep belongs to another DM is not shown here.
                  if (area.repId) return;
                  let vacantActual = 0;
                  let vacantTarget = 0;
                  salesStore.forEach((s) => {
                    if (s.repId || s.areaId !== area.id) return;
                    if (!_dashIsYtdMonth(s.month, now)) return;
                    if (activeDmLine !== "all" && s.lineId !== activeDmLine) return;
                    vacantActual += parseFloat(s.actual) || parseFloat(s.amount) || 0;
                    vacantTarget += parseFloat(s.target) || 0;
                  });
                  rowsHtml.push(`
                    <tr>
                      <td class="dm-vacant-row">
                        ${window.escapeHtml(area.name)} <span class="badge badge-vacant">Vacant Area</span>
                        <div class="feed-cell-secondary">${vacantActual.toLocaleString()} / ${vacantTarget.toLocaleString()} EGP</div>
                      </td>
                      <td class="dm-vacant-text text-end">
                        ${_dashAchLabel(vacantActual, vacantTarget)}
                      </td>
                    </tr>
                  `);
                });

                if (rowsHtml.length === 0) {
                  return `
                    <tr>
                      <td class="dm-vacant-row">District Territory</td>
                      <td class="dm-vacant-text text-end">Vacant</td>
                    </tr>
                  `;
                }

                return rowsHtml.join("");
              })()}
            </tbody>
          </table>
        </div>
      </div>

      ${renderDashboardChartsMarkup(lang)}
    </div>
  `;
}

/**
 * Renders the Line Manager (LM) Dashboard.
 */
function renderLMDashboard(userName, user) {
  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const t = dashboardTranslations[lang] || dashboardTranslations.en;
  const allUsers = getDashboardUsers();

  const lmLines = typeof window.getUserLines === "function" ? window.getUserLines(user.id) : [];
  const lineNames = lmLines.map((l) => l.name).join(", ");
  const activeLmLine = _dashValidLineFilter(window.lmActiveLineFilter || "all", lmLines);
  window.lmActiveLineFilter = activeLmLine;

  const allMyDMs = allUsers.filter((u) => {
    const r = (u.role || "").toLowerCase();
    const isDM = r === "district_manager" || r === "dm";
    if (!isDM) return false;
    return u.managerId === user.id;
  });

  const myDMs = (activeLmLine === "all"
      ? allMyDMs
      : allMyDMs.filter((dm) => _dashUserLineIds(dm).includes(activeLmLine))
    ).filter(_dashIsActiveUser);

  const dmIds = myDMs.map((d) => d.id);

  const allMyLineReps = allUsers.filter((u) => {
    const r = (u.role || "").toLowerCase();
    const isRep = r === "medical_rep" || r === "rep";
    if (!isRep) return false;
    const underDM = allMyDMs.some((d) => d.id === u.managerId || d.id === u.dmId);
    return underDM || u.managerId === user.id || u.dmId === user.id;
  });

  const myLineReps = (activeLmLine === "all"
      ? allMyLineReps
      : allMyLineReps.filter((r) => _dashUserLineIds(r).includes(activeLmLine))
    ).filter(_dashIsActiveUser);
  const lineRepIds = myLineReps.map((r) => r.id);
  const allVisits = getDashboardVisits();

  const _lmNow = _dashNow();
  const _lmTodayStr = _dashTodayStr(_lmNow);
  const currentYearMonth = _lmTodayStr.slice(0, 7);
  const monthlyLineCompletedVisits = allVisits.filter(
    (v) =>
      lineRepIds.includes(v.repId) &&
      v.status === "completed" &&
      v.date &&
      v.date.startsWith(currentYearMonth) &&
      v.date <= _lmTodayStr,
  ).length;

  const allLeaves = getDashboardLeaves();
  // Pending leaves are never hidden by the line filter or inactive status.
  const lmSubordinateIds = [...allMyDMs.map((d) => d.id), ...allMyLineReps.map((r) => r.id)];
  const lmPendingLeavesCount = allLeaves.filter((l) => {
    const st = String(l.status || "").toLowerCase().trim();
    if (st !== "pending" && st !== "pending_approval") return false;
    const isSubordinate = lmSubordinateIds.includes(l.userId);
    const app = l.approvals || {};
    return (
      isSubordinate &&
      app.lm &&
      app.lm.status === "pending" &&
      (!app.dm || app.dm.status === "approved" || app.dm.status === "skipped")
    );
  }).length;

  return `
    <div class="flex-col">
      <div class="welcome-banner lm">
        <h2 class="welcome-title">${t.welcome_back}, Line Manager ${window.escapeHtml(userName)}!</h2>
        <div class="welcome-subtitle">${window.escapeHtml(lineNames || "Product Line Management")}</div>
      </div>

      ${getActiveCycleCampaignBanner(user, lang)}

      ${
        lmLines.length > 1
          ? `
        <div class="dashboard-line-filter">
          <span class="line-filter-label"><svg class="header-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"/><circle cx="7" cy="7" r=".5" fill="currentColor"/></svg> Filter by Line:</span>
          <button type="button" class="line-filter-btn ${activeLmLine === "all" ? "active" : ""}" data-dash-action="switch-line-filter" data-line-scope="lm" data-line-id="all">
            All Lines (${lmLines.length})
          </button>
          ${lmLines
            .map(
              (l) => `
            <button type="button" class="line-filter-btn ${activeLmLine === l.id ? "active" : ""}" data-dash-action="switch-line-filter" data-line-scope="lm" data-line-id="${window.escapeHtml(l.id)}">
              ${window.escapeHtml(l.name)}
            </button>
          `,
            )
            .join("")}
        </div>
      `
          : ""
      }

      <div class="stat-grid">
        <div class="stat-card">
          <div class="stat-label">${t.total_dms}</div>
          <div class="stat-value primary counter" data-target="${myDMs.length}">${myDMs.length}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">${t.total_line_reps}</div>
          <div class="stat-value success counter" data-target="${myLineReps.length}">${myLineReps.length}</div>
        </div>
        <a href="visits.html" class="stat-card stat-card-link-card stat-card-border-primary">
          <div class="stat-label stat-label-flex">
            <span>${t.line_visits || "Line Visits (This Month)"}</span>
            <span><svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg></span>
          </div>
          <div class="stat-value primary counter" data-target="${monthlyLineCompletedVisits}">${monthlyLineCompletedVisits}</div>
          <div class="stat-card-link-text">
            View Completed Visits →
          </div>
        </a>
        <a href="leaves.html" class="stat-card stat-card-link-card stat-card-border-danger">
          <div class="stat-label stat-label-flex">
            <span>${t.leave_requests || "Leave Requests to Approve"}</span>
            <span><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg></span>
          </div>
          <div class="stat-value danger counter" data-target="${lmPendingLeavesCount}">${lmPendingLeavesCount}</div>
          <div class="stat-card-link-text">
            Review & Approve Leaves →
          </div>
        </a>
      </div>

      <div class="dashboard-card mb-3">
        <h3 class="card-title fw-bold mb-3">Line Hierarchy (DMs & Field Reps)</h3>
        <div class="table-container">
          <table class="data-table">
            <thead>
              <tr>
                <th>${t.dm_name}</th>
                <th>${t.reps_under_dm}</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${
                myDMs.length > 0
                  ? myDMs
                      .map((dm) => {
                        const repsForThisDM = myLineReps.filter(
                          (r) => r.managerId === dm.id || r.dmId === dm.id,
                        );
                        return `
                          <tr>
                            <td class="fw-bold">
                              ${window.escapeHtml(dm.name)}
                              <div class="feed-cell-secondary">${window.escapeHtml(dm.employeeCode || dm.code || "DM-001")}</div>
                            </td>
                            <td>
                              <div class="d-flex align-items-center gap-2 flex-wrap">
                                <span class="badge bg-primary-subtle text-primary dm-schedule-day-badge">
                                  <svg class="header-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg> ${repsForThisDM.length} ${repsForThisDM.length === 1 ? "Rep" : "Reps"}
                                </span>
                                ${
                                  repsForThisDM.length > 0
                                    ? `
                                  <button type="button" class="btn-view-team" data-dash-action="open-dm-team" data-dm-id="${window.escapeHtml(dm.id)}" title="View Team Members">
                                    <span><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg></span>
                                    <span>View Team</span>
                                  </button>
                                `
                                    : `<span class="feed-no-notes">No reps assigned</span>`
                                }
                              </div>
                            </td>
                            <td>
                              ${(dm.status || "Active").toLowerCase() === "inactive"
                                ? `<span class="badge bg-secondary-subtle text-secondary">Inactive</span>`
                                : `<span class="badge bg-success-subtle text-success">Active</span>`}
                            </td>
                          </tr>
                        `;
                      })
                      .join("")
                  : `<tr><td colspan="3" class="feed-empty-cell">No DMs assigned under this Line Manager yet.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>

      ${(() => {
        const allLines = (window.store && window.store.productLines ? window.store.productLines.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.productLines) || [];
        const myUserLines = typeof window.getUserLines === "function" ? window.getUserLines(user.id) : [];
        const rawLines = myUserLines.length > 0 ? myUserLines : allLines.filter(l => l.lineManagerId === user.id);
        const linesToShow = rawLines.filter(l => activeLmLine === "all" || l.id === activeLmLine);
        if (linesToShow.length === 0) return "";
        const allSales = getDashboardSalesData();
        const lmAreas = (window.store && window.store.areas ? window.store.areas.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.areas) || [];
        const lmAreaById = new Map(lmAreas.filter((a) => a && a.id).map((a) => [a.id, a]));
        const lmAllDmIds = new Set(allMyDMs.map((d) => d.id));

        return `
      <div class="dashboard-card line-trend-section">
        <div class="line-trend-section-header">
          <h3 class="card-title line-trend-section-title">
            <svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg> Monthly Sales & Target Trend (Per Line)
          </h3>
          <small class="line-trend-section-subtitle">
            Each product line has independent target, sales, and achievement %
          </small>
        </div>
        <div class="line-trend-grid">
          ${linesToShow.map(line => {
            const lmSubRepIds = new Set((allMyLineReps || []).map(r => r.id));
            const lSales = allSales.filter(s => {
              if (s.lineId !== line.id || !_dashIsYtdMonth(s.month, _lmNow)) return false;
              if (s.repId) return lmSubRepIds.has(s.repId);
              const area = s.areaId ? lmAreaById.get(s.areaId) : null;
              if (!area || area.repId) return false;
              return area.lmId === user.id || lmAllDmIds.has(area.dmId) || (!area.dmId && !area.lmId);
            });
            const lActual = lSales.reduce((sum, s) => sum + (parseFloat(s.actual) || parseFloat(s.amount) || 0), 0);
            const lTarget = lSales.reduce((sum, s) => sum + (parseFloat(s.target) || 0), 0);

            return `
          <div class="line-trend-card">
            <div class="line-trend-card-header">
              <h4 class="line-trend-title">
                <svg class="header-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="1.85" fill="none"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg> ${window.escapeHtml(line.name)}
              </h4>
              <span class="line-trend-badge ${_dashAchBadgeClass(lActual, lTarget)}">
                Ach: ${_dashAchLabel(lActual, lTarget)} (${lActual.toLocaleString()} / ${lTarget.toLocaleString()} EGP)
              </span>
            </div>
            <div class="line-trend-canvas-wrap">
              <canvas id="dashLineTrend_${window.escapeHtml(line.id)}"></canvas>
            </div>
          </div>
          `;
          }).join("")}
        </div>
      </div>`;
      })()}
    </div>
  `;
}

/**
 * Renders the Product Manager (PM) Dashboard.
 */
function renderPMDashboard(userName, user) {
  const pmLines = typeof window.getUserLines === "function" ? window.getUserLines(user.id) : [];
  const lineNames = pmLines.map((l) => l.name).join(", ");

  const team = typeof window.getScopedTeamForLine === "function"
    ? window.getScopedTeamForLine(user)
    : { lms: [], dms: [], reps: [] };

  const allVisits = getDashboardVisits();
  const now = _dashNow();
  const currentMonthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const repIds = team.reps.map((r) => r.id);
  const activeTeamReps = team.reps.filter(_dashIsActiveUser);
  const activeTeamDms = team.dms.filter(_dashIsActiveUser);
  const activeTeamLms = team.lms.filter(_dashIsActiveUser);
  const pmTodayStr = _dashTodayStr(now);
  const lineVisitsThisMonth = allVisits.filter((v) => {
    return v.status === "completed" &&
           v.date && v.date.startsWith(currentMonthPrefix) && v.date <= pmTodayStr &&
           (repIds.includes(v.repId) || v.repId === user.id);
  }).length;

  const pmProductScope = _dashPmProductScope(user, getDashboardUsers());
  let lineProducts = [];
  pmLines.forEach((l) => {
    if (Array.isArray(l.products)) {
      l.products.forEach((p) => {
        if (!pmProductScope || pmProductScope.has(String(p.id))) {
          lineProducts.push({ ...p, lineName: l.name, lineId: l.id });
        }
      });
    }
  });

  const allServices = (window.store && window.store.services ? window.store.services.getAll() : null) || [];
  const pmLineIds = pmLines.map((l) => l.id);
  const pendingMarketingRequests = allServices.filter((s) => {
    if (String(s.department || "").toLowerCase() !== "marketing") return false;
    const ownerId = s.requesterId || s.userId || s.repId;
    if (ownerId && ownerId === user.id) return false;
    if (s.isShared && Array.isArray(s.shares) && s.shares.length > 0) {
      return s.shares.some((sh) => sh &&
        String(sh.status || "").toLowerCase() === "pending_pm" &&
        pmLineIds.includes(sh.lineId) &&
        String(sh.repId || "") !== String(user.id));
    }
    return String(s.status || "").toLowerCase() === "pending_pm" && pmLineIds.includes(s.lineId);
  }).length;

  return `
    <div class="flex-col">
      <div class="welcome-banner pm">
        <h2 class="welcome-title">Welcome back, Product Manager ${window.escapeHtml(userName)}!</h2>
        <div class="welcome-subtitle"><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"/><circle cx="7" cy="7" r=".5" fill="currentColor"/></svg> ${window.escapeHtml(lineNames || "Product Line Management")} • Own Line Scope</div>
      </div>

      ${getActiveCycleCampaignBanner(user, "en")}

      <div class="stat-grid">
        <div class="stat-card">
          <div class="stat-label">Assigned Products</div>
          <div class="stat-value primary counter" data-target="${lineProducts.length}">${lineProducts.length}</div>
          <div class="stat-subtext">
            Products under your marketing scope
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Line Medical Reps</div>
          <div class="stat-value success counter" data-target="${activeTeamReps.length}">${activeTeamReps.length}</div>
          <div class="stat-subtext">
            Field reps in your line
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-label">DMs & LMs in Line</div>
          <div class="stat-value info">
            <span class="counter" data-target="${activeTeamDms.length}">${activeTeamDms.length}</span> DM / <span class="counter" data-target="${activeTeamLms.length}">${activeTeamLms.length}</span> LM
          </div>
          <div class="stat-subtext">
            Supervisory & management team
          </div>
        </div>
        <a href="visits.html" class="stat-card stat-card-link-card stat-card-border-primary">
          <div class="stat-label stat-label-flex">
            <span>Line Visits (This Month)</span>
            <span><svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg></span>
          </div>
          <div class="stat-value primary counter" data-target="${lineVisitsThisMonth}">${lineVisitsThisMonth}</div>
          <div class="stat-card-link-text">
            View visits log →
          </div>
        </a>
        <a href="activities.html" class="stat-card stat-card-link-card stat-card-border-warning">
          <div class="stat-label stat-label-flex">
            <span>Pending Marketing Requests</span>
            <span><svg class="badge-svg-icon" viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="1.85" fill="none"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg></span>
          </div>
          <div class="stat-value warning counter" data-target="${pendingMarketingRequests}">${pendingMarketingRequests}</div>
          <div class="stat-card-link-text">
            Review & approve requests →
          </div>
        </a>
      </div>

      <!-- Quick Action Cards -->
      <div class="pm-quick-actions-grid">
        <a href="visits.html?action=new" class="pm-action-card">
          <div class="pm-action-icon pm-icon-blue"><svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg></div>
          <div>
            <div class="pm-action-title">Field Double Visit</div>
            <div class="pm-action-desc">With line LMs & DMs</div>
          </div>
        </a>
        <a href="reports.html" class="pm-action-card">
          <div class="pm-action-icon pm-icon-cyan"><svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg></div>
          <div>
            <div class="pm-action-title">Line Sales & Target</div>
            <div class="pm-action-desc">Pharmacies & distributor sales</div>
          </div>
        </a>
        <a href="quizzes.html" class="pm-action-card">
          <div class="pm-action-icon pm-icon-green"><svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg></div>
          <div>
            <div class="pm-action-title">Scientific Quizzes</div>
            <div class="pm-action-desc">Create & evaluate quizzes</div>
          </div>
        </a>
        <a href="activities.html" class="pm-action-card">
          <div class="pm-action-icon pm-icon-orange"><svg class="header-svg-icon" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="1.85" fill="none"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg></div>
          <div>
            <div class="pm-action-title">Requests & Budget</div>
            <div class="pm-action-desc">Approve marketing requests</div>
          </div>
        </a>
      </div>

      <!-- Line Products Showcase -->
      <!-- Line Products Showcase -->
      <div class="pm-portfolio-card">
        <div class="pm-portfolio-header">
          <h5 class="pm-portfolio-title"><svg class="header-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg> Line Products Portfolio</h5>
          <span class="pm-portfolio-badge">
            ${lineProducts.length} Registered Products
          </span>
        </div>
        <div class="table-container">
          <table class="pm-portfolio-table">
            <thead class="pm-portfolio-table-head">
              <tr>
                <th class="pm-portfolio-th">Product Name</th>
                <th class="pm-portfolio-th">Form</th>
                <th class="pm-portfolio-th">Line</th>
                <th class="pm-portfolio-th">Value</th>
                <th class="pm-portfolio-th">Cycle Focus</th>
              </tr>
            </thead>
            <tbody>
              ${lineProducts.length > 0 ? lineProducts.map((p) => {
                const lineObj = pmLines.find((l) => l.id === p.lineId);
                const isFocused = lineObj && lineObj.cycleCampaignFocus && lineObj.cycleCampaignFocus.active && lineObj.cycleCampaignFocus.targetProductId === p.id;
                return `
                  <tr class="pm-portfolio-row">
                    <td class="pm-portfolio-td pm-prod-name">${window.escapeHtml(p.name)}</td>
                    <td class="pm-portfolio-td pm-form-text">${window.escapeHtml(p.form || "Tablet")}</td>
                    <td class="pm-portfolio-td"><span class="pm-line-badge">${window.escapeHtml(p.lineName)}</span></td>
                    <td class="pm-portfolio-td pm-price-text">${p.price ? Number(p.price).toLocaleString() + " EGP" : "—"}</td>
                    <td class="pm-portfolio-td">
                      ${isFocused 
                        ? `<span class="pm-focus-badge"><svg class="badge-svg-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg> Priority Focus</span>` 
                        : `<span class="pm-standard-text">Standard</span>`}
                    </td>
                  </tr>
                `;
              }).join("") : `
                <tr>
                  <td colspan="5" class="feed-empty-cell">
                    ${pmProductScope && pmProductScope.size === 0 ? "No products assigned to you yet. Ask Admin to assign your products." : "No products registered in this line yet."}
                  </td>
                </tr>
              `}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Charts Section -->
      ${renderDashboardChartsMarkup()}

      ${(() => {
        if (!pmLines || pmLines.length === 0) return "";
        const allSales = getDashboardSalesData();
        const pmNow = _dashNow();
        const pmProductIdSet = pmProductScope;
        return `
        <div class="line-trend-section">
          <h3 class="line-trend-section-title">
            <svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg> Monthly Sales Trends for Line Products
          </h3>
          <div class="line-trend-grid">
            ${pmLines.map((line) => {
              const lineSales = allSales.filter((s) =>
                s.lineId === line.id &&
                _dashIsYtdMonth(s.month, pmNow) &&
                (!pmProductIdSet || pmProductIdSet.has(String(s.productId || ""))) &&
                (!s.repId || repIds.includes(s.repId)));
              const lActual = lineSales.reduce((acc, cur) => acc + (parseFloat(cur.actual) || parseFloat(cur.amount) || 0), 0);
              const lTarget = lineSales.reduce((acc, cur) => acc + (parseFloat(cur.target) || 0), 0);

              return `
              <div class="line-trend-card">
                <div class="line-trend-card-header">
                  <h4 class="line-trend-title">
                <svg class="header-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="1.85" fill="none"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg> ${window.escapeHtml(line.name)}
              </h4>
                  <span class="line-trend-badge ${_dashAchBadgeClass(lActual, lTarget)}">
                    Ach: ${_dashAchLabel(lActual, lTarget)} (${lActual.toLocaleString()} / ${lTarget.toLocaleString()} EGP)
                  </span>
                </div>
                <div class="line-trend-canvas-wrap">
                  <canvas id="dashLineTrend_${window.escapeHtml(line.id)}"></canvas>
                </div>
              </div>
              `;
            }).join("")}
          </div>
        </div>`;
      })()}
    </div>
  `;
}
window.renderPMDashboard = renderPMDashboard;

/**
 * Renders the Business Unit Head (BU) Dashboard.
 */
function renderBUDashboard(userName, user) {
  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const t = dashboardTranslations[lang] || dashboardTranslations.en;
  const viewerRole = window.normalizeRole ? window.normalizeRole(user.role) : String(user.role || "").toLowerCase();
  const isGM = viewerRole === "general_manager" || viewerRole === "gm";
  const allUsers = getDashboardUsers();
  const allLines = (window.store && window.store.productLines ? window.store.productLines.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.productLines) || [];
  const myUserLines = typeof window.getUserLines === "function" ? window.getUserLines(user.id) : [];
  const myLineIds = myUserLines.map((l) => l.id);

  const allDownstream = window.getAllSubordinates
    ? window.getAllSubordinates(user.id)
    : [];

  const myLMs = isGM
    ? allDownstream.filter((u) => u.role === "line_manager" || u.role === "lm")
    : allUsers.filter(
        (u) =>
          u.managerId === user.id && (u.role === "line_manager" || u.role === "lm"),
      );

  // GM: subtree lines only, never lines assigned to the GM record itself.
  const lines = isGM
    ? _dashSubtreeLines(user, allUsers, allLines)
    : allLines.filter(
        (l) =>
          myLineIds.includes(l.id) ||
          myLMs.some((lm) => lm.id === l.lineManagerId || (lm.lineIds && lm.lineIds.includes(l.id)))
      );

  const myDMs = allDownstream.filter(
    (u) => u.role === "district_manager" || u.role === "dm",
  );
  const myReps = allDownstream.filter(
    (u) => u.role === "medical_rep" || u.role === "rep",
  );

  const buLines = isGM ? lines : (myUserLines.length > 0 ? myUserLines : lines);
  const lineNames = buLines.map((l) => l.name).join(", ");
  const activeBuLine = _dashValidLineFilter(window.buActiveLineFilter || "all", lines);
  window.buActiveLineFilter = activeBuLine;

  const filteredLines =
    activeBuLine === "all" ? lines : lines.filter((l) => l.id === activeBuLine);

  const displayLMs = (activeBuLine === "all"
      ? myLMs
      : myLMs.filter((lm) => {
          const lmLineIds = _dashUserLineIds(lm);
          const managesLine = lines.some(
            (l) =>
              l.id === activeBuLine &&
              (l.lineManagerId === lm.id || lmLineIds.includes(activeBuLine)),
          );
          return lmLineIds.includes(activeBuLine) || managesLine;
        })).filter(_dashIsActiveUser);

  const displayDMs = (activeBuLine === "all"
      ? myDMs
      : myDMs.filter((dm) => _dashUserLineIds(dm).includes(activeBuLine))
    ).filter(_dashIsActiveUser);

  const displayReps = (activeBuLine === "all"
      ? myReps
      : myReps.filter((r) => _dashUserLineIds(r).includes(activeBuLine))
    ).filter(_dashIsActiveUser);

  return `
    <div class="flex-col">
      <div class="welcome-banner bu">
        <h2 class="welcome-title">${t.welcome_back}, ${isGM ? "General Manager" : "Business Unit Head"} ${window.escapeHtml(userName)}!</h2>
        <div class="welcome-subtitle">${window.escapeHtml(lineNames || (isGM ? "Hierarchy Oversight (View Only)" : "Business Unit Management"))}</div>
      </div>

      ${getActiveCycleCampaignBanner(user, lang)}

      ${
        lines.length > 1
          ? `
        <div class="dashboard-line-filter">
          <span class="line-filter-label"><svg class="header-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"/><circle cx="7" cy="7" r=".5" fill="currentColor"/></svg> Filter by Line:</span>
          <button type="button" class="line-filter-btn ${activeBuLine === "all" ? "active" : ""}" data-dash-action="switch-line-filter" data-line-scope="bu" data-line-id="all">
            All Lines (${lines.length})
          </button>
          ${lines
            .map(
              (l) => `
            <button type="button" class="line-filter-btn ${activeBuLine === l.id ? "active" : ""}" data-dash-action="switch-line-filter" data-line-scope="bu" data-line-id="${window.escapeHtml(l.id)}">
              ${window.escapeHtml(l.name)}
            </button>
          `,
            )
            .join("")}
        </div>
      `
          : ""
      }

      <div class="stat-grid">
        <div class="stat-card">
          <div class="stat-label">${t.total_lines}</div>
          <div class="stat-value primary counter" data-target="${filteredLines.length}">${filteredLines.length}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">${t.total_lms}</div>
          <div class="stat-value success counter" data-target="${displayLMs.length}">${displayLMs.length}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">${t.total_bu_dms}</div>
          <div class="stat-value warning counter" data-target="${displayDMs.length}">${displayDMs.length}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">${t.total_bu_reps}</div>
          <div class="stat-value purple counter" data-target="${displayReps.length}">${displayReps.length}</div>
        </div>
      </div>

      <div class="grid-2-col">
        <div class="dashboard-card">
          <h3 class="card-title">Product Lines & Assigned Leadership</h3>
          <div class="table-container">
            <table class="data-table bu-leadership-table">
              <thead>
                <tr>
                  <th>${t.line_name}</th>
                  <th>${t.assigned_lm}</th>
                  <th>Field Force</th>
                </tr>
              </thead>
              <tbody>
                ${
                  filteredLines.length > 0
                    ? filteredLines
                        .flatMap((line) => {
                          const assignedLM =
                            myLMs.find((u) => u.id === line.lineManagerId) ||
                            myLMs.find((lm) => lm.lineId === line.id) ||
                            null;

                          const otherLMs = myLMs.filter((lm) => {
                            if (assignedLM && lm.id === assignedLM.id) return false;
                            if (lm.lineId === line.id) return true;
                            const lmLineIds = lm.lineIds || [];
                            if (!lmLineIds.includes(line.id)) return false;
                            return allUsers.some(
                              (u) =>
                                u.managerId === lm.id &&
                                (u.role === "district_manager" || u.role === "dm") &&
                                _dashUserLineIds(u).includes(line.id),
                            );
                          });

                          const lineManagers = assignedLM ? [assignedLM, ...otherLMs] : (otherLMs.length > 0 ? otherLMs : [null]);

                          return lineManagers.map((lm) => {
                            let dmsCount = 0;
                            let repsCount = 0;

                            if (lm) {
                              const subtreeDmIds = new Set(myDMs.map((d) => d.id));
                              const subtreeRepIds = new Set(myReps.map((r) => r.id));
                              const lineDMs = allUsers.filter((u) => {
                                if (!subtreeDmIds.has(u.id) || !_dashIsActiveUser(u)) return false;
                                return u.managerId === lm.id && _dashUserLineIds(u).includes(line.id);
                              });
                              const lineDmIds = lineDMs.map((d) => d.id);
                              const lineReps = allUsers.filter((u) => {
                                if (!subtreeRepIds.has(u.id) || !_dashIsActiveUser(u)) return false;
                                return (u.managerId === lm.id || lineDmIds.includes(u.managerId) || lineDmIds.includes(u.dmId)) &&
                                  _dashUserLineIds(u).includes(line.id);
                              });
                              dmsCount = lineDMs.length;
                              repsCount = lineReps.length;
                            }

                            return `
                              <tr>
                                <td>
                                  <strong>${window.escapeHtml(line.name)}</strong>
                                  <div class="bu-line-subtext">${(line.products || []).length} Products Active</div>
                                </td>
                                <td>
                                  ${
                                    lm
                                      ? `
                                    <strong>${window.escapeHtml(lm.name)}</strong>
                                    ${lm.email ? `<div class="bu-line-subtext">${window.escapeHtml(lm.email)}</div>` : ""}
                                  `
                                      : `<em class="text-muted">Unassigned</em>`
                                  }
                                </td>
                                <td>
                                  <div class="field-force-badges">
                                    <span class="badge bg-primary-subtle text-primary badge-dm-count">${dmsCount} ${dmsCount === 1 ? "DM" : "DMs"}</span>
                                    <span class="badge bg-success-subtle text-success badge-rep-count">${repsCount} ${repsCount === 1 ? "Rep" : "Reps"}</span>
                                  </div>
                                </td>
                              </tr>
                            `;
                          });
                        })
                        .join("") +
                      (activeBuLine === "all"
                        ? (() => {
                            const unassignedLMs = myLMs.filter(_dashIsActiveUser).filter((lm) => {
                              const lmLineIds = _dashUserLineIds(lm);
                              const managesAnyLine = lines.some((l) => l.lineManagerId === lm.id || (l.id && lmLineIds.includes(l.id)));
                              return lmLineIds.length === 0 && !managesAnyLine;
                            });
                            return unassignedLMs.length > 0
                              ? unassignedLMs
                                  .map(
                                    (lm) => `
                                <tr class="bu-unassigned-row">
                                  <td>
                                    <em class="text-muted">Unassigned Line</em>
                                  </td>
                                  <td>
                                    <strong>${window.escapeHtml(lm.name)}</strong>
                                    ${lm.email ? `<div class="bu-line-subtext">${window.escapeHtml(lm.email)}</div>` : ""}
                                  </td>
                                  <td>
                                    <span class="badge bg-secondary-subtle text-secondary">No Line Assigned</span>
                                  </td>
                                </tr>
                              `,
                                  )
                                  .join("")
                              : "";
                          })()
                        : "")
                    : `<tr><td colspan="3" class="text-center text-muted py-3">No product lines recorded.</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="dashboard-card">
          <h3 class="card-title">${t.quick_actions}</h3>
          <div class="quick-actions-grid">
            <a href="reports.html" class="quick-action-link primary"><svg class="btn-svg-icon" viewBox="0 0 24 24"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg> ${isGM ? "Team Sales & Target" : "BU Sales & Target"}</a>
            <a href="visits.html" class="quick-action-link success"><svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg> Territory Visits</a>
            <a href="leaves.html" class="quick-action-link warning"><svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="9" y1="15" x2="15" y2="15"/></svg> ${isGM ? "Team Leaves" : "Approvals Inbox"}</a>
            <a href="calendar.html" class="quick-action-link neutral"><svg class="btn-svg-icon" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> Team Calendar</a>
          </div>
        </div>
      </div>

      ${(() => {
        const buUserLines = typeof window.getUserLines === "function" ? window.getUserLines(user.id) : [];
        const rawLines = isGM ? lines : buUserLines;
        const linesToShow = rawLines.filter((l) => activeBuLine === "all" || l.id === activeBuLine);
        if (linesToShow.length === 0) return "";
        const buNow = _dashNow();
        const allSales = getDashboardSalesData();
        const buAreas = (window.store && window.store.areas ? window.store.areas.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.areas) || [];
        const buAreaById = new Map(buAreas.filter((a) => a && a.id).map((a) => [a.id, a]));
        const buSubtreeIds = new Set(allDownstream.map((u) => u.id));

        return `
      <div class="dashboard-card line-trend-section">
        <div class="line-trend-section-header">
          <h3 class="card-title line-trend-section-title">
            <svg class="header-svg-icon" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg> Monthly Sales & Target Trend (Per Line)
          </h3>
          <small class="line-trend-section-subtitle">
            Actual vs Target comparison for each independent product line under your ${isGM ? "hierarchy" : "business unit"}
          </small>
        </div>
        <div class="line-trend-grid">
          ${linesToShow.map(line => {
            const lmSubRepIds = new Set((myReps || []).map(r => r.id));
            const lSales = allSales.filter(s => {
              if (s.lineId !== line.id || !_dashIsYtdMonth(s.month, buNow)) return false;
              if (s.repId) return lmSubRepIds.has(s.repId);
              const area = s.areaId ? buAreaById.get(s.areaId) : null;
              if (!area || area.repId) return false;
              const owners = [area.dmId, area.lmId, area.buId, area.managerId, area.districtManagerId].filter(Boolean);
              return owners.some((id) => id === user.id || buSubtreeIds.has(id)) || (!isGM && owners.length === 0);
            });
            const lActual = lSales.reduce((sum, s) => sum + (parseFloat(s.actual) || parseFloat(s.amount) || 0), 0);
            const lTarget = lSales.reduce((sum, s) => sum + (parseFloat(s.target) || 0), 0);

            return `
          <div class="line-trend-card">
            <div class="line-trend-card-header">
              <h4 class="line-trend-title">
                <svg class="header-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="1.85" fill="none"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg> ${window.escapeHtml(line.name)}
              </h4>
              <span class="line-trend-badge ${_dashAchBadgeClass(lActual, lTarget)}">
                Ach: ${_dashAchLabel(lActual, lTarget)} (${lActual.toLocaleString()} / ${lTarget.toLocaleString()} EGP)
              </span>
            </div>
            <div class="line-trend-canvas-wrap">
              <canvas id="dashLineTrend_${window.escapeHtml(line.id)}"></canvas>
            </div>
          </div>
          `;
          }).join("")}
        </div>
      </div>`;
      })()}
    </div>
  `;
}

/**
 * Generates dynamic recent system activities for the Admin dashboard from live store entities.
 * @param {string} lang - 'ar' or 'en'
 * @returns {Array<{text: string, type: string}>}
 */
function getSystemRecentActivities() {
  const activities = [];

  const allUsers = (window.store && window.store.users) ? window.store.users.getAll() : (window.MASTER_DATA?.users || []);
  const allAreas = (window.store && window.store.areas) ? window.store.areas.getAll() : (window.MASTER_DATA?.areas || []);
  const allLines = (window.store && window.store.productLines) ? window.store.productLines.getAll() : (window.MASTER_DATA?.productLines || []);
  const allDistributors = (window.store && window.store.distributors) ? window.store.distributors.getAll() : (window.MASTER_DATA?.distributors || []);
  const allSales = (window.store && window.store.distributorSales) ? window.store.distributorSales.getAll() : [];
  const allAnnouncements = (window.store && window.store.announcements) ? window.store.announcements.getAll() : (window.MASTER_DATA?.announcements || []);

  // 1. Cloud Sync / Database state
  const isCloudLive = typeof window.pushLocalToCloud === "function";
  if (isCloudLive) {
    activities.push({
      type: "primary",
      text: "Live Cloud Synchronization (Cloud Live) active and connected to PostgreSQL."
    });
  } else {
    activities.push({
      type: "primary",
      text: "System operating in reliable local storage mode."
    });
  }

  // 2. Distributor Sales or Configuration
  if (allSales.length > 0) {
    activities.push({
      type: "success",
      text: `Distributor Sales: ${allSales.length} distributor sales records registered in system.`
    });
  } else if (allDistributors.length > 0) {
    const configuredCount = allDistributors.filter(d => d.columnMap && d.columnMap.product && d.columnMap.value).length;
    activities.push({
      type: "success",
      text: `Distributors: ${allDistributors.length} distributors registered (${configuredCount} configured for mapping).`
    });
  }

  // 3. Product Lines
  if (allLines.length > 0) {
    const firstLine = allLines[0];
    const prodCount = Array.isArray(firstLine.products) ? firstLine.products.length : 0;
    activities.push({
      type: "success",
      text: `Product Line "${firstLine.name}": Verified with ${prodCount} pharmaceutical products.`
    });
  }

  // 4. Territory Coverage
  if (allAreas.length > 0) {
    const sampleArea = allAreas.find(a => a.assignedRepId || a.assignedRep || a.repId) || allAreas[0];
    const resolvedRepId = sampleArea.assignedRepId || sampleArea.repId;
    const resolvedRepObj = resolvedRepId ? allUsers.find((u) => u && u.id === resolvedRepId) : null;
    const repName = (resolvedRepObj && (resolvedRepObj.name || resolvedRepObj.username)) || sampleArea.repName || sampleArea.assignedRepName || sampleArea.assignedRep || resolvedRepId || "Rep";
    activities.push({
      type: "warning",
      text: `Territory Coverage: Area "${sampleArea.name} (${sampleArea.code || ''})" assigned to (${repName}).`
    });
  }

  // 5. Staff & Users
  if (allUsers.length > 0) {
    const activeUsers = allUsers.filter(_dashIsActiveUser);
    const reps = activeUsers.filter(u => (window.normalizeRole ? window.normalizeRole(u.role) === "medical_rep" : (u.role === "rep" || u.role === "medical_rep"))).length;
    const managers = activeUsers.filter(u => {
      const nr = window.normalizeRole ? window.normalizeRole(u.role) : String(u.role || "").toLowerCase();
      return ["district_manager", "dm", "line_manager", "lm", "business_unit", "bu", "general_manager", "gm", "product_manager", "pm", "manager"].includes(nr);
    }).length;
    activities.push({
      type: "primary",
      text: `Staff Directory: Total ${activeUsers.length} active users (${reps} reps, ${managers} managers).`
    });
  }

  // 6. Recent Announcements
  if (allAnnouncements.length > 0) {
    const latest = allAnnouncements[0];
    activities.push({
      type: "primary",
      text: `Announcement: "${latest.title || 'Notice'}" published to team.`
    });
  }

  // Fallback if empty
  if (activities.length === 0) {
    activities.push({
      type: "primary",
      text: "System operating normally."
    });
  }

  return activities.slice(0, 5);
}

/**
 * Renders the Admin Dashboard.
 */
function renderAdminDashboard(userName, user) {
  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const t = dashboardTranslations[lang] || dashboardTranslations.en;
  const usersCount = getDashboardUsers().filter(_dashIsActiveUser).length;
  const areasCount = (window.store && window.store.areas)
    ? window.store.areas.getAll().length
    : (window.MASTER_DATA?.areas?.length || 0);
  const linesCount = (window.store && window.store.productLines)
    ? window.store.productLines.getAll().length
    : (window.MASTER_DATA?.productLines?.length || 0);

  // Single Source of Truth for sales records
  const allSales = getDashboardSalesData();

  const _adminNow = _dashNow();
  const _adminTodayStr = _dashTodayStr(_adminNow);
  const currentYearMonth = _adminTodayStr.slice(0, 7);
  const currentMonthSales = allSales.filter(
    (s) => s.month === currentYearMonth,
  );
  const effectiveAdminSales = currentMonthSales;
  const totalAdminSales = effectiveAdminSales.reduce(
    (sum, s) => sum + (parseFloat(s.actual) || parseFloat(s.amount) || 0),
    0,
  );
  const adminMonthName = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][_adminNow.getMonth()];
  const displayAdminSales = totalAdminSales >= 1000000
    ? (Math.round((totalAdminSales / 1000000) * 10) / 10) + "M EGP"
    : totalAdminSales >= 1000
      ? (Math.round((totalAdminSales / 1000) * 10) / 10) + "K EGP"
      : Math.round(totalAdminSales).toLocaleString() + " EGP";

  const recentActivities = getSystemRecentActivities(lang);
  const activitiesListHtml = recentActivities
    .map(
      (act) => `<li class="activity-item ${act.type}">${window.escapeHtml(act.text)}</li>`
    )
    .join("");

  return `
    <div class="flex-col">
      <div class="welcome-banner admin">
        <h2 class="welcome-title">${t.welcome_back}, ${window.escapeHtml(userName)}!</h2>
        <div class="welcome-subtitle">All Product Lines & Operations</div>
      </div>

      <div class="stat-grid">
        <div class="stat-card">
          <div class="stat-label">${t.total_users}</div>
          <div class="stat-value primary counter" data-target="${usersCount}">${usersCount}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">${t.total_areas}</div>
          <div class="stat-value success counter" data-target="${areasCount}">${areasCount}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">${t.product_lines}</div>
          <div class="stat-value warning counter" data-target="${linesCount}">${linesCount}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">${t.monthly_sales} (${adminMonthName})</div>
          <div class="stat-value purple">${displayAdminSales}</div>
        </div>
      </div>

      <div class="grid-2-col">
        <div class="dashboard-card">
          <h3 class="card-title">${t.quick_links}</h3>
          <div class="quick-actions-grid">
            <a href="users.html" class="quick-action-link primary"><svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg> ${t.manage_users}</a>
            <a href="reports.html" class="quick-action-link success"><svg class="btn-svg-icon" viewBox="0 0 24 24"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg> ${t.upload_sales}</a>
            <a href="products.html" class="quick-action-link warning"><svg class="btn-svg-icon" viewBox="0 0 24 24"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg> ${t.manage_products}</a>
            <a href="areas.html" class="quick-action-link danger"><svg class="btn-svg-icon" viewBox="0 0 24 24"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg> ${t.manage_areas}</a>
          </div>
        </div>

        <div class="dashboard-card">
          <h3 class="card-title">${t.recent_activity}</h3>
          <ul class="activity-list">
            ${activitiesListHtml}
          </ul>
        </div>
      </div>

      ${renderDashboardChartsMarkup(lang)}
    </div>
  `;
}

/**
 * Renders the HR Manager Dashboard.
 */
function renderHRDashboard(userName) {
  const lang = (window.getCurrentLang && window.getCurrentLang()) || "en";
  const t = dashboardTranslations[lang] || dashboardTranslations.en;

  const allUsers = getDashboardUsers();
  const allLeaves = getDashboardLeaves();
  const allAnnouncements = getDashboardAnnouncements();

  const activeEmployees = allUsers.filter(_dashIsActiveUser);
  const totalEmployees = activeEmployees.length;
  const pendingLeavesCount = allLeaves.filter((l) => {
    const st = String((l && l.status) || "").toLowerCase().trim();
    if (st !== "pending" && st !== "pending_approval") return false;
    const app = (l && l.approvals) || {};
    if (!app.hr || app.hr.status !== "pending") return false;
    const dmDone = !app.dm || app.dm.status === "approved" || app.dm.status === "skipped";
    const lmDone = !app.lm || app.lm.status === "approved" || app.lm.status === "skipped";
    const buDone = !app.bu || app.bu.status === "approved" || app.bu.status === "skipped";
    const gmDone = !app.gm || app.gm.status === "approved" || app.gm.status === "skipped";
    const adminDone = !app.admin || app.admin.status === "approved" || app.admin.status === "skipped";
    return dmDone && lmDone && buDone && gmDone && adminDone;
  }).length;
  const announcementsCount = allAnnouncements.filter((a) => a && a.published === true).length;
  const departments = new Set(
    activeEmployees.map((u) => u && u.department).filter(Boolean),
  );
  const departmentsCount = departments.size;

  return `
    <div class="flex-col">
      <div class="welcome-banner hr">
        <h2 class="welcome-title">${t.welcome_back}, HR Manager ${window.escapeHtml(userName)}!</h2>
        <div class="welcome-subtitle">Human Resources & People Operations</div>
      </div>
      <div class="stat-grid">
        <div class="stat-card"><div class="stat-label">${t.total_employees}</div><div class="stat-value primary counter" data-target="${totalEmployees}">${totalEmployees}</div></div>
        <a href="leaves.html#managerSection" class="stat-card stat-card-link-card"><div class="stat-label">${t.pending_leaves}</div><div class="stat-value danger counter" data-target="${pendingLeavesCount}">${pendingLeavesCount}</div></a>
        <a href="announcements.html" class="stat-card stat-card-link-card"><div class="stat-label">${t.published_announcements}</div><div class="stat-value success counter" data-target="${announcementsCount}">${announcementsCount}</div></a>
        <div class="stat-card"><div class="stat-label">${t.departments}</div><div class="stat-value purple counter" data-target="${departmentsCount}">${departmentsCount}</div></div>
      </div>
    </div>
  `;
}

let targetVisitToCompleteId = null;
let isCurrentActionJoinDouble = false;

