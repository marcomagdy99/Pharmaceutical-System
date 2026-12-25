'use strict';
const express = require('express');
const crypto = require('crypto');
const { pool, query, writeAuditLog } = require('../config/db');
const { requireAuth, normalizeRole, getSubordinateIds } = require('../middleware/auth');
const { getCompanyPolicies, resolveInitialWorkflowState } = require('../utils/policyEngine');
const { assertStepAllowed } = require('../utils/workflowSteps');
const { resolveTransition, assertRequestedStatus, applyVacancyRule } = require('../utils/workflowStatuses');
const { activeRoleSet } = require('../utils/leaveChain');
const { resolveStoredChain } = require('../utils/policyEngine');
const { restoreLockedMoneyFields } = require('../utils/moneyLock');
const { resolveActorLineIds, isOutsideActorScope } = require('../utils/actorLines');
const { mapExpenseRow } = require('../utils/seedMappers');

// Only https URLs or plain storage paths may be stored as a receipt reference;
// javascript:/data: values would become stored XSS when rendered.
function sanitizeReceiptRef(value) {
  if (value == null) return null;
  const v = String(value).trim();
  if (!v) return null;
  if (/^https:\/\//i.test(v)) return v;
  if (/^[a-z0-9][a-z0-9._\/-]*$/i.test(v) && !v.includes('..')) return v;
  return null;
}

const router = express.Router();

function genId(prefix) {
  return `${prefix}${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

async function syncExpenseIntoMaster(client, mappedExpense, updatedBy) {
  const mRes = await client.query(`SELECT payload FROM app_state WHERE key = 'master_data' FOR UPDATE`);
  if (mRes.rows.length === 0) return;
  const payload = mRes.rows[0].payload && typeof mRes.rows[0].payload === 'object' ? mRes.rows[0].payload : {};
  const list = Array.isArray(payload.expenses) ? payload.expenses.slice() : [];
  const idx = list.findIndex((e) => e && String(e.id) === String(mappedExpense.id));
  if (idx >= 0) list[idx] = { ...list[idx], ...mappedExpense };
  else list.unshift(mappedExpense);
  payload.expenses = list;
  await client.query(
    `UPDATE app_state SET payload = $1::jsonb, updated_at = NOW(), updated_by = $2 WHERE key = 'master_data'`,
    [JSON.stringify(payload), updatedBy]
  );
}

router.get('/', requireAuth, async (req, res) => {
  try {
    const role = normalizeRole(req.user.role);
    const where = [];
    const params = [];

    if (req.query && req.query.status) {
      params.push(String(req.query.status).trim().toLowerCase());
      where.push(`status = $${params.length}`);
    }

    if (role !== 'admin' && role !== 'hr') {
      const subIds = await getSubordinateIds(req.user.id);
      const teamIds = Array.from(new Set([String(req.user.id), ...subIds.map(String)]));
      params.push(teamIds);
      where.push(`requester_id = ANY($${params.length}::text[])`);
    }

    const rawLimit = Number(req.query && req.query.limit);
    const safeLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 200) : 100;
    const safeOffset = Math.max(0, parseInt(req.query && req.query.offset, 10) || 0);
    params.push(safeLimit, safeOffset);

    const whereSql = where.length > 0 ? ` WHERE ${where.join(' AND ')}` : '';
    const dbRes = await query(
      `SELECT * FROM expenses${whereSql} ORDER BY created_at DESC, id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    return res.json({ rows: dbRes.rows.map(mapExpenseRow) });
  } catch (err) {
    console.error('[Expenses] GET /api/expenses error:', err);
    return res.status(500).json({ error: 'Failed to load expenses.' });
  }
});

