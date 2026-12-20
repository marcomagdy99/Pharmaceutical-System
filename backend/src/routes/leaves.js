// Not called by the web client. The client writes app_state.master_data through js/firebase-sync.js,
// and the guards for that path are in backend/src/routes/state.js. Keep these rules in sync with
// state.js, or delete this file as part of the migration.

const express = require('express');
const crypto = require('crypto');
const { pool, query, writeAuditLog } = require('../config/db');
const { requireAuth, getSubordinateIds } = require('../middleware/auth');
const { getCompanyPolicies, resolveInitialWorkflowState } = require('../utils/policyEngine');
const { computeLeaveDays, computeLeaveBalance, resolveLeaveDecisionStage } = require('../utils/leaveBalance');

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
  try {
    const role = req.user.role;
    let rows = [];
    let scopedUserIds = [];
    if (role === 'admin' || role === 'hr') {
      const r = await query(`SELECT * FROM leaves ORDER BY start_date DESC, created_at DESC LIMIT 500`);
      rows = r.rows;
      scopedUserIds = Array.from(new Set(rows.map((x) => x.user_id).filter(Boolean)));
    } else if (role === 'general_manager' || role === 'business_unit' || role === 'line_manager' || role === 'district_manager') {
      const subIds = await getSubordinateIds(req.user.id);
      const allowed = [req.user.id, ...subIds];
      const r = await query(
        `SELECT * FROM leaves WHERE user_id = ANY($1::text[]) ORDER BY start_date DESC, created_at DESC LIMIT 500`,
        [allowed]
      );
      rows = r.rows;
      scopedUserIds = allowed;
    } else {
      const r = await query(
        `SELECT * FROM leaves WHERE user_id = $1 ORDER BY start_date DESC, created_at DESC LIMIT 200`,
        [req.user.id]
      );
      rows = r.rows;
      scopedUserIds = [req.user.id];
    }

    const balances = {};
    if (scopedUserIds.length > 0) {
      const uRes = await query(
        `SELECT id, leave_balance FROM users WHERE id = ANY($1::text[]) AND deleted_at IS NULL`,
        [scopedUserIds]
      ).catch(() => ({ rows: [] }));
      const currentYear = new Date().getUTCFullYear();
      for (const u of uRes.rows) {
        const entitlements = (u.leave_balance && typeof u.leave_balance === 'object')
          ? u.leave_balance
          : { annual: 21, casual: 6, sick: 7 };
        const userApproved = rows.filter((lv) => lv.user_id === u.id && String(lv.status).toLowerCase() === 'approved');
        balances[u.id] = computeLeaveBalance(entitlements, userApproved, currentYear);
      }
    }
    return res.json({ data: rows, balances });
  } catch (err) {
    console.error('[Leaves] GET error:', err);
    return res.status(500).json({ error: 'Failed to load leaves.' });
  }
});

