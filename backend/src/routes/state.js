const express = require('express');
const { query } = require('../config/db');
const { requireAuth, requireRoles, normalizeRole, getSubordinateIds } = require('../middleware/auth');
const { getCompanyPolicies, validateVisitAgainstPolicies } = require('../utils/policyEngine');
const { getSalesMeta, saveSalesRows, getAllSalesRows } = require('../utils/salesStore');

const router = express.Router();

const PRIVILEGED_CATALOG_ROLES = new Set(['admin', 'business_unit', 'line_manager', 'product_manager', 'hr']);

function sanitizeMasterPayloadForRead(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  if (!Array.isArray(payload.users)) return payload;
  return {
    ...payload,
    users: payload.users.map((u) => {
      if (!u || typeof u !== 'object') return u;
      const { password, passwordHash, password_hash, resetToken, reset_token, resetTokenExpiresAt, ...safe } = u;
      return safe;
    })
  };
}

function preserveUserIdentityFields(existingUser, incomingUser) {
  return {
    ...incomingUser,
    id: existingUser.id,
    email: existingUser.email,
    employeeCode: existingUser.employeeCode || existingUser.code,
    code: existingUser.code || existingUser.employeeCode,
    role: existingUser.role,
    title: existingUser.title,
    titleCode: existingUser.titleCode,
    level: existingUser.level,
    status: existingUser.status,
    managerId: existingUser.managerId,
    lineId: existingUser.lineId,
    lineIds: existingUser.lineIds,
    areaId: existingUser.areaId,
    areaIds: existingUser.areaIds,
    productIds: existingUser.productIds,
    leaveBalance: existingUser.leaveBalance,
    dailyTarget: existingUser.dailyTarget
  };
}