router.post('/', requireAuth, async (req, res) => {
  let client;
  try {
    client = await pool.connect();
    const body = req.body || {};
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: 'Expense amount must be a positive number.' });
    }
    const category = String(body.category || '').trim();
    if (!category) {
      return res.status(400).json({ error: 'Expense category is required.' });
    }
    const expenseDate = body.date && /^\d{4}-\d{2}-\d{2}/.test(String(body.date))
      ? String(body.date).slice(0, 10)
      : new Date().toISOString().slice(0, 10);

    const requestedLineId = body.lineId ? String(body.lineId) : (req.user.line_id || null);
    const requestedAreaId = body.areaId ? String(body.areaId) : (req.user.area_id || null);
    if (requestedLineId || requestedAreaId) {
      const masterRes = await client.query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
      const masterPayload = masterRes.rows[0] ? masterRes.rows[0].payload : null;
      if (isOutsideActorScope(req.user, masterPayload, { lineId: requestedLineId, areaId: requestedAreaId })) {
        return res.status(403).json({ error: 'Access Denied: expense line or area is outside your own.' });
      }
    }

    let policies = {};
    try {
      const cfgRes = await client.query(`SELECT settings FROM company_settings WHERE id = 'default' LIMIT 1`);
      policies = (cfgRes.rows && cfgRes.rows[0] && cfgRes.rows[0].settings) || {};
    } catch (err) {
      console.warn('[Expenses] Failed to load company_settings for create:', err && err.message ? err.message : err);
      return res.status(503).json({ error: 'Unable to load approval workflow settings. Please retry.' });
    }
    let wf = resolveInitialWorkflowState('expenses', req.user.role, amount, policies);
    try {
      const uRes = await client.query(`SELECT role, status FROM users WHERE LOWER(COALESCE(status, 'active')) = 'active'`);
      const activeUsers = Array.isArray(uRes.rows) ? uRes.rows : [];
      if (activeUsers.length > 0 && Array.isArray(wf.chain) && wf.chain.length > 0) {
        const vac = applyVacancyRule('expenses', wf.chain.map((s) => `pending_${s}`), activeRoleSet(activeUsers));
        const approvals = {};
        for (const st of vac.chain) approvals[st.replace(/^pending_/, '')] = { status: 'pending' };
        wf = { ...wf, chain: vac.chain.map((st) => st.replace(/^pending_/, '')), initialStatus: vac.initialStatus, approvals, adminFallback: Boolean(vac.adminFallback) };
      }
    } catch (err) {
      console.warn('[Expenses] Failed to load active roles for vacancy check:', err && err.message ? err.message : err);
    }
    const id = body.id ? String(body.id).trim() : genId('exp_');
    const updatedBy = req.user.email || req.user.id || 'system';

    await client.query('BEGIN');
    const ins = await client.query(
      `INSERT INTO expenses (
         id, requester_id, line_id, area_id, category, amount, expense_date,
         status, next_approver_id, receipt_url, notes
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING *`,
      [
        id,
        String(req.user.id),
        requestedLineId,
        requestedAreaId,
        category,
        Math.round(amount * 100) / 100,
        expenseDate,
        wf.initialStatus,
        null,
        sanitizeReceiptRef(body.receiptPath || body.receiptUrl),
        body.notes ? String(body.notes) : null
      ]
    );
    const mapped = mapExpenseRow(ins.rows[0]);
    mapped.approvals = wf.approvals;
    await syncExpenseIntoMaster(client, mapped, updatedBy);
    await client.query('COMMIT');
    return res.status(201).json({ ok: true, expense: mapped });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    if (err && err.code === '23505') {
      return res.status(409).json({ error: 'Expense with this id already exists.' });
    }
    console.error('[Expenses] POST /api/expenses error:', err);
    return res.status(client ? 500 : 503).json({ error: client ? 'Failed to create expense.' : 'Database unavailable. Please retry.' });
  } finally {
    if (client) client.release();
  }
});

