const express = require('express');
const { query } = require('../config/db');
const { requireAuth, getSubordinateIds, normalizeRole } = require('../middleware/auth');
const { ensureSalesRecordsTable, getSalesMeta, getSalesSummaryRows, sqlRowToFrontendObj } = require('../utils/salesStore');
const { resolveActorLineIds, resolvePmProductIds } = require('../utils/actorLines');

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
      const curMaster = await query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
      const master = curMaster.rows[0]?.payload || null;
      const lineSet = resolveActorLineIds(req.user, master);
      // Effective line comes from the product, not the stored lineId.
      const productLineById = new Map();
      (Array.isArray(master && master.productLines) ? master.productLines : []).forEach((line) => {
        (Array.isArray(line && line.products) ? line.products : []).forEach((prod) => {
          if (prod && prod.id != null) productLineById.set(String(prod.id), String(line.id));
        });
      });
      const pmProductIds = resolvePmProductIds(req.user, master, lineSet);
      payload = payload.filter((r) => {
        const effLine = (r.productId && productLineById.get(String(r.productId))) || r.lineId;
        if (!effLine || !lineSet.has(String(effLine))) return false;
        if (pmProductIds && !pmProductIds.has(String(r.productId))) return false;
        return true;
      });
    } else if (['general_manager', 'business_unit', 'line_manager', 'district_manager'].includes(role)) {
      const subIds = await getSubordinateIds(req.user.id);
      const allowedIds = new Set([req.user.id, ...subIds].map(String));
      // Manager rows pass by repId in the subtree only: a dmId/lmId stamp on
      // another subtree's rep row must not leak it here. The one exception
      // is a vacant row (no repId) in an area owned by this subtree, which
      // Achievements/Dashboard roll into the line totals.
      const curMaster = await query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
      const master = curMaster.rows[0]?.payload || {};
      const vacantAreaIds = new Set(
        (Array.isArray(master.areas) ? master.areas : [])
          .filter((a) => a && a.id != null && !a.repId && [a.dmId, a.lmId, a.buId, a.managerId, a.districtManagerId]
            .some((id) => id != null && allowedIds.has(String(id))))
          .map((a) => String(a.id))
      );
      payload = payload.filter((r) =>
        (r.repId != null && allowedIds.has(String(r.repId))) ||
        (r.repId == null && r.areaId != null && vacantAreaIds.has(String(r.areaId)))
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
    if (monthKeys.length > 24) {
      return res.status(400).json({ error: 'A maximum of 24 months can be queried at once.' });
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
    if (selectedProduct !== 'all') {
      sqlParams.push(selectedProduct);
      sqlWhere.push(`product_id = $${sqlParams.length}`);
    }
    // No raw line_id SQL prefilter: a row's effective line comes from its
    // product/area (getEffectiveLineId below), and the stored line_id can
    // disagree, which silently dropped rows the client fallback kept.
    if (selectedArea !== 'all') {
      sqlParams.push([selectedArea]);
      sqlWhere.push(`area_id = ANY($${sqlParams.length}::text[])`);
    }
    // No rep_id SQL prefilter: selectedRep may be a DM/LM whose team rows
    // carry the reps' ids, so team filtering happens in repFilterFn below.

    const PHARMACY_SALES_LIMIT = 50000;
    const [masterRes, salesRes] = await Promise.all([
      query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`),
      query(
        `SELECT id, batch_id, distributor_id, sales_month, tx_date, product_id, product,
                line_id, area_id, area_raw, rep_id, dm_id, lm_id, pharmacy_code, pharmacy_name,
                quantity, value, sales_type, bulk_weight, split_percent, split_parent_id, zeroed_by_bulk, extra
         FROM distributor_sales_records
         WHERE ${sqlWhere.join(' AND ')}
         ORDER BY tx_date ASC NULLS LAST, id ASC
         LIMIT ${PHARMACY_SALES_LIMIT}`,
        sqlParams
      )
    ]);
    const truncated = salesRes.rows.length >= PHARMACY_SALES_LIMIT;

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
      const resolvedLines = resolveActorLineIds(actor, master);
      if (resolvedLines.size > 0 && ['business_unit', 'line_manager', 'district_manager', 'medical_rep', 'product_manager'].includes(role)) {
        allowedLineIds = resolvedLines;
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

    const pmProductIds = isPM ? resolvePmProductIds(actor, master, allowedLineIds) : null;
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
        repFilterFn = (r) => r.areaId === vacantAreaId || (vaName && va && r.lineId === va.lineId && r.area && String(r.area).toLowerCase().trim() === vaName);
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
          const reps = new Set(allUsers.filter((u) => u.managerId === selectedRep || u.dmId === selectedRep || dms.has(u.managerId) || dms.has(u.dmId)).map((u) => u.id));
          repFilterFn = (r) => r.lmId === selectedRep || (r.dmId && dms.has(r.dmId)) || (r.repId && reps.has(r.repId));
        } else if (targetRole === 'district_manager') {
          const reps = new Set(allUsers.filter((u) => u.managerId === selectedRep || u.dmId === selectedRep).map((u) => u.id));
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

      if (pmProductIds && !pmProductIds.has(String(r.productId || ''))) continue;
      if (selectedProduct !== 'all') {
        const matchProd = r.productId === selectedProduct || (selectedProdNameLower && r.product && String(r.product).trim().toLowerCase() === selectedProdNameLower);
        if (!matchProd) continue;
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

    const responseBody = {
      totalRows,
      totalQuantity,
      totalValue,
      uniquePharmacies: pharmacySet.size,
      page,
      pageSize,
      totalPages,
      rows: pageRows
    };
    if (truncated) {
      responseBody.truncated = true;
    }
    return res.json(responseBody);
  } catch (err) {
    console.error('[Reports] POST /pharmacy-sales error:', err);
    return res.status(500).json({ error: 'Failed to load pharmacy sales report.' });
  }
});


/**
 * GET /api/reports/sales-aggregates
 * Server-side SQL aggregation over distributor_sales_records so reports can stop
 * scanning the full client ledger in memory.
 */
router.get('/sales-aggregates', requireAuth, async (req, res) => {
  try {
    const role = normalizeRole(req.user.role);
    if (role === 'hr') {
      return res.status(403).json({ error: 'Access Denied: HR cannot access commercial sales aggregates.' });
    }

    const GROUP_COLUMNS = {
      month: { keyExpr: 'sales_month', labelExpr: 'sales_month' },
      product: { keyExpr: "COALESCE(product_id, '')", labelExpr: "COALESCE(NULLIF(product, ''), product_id, '')" },
      rep: { keyExpr: "COALESCE(rep_id, '')", labelExpr: "COALESCE(rep_id, '')" },
      area: { keyExpr: "COALESCE(area_id, '')", labelExpr: "COALESCE(NULLIF(area_raw, ''), area_id, '')" },
      line: { keyExpr: "COALESCE(line_id, '')", labelExpr: "COALESCE(line_id, '')" }
    };

    const rawGroupBy = req.query && req.query.groupBy ? String(req.query.groupBy).trim().toLowerCase() : 'month';
    const groupSpec = GROUP_COLUMNS[rawGroupBy];
    if (!groupSpec) {
      return res.status(400).json({ error: 'Invalid groupBy. Allowed: month, product, rep, area, line.' });
    }

    const rawMonths = req.query && req.query.months ? String(req.query.months).trim() : '';
    const monthKeys = rawMonths
      ? rawMonths.split(',').map((m) => m.trim()).filter((m) => /^\d{4}-\d{2}$/.test(m))
      : [];
    if (monthKeys.length > 24) {
      return res.status(400).json({ error: 'A maximum of 24 months can be queried at once.' });
    }

    await ensureSalesRecordsTable();
    const where = ['zeroed_by_bulk = FALSE'];
    const params = [];

    if (monthKeys.length > 0) {
      params.push(monthKeys);
      where.push(`sales_month = ANY($${params.length}::text[])`);
    }
    const lineFilter = req.query && req.query.line ? String(req.query.line).trim() : '';
    if (lineFilter && lineFilter !== 'all') {
      params.push(lineFilter);
      where.push(`line_id = $${params.length}`);
    }
    const distFilter = req.query && req.query.distributor ? String(req.query.distributor).trim() : '';
    if (distFilter && distFilter !== 'all') {
      params.push(distFilter);
      where.push(`distributor_id = $${params.length}`);
    }

    if (role !== 'admin') {
      const masterRes = await query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
      const master = (masterRes.rows[0] && masterRes.rows[0].payload) || {};
      const actorLineSet = resolveActorLineIds(req.user, master);
      if (['business_unit', 'line_manager', 'product_manager'].includes(role)) {
        const lineIds = Array.from(actorLineSet);
        if (lineIds.length === 0) {
          return res.json({ groupBy: rawGroupBy, totalRows: 0, totalQuantity: 0, totalValue: 0, rows: [] });
        }
        params.push(lineIds);
        where.push(`line_id = ANY($${params.length}::text[])`);
      } else {
        const subIds = await getSubordinateIds(req.user.id);
        const teamIds = Array.from(new Set([String(req.user.id), ...subIds.map(String)]));
        params.push(teamIds);
        const idx = params.length;
        where.push(`(rep_id = ANY($${idx}::text[]) OR dm_id = ANY($${idx}::text[]) OR lm_id = ANY($${idx}::text[]))`);
      }
    }

    const sql = `
      SELECT ${groupSpec.keyExpr} AS group_key,
             ${groupSpec.labelExpr} AS group_label,
             COUNT(*)::int AS row_count,
             COALESCE(SUM(quantity), 0)::float8 AS total_quantity,
             COALESCE(SUM(value), 0)::float8 AS total_value
      FROM distributor_sales_records
      WHERE ${where.join(' AND ')}
      GROUP BY 1, 2
      ORDER BY total_value DESC, group_key ASC
    `;
    const dbRes = await query(sql, params);
    let totalRows = 0;
    let totalQuantity = 0;
    let totalValue = 0;
    const rows = (dbRes.rows || []).map((r) => {
      const rc = Number(r.row_count || 0);
      const tq = Number(r.total_quantity || 0);
      const tv = Number(r.total_value || 0);
      totalRows += rc;
      totalQuantity += tq;
      totalValue += tv;
      return {
        key: r.group_key,
        label: r.group_label,
        rowCount: rc,
        totalQuantity: tq,
        totalValue: tv
      };
    });

    return res.json({
      groupBy: rawGroupBy,
      totalRows,
      totalQuantity,
      totalValue,
      rows
    });
  } catch (err) {
    console.error('[Reports] GET /sales-aggregates error:', err);
    return res.status(500).json({ error: 'Failed to load sales aggregates.' });
  }
});

module.exports = router;