function sanitizeXssStringsDeep(val, keyName = '') {
  if (val == null) return val;
  if (typeof val === 'string') {
    if (keyName === 'receiptUrl' || keyName === 'attachmentData' || keyName === 'image' || keyName === 'avatar') {
      if (/^\s*javascript:/i.test(val) || /^\s*data:text\/html/i.test(val)) return '';
      return val;
    }
    return val
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<\/?script\b[^>]*>/gi, '')
      .replace(/<(iframe|object|embed|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
      .replace(/<\/?(iframe|object|embed|svg)\b[^>]*>/gi, '')
      .replace(/\bon[a-z]+\s*=\s*(['"])[\s\S]*?\1/gi, '')
      .replace(/\bon[a-z]+\s*=[^\s>]+/gi, '')
      .replace(/javascript\s*:/gi, '')
      .replace(/data\s*:\s*text\/html/gi, '');
  }
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeXssStringsDeep(item, keyName));
  }
  if (typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = sanitizeXssStringsDeep(v, k);
    }
    return out;
  }
  return val;
}

function getActorLineSet(actor) {
  const set = new Set();
  if (actor && actor.line_id) set.add(String(actor.line_id));
  if (actor && Array.isArray(actor.line_ids)) {
    actor.line_ids.forEach((lid) => { if (lid) set.add(String(lid)); });
  }
  return set;
}

function enforceWorkflowGuards(wfKey, incomingList, existingList, actor, subSet, actorLineSet) {
  if (!Array.isArray(incomingList)) return { blocked: false };
  const actorRole = normalizeRole(actor.role);
  const existingArr = Array.isArray(existingList) ? existingList : [];
  const existingMap = new Map(
    existingArr.filter((item) => item && item.id != null).map((item) => [String(item.id), item])
  );
  const incomingIds = new Set(incomingList.filter((i) => i && i.id != null).map((i) => String(i.id)));

  // Non-admins cannot delete other users' workflow records via state snapshot overwrite
  if (actorRole !== 'admin') {
    for (const prev of existingArr) {
      if (!prev || prev.id == null) continue;
      if (!incomingIds.has(String(prev.id))) {
        const prevOwner = String(prev.requesterId || prev.userId || prev.repId || '');
        if (prevOwner !== String(actor.id)) {
          return { blocked: true, error: `Access Denied: Cannot delete other users' records from ${wfKey}.` };
        }
      }
    }
  }

  for (const item of incomingList) {
    if (!item || item.id == null) continue;
    const prev = existingMap.get(String(item.id));
    if (!prev) {
      if (actorRole === 'admin') continue;
      const newOwnerId = String(item.requesterId || item.userId || item.repId || '');
      const newStatus = String(item.status || '').toLowerCase();
      if (newOwnerId && newOwnerId !== String(actor.id) && !subSet.has(newOwnerId)) {
        return { blocked: true, error: `Access Denied: Cannot submit ${wfKey} item on behalf of another user outside your hierarchy.` };
      }
      if (['approved', 'disbursed'].includes(newStatus)) {
        const allowBuSelfApprove = wfKey === 'services' && actorRole === 'business_unit';
        if (!allowBuSelfApprove) {
          return { blocked: true, error: `Security Policy Violation: Cannot create pre-approved ${wfKey} record.` };
        }
      }
      continue;
    }

    const reqOwnerId = String(prev.requesterId || prev.userId || prev.repId || '');
    const prevStatus = String(prev.status || '').toLowerCase();
    const nextStatus = String(item.status || '').toLowerCase();
    const statusOrApprovalsChanged =
      prevStatus !== nextStatus ||
      JSON.stringify(prev.approvals || {}) !== JSON.stringify(item.approvals || {});

    if (!statusOrApprovalsChanged) {
      if (actorRole !== 'admin' && (['approved', 'disbursed', 'rejected'].includes(prevStatus) || reqOwnerId !== String(actor.id))) {
        for (const k of ['requesterId', 'userId', 'repId', 'amount', 'cost', 'days', 'lineId', 'receiptUrl', 'shares']) {
          if (k in prev) item[k] = prev[k];
        }
      }
      continue;
    }

    // 1. Zero Self-Approval across all roles (including Admin)
    // Exception: LM who initiated an intra-line shared service may approve a subordinate DM's share at pending_lm (never own share)
    if (reqOwnerId && reqOwnerId === String(actor.id)) {
      const becameSelfApproved =
        !['approved', 'disbursed'].includes(prevStatus) &&
        ['approved', 'disbursed'].includes(nextStatus);
      if (becameSelfApproved) {
        const isLmSubShareCompletion =
          wfKey === 'services' &&
          actorRole === 'line_manager' &&
          prev.isShared &&
          Array.isArray(prev.shares) &&
          Array.isArray(item.shares) &&
          prev.shares.every((psh, idx) => {
            const nsh = item.shares[idx];
            if (!psh || !nsh) return false;
            const changed = String(psh.status || '').toLowerCase() !== String(nsh.status || '').toLowerCase();
            if (!changed) return true;
            return String(psh.status || '').toLowerCase() === 'pending_lm' &&
              String(psh.repId || '') !== String(actor.id) &&
              Boolean(psh.dmId && String(psh.dmId) !== String(actor.id));
          });
        if (!isLmSubShareCompletion) {
          return { blocked: true, error: 'Security Policy Violation: Self-approval or self-disbursement is prohibited.' };
        }
      }
    }

    if (actorRole === 'admin') continue;

    // 2. Medical Reps cannot modify approval states/transitions of existing items (except cancelling own pending item)
    if (actorRole === 'medical_rep') {
      const isOwnCancel = reqOwnerId === String(actor.id) && nextStatus === 'cancelled' && prevStatus.startsWith('pending');
      if (!isOwnCancel) {
        return { blocked: true, error: `Access Denied: Medical Reps cannot modify workflow decisions on ${wfKey}.` };
      }
      continue;
    }

    // 3. HR scope: leaves and expenses only (cannot alter services or GPS approvals)
    if (actorRole === 'hr') {
      if (wfKey !== 'leaves' && wfKey !== 'expenses') {
        return { blocked: true, error: `Access Denied: HR cannot modify ${wfKey} workflow decisions.` };
      }
      continue;
    }

    // 4. Product Manager scope: marketing services on their assigned product line(s)
    if (actorRole === 'product_manager') {
      if (wfKey !== 'services' || String(prev.department || item.department || '').toLowerCase() !== 'marketing') {
        return { blocked: true, error: `Access Denied: Product Manager is restricted to marketing services only.` };
      }
      const srvLines = [prev.lineId || item.lineId, ...(Array.isArray(prev.shares) ? prev.shares.map((s) => s && s.lineId) : [])].filter(Boolean).map(String);
      if (!srvLines.some((lid) => actorLineSet.has(lid))) {
        return { blocked: true, error: 'Access Denied: Marketing service does not belong to your assigned product line.' };
      }
      continue;
    }

    // 5. Field Managers (DM / LM / BU): must belong to reporting subtree (or BU/LM line match for services)
    const inSubtree = Boolean(reqOwnerId && subSet.has(reqOwnerId));
    let lineMatch = false;
    if (wfKey === 'services' && ['business_unit', 'line_manager'].includes(actorRole)) {
      const srvLines = [prev.lineId || item.lineId, ...(Array.isArray(prev.shares) ? prev.shares.map((s) => s && s.lineId) : [])].filter(Boolean).map(String);
      lineMatch = srvLines.some((lid) => actorLineSet.has(lid));
    }
    if (!inSubtree && !lineMatch) {
      return { blocked: true, error: `Access Denied: ${wfKey} item belongs outside your reporting hierarchy.` };
    }
  }
  return { blocked: false };
}

async function enforceMasterWriteGuards(incomingPayload, existingPayload, actor) {
  const actorRole = normalizeRole(actor.role);
  if (actorRole === 'general_manager') {
    return { statusCode: 403, error: 'Access Denied: General Manager has view-only oversight and cannot modify system state.' };
  }

  const base = existingPayload && typeof existingPayload === 'object' ? existingPayload : {};
  const next = sanitizeXssStringsDeep({ ...incomingPayload });
  const subSet = new Set([String(actor.id)]);
  if (actorRole !== 'admin' && actorRole !== 'medical_rep') {
    const subs = await getSubordinateIds(actor.id);
    subs.forEach((id) => subSet.add(String(id)));
  }
  const actorLineSet = getActorLineSet(actor);

  for (const wfKey of ['leaves', 'expenses', 'services', 'gpsRequests', 'accountLocationRequests', 'rescheduleRequests']) {
    if (wfKey in next) {
      const checked = enforceWorkflowGuards(wfKey, next[wfKey], base[wfKey], actor, subSet, actorLineSet);
      if (checked && checked.blocked) {
        return { statusCode: 403, error: checked.error };
      }
    }
  }

  if (actorRole !== 'admin') {
    if (base.companySettings !== undefined) next.companySettings = base.companySettings;
    if (base.productLines !== undefined) next.productLines = base.productLines;
    if (base.salesTargets !== undefined) next.salesTargets = base.salesTargets;
    if (base.monthlyTargets !== undefined) next.monthlyTargets = base.monthlyTargets;

    if (!PRIVILEGED_CATALOG_ROLES.has(actorRole)) {
      if (base.distributors !== undefined) next.distributors = base.distributors;
      if (base.products !== undefined) next.products = base.products;
    }

    if (actorRole !== 'hr') {
      if (base.publicHolidays !== undefined) next.publicHolidays = base.publicHolidays;
      if (base.areas !== undefined) next.areas = base.areas;
    }

    const existingUsers = Array.isArray(base.users) ? base.users : [];
    const existingUserMap = new Map(existingUsers.filter((u) => u && u.id).map((u) => [String(u.id), u]));

    if (actorRole === 'hr') {
      if (Array.isArray(next.users)) {
        const sanitized = [];
        for (const u of next.users) {
          if (!u || !u.id) continue;
          const prev = existingUserMap.get(String(u.id));
          const uNorm = normalizeRole(u.role);
          const prevNorm = prev ? normalizeRole(prev.role) : '';
          if (prevNorm === 'admin') {
            sanitized.push(prev);
            continue;
          }
          if (uNorm === 'admin') {
            return { statusCode: 403, error: 'Access Denied: HR cannot create or promote Administrator accounts.' };
          }
          const { password, ...cleanU } = u;
          sanitized.push(cleanU);
        }
        next.users = sanitized;
      }
    } else if (existingUsers.length > 0 && Array.isArray(next.users)) {
      next.users = existingUsers.map((existingU) => {
        if (!existingU || !existingU.id) return existingU;
        if (String(existingU.id) !== String(actor.id)) {
          return existingU;
        }
        const matchedIncoming = next.users.find((u) => u && String(u.id) === String(existingU.id));
        if (!matchedIncoming) return existingU;
        const { password, ...safeIncoming } = preserveUserIdentityFields(existingU, matchedIncoming);
        return safeIncoming;
      });
    } else if (existingUsers.length > 0) {
      next.users = existingUsers;
    }
  } else if (Array.isArray(next.users)) {
    next.users = next.users.map((u) => {
      if (!u || typeof u !== 'object') return u;
      const { password, ...cleanU } = u;
      return cleanU;
    });
  }

  return { ok: true, payload: next };
}

let schemaEnsured = false;
async function ensureAppStateTable() {
  if (schemaEnsured) return;
  await query(`
    CREATE TABLE IF NOT EXISTS app_state (
      key TEXT PRIMARY KEY,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT
    )
  `);
  await query(`ALTER TABLE app_state ENABLE ROW LEVEL SECURITY`).catch(() => {});
  schemaEnsured = true;
}

async function buildInitialMasterFromTables() {
  const [usersRes, linesRes, terrRes, docsRes, visitsRes, leavesRes, expRes, svcRes, cfgRes] = await Promise.all([
    query(`SELECT id, name, name_ar, email, employee_code, role, title, manager_id, line_id, line_ids, area_id, area_ids, product_ids, phone, hire_date, status, must_change_password, leave_balance FROM users WHERE deleted_at IS NULL ORDER BY name`),
    query(`SELECT id, name, name_ar, status, call_frequency, products, line_manager_id FROM product_lines ORDER BY name`),
    query(`SELECT id, name, code, line_id, rep_id, dm_id, bu_id, bricks FROM territories ORDER BY name`),
    query(`SELECT id, name, specialty, class, clinic_address, area_id, line_id, rep_id, lat, lng FROM doctors WHERE deleted_at IS NULL ORDER BY name`),
    query(`SELECT id, rep_id, doctor_id, target_type, doctor_name, line_id, area_id, visit_date, visit_time, period, visit_type, status, gps_status, products, product_ids, comment FROM visits ORDER BY visit_date DESC LIMIT 500`),
    query(`SELECT * FROM leaves ORDER BY created_at DESC LIMIT 200`),
    query(`SELECT * FROM expenses ORDER BY created_at DESC LIMIT 200`),
    query(`SELECT * FROM services ORDER BY created_at DESC LIMIT 200`),
    query(`SELECT id, settings FROM company_settings WHERE id = 'default' LIMIT 1`)
  ]);

  return {
    users: usersRes.rows.map((u) => ({
      id: u.id,
      name: u.name,
      nameAr: u.name_ar || u.name,
      email: u.email,
      employeeCode: u.employee_code,
      role: u.role,
      title: u.title,
      managerId: u.manager_id,
      lineId: u.line_id,
      lineIds: Array.isArray(u.line_ids) ? u.line_ids : [],
      areaId: u.area_id,
      areaIds: Array.isArray(u.area_ids) ? u.area_ids : [],
      productIds: Array.isArray(u.product_ids) ? u.product_ids : [],
      phone: u.phone,
      hireDate: u.hire_date,
      status: u.status || 'Active',
      mustChangePassword: Boolean(u.must_change_password),
      leaveBalance: u.leave_balance || {}
    })),
    productLines: linesRes.rows.map((pl) => ({
      id: pl.id,
      name: pl.name,
      nameAr: pl.name_ar || pl.name,
      status: pl.status || 'Active',
      callFrequency: pl.call_frequency || {},
      products: Array.isArray(pl.products) ? pl.products : [],
      lineManagerId: pl.line_manager_id
    })),
    areas: terrRes.rows.map((t) => ({
      id: t.id,
      name: t.name,
      code: t.code,
      lineId: t.line_id,
      repId: t.rep_id,
      dmId: t.dm_id,
      buId: t.bu_id,
      bricks: Array.isArray(t.bricks) ? t.bricks : []
    })),
    doctors: docsRes.rows.map((d) => ({
      id: d.id,
      name: d.name,
      specialty: d.specialty,
      class: d.class || 'B',
      clinicAddress: d.clinic_address,
      areaId: d.area_id,
      lineId: d.line_id,
      repId: d.rep_id,
      lat: d.lat,
      lng: d.lng
    })),
    visits: visitsRes.rows.map((v) => ({
      id: v.id,
      repId: v.rep_id,
      doctorId: v.doctor_id,
      targetType: v.target_type || 'doctor',
      doctorName: v.doctor_name,
      lineId: v.line_id,
      areaId: v.area_id,
      date: v.visit_date ? String(v.visit_date).slice(0, 10) : null,
      time: v.visit_time,
      period: v.period,
      visitType: v.visit_type || 'single',
      status: v.status || 'planned',
      gpsStatus: v.gps_status || 'unverified',
      products: Array.isArray(v.products) ? v.products : [],
      productIds: Array.isArray(v.product_ids) ? v.product_ids : [],
      comment: v.comment
    })),
    leaves: leavesRes.rows,
    expenses: expRes.rows,
    services: svcRes.rows,
    companySettings: cfgRes.rows[0]?.settings || {}
  };
}

router.get('/master', requireAuth, async (req, res) => {
  try {
    await ensureAppStateTable();
    const sinceRaw = req.query && req.query.since ? Number(req.query.since) : 0;
    if (sinceRaw > 0) {
      const metaCheck = await query(`SELECT updated_at FROM app_state WHERE key = 'master_data' LIMIT 1`);
      if (metaCheck.rows.length > 0) {
        const updatedAt = metaCheck.rows[0].updated_at;
        const updatedMs = updatedAt ? new Date(updatedAt).getTime() : 0;
        if (updatedMs > 0 && updatedMs <= sinceRaw) {
          return res.json({ unchanged: true, updatedAt });
        }
      }
    }
    const existing = await query(`SELECT payload, updated_at, updated_by FROM app_state WHERE key = 'master_data' LIMIT 1`);
    if (existing.rows.length > 0) {
      const row = existing.rows[0];
      return res.json({
        payload: sanitizeMasterPayloadForRead(row.payload),
        updatedAt: row.updated_at,
        updatedBy: row.updated_by
      });
    }

    const seeded = await buildInitialMasterFromTables();
    const ins = await query(
      `INSERT INTO app_state (key, payload, updated_by)
       VALUES ('master_data', $1::jsonb, 'system-seed')
       ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload
       RETURNING payload, updated_at, updated_by`,
      [JSON.stringify(seeded)]
    );
    return res.json({
      payload: sanitizeMasterPayloadForRead(ins.rows[0].payload),
      updatedAt: ins.rows[0].updated_at,
      updatedBy: ins.rows[0].updated_by
    });
  } catch (err) {
    console.error('[State] GET /master error:', err);
    return res.status(500).json({ error: 'Failed to load master state.' });
  }
});

router.put('/master', requireAuth, async (req, res) => {
  try {
    await ensureAppStateTable();
    const rawPayload = req.body && typeof req.body === 'object' ? (req.body.payload || req.body) : null;
    if (!rawPayload || typeof rawPayload !== 'object') {
      return res.status(400).json({ error: 'Invalid master_data payload.' });
    }

    const curRes = await query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
    const existingPayload = curRes.rows[0]?.payload || null;
    const guardResult = await enforceMasterWriteGuards(rawPayload, existingPayload, req.user);
    if (!guardResult.ok) {
      return res.status(guardResult.statusCode || 403).json({ error: guardResult.error });
    }
    const payload = guardResult.payload;

    const updatedBy = req.user.email || req.user.id || 'system';
    const up = await query(
      `INSERT INTO app_state (key, payload, updated_at, updated_by)
       VALUES ('master_data', $1::jsonb, NOW(), $2)
       ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW(), updated_by = EXCLUDED.updated_by
       RETURNING updated_at`,
      [JSON.stringify(payload), updatedBy]
    );

    if (normalizeRole(req.user.role) === 'admin' && payload.companySettings && typeof payload.companySettings === 'object') {
      await query(
        `INSERT INTO company_settings (id, settings, updated_at)
         VALUES ('default', $1::jsonb, NOW())
         ON CONFLICT (id) DO UPDATE SET settings = EXCLUDED.settings, updated_at = NOW()`,
        [JSON.stringify(payload.companySettings)]
      ).catch(() => {});
    }

    return res.json({ ok: true, updatedAt: up.rows[0].updated_at });
  } catch (err) {
    console.error('[State] PUT /master error:', err);
    return res.status(500).json({ error: 'Failed to save master state.' });
  }
});

router.get('/distributor-sales', requireAuth, requireRoles(['admin', 'business_unit', 'line_manager', 'product_manager', 'district_manager']), async (req, res) => {
  try {
    const sinceRaw = req.query && req.query.since ? Number(req.query.since) : 0;
    const meta = await getSalesMeta();
    if (sinceRaw > 0 && meta.updatedMs > 0 && meta.updatedMs <= sinceRaw) {
      return res.json({ unchanged: true, updatedAt: meta.updatedAt });
    }
    let payload = await getAllSalesRows();
    const role = normalizeRole(req.user.role);
    if (role !== 'admin') {
      if (role === 'product_manager') {
        const lineSet = getActorLineSet(req.user);
        payload = payload.filter((r) => r.lineId && lineSet.has(String(r.lineId)));
      } else {
        const subIds = await getSubordinateIds(req.user.id);
        const allowed = new Set([String(req.user.id), ...subIds.map(String)]);
        payload = payload.filter((r) =>
          (r.repId && allowed.has(String(r.repId))) ||
          (r.dmId && allowed.has(String(r.dmId))) ||
          (r.lmId && allowed.has(String(r.lmId)))
        );
      }
    }
    const monthFilter = req.query && req.query.month ? String(req.query.month).trim() : '';
    if (monthFilter) {
      payload = payload.filter((r) => r.month === monthFilter);
    }
    const offset = Math.max(0, parseInt(req.query?.offset, 10) || 0);
    const limit = parseInt(req.query?.limit, 10);
    if (Number.isFinite(limit) && limit > 0) {
      payload = payload.slice(offset, offset + Math.min(limit, 50000));
    }
    return res.json({
      payload,
      updatedAt: meta.updatedAt
    });
  } catch (err) {
    console.error('[State] GET /distributor-sales error:', err);
    return res.status(500).json({ error: 'Failed to load distributor sales.' });
  }
});

router.put('/distributor-sales', requireAuth, requireRoles(['admin', 'business_unit', 'line_manager', 'product_manager']), async (req, res) => {
  try {
    const mode = req.body && req.body.mode === 'append' ? 'append' : 'replace';
    if (mode === 'replace' && normalizeRole(req.user.role) !== 'admin') {
      return res.status(403).json({ error: 'Access Denied: Full replace of company distributor sales is restricted to Administrators.' });
    }
    const isFinal = req.body && req.body.isFinal === false ? false : true;
    const payload = req.body && 'payload' in req.body ? req.body.payload : req.body;
    if (!Array.isArray(payload)) {
      return res.status(400).json({ error: 'distributor-sales payload must be an array.' });
    }
    const updatedBy = req.user.email || req.user.id || 'system';
    const saved = await saveSalesRows(payload, mode, updatedBy, { isFinal });
    return res.json({ ok: true, updatedAt: saved.updatedAt, rowCount: saved.rowCount });
  } catch (err) {
    console.error('[State] PUT /distributor-sales error:', err);
    return res.status(500).json({ error: 'Failed to save distributor sales.' });
  }
});

router.post('/visits', requireAuth, requireRoles(['admin', 'business_unit', 'line_manager', 'product_manager', 'district_manager', 'medical_rep']), async (req, res) => {
  try {
    const v = req.body || {};
    if (!v.id) {
      return res.status(400).json({ error: 'Visit id is required.' });
    }
    const actorRole = normalizeRole(req.user.role);
    const repId = actorRole === 'medical_rep' ? req.user.id : (v.repId || req.user.id);
    if (repId !== req.user.id && actorRole !== 'admin') {
      const subIds = await getSubordinateIds(req.user.id);
      if (!subIds.includes(repId)) {
        return res.status(403).json({ error: 'Access Denied: Cannot record visit outside your reporting hierarchy.' });
      }
    }
    const policies = await getCompanyPolicies();
    const policyCheck = validateVisitAgainstPolicies(v, req.user.role, policies);
    if (!policyCheck.ok) {
      return res.status(policyCheck.statusCode || 422).json({ error: policyCheck.error });
    }
    const upsertSql = actorRole === 'admin'
      ? `INSERT INTO visits (id, rep_id, doctor_id, target_type, doctor_name, line_id, area_id, visit_date, visit_time, period, visit_type, status, gps_status, products, product_ids, comment, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::date, CURRENT_DATE), $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb, $16, NOW())
         ON CONFLICT (id) DO UPDATE SET
           doctor_id = EXCLUDED.doctor_id,
           doctor_name = EXCLUDED.doctor_name,
           visit_date = EXCLUDED.visit_date,
           visit_time = EXCLUDED.visit_time,
           period = EXCLUDED.period,
           visit_type = EXCLUDED.visit_type,
           status = EXCLUDED.status,
           gps_status = EXCLUDED.gps_status,
           products = EXCLUDED.products,
           product_ids = EXCLUDED.product_ids,
           comment = EXCLUDED.comment,
           updated_at = NOW()`
      : `INSERT INTO visits (id, rep_id, doctor_id, target_type, doctor_name, line_id, area_id, visit_date, visit_time, period, visit_type, status, gps_status, products, product_ids, comment, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::date, CURRENT_DATE), $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb, $16, NOW())
         ON CONFLICT (id) DO UPDATE SET
           doctor_id = EXCLUDED.doctor_id,
           doctor_name = EXCLUDED.doctor_name,
           visit_date = EXCLUDED.visit_date,
           visit_time = EXCLUDED.visit_time,
           period = EXCLUDED.period,
           visit_type = EXCLUDED.visit_type,
           status = EXCLUDED.status,
           gps_status = EXCLUDED.gps_status,
           products = EXCLUDED.products,
           product_ids = EXCLUDED.product_ids,
           comment = EXCLUDED.comment,
           updated_at = NOW()
         WHERE visits.rep_id = EXCLUDED.rep_id`;
    await query(upsertSql, [
        String(v.id),
        repId,
        v.doctorId || null,
        v.targetType || 'doctor',
        v.doctorName || null,
        v.lineId || null,
        v.areaId || null,
        v.date || null,
        v.time || null,
        v.period || null,
        v.visitType || 'single',
        v.status || 'planned',
        policyCheck.gpsStatus,
        JSON.stringify(v.products || []),
        JSON.stringify(v.productIds || []),
        v.comment || null
      ]
    );
    return res.json({ ok: true, id: String(v.id) });
  } catch (err) {
    console.error('[State] POST /visits error:', err);
    return res.status(500).json({ error: 'Failed to save visit.' });
  }
});

router.delete('/visits/:id', requireAuth, requireRoles(['admin', 'business_unit', 'line_manager', 'product_manager', 'district_manager', 'medical_rep']), async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    if (!id) return res.status(400).json({ error: 'Visit id required.' });
    const role = normalizeRole(req.user.role);
    if (role === 'admin') {
      await query(`DELETE FROM visits WHERE id = $1`, [id]);
    } else if (['business_unit', 'line_manager', 'product_manager', 'district_manager'].includes(role)) {
      const subIds = await getSubordinateIds(req.user.id);
      const allowed = [req.user.id, ...subIds];
      const delRes = await query(`DELETE FROM visits WHERE id = $1 AND rep_id = ANY($2::text[]) RETURNING id`, [id, allowed]);
      if (delRes.rows.length === 0) {
        return res.status(403).json({ error: 'Access Denied: Visit not found in your reporting hierarchy.' });
      }
    } else {
      await query(`DELETE FROM visits WHERE id = $1 AND rep_id = $2`, [id, req.user.id]);
    }
    return res.json({ ok: true, id });
  } catch (err) {
    console.error('[State] DELETE /visits/:id error:', err);
    return res.status(500).json({ error: 'Failed to delete visit.' });
  }
});

