'use strict';
const express = require('express');
const crypto = require('crypto');
const { pool, query } = require('../config/db');
const { requireAuth, normalizeRole, getSubordinateIds } = require('../middleware/auth');
const { getCompanyPolicies, resolveInitialWorkflowState } = require('../utils/policyEngine');
const { assertStepAllowed } = require('../utils/workflowSteps');
const { resolveTransition, assertRequestedStatus, chainFor, applyVacancyRule } = require('../utils/workflowStatuses');
const { activeRoleSet } = require('../utils/leaveChain');
const { resolveStoredChain } = require('../utils/policyEngine');
const { isApprovalChainStrict } = require('../utils/featureFlags');
const { resolveActorLineIds, isOutsideActorScope } = require('../utils/actorLines');
const { mapServiceRow } = require('../utils/seedMappers');
const {
  resolveHierarchy, approverIdForStatus, resolveFirstApprover,
  mergePreservingNonNull, buildApprovalNotification, upsertNotification,
  loadApproverContext, displayName
} = require('../utils/approverResolve');

const router = express.Router();

function genId(prefix) {
  return `${prefix}${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

async function syncServiceIntoMaster(client, mappedService, updatedBy, opts = {}) {
  const mRes = await client.query(`SELECT payload FROM app_state WHERE key = 'master_data' FOR UPDATE`);
  if (mRes.rows.length === 0) return;
  const payload = mRes.rows[0].payload && typeof mRes.rows[0].payload === 'object' ? mRes.rows[0].payload : {};
  const list = Array.isArray(payload.services) ? payload.services.slice() : [];
  const idx = list.findIndex((s) => s && String(s.id) === String(mappedService.id));
  if (idx >= 0) {
    // A null from the row must not erase the client's nextApproverId (dual-write race).
    const merged = mergePreservingNonNull(list[idx], mappedService, opts.allowNullFields || []);
    if (
      mappedService.isShared &&
      Array.isArray(list[idx].shares) && list[idx].shares.length > 0 &&
      (!Array.isArray(mappedService.shares) || mappedService.shares.length === 0)
    ) {
      merged.shares = list[idx].shares;
    }
    list[idx] = merged;
  } else {
    list.unshift(mappedService);
  }
  payload.services = list;
  for (const notif of opts.notifications || []) upsertNotification(payload, notif);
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
      where.push(`s.status = $${params.length}`);
    }

    if (role === 'hr') {
      params.push(String(req.user.id));
      where.push(`s.requester_id = $${params.length}`);
    } else if (role === 'product_manager') {
      const mRes = await query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
      const master = (mRes.rows[0] && mRes.rows[0].payload) || {};
      const lines = Array.from(resolveActorLineIds(req.user, master));
      params.push(String(req.user.id));
      if (lines.length > 0) {
        params.push(lines);
        where.push(`(s.requester_id = $${params.length - 1} OR (LOWER(s.department) = 'marketing' AND s.line_id = ANY($${params.length}::text[])))`);
      } else {
        where.push(`s.requester_id = $${params.length}`);
      }
    } else if (role !== 'admin') {
      const subIds = await getSubordinateIds(req.user.id);
      const teamIds = Array.from(new Set([String(req.user.id), ...subIds.map(String)]));
      params.push(teamIds);
      where.push(`s.requester_id = ANY($${params.length}::text[])`);
    }

    const rawLimit = Number(req.query && req.query.limit);
    const safeLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 200) : 100;
    const safeOffset = Math.max(0, parseInt(req.query && req.query.offset, 10) || 0);
    params.push(safeLimit, safeOffset);

    const whereSql = where.length > 0 ? ` WHERE ${where.join(' AND ')}` : '';
    const dbRes = await query(
      `SELECT s.*, COALESCE(json_agg(ss.*) FILTER (WHERE ss.id IS NOT NULL), '[]'::json) AS shares
       FROM services s
       LEFT JOIN service_shares ss ON ss.service_id = s.id
       ${whereSql}
       GROUP BY s.id
       ORDER BY s.created_at DESC, s.id DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    return res.json({ rows: dbRes.rows.map(mapServiceRow) });
  } catch (err) {
    console.error('[Services] GET /api/services error:', err);
    return res.status(500).json({ error: 'Failed to load services.' });
  }
});

