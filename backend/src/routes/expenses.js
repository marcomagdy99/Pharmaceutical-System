// Not called by the web client. The client writes app_state.master_data through js/firebase-sync.js,
// and the guards for that path are in backend/src/routes/state.js. Keep these rules in sync with
// state.js, or delete this file as part of the migration.

const express = require('express');
const crypto = require('crypto');
const { pool, query, writeAuditLog } = require('../config/db');
const { requireAuth, requireRoles, getSubordinateIds } = require('../middleware/auth');
const { getCompanyPolicies, resolveInitialWorkflowState } = require('../utils/policyEngine');

const router = express.Router();

const ALLOWED_EXPENSE_TRANSITIONS = {
  pending_dm: ['pending_lm', 'pending_bu', 'pending_hr', 'approved', 'rejected'],
  pending_lm: ['pending_bu', 'pending_hr', 'approved', 'rejected'],
  pending_bu: ['pending_hr', 'approved', 'rejected'],
  pending_hr: ['approved', 'rejected'],
  approved: ['disbursed', 'rejected'],
  disbursed: [],
  rejected: [],
  cancelled: []
};

router.get('/', requireAuth, async (req, res) => {
  try {
    const role = req.user.role;
    if (role === 'admin' || role === 'hr') {
      const r = await query(`SELECT * FROM expenses ORDER BY expense_date DESC, created_at DESC LIMIT 500`);
      return res.json({ data: r.rows });
    }
    if (role === 'general_manager' || role === 'business_unit' || role === 'line_manager' || role === 'district_manager') {
      const subIds = await getSubordinateIds(req.user.id);
      const allowed = [req.user.id, ...subIds];
      const r = await query(
        `SELECT * FROM expenses WHERE requester_id = ANY($1::text[]) ORDER BY expense_date DESC, created_at DESC LIMIT 500`,
        [allowed]
      );
      return res.json({ data: r.rows });
    }
    if (role === 'product_manager') {
      const r = await query(
        `SELECT * FROM expenses WHERE requester_id = $1 ORDER BY expense_date DESC LIMIT 200`,
        [req.user.id]
      );
      return res.json({ data: r.rows });
    }
    const r = await query(`SELECT * FROM expenses WHERE requester_id = $1 ORDER BY expense_date DESC LIMIT 200`, [req.user.id]);
    return res.json({ data: r.rows });
  } catch (err) {
    console.error('[Expenses] GET error:', err);
    return res.status(500).json({ error: 'Failed to load expenses.' });
  }
});

