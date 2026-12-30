const { query } = require('../config/db');
const { normalizeRole } = require('../middleware/auth');
const { isApprovalChainStrict } = require('./featureFlags');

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

function toFiniteCoord(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

// A coordinate pair is usable only inside Earth's ranges and not Null Island (0,0),
// which is what a broken fix reports, never a clinic in Egypt.
function validCoordPair(lat, lng) {
  return lat !== null && lng !== null &&
    Math.abs(lat) <= 90 && Math.abs(lng) <= 180 &&
    !(lat === 0 && lng === 0);
}

function isPharmacyVisit(visit) {
  const v = visit || {};
  return String(v.targetType || '').toLowerCase() === 'pharmacy' ||
    String(v.period || '').toLowerCase() === 'pharmacy' ||
    Boolean(v.doctorId && String(v.doctorId).startsWith('pharm'));
}

// Visit dates are Egypt business days, whatever timezone the server runs in.
function cairoTodayStr(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(now);
}

/**
 * A target the caller looked up and could not find is not the same as a target with
 * no coordinates on file: the first cannot be verified at all, the second is the
 * rep's bad luck. Callers that looked the target up pass { resolved, lat, lng };
 * callers that did not look pass null, and keep their previous behaviour.
 */
function readTargetPoint(targetPoint) {
  if (!targetPoint || typeof targetPoint !== 'object') {
    return { checked: false, resolved: null, lat: null, lng: null };
  }
  const checked = Object.prototype.hasOwnProperty.call(targetPoint, 'resolved');
  return {
    checked,
    resolved: checked ? Boolean(targetPoint.resolved) : null,
    lat: toFiniteCoord(targetPoint.lat),
    lng: toFiniteCoord(targetPoint.lng)
  };
}

function resolveVisitGps({ visit = {}, targetPoint = null, policies = {} } = {}) {
  let deviceLat = toFiniteCoord(visit.deviceLat);
  let deviceLng = toFiniteCoord(visit.deviceLng);
  if (!validCoordPair(deviceLat, deviceLng)) { deviceLat = null; deviceLng = null; }
  const target = readTargetPoint(targetPoint);
  let targetLat = target.lat;
  let targetLng = target.lng;
  if (!validCoordPair(targetLat, targetLng)) { targetLat = null; targetLng = null; }
  const maxDist = Number(policies.gpsMaxDistanceMeters) > 0 ? Number(policies.gpsMaxDistanceMeters) : 200;

  if (deviceLat !== null && deviceLng !== null && targetLat !== null && targetLng !== null) {
    const distanceMeters = haversineMeters(deviceLat, deviceLng, targetLat, targetLng);
    const gpsStatus = distanceMeters <= maxDist ? 'in_range' : 'out_of_range';
    return { gpsStatus, distanceMeters, deviceLat, deviceLng, targetLat, targetLng };
  }

  // The device sent a fix and the target the visit names is not on the server. The rep
  // really was there - a device holding an older copy of the directory names a doctor
  // that was deleted or has not synced yet - so the visit is accepted and flagged for
  // review instead of refused. The evidence is the rep's, not the record's.
  if (deviceLat !== null && deviceLng !== null && target.checked && !target.resolved) {
    return {
      gpsStatus: 'target_unresolved',
      distanceMeters: null,
      deviceLat,
      deviceLng,
      targetLat,
      targetLng
    };
  }

  // The device sent a fix but the account has no coordinates to compare it with. That is
  // not a missing device fix: the rep did their part, so the visit is accepted and marked
  // no_target_coords, which is what the client and the GPS report already call it.
  if (deviceLat !== null && deviceLng !== null) {
    return {
      gpsStatus: 'no_target_coords',
      distanceMeters: null,
      deviceLat,
      deviceLng,
      targetLat,
      targetLng
    };
  }

  return {
    gpsStatus: 'unverified',
    distanceMeters: null,
    deviceLat,
    deviceLng,
    targetLat,
    targetLng
  };
}

/**
 * Validates visit date grace period and computes authoritative server-side GPS distance/status.
 */
function validateVisitAgainstPolicies(visit, userRole, policies, targetPoint = null) {
  const status = String(visit.status || 'planned').toLowerCase();
  const isCompleted = status === 'completed';

  const normRole = normalizeRole(userRole);
  // 1. Past Visit Logging Limit (Grace Period) for completed visits, on Egypt dates.
  // A completed visit tomorrow is refused for every role, admin included.
  if (isCompleted && visit.date) {
    const visitDay = String(visit.date).slice(0, 10);
    const visitMs = Date.parse(visitDay + 'T00:00:00Z');
    const todayMs = Date.parse(cairoTodayStr() + 'T00:00:00Z');
    if (Number.isFinite(visitMs) && Number.isFinite(todayMs)) {
      const diffDays = Math.floor((todayMs - visitMs) / (1000 * 60 * 60 * 24));
      if (diffDays < 0) {
        return {
          ok: false,
          statusCode: 422,
          error: 'Policy Violation: Cannot log a completed visit on a future date.'
        };
      }
      if (normRole !== 'admin' && diffDays > policies.pastVisitGraceDays) {
        return {
          ok: false,
          statusCode: 422,
          error: `Policy Violation: Cannot log completed visit older than ${policies.pastVisitGraceDays} day(s) (Grace Period exceeded).`
        };
      }
    }
  }

  // 2. Authoritative Server-Side GPS Geofence Verification (ignores client gpsStatus & target coords)
  const gps = resolveVisitGps({ visit, targetPoint, policies });
  const target = readTargetPoint(targetPoint);

  // An unresolved target is not a refusal on its own: the gate judges the rep's evidence.
  // It is refused only when there is no device fix at all, which the check below does.

  // 3. requireGpsValidation is a company policy, so the API enforces it; the client cannot be the boundary.
  // Only a visit with no device fix is refused: an account without coordinates is not the
  // rep's fault and comes back as no_target_coords, which this test deliberately lets through.
  // Pharmacies are exempt from device coordinates, as the client already promises.
  if (isCompleted && isPharmacyVisit(visit)) {
    return { ok: true, ...gps, gpsStatus: gps.gpsStatus === 'unverified' ? 'none' : gps.gpsStatus };
  }
  // GPS permission denied is accepted and kept as the audit flag the UI shows
  // ("GPS Disabled by Rep"), instead of refusing a visit the rep really made.
  if (isCompleted && String(visit.gpsStatus || '').toLowerCase() === 'permission_denied' && gps.gpsStatus === 'unverified') {
    return { ok: true, ...gps, gpsStatus: 'permission_denied', gpsAuditFlag: 'permission_denied' };
  }
  if (isCompleted && policies.requireGpsValidation && gps.gpsStatus === 'unverified') {
    return {
      ok: false,
      statusCode: 422,
      error: 'Policy Violation: GPS validation is required for completed visits, and this visit carries no device coordinates.'
    };
  }
  return { ok: true, ...gps };
}

/**
 * Resolves initial workflow status & approvals map dynamically from companySettings.approvalWorkflows.
 */
function resolveInitialWorkflowState(moduleKey, requesterRole, amountOrCost, policies) {
  const wfRoot = (policies && policies.approvalWorkflows) || {};
  const cfg = wfRoot[moduleKey]
    || (moduleKey === 'services' ? (wfRoot.commercialServices || {}) : null)
    || (['gpsRequests', 'accountLocationRequests', 'rescheduleRequests'].includes(moduleKey) ? (wfRoot.relocation || {}) : {});
  const smartSkip = (cfg.smartSkip !== undefined ? cfg.smartSkip : cfg.autoSkipSubmitterRole) !== false;
  const needDm = cfg.requireDM !== undefined ? cfg.requireDM : cfg.requireDm;
  const needLm = cfg.requireLM !== undefined ? cfg.requireLM : cfg.requireLm;
  const needBu = cfg.requireBU !== undefined ? cfg.requireBU : cfg.requireBu;
  const needPm = cfg.requirePM !== undefined ? cfg.requirePM : cfg.requirePm;
  const needHr = cfg.requireHR !== undefined ? cfg.requireHR : cfg.requireHr;
  const buRule = cfg.buRule !== undefined ? cfg.buRule : cfg.buThresholdMode;
  const buThresholdRaw = cfg.buThreshold !== undefined ? cfg.buThreshold : cfg.buThresholdAmount;
  const buThresholdEnabled = cfg.buThresholdEnabled !== undefined ? cfg.buThresholdEnabled : cfg.requireBuThreshold;
  const role = normalizeRole(requesterRole || 'medical_rep');
  const amount = Number(amountOrCost || 0);

  // Build ordered role chain
  let chain = [];
  if (moduleKey === 'leaves') {
    if (needDm !== false) chain.push('dm');
    if (needLm !== false) chain.push('lm');
    if (needBu === true) chain.push('bu');
    if (needHr !== false) chain.push('hr');
  } else if (moduleKey === 'expenses') {
    if (needDm !== false) chain.push('dm');
    if (needLm !== false) chain.push('lm');
    const buThreshold = Number(buThresholdRaw || 0);
    if (needBu === true || (buThresholdEnabled && amount >= buThreshold)) chain.push('bu');
    if (needHr !== false) chain.push('hr');
  } else if (moduleKey === 'marketingServices') {
    if (needPm !== false) chain.push('pm');
    if (needDm === true) chain.push('dm');
    if (needLm === true) chain.push('lm');
    const buThreshold = Number(buThresholdRaw !== undefined ? buThresholdRaw : 10000);
    if (needBu !== false && (buRule === 'all' || buRule === 'always' || !buRule || (buRule === 'threshold' && amount >= buThreshold))) {
      chain.push('bu');
    }
  } else if (['gpsRequests', 'accountLocationRequests', 'rescheduleRequests'].includes(moduleKey)) {
    // Admin-configurable in Settings (approvalWorkflows.relocation or the
    // module's own key); DM by default, LM/BU only when switched on.
    if (needDm !== false) chain.push('dm');
    if (needLm === true) chain.push('lm');
    if (needBu === true) chain.push('bu');
    if (needHr === true) chain.push('hr');
  } else {
    // commercialServices (default)
    if (needDm !== false) chain.push('dm');
    if (needLm !== false) chain.push('lm');
    const buThreshold = Number(buThresholdRaw !== undefined ? buThresholdRaw : 5000);
    if (needBu !== false && (buRule === 'all' || buRule === 'always' || !buRule || (buRule === 'threshold' && amount >= buThreshold))) {
      chain.push('bu');
    }
  }

  // Apply Smart Skip based on requesterRole
  if (smartSkip) {
    if (role === 'district_manager') chain = chain.filter((s) => s !== 'dm');
    else if (role === 'line_manager') chain = chain.filter((s) => s !== 'dm' && s !== 'lm');
    else if (role === 'product_manager') chain = chain.filter((s) => s !== 'pm' && s !== 'dm' && s !== 'lm');
    else if (role === 'business_unit') chain = chain.filter((s) => s !== 'dm' && s !== 'lm' && s !== 'bu' && s !== 'pm');
    else if (role === 'hr') chain = chain.filter((s) => s !== 'dm' && s !== 'lm' && s !== 'hr');
    else if (role === 'admin') chain = moduleKey === 'leaves' ? ['hr'] : (moduleKey === 'expenses' ? ['hr'] : []);
  }

  const approvals = {};
  for (const step of chain) approvals[step] = { status: 'pending' };

  const firstStep = chain[0];

  // H, behind APPROVAL_CHAIN_STRICT: a request with no approver is not an approved
  // request. It parks on the admin rather than being born decided. With the flag off the
  // 6ca413f rule stands, where an empty chain approves itself at creation.
  // Marco's rule for relocation/GPS/reschedule: an empty chain (all steps off, or
  // smart-skip removed the manager's own step) parks on the admin, never auto-approves.
  const isRelocationModule = ['gpsRequests', 'accountLocationRequests', 'rescheduleRequests'].includes(moduleKey);
  if (!firstStep && (isApprovalChainStrict() || isRelocationModule)) {
    return { chain: [], approvals: {}, initialStatus: 'pending_admin', adminFallback: true };
  }

  const initialStatus = firstStep ? `pending_${firstStep}` : 'approved';

  return { chain, approvals, initialStatus };
}

/**
 * Plan approval chain from admin Settings (approvalWorkflows.plans): DM by
 * default, LM/BU opt-in. Smart-skip removes the plan owner's own step; if that
 * empties the chain (or every step is off) the plan waits on the admin instead
 * of being auto-approved. Admin's own plans are the exception: the admin is
 * the fallback approver.
 */
function resolvePlanApprovalState(ownerRole, policies, actorRole) {
  const cfg = ((policies && policies.approvalWorkflows) || {}).plans || {};
  const need = (long, short) => (cfg[long] !== undefined ? cfg[long] : cfg[short]);
  let chain = [];
  if (need('requireDM', 'requireDm') !== false) chain.push('dm');
  if (need('requireLM', 'requireLm') === true) chain.push('lm');
  if (need('requireBU', 'requireBu') === true) chain.push('bu');
  const role = normalizeRole(ownerRole || 'medical_rep');
  if (role === 'admin' || normalizeRole(actorRole || '') === 'admin') return { chain: [], status: 'planned', planStage: null };
  if (role === 'district_manager') chain = chain.filter((s) => s !== 'dm');
  else if (role === 'line_manager') chain = chain.filter((s) => s !== 'dm' && s !== 'lm');
  else if (role === 'business_unit') chain = [];
  if (chain.length === 0) return { chain: [], status: 'pending_approval', planStage: 'admin', adminFallback: true };
  return { chain, status: 'pending_approval', planStage: chain[0] };
}

/**
 * Which chain a stored request is on (G).
 *
 * Rows written before the chain was stored carry their history in their approvals map,
 * and the two shapes mean different things:
 *   - status "pending" with an empty approvals map was created when nobody had to approve
 *     it: it is admin-only, and an admin decides it. It must not silently acquire a chain
 *     that did not exist when it was raised.
 *   - a row with no approvals key at all never recorded a chain, so its chain is derived
 *     from the settings in force now, which is what the client has always shown for it.
 *   - anything else keeps the approvals it stored, in the order it stored them.
 */
function resolveStoredChain(moduleKey, storedItem, policies) {
  const item = storedItem && typeof storedItem === 'object' ? storedItem : {};
  const status = String(item.status || '').trim().toLowerCase();
  const hasApprovals = Object.prototype.hasOwnProperty.call(item, 'approvals');
  const approvals = item.approvals;

  if (hasApprovals && approvals && typeof approvals === 'object' && Object.keys(approvals).length === 0 && status === 'pending') {
    return { source: 'admin_only', chain: [], initialStatus: 'pending_admin', adminFallback: true };
  }

  if (!hasApprovals) {
    const derived = resolveInitialWorkflowState(moduleKey, item.requesterRole || item.role, item.amount || item.cost, policies);
    return { source: 'derived', chain: derived.chain, initialStatus: derived.initialStatus, adminFallback: Boolean(derived.adminFallback) };
  }

  const baseOrder = moduleKey === 'marketingServices'
    ? ['pm', 'dm', 'lm', 'bu', 'hr']
    : ['dm', 'lm', 'bu', 'pm', 'hr'];
  const order = baseOrder.filter((step) => approvals && Object.prototype.hasOwnProperty.call(approvals, step));
  return { source: 'explicit', chain: order, initialStatus: order.length ? `pending_${order[0]}` : 'pending_admin' };
}

/**
 * H's other half: an approval chain with every step switched off cannot be saved, because
 * a request raised under it would have nobody to approve it. Returns an error message, or
 * null when the configuration is usable.
 */
const MODULE_CHAIN_STEPS = {
  expenses: ['DM', 'LM', 'BU', 'HR'],
  commercialServices: ['DM', 'LM', 'BU'],
  marketingServices: ['PM', 'DM', 'LM', 'BU'],
  leaves: ['DM', 'LM', 'BU', 'HR']
};

function validateApprovalChainConfig(moduleKey, cfg) {
  const c = cfg && typeof cfg === 'object' ? cfg : {};
  const need = (long, short) => (c[long] !== undefined ? c[long] : c[short]);
  const needDm = need('requireDM', 'requireDm');
  const needLm = need('requireLM', 'requireLm');
  const needBu = need('requireBU', 'requireBu');
  const needPm = need('requirePM', 'requirePm');
  const needHr = need('requireHR', 'requireHr');
  const buThresholdEnabled = c.buThresholdEnabled !== undefined ? c.buThresholdEnabled : c.requireBuThreshold;
  const buRule = c.buRule !== undefined ? c.buRule : c.buThresholdMode;
  const buThresholdNum = Number(c.buThreshold !== undefined ? c.buThreshold : c.buThresholdAmount);

  let activeSteps;
  let unconditionalSteps;
  if (moduleKey === 'expenses') {
    activeSteps = [];
    unconditionalSteps = [];
    if (needDm !== false) { activeSteps.push('DM'); unconditionalSteps.push('DM'); }
    if (needLm !== false) { activeSteps.push('LM'); unconditionalSteps.push('LM'); }
    if (needBu === true) { activeSteps.push('BU'); unconditionalSteps.push('BU'); }
    else if (buThresholdEnabled) { activeSteps.push('BU'); }
    if (needHr !== false) { activeSteps.push('HR'); unconditionalSteps.push('HR'); }
  } else if (moduleKey === 'leaves') {
    activeSteps = [];
    if (needDm !== false) activeSteps.push('DM');
    if (needLm !== false) activeSteps.push('LM');
    if (needBu === true) activeSteps.push('BU');
    if (needHr !== false) activeSteps.push('HR');
    unconditionalSteps = activeSteps;
  } else if (moduleKey === 'marketingServices') {
    activeSteps = [];
    unconditionalSteps = [];
    if (needPm !== false) { activeSteps.push('PM'); unconditionalSteps.push('PM'); }
    if (needDm === true) { activeSteps.push('DM'); unconditionalSteps.push('DM'); }
    if (needLm === true) { activeSteps.push('LM'); unconditionalSteps.push('LM'); }
    if (needBu !== false) {
      activeSteps.push('BU');
      if (buRule !== 'threshold' || !(buThresholdNum > 0)) unconditionalSteps.push('BU');
    }
  } else if (moduleKey === 'commercialServices') {
    activeSteps = [];
    unconditionalSteps = [];
    if (needDm !== false) { activeSteps.push('DM'); unconditionalSteps.push('DM'); }
    if (needLm !== false) { activeSteps.push('LM'); unconditionalSteps.push('LM'); }
    if (needBu !== false) {
      activeSteps.push('BU');
      if (buRule !== 'threshold' || !(buThresholdNum > 0)) unconditionalSteps.push('BU');
    }
  } else {
    const moduleSteps = MODULE_CHAIN_STEPS[moduleKey] || ['DM', 'LM', 'BU', 'PM', 'HR'];
    activeSteps = moduleSteps.filter((step) => need(`require${step}`, `require${step.charAt(0)}${step.slice(1).toLowerCase()}`) !== false);
    unconditionalSteps = activeSteps;
  }

  if (activeSteps.length === 0) {
    return `${moduleKey}: at least one approval step must stay switched on. A chain with no approver would leave every request waiting on an admin.`;
  }
  if (unconditionalSteps.length === 0) {
    return `${moduleKey}: at least one unconditional approval step must stay switched on (a threshold-only BU step leaves smaller requests with no approver).`;
  }
  return null;
}

module.exports = {
  haversineMeters,
  validCoordPair,
  isPharmacyVisit,
  cairoTodayStr,
  resolveVisitGps,
  getCompanyPolicies,
  validateVisitAgainstPolicies,
  resolveInitialWorkflowState,
  resolvePlanApprovalState,
  resolveStoredChain,
  validateApprovalChainConfig
};