router.post('/', requireAuth, async (req, res) => {
  let client;
  try {
    client = await pool.connect();
    const body = req.body || {};
    const cost = Number(body.cost ?? body.amount);
    if (!Number.isFinite(cost) || cost <= 0) {
      return res.status(400).json({ error: 'Service cost must be a positive number.' });
    }
    const category = String(body.category || '').trim();
    const title = String(body.title || category || 'Service Request').trim();
    if (!category) {
      return res.status(400).json({ error: 'Service category is required.' });
    }
    const department = String(body.department || 'sales').toLowerCase() === 'marketing' ? 'marketing' : 'sales';
    const moduleKey = department === 'marketing' ? 'marketingServices' : 'commercialServices';
    const serviceDate = body.date && /^\d{4}-\d{2}-\d{2}/.test(String(body.date))
      ? String(body.date).slice(0, 10)
      : new Date().toISOString().slice(0, 10);

    const requestedLineId = body.lineId ? String(body.lineId) : (req.user.line_id || null);
    const requestedAreaId = body.areaId ? String(body.areaId) : (req.user.area_id || null);
    const shares = Array.isArray(body.shares) ? body.shares : [];
    if (requestedLineId || requestedAreaId || shares.length > 0) {
      const masterRes = await client.query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
      const masterPayload = masterRes.rows[0] ? masterRes.rows[0].payload : null;
      if (isOutsideActorScope(req.user, masterPayload, { lineId: requestedLineId, areaId: requestedAreaId })) {
        return res.status(403).json({ error: 'Access Denied: service line or area is outside your own.' });
      }
      // A share moves cost onto another line's budget, so the line has to be the actor's too
      const foreignShare = shares.find((sh) => sh && sh.lineId && isOutsideActorScope(req.user, masterPayload, { lineId: sh.lineId }));
      if (foreignShare) {
        return res.status(403).json({ error: 'Access Denied: a share on this request is outside your product lines.' });
      }
    }
    const validShares = shares.filter((sh) => sh && sh.lineId);
    if (validShares.length > 0) {
      let pctSum = 0;
      for (const sh of validShares) {
        const pct = Number(sh.percentage ?? sh.sharePercent);
        if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
          return res.status(400).json({ error: 'Each service share percentage must be a positive number between 0 and 100.' });
        }
        pctSum += pct;
      }
      if (Math.abs(pctSum - 100) > 0.01) {
        return res.status(400).json({ error: `Service share percentages must sum to 100 (got ${Math.round(pctSum * 100) / 100}).` });
      }
    }

    let policies = {};
    try {
      const cfgRes = await client.query(`SELECT settings FROM company_settings WHERE id = 'default' LIMIT 1`);
      policies = (cfgRes.rows && cfgRes.rows[0] && cfgRes.rows[0].settings) || {};
    } catch (err) {
      console.warn('[Services] Failed to load company_settings for create:', err && err.message ? err.message : err);
      return res.status(503).json({ error: 'Unable to load approval workflow settings. Please retry.' });
    }
    let wf = resolveInitialWorkflowState(moduleKey, req.user.role, cost, policies);
    try {
      const uRes = await client.query(`SELECT role, status FROM users WHERE LOWER(COALESCE(status, 'active')) = 'active'`);
      const activeUsers = Array.isArray(uRes.rows) ? uRes.rows : [];
      if (activeUsers.length > 0 && Array.isArray(wf.chain) && wf.chain.length > 0) {
        const vac = applyVacancyRule('services', wf.chain.map((s) => `pending_${s}`), activeRoleSet(activeUsers));
        const approvals = {};
        for (const st of vac.chain) approvals[st.replace(/^pending_/, '')] = { status: 'pending' };
        wf = { ...wf, chain: vac.chain.map((st) => st.replace(/^pending_/, '')), initialStatus: vac.initialStatus, approvals, adminFallback: Boolean(vac.adminFallback) };
      }
    } catch (err) {
      console.warn('[Services] Failed to load active roles for vacancy check:', err && err.message ? err.message : err);
    }
    const id = body.id ? String(body.id).trim() : genId('srv_');
    const updatedBy = req.user.email || req.user.id || 'system';

    // Same dual-write race as expenses: resolve the first approver (and each
    // share's approver) server-side and insert the deterministic bell
    // notification here instead of inserting NULL next_approver_id.
    const approverCtx = await loadApproverContext(client);
    const creatorName = displayName(approverCtx.users, req.user.id, req.user.name || '');
    const firstNotifications = [];
    let firstApproverId = null;
    const shareApprovers = new Map();
    if (shares.length > 0) {
      const notified = new Set();
      shares.forEach((sh, i) => {
        if (!sh || !sh.lineId) return;
        const hierarchy = resolveHierarchy(approverCtx.users, approverCtx.areas, {
          lineId: String(sh.lineId), areaId: sh.areaId ? String(sh.areaId) : null,
          requesterId: sh.repId ? String(sh.repId) : req.user.id
        });
        if (sh.dmId) hierarchy.dmId = String(sh.dmId);
        if (sh.lmId) hierarchy.lmId = String(sh.lmId);
        const first = resolveFirstApprover(wf.chain, hierarchy, approverCtx.users, req.user.id);
        shareApprovers.set(i, first);
        if (first.approverId && String(first.approverId) !== String(req.user.id) && !notified.has(String(first.approverId))) {
          notified.add(String(first.approverId));
          firstNotifications.push(buildApprovalNotification({
            kind: 'service', id, status: first.status, approverId: first.approverId,
            type: 'shared_service_approval',
            title: 'Shared Service Request Pending Approval',
            message: `A shared service request (${title}) totaling ${cost.toLocaleString('en-US')} EGP is awaiting your approval.`,
            actorName: creatorName, icon: '⏳'
          }));
        }
      });
    } else if (Array.isArray(wf.chain) && wf.chain.length > 0) {
      const hierarchy = resolveHierarchy(approverCtx.users, approverCtx.areas, {
        lineId: requestedLineId, areaId: requestedAreaId, requesterId: req.user.id
      });
      const first = resolveFirstApprover(wf.chain, hierarchy, approverCtx.users, req.user.id);
      if (first.status !== wf.initialStatus) {
        const approvals = {};
        for (const step of first.chain) approvals[step] = { status: 'pending' };
        wf = { ...wf, chain: first.chain, initialStatus: first.status, approvals };
      }
      firstApproverId = first.approverId;
      if (firstApproverId && String(firstApproverId) !== String(req.user.id)) {
        firstNotifications.push(buildApprovalNotification({
          kind: 'service', id, status: wf.initialStatus, approverId: firstApproverId,
          title: 'Service Request Pending Approval',
          message: `${creatorName} submitted a service request (${title}) for ${cost.toLocaleString('en-US')} EGP awaiting your approval.`,
          actorName: creatorName, icon: '📋'
        }));
      }
    } else if (wf.initialStatus === 'pending_admin') {
      const hierarchy = resolveHierarchy(approverCtx.users, approverCtx.areas, {
        lineId: requestedLineId, areaId: requestedAreaId, requesterId: req.user.id
      });
      firstApproverId = approverIdForStatus('pending_admin', hierarchy, approverCtx.users, req.user.id);
      if (firstApproverId && String(firstApproverId) !== String(req.user.id)) {
        firstNotifications.push(buildApprovalNotification({
          kind: 'service', id, status: wf.initialStatus, approverId: firstApproverId,
          title: 'Service Request Pending Approval',
          message: `${creatorName} submitted a service request (${title}) for ${cost.toLocaleString('en-US')} EGP awaiting your approval.`,
          actorName: creatorName, icon: '📋'
        }));
      }
    }

    await client.query('BEGIN');
    const ins = await client.query(
      `INSERT INTO services (
         id, requester_id, department, line_id, area_id, target_type, target_id, target_name,
         category, title, cost, service_date, is_shared, status, next_approver_id, notes
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
       RETURNING *`,
      [
        id,
        String(req.user.id),
        department,
        requestedLineId,
        requestedAreaId,
        body.targetType ? String(body.targetType) : null,
        body.targetId ? String(body.targetId) : null,
        body.targetName ? String(body.targetName) : null,
        category,
        title,
        Math.round(cost * 100) / 100,
        serviceDate,
        shares.length > 0,
        wf.initialStatus,
        firstApproverId,
        body.notes ? String(body.notes) : null
      ]
    );
    const createdShares = [];
    for (let i = 0; i < shares.length; i++) {
      const sh = shares[i];
      if (!sh || !sh.lineId) continue;
      const pct = Number(sh.percentage ?? sh.sharePercent ?? 0);
      const amt = Math.round(((cost * pct) / 100) * 100) / 100;
      const shareIns = await client.query(
        `INSERT INTO service_shares (
           id, service_id, line_id, area_id, rep_id, dm_id, lm_id,
           share_percent, share_amount, status, next_approver_id, approved_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
         RETURNING *`,
        [
          String(sh.id || `${id}_sh_${i}`),
          id,
          String(sh.lineId),
          sh.areaId ? String(sh.areaId) : null,
          sh.repId ? String(sh.repId) : null,
          sh.dmId ? String(sh.dmId) : null,
          sh.lmId ? String(sh.lmId) : null,
          pct,
          amt,
          (shareApprovers.get(i) && shareApprovers.get(i).status) || wf.initialStatus,
          (shareApprovers.get(i) && shareApprovers.get(i).approverId) || null,
          JSON.stringify([])
        ]
      );
      createdShares.push((shareIns.rows && shareIns.rows[0]) || { ...sh, status: wf.initialStatus, approved_by: [] });
    }
    const mapped = mapServiceRow({ ...ins.rows[0], shares: createdShares });
    mapped.approvals = wf.approvals;
    await syncServiceIntoMaster(client, mapped, updatedBy, { notifications: firstNotifications });
    await client.query('COMMIT');
    return res.status(201).json({ ok: true, service: mapped });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    if (err && err.code === '23505') {
      return res.status(409).json({ error: 'Service with this id already exists.' });
    }
    console.error('[Services] POST /api/services error:', err);
    return res.status(client ? 500 : 503).json({ error: client ? 'Failed to create service.' : 'Database unavailable. Please retry.' });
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
    const updatedBy = req.user.email || req.user.id || 'system';

    if (!decision) {
      return res.status(400).json({ error: 'decision is required.' });
    }

    await client.query('BEGIN');
    const curRes = await client.query(`SELECT * FROM services WHERE id = $1 FOR UPDATE`, [id]);
    if (curRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Service not found.' });
    }
    const prev = mapServiceRow(curRes.rows[0]);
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
    if (role === 'product_manager' || role === 'hr') {
      const mRes = await client.query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
      const master = (mRes.rows[0] && mRes.rows[0].payload) || {};
      const lines = resolveActorLineIds(req.user, master);
      const ownRequest = String(prev.requesterId || '') === String(req.user.id);
      const pmInScope = role === 'product_manager' && String(prev.department || '').toLowerCase() === 'marketing'
        && prev.lineId && lines.has(String(prev.lineId));
      if (!ownRequest && !pmInScope) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Access Denied: service belongs outside your lines.' });
      }
    }
    if (['district_manager', 'line_manager', 'business_unit'].includes(role)) {
      const subIds = await getSubordinateIds(req.user.id, client);
      const subSet = new Set([String(req.user.id), ...subIds.map(String)]);
      if (prev.requesterId && !subSet.has(String(prev.requesterId))) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Access Denied: service belongs outside your reporting hierarchy.' });
      }
    }
    const srvDept = String(prev.department || '').trim().toLowerCase();
    const policyKey = srvDept === 'marketing' ? 'marketingServices' : 'commercialServices';
    let dynamicChain = chainFor(policyKey);
    try {
      const cfgRes = await client.query(`SELECT settings FROM company_settings WHERE id = 'default' LIMIT 1`);
      const policies = (cfgRes.rows && cfgRes.rows[0] && cfgRes.rows[0].settings) || null;
      const stored = resolveStoredChain(policyKey, prev, policies);
      if (stored && Array.isArray(stored.chain) && stored.chain.length > 0) {
        const candidate = stored.chain.map((step) => `pending_${step}`);
        const stepKey = prevStatus === 'pending' ? candidate[0] : prevStatus;
        if (candidate.includes(stepKey)) dynamicChain = candidate;
      }
    } catch (err) {
      console.warn('[Services] Failed to load company_settings for decision:', err && err.message ? err.message : err);
      await client.query('ROLLBACK');
      return res.status(503).json({ error: 'Unable to load approval workflow settings. Please retry.' });
    }
    const resolved = resolveTransition({
      wfKey: 'services',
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

    let nextApproverId = null;
    const decisionNotifications = [];
    if (String(nextStatus).startsWith('pending_')) {
      const ctx = await loadApproverContext(client);
      const hierarchy = resolveHierarchy(ctx.users, ctx.areas, {
        lineId: prev.lineId || null, areaId: prev.areaId || null, requesterId: prev.requesterId
      });
      nextApproverId = approverIdForStatus(nextStatus, hierarchy, ctx.users, prev.requesterId);
      if (nextApproverId) {
        const actorName = displayName(ctx.users, req.user.id, req.user.name || '');
        const stepTitles = {
          pending_lm: 'Service Request Pending Line Manager Approval',
          pending_bu: 'Service Request Pending BU Manager Approval',
          pending_pm: 'Marketing Service Request Pending PM Review'
        };
        decisionNotifications.push(buildApprovalNotification({
          kind: 'service', id, status: nextStatus, approverId: nextApproverId,
          title: stepTitles[nextStatus] || 'Service Request Pending Approval',
          message: `${actorName} approved service request (${prev.title || ''}), awaiting your review.`,
          actorName, icon: '⏳'
        }));
      }
    }
    const upd = await client.query(
      `UPDATE services SET status = $1, next_approver_id = $2, updated_at = NOW() WHERE id = $3 RETURNING *`,
      [nextStatus, nextApproverId, id]
    );
    if (nextStatus === 'cancelled') {
      await client.query(
        `UPDATE service_shares SET status = 'cancelled', next_approver_id = NULL WHERE service_id = $1 AND status LIKE 'pending%'`,
        [id]
      );
    }
    const updatedRow = upd.rows[0];
    if (updatedRow && updatedRow.is_shared) {
      const shListRes = await client.query(
        `SELECT * FROM service_shares WHERE service_id = $1 ORDER BY id ASC`,
        [id]
      );
      updatedRow.shares = Array.isArray(shListRes.rows) ? shListRes.rows : [];
    }
    const mapped = mapServiceRow(updatedRow);
    await syncServiceIntoMaster(client, mapped, updatedBy, {
      notifications: decisionNotifications,
      allowNullFields: ['nextApproverId']
    });
    await client.query('COMMIT');
    return res.json({ ok: true, service: mapped });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.error('[Services] POST /api/services/:id/decision error:', err);
    return res.status(client ? 500 : 503).json({ error: client ? 'Failed to record service decision.' : 'Database unavailable. Please retry.' });
  } finally {
    if (client) client.release();
  }
});

