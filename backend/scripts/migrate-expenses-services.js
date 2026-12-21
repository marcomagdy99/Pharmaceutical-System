'use strict';
require('dotenv').config();
const { pool } = require('../src/config/db');

const MARKER_KEY = 'migration_expenses_services_v1';

function normalizeDate(raw) {
  if (!raw) return new Date().toISOString().slice(0, 10);
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  return isNaN(d.getTime()) ? new Date().toISOString().slice(0, 10) : d.toISOString().slice(0, 10);
}

function collectUniqueById(primary, secondary) {
  const map = new Map();
  for (const list of [primary, secondary]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || item.id == null) continue;
      const id = String(item.id).trim();
      if (!id || map.has(id)) continue;
      map.set(id, item);
    }
  }
  return Array.from(map.values());
}

function mapExpenseToRow(item) {
  if (!item || !item.id) return null;
  const requesterId = item.requesterId || item.userId || item.repId || null;
  const amount = Number(item.amount);
  if (!requesterId || !Number.isFinite(amount) || amount <= 0) return null;
  return {
    id: String(item.id),
    requester_id: String(requesterId),
    line_id: item.lineId ? String(item.lineId) : null,
    area_id: item.areaId ? String(item.areaId) : null,
    category: String(item.category || item.type || 'general'),
    amount: Math.round(amount * 100) / 100,
    expense_date: normalizeDate(item.date || item.expenseDate || item.createdAt),
    status: String(item.status || 'pending_dm').toLowerCase(),
    next_approver_id: item.nextApproverId ? String(item.nextApproverId) : null,
    receipt_url: item.receiptPath || item.receiptUrl || null,
    notes: item.notes || item.comment || null,
    rejection_reason: item.rejectionReason || null
  };
}

function mapServiceToRow(item) {
  if (!item || !item.id) return null;
  const requesterId = item.requesterId || item.userId || item.repId || null;
  const cost = Number(item.cost ?? item.amount);
  if (!requesterId || !Number.isFinite(cost) || cost <= 0) return null;
  return {
    id: String(item.id),
    requester_id: String(requesterId),
    department: String(item.department || 'sales'),
    line_id: item.lineId ? String(item.lineId) : null,
    area_id: item.areaId ? String(item.areaId) : null,
    target_type: item.targetType ? String(item.targetType) : null,
    target_id: item.targetId ? String(item.targetId) : null,
    target_name: item.targetName ? String(item.targetName) : null,
    category: String(item.category || item.type || 'general'),
    title: String(item.title || item.description || item.category || 'Service Request'),
    cost: Math.round(cost * 100) / 100,
    service_date: normalizeDate(item.date || item.serviceDate || item.createdAt),
    is_shared: Boolean(item.isShared || (Array.isArray(item.shares) && item.shares.length > 0)),
    status: String(item.status || 'pending_dm').toLowerCase(),
    next_approver_id: item.nextApproverId ? String(item.nextApproverId) : null,
    notes: item.notes || item.comment || null
  };
}

function mapShareToRow(serviceId, share, idx, fallbackCost) {
  if (!share || !share.lineId) return null;
  const pct = Number(share.percentage ?? share.sharePercent ?? 0);
  const amtRaw = share.shareAmount ?? share.amount ?? share.cost ?? ((Number(fallbackCost || 0) * pct) / 100);
  const shareAmount = Math.round((Number(amtRaw) || 0) * 100) / 100;
  return {
    id: String(share.id || `${serviceId}_sh_${idx}`),
    service_id: String(serviceId),
    line_id: String(share.lineId),
    area_id: share.areaId ? String(share.areaId) : null,
    rep_id: share.repId ? String(share.repId) : null,
    dm_id: share.dmId ? String(share.dmId) : null,
    lm_id: share.lmId ? String(share.lmId) : null,
    share_percent: Number.isFinite(pct) ? pct : 0,
    share_amount: shareAmount,
    status: String(share.status || 'pending_dm').toLowerCase(),
    next_approver_id: share.nextApproverId ? String(share.nextApproverId) : null,
    approved_by: Array.isArray(share.approvedBy) ? share.approvedBy : []
  };
}

