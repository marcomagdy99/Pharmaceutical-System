const express = require('express');
const { pool, query, writeAuditLog } = require('../config/db');
const { requireAuth, requireRoles, normalizeRole, getSubordinateIds } = require('../middleware/auth');
const { getCompanyPolicies, validateVisitAgainstPolicies } = require('../utils/policyEngine');
const { ensureVisitColumns } = require('../utils/schemaEnsure');
const { getSalesMeta, saveSalesRows, getFilteredSalesRows, getFilteredSalesRowsPage, clampSalesReadLimit } = require('../utils/salesStore');
const { assertSalesPayload, assertReplaceAllowed, authorizeSalesWriteMode, } = require('../utils/salesPayload');
const { mergeBudgetWrites } = require('../utils/budgetGuards');
const { assertCompleteMasterPayload, checkPrecondition } = require('../utils/masterPayload');
const { didShareDecisionChange, restoreLockedMoneyFields } = require('../utils/moneyLock');
const { scopeMasterPayload, mergeScopedMasterPayload } = require('../utils/masterScope');
const { guardCatalogWrites } = require('../utils/masterCatalog');
const { isRealCalendarDate } = require('../utils/visitDate');
const { canReadChannel, canPostChannel, listGroupChannels, parseDirectChannel, isChannelOwner, isDoctorInSenderScope } = require('../utils/chatAccess');
const { assertStepAllowed, deriveEffectiveLeavePrevStatus } = require('../utils/workflowSteps');
const { resolveLeaveInitialState, resolveLeaveTransition, activeRoleSet } = require('../utils/leaveChain');
const { countLeaveWorkingDays, computeLeaveBalance } = require('../utils/leaveBalance');
const { resolveTransition, assertRequestedStatus, chainFor, applyVacancyRule } = require('../utils/workflowStatuses');
const { resolveStoredChain, resolveInitialWorkflowState, validateApprovalChainConfig } = require('../utils/policyEngine');
const { mapLeafRow, mapExpenseRow, mapServiceRow } = require('../utils/seedMappers');
const { VALID_ROLES, JSONB_FIELDS, diffUserAuthRows } = require('../utils/userAuthSync');
const { canAdministerUser } = require('../utils/userAdmin');
const { resolveActorLineIds } = require('../utils/actorLines');
const { visitUpsertOutcome } = require('../utils/visitWrite');
const { validateVisitDecisions, targetInOwnerTerritory, companionIds, validatePlanTransition } = require('../utils/visitDecisions');
const { diffEntity } = require('../utils/masterReconcile');

const router = express.Router();

const { sanitizeXssStringsDeep, getActorLineSet, scopeMasterPayloadForRead, enforceMasterWriteGuards } = require('../utils/masterGuards');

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
    query(`SELECT id, rep_id, doctor_id, target_type, doctor_name, line_id, area_id, visit_date, visit_time, period, visit_type, status, gps_status, products, product_ids, comment, plan_id, source, double_with_user_id, double_with_user_ids, plan_stage, plan_approvals, plan_chain, approved_by, rejection_reason, rejected_by, giveaway_samples, is_offline, reschedule_history FROM visits ORDER BY visit_date DESC LIMIT 500`).catch(() => query(`SELECT id, rep_id, doctor_id, target_type, doctor_name, line_id, area_id, visit_date, visit_time, period, visit_type, status, gps_status, products, product_ids, comment, plan_id, source FROM visits ORDER BY visit_date DESC LIMIT 500`)),
    query(`SELECT * FROM leaves ORDER BY created_at DESC LIMIT 200`),
    query(`SELECT * FROM expenses ORDER BY created_at DESC LIMIT 200`),
    query(
      `SELECT s.*, COALESCE(json_agg(ss.*) FILTER (WHERE ss.id IS NOT NULL), '[]'::json) AS shares
       FROM services s
       LEFT JOIN service_shares ss ON ss.service_id = s.id
       GROUP BY s.id
       ORDER BY s.created_at DESC
       LIMIT 200`
    ).catch(() => query(`SELECT * FROM services ORDER BY created_at DESC LIMIT 200`)),
    query(`SELECT id, settings FROM company_settings WHERE id = 'default' LIMIT 1`)
  ]);

  // The snapshot becomes the truth on first read, so say which collections were cut off
  const seedLimits = { visits: 500, leaves: 200, expenses: 200, services: 200 };
  const seedTruncated = Object.keys(seedLimits).filter((key) => {
    const rows = { visits: visitsRes, leaves: leavesRes, expenses: expRes, services: svcRes }[key].rows;
    return Array.isArray(rows) && rows.length >= seedLimits[key];
  });

  return {
    _seedTruncated: seedTruncated,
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
      comment: v.comment,
      planId: v.plan_id || null,
      source: v.source || null,
      doubleWithUserId: v.double_with_user_id || null,
      doubleWithUserIds: Array.isArray(v.double_with_user_ids) ? v.double_with_user_ids : [],
      planStage: v.plan_stage || null,
      planApprovals: v.plan_approvals || {},
      planChain: Array.isArray(v.plan_chain) ? v.plan_chain : null,
      approvedBy: v.approved_by || null,
      rejectionReason: v.rejection_reason || null,
      rejectedBy: v.rejected_by || null,
      giveawaySamples: v.giveaway_samples ?? [],
      isOffline: Boolean(v.is_offline),
      rescheduleHistory: Array.isArray(v.reschedule_history) ? v.reschedule_history : [],
      // The server stamp travels with the row: a client that has it can send it back as
      // the base for its next save, and a row seeded from this payload is not mistaken
      // for a copy with no version (which always won).
      updatedAt: v.updated_at || null,
      createdAt: v.created_at || null
    })),
    leaves: leavesRes.rows.map(mapLeafRow),
    expenses: expRes.rows.map(mapExpenseRow),
    services: svcRes.rows.map(mapServiceRow),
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
    const actorRole = normalizeRole(req.user.role);
    const subSet = new Set([String(req.user.id)]);
    if (actorRole !== 'admin' && actorRole !== 'medical_rep') {
      const subs = await getSubordinateIds(req.user.id);
      subs.forEach((id) => subSet.add(String(id)));
    }
    if (existing.rows.length > 0) {
      const row = existing.rows[0];
      const actorLineSet = getActorLineSet(req.user, row.payload);
      return res.json({
        payload: scopeMasterPayloadForRead(row.payload, req.user, subSet, actorLineSet),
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
    const seededLineSet = getActorLineSet(req.user, ins.rows[0].payload);
    return res.json({
      payload: scopeMasterPayloadForRead(ins.rows[0].payload, req.user, subSet, seededLineSet),
      updatedAt: ins.rows[0].updated_at,
      updatedBy: ins.rows[0].updated_by
    });
  } catch (err) {
    console.error('[State] GET /master error:', err);
    return res.status(500).json({ error: 'Failed to load master state.' });
  }
});