let chatTableEnsured = false;
async function ensureChatTable() {
  if (chatTableEnsured) return;
  await query(`
    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      sender_id TEXT NOT NULL,
      sender_name TEXT NOT NULL DEFAULT '',
      sender_role TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL DEFAULT '',
      timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      status TEXT NOT NULL DEFAULT 'sent',
      read_by JSONB NOT NULL DEFAULT '[]'::jsonb,
      shared_card JSONB
    )
  `);
  await Promise.all([
    query(`CREATE INDEX IF NOT EXISTS idx_chat_conv_ts ON chat_messages(conversation_id, timestamp)`),
    query(`CREATE INDEX IF NOT EXISTS idx_chat_ts ON chat_messages(timestamp)`)
  ]);
  chatTableEnsured = true;
}

function mapChatRow(r) {
  return {
    id: r.id,
    conversationId: r.conversation_id,
    senderId: r.sender_id,
    senderName: r.sender_name || 'Employee',
    senderRole: r.sender_role || 'rep',
    text: r.text || '',
    timestamp: r.timestamp ? new Date(r.timestamp).toISOString() : new Date().toISOString(),
    status: r.status || 'sent',
    readBy: Array.isArray(r.read_by) ? r.read_by : [],
    sharedCard: r.shared_card || null
  };
}

