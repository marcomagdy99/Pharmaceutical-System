const express = require('express');
const crypto = require('crypto');
const { query } = require('../config/db');
const { requireAuth, requireRoles, normalizeRole, getSubordinateIds } = require('../middleware/auth');
const { getCompanyPolicies, validateVisitAgainstPolicies } = require('../utils/policyEngine');
const { ensureVisitColumns } = require('../utils/schemaEnsure');
const { summarizeVisitWrite } = require('../utils/visitWrite');
const { isRealCalendarDate } = require('../utils/visitDate');
const { validateVisitDecisions, targetInOwnerTerritory, validatePlanTransition } = require('../utils/visitDecisions');
const { purgeExpiredPlannedVisits } = require('../utils/visitExpiry');

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
  try {
    // Expired approved plans are deleted, not hidden (Marco, 2026-12-30).
    try {
      const policies = await getCompanyPolicies();
      await purgeExpiredPlannedVisits(query, policies.plannedExpiryDays);
    } catch (purgeErr) {
      console.warn('[Visits] expired planned purge failed:', purgeErr && purgeErr.message);
    }
    const role = req.user.role;
    const limit = Math.max(1, Math.min(parseInt(req.query.limit, 10) || 200, 1000));
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

    // HR reads and exports all visits (Marco, 2026-12-30); HR never writes.
    if (role === 'admin' || role === 'hr') {
      const r = await query(
        `SELECT * FROM visits ORDER BY visit_date DESC, created_at DESC, id DESC LIMIT $1 OFFSET $2`,
        [limit, offset]
      );
      return res.json({ data: r.rows });
    }

    if (role === 'general_manager' || role === 'business_unit' || role === 'line_manager' || role === 'district_manager') {
      const subIds = await getSubordinateIds(req.user.id);
      const allowed = [req.user.id, ...subIds];
      const r = await query(
        `SELECT * FROM visits
         WHERE rep_id = ANY($1::text[]) OR double_with_user_id = ANY($1::text[]) OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(COALESCE(double_with_user_ids, '[]'::jsonb)) AS c(id) WHERE c.id = ANY($1::text[]))
         ORDER BY visit_date DESC, created_at DESC, id DESC
         LIMIT $2 OFFSET $3`,
        [allowed, limit, offset]
      );
      return res.json({ data: r.rows });
    }

    if (role === 'product_manager') {
      const pmLines = Array.isArray(req.user.line_ids) ? req.user.line_ids : (req.user.line_id ? [req.user.line_id] : []);
      const r = await query(
        `SELECT * FROM visits
         WHERE rep_id = $1 OR double_with_user_id = $1 OR double_with_user_ids @> to_jsonb($1::text) OR ($2::text[] IS NOT NULL AND line_id = ANY($2::text[]))
         ORDER BY visit_date DESC, created_at DESC, id DESC
         LIMIT $3 OFFSET $4`,
        [req.user.id, pmLines.length ? pmLines : null, limit, offset]
      );
      return res.json({ data: r.rows });
    }

    if (role === 'medical_rep') {
      const r = await query(
        `SELECT * FROM visits WHERE rep_id = $1 OR double_with_user_id = $1 OR double_with_user_ids @> to_jsonb($1::text) ORDER BY visit_date DESC, created_at DESC, id DESC LIMIT $2 OFFSET $3`,
        [req.user.id, limit, offset]
      );
      return res.json({ data: r.rows });
    }

    // Unrecognized roles cannot read field call records
    return res.status(403).json({ error: 'Access Denied for visits.' });
  } catch (err) {
    console.error('[Visits] GET error:', err);
    return res.status(500).json({ error: 'Failed to load visits.' });
  }
});

