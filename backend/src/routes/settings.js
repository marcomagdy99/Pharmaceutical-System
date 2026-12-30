'use strict';
const express = require('express');
const { pool, query } = require('../config/db');
const { requireAuth, requireRoles } = require('../middleware/auth');
const { validateApprovalChainConfig } = require('../utils/policyEngine');
const { normalizeRole } = require('../middleware/auth');
const { scopeCompanySettings } = require('../utils/masterScope');

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
  try {
    const r = await query(
      `SELECT settings, COALESCE(version, 1)::int AS version, updated_at FROM company_settings WHERE id = 'default' LIMIT 1`
    );
    if (r.rows.length > 0) {
      return res.json({
        settings: scopeCompanySettings(r.rows[0].settings || {}, normalizeRole(req.user.role)),
        version: Number(r.rows[0].version || 1),
        updatedAt: r.rows[0].updated_at || null
      });
    }
    const mRes = await query(`SELECT payload->'companySettings' AS settings, updated_at FROM app_state WHERE key = 'master_data' LIMIT 1`);
    return res.json({
      settings: scopeCompanySettings((mRes.rows[0] && mRes.rows[0].settings) || {}, normalizeRole(req.user.role)),
      version: 1,
      updatedAt: (mRes.rows[0] && mRes.rows[0].updated_at) || null
    });
  } catch (err) {
    console.error('[Settings] GET /api/settings error:', err);
    return res.status(500).json({ error: 'Failed to load company settings.' });
  }
});

router.put('/', requireAuth, requireRoles(['admin']), async (req, res) => {
  const client = await pool.connect();
  try {
    const body = req.body || {};
    const nextSettings = body.settings;
    if (!nextSettings || typeof nextSettings !== 'object' || Array.isArray(nextSettings)) {
      return res.status(400).json({ error: 'settings must be a JSON object.' });
    }
    const wf = nextSettings.approvalWorkflows;
    if (wf && typeof wf === 'object') {
      for (const k of ['expenses', 'commercialServices', 'marketingServices', 'leaves']) {
        const cfg = wf[k];
        if (cfg && typeof cfg === 'object') {
          const wfErr = validateApprovalChainConfig(k, cfg);
          if (wfErr) {
            return res.status(400).json({ error: wfErr });
          }
        }
      }
    }
    const expectedVersion = body.version !== undefined ? Number(body.version) : null;
    if (expectedVersion !== null && (!Number.isInteger(expectedVersion) || expectedVersion < 1)) {
      return res.status(400).json({ error: 'version must be a positive integer.' });
    }

    const updatedBy = req.user.email || req.user.id || 'admin';
    await client.query('BEGIN');

    const curRes = await client.query(
      `SELECT settings, COALESCE(version, 1)::int AS version FROM company_settings WHERE id = 'default' FOR UPDATE`
    );
    const currentVersion = curRes.rows.length > 0 ? Number(curRes.rows[0].version || 1) : 1;

    if (expectedVersion !== null && expectedVersion !== currentVersion) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: `Settings version conflict: expected ${expectedVersion}, found ${currentVersion}.`,
        code: 'VERSION_CONFLICT',
        currentVersion
      });
    }

    const nextVersion = curRes.rows.length > 0 ? currentVersion + 1 : 1;
    const up = await client.query(
      `INSERT INTO company_settings (id, settings, version, updated_at)
       VALUES ('default', $1::jsonb, $2, NOW())
       ON CONFLICT (id) DO UPDATE SET settings = EXCLUDED.settings, version = EXCLUDED.version, updated_at = NOW()
       RETURNING settings, version, updated_at`,
      [JSON.stringify(nextSettings), nextVersion]
    );

    const mRes = await client.query(`SELECT payload FROM app_state WHERE key = 'master_data' FOR UPDATE`);
    if (mRes.rows.length > 0) {
      const payload = mRes.rows[0].payload && typeof mRes.rows[0].payload === 'object' ? mRes.rows[0].payload : {};
      payload.companySettings = nextSettings;
      await client.query(
        `UPDATE app_state SET payload = $1::jsonb, updated_at = NOW(), updated_by = $2 WHERE key = 'master_data'`,
        [JSON.stringify(payload), updatedBy]
      );
    }

    await client.query('COMMIT');
    return res.json({
      ok: true,
      settings: up.rows[0].settings,
      version: Number(up.rows[0].version),
      updatedAt: up.rows[0].updated_at
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[Settings] PUT /api/settings error:', err);
    return res.status(500).json({ error: 'Failed to update company settings.' });
  } finally {
    client.release();
  }
});

module.exports = router;
