const { query } = require('../config/db');
const { normalizeRole } = require('../middleware/auth');

function haversineMeters(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a))));
}

async function getCompanyPolicies() {
  let cs = {};
  try {
    const r = await query(`SELECT payload->'companySettings' AS cs FROM app_state WHERE key = 'master_data' LIMIT 1`);
    if (r.rows[0]?.cs && typeof r.rows[0].cs === 'object') {
      cs = r.rows[0].cs;
    }
  } catch (e) {}

  if (!cs || Object.keys(cs).length === 0) {
    try {
      const r2 = await query(`SELECT settings FROM company_settings WHERE id = 'default' LIMIT 1`);
      if (r2.rows[0]?.settings && typeof r2.rows[0].settings === 'object') {
        cs = r2.rows[0].settings;
      }
    } catch (e) {}
  }

  const backlogRaw = cs.visitBacklogLimitDays !== undefined ? cs.visitBacklogLimitDays : cs.pastVisitGraceDays;
  const expiryRaw = cs.plannedVisitExpiryDays !== undefined ? cs.plannedVisitExpiryDays : cs.plannedExpiryDays;
  const dailyRaw = cs.defaultDailyVisitsTarget !== undefined ? cs.defaultDailyVisitsTarget : cs.dailyTarget;

  return {
    requireGpsValidation: cs.requireGpsValidation !== false,
    gpsMaxDistanceMeters: Number(cs.gpsMaxDistanceMeters) > 0 ? Number(cs.gpsMaxDistanceMeters) : 200,
    pastVisitGraceDays: (backlogRaw !== undefined && Number.isFinite(Number(backlogRaw))) ? Math.max(0, Number(backlogRaw)) : 2,
    plannedExpiryDays: (expiryRaw !== undefined && Number.isFinite(Number(expiryRaw))) ? Math.max(1, Number(expiryRaw)) : 7,
    dailyTarget: (dailyRaw !== undefined && Number(dailyRaw) > 0) ? Number(dailyRaw) : 8,
    minPmVisitsPerDay: Number(cs.minPmVisitsPerDay) >= 0 ? Number(cs.minPmVisitsPerDay) : 4,
    allowLeaveRollover: cs.allowLeaveRollover !== false,
    leaveRolloverMaxDays: Number.isFinite(Number(cs.leaveRolloverMaxDays)) ? Number(cs.leaveRolloverMaxDays) : 5,
    leaveRolloverGraceMonths: Number(cs.leaveRolloverGraceMonths) || 3,
    secondaryWeekendDay: cs.secondaryWeekendDay || (cs.isThursdayWeekend ? 'thursday' : 'none'),
    secondaryWeekendMode: cs.secondaryWeekendMode || 'full_day',
    approvalWorkflows: (cs.approvalWorkflows && typeof cs.approvalWorkflows === 'object') ? cs.approvalWorkflows : {}
  };
}

/**
 * Validates visit date grace period and computes authoritative server-side GPS distance/status.
 */
function validateVisitAgainstPolicies(visit, userRole, policies) {
  const status = String(visit.status || 'planned').toLowerCase();
  const isCompleted = status === 'completed';

  const normRole = normalizeRole(userRole);
  // 1. Past Visit Logging Limit (Grace Period) for completed visits
  if (isCompleted && normRole !== 'admin' && visit.date) {
    const visitMs = Date.parse(String(visit.date).slice(0, 10) + 'T00:00:00Z');
    const now = new Date();
    const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    if (Number.isFinite(visitMs)) {
      const diffDays = Math.floor((todayMs - visitMs) / (1000 * 60 * 60 * 24));
      if (diffDays > policies.pastVisitGraceDays) {
        return {
          ok: false,
          statusCode: 422,
          error: `Policy Violation: Cannot log completed visit older than ${policies.pastVisitGraceDays} day(s) (Grace Period exceeded).`
        };
      }
      if (diffDays < -1) {
        return {
          ok: false,
          statusCode: 422,
          error: 'Policy Violation: Cannot log a completed visit on a future date.'
        };
      }
    }
  }

  // 2. Authoritative Server-Side GPS Geofence Verification
  let gpsStatus = visit.gpsStatus || 'unverified';
  let distanceMeters = visit.distanceMeters ?? null;

  const dLat = visit.deviceLat != null ? Number(visit.deviceLat) : null;
  const dLng = visit.deviceLng != null ? Number(visit.deviceLng) : null;
  const tLat = visit.targetLat != null ? Number(visit.targetLat) : null;
  const tLng = visit.targetLng != null ? Number(visit.targetLng) : null;

  if (Number.isFinite(dLat) && Number.isFinite(dLng) && Number.isFinite(tLat) && Number.isFinite(tLng)) {
    distanceMeters = haversineMeters(dLat, dLng, tLat, tLng);
    gpsStatus = distanceMeters <= policies.gpsMaxDistanceMeters ? 'verified' : 'out_of_range';
  } else if (isCompleted && policies.requireGpsValidation) {
    gpsStatus = 'unverified';
  }

  return { ok: true, gpsStatus, distanceMeters };
}