router.post(
  '/',
  requireAuth,
  requireRoles(['admin', 'business_unit', 'line_manager', 'product_manager', 'district_manager', 'medical_rep']),
  async (req, res) => {
    try {
      const body = req.body || {};
      const repId = req.user.role === 'medical_rep' ? req.user.id : (body.repId || req.user.id);

      // Verify manager hierarchy if creating for another rep
      if (repId !== req.user.id && req.user.role !== 'admin') {
        const subIds = await getSubordinateIds(req.user.id);
        if (!subIds.includes(repId)) {
          return res.status(403).json({ error: 'Cannot create visit outside your reporting hierarchy.' });
        }
      }

      const idempotencyKey = body.idempotencyKey ? String(body.idempotencyKey).trim() : null;
      if (idempotencyKey) {
        const existing = await query(`SELECT * FROM visits WHERE idempotency_key = $1 AND rep_id = $2 LIMIT 1`, [idempotencyKey, repId]);
        if (existing.rows[0]) {
          return res.status(200).json({ data: existing.rows[0], deduplicated: true });
        }
      }

      const visitId = body.id || `v_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const allowedStatus = ['planned', 'completed', 'missed', 'pending_approval', 'approved', 'rejected', 'cancelled'];
      const status = body.status ? String(body.status).toLowerCase() : 'planned';
      if (!allowedStatus.includes(status)) {
        return res.status(400).json({ error: `status must be one of: ${allowedStatus.join(', ')}.` });
      }

      // A malformed date used to reach Postgres and come back as a 500. Date.parse is
      // not enough: it rolls 2026-02-31 over to 3 March and accepts year 0000.
      const visitDate = body.date ? String(body.date).trim() : null;
      if (visitDate && !isRealCalendarDate(visitDate)) {
        return res.status(400).json({ error: 'date must be a real calendar day in YYYY-MM-DD form.' });
      }

      // Look up the authoritative target (coordinates for geofencing,
      // territory fields for Marco's visit rules) from the Directory.
      let targetPoint = null;
      let targetRecord = null;
      let masterPayload = null;
      const targetId = body.doctorId ? String(body.doctorId).trim() : '';
      const targetTypeRaw = String(body.targetType || 'doctor').toLowerCase();
      const tableOrder = targetTypeRaw === 'pharmacy'
        ? ['pharmacies', 'doctors', 'hospitals']
        : targetTypeRaw === 'hospital'
          ? ['hospitals', 'doctors', 'pharmacies']
          : ['doctors', 'pharmacies', 'hospitals'];
      if (targetId) {
        for (const tbl of tableOrder) {
          const coordRes = await query(`SELECT lat, lng, rep_id, area_id, line_id FROM ${tbl} WHERE id = $1 LIMIT 1`, [targetId]).catch(() => ({ rows: [] }));
          const row = coordRes.rows && coordRes.rows[0] ? coordRes.rows[0] : null;
          if (!row) continue;
          targetRecord = { id: targetId, repId: row.rep_id || null, areaId: row.area_id || null, lineId: row.line_id || null, lat: row.lat, lng: row.lng };
          break;
        }
        const mRes = await query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`).catch(() => ({ rows: [] }));
        masterPayload = mRes.rows && mRes.rows[0] && mRes.rows[0].payload;
        if (masterPayload && typeof masterPayload === 'object') {
          for (const coll of tableOrder) {
            const list = Array.isArray(masterPayload[coll]) ? masterPayload[coll] : [];
            const match = list.find((item) => item && String(item.id) === targetId);
            if (match) { targetRecord = match; break; }
          }
        } else {
          masterPayload = null;
        }
        targetPoint = targetRecord
          ? { resolved: true, lat: targetRecord.lat != null ? Number(targetRecord.lat) : null, lng: targetRecord.lng != null ? Number(targetRecord.lng) : null }
          : { resolved: false, lat: null, lng: null };
      }

      const policies = await getCompanyPolicies();
      await ensureVisitColumns().catch(() => {});
      const existingById = body.id
        ? await query(`SELECT * FROM visits WHERE id = $1 LIMIT 1`, [String(body.id)]).catch(() => ({ rows: [] }))
        : { rows: [] };
      const existingVisit = existingById.rows[0] || null;
      let ownerRole = repId === req.user.id ? req.user.role : 'medical_rep';
      if (repId !== req.user.id) {
        const ownerRes = await query(`SELECT role FROM users WHERE id = $1 LIMIT 1`, [repId]).catch(() => ({ rows: [] }));
        if (ownerRes.rows[0]) ownerRole = ownerRes.rows[0].role;
      }
      const targetChanged = !existingVisit || String(existingVisit.doctor_id || '') !== targetId;
      let territoryOk = null;
      if (normalizeRole(req.user.role) !== 'admin' && targetChanged) {
        const ownerSubIds = normalizeRole(ownerRole) === 'medical_rep'
          ? []
          : await getSubordinateIds(repId).catch(() => []);
        territoryOk = Boolean(targetId) && targetInOwnerTerritory({
          payload: masterPayload,
          ownerId: repId,
          subordinateIds: ownerSubIds,
          target: targetRecord
        });
      }
      const decisionCheck = validateVisitDecisions({
        visit: { ...body, status },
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
      // New plan approval state comes from admin Settings, not the client
      // claim; forged approvedBy/planApprovals are cleared by the guard.
      let planStage = body.planStage || null;
      let effectiveStatus = status;
      if (!existingVisit) {
        const planCheck = validatePlanTransition({
          visit: { ...body, status }, existing: null,
          actorId: req.user.id, actorRole: req.user.role, actorName: req.user.name,
          ownerId: repId, ownerRole, policies,
          actorSubordinateIds: [], ownerManagerId: null, ownerDmId: null, dmActive: null
        });
        if (!planCheck.ok) {
          return res.status(planCheck.statusCode || 403).json({ error: planCheck.error });
        }
        Object.assign(body, planCheck.overrides);
        effectiveStatus = body.status || status;
        planStage = body.planStage || null;
      }
      const policyCheck = decisionCheck.idempotentCompleted
        ? { ok: true, gpsStatus: existingVisit.gps_status || 'none', distanceMeters: existingVisit.distance_meters ?? null }
        : validateVisitAgainstPolicies({ ...body, status: effectiveStatus }, req.user.role, policies, targetPoint);
      if (!policyCheck.ok) {
        return res.status(policyCheck.statusCode || 422).json({ error: policyCheck.error });
      }

      // Authoritative Server Time: created_at / updated_at set by PostgreSQL NOW(), never client clock
      const inserted = await query(
        `INSERT INTO visits (
           id, idempotency_key, rep_id, doctor_id, target_type, doctor_name,
           line_id, area_id, visit_date, visit_time, period, visit_type,
           double_with_user_id, status, gps_status, device_lat, device_lng,
           target_lat, target_lng, distance_meters, products, product_ids,
           giveaway_samples, comment, is_offline, plan_id, source,
           double_with_user_ids, plan_stage, plan_approvals, plan_chain, approved_by, reschedule_history, rejection_reason, rejected_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, COALESCE($9::date, CURRENT_DATE), $10, $11, $12,
           $13, $14, $15, $16, $17,
           $18, $19, $20, $21, $22,
           $23, $24, $25, $26, $27,
           $28, $29, $30, $31, $32, $33, $34, $35
         )
         ON CONFLICT (id) DO NOTHING
         RETURNING *`,
        [
          visitId, idempotencyKey, repId, body.doctorId || null, body.targetType || 'doctor', body.doctorName || null,
          body.lineId || null, body.areaId || null, visitDate, body.time || null, body.period || null, body.visitType || 'single',
          body.doubleWithUserId || (Array.isArray(body.doubleWithUserIds) && body.doubleWithUserIds[0]) || null, effectiveStatus, policyCheck.gpsStatus, body.deviceLat ?? null, body.deviceLng ?? null,
          (targetPoint && targetPoint.resolved) ? targetPoint.lat : null,
          (targetPoint && targetPoint.resolved) ? targetPoint.lng : null,
          policyCheck.distanceMeters,
          JSON.stringify(body.products || []), JSON.stringify(body.productIds || []),
          JSON.stringify(body.giveawaySamples ?? []), body.comment || null, Boolean(body.isOffline),
          body.planId || null, body.source || null,
          JSON.stringify(Array.isArray(body.doubleWithUserIds) ? body.doubleWithUserIds : (body.doubleWithUserId ? [body.doubleWithUserId] : [])),
          planStage,
          JSON.stringify(body.planApprovals && typeof body.planApprovals === 'object' ? body.planApprovals : {}),
          Array.isArray(body.planChain) ? JSON.stringify(body.planChain) : null,
          body.approvedBy || null,
          JSON.stringify(Array.isArray(body.rescheduleHistory) ? body.rescheduleHistory : []),
          body.rejectionReason || null,
          body.rejectedBy || null
        ]
      );

      let existingRow = null;
      if (!inserted.rows[0]) {
        const existingRes = await query(`SELECT * FROM visits WHERE id = $1 LIMIT 1`, [visitId]);
        existingRow = existingRes.rows[0] || null;
        if (existingRow && normalizeRole(req.user.role) !== 'admin' && String(existingRow.rep_id || '') !== String(repId)) {
          return res.status(409).json({
            error: 'Visit ID already belongs to another representative.',
            code: 'VISIT_REP_MISMATCH'
          });
        }
      }
      const outcome = summarizeVisitWrite(inserted.rows[0] || null, existingRow);
      return res.status(outcome.status).json(outcome.body);
    } catch (err) {
      console.error('[Visits] POST error:', err);
      return res.status(500).json({ error: 'Failed to save visit.' });
    }
  }
);

module.exports = router;