function buildMigrationPlan(blob) {
  const b = (blob && typeof blob === 'object') ? blob : {};
  const rawExpenses = collectUniqueById(b.expenses, b.requestExpenses);
  const rawServices = collectUniqueById(b.services, b.requestServices);

  const expenses = [];
  let skippedExpenses = 0;
  for (const e of rawExpenses) {
    const mapped = mapExpenseToRow(e);
    if (mapped) expenses.push(mapped);
    else skippedExpenses++;
  }

  const services = [];
  const shares = [];
  let skippedServices = 0;
  for (const s of rawServices) {
    const mapped = mapServiceToRow(s);
    if (!mapped) {
      skippedServices++;
      continue;
    }
    services.push(mapped);
    if (Array.isArray(s.shares)) {
      s.shares.forEach((sh, idx) => {
        const ms = mapShareToRow(mapped.id, sh, idx, mapped.cost);
        if (ms) shares.push(ms);
      });
    }
  }

  return {
    expenses,
    services,
    shares,
    skippedExpenses,
    skippedServices
  };
}

async function run() {
  const dryRun = process.argv.includes('--dry-run');
  const force = process.argv.includes('--force');
  const client = await pool.connect();
  try {
    const markerRes = await client.query(`SELECT payload FROM app_state WHERE key = $1 LIMIT 1`, [MARKER_KEY]);
    if (markerRes.rows.length > 0 && !force) {
      console.log(`[Migrate] Already completed (${MARKER_KEY}). Use --force to re-run.`);
      return;
    }

    const masterRes = await client.query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
    const blob = (masterRes.rows[0] && masterRes.rows[0].payload) || {};
    const plan = buildMigrationPlan(blob);

    console.log(`[Migrate] Plan: expenses=${plan.expenses.length} (skipped=${plan.skippedExpenses}), services=${plan.services.length} (skipped=${plan.skippedServices}), shares=${plan.shares.length}`);
    if (dryRun) {
      console.log('[Migrate] Dry run complete; no writes performed.');
      return;
    }

    await client.query('BEGIN');
    for (const r of plan.expenses) {
      await client.query(
        `INSERT INTO expenses (
           id, requester_id, line_id, area_id, category, amount, expense_date,
           status, next_approver_id, receipt_url, notes, rejection_reason
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (id) DO NOTHING`,
        [
          r.id, r.requester_id, r.line_id, r.area_id, r.category, r.amount, r.expense_date,
          r.status, r.next_approver_id, r.receipt_url, r.notes, r.rejection_reason
        ]
      );
    }
    for (const s of plan.services) {
      await client.query(
        `INSERT INTO services (
           id, requester_id, department, line_id, area_id, target_type, target_id, target_name,
           category, title, cost, service_date, is_shared, status, next_approver_id, notes
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
         ON CONFLICT (id) DO NOTHING`,
        [
          s.id, s.requester_id, s.department, s.line_id, s.area_id, s.target_type, s.target_id, s.target_name,
          s.category, s.title, s.cost, s.service_date, s.is_shared, s.status, s.next_approver_id, s.notes
        ]
      );
    }
    for (const sh of plan.shares) {
      await client.query(
        `INSERT INTO service_shares (
           id, service_id, line_id, area_id, rep_id, dm_id, lm_id,
           share_percent, share_amount, status, next_approver_id, approved_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
         ON CONFLICT (id) DO NOTHING`,
        [
          sh.id, sh.service_id, sh.line_id, sh.area_id, sh.rep_id, sh.dm_id, sh.lm_id,
          sh.share_percent, sh.share_amount, sh.status, sh.next_approver_id, JSON.stringify(sh.approved_by)
        ]
      );
    }

    const marker = {
      migratedAt: new Date().toISOString(),
      expensesCount: plan.expenses.length,
      servicesCount: plan.services.length,
      sharesCount: plan.shares.length,
      skippedExpenses: plan.skippedExpenses,
      skippedServices: plan.skippedServices
    };
    await client.query(
      `INSERT INTO app_state (key, payload, updated_at, updated_by)
       VALUES ($1, $2::jsonb, NOW(), 'migrate-expenses-services')
       ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW(), updated_by = EXCLUDED.updated_by`,
      [MARKER_KEY, JSON.stringify(marker)]
    );
    await client.query('COMMIT');
    console.log('[Migrate] Completed successfully:', marker);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[Migrate] Failed:', err);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end().catch(() => {});
  }
}

if (require.main === module) {
  run();
}

module.exports = {
  collectUniqueById,
  mapExpenseToRow,
  mapServiceToRow,
  mapShareToRow,
  buildMigrationPlan
};