router.patch('/:id', requireAuth, async (req, res) => {
  let client;
  try {
    client = await pool.connect();
    const id = String(req.params.id || '').trim();
    const role = normalizeRole(req.user.role);
    const updatedBy = req.user.email || req.user.id || 'system';
    const body = req.body || {};

    await client.query('BEGIN');
    const curRes = await client.query(`SELECT * FROM expenses WHERE id = $1 FOR UPDATE`, [id]);
    if (curRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Expense not found.' });
    }
    const prev = mapExpenseRow(curRes.rows[0]);
    if (role !== 'admin' && String(prev.requesterId) !== String(req.user.id)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Access Denied: only the owner can edit this expense.' });
    }
    const candidate = { ...prev };
    if (body.amount !== undefined) {
      const nextAmount = Number(body.amount);
      if (!Number.isFinite(nextAmount) || nextAmount <= 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Expense amount must be a positive number.' });
      }
      candidate.amount = nextAmount;
    }
    if (body.category !== undefined) candidate.category = String(body.category);
    if (body.notes !== undefined) candidate.notes = String(body.notes);
    restoreLockedMoneyFields(prev, candidate, role, req.user.id);

    let nextExpenseStatus = prev.status;
    let nextExpenseApprovals = undefined;
    if (body.amount !== undefined && Number(candidate.amount) !== Number(prev.amount) && String(prev.status || '').toLowerCase().startsWith('pending')) {
      let policies = null;
      try {
        const cfgRes = await client.query(`SELECT settings FROM company_settings WHERE id = 'default' LIMIT 1`);
        policies = (cfgRes.rows && cfgRes.rows[0] && cfgRes.rows[0].settings) || {};
      } catch (err) {
        console.warn('[Expenses] Failed to load company_settings for patch:', err && err.message ? err.message : err);
        await client.query('ROLLBACK');
        return res.status(503).json({ error: 'Unable to load approval workflow settings. Please retry.' });
      }
      let ownerRole = prev.requesterRole || '';
      if (!ownerRole && prev.requesterId) {
        if (String(prev.requesterId) === String(req.user.id)) {
          ownerRole = req.user.role;
        } else {
          const uRes = await client.query(`SELECT role FROM users WHERE id = $1 LIMIT 1`, [String(prev.requesterId)]).catch(() => ({ rows: [] }));
          ownerRole = (uRes.rows && uRes.rows[0] && uRes.rows[0].role) || 'medical_rep';
        }
      }
      const prevWf = resolveInitialWorkflowState('expenses', ownerRole || 'medical_rep', prev.amount, policies);
      const nextWf = resolveInitialWorkflowState('expenses', ownerRole || 'medical_rep', candidate.amount, policies);
      const prevChain = prevWf.chain || [];
      const nextChain = nextWf.chain || [];
      const prevChainStr = prevChain.join(',');
      const nextChainStr = nextChain.join(',');
      if (prevChainStr !== nextChainStr) {
        const curStep = String(prev.status || '').toLowerCase().replace(/^pending_/, '');
        const curIdx = prevChain.indexOf(curStep);
        if (curIdx >= 0) {
          const passedSteps = new Set(curIdx > 0 ? prevChain.slice(0, curIdx) : []);
          const nextApprovals = {};
          for (const step of nextChain) {
            nextApprovals[step] = { status: passedSteps.has(step) ? 'approved' : 'pending' };
          }
          const firstPending = nextChain.find((step) => !passedSteps.has(step));
          nextExpenseStatus = firstPending
            ? `pending_${firstPending}`
            : (nextChain.length > 0 ? 'approved' : (nextWf.initialStatus || 'pending_hr'));
          nextExpenseApprovals = nextApprovals;
        }
      }
    }

    const upd = await client.query(
      `UPDATE expenses SET amount = $1, category = $2, notes = $3, status = $4, updated_at = NOW() WHERE id = $5 RETURNING *`,
      [candidate.amount, candidate.category, candidate.notes || null, nextExpenseStatus, id]
    );
    const mapped = mapExpenseRow(upd.rows[0]);
    if (nextExpenseApprovals !== undefined) mapped.approvals = nextExpenseApprovals;
    await syncExpenseIntoMaster(client, mapped, updatedBy);
    await client.query('COMMIT');
    if (typeof writeAuditLog === 'function') {
      await writeAuditLog({
        actorId: req.user.id,
        actorEmail: updatedBy,
        actorRole: role,
        action: 'expense.patch',
        targetType: 'expense',
        targetId: id,
        metadata: {
          prevAmount: Number(prev.amount),
          nextAmount: Number(candidate.amount),
          prevStatus: prev.status,
          nextStatus: nextExpenseStatus,
          category: candidate.category
        },
        ipAddress: req.ip || null
      }).catch(() => {});
    }
    return res.json({ ok: true, expense: mapped });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.error('[Expenses] PATCH /api/expenses/:id error:', err);
    return res.status(client ? 500 : 503).json({ error: client ? 'Failed to update expense.' : 'Database unavailable. Please retry.' });
  } finally {
    if (client) client.release();
  }
});