router.post('/:id/shares/:shareId/decision', requireAuth, async (req, res) => {
  let client;
  try {
    client = await pool.connect();
    const id = String(req.params.id || '').trim();
    const shareId = String(req.params.shareId || '').trim();
    const role = normalizeRole(req.user.role);
    const body = req.body || {};
    const decision = String(body.decision || '').trim().toLowerCase();
    const expectedStatus = body.expectedStatus !== undefined ? String(body.expectedStatus).trim().toLowerCase() : null;
    const updatedBy = req.user.email || req.user.id || 'system';

    if (!decision) {
      return res.status(400).json({ error: 'decision is required.' });
    }

    await client.query('BEGIN');
    const shRes = await client.query(
      `SELECT * FROM service_shares WHERE service_id = $1 AND id = $2 FOR UPDATE`,
      [id, shareId]
    );
    if (shRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Service share not found.' });
    }
    const share = shRes.rows[0];
    const prevStatus = String(share.status || '').toLowerCase();

    if (expectedStatus && prevStatus !== expectedStatus) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: `Status conflict: expected ${expectedStatus}, found ${prevStatus}.`,
        code: 'STATUS_CONFLICT',
        currentStatus: prevStatus
      });
    }

    // Enforce reporting hierarchy / line scope on share decisions
    if (['district_manager', 'line_manager', 'business_unit'].includes(role)) {
      const subIds = await getSubordinateIds(req.user.id, client);
      const subSet = new Set([String(req.user.id), ...subIds.map(String)]);
      const directOwner =
        (share.dm_id && String(share.dm_id) === String(req.user.id)) ||
        (share.lm_id && String(share.lm_id) === String(req.user.id)) ||
        (share.rep_id && subSet.has(String(share.rep_id)));
      if (share.rep_id && !directOwner) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Access Denied: service share belongs outside your reporting hierarchy.' });
      }
      if (!share.rep_id && !directOwner && share.line_id) {
        const mRes = await client.query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
        const master = (mRes.rows && mRes.rows[0] && mRes.rows[0].payload) || {};
        if (!resolveActorLineIds(req.user, master).has(String(share.line_id))) {
          await client.query('ROLLBACK');
          return res.status(403).json({ error: 'Access Denied: service share is outside your product lines.' });
        }
      }
    } else if (role === 'product_manager') {
      const mRes = await client.query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
      const master = (mRes.rows && mRes.rows[0] && mRes.rows[0].payload) || {};
      if (!share.line_id || !resolveActorLineIds(req.user, master).has(String(share.line_id))) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Access Denied: service share is outside your product lines.' });
      }
    }

    // A share written without a rep has no owner. Behind APPROVAL_CHAIN_STRICT the
    // requester is used instead, because an ownerless record cannot be cancelled safely;
    // with the flag off this is 6ca413f, which passed the empty owner through.
    let shareOwnerId = share.rep_id ? String(share.rep_id) : '';
    if (!shareOwnerId && isApprovalChainStrict()) {
      const svcRes = await client.query(`SELECT requester_id FROM services WHERE id = $1 LIMIT 1`, [id]);
      shareOwnerId = svcRes.rows[0] ? String(svcRes.rows[0].requester_id || '') : '';
    }
    const shareIntent = decision === 'rejected'
      ? 'reject'
      : (decision === 'cancelled' || decision === 'canceled')
        ? 'cancel'
        : 'approve';
    let shareDynamicChain = undefined;
    try {
      const pRes = await client.query(`SELECT department, requester_id, cost FROM services WHERE id = $1 LIMIT 1`, [id]);
      const pRow = (pRes.rows && pRes.rows[0]) || null;
      const pDept = String((pRow && pRow.department) || '').trim().toLowerCase();
      const pPolicyKey = pDept === 'marketing' ? 'marketingServices' : 'commercialServices';
      const cfgRes = await client.query(`SELECT settings FROM company_settings WHERE id = 'default' LIMIT 1`);
      const policies = (cfgRes.rows && cfgRes.rows[0] && cfgRes.rows[0].settings) || null;
      const stored = resolveStoredChain(pPolicyKey, { status: prevStatus, cost: pRow ? pRow.cost : 0 }, policies);
      if (stored && Array.isArray(stored.chain) && stored.chain.length > 0) {
        const candidate = stored.chain.map((step) => `pending_${step}`);
        const stepKey = prevStatus === 'pending' ? candidate[0] : prevStatus;
        if (candidate.includes(stepKey)) shareDynamicChain = candidate;
      }
      if (!shareDynamicChain && pDept === 'marketing') {
        shareDynamicChain = chainFor('marketingServices');
      }
    } catch (err) {
      console.warn('[Services] Failed to load company_settings for share decision:', err && err.message ? err.message : err);
      await client.query('ROLLBACK');
      return res.status(503).json({ error: 'Unable to load approval workflow settings. Please retry.' });
    }
    const shareResolved = resolveTransition({
      wfKey: 'services',
      currentStatus: prevStatus,
      role,
      intent: shareIntent,
      actorId: req.user.id,
      ownerId: shareOwnerId,
      chain: shareDynamicChain
    });
    const shareDecided = assertRequestedStatus(shareResolved, decision);
    if (!shareDecided.ok) {
      await client.query('ROLLBACK');
      return res.status(shareDecided.status || 403).json({ error: shareDecided.error, code: shareDecided.code });
    }
    const nextShareStatus = shareDecided.nextStatus;

    const approvedBy = Array.isArray(share.approved_by) ? share.approved_by.slice() : [];
    approvedBy.push({ by: req.user.id, role, decision: nextShareStatus, at: new Date().toISOString() });

    let nextShareApproverId = null;
    const shareNotifications = [];
    if (String(nextShareStatus).startsWith('pending_')) {
      const ctx = await loadApproverContext(client);
      const hierarchy = resolveHierarchy(ctx.users, ctx.areas, {
        lineId: share.line_id || null, areaId: share.area_id || null,
        requesterId: share.rep_id || null
      });
      if (share.dm_id) hierarchy.dmId = String(share.dm_id);
      if (share.lm_id) hierarchy.lmId = String(share.lm_id);
      nextShareApproverId = approverIdForStatus(nextShareStatus, hierarchy, ctx.users, share.rep_id);
      if (nextShareApproverId && String(nextShareApproverId) !== String(req.user.id)) {
        const actorName = displayName(ctx.users, req.user.id, req.user.name || '');
        const svcTitleRes = await client.query(`SELECT title FROM services WHERE id = $1 LIMIT 1`, [id]);
        const svcTitle = (svcTitleRes.rows[0] && svcTitleRes.rows[0].title) || '';
        shareNotifications.push(buildApprovalNotification({
          kind: 'service', id, status: nextShareStatus, approverId: nextShareApproverId,
          type: 'shared_service_approval',
          title: 'Shared Service Request Pending Approval',
          message: `Shared service request (${svcTitle}) is now awaiting your approval.`,
          actorName, icon: '⏳', link: 'activities.html#services'
        }));
      }
    }
    const upd = await client.query(
      `UPDATE service_shares SET status = $1, approved_by = $2::jsonb, next_approver_id = $3 WHERE id = $4 AND service_id = $5 RETURNING *`,
      [nextShareStatus, JSON.stringify(approvedBy), nextShareApproverId, shareId, id]
    );

    const svcRes = await client.query(
      `SELECT s.*, COALESCE(json_agg(ss.*) FILTER (WHERE ss.id IS NOT NULL), '[]'::json) AS shares
       FROM services s
       LEFT JOIN service_shares ss ON ss.service_id = s.id
       WHERE s.id = $1
       GROUP BY s.id`,
      [id]
    );
    if (svcRes.rows.length > 0) {
      const svcRow = svcRes.rows[0];
      const allShares = Array.isArray(svcRow.shares) ? svcRow.shares : [];
      const currentParentStatus = String(svcRow.status || '').toLowerCase();
      if (allShares.length > 0 && !['approved', 'accepted', 'disbursed', 'rejected', 'cancelled', 'canceled'].includes(currentParentStatus)) {
        const statuses = allShares.map((s) => String((s && s.status) || '').toLowerCase());
        let parentStatus = currentParentStatus;
        if (statuses.every((st) => st === 'rejected')) parentStatus = 'rejected';
        else if (statuses.every((st) => st === 'approved' || st === 'accepted')) parentStatus = 'approved';
        else if (statuses.some((st) => st === 'pending_bu')) parentStatus = 'pending_bu';
        else if (statuses.some((st) => st === 'pending_lm')) parentStatus = 'pending_lm';
        else if (statuses.some((st) => st === 'pending_dm')) parentStatus = 'pending_dm';
        if (parentStatus && parentStatus !== currentParentStatus) {
          await client.query(`UPDATE services SET status = $1, updated_at = NOW() WHERE id = $2`, [parentStatus, id]);
          svcRow.status = parentStatus;
        }
      }
      await syncServiceIntoMaster(client, mapServiceRow(svcRow), updatedBy, { notifications: shareNotifications });
    }
    await client.query('COMMIT');
    return res.json({ ok: true, share: upd.rows[0] });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.error('[Services] POST /api/services/:id/shares/:shareId/decision error:', err);
    return res.status(client ? 500 : 503).json({ error: client ? 'Failed to record service share decision.' : 'Database unavailable. Please retry.' });
  } finally {
    if (client) client.release();
  }
});

module.exports = router;