router.get('/chat', requireAuth, async (req, res) => {
  try {
    await ensureChatTable();
    const userId = String(req.user.id || '');
    const sinceRaw = req.query && req.query.since ? Number(req.query.since) : 0;
    const metaRes = await query(`SELECT EXTRACT(EPOCH FROM MAX(timestamp)) * 1000 AS max_ms FROM chat_messages`);
    const maxMs = Math.floor(Number(metaRes.rows[0]?.max_ms || 0));
    if (sinceRaw > 0 && maxMs > 0 && maxMs <= sinceRaw) {
      return res.json({ unchanged: true, updatedAt: new Date(maxMs).toISOString() });
    }
    const escUid = userId.replace(/[\\%_]/g, '\\$&');
    const rowsRes = await query(
      `SELECT id, conversation_id, sender_id, sender_name, sender_role, text, timestamp, status, read_by, shared_card
       FROM chat_messages
       WHERE conversation_id NOT LIKE 'direct_%'
          OR conversation_id LIKE $1 ESCAPE '\\'
          OR conversation_id LIKE $2 ESCAPE '\\'
          OR sender_id = $3
       ORDER BY timestamp DESC
       LIMIT 2000`,
      [`direct_${escUid}_%`, `direct_%_${escUid}`, userId]
    );
    return res.json({
      payload: rowsRes.rows.reverse().map(mapChatRow),
      updatedAt: maxMs > 0 ? new Date(maxMs).toISOString() : new Date().toISOString()
    });
  } catch (err) {
    console.error('[State] GET /chat error:', err);
    return res.status(500).json({ error: 'Failed to load chat messages.' });
  }
});

