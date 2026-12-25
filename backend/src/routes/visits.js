const express = require('express');
const crypto = require('crypto');
const { query } = require('../config/db');
const { requireAuth, requireRoles, normalizeRole, getSubordinateIds } = require('../middleware/auth');
const { getCompanyPolicies, validateVisitAgainstPolicies } = require('../utils/policyEngine');
const { summarizeVisitWrite } = require('../utils/visitWrite');
const { isRealCalendarDate } = require('../utils/visitDate');

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
  try {
    const role = req.user.role;
    const limit = Math.max(1, Math.min(parseInt(req.query.limit, 10) || 200, 1000));
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

    if (role === 'admin') {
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
         WHERE rep_id = ANY($1::text[]) OR double_with_user_id = ANY($1::text[])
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
         WHERE rep_id = $1 OR double_with_user_id = $1 OR ($2::text[] IS NOT NULL AND line_id = ANY($2::text[]))
         ORDER BY visit_date DESC, created_at DESC, id DESC
         LIMIT $3 OFFSET $4`,
        [req.user.id, pmLines.length ? pmLines : null, limit, offset]
      );
      return res.json({ data: r.rows });
    }

    if (role === 'medical_rep') {
      const r = await query(
        `SELECT * FROM visits WHERE rep_id = $1 OR double_with_user_id = $1 ORDER BY visit_date DESC, created_at DESC, id DESC LIMIT $2 OFFSET $3`,
        [req.user.id, limit, offset]
      );
      return res.json({ data: r.rows });
    }

    // HR or unrecognized roles cannot read field call records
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
      const allowedStatus = ['planned', 'completed', 'missed', 'pending_approval', 'cancelled'];
      const status = allowedStatus.includes(body.status) ? body.status : 'planned';

      // A malformed date used to reach Postgres and come back as a 500. Date.parse is
      // not enough: it rolls 2026-02-31 over to 3 March and accepts year 0000.
      const visitDate = body.date ? String(body.date).trim() : null;
      if (visitDate && !isRealCalendarDate(visitDate)) {
        return res.status(400).json({ error: 'date must be a real calendar day in YYYY-MM-DD form.' });
      }

      // Look up authoritative target coordinates from DB and pass as 4th argument so geofencing enforces them.
      let targetPoint = null;
      const targetId = body.doctorId ? String(body.doctorId).trim() : '';
      const targetTypeRaw = String(body.targetType || 'doctor').toLowerCase();
      if (targetId) {
        const targetTable = targetTypeRaw === 'hospital'
          ? 'hospitals'
          : targetTypeRaw === 'pharmacy'
            ? 'pharmacies'
            : 'doctors';
        const coordRes = await query(`SELECT lat, lng FROM ${targetTable} WHERE id = $1 LIMIT 1`, [targetId]).catch(() => ({ rows: [] }));
        const row = coordRes.rows && coordRes.rows[0] ? coordRes.rows[0] : null;
        targetPoint = row
          ? { resolved: true, lat: row.lat != null ? Number(row.lat) : null, lng: row.lng != null ? Number(row.lng) : null }
          : { resolved: false, lat: null, lng: null };
      }

      const policies = await getCompanyPolicies();
      const policyCheck = validateVisitAgainstPolicies({ ...body, status }, req.user.role, policies, targetPoint);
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
           giveaway_samples, comment, is_offline, plan_id, source
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, COALESCE($9::date, CURRENT_DATE), $10, $11, $12,
           $13, $14, $15, $16, $17,
           $18, $19, $20, $21, $22,
           $23, $24, $25, $26, $27
         )
         ON CONFLICT (id) DO NOTHING
         RETURNING *`,
        [
          visitId, idempotencyKey, repId, body.doctorId || null, body.targetType || 'doctor', body.doctorName || null,
          body.lineId || null, body.areaId || null, visitDate, body.time || null, body.period || null, body.visitType || 'single',
          body.doubleWithUserId || null, status, policyCheck.gpsStatus, body.deviceLat ?? null, body.deviceLng ?? null,
          (targetPoint && targetPoint.resolved) ? targetPoint.lat : null,
          (targetPoint && targetPoint.resolved) ? targetPoint.lng : null,
          policyCheck.distanceMeters,
          JSON.stringify(body.products || []), JSON.stringify(body.productIds || []),
          JSON.stringify(body.giveawaySamples || []), body.comment || null, Boolean(body.isOffline),
          body.planId || null, body.source || null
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