// Summarize a master write for the audit log: per-collection added/removed
// counts only, never record contents, so the log stays small no matter how
// large the payload is. Returns null when nothing changed.
function summarizeMasterDiff(existingPayload, payload) {
  const before = existingPayload && typeof existingPayload === 'object' ? existingPayload : {};
  const after = payload && typeof payload === 'object' ? payload : {};
  const changes = {};
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const key of keys) {
    const a = before[key];
    const b = after[key];
    if (Array.isArray(a) || Array.isArray(b)) {
      const idsOf = (arr) => new Set((Array.isArray(arr) ? arr : []).filter((r) => r && r.id != null).map((r) => String(r.id)));
      const aIds = idsOf(a);
      const bIds = idsOf(b);
      let added = 0;
      let removed = 0;
      for (const id of bIds) if (!aIds.has(id)) added++;
      for (const id of aIds) if (!bIds.has(id)) removed++;
      const lenDelta = (Array.isArray(b) ? b.length : 0) - (Array.isArray(a) ? a.length : 0);
      if (added || removed || lenDelta) changes[key] = { added, removed };
    } else if (JSON.stringify(a) !== JSON.stringify(b)) {
      changes[key] = { changed: true };
    }
  }
  return Object.keys(changes).length ? changes : null;
}

router.put('/master', requireAuth, async (req, res) => {
  try {
    await ensureAppStateTable();
    const rawPayload = req.body && typeof req.body === 'object' ? (req.body.payload || req.body) : null;
    if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
      return res.status(400).json({ error: 'Invalid master_data payload.' });
    }
    const completeness = assertCompleteMasterPayload(rawPayload);
    if (!completeness.ok) {
      return res.status(400).json({
        error: 'Incomplete master payload',
        missing: completeness.missing
      });
    }

    const baseUpdatedAt = req.body && typeof req.body === 'object' ? req.body.baseUpdatedAt : undefined;
    const actorRole = normalizeRole(req.user.role);

    const client = await pool.connect();
    let payload = null;
    let savedUpdatedAt = null;
    let catalogRejected = [];
    let serverLeaves = [];
    let auditChanges = null;
    try {
      await client.query('BEGIN');

      // The settings version and the master write commit together or not at all.
      // This used to run after the commit with .catch(() => {}): a bump that failed
      // left the master row saved and the version untouched, which is exactly the
      // stale-settings hole M7 closed. It runs first so the lock order matches
      // PUT /api/settings (company_settings, then app_state) and the two cannot
      // deadlock against each other.
      if (actorRole === 'admin' && rawPayload && rawPayload.companySettings && typeof rawPayload.companySettings === 'object') {
        const wf = rawPayload.companySettings.approvalWorkflows;
        if (wf && typeof wf === 'object') {
          for (const k of ['expenses', 'commercialServices', 'marketingServices', 'leaves']) {
            const cfg = wf[k];
            if (cfg && typeof cfg === 'object') {
              const wfErr = validateApprovalChainConfig(k, cfg);
              if (wfErr) {
                await client.query('ROLLBACK');
                return res.status(400).json({ error: wfErr });
              }
            }
          }
        }
        await client.query(
          `INSERT INTO company_settings (id, settings, version, updated_at)
           VALUES ('default', $1::jsonb, 1, NOW())
           ON CONFLICT (id) DO UPDATE SET
             settings = EXCLUDED.settings,
             version = COALESCE(company_settings.version, 1) + 1,
             updated_at = NOW()`,
          [JSON.stringify(rawPayload.companySettings)]
        );
      }

      const curRes = await client.query(`SELECT payload, updated_at FROM app_state WHERE key = 'master_data' FOR UPDATE`);
      const existingRow = curRes.rows[0] || null;
      const pre = checkPrecondition(existingRow ? existingRow.updated_at : null, baseUpdatedAt, actorRole);
      if (!pre.ok) {
        await client.query('ROLLBACK');
        const errBody = { error: pre.error };
        if (pre.updatedAt) errBody.updatedAt = pre.updatedAt;
        return res.status(pre.status || 409).json(errBody);
      }
      if (pre.forcedByAdmin) {
        console.info(`[State] Admin force-write on master_data without baseUpdatedAt by ${req.user.email || req.user.id}`);
      }

      const existingPayload = existingRow ? existingRow.payload : null;
      const guardResult = await enforceMasterWriteGuards(rawPayload, existingPayload, req.user, client);
      if (!guardResult.ok) {
        await client.query('ROLLBACK');
        return res.status(guardResult.statusCode || 403).json({ error: guardResult.error });
      }
      payload = guardResult.payload;
      auditChanges = summarizeMasterDiff(existingPayload, payload);
      catalogRejected = Array.isArray(guardResult.catalogRejected) ? guardResult.catalogRejected : [];
      const prevLeavesById = new Map(
        (existingPayload && Array.isArray(existingPayload.leaves) ? existingPayload.leaves : [])
          .filter((l) => l && l.id != null)
          .map((l) => [String(l.id), l])
      );
      serverLeaves = (payload && Array.isArray(payload.leaves) ? payload.leaves : [])
        .filter((l) => {
          if (!l || l.id == null) return false;
          const prevL = prevLeavesById.get(String(l.id));
          if (!prevL) return true;
          return String(prevL.status || '') !== String(l.status || '');
        });

      const userAuthDiffs = diffUserAuthRows(
        existingPayload && Array.isArray(existingPayload.users) ? existingPayload.users : [],
        payload && Array.isArray(payload.users) ? payload.users : [],
        actorRole,
        req.user.id
      );
      for (const diff of userAuthDiffs) {
        if (diff.fields.role !== undefined && !VALID_ROLES.has(diff.fields.role)) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: `Invalid user role "${diff.fields.role}" for user ${diff.id}.` });
        }
      }

      const updatedBy = req.user.email || req.user.id || 'system';
      const up = await client.query(
        `INSERT INTO app_state (key, payload, updated_at, updated_by)
         VALUES ('master_data', $1::jsonb, NOW(), $2)
         ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW(), updated_by = EXCLUDED.updated_by
         RETURNING updated_at`,
        [JSON.stringify(payload), updatedBy]
      );
      savedUpdatedAt = up.rows[0].updated_at;

      if (userAuthDiffs.length > 0) {
        for (const diff of userAuthDiffs) {
          const cols = Object.keys(diff.fields);
          if (cols.length === 0) continue;
          const setClauses = [];
          const params = [];
          cols.forEach((col) => {
            const isJsonb = JSONB_FIELDS.has(col);
            params.push(isJsonb ? JSON.stringify(diff.fields[col]) : diff.fields[col]);
            setClauses.push(`${col} = $${params.length}${isJsonb ? '::jsonb' : ''}`);
          });
          params.push(diff.id);
          await client.query(
            `UPDATE users SET ${setClauses.join(', ')}, updated_at = NOW() WHERE id = $${params.length} AND deleted_at IS NULL`,
            params
          );
        }
        console.info(`[State] users table synced: ${userAuthDiffs.length} rows (${userAuthDiffs.map((d) => d.id).join(', ')})`);
      }

      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK').catch(() => {});
      throw txErr;
    } finally {
      client.release();
    }

    if (auditChanges) {
      await writeAuditLog({
        actorId: req.user.id,
        actorEmail: req.user.email,
        actorRole,
        action: 'MASTER_WRITE',
        targetType: 'master_data',
        targetId: null,
        metadata: { changes: auditChanges, impersonatedBy: req.user.impersonatedBy || null },
        ipAddress: req.ip
      });
    }

    const responseBody = { ok: true, updatedAt: savedUpdatedAt };
    if (serverLeaves.length > 0) {
      responseBody.serverLeaves = serverLeaves;
    }
    if (Array.isArray(catalogRejected) && catalogRejected.length > 0) {
      // The save went through for everything the actor may write; these changes were
      // refused. Naming them is the difference between a silent revert and a user
      // who knows their edit did not stick.
      responseBody.catalogRejected = catalogRejected;
    }
    return res.json(responseBody);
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
    const filters = {};
    const role = normalizeRole(req.user.role);
    if (role !== 'admin') {
      if (role === 'product_manager') {
        const curMaster = await query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
        filters.lineIds = Array.from(resolveActorLineIds(req.user, curMaster.rows[0]?.payload || null));
      } else {
        const subIds = await getSubordinateIds(req.user.id);
        filters.teamIds = Array.from(new Set([String(req.user.id), ...subIds.map(String)]));
      }
    }
    const monthFilter = req.query && req.query.month ? String(req.query.month).trim() : '';
    if (monthFilter) {
      filters.month = monthFilter;
    }
    const offset = Math.max(0, parseInt(req.query?.offset, 10) || 0);
    const appliedLimit = clampSalesReadLimit(req.query?.limit);
    filters.limit = appliedLimit;
    filters.offset = offset;
    const { rows: payload, truncated } = await getFilteredSalesRowsPage(filters);
    const responseBody = {
      payload,
      updatedAt: meta.updatedAt
    };
    if (truncated) {
      responseBody.truncated = true;
    }
    return res.json(responseBody);
  } catch (err) {
    console.error('[State] GET /distributor-sales error:', err);
    return res.status(500).json({ error: 'Failed to load distributor sales.' });
  }
});

