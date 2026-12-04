const express = require('express');
const { query } = require('../config/db');
const { requireAuth, getSubordinateIds, normalizeRole } = require('../middleware/auth');
const { ensureSalesRecordsTable, getSalesMeta, getSalesSummaryRows, sqlRowToFrontendObj } = require('../utils/salesStore');

const router = express.Router();

/**
 * GET /api/reports/sales-summary
 * Returns distributor_sales_records aggregated via indexed SQL GROUP BY
 * (~30ms query, ~150 KB payload for Dashboard & Achievements).
 */
router.get('/sales-summary', requireAuth, async (req, res) => {
  try {
    const role = req.user.role;
    if (role === 'hr') {
      return res.status(403).json({ error: 'Access Denied: HR cannot access commercial sales reports.' });
    }
    const sinceRaw = req.query && req.query.since ? Number(req.query.since) : 0;
    const meta = await getSalesMeta();
    if (sinceRaw > 0 && meta.updatedMs > 0 && meta.updatedMs <= sinceRaw) {
      return res.json({ unchanged: true, updatedAt: meta.updatedAt });
    }
    let payload = await getSalesSummaryRows();
    if (role === 'admin') {
      // Full access
    } else if (role === 'medical_rep') {
      payload = payload.filter((r) => r.repId === req.user.id);
    } else if (role === 'product_manager') {
      const userLines = Array.isArray(req.user.line_ids) ? req.user.line_ids : (req.user.line_id ? [req.user.line_id] : []);
      const lineSet = new Set(userLines);
      payload = payload.filter((r) => r.lineId && lineSet.has(r.lineId));
    } else if (['general_manager', 'business_unit', 'line_manager', 'district_manager'].includes(role)) {
      const subIds = await getSubordinateIds(req.user.id);
      const allowedIds = new Set([req.user.id, ...subIds]);
      payload = payload.filter((r) =>
        allowedIds.has(r.repId) ||
        allowedIds.has(r.dmId) ||
        allowedIds.has(r.lmId)
      );
    } else {
      return res.status(403).json({ error: 'Access Denied.' });
    }
    return res.json({
      payload,
      updatedAt: meta.updatedAt
    });
  } catch (err) {
    console.error('[Reports] GET /sales-summary error:', err);
    return res.status(500).json({ error: 'Failed to generate sales summary.' });
  }
});

/**
 * POST /api/reports/pharmacy-sales
 * Server-side filtering, aggregation, and pagination over app_state.distributor_sales
 * so the browser only receives 100 rows (~35 KB) instead of downloading 20 MB.
 */