router.post(
  '/',
  requireAuth,
  requireRoles(['admin', 'business_unit', 'line_manager', 'district_manager', 'medical_rep', 'product_manager', 'hr']),
  async (req, res) => {
    try {
      const body = req.body || {};
      const category = String(body.category || '').trim();
      const amount = Number(body.amount || 0);
      const expenseDate = String(body.date || '').trim();
      const receiptUrl = body.receiptUrl ? String(body.receiptUrl).trim() : null;
      const notes = String(body.notes || '').trim().slice(0, 1000);

      if (!category || !Number.isFinite(amount) || amount <= 0 || amount > 1000000) {
        return res.status(400).json({ error: 'Valid category and amount (1..1,000,000) are required.' });
      }
      if (expenseDate && !/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) {
        return res.status(400).json({ error: 'Expense date must be in YYYY-MM-DD format.' });
      }
      if (receiptUrl && !/^https?:\/\//i.test(receiptUrl)) {
        return res.status(400).json({ error: 'receiptUrl must be a valid HTTP/HTTPS storage URL.' });
      }

      const policies = await getCompanyPolicies();
      const wf = resolveInitialWorkflowState('expenses', req.user.role, amount, policies);
      const initialStatus = wf.initialStatus;

      const id = `exp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const inserted = await query(
        `INSERT INTO expenses (id, requester_id, line_id, area_id, category, amount, expense_date, status, receipt_url, notes)
         VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::date, CURRENT_DATE), $8, $9, $10)
         RETURNING *`,
        [id, req.user.id, body.lineId || req.user.line_id || null, body.areaId || req.user.area_id || null, category, amount, expenseDate || null, initialStatus, receiptUrl, notes]
      );

      return res.status(201).json({ data: inserted.rows[0] });
    } catch (err) {
      console.error('[Expenses] POST error:', err);
      return res.status(500).json({ error: 'Failed to submit expense claim.' });
    }
  }
);

router.put('/:id/decision', requireAuth, async (req, res) => {
  const role = req.user.role;
  if (role === 'general_manager') {
    return res.status(403).json({ error: 'Access Denied: General Manager is view-only and cannot act on expenses.' });
  }
  if (!['admin', 'hr', 'business_unit', 'line_manager', 'district_manager'].includes(role)) {
    return res.status(403).json({ error: 'Access Denied: Approvers only.' });
  }

  const action = String(req.body?.action || '').toLowerCase();
  const rejectionReason = String(req.body?.rejectionReason || '').trim().slice(0, 500);
  if (!['approve', 'reject', 'disburse'].includes(action)) {
    return res.status(400).json({ error: 'Action must be "approve", "reject", or "disburse".' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const eRes = await client.query(`SELECT * FROM expenses WHERE id = $1 FOR UPDATE`, [req.params.id]);
    const exp = eRes.rows[0];
    if (!exp) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Expense claim not found.' });
    }

    // Strict Zero Self-Approval & Self-Disbursement even for Admin/HR
    if (exp.requester_id === req.user.id) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Self-approval or self-disbursement is strictly forbidden.' });
    }

    if (action === 'disburse') {
      if (role !== 'hr' && role !== 'admin') {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Only HR or Admin can disburse approved expenses.' });
      }
      if (exp.status !== 'approved' || !(ALLOWED_EXPENSE_TRANSITIONS[exp.status] || []).includes('disbursed')) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Invalid state transition: only approved expenses can be disbursed.' });
      }
      const upd = await client.query(`UPDATE expenses SET status = 'disbursed', updated_at = NOW() WHERE id = $1 RETURNING *`, [exp.id]);
      await client.query('COMMIT');
      await writeAuditLog({
        actorId: req.user.id, actorEmail: req.user.email, actorRole: role,
        action: 'EXPENSE_DISBURSED', targetType: 'expense', targetId: exp.id, ipAddress: req.ip
      });
      return res.json({ data: upd.rows[0] });
    }

    if (action === 'reject') {
      if (!(ALLOWED_EXPENSE_TRANSITIONS[exp.status] || []).includes('rejected') || (exp.status === 'approved' && role !== 'admin' && role !== 'hr')) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: `Invalid state transition: cannot reject ${exp.status} expense.` });
      }
      if (role !== 'admin' && role !== 'hr') {
        const subIds = await getSubordinateIds(req.user.id);
        if (!subIds.includes(exp.requester_id)) {
          await client.query('ROLLBACK');
          return res.status(403).json({ error: 'Access Denied: Expense requester is outside your hierarchy.' });
        }
      }
      const upd = await client.query(
        `UPDATE expenses SET status = 'rejected', rejection_reason = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
        [rejectionReason || null, exp.id]
      );
      await client.query('COMMIT');
      await writeAuditLog({
        actorId: req.user.id, actorEmail: req.user.email, actorRole: role,
        action: 'EXPENSE_REJECTED', targetType: 'expense', targetId: exp.id, ipAddress: req.ip
      });
      return res.json({ data: upd.rows[0] });
    }

    // Approve action
    if (!String(exp.status).startsWith('pending_')) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Invalid state transition: cannot approve expense in status ${exp.status}.` });
    }

    if (role !== 'admin' && role !== 'hr') {
      const subIds = await getSubordinateIds(req.user.id);
      if (!subIds.includes(exp.requester_id)) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Access Denied: Expense requester is outside your hierarchy.' });
      }
    }

    const policies = await getCompanyPolicies();
    const expCfg = (policies.approvalWorkflows && policies.approvalWorkflows.expenses) || {};
    const buThreshold = Number(expCfg.buThreshold || 0);
    const needsBu = Boolean(expCfg.requireBU || (expCfg.buThresholdEnabled && Number(exp.amount) > buThreshold));

    let nextStatus = null;
    if (role === 'district_manager' && exp.status === 'pending_dm') {
      nextStatus = expCfg.requireLM !== false ? 'pending_lm' : (needsBu ? 'pending_bu' : 'pending_hr');
    } else if (role === 'line_manager' && exp.status === 'pending_lm') {
      nextStatus = needsBu ? 'pending_bu' : 'pending_hr';
    } else if (role === 'business_unit' && exp.status === 'pending_bu') {
      nextStatus = 'pending_hr';
    } else if ((role === 'hr' && exp.status === 'pending_hr') || role === 'admin') {
      nextStatus = 'approved';
    }

    if (!nextStatus || !(ALLOWED_EXPENSE_TRANSITIONS[exp.status] || []).includes(nextStatus)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Invalid state transition or insufficient tier for current status.' });
    }

    const upd = await client.query(`UPDATE expenses SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`, [nextStatus, exp.id]);
    await client.query('COMMIT');
    await writeAuditLog({
      actorId: req.user.id, actorEmail: req.user.email, actorRole: role,
      action: 'EXPENSE_APPROVED', targetType: 'expense', targetId: exp.id,
      metadata: { from: exp.status, to: nextStatus }, ipAddress: req.ip
    });
    return res.json({ data: upd.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[Expenses] Decision error:', err);
    return res.status(500).json({ error: 'Failed to process expense decision.' });
  } finally {
    client.release();
  }
});

module.exports = router;