router.put('/distributor-sales', requireAuth, requireRoles(['admin']), async (req, res) => {
  try {
    const rawMode = req.body && typeof req.body.mode === 'string' ? req.body.mode.trim().toLowerCase() : 'replace';
    if (!['replace', 'append', 'upsert'].includes(rawMode)) {
      return res.status(400).json({ error: 'Invalid sales write mode.' });
    }
    const actorRole = normalizeRole(req.user.role);
    const modeAuth = authorizeSalesWriteMode(rawMode, actorRole);
    if (!modeAuth.allowed) {
      return res.status(modeAuth.status || 403).json({ error: modeAuth.error });
    }
    const mode = modeAuth.mode;
    const isFinal = req.body && req.body.isFinal === false ? false : true;
    const rawBatchId = req.body && req.body.batchId != null ? String(req.body.batchId).trim() : '';
    if (rawBatchId && !/^[A-Za-z0-9_-]{8,64}$/.test(rawBatchId)) {
      return res.status(400).json({ error: 'Invalid batchId format.' });
    }
    if (mode === 'replace' && !isFinal && !rawBatchId) {
      return res.status(400).json({ error: 'batchId is required for non-final replace chunks.' });
    }
    const payload = req.body && 'payload' in req.body ? req.body.payload : req.body;
    if (!Array.isArray(payload)) {
      return res.status(400).json({ error: 'distributor-sales payload must be an array.' });
    }
    const validation = assertSalesPayload(payload);
    if (!validation.ok) {
      return res.status(400).json({ error: 'Sales payload rejected', reason: validation.reason });
    }
    if (mode === 'replace') {
      const replaceCheck = assertReplaceAllowed(payload, {
        mode,
        allowEmpty: Boolean(req.body && req.body.allowEmpty === true),
        role: actorRole
      });
      if (!replaceCheck.ok) {
        return res.status(replaceCheck.status || 409).json({
          error: replaceCheck.reason,
          code: replaceCheck.code || 'EMPTY_REPLACE_BLOCKED'
        });
      }
    }

    const updatedBy = req.user.email || req.user.id || 'system';
    if (mode === 'append') {
      const appendBatchId = rawBatchId || `srv_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      const kept = payload.map((r) => ({ ...r, batchId: appendBatchId }));
      const dropped = [];
      const saved = await saveSalesRows(kept, 'append', updatedBy, { isFinal, batchId: appendBatchId });
      return res.json({
        ok: true,
        updatedAt: saved.updatedAt,
        rowCount: saved.rowCount,
        inserted: saved.inserted || 0,
        skipped: saved.skipped || 0,
        outOfScope: dropped.length
      });
    }

    const saved = await saveSalesRows(payload, mode, updatedBy, {
      isFinal,
      batchId: rawBatchId || undefined
    });
    if (saved.staged) {
      return res.json({ ok: true, staged: true });
    }
    return res.json({ ok: true, updatedAt: saved.updatedAt, rowCount: saved.rowCount });
  } catch (err) {
    console.error('[State] PUT /distributor-sales error:', err);
    return res.status(500).json({ error: 'Failed to save distributor sales.' });
  }
});

/**
 * Resolves the visit's target. Three outcomes matter and they are not the same:
 *   { resolved: false }                the id is missing or names nothing we know
 *   { resolved: true, lat: null, ... } the target exists but carries no coordinates
 *   { resolved: true, lat, lng }       the target exists and can be geofenced
 * Folding the first into the second is what let a visit naming a doctor that does
 * not exist skip GPS validation.
 */
async function lookupServerTargetPoint(targetId, targetType, needTerritory = false) {
  if (!targetId) return { resolved: false, lat: null, lng: null };
  const id = String(targetId);
  const type = String(targetType || 'doctor').toLowerCase();
  const tableOrder =
    type === 'pharmacy'
      ? ['pharmacies', 'doctors', 'hospitals']
      : type === 'hospital'
        ? ['hospitals', 'doctors', 'pharmacies']
        : ['doctors', 'pharmacies', 'hospitals'];

  let exists = false;
  let record = null;
  let payload = null;
  for (const tbl of tableOrder) {
    try {
      const r = await query(`SELECT lat, lng, rep_id, area_id, line_id FROM ${tbl} WHERE id = $1 LIMIT 1`, [id]);
      const row = r.rows && r.rows[0];
      if (!row) continue;
      exists = true;
      if (!record) record = { id, repId: row.rep_id || null, areaId: row.area_id || null, lineId: row.line_id || null };
      if (row.lat != null && row.lng != null) {
        record = { ...record, lat: Number(row.lat), lng: Number(row.lng) };
        break;
      }
    } catch (_) {}
  }

  // The master payload is large; only pull it when the territory gate
  // needs the Directory record, or when the DB tables did not resolve.
  if (!needTerritory && exists && record && record.lat != null && record.lng != null) {
    return { resolved: true, lat: record.lat, lng: record.lng, record, payload: null };
  }
  try {
    const mRes = await query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
    const master = mRes.rows && mRes.rows[0] && mRes.rows[0].payload;
    if (master && typeof master === 'object') {
      payload = master;
      for (const coll of tableOrder) {
        const list = Array.isArray(master[coll]) ? master[coll] : [];
        const match = list.find((item) => item && String(item.id) === id);
        if (!match) continue;
        exists = true;
        // The master Directory record carries the territory fields the
        // visit gate needs; DB tables are the fallback.
        record = match;
        break;
      }
    }
  } catch (_) {}

  const lat = record && record.lat != null ? Number(record.lat) : null;
  const lng = record && record.lng != null ? Number(record.lng) : null;
  return { resolved: exists, lat, lng, record, payload };
}

router.post('/visits', requireAuth, requireRoles(['admin', 'business_unit', 'line_manager', 'product_manager', 'district_manager', 'medical_rep']), async (req, res) => {
  try {
    const v = req.body || {};
    if (!v.id) {
      return res.status(400).json({ error: 'Visit id is required.' });
    }
    const actorRole = normalizeRole(req.user.role);
    const repId = actorRole === 'medical_rep' ? req.user.id : (v.repId || req.user.id);
    const allowedVisitStatus = ['planned', 'completed', 'missed', 'pending_approval', 'approved', 'rejected', 'cancelled'];
    if (v.status && !allowedVisitStatus.includes(String(v.status).toLowerCase())) {
      return res.status(400).json({ error: `status must be one of: ${allowedVisitStatus.join(', ')}.` });
    }
    // A day that does not exist used to reach Postgres and come back as a 500.
    if (v.date && !isRealCalendarDate(v.date)) {
      return res.status(400).json({ error: 'date must be a real calendar day in YYYY-MM-DD form.' });
    }
    await ensureVisitColumns().catch(() => {});
    const existingRes = await query(`SELECT * FROM visits WHERE id = $1 LIMIT 1`, [String(v.id)]).catch(() => ({ rows: [] }));
    const existingVisit = existingRes.rows[0] || null;
    // The Joint Visit partner may complete the owner's visit even when the
    // owner is not in his reporting hierarchy.
    const actorIsCompanion = existingVisit && companionIds(existingVisit).includes(String(req.user.id));
    if (repId !== req.user.id && actorRole !== 'admin' && !actorIsCompanion) {
      const subIds = await getSubordinateIds(req.user.id);
      if (!subIds.includes(repId)) {
        return res.status(403).json({ error: 'Access Denied: Cannot record visit outside your reporting hierarchy.' });
      }
    }
    let ownerRole = repId === req.user.id ? req.user.role : 'medical_rep';
    let ownerManagerId = null, ownerDmId = null, dmActive = null;
    {
      const ownerRes = await query(`SELECT role, manager_id, dm_id FROM users WHERE id = $1 LIMIT 1`, [repId]).catch(() => ({ rows: [] }));
      if (ownerRes.rows[0]) {
        ownerRole = ownerRes.rows[0].role;
        ownerManagerId = ownerRes.rows[0].manager_id || null;
        ownerDmId = ownerRes.rows[0].dm_id || null;
      }
      const dmId = ownerDmId || ownerManagerId;
      if (dmId) {
        const dmRes = await query(`SELECT role, status FROM users WHERE id = $1 LIMIT 1`, [dmId]).catch(() => ({ rows: [] }));
        const dm = dmRes.rows[0];
        dmActive = Boolean(dm) && normalizeRole(dm.role) === 'district_manager' &&
          String(dm.status || 'Active').toLowerCase() === 'active';
      } else {
        dmActive = false;
      }
    }
    // Territory is judged when a target is first recorded or changed.
    // Completing/rescheduling an existing visit keeps its target even if
    // the doctor was reassigned after planning.
    const targetChanged = !existingVisit || String(existingVisit.doctor_id || '') !== String(v.doctorId || '');
    const needTerritory = actorRole !== 'admin' && targetChanged;
    const [policies, targetPoint] = await Promise.all([
      getCompanyPolicies(),
      lookupServerTargetPoint(v.doctorId, v.targetType, needTerritory)
    ]);
    let territoryOk = null;
    if (needTerritory) {
      const ownerSubIds = normalizeRole(ownerRole) === 'medical_rep'
        ? []
        : await getSubordinateIds(repId).catch(() => []);
      territoryOk = Boolean(v.doctorId) && targetInOwnerTerritory({
        payload: targetPoint.payload,
        ownerId: repId,
        subordinateIds: ownerSubIds,
        target: targetPoint.record
      });
    }
    const decisionCheck = validateVisitDecisions({
      visit: v,
      actorId: req.user.id,
      actorRole: req.user.role,
      ownerId: repId,
      ownerRole,
      existing: existingVisit,
      territoryOk
    });
    if (!decisionCheck.ok) {
      return res.status(decisionCheck.statusCode || 403).json({ error: decisionCheck.error });
    }
    const policyCheck = decisionCheck.idempotentCompleted
      ? { ok: true, gpsStatus: existingVisit.gps_status || 'none', deviceLat: existingVisit.device_lat ?? null, deviceLng: existingVisit.device_lng ?? null, targetLat: existingVisit.target_lat ?? null, targetLng: existingVisit.target_lng ?? null, distanceMeters: existingVisit.distance_meters ?? null }
      : validateVisitAgainstPolicies(v, req.user.role, policies, targetPoint);
    if (!policyCheck.ok) {
      return res.status(policyCheck.statusCode || 422).json({ error: policyCheck.error });
    }
    // Plan approval transitions are the server's: Settings chain, stage
    // approver only, no self-approval, forged approval fields rewritten.
    if (!decisionCheck.idempotentCompleted) {
      const actorSubIds = actorRole === 'medical_rep' ? [] : await getSubordinateIds(req.user.id).catch(() => []);
      const planCheck = validatePlanTransition({
        visit: v, existing: existingVisit,
        actorId: req.user.id, actorRole: req.user.role, actorName: req.user.name,
        ownerId: repId, ownerRole, policies,
        actorSubordinateIds: actorSubIds, ownerManagerId, ownerDmId, dmActive
      });
      if (!planCheck.ok) {
        return res.status(planCheck.statusCode || 403).json({ error: planCheck.error });
      }
      Object.assign(v, planCheck.overrides);
    }
    // The copy the caller started from: the server timestamp it last saw for this row.
    // The server compares against the stored one, so an older copy cannot win.
    // The comparison is made at millisecond precision because that is the precision the
    // API hands out (JSON dates carry milliseconds, the column carries microseconds);
    // without it every copy a client read back would look older than the row it read.
    const rawBaseUpdatedAt = v.serverUpdatedAt || v.updated_at || null;
    const baseUpdatedAt = rawBaseUpdatedAt && !Number.isNaN(Date.parse(String(rawBaseUpdatedAt)))
      ? String(rawBaseUpdatedAt)
      : null;
    const upsertSql = actorRole === 'admin'
      ? `INSERT INTO visits (id, rep_id, doctor_id, target_type, doctor_name, line_id, area_id, visit_date, visit_time, period, visit_type, status, gps_status, device_lat, device_lng, target_lat, target_lng, distance_meters, products, product_ids, comment, plan_id, source, double_with_user_id, double_with_user_ids, plan_stage, plan_approvals, plan_chain, approved_by, giveaway_samples, is_offline, reschedule_history, rejection_reason, rejected_by, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::date, CURRENT_DATE), $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19::jsonb, $20::jsonb, $21, $22, $23, $24, $25::jsonb, $26, $27::jsonb, $28::jsonb, $29, $30::jsonb, $31, $32::jsonb, $33, $34, NOW())
         ON CONFLICT (id) DO UPDATE SET
           doctor_id = EXCLUDED.doctor_id,
           target_type = EXCLUDED.target_type,
           doctor_name = EXCLUDED.doctor_name,
           line_id = EXCLUDED.line_id,
           area_id = EXCLUDED.area_id,
           visit_date = EXCLUDED.visit_date,
           visit_time = EXCLUDED.visit_time,
           period = EXCLUDED.period,
           visit_type = EXCLUDED.visit_type,
           status = EXCLUDED.status,
           gps_status = EXCLUDED.gps_status,
           device_lat = EXCLUDED.device_lat,
           device_lng = EXCLUDED.device_lng,
           target_lat = EXCLUDED.target_lat,
           target_lng = EXCLUDED.target_lng,
           distance_meters = EXCLUDED.distance_meters,
           products = EXCLUDED.products,
           product_ids = EXCLUDED.product_ids,
           comment = EXCLUDED.comment,
           plan_id = EXCLUDED.plan_id,
           source = EXCLUDED.source,
           double_with_user_id = EXCLUDED.double_with_user_id,
           double_with_user_ids = EXCLUDED.double_with_user_ids,
           plan_stage = EXCLUDED.plan_stage,
           plan_approvals = EXCLUDED.plan_approvals,
           plan_chain = EXCLUDED.plan_chain,
           approved_by = EXCLUDED.approved_by,
           giveaway_samples = EXCLUDED.giveaway_samples,
           is_offline = EXCLUDED.is_offline,
           reschedule_history = EXCLUDED.reschedule_history,
           rejection_reason = EXCLUDED.rejection_reason,
           rejected_by = EXCLUDED.rejected_by,
           updated_at = NOW()
         WHERE date_trunc('milliseconds', visits.updated_at) <= COALESCE($35::timestamptz, 'infinity'::timestamptz)
         RETURNING updated_at`
      : `INSERT INTO visits (id, rep_id, doctor_id, target_type, doctor_name, line_id, area_id, visit_date, visit_time, period, visit_type, status, gps_status, device_lat, device_lng, target_lat, target_lng, distance_meters, products, product_ids, comment, plan_id, source, double_with_user_id, double_with_user_ids, plan_stage, plan_approvals, plan_chain, approved_by, giveaway_samples, is_offline, reschedule_history, rejection_reason, rejected_by, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::date, CURRENT_DATE), $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19::jsonb, $20::jsonb, $21, $22, $23, $24, $25::jsonb, $26, $27::jsonb, $28::jsonb, $29, $30::jsonb, $31, $32::jsonb, $33, $34, NOW())
         ON CONFLICT (id) DO UPDATE SET
           doctor_id = EXCLUDED.doctor_id,
           target_type = EXCLUDED.target_type,
           doctor_name = EXCLUDED.doctor_name,
           line_id = EXCLUDED.line_id,
           area_id = EXCLUDED.area_id,
           visit_date = EXCLUDED.visit_date,
           visit_time = EXCLUDED.visit_time,
           period = EXCLUDED.period,
           visit_type = EXCLUDED.visit_type,
           status = EXCLUDED.status,
           gps_status = EXCLUDED.gps_status,
           device_lat = EXCLUDED.device_lat,
           device_lng = EXCLUDED.device_lng,
           target_lat = EXCLUDED.target_lat,
           target_lng = EXCLUDED.target_lng,
           distance_meters = EXCLUDED.distance_meters,
           products = EXCLUDED.products,
           product_ids = EXCLUDED.product_ids,
           comment = EXCLUDED.comment,
           plan_id = EXCLUDED.plan_id,
           source = EXCLUDED.source,
           double_with_user_id = EXCLUDED.double_with_user_id,
           double_with_user_ids = EXCLUDED.double_with_user_ids,
           plan_stage = EXCLUDED.plan_stage,
           plan_approvals = EXCLUDED.plan_approvals,
           plan_chain = EXCLUDED.plan_chain,
           approved_by = EXCLUDED.approved_by,
           giveaway_samples = EXCLUDED.giveaway_samples,
           is_offline = EXCLUDED.is_offline,
           reschedule_history = EXCLUDED.reschedule_history,
           rejection_reason = EXCLUDED.rejection_reason,
           rejected_by = EXCLUDED.rejected_by,
           updated_at = NOW()
         WHERE visits.rep_id = EXCLUDED.rep_id
           AND date_trunc('milliseconds', visits.updated_at) <= COALESCE($35::timestamptz, 'infinity'::timestamptz)
         RETURNING updated_at`;
    const upsertRes = await query(upsertSql, [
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
        policyCheck.deviceLat,
        policyCheck.deviceLng,
        policyCheck.targetLat,
        policyCheck.targetLng,
        policyCheck.distanceMeters,
        JSON.stringify(v.products || []),
        JSON.stringify(v.productIds || []),
        v.comment || null,
        v.planId || null,
        v.source || null,
        v.doubleWithUserId || (Array.isArray(v.doubleWithUserIds) && v.doubleWithUserIds[0]) || null,
        JSON.stringify(Array.isArray(v.doubleWithUserIds) ? v.doubleWithUserIds : (v.doubleWithUserId ? [v.doubleWithUserId] : [])),
        v.planStage || null,
        JSON.stringify(v.planApprovals && typeof v.planApprovals === 'object' ? v.planApprovals : {}),
        Array.isArray(v.planChain) ? JSON.stringify(v.planChain) : null,
        v.approvedBy || null,
        JSON.stringify(v.giveawaySamples ?? []),
        Boolean(v.isOffline),
        JSON.stringify(Array.isArray(v.rescheduleHistory) ? v.rescheduleHistory : []),
        v.rejectionReason || null,
        v.rejectedBy || null,
        baseUpdatedAt
      ]
    );
    const written = upsertRes && Array.isArray(upsertRes.rows) ? upsertRes.rows[0] : null;
    if (!written) {
      // Nothing was written: the row belongs to someone else, or a newer copy is
      // already saved and the guard refused the overwrite.
      const existingRes = await query(`SELECT * FROM visits WHERE id = $1 LIMIT 1`, [String(v.id)]);
      const existing = existingRes && Array.isArray(existingRes.rows) ? existingRes.rows[0] : null;
      if (existing && actorRole !== 'admin' && String(existing.rep_id) !== String(repId)) {
        const outcome = visitUpsertOutcome(0);
        return res.status(outcome.status).json(outcome.body);
      }
      if (existing && baseUpdatedAt) {
        // The caller's copy is older than what is stored. This is a conflict, not a
        // success: answering 200 let the client treat the write as done and drop its
        // copy, and handing back a usable base let it win one round trip later.
        // conflictUpdatedAt is informational, so the caller can show which version
        // won; it is deliberately not the name the caller sends its base under.
        return res.status(409).json({
          error: 'A newer copy of this visit is already saved. Reload and try again.',
          code: 'VISIT_STALE',
          conflictUpdatedAt: existing.updated_at,
          data: existing
        });
      }
      return res.status(409).json({ error: 'Visit was not saved; reload and try again.', code: 'VISIT_NOT_SAVED' });
    }
    return res.json({ ok: true, id: String(v.id), updatedAt: written.updated_at });
  } catch (err) {
    console.error('[State] POST /visits error:', err);
    return res.status(500).json({ error: 'Failed to save visit.' });
  }
});

// Visit records are locked: plans cannot be deleted by their owner and
// completed visits cannot be edited. Deleting any visit is admin-only.
router.delete('/visits/:id', requireAuth, requireRoles(['admin']), async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    if (!id) return res.status(400).json({ error: 'Visit id required.' });
    const role = normalizeRole(req.user.role);
    await query(`DELETE FROM visits WHERE id = $1`, [id]);
    // A deleted visit changes coverage and missed-call reports retroactively, so it leaves a trace
    await writeAuditLog({
      actorId: req.user.id,
      actorEmail: req.user.email,
      actorRole: role,
      action: 'VISIT_DELETED',
      targetType: 'visit',
      targetId: id,
      metadata: {},
      ipAddress: req.ip
    });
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
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      status TEXT NOT NULL DEFAULT 'sent',
      read_by JSONB NOT NULL DEFAULT '[]'::jsonb,
      shared_card JSONB
    )
  `);
  await query(`ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`);
  await query(`
    CREATE TABLE IF NOT EXISTS chat_memberships (
      user_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, conversation_id)
    )
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS chat_channel_names (
      conversation_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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

async function buildChatAccessContext(user) {
  const masterRes = await query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`).catch(() => ({ rows: [] }));
  const payload = masterRes.rows[0]?.payload || {};
  return {
    payload,
    users: Array.isArray(payload.users) ? payload.users : [],
    lines: Array.isArray(payload.productLines) ? payload.productLines : [],
    areas: Array.isArray(payload.areas) ? payload.areas : []
  };
}