router.post('/', requireAuth, async (req, res) => {
  try {
    const body = req.body || {};
    const type = String(body.type || '').trim().toLowerCase();
    const startDate = String(body.startDate || '').trim();
    const endDate = String(body.endDate || '').trim();
    const clientDays = body.days !== undefined && body.days !== null ? Number(body.days) : null;
    const dayDuration = body.dayDuration === 'half' ? 'half' : 'full';
    const reason = String(body.reason || '').trim().slice(0, 1000);
    const attachmentUrl = body.attachmentUrl ? String(body.attachmentUrl).trim() : null;

    if (!type || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || startDate > endDate) {
      return res.status(400).json({ error: 'Valid leave type and YYYY-MM-DD dates (start <= end) are required.' });
    }
    const days = computeLeaveDays(startDate, endDate, dayDuration);
    if (!Number.isFinite(days) || days <= 0) {
      return res.status(400).json({ error: 'Selected date range contains 0 working days.' });
    }
    if (clientDays !== null && Number.isFinite(clientDays) && Math.abs(clientDays - days) > 0.001) {
      console.warn(`[Leaves] Client days (${clientDays}) disagreed with server computed days (${days}) for ${startDate}..${endDate}; storing ${days}.`);
    }
    if (attachmentUrl && !/^https?:\/\//i.test(attachmentUrl)) {
      return res.status(400).json({ error: 'Attachment must be a valid HTTP/HTTPS storage URL.' });
    }

    const policies = await getCompanyPolicies();
    const wf = resolveInitialWorkflowState('leaves', req.user.role, days, policies);
    const approvals = wf.approvals;

    const id = `l_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const inserted = await query(
      `INSERT INTO leaves (id, user_id, type, day_duration, days, start_date, end_date, reason, attachment_url, status, approvals)
       VALUES ($1, $2, $3, $4, $5, $6::date, $7::date, $8, $9, 'pending', $10)
       RETURNING *`,
      [id, req.user.id, type, dayDuration, days, startDate, endDate, reason, attachmentUrl, JSON.stringify(approvals)]
    );

    return res.status(201).json({ data: inserted.rows[0] });
  } catch (err) {
    console.error('[Leaves] POST error:', err);
    return res.status(500).json({ error: 'Failed to submit leave request.' });
  }
});

router.put('/:id/decision', requireAuth, async (req, res) => {
  const role = req.user.role;
  if (role === 'general_manager') {
    return res.status(403).json({ error: 'Access Denied: General Manager is view-only and cannot approve or reject leaves.' });
  }
  if (!['admin', 'hr', 'business_unit', 'line_manager', 'district_manager'].includes(role)) {
    return res.status(403).json({ error: 'Access Denied: Approvers only.' });
  }

  const decision = String(req.body?.decision || '').toLowerCase();
  const rejectionReason = String(req.body?.rejectionReason || '').trim().slice(0, 500);
  if (decision !== 'approved' && decision !== 'rejected') {
    return res.status(400).json({ error: 'Decision must be "approved" or "rejected".' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const lRes = await client.query(`SELECT * FROM leaves WHERE id = $1 FOR UPDATE`, [req.params.id]);
    const leave = lRes.rows[0];
    if (!leave) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Leave request not found.' });
    }

    if (leave.user_id === req.user.id) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Self-approval is strictly forbidden.' });
    }
    if (leave.status === 'approved' || leave.status === 'rejected') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Leave request is already ${leave.status}.` });
    }

    if (role !== 'admin' && role !== 'hr') {
      const subIds = await getSubordinateIds(req.user.id);
      if (!subIds.includes(leave.user_id)) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Access Denied: Applicant is outside your reporting hierarchy.' });
      }
    }

    const app = { ...(leave.approvals || {}) };
    const isDone = (k) => !app[k] || app[k].status === 'approved' || app[k].status === 'skipped';
    const nowIso = new Date().toISOString();

    const stageDecision = resolveLeaveDecisionStage(app, role);
    if (!stageDecision.ok) {
      await client.query('ROLLBACK');
      return res.status(stageDecision.status || 400).json({ error: stageDecision.error });
    }
    const stageToAct = stageDecision.stageKey;

    if (decision === 'rejected') {
      app[stageToAct] = { ...app[stageToAct], status: 'rejected', approverId: req.user.id, approverName: req.user.name, updatedAt: nowIso };
      const upd = await client.query(
        `UPDATE leaves SET status = 'rejected', approvals = $1, rejection_reason = $2, updated_at = NOW() WHERE id = $3 RETURNING *`,
        [JSON.stringify(app), rejectionReason || null, leave.id]
      );
      await client.query('COMMIT');
      await writeAuditLog({
        actorId: req.user.id, actorEmail: req.user.email, actorRole: role,
        action: 'LEAVE_REJECTED', targetType: 'leave', targetId: leave.id,
        metadata: { stage: stageToAct }, ipAddress: req.ip
      });
      return res.json({ data: upd.rows[0] });
    }

    const stageToApprove = stageToAct;

    app[stageToApprove] = { ...app[stageToApprove], status: 'approved', approverId: req.user.id, approverName: req.user.name, updatedAt: nowIso };
    const allDone = ['dm', 'lm', 'bu', 'admin', 'hr'].every((k) => isDone(k));
    const nextStatus = allDone ? 'approved' : 'pending';

    const upd = await client.query(
      `UPDATE leaves SET status = $1, approvals = $2, updated_at = NOW() WHERE id = $3 RETURNING *`,
      [nextStatus, JSON.stringify(app), leave.id]
    );
    await client.query('COMMIT');
    await writeAuditLog({
      actorId: req.user.id, actorEmail: req.user.email, actorRole: role,
      action: 'LEAVE_APPROVED', targetType: 'leave', targetId: leave.id,
      metadata: { stage: stageToApprove, nextStatus }, ipAddress: req.ip
    });

    return res.json({ data: upd.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[Leaves] Decision error:', err);
    return res.status(500).json({ error: 'Failed to process leave decision.' });
  } finally {
    client.release();
  }
});

module.exports = router;
