'use strict';
const express = require('express');
const { query } = require('../config/db');
const { requireAuth, requireRoles, normalizeRole, getSubordinateIds } = require('../middleware/auth');
const { getSalesPage, saveSalesRows } = require('../utils/salesStore');
const { assertSalesPayload, filterSalesRowsForActor } = require('../utils/salesPayload');
const { resolveActorLineIds } = require('../utils/actorLines');

const router = express.Router();
const BATCH_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

router.get('/', requireAuth, async (req, res) => {
  try {
    const role = normalizeRole(req.user.role);
    if (role === 'hr') {
      return res.status(403).json({ error: 'Access Denied: HR cannot access commercial sales records.' });
    }

    const filters = {
      month: req.query && req.query.month ? String(req.query.month).trim() : '',
      distributorId: req.query && req.query.distributor ? String(req.query.distributor).trim() : '',
      lineId: req.query && req.query.line ? String(req.query.line).trim() : '',
      cursor: req.query && req.query.cursor ? String(req.query.cursor).trim() : '',
      limit: req.query ? req.query.limit : undefined
    };

    if (role !== 'admin') {
      const masterRes = await query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
      const master = (masterRes.rows[0] && masterRes.rows[0].payload) || {};
      const actorLineSet = resolveActorLineIds(req.user, master);
      if (['business_unit', 'line_manager', 'product_manager'].includes(role)) {
        filters.lineIds = Array.from(actorLineSet);
      } else {
        const subIds = await getSubordinateIds(req.user.id);
        filters.teamIds = Array.from(new Set([String(req.user.id), ...subIds.map(String)]));
      }
    }

    const page = await getSalesPage(filters);
    return res.json(page);
  } catch (err) {
    console.error('[Sales] GET /api/sales error:', err);
    return res.status(500).json({ error: 'Failed to load sales page.' });
  }
});

router.post('/batch', requireAuth, requireRoles(['admin', 'business_unit', 'line_manager', 'product_manager']), async (req, res) => {
  try {
    const batchId = req.body && typeof req.body.batchId === 'string' ? req.body.batchId.trim() : '';
    if (!BATCH_ID_RE.test(batchId)) {
      return res.status(400).json({ error: 'Invalid or missing batchId (8-64 alphanumeric, _ or - chars).' });
    }
    const rows = req.body ? req.body.rows : null;
    if (!Array.isArray(rows)) {
      return res.status(400).json({ error: 'rows must be an array.' });
    }
    const check = assertSalesPayload(rows);
    if (!check.ok) {
      return res.status(400).json({ error: 'Sales payload rejected', reason: check.reason });
    }

    const role = normalizeRole(req.user.role);
    let rowsToInsert = rows;
    let outOfScope = 0;
    if (role !== 'admin') {
      const [subIds, masterRes] = await Promise.all([
        getSubordinateIds(req.user.id),
        query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`)
      ]);
      const master = (masterRes.rows[0] && masterRes.rows[0].payload) || {};
      const actorLineIds = Array.from(resolveActorLineIds(req.user, master));
      const scoped = filterSalesRowsForActor(rows, req.user, role, subIds, actorLineIds);
      rowsToInsert = scoped.kept;
      outOfScope = scoped.dropped.length;
    }

    const stamped = rowsToInsert.map((r) => ({ ...r, batchId: r.batchId || batchId }));
    const updatedBy = req.user.email || req.user.id || 'system';
    const result = await saveSalesRows(stamped, 'append', updatedBy, { batchId, isFinal: true });
    return res.json({
      ok: true,
      batchId,
      inserted: result.inserted || 0,
      skipped: result.skipped || 0,
      outOfScope,
      updatedAt: result.updatedAt || null
    });
  } catch (err) {
    console.error('[Sales] POST /api/sales/batch error:', err);
    return res.status(500).json({ error: 'Failed to ingest sales batch.' });
  }
});

router.delete('/batch/:batchId', requireAuth, requireRoles(['admin']), async (req, res) => {
  try {
    const batchId = req.params && typeof req.params.batchId === 'string' ? req.params.batchId.trim() : '';
    if (!BATCH_ID_RE.test(batchId)) {
      return res.status(400).json({ error: 'Invalid batchId (8-64 alphanumeric, _ or - chars).' });
    }
    const delRes = await query(`DELETE FROM distributor_sales_records WHERE batch_id = $1`, [batchId]);
    const deleted = delRes.rowCount || 0;
    const cntRes = await query(`SELECT COUNT(*)::int AS cnt FROM distributor_sales_records`);
    const rowCount = cntRes.rows[0] ? Number(cntRes.rows[0].cnt || 0) : 0;
    const updatedBy = req.user.email || req.user.id || 'system';
    const up = await query(
      `INSERT INTO app_state (key, payload, updated_at, updated_by)
       VALUES ('distributor_sales_meta', $1::jsonb, NOW(), $2)
       ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW(), updated_by = EXCLUDED.updated_by
       RETURNING updated_at`,
      [JSON.stringify({ rowCount }), updatedBy]
    );
    return res.json({
      ok: true,
      batchId,
      deleted,
      rowCount,
      updatedAt: up.rows[0] ? up.rows[0].updated_at : null
    });
  } catch (err) {
    console.error('[Sales] DELETE /api/sales/batch/:batchId error:', err);
    return res.status(500).json({ error: 'Failed to delete sales batch.' });
  }
});

module.exports = router;