// Seed a joined_at row for every current group member and drop rows for
// people who left, so a new/transferred member never sees history from
// before they joined and a returner starts fresh. Runs on chat requests;
// the pair set is small (users x their groups).
async function syncChatMemberships(chatCtx, actor) {
  // Never wipe joined_at rows on an empty/partial master payload.
  if (!chatCtx.users.length || !chatCtx.lines.length) return [];
  const channels = listGroupChannels(chatCtx, actor);
  const userIds = [];
  const convIds = [];
  channels.forEach((c) => c.memberIds.forEach((uid) => { userIds.push(uid); convIds.push(c.id); }));
  if (userIds.length > 0) {
    await query(
      `INSERT INTO chat_memberships (user_id, conversation_id)
       SELECT * FROM unnest($1::text[], $2::text[])
       ON CONFLICT (user_id, conversation_id) DO NOTHING`,
      [userIds, convIds]
    );
    await query(
      `DELETE FROM chat_memberships
       WHERE (user_id, conversation_id) NOT IN (SELECT * FROM unnest($1::text[], $2::text[]))`,
      [userIds, convIds]
    );
  } else {
    await query(`DELETE FROM chat_memberships`);
  }
  return channels;
}

async function chatChannelMeta(userId, channelIds) {
  const [namesRes, joinedRes] = await Promise.all([
    channelIds.length
      ? query(`SELECT conversation_id, name FROM chat_channel_names WHERE conversation_id = ANY($1::text[])`, [channelIds])
      : Promise.resolve({ rows: [] }),
    query(`SELECT conversation_id, joined_at FROM chat_memberships WHERE user_id = $1`, [userId])
  ]);
  const channelNames = {};
  namesRes.rows.forEach((r) => { channelNames[r.conversation_id] = r.name; });
  const joinedAt = {};
  joinedRes.rows.forEach((r) => { joinedAt[r.conversation_id] = new Date(r.joined_at).toISOString(); });
  return { channelNames, joinedAt };
}