/**
 * Resolves initial workflow status & approvals map dynamically from companySettings.approvalWorkflows.
 */
function resolveInitialWorkflowState(moduleKey, requesterRole, amountOrCost, policies) {
  const wfRoot = policies.approvalWorkflows || {};
  const cfg = wfRoot[moduleKey] || {};
  const smartSkip = cfg.smartSkip !== false;
  const role = normalizeRole(requesterRole || 'medical_rep');
  const amount = Number(amountOrCost || 0);

  // Build ordered role chain
  let chain = [];
  if (moduleKey === 'leaves') {
    if (cfg.requireDM !== false) chain.push('dm');
    if (cfg.requireLM !== false) chain.push('lm');
    if (cfg.requireBU) chain.push('bu');
    chain.push('hr');
  } else if (moduleKey === 'expenses') {
    if (cfg.requireDM !== false) chain.push('dm');
    if (cfg.requireLM !== false) chain.push('lm');
    const buThreshold = Number(cfg.buThreshold || 0);
    if (cfg.requireBU || (cfg.buThresholdEnabled && amount > buThreshold)) chain.push('bu');
    chain.push('hr');
  } else if (moduleKey === 'marketingServices') {
    if (cfg.requirePM !== false) chain.push('pm');
    if (cfg.requireDM) chain.push('dm');
    if (cfg.requireLM !== false) chain.push('lm');
    const buThreshold = Number(cfg.buThreshold || 0);
    if (cfg.buRule === 'always' || !cfg.buRule || (cfg.buRule === 'threshold' && amount > buThreshold)) {
      chain.push('bu');
    }
  } else {
    // commercialServices (default)
    if (cfg.requireDM !== false) chain.push('dm');
    if (cfg.requireLM !== false) chain.push('lm');
    const buThreshold = Number(cfg.buThreshold || 0);
    if (cfg.buRule === 'always' || !cfg.buRule || (cfg.buRule === 'threshold' && amount > buThreshold)) {
      chain.push('bu');
    }
  }

  // Apply Smart Skip based on requesterRole
  if (smartSkip) {
    if (role === 'district_manager') chain = chain.filter((s) => s !== 'dm');
    else if (role === 'line_manager') chain = chain.filter((s) => s !== 'dm' && s !== 'lm');
    else if (role === 'product_manager') chain = chain.filter((s) => s !== 'pm' && s !== 'dm' && s !== 'lm');
    else if (role === 'business_unit') chain = chain.filter((s) => s !== 'dm' && s !== 'lm' && s !== 'bu' && s !== 'pm');
    else if (role === 'hr') chain = chain.filter((s) => s !== 'dm' && s !== 'lm');
    else if (role === 'admin') chain = moduleKey === 'leaves' ? ['hr'] : (moduleKey === 'expenses' ? ['hr'] : []);
  }

  const approvals = {};
  for (const step of chain) approvals[step] = { status: 'pending' };

  const firstStep = chain[0];
  const initialStatus = firstStep ? `pending_${firstStep}` : 'approved';

  return { chain, approvals, initialStatus };
}

module.exports = {
  haversineMeters,
  getCompanyPolicies,
  validateVisitAgainstPolicies,
  resolveInitialWorkflowState
};