router.post('/:id/decision', requireAuth, async (req, res) => {
  let client;
  try {
    client = await pool.connect();
    const id = String(req.params.id || '').trim();
    const role = normalizeRole(req.user.role);
    const body = req.body || {};
    const decision = String(body.decision || '').trim().toLowerCase();
    const expectedStatus = body.expectedStatus !== undefined ? String(body.expectedStatus).trim().toLowerCase() : null;
    const comment = body.comment ? String(body.comment) : null;
    const updatedBy = req.user.email || req.user.id || 'system';

    if (!decision) {
      return res.status(400).json({ error: 'decision is required.' });
    }

    await client.query('BEGIN');
    const curRes = await client.query(`SELECT * FROM expenses WHERE id = $1 FOR UPDATE`, [id]);
    if (curRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Expense not found.' });
    }
    const prev = mapExpenseRow(curRes.rows[0]);
    const prevStatus = String(prev.status || '').toLowerCase();

    if (expectedStatus && prevStatus !== expectedStatus) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: `Status conflict: expected ${expectedStatus}, found ${prevStatus}.`,
        code: 'STATUS_CONFLICT',
        currentStatus: prevStatus
      });
    }

    // The client sends a decision; the server decides the status. A skip, a move backwards
    // or a role that does not own the current step is refused here, and the status that is
    // written is the chain's next step, not the one the caller asked for.
    const intent = decision === 'rejected'
      ? 'reject'
      : (decision === 'cancelled' || decision === 'canceled')
        ? 'cancel'
        : decision === 'disbursed'
          ? 'disburse'
          : 'approve';
    if (['district_manager', 'line_manager', 'business_unit'].includes(role)) {
      const subIds = await getSubordinateIds(req.user.id, client);
      const subSet = new Set([String(req.user.id), ...subIds.map(String)]);
      if (prev.requesterId && !subSet.has(String(prev.requesterId))) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Access Denied: expense belongs outside your reporting hierarchy.' });
      }
    }
    let dynamicChain = undefined;
    try {
      const cfgRes = await client.query(`SELECT settings FROM company_settings WHERE id = 'default' LIMIT 1`);
      const policies = (cfgRes.rows && cfgRes.rows[0] && cfgRes.rows[0].settings) || null;
      const stored = resolveStoredChain('expenses', prev, policies);
      if (stored && Array.isArray(stored.chain) && stored.chain.length > 0) {
        const candidate = stored.chain.map((step) => `pending_${step}`);
        const stepKey = prevStatus === 'pending' ? candidate[0] : prevStatus;
        if (candidate.includes(stepKey)) dynamicChain = candidate;
      }
    } catch (err) {
      console.warn('[Expenses] Failed to load company_settings for decision:', err && err.message ? err.message : err);
      await client.query('ROLLBACK');
      return res.status(503).json({ error: 'Unable to load approval workflow settings. Please retry.' });
    }
    const resolved = resolveTransition({
      wfKey: 'expenses',
      currentStatus: prevStatus,
      role,
      intent,
      actorId: req.user.id,
      ownerId: prev.requesterId,
      chain: dynamicChain
    });
    const decided = assertRequestedStatus(resolved, decision);
    if (!decided.ok) {
      await client.query('ROLLBACK');
      return res.status(decided.status || 403).json({ error: decided.error, code: decided.code });
    }
    const nextStatus = decided.nextStatus;

    const rejReason = decision === 'rejected' ? comment : prev.rejectionReason;
    const upd = await client.query(
      `UPDATE expenses SET status = $1, rejection_reason = $2, updated_at = NOW() WHERE id = $3 RETURNING *`,
      [nextStatus, rejReason || null, id]
    );
    const mapped = mapExpenseRow(upd.rows[0]);
    await syncExpenseIntoMaster(client, mapped, updatedBy);
    await client.query('COMMIT');
    if (typeof writeAuditLog === 'function') {
      await writeAuditLog({
        actorId: req.user.id,
        actorEmail: updatedBy,
        actorRole: role,
        action: 'expense.decision',
        targetType: 'expense',
        targetId: id,
        metadata: {
          decision,
          prevStatus,
          nextStatus,
          amount: Number(prev.amount)
        },
        ipAddress: req.ip || null
      }).catch(() => {});
    }
    return res.json({ ok: true, expense: mapped });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.error('[Expenses] POST /api/expenses/:id/decision error:', err);
    return res.status(client ? 500 : 503).json({ error: client ? 'Failed to record expense decision.' : 'Database unavailable. Please retry.' });
  } finally {
    if (client) client.release();
  }
});

module.exports = router;