router.get('/chat', requireAuth, async (req, res) => {
  try {
    await ensureChatTable();
    const userId = String(req.user.id || '');
    const chatCtx = await buildChatAccessContext(req.user);
    const groupChannels = await syncChatMemberships(chatCtx, req.user);
    const myGroupIds = groupChannels.filter((c) => c.memberIds.includes(userId)).map((c) => c.id);

    // Older-history page for one channel (scroll up).
    const olderConv = String((req.query && req.query.conversationId) || '').trim();
    const beforeRaw = req.query && req.query.before ? Date.parse(req.query.before) : NaN;
    if (olderConv && !isNaN(beforeRaw)) {
      if (!canReadChannel(olderConv, req.user, chatCtx)) {
        return res.status(403).json({ error: 'Access Denied: not a member of this channel' });
      }
      const rowsRes = await query(
        `SELECT cm.id, cm.conversation_id, cm.sender_id, cm.sender_name, cm.sender_role, cm.text, cm.timestamp, cm.status, cm.read_by, cm.shared_card
         FROM chat_messages cm
         LEFT JOIN chat_memberships m ON m.conversation_id = cm.conversation_id AND m.user_id = $3
         WHERE cm.conversation_id = $1 AND cm.timestamp < $2
           AND cm.timestamp >= COALESCE(m.joined_at, '-infinity'::timestamptz)
         ORDER BY cm.timestamp DESC
         LIMIT 100`,
        [olderConv, new Date(beforeRaw).toISOString(), userId]
      );
      return res.json({
        payload: rowsRes.rows.reverse().map(mapChatRow),
        hasMore: rowsRes.rows.length >= 100
      });
    }

    const directRes = await query(
      `SELECT DISTINCT conversation_id FROM chat_messages WHERE conversation_id LIKE 'direct2.%'`
    );
    const myDirectIds = directRes.rows
      .map((r) => String(r.conversation_id || ''))
      .filter((cid) => {
        const parts = parseDirectChannel(cid);
        return parts && parts.includes(userId) && canReadChannel(cid, req.user, chatCtx);
      });
    const channelIds = [...myGroupIds, ...myDirectIds];
    const meta = await chatChannelMeta(userId, channelIds);

    const sinceRaw = req.query && req.query.since ? Number(req.query.since) : 0;
    const metaRes = await query(`
      SELECT EXTRACT(EPOCH FROM GREATEST(
        COALESCE((SELECT MAX(updated_at) FROM chat_messages), '-infinity'::timestamptz),
        COALESCE((SELECT MAX(updated_at) FROM chat_channel_names), '-infinity'::timestamptz)
      )) * 1000 AS max_ms`);
    const maxMs = Math.floor(Number(metaRes.rows[0]?.max_ms || 0));
    if (sinceRaw > 0 && maxMs > 0 && maxMs <= sinceRaw) {
      return res.json({ unchanged: true, updatedAt: new Date(maxMs).toISOString(), channelIds, ...meta });
    }
    if (channelIds.length === 0) {
      return res.json({ payload: [], updatedAt: new Date().toISOString(), channelIds, ...meta });
    }
    // Newest 200 per channel, newest 2000 overall, nothing from before joined_at.
    const rowsRes = await query(
      `SELECT id, conversation_id, sender_id, sender_name, sender_role, text, timestamp, status, read_by, shared_card
       FROM (
         SELECT cm.id, cm.conversation_id, cm.sender_id, cm.sender_name, cm.sender_role, cm.text, cm.timestamp, cm.status, cm.read_by, cm.shared_card,
                ROW_NUMBER() OVER (PARTITION BY cm.conversation_id ORDER BY cm.timestamp DESC) AS rn
         FROM chat_messages cm
         LEFT JOIN chat_memberships m ON m.conversation_id = cm.conversation_id AND m.user_id = $2
         WHERE cm.conversation_id = ANY($1::text[])
           AND cm.timestamp >= COALESCE(m.joined_at, '-infinity'::timestamptz)
       ) recent
       WHERE rn <= 200
       ORDER BY timestamp DESC
       LIMIT 2000`,
      [channelIds, userId]
    );
    return res.json({
      payload: rowsRes.rows.reverse().map(mapChatRow),
      updatedAt: maxMs > 0 ? new Date(maxMs).toISOString() : new Date().toISOString(),
      channelIds,
      ...meta
    });
  } catch (err) {
    console.error('[State] GET /chat error:', err);
    return res.status(500).json({ error: 'Failed to load chat messages.' });
  }
});