router.post('/chat', requireAuth, async (req, res) => {
  try {
    await ensureChatTable();
    const b = req.body || {};
    const conversationId = String(b.conversationId || '').trim();
    const rawText = String(b.text || '').trim().slice(0, 4000);
    const text = sanitizeXssStringsDeep(rawText);
    if (!conversationId || !text) {
      return res.status(400).json({ error: 'conversationId and text are required.' });
    }
    const id = String(b.id || `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
    const senderId = String(req.user.id);
    if (conversationId.startsWith('direct_')) {
      const participates = conversationId.startsWith(`direct_${senderId}_`) || conversationId.endsWith(`_${senderId}`);
      if (!participates) {
        return res.status(403).json({ error: 'Access Denied: Cannot post into another user direct conversation.' });
      }
    }
    const senderName = String(req.user.name || req.user.email || 'Employee');
    const senderRole = String(req.user.role || 'rep');
    const safeTs = new Date();
    const readBy = [senderId];
    const sharedCard = b.sharedCard && typeof b.sharedCard === 'object' ? sanitizeXssStringsDeep(b.sharedCard) : null;

    await query(
      `INSERT INTO chat_messages (id, conversation_id, sender_id, sender_name, sender_role, text, timestamp, status, read_by, shared_card)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'sent', $8::jsonb, $9::jsonb)
       ON CONFLICT (id) DO NOTHING`,
      [id, conversationId, senderId, senderName, senderRole, text, safeTs.toISOString(), JSON.stringify(readBy), sharedCard ? JSON.stringify(sharedCard) : null]
    );
    return res.json({ ok: true, id });
  } catch (err) {
    console.error('[State] POST /chat error:', err);
    return res.status(500).json({ error: 'Failed to send chat message.' });
  }
});

router.post('/chat/read', requireAuth, async (req, res) => {
  try {
    await ensureChatTable();
    const conversationId = String((req.body && req.body.conversationId) || '').trim();
    if (!conversationId) return res.status(400).json({ error: 'conversationId is required.' });
    const userId = String(req.user.id);
    const isDirect = conversationId.startsWith('direct_');
    if (isDirect && !conversationId.startsWith(`direct_${userId}_`) && !conversationId.endsWith(`_${userId}`)) {
      return res.status(403).json({ error: 'Access Denied: Cannot mark another user direct conversation as read.' });
    }

    await query(
      `UPDATE chat_messages
       SET read_by = CASE
         WHEN NOT (read_by ? $2) THEN read_by || jsonb_build_array($2)
         ELSE read_by
       END,
       status = CASE WHEN $3 THEN 'read' ELSE status END
       WHERE conversation_id = $1 AND sender_id <> $2`,
      [conversationId, userId, isDirect]
    );
    return res.json({ ok: true });
  } catch (err) {
    console.error('[State] POST /chat/read error:', err);
    return res.status(500).json({ error: 'Failed to mark chat messages as read.' });
  }
});

module.exports = router;