router.post('/pharmacy-sales', requireAuth, async (req, res) => {
  try {
    const actor = req.user;
    const role = normalizeRole(actor.role);
    if (role === 'hr') {
      return res.status(403).json({ error: 'Access Denied: HR cannot access commercial pharmacy sales.' });
    }
    const body = req.body || {};
    const monthKeys = Array.isArray(body.monthKeys) ? body.monthKeys.map(String) : [];
    const selectedProduct = body.selectedProduct ? String(body.selectedProduct) : 'all';
    const selectedDistributor = body.selectedDistributor ? String(body.selectedDistributor) : 'all';
    const selectedLine = body.selectedLine ? String(body.selectedLine) : 'all';
    const selectedArea = body.selectedArea ? String(body.selectedArea) : 'all';
    const selectedRep = body.selectedRep ? String(body.selectedRep) : 'all';
    const activeSalesType = body.salesType ? String(body.salesType) : 'all';
    const searchQuery = body.searchQuery ? String(body.searchQuery).trim().toLowerCase() : '';
    const viewMode = body.viewMode === 'grouped' ? 'grouped' : 'detailed';
    const sortBy = body.sortBy ? String(body.sortBy) : 'date_desc';
    const pageSize = Math.min(250, Math.max(10, Number(body.pageSize) || 100));
    let page = Math.max(1, Number(body.page) || 1);

    if (monthKeys.length === 0) {
      return res.json({ totalRows: 0, totalQuantity: 0, totalValue: 0, uniquePharmacies: 0, page: 1, pageSize, totalPages: 1, rows: [] });
    }

    await ensureSalesRecordsTable();
    const sqlWhere = [`sales_month = ANY($1::text[])`, `product_id IS NOT NULL`, `zeroed_by_bulk = FALSE`];
    const sqlParams = [monthKeys];
    if (activeSalesType === 'private') {
      sqlWhere.push(`sales_type <> 'bulk'`);
    } else if (activeSalesType === 'bulk') {
      sqlWhere.push(`sales_type = 'bulk'`);
    } else if (activeSalesType === 'returns') {
      sqlWhere.push(`(quantity < 0 OR value < 0)`);
    }
    if (selectedDistributor !== 'all') {
      const legacyMap = { dist1: 'dist_1790626000001', dist2: 'dist_1790626000002', dist3: 'dist_1790626000003' };
      const mapped = legacyMap[selectedDistributor] || selectedDistributor;
      sqlParams.push([selectedDistributor, mapped]);
      sqlWhere.push(`distributor_id = ANY($${sqlParams.length}::text[])`);
    }

    const [masterRes, salesRes] = await Promise.all([
      query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`),
      query(
        `SELECT id, batch_id, distributor_id, sales_month, tx_date, product_id, product,
                line_id, area_id, area_raw, rep_id, dm_id, lm_id, pharmacy_code, pharmacy_name,
                quantity, value, sales_type, bulk_weight, split_percent, split_parent_id, zeroed_by_bulk, extra
         FROM distributor_sales_records
         WHERE ${sqlWhere.join(' AND ')}`,
        sqlParams
      )
    ]);

    const master = (masterRes.rows[0] && masterRes.rows[0].payload) || {};
    const allSales = salesRes.rows.map(sqlRowToFrontendObj);
    const allUsers = Array.isArray(master.users) ? master.users : [];
    const allAreas = Array.isArray(master.areas) ? master.areas : [];
    const allLines = Array.isArray(master.productLines) ? master.productLines : [];

    const areaById = new Map(allAreas.map((a) => [a.id, a]));
    const userById = new Map(allUsers.map((u) => [u.id, u]));
    const prodLineIdMap = new Map();
    const prodNameLineIdMap = new Map();
    const allProdsFlat = [];
    for (const line of allLines) {
      for (const p of (Array.isArray(line.products) ? line.products : [])) {
        allProdsFlat.push({ ...p, lineId: line.id });
        prodLineIdMap.set(p.id, line.id);
        if (p.name) prodNameLineIdMap.set(String(p.name).trim().toLowerCase(), line.id);
      }
    }

    const getEffectiveLineId = (r) => {
      if (r.productId && prodLineIdMap.has(r.productId)) return prodLineIdMap.get(r.productId);
      if (r.product) {
        const pn = String(r.product).trim().toLowerCase();
        if (prodNameLineIdMap.has(pn)) return prodNameLineIdMap.get(pn);
      }
      if (r.lineId) return r.lineId;
      if (r.areaId) {
        const a = areaById.get(r.areaId);
        if (a && a.lineId) return a.lineId;
      }
      return null;
    };

    const isAdmin = role === 'admin';
    const isPM = role === 'product_manager';
    const isRep = role === 'medical_rep';

    let allowedLineIds = null;
    if (!isAdmin) {
      const uLineIds = Array.isArray(actor.line_ids) ? actor.line_ids : (actor.line_id ? [actor.line_id] : []);
      if (uLineIds.length > 0 && ['business_unit', 'line_manager', 'district_manager', 'medical_rep', 'product_manager'].includes(role)) {
        allowedLineIds = new Set(uLineIds.map(String));
      }
    }

    let allowedRepSet = null;
    let allowedAreaSet = null;
    if (!isAdmin && !isPM) {
      if (isRep) {
        allowedRepSet = new Set([actor.id]);
        allowedAreaSet = new Set(allAreas.filter((a) => a.repId === actor.id).map((a) => a.id));
      } else {
        const subIds = await getSubordinateIds(actor.id);
        allowedRepSet = new Set([actor.id, ...subIds]);
        allowedAreaSet = new Set(allAreas.filter((a) => a.repId && allowedRepSet.has(a.repId)).map((a) => a.id));
      }
    }

    const pmProductIds = isPM && Array.isArray(actor.product_ids) && actor.product_ids.length > 0 ? new Set(actor.product_ids) : null;
    if (isPM && !allowedLineIds && !pmProductIds) {
      return res.json({ totalRows: 0, totalQuantity: 0, totalValue: 0, uniquePharmacies: 0, page: 1, pageSize, totalPages: 1, rows: [] });
    }
    const monthSet = new Set(monthKeys);
    const legacyDistMap = { dist1: 'dist_1790626000001', dist2: 'dist_1790626000002', dist3: 'dist_1790626000003' };
    const mappedSelectedDist = selectedDistributor !== 'all' ? (legacyDistMap[selectedDistributor] || selectedDistributor) : null;

    let selectedProdNameLower = null;
    if (selectedProduct !== 'all') {
      const mp = allProdsFlat.find((p) => p.id === selectedProduct);
      selectedProdNameLower = mp && mp.name ? String(mp.name).trim().toLowerCase() : null;
    }

    const chosenAreaObj = selectedArea !== 'all' ? areaById.get(selectedArea) : null;
    const chosenAreaName = chosenAreaObj && chosenAreaObj.name ? String(chosenAreaObj.name).trim().toLowerCase() : null;

    let repFilterFn = null;
    if (selectedRep && selectedRep !== 'all') {
      if (selectedRep.startsWith('vacant:')) {
        const vacantAreaId = selectedRep.split(':')[1];
        const va = areaById.get(vacantAreaId);
        const vaName = va && va.name ? String(va.name).toLowerCase().trim() : null;
        repFilterFn = (r) => r.areaId === vacantAreaId || (vaName && r.area && String(r.area).toLowerCase().trim() === vaName);
      } else if (selectedRep === 'all_dms') {
        const dms = new Set(allUsers.filter((u) => normalizeRole(u.role) === 'district_manager').map((u) => u.id));
        const dmReps = new Set(allUsers.filter((u) => u.managerId && dms.has(u.managerId)).map((u) => u.id));
        repFilterFn = (r) => (r.dmId && dms.has(r.dmId)) || (r.repId && dmReps.has(r.repId));
      } else if (selectedRep === 'all_reps') {
        const reps = new Set(allUsers.filter((u) => normalizeRole(u.role) === 'medical_rep').map((u) => u.id));
        repFilterFn = (r) => Boolean(r.repId && reps.has(r.repId));
      } else {
        const targetUser = userById.get(selectedRep);
        const targetRole = targetUser ? normalizeRole(targetUser.role) : '';
        if (targetRole === 'line_manager') {
          const dms = new Set(allUsers.filter((u) => u.managerId === selectedRep).map((u) => u.id));
          const reps = new Set(allUsers.filter((u) => u.managerId === selectedRep || dms.has(u.managerId)).map((u) => u.id));
          repFilterFn = (r) => r.lmId === selectedRep || (r.dmId && dms.has(r.dmId)) || (r.repId && reps.has(r.repId));
        } else if (targetRole === 'district_manager') {
          const reps = new Set(allUsers.filter((u) => u.managerId === selectedRep).map((u) => u.id));
          const dmAreas = new Set(allAreas.filter((a) => (a.repId && reps.has(a.repId)) || a.dmId === selectedRep).map((a) => a.id));
          repFilterFn = (r) => r.dmId === selectedRep || (r.repId && reps.has(r.repId)) || (r.areaId && dmAreas.has(r.areaId));
        } else {
          const repAreas = new Set(allAreas.filter((a) => a.repId === selectedRep).map((a) => a.id));
          repFilterFn = (r) => r.repId === selectedRep || r.dmId === selectedRep || (r.areaId && repAreas.has(r.areaId));
        }
      }
    }

    const filtered = [];
    let totalQuantity = 0;
    let totalValue = 0;
    const pharmacySet = new Set();

    for (let i = 0; i < allSales.length; i++) {
      const r = allSales[i];
      if (!r || !r.productId || r.zeroedByBulk) continue;
      const mKey = r.month || (r.date ? String(r.date).slice(0, 7) : null);
      if (!mKey || !monthSet.has(mKey)) continue;

      if (activeSalesType === 'private' && r.salesType === 'bulk') continue;
      if (activeSalesType === 'bulk' && r.salesType !== 'bulk') continue;
      if (activeSalesType === 'returns' && (parseFloat(r.quantity) || 0) >= 0 && (parseFloat(r.value) || 0) >= 0) continue;

      if (searchQuery) {
        const pName = String(r.pharmacyName || '').toLowerCase();
        const pCode = String(r.pharmacyCode || '').toLowerCase();
        if (!pName.includes(searchQuery) && !pCode.includes(searchQuery)) continue;
      }

      if (selectedProduct !== 'all') {
        const matchProd = r.productId === selectedProduct || (selectedProdNameLower && r.product && String(r.product).trim().toLowerCase() === selectedProdNameLower);
        if (!matchProd) continue;
      } else if (pmProductIds && !pmProductIds.has(r.productId)) {
        continue;
      }

      if (mappedSelectedDist) {
        const rDist = legacyDistMap[r.distributorId] || r.distributorId;
        if (rDist !== mappedSelectedDist && r.distributorId !== selectedDistributor) continue;
      }

      const effLine = getEffectiveLineId(r);
      if (allowedLineIds && (!effLine || !allowedLineIds.has(String(effLine)))) continue;
      if (selectedLine !== 'all' && selectedLine !== 'none') {
        if (effLine !== selectedLine) continue;
        if (r.areaId) {
          const a = areaById.get(r.areaId);
          if (a && a.lineId && a.lineId !== selectedLine) continue;
        }
      }

      if (allowedRepSet) {
        const okRep = (r.repId && allowedRepSet.has(r.repId)) || (r.dmId && allowedRepSet.has(r.dmId)) || (r.lmId && allowedRepSet.has(r.lmId)) || (r.areaId && allowedAreaSet.has(r.areaId));
        if (!okRep) continue;
      }

      if (repFilterFn && !repFilterFn(r)) continue;

      if (selectedArea !== 'all') {
        let matchArea = r.areaId === selectedArea;
        if (!matchArea && chosenAreaName) {
          const a = r.areaId ? areaById.get(r.areaId) : null;
          if (a && a.name && String(a.name).trim().toLowerCase() === chosenAreaName) matchArea = true;
          else if (r.area && String(r.area).trim().toLowerCase() === chosenAreaName) matchArea = true;
          else if (r.areaRaw && String(r.areaRaw).trim().toLowerCase() === chosenAreaName) matchArea = true;
        }
        if (!matchArea) continue;
      }

      filtered.push(r);
      totalValue += parseFloat(r.value) || 0;
      totalQuantity += parseFloat(r.quantity) || 0;
      if (r.pharmacyName) pharmacySet.add(String(r.pharmacyName).trim().toLowerCase());
    }

    let resultRows = filtered;
    if (viewMode === 'grouped') {
      const groupedMap = new Map();
      for (let i = 0; i < filtered.length; i++) {
        const r = filtered[i];
        const key = (r.pharmacyCode && String(r.pharmacyCode).trim())
          ? `code:${String(r.pharmacyCode).trim().toLowerCase()}`
          : `name:${String(r.pharmacyName || 'Unknown').trim().toLowerCase()}`;
        let g = groupedMap.get(key);
        if (!g) {
          g = {
            id: `grp_${groupedMap.size}`,
            date: r.month || (r.date ? String(r.date).slice(0, 7) : ''),
            month: r.month || '',
            pharmacyName: r.pharmacyName || '',
            pharmacyCode: r.pharmacyCode || '',
            product: '1 invoice',
            productId: null,
            distributorId: r.distributorId || null,
            areaId: r.areaId || null,
            areaRaw: r.areaRaw || '',
            repId: r.repId || null,
            quantity: 0,
            value: 0,
            salesType: r.salesType || 'private',
            txCount: 0,
            isGroupedRow: true
          };
          groupedMap.set(key, g);
        }
        g.txCount += 1;
        g.product = `${g.txCount} invoices`;
        g.quantity += parseFloat(r.quantity) || 0;
        g.value += parseFloat(r.value) || 0;
        if (!g.pharmacyName && r.pharmacyName) g.pharmacyName = r.pharmacyName;
        if (!g.areaId && r.areaId) g.areaId = r.areaId;
        if (!g.repId && r.repId) g.repId = r.repId;
        if (r.month && (!g.month || r.month > g.month)) {
          g.month = r.month;
          g.date = r.month;
        }
      }
      resultRows = Array.from(groupedMap.values());
    }

    if (sortBy === 'value_desc' || (viewMode === 'grouped' && sortBy === 'date_desc')) {
      resultRows.sort((a, b) => (parseFloat(b.value) || 0) - (parseFloat(a.value) || 0));
    } else if (sortBy === 'value_asc') {
      resultRows.sort((a, b) => (parseFloat(a.value) || 0) - (parseFloat(b.value) || 0));
    } else if (sortBy === 'qty_desc') {
      resultRows.sort((a, b) => (parseFloat(b.quantity) || 0) - (parseFloat(a.quantity) || 0));
    } else {
      resultRows.sort((a, b) => (b.date || b.month || '').localeCompare(a.date || a.month || ''));
    }

    const totalRows = resultRows.length;
    const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
    if (page > totalPages) page = totalPages;
    const startIdx = (page - 1) * pageSize;
    const pageRows = resultRows.slice(startIdx, startIdx + pageSize);

    return res.json({
      totalRows,
      totalQuantity,
      totalValue,
      uniquePharmacies: pharmacySet.size,
      page,
      pageSize,
      totalPages,
      rows: pageRows
    });
  } catch (err) {
    console.error('[Reports] POST /pharmacy-sales error:', err);
    return res.status(500).json({ error: 'Failed to load pharmacy sales report.' });
  }
});

/**
 * GET /api/reports/achievements
 * Uses territory_history (SCD Type 2) to attribute historical sales to the rep who held the territory that month.
 */
router.get('/achievements', requireAuth, async (req, res) => {
  try {
    const role = req.user.role;
    if (role === 'hr') {
      return res.status(403).json({ error: 'Access Denied: HR cannot access commercial sales reports.' });
    }

    const lineId = req.query.lineId && req.query.lineId !== 'all' ? String(req.query.lineId) : null;
    const yearPrefix = req.query.year ? `${String(req.query.year).slice(0, 4)}%` : '%';

    let allowedRepIds = null;
    let allowedLineIds = null;

    if (role === 'admin') {
      allowedRepIds = null;
    } else if (role === 'general_manager' || role === 'business_unit' || role === 'line_manager' || role === 'district_manager') {
      const subIds = await getSubordinateIds(req.user.id);
      allowedRepIds = [req.user.id, ...subIds];
    } else if (role === 'product_manager') {
      allowedLineIds = Array.isArray(req.user.line_ids) ? req.user.line_ids : (req.user.line_id ? [req.user.line_id] : []);
      if (allowedLineIds.length === 0) return res.json({ data: [] });
    } else if (role === 'medical_rep') {
      allowedRepIds = [req.user.id];
    } else {
      return res.status(403).json({ error: 'Access Denied.' });
    }

    const sql = `
      SELECT
        s.area_id,
        COALESCE(t.name, 'Unassigned Territory') AS area_name,
        COALESCE(th.rep_id, s.rep_id, t.rep_id) AS effective_rep_id,
        s.line_id,
        s.sales_month,
        SUM(s.quantity) AS actual_units,
        SUM(s.value) AS actual_value,
        0::numeric AS target_value
      FROM distributor_sales_records s
      LEFT JOIN territories t ON t.id = s.area_id
      LEFT JOIN territory_history th
        ON th.area_id = s.area_id
       AND s.sales_month ~ '^\d{4}-\d{2}$'
       AND (s.sales_month || '-01')::date >= th.start_date
       AND (th.end_date IS NULL OR (s.sales_month || '-01')::date <= th.end_date)
      WHERE s.sales_month LIKE $1
        AND ($2::text IS NULL OR s.line_id = $2)
        AND ($3::text[] IS NULL OR COALESCE(th.rep_id, s.rep_id, t.rep_id) = ANY($3::text[]))
        AND ($4::text[] IS NULL OR s.line_id = ANY($4::text[]))
      GROUP BY s.area_id, t.name, COALESCE(th.rep_id, s.rep_id, t.rep_id), s.line_id, s.sales_month
      ORDER BY s.sales_month ASC, area_name ASC
    `;

    const r = await query(sql, [yearPrefix, lineId, allowedRepIds, allowedLineIds]);
    return res.json({ data: r.rows });
  } catch (err) {
    console.error('[Reports] Achievements error:', err);
    return res.status(500).json({ error: 'Failed to generate achievements report.' });
  }
});

/**
 * GET /api/reports/costing
 * Strictly denies HR per BACKEND_MIGRATION_ROADMAP.md Section 9.
 */
router.get('/costing', requireAuth, async (req, res) => {
  try {
    const role = req.user.role;
    if (role === 'hr' || !['admin', 'general_manager', 'business_unit', 'line_manager', 'district_manager', 'medical_rep', 'product_manager'].includes(role)) {
      return res.status(403).json({ error: 'Access Denied: Financial costing reports are restricted.' });
    }

    let allowedRequesterIds = null;
    let allowedLineIds = null;

    if (role === 'admin') {
      allowedRequesterIds = null;
    } else if (role === 'product_manager') {
      allowedLineIds = Array.isArray(req.user.line_ids) ? req.user.line_ids : (req.user.line_id ? [req.user.line_id] : []);
      if (allowedLineIds.length === 0) return res.json({ data: [] });
    } else if (role === 'medical_rep') {
      allowedRequesterIds = [req.user.id];
    } else {
      const subIds = await getSubordinateIds(req.user.id);
      allowedRequesterIds = [req.user.id, ...subIds];
    }

    const r = await query(
      `WITH costing_rows AS (
         SELECT
           s.target_id,
           s.target_name,
           s.category,
           s.line_id,
           s.cost AS effective_cost
         FROM services s
         WHERE s.is_shared = FALSE
           AND s.status = 'approved'
           AND ($1::text[] IS NULL OR s.requester_id = ANY($1::text[]))
           AND ($2::text[] IS NULL OR s.line_id = ANY($2::text[]))
         UNION ALL
         SELECT
           s.target_id,
           s.target_name,
           s.category,
           sh.line_id,
           sh.share_amount AS effective_cost
         FROM services s
         INNER JOIN service_shares sh ON sh.service_id = s.id
         WHERE s.is_shared = TRUE
           AND s.status <> 'rejected'
           AND s.status <> 'cancelled'
           AND sh.status = 'approved'
           AND ($1::text[] IS NULL OR sh.rep_id = ANY($1::text[]) OR s.requester_id = ANY($1::text[]))
           AND ($2::text[] IS NULL OR sh.line_id = ANY($2::text[]))
       )
       SELECT
         target_id,
         target_name,
         category,
         line_id,
         COUNT(*) AS tx_count,
         ROUND(SUM(effective_cost)::numeric, 2) AS total_cost
       FROM costing_rows
       GROUP BY target_id, target_name, category, line_id
       ORDER BY total_cost DESC`,
      [allowedRequesterIds, allowedLineIds]
    );
    return res.json({ data: r.rows });
  } catch (err) {
    console.error('[Reports] Costing error:', err);
    return res.status(500).json({ error: 'Failed to generate costing report.' });
  }
});

module.exports = router;