// shortcut: in-memory per-instance rate limit; move to DB/Redis if chat
// abuse ever needs a hard cross-instance cap.
const chatSendLog = new Map();
function chatRateLimited(userId) {
  const now = Date.now();
  const log = (chatSendLog.get(userId) || []).filter((t) => now - t < 60000);
  if (log.length >= 20) { chatSendLog.set(userId, log); return true; }
  log.push(now);
  chatSendLog.set(userId, log);
  return false;
}

function sanitizeSharedCard(raw, payload, actor, chatCtx) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (JSON.stringify(raw).length > 2000) return undefined;
  const card = {
    type: 'doctor',
    id: String(raw.id || '').slice(0, 200),
    title: String(raw.title || '').slice(0, 200),
    subtitle: String(raw.subtitle || '').slice(0, 300)
  };
  if (!card.id || !card.title) return undefined;
  const doctors = payload && Array.isArray(payload.doctors) ? payload.doctors : [];
  const doctor = doctors.find((d) => d && String(d.id) === card.id);
  if (!doctor) return undefined;
  if (!isDoctorInSenderScope(doctor, actor, chatCtx)) return 'out_of_scope';
  return sanitizeXssStringsDeep(card);
}

router.post('/chat', requireAuth, async (req, res) => {
  try {
    await ensureChatTable();
    const b = req.body || {};
    const conversationId = String(b.conversationId || '').trim();
    const rawText = String(b.text || '').trim().slice(0, 4000);
    const text = sanitizeXssStringsDeep(rawText).trim();
    if (!conversationId || !text) {
      return res.status(400).json({ error: 'conversationId and text are required.' });
    }
    if (chatRateLimited(String(req.user.id))) {
      return res.status(429).json({ error: 'Too many messages. Wait a minute and try again.' });
    }
    const chatCtx = await buildChatAccessContext(req.user);
    if (!canPostChannel(conversationId, req.user, chatCtx)) {
      return res.status(403).json({ error: 'Access Denied: not a member of this channel' });
    }
    const sharedCard = b.sharedCard ? sanitizeSharedCard(b.sharedCard, chatCtx.payload, req.user, chatCtx) : null;
    if (sharedCard === 'out_of_scope') {
      return res.status(403).json({ error: 'Access Denied: this doctor is outside your scope.' });
    }
    if (sharedCard === undefined) {
      return res.status(400).json({ error: 'Invalid shared card.' });
    }
    await syncChatMemberships(chatCtx, req.user);
    const id = String(b.id || `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`).slice(0, 200);
    const senderId = String(req.user.id);
    const senderName = String(req.user.name || req.user.email || 'Employee');
    const senderRole = String(req.user.role || 'rep');
    const readBy = [senderId];

    const insertRes = await query(
      `INSERT INTO chat_messages (id, conversation_id, sender_id, sender_name, sender_role, text, timestamp, updated_at, status, read_by, shared_card)
       VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW(), 'sent', $7::jsonb, $8::jsonb)
       ON CONFLICT (id) DO NOTHING
       RETURNING id`,
      [id, conversationId, senderId, senderName, senderRole, text, JSON.stringify(readBy), sharedCard ? JSON.stringify(sharedCard) : null]
    );
    if (insertRes.rows.length === 0) {
      const existing = await query(`SELECT sender_id, conversation_id FROM chat_messages WHERE id = $1`, [id]);
      const row = existing.rows[0];
      if (row && String(row.sender_id) === senderId && row.conversation_id === conversationId) {
        return res.json({ ok: true, id, duplicate: true });
      }
      return res.status(409).json({ error: 'Message id already used.' });
    }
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
    const chatCtx = await buildChatAccessContext(req.user);
    if (!canReadChannel(conversationId, req.user, chatCtx)) {
      return res.status(403).json({ error: 'Access Denied: not a member of this channel' });
    }
    const userId = String(req.user.id);
    const isDirect = conversationId.startsWith('direct2.');

    await query(
      `UPDATE chat_messages
       SET read_by = read_by || jsonb_build_array($2),
           status = CASE WHEN $3 THEN 'read' ELSE status END,
           updated_at = NOW()
       WHERE conversation_id = $1 AND sender_id <> $2 AND NOT (read_by ? $2)`,
      [conversationId, userId, isDirect]
    );
    return res.json({ ok: true });
  } catch (err) {
    console.error('[State] POST /chat/read error:', err);
    return res.status(500).json({ error: 'Failed to mark chat messages as read.' });
  }
});

