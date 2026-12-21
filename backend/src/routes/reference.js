'use strict';
const express = require('express');
const { query } = require('../config/db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

const ENTITY_CONFIG = Object.freeze({
  productLines: {
    table: 'product_lines',
    softDelete: false,
    columns: 'id, name, name_ar, status, call_frequency, products, line_manager_id',
    orderBy: 'name ASC'
  },
  areas: {
    table: 'territories',
    softDelete: false,
    columns: 'id, name, code, line_id, rep_id, dm_id, bu_id, bricks',
    orderBy: 'name ASC'
  },
  doctors: {
    table: 'doctors',
    softDelete: true,
    columns: 'id, name, specialty, class, clinic_address, area_id, line_id, rep_id, lat, lng',
    orderBy: 'name ASC'
  },
  hospitals: {
    table: 'hospitals',
    softDelete: true,
    columns: 'id, name, address, area_id, line_id, rep_id, lat, lng',
    orderBy: 'name ASC'
  },
  pharmacies: {
    table: 'pharmacies',
    softDelete: true,
    columns: 'id, name, address, area_id, line_id, rep_id, lat, lng',
    orderBy: 'name ASC'
  }
});

router.get('/:entity', requireAuth, async (req, res) => {
  try {
    const entity = String(req.params.entity || '').trim();
    const cfg = ENTITY_CONFIG[entity];
    if (!cfg) {
      return res.status(400).json({
        error: `Invalid reference entity "${entity}". Allowed: ${Object.keys(ENTITY_CONFIG).join(', ')}.`
      });
    }

    const whereSql = cfg.softDelete ? ' WHERE deleted_at IS NULL' : '';
    const rawLimit = Number(req.query && req.query.limit);
    const safeLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 1000) : 500;
    const safeOffset = Math.max(0, parseInt(req.query && req.query.offset, 10) || 0);

    const [countRes, rowsRes] = await Promise.all([
      query(`SELECT COUNT(*)::int AS cnt FROM ${cfg.table}${whereSql}`),
      query(
        `SELECT ${cfg.columns} FROM ${cfg.table}${whereSql} ORDER BY ${cfg.orderBy} LIMIT $1 OFFSET $2`,
        [safeLimit, safeOffset]
      )
    ]);

    return res.json({
      entity,
      totalRows: countRes.rows[0] ? Number(countRes.rows[0].cnt || 0) : 0,
      rows: rowsRes.rows || []
    });
  } catch (err) {
    console.error('[Reference] GET /api/reference/:entity error:', err);
    return res.status(500).json({ error: 'Failed to load reference data.' });
  }
});

module.exports = router;