router.post('/chat/rename', requireAuth, async (req, res) => {
  try {
    await ensureChatTable();
    const conversationId = String((req.body && req.body.conversationId) || '').trim();
    const name = sanitizeXssStringsDeep(String((req.body && req.body.name) || '').trim().slice(0, 80)).trim();
    if (!conversationId || !name) {
      return res.status(400).json({ error: 'conversationId and name are required.' });
    }
    const chatCtx = await buildChatAccessContext(req.user);
    if (!isChannelOwner(conversationId, req.user, chatCtx)) {
      return res.status(403).json({ error: 'Access Denied: only a group owner can rename this group' });
    }
    await query(
      `INSERT INTO chat_channel_names (conversation_id, name, updated_by, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (conversation_id) DO UPDATE SET name = EXCLUDED.name, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [conversationId, name, String(req.user.id)]
    );
    return res.json({ ok: true, conversationId, name });
  } catch (err) {
    console.error('[State] POST /chat/rename error:', err);
    return res.status(500).json({ error: 'Failed to rename group.' });
  }
});

router.get('/audit', requireAuth, requireRoles(['admin']), async (_req, res) => {
  try {
    await ensureAppStateTable();
    const masterRes = await query(`SELECT payload, updated_at FROM app_state WHERE key = 'master_data' LIMIT 1`);
    const blob = (masterRes.rows[0] && masterRes.rows[0].payload) || {};
    const masterUpdatedAt = (masterRes.rows[0] && masterRes.rows[0].updated_at) || null;

    async function safeQuery(sql) {
      try {
        const r = await query(sql);
        return { rows: r.rows || [], error: null };
      } catch (err) {
        return { rows: [], error: err && err.message ? err.message : 'Query failed' };
      }
    }

    const [
      usersQ,
      linesQ,
      terrQ,
      docsQ,
      hospQ,
      pharmQ,
      leavesQ,
      expQ,
      svcQ,
      salesCntQ,
      salesMetaQ
    ] = await Promise.all([
      safeQuery(`SELECT id, name, email, role, status, manager_id, line_id FROM users WHERE deleted_at IS NULL`),
      safeQuery(`SELECT id, name, status, line_manager_id FROM product_lines`),
      safeQuery(`SELECT id, name, code, line_id, rep_id, dm_id, bu_id FROM territories`),
      safeQuery(`SELECT id, name, area_id, line_id, rep_id, lat, lng FROM doctors WHERE deleted_at IS NULL`),
      safeQuery(`SELECT id, name, area_id, line_id, rep_id, lat, lng FROM hospitals WHERE deleted_at IS NULL`),
      safeQuery(`SELECT id, name, area_id, line_id, rep_id, lat, lng FROM pharmacies WHERE deleted_at IS NULL`),
      safeQuery(`SELECT * FROM leaves`),
      safeQuery(`SELECT * FROM expenses`),
      safeQuery(`SELECT * FROM services`),
      safeQuery(`SELECT COUNT(*)::int AS cnt FROM distributor_sales_records`),
      safeQuery(`SELECT payload, updated_at FROM app_state WHERE key = 'distributor_sales_meta' LIMIT 1`)
    ]);

    const entities = {
      users: usersQ.error ? { error: usersQ.error } : diffEntity(
        blob.users,
        usersQ.rows.map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
          status: u.status,
          managerId: u.manager_id,
          lineId: u.line_id
        })),
        ['name', 'email', 'role', 'status', 'managerId', 'lineId']
      ),
      productLines: linesQ.error ? { error: linesQ.error } : diffEntity(
        blob.productLines,
        linesQ.rows.map((p) => ({
          id: p.id,
          name: p.name,
          status: p.status,
          lineManagerId: p.line_manager_id
        })),
        ['name', 'status', 'lineManagerId']
      ),
      areas: terrQ.error ? { error: terrQ.error } : diffEntity(
        blob.areas,
        terrQ.rows.map((t) => ({
          id: t.id,
          name: t.name,
          code: t.code,
          lineId: t.line_id,
          repId: t.rep_id,
          dmId: t.dm_id,
          buId: t.bu_id
        })),
        ['name', 'code', 'lineId', 'repId', 'dmId', 'buId']
      ),
      doctors: docsQ.error ? { error: docsQ.error } : diffEntity(
        blob.doctors,
        docsQ.rows.map((d) => ({
          id: d.id,
          name: d.name,
          areaId: d.area_id,
          lineId: d.line_id,
          repId: d.rep_id,
          lat: d.lat,
          lng: d.lng
        })),
        ['name', 'areaId', 'lineId', 'repId', 'lat', 'lng']
      ),
      hospitals: hospQ.error ? { error: hospQ.error } : diffEntity(
        blob.hospitals,
        hospQ.rows.map((h) => ({
          id: h.id,
          name: h.name,
          areaId: h.area_id,
          lineId: h.line_id,
          repId: h.rep_id,
          lat: h.lat,
          lng: h.lng
        })),
        ['name', 'areaId', 'lineId', 'repId', 'lat', 'lng']
      ),
      pharmacies: pharmQ.error ? { error: pharmQ.error } : diffEntity(
        blob.pharmacies,
        pharmQ.rows.map((p) => ({
          id: p.id,
          name: p.name,
          areaId: p.area_id,
          lineId: p.line_id,
          repId: p.rep_id,
          lat: p.lat,
          lng: p.lng
        })),
        ['name', 'areaId', 'lineId', 'repId', 'lat', 'lng']
      ),
      leaves: leavesQ.error ? { error: leavesQ.error } : diffEntity(
        blob.leaves,
        leavesQ.rows.map(mapLeafRow),
        ['userId', 'status', 'startDate', 'endDate']
      ),
      expenses: expQ.error ? { error: expQ.error } : diffEntity(
        blob.expenses,
        expQ.rows.map(mapExpenseRow),
        ['requesterId', 'status', 'amount']
      ),
      services: svcQ.error ? { error: svcQ.error } : diffEntity(
        blob.services,
        svcQ.rows.map(mapServiceRow),
        ['requesterId', 'status', 'cost']
      )
    };

    const metaRow = salesMetaQ.rows[0] || null;
    const metaCount = metaRow && metaRow.payload && typeof metaRow.payload.rowCount === 'number'
      ? metaRow.payload.rowCount
      : null;
    const tableSalesCount = salesCntQ.error ? null : (salesCntQ.rows[0] ? salesCntQ.rows[0].cnt : 0);

    return res.json({
      checkedAt: new Date().toISOString(),
      masterUpdatedAt,
      entities,
      distributorSales: {
        tableRowCount: tableSalesCount,
        metaRowCount: metaCount,
        metaUpdatedAt: metaRow ? metaRow.updated_at : null,
        error: salesCntQ.error || salesMetaQ.error || null
      }
    });
  } catch (err) {
    console.error('[State] GET /audit error:', err);
    return res.status(500).json({ error: 'Failed to run state audit.' });
  }
});

router._testHelpers = {
  scopeMasterPayloadForRead,
  enforceMasterWriteGuards,
  getActorLineSet,
  mapLeafRow,
  mapExpenseRow,
  mapServiceRow
};

module.exports = router;
