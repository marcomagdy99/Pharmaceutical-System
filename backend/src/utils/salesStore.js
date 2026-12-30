const { pool, query } = require('../config/db');

let salesTableEnsured = false;

async function ensureSalesRecordsTable() {
  if (salesTableEnsured) return;

  await query(`
    CREATE TABLE IF NOT EXISTS app_state (
      key TEXT PRIMARY KEY,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT
    )
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS distributor_sales_records (
      id TEXT PRIMARY KEY,
      batch_id TEXT,
      distributor_id TEXT,
      sales_month TEXT NOT NULL DEFAULT '',
      tx_date TEXT,
      product_id TEXT,
      product TEXT,
      line_id TEXT,
      area_id TEXT,
      area_raw TEXT,
      rep_id TEXT,
      dm_id TEXT,
      lm_id TEXT,
      pharmacy_code TEXT,
      pharmacy_name TEXT,
      quantity NUMERIC(14,2),
      value NUMERIC(16,2) NOT NULL DEFAULT 0,
      sales_type TEXT NOT NULL DEFAULT 'private',
      bulk_weight NUMERIC(10,4),
      split_percent NUMERIC(10,4),
      split_parent_id TEXT,
      zeroed_by_bulk BOOLEAN NOT NULL DEFAULT FALSE,
      extra JSONB NOT NULL DEFAULT '{}'::jsonb
    )
  `);

  await Promise.all([
    query(`CREATE INDEX IF NOT EXISTS idx_dsr_month ON distributor_sales_records(sales_month)`),
    query(`CREATE INDEX IF NOT EXISTS idx_dsr_line_month ON distributor_sales_records(line_id, sales_month)`),
    query(`CREATE INDEX IF NOT EXISTS idx_dsr_area_month ON distributor_sales_records(area_id, sales_month)`),
    query(`CREATE INDEX IF NOT EXISTS idx_dsr_rep_month ON distributor_sales_records(rep_id, sales_month)`),
    query(`CREATE INDEX IF NOT EXISTS idx_dsr_product_month ON distributor_sales_records(product_id, sales_month)`),
    query(`CREATE INDEX IF NOT EXISTS idx_dsr_batch ON distributor_sales_records(batch_id)`)
  ]);

  await query(`CREATE TABLE IF NOT EXISTS distributor_sales_staging (LIKE distributor_sales_records INCLUDING DEFAULTS)`);
  // Missing quantity is unknown (NULL), not 0 units: drop the old NOT NULL
  // DEFAULT 0 on tables created before that rule, in both ledgers.
  await query(`ALTER TABLE distributor_sales_records ALTER COLUMN quantity DROP NOT NULL`).catch(() => {});
  await query(`ALTER TABLE distributor_sales_records ALTER COLUMN quantity DROP DEFAULT`).catch(() => {});
  await query(`ALTER TABLE distributor_sales_staging ALTER COLUMN quantity DROP NOT NULL`).catch(() => {});
  await query(`ALTER TABLE distributor_sales_staging ALTER COLUMN quantity DROP DEFAULT`).catch(() => {});
  await query(`ALTER TABLE distributor_sales_staging ADD COLUMN IF NOT EXISTS upload_batch_id TEXT`);
  await query(`ALTER TABLE distributor_sales_staging ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`);
  await query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_dss_upload_batch_row ON distributor_sales_staging(upload_batch_id, id)`);
  await query(`DELETE FROM distributor_sales_staging WHERE created_at < NOW() - INTERVAL '1 day'`).catch(() => {});

  // One-time auto-migration from legacy app_state.distributor_sales JSONB if SQL table is empty
  const countRes = await query(`SELECT EXISTS(SELECT 1 FROM distributor_sales_records LIMIT 1) AS has_rows`);
  if (!countRes.rows[0]?.has_rows) {
    const metaCheck = await query(`SELECT 1 FROM app_state WHERE key = 'distributor_sales_meta' LIMIT 1`);
    if (metaCheck.rows.length === 0) {
      const legacyRes = await query(`SELECT payload, updated_at, updated_by FROM app_state WHERE key = 'distributor_sales' LIMIT 1`);
      if (legacyRes.rows.length > 0 && Array.isArray(legacyRes.rows[0].payload) && legacyRes.rows[0].payload.length > 0) {
        const legacyRows = legacyRes.rows[0].payload;
        const CHUNK = 500;
        for (let i = 0; i < legacyRows.length; i += CHUNK) {
          await insertSalesRowsChunk(legacyRows.slice(i, i + CHUNK));
        }
        await query(
          `INSERT INTO app_state (key, payload, updated_at, updated_by)
           VALUES ('distributor_sales_meta', $1::jsonb, COALESCE($2, NOW()), $3)
           ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by`,
          [JSON.stringify({ rowCount: legacyRows.length, migratedFromJsonb: true }), legacyRes.rows[0].updated_at, legacyRes.rows[0].updated_by || 'auto-migrate']
        );
      }
    }
  }

  salesTableEnsured = true;
}

function normalizeRowForSql(r, idx) {
  const knownKeys = new Set([
    'id', 'batchId', 'distributorId', 'month', 'date', 'productId', 'product',
    'lineId', 'areaId', 'areaRaw', 'repId', 'dmId', 'lmId', 'pharmacyCode',
    'pharmacyName', 'quantity', 'value', 'salesType', 'bulkWeight',
    'splitPercent', 'splitParentId', 'zeroedByBulk'
  ]);
  const extra = {};
  for (const [k, v] of Object.entries(r || {})) {
    if (!knownKeys.has(k) && v !== undefined) {
      extra[k] = v;
    }
  }
  const id = (r && r.id) ? String(r.id) : `dsale_sql_${Date.now()}_${idx}`;
  const month = (r && r.month) ? String(r.month) : (r && r.date ? String(r.date).slice(0, 7) : '');
  const qty = (r && r.quantity !== null && r.quantity !== undefined && r.quantity !== '')
    ? Number(r.quantity) : null;
  const val = Number(r && r.value);
  const bw = (r && r.bulkWeight !== undefined && r.bulkWeight !== null && r.bulkWeight !== '') ? Number(r.bulkWeight) : null;
  const sp = (r && r.splitPercent !== undefined && r.splitPercent !== null && r.splitPercent !== '') ? Number(r.splitPercent) : null;

  return {
    id,
    batch_id: r && r.batchId ? String(r.batchId) : null,
    distributor_id: r && r.distributorId ? String(r.distributorId) : null,
    sales_month: month,
    tx_date: r && r.date ? String(r.date) : null,
    product_id: r && r.productId ? String(r.productId) : null,
    product: r && r.product ? String(r.product) : '',
    line_id: r && r.lineId ? String(r.lineId) : null,
    area_id: r && r.areaId ? String(r.areaId) : null,
    area_raw: r && r.areaRaw ? String(r.areaRaw) : '',
    rep_id: r && r.repId ? String(r.repId) : null,
    dm_id: r && r.dmId ? String(r.dmId) : null,
    lm_id: r && r.lmId ? String(r.lmId) : null,
    pharmacy_code: r && r.pharmacyCode ? String(r.pharmacyCode) : '',
    pharmacy_name: r && r.pharmacyName ? String(r.pharmacyName) : '',
    quantity: Number.isFinite(qty) ? qty : null,
    value: Number.isFinite(val) ? val : 0,
    sales_type: (r && r.salesType) ? String(r.salesType) : 'private',
    bulk_weight: Number.isFinite(bw) ? bw : null,
    split_percent: Number.isFinite(sp) ? sp : null,
    split_parent_id: r && r.splitParentId ? String(r.splitParentId) : null,
    zeroed_by_bulk: Boolean(r && r.zeroedByBulk),
    extra
  };
}

function salesWritePlan(mode, { isFinal = true, batchId = null, rowCount = 0 } = {}) {
  if (mode === 'replace') {
    if (isFinal === false) {
      return { useStaging: true, swap: false, cleanBatch: false, batchId };
    }
    return {
      useStaging: Number(rowCount) > 0,
      swap: true,
      cleanBatch: true,
      batchId
    };
  }
  return { useStaging: false, swap: false, cleanBatch: false, batchId: null };
}

async function insertSalesRowsChunk(rows, options = {}) {
  if (!Array.isArray(rows) || rows.length === 0) return { inserted: 0, skipped: 0 };
  const runner = options.client || { query };
  const stagingBatchId = options.stagingBatchId ? String(options.stagingBatchId) : null;
  const onConflict = options.onConflict === 'nothing' ? 'nothing' : 'update';
  const SUB_CHUNK = 500;
  let inserted = 0;

  for (let start = 0; start < rows.length; start += SUB_CHUNK) {
    const slice = rows.slice(start, start + SUB_CHUNK);
    const prepared = slice.map((r, i) => normalizeRowForSql(r, start + i));

    if (stagingBatchId) {
      const res = await runner.query(
        `INSERT INTO distributor_sales_staging (
           upload_batch_id, id, batch_id, distributor_id, sales_month, tx_date, product_id, product,
           line_id, area_id, area_raw, rep_id, dm_id, lm_id, pharmacy_code, pharmacy_name,
           quantity, value, sales_type, bulk_weight, split_percent, split_parent_id, zeroed_by_bulk, extra
         )
         SELECT
           $2::text, x.id, x.batch_id, x.distributor_id, COALESCE(x.sales_month, ''), x.tx_date, x.product_id, x.product,
           x.line_id, x.area_id, x.area_raw, x.rep_id, x.dm_id, x.lm_id, x.pharmacy_code, x.pharmacy_name,
           x.quantity, COALESCE(x.value, 0), COALESCE(x.sales_type, 'private'),
           x.bulk_weight, x.split_percent, x.split_parent_id, COALESCE(x.zeroed_by_bulk, FALSE), COALESCE(x.extra, '{}'::jsonb)
         FROM jsonb_to_recordset($1::jsonb) AS x(
           id TEXT, batch_id TEXT, distributor_id TEXT, sales_month TEXT, tx_date TEXT,
           product_id TEXT, product TEXT, line_id TEXT, area_id TEXT, area_raw TEXT,
           rep_id TEXT, dm_id TEXT, lm_id TEXT, pharmacy_code TEXT, pharmacy_name TEXT,
           quantity NUMERIC, value NUMERIC, sales_type TEXT, bulk_weight NUMERIC,
           split_percent NUMERIC, split_parent_id TEXT, zeroed_by_bulk BOOLEAN, extra JSONB
         )
         ON CONFLICT (upload_batch_id, id) DO UPDATE SET
           batch_id = EXCLUDED.batch_id,
           distributor_id = EXCLUDED.distributor_id,
           sales_month = EXCLUDED.sales_month,
           tx_date = EXCLUDED.tx_date,
           product_id = EXCLUDED.product_id,
           product = EXCLUDED.product,
           line_id = EXCLUDED.line_id,
           area_id = EXCLUDED.area_id,
           area_raw = EXCLUDED.area_raw,
           rep_id = EXCLUDED.rep_id,
           dm_id = EXCLUDED.dm_id,
           lm_id = EXCLUDED.lm_id,
           pharmacy_code = EXCLUDED.pharmacy_code,
           pharmacy_name = EXCLUDED.pharmacy_name,
           quantity = EXCLUDED.quantity,
           value = EXCLUDED.value,
           sales_type = EXCLUDED.sales_type,
           bulk_weight = EXCLUDED.bulk_weight,
           split_percent = EXCLUDED.split_percent,
           split_parent_id = EXCLUDED.split_parent_id,
           zeroed_by_bulk = EXCLUDED.zeroed_by_bulk,
           extra = EXCLUDED.extra
         RETURNING id`,
        [JSON.stringify(prepared), stagingBatchId]
      );
      inserted += res.rowCount || 0;
    } else {
      const conflictSql = onConflict === 'nothing'
        ? 'ON CONFLICT (id) DO NOTHING'
        : `ON CONFLICT (id) DO UPDATE SET
             batch_id = EXCLUDED.batch_id,
             distributor_id = EXCLUDED.distributor_id,
             sales_month = EXCLUDED.sales_month,
             tx_date = EXCLUDED.tx_date,
             product_id = EXCLUDED.product_id,
             product = EXCLUDED.product,
             line_id = EXCLUDED.line_id,
             area_id = EXCLUDED.area_id,
             area_raw = EXCLUDED.area_raw,
             rep_id = EXCLUDED.rep_id,
             dm_id = EXCLUDED.dm_id,
             lm_id = EXCLUDED.lm_id,
             pharmacy_code = EXCLUDED.pharmacy_code,
             pharmacy_name = EXCLUDED.pharmacy_name,
             quantity = EXCLUDED.quantity,
             value = EXCLUDED.value,
             sales_type = EXCLUDED.sales_type,
             bulk_weight = EXCLUDED.bulk_weight,
             split_percent = EXCLUDED.split_percent,
             split_parent_id = EXCLUDED.split_parent_id,
             zeroed_by_bulk = EXCLUDED.zeroed_by_bulk,
             extra = EXCLUDED.extra`;
      const res = await runner.query(
        `INSERT INTO distributor_sales_records (
           id, batch_id, distributor_id, sales_month, tx_date, product_id, product,
           line_id, area_id, area_raw, rep_id, dm_id, lm_id, pharmacy_code, pharmacy_name,
           quantity, value, sales_type, bulk_weight, split_percent, split_parent_id, zeroed_by_bulk, extra
         )
         SELECT
           x.id, x.batch_id, x.distributor_id, COALESCE(x.sales_month, ''), x.tx_date, x.product_id, x.product,
           x.line_id, x.area_id, x.area_raw, x.rep_id, x.dm_id, x.lm_id, x.pharmacy_code, x.pharmacy_name,
           x.quantity, COALESCE(x.value, 0), COALESCE(x.sales_type, 'private'),
           x.bulk_weight, x.split_percent, x.split_parent_id, COALESCE(x.zeroed_by_bulk, FALSE), COALESCE(x.extra, '{}'::jsonb)
         FROM jsonb_to_recordset($1::jsonb) AS x(
           id TEXT, batch_id TEXT, distributor_id TEXT, sales_month TEXT, tx_date TEXT,
           product_id TEXT, product TEXT, line_id TEXT, area_id TEXT, area_raw TEXT,
           rep_id TEXT, dm_id TEXT, lm_id TEXT, pharmacy_code TEXT, pharmacy_name TEXT,
           quantity NUMERIC, value NUMERIC, sales_type TEXT, bulk_weight NUMERIC,
           split_percent NUMERIC, split_parent_id TEXT, zeroed_by_bulk BOOLEAN, extra JSONB
         )
         ${conflictSql}
         RETURNING id`,
        [JSON.stringify(prepared)]
      );
      inserted += res.rowCount || 0;
    }
  }
  return { inserted, skipped: Math.max(0, rows.length - inserted) };
}

function sqlRowToFrontendObj(s) {
  const base = (s.extra && typeof s.extra === 'object') ? { ...s.extra } : {};
  base.id = s.id;
  if (s.batch_id) base.batchId = s.batch_id;
  if (s.distributor_id) base.distributorId = s.distributor_id;
  base.month = s.sales_month || '';
  base.date = s.tx_date || null;
  if (s.product_id) base.productId = s.product_id;
  base.product = s.product || '';
  base.lineId = s.line_id || null;
  base.areaId = s.area_id || null;
  base.areaRaw = s.area_raw || '';
  base.repId = s.rep_id || null;
  base.dmId = s.dm_id || null;
  base.lmId = s.lm_id || null;
  base.pharmacyCode = s.pharmacy_code || '';
  base.pharmacyName = s.pharmacy_name || '';
  base.quantity = s.quantity !== null && s.quantity !== undefined ? Number(s.quantity) : null;
  base.value = Number(s.value || 0);
  if (s.sales_type && s.sales_type !== 'private') base.salesType = s.sales_type;
  if (s.bulk_weight !== null && s.bulk_weight !== undefined) base.bulkWeight = Number(s.bulk_weight);
  if (s.split_percent !== null && s.split_percent !== undefined) base.splitPercent = Number(s.split_percent);
  if (s.split_parent_id) base.splitParentId = s.split_parent_id;
  if (s.zeroed_by_bulk) base.zeroedByBulk = true;
  return base;
}

async function getSalesMeta() {
  await ensureSalesRecordsTable();
  const res = await query(`SELECT updated_at, payload FROM app_state WHERE key = 'distributor_sales_meta' LIMIT 1`);
  if (res.rows.length > 0) {
    const updatedAt = res.rows[0].updated_at;
    return { updatedAt, updatedMs: updatedAt ? new Date(updatedAt).getTime() : 0 };
  }
  return { updatedAt: null, updatedMs: 0 };
}

async function saveSalesRows(rows, mode, updatedBy, options = {}) {
  await ensureSalesRecordsTable();
  const rowList = Array.isArray(rows) ? rows : [];
  const isFinal = !(options && options.isFinal === false);
  const batchId = (options && options.batchId)
    ? String(options.batchId)
    : `srv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const plan = salesWritePlan(mode, { isFinal, batchId, rowCount: rowList.length });

  if (plan.useStaging) {
    // Prune abandoned staging rows older than 1 day on every staged write
    await query(`DELETE FROM distributor_sales_staging WHERE created_at < NOW() - INTERVAL '1 day'`);
  }

  if (plan.useStaging && rowList.length > 0) {
    await insertSalesRowsChunk(rowList, { stagingBatchId: batchId });
  }

  if (plan.useStaging && !plan.swap) {
    return { staged: true, updatedAt: null, rowCount: null, batchId };
  }

  if (plan.swap) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`DELETE FROM distributor_sales_records`);
      const insRes = await client.query(
        `INSERT INTO distributor_sales_records (
           id, batch_id, distributor_id, sales_month, tx_date, product_id, product,
           line_id, area_id, area_raw, rep_id, dm_id, lm_id, pharmacy_code, pharmacy_name,
           quantity, value, sales_type, bulk_weight, split_percent, split_parent_id, zeroed_by_bulk, extra
         )
         SELECT
           id, batch_id, distributor_id, sales_month, tx_date, product_id, product,
           line_id, area_id, area_raw, rep_id, dm_id, lm_id, pharmacy_code, pharmacy_name,
           quantity, value, sales_type, bulk_weight, split_percent, split_parent_id, zeroed_by_bulk, extra
         FROM distributor_sales_staging
         WHERE upload_batch_id = $1`,
        [batchId]
      );
      await client.query(`DELETE FROM distributor_sales_staging WHERE upload_batch_id = $1`, [batchId]);
      const rowCount = insRes.rowCount || 0;
      const up = await client.query(
        `INSERT INTO app_state (key, payload, updated_at, updated_by)
         VALUES ('distributor_sales_meta', $1::jsonb, NOW(), $2)
         ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW(), updated_by = EXCLUDED.updated_by
         RETURNING updated_at`,
        [JSON.stringify({ rowCount }), updatedBy || 'system']
      );
      await client.query('COMMIT');
      return { updatedAt: up.rows[0].updated_at, rowCount, inserted: rowCount, skipped: 0 };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  const onConflict = mode === 'upsert' ? 'update' : 'nothing';
  const stats = rowList.length > 0
    ? await insertSalesRowsChunk(rowList, { onConflict })
    : { inserted: 0, skipped: 0 };

  if (!isFinal) {
    return { updatedAt: null, rowCount: null, inserted: stats.inserted, skipped: stats.skipped };
  }
  const countRes = await query(`SELECT COUNT(*)::int AS cnt FROM distributor_sales_records`);
  const rowCount = countRes.rows[0]?.cnt || 0;
  const up = await query(
    `INSERT INTO app_state (key, payload, updated_at, updated_by)
     VALUES ('distributor_sales_meta', $1::jsonb, NOW(), $2)
     ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW(), updated_by = EXCLUDED.updated_by
     RETURNING updated_at`,
    [JSON.stringify({ rowCount }), updatedBy || 'system']
  );
  return { updatedAt: up.rows[0].updated_at, rowCount, inserted: stats.inserted, skipped: stats.skipped };
}

const DEFAULT_SALES_READ_LIMIT = 20000;
const MAX_SALES_READ_LIMIT = 50000;

function clampSalesReadLimit(rawLimit) {
  if (rawLimit === undefined || rawLimit === null || rawLimit === '') {
    return DEFAULT_SALES_READ_LIMIT;
  }
  const n = Number(rawLimit);
  if (!Number.isFinite(n) || n <= 0) {
    return DEFAULT_SALES_READ_LIMIT;
  }
  return Math.min(Math.floor(n), MAX_SALES_READ_LIMIT);
}

async function getFilteredSalesRowsPage(filters = {}) {
  await ensureSalesRecordsTable();
  const where = [];
  const params = [];

  if (Array.isArray(filters.lineIds)) {
    if (filters.lineIds.length === 0) return { rows: [], truncated: false };
    params.push(filters.lineIds.map(String));
    where.push(`line_id = ANY($${params.length}::text[])`);
  }
  if (Array.isArray(filters.teamIds)) {
    if (filters.teamIds.length === 0) return { rows: [], truncated: false };
    params.push(filters.teamIds.map(String));
    const idx = params.length;
    where.push(`(rep_id = ANY($${idx}::text[]) OR dm_id = ANY($${idx}::text[]) OR lm_id = ANY($${idx}::text[]))`);
  }
  if (filters.month) {
    params.push(String(filters.month).trim());
    where.push(`sales_month = $${params.length}`);
  }

  let sql = `
    SELECT id, batch_id, distributor_id, sales_month, tx_date, product_id, product,
           line_id, area_id, area_raw, rep_id, dm_id, lm_id, pharmacy_code, pharmacy_name,
           quantity, value, sales_type, bulk_weight, split_percent, split_parent_id, zeroed_by_bulk, extra
    FROM distributor_sales_records
  `;
  if (where.length > 0) {
    sql += ` WHERE ${where.join(' AND ')}`;
  }
  const safeLimit = clampSalesReadLimit(filters.limit);
  const safeOffset = Number.isFinite(filters.offset) && filters.offset > 0 ? Math.floor(filters.offset) : 0;
  params.push(safeLimit + 1, safeOffset);
  sql += ` ORDER BY sales_month, id LIMIT $${params.length - 1} OFFSET $${params.length}`;
  const res = await query(sql, params);
  const truncated = res.rows.length > safeLimit;
  const rows = (truncated ? res.rows.slice(0, safeLimit) : res.rows).map(sqlRowToFrontendObj);
  return { rows, truncated };
}

async function getFilteredSalesRows(filters = {}) {
  const { rows } = await getFilteredSalesRowsPage(filters);
  return rows;
}

function encodeSalesCursor(month, id) {
  if (!month && !id) return null;
  return Buffer.from(JSON.stringify([String(month || ''), String(id || '')]), 'utf8').toString('base64url');
}

function decodeSalesCursor(rawCursor) {
  if (!rawCursor || typeof rawCursor !== 'string') return null;
  try {
    const parsed = JSON.parse(Buffer.from(rawCursor, 'base64url').toString('utf8'));
    if (!Array.isArray(parsed) || parsed.length !== 2) return null;
    if (typeof parsed[0] !== 'string' || typeof parsed[1] !== 'string') return null;
    return { month: parsed[0], id: parsed[1] };
  } catch (_) {
    return null;
  }
}

async function getSalesPage(filters = {}) {
  await ensureSalesRecordsTable();
  const baseWhere = [];
  const baseParams = [];

  if (Array.isArray(filters.lineIds)) {
    if (filters.lineIds.length === 0) return { rows: [], nextCursor: null, totalRows: 0 };
    baseParams.push(filters.lineIds.map(String));
    baseWhere.push(`line_id = ANY($${baseParams.length}::text[])`);
  }
  if (Array.isArray(filters.teamIds)) {
    if (filters.teamIds.length === 0) return { rows: [], nextCursor: null, totalRows: 0 };
    baseParams.push(filters.teamIds.map(String));
    const idx = baseParams.length;
    baseWhere.push(`(rep_id = ANY($${idx}::text[]) OR dm_id = ANY($${idx}::text[]) OR lm_id = ANY($${idx}::text[]))`);
  }
  if (filters.month) {
    baseParams.push(String(filters.month).trim());
    baseWhere.push(`sales_month = $${baseParams.length}`);
  }
  if (filters.distributorId) {
    baseParams.push(String(filters.distributorId).trim());
    baseWhere.push(`distributor_id = $${baseParams.length}`);
  }
  if (filters.lineId) {
    baseParams.push(String(filters.lineId).trim());
    baseWhere.push(`line_id = $${baseParams.length}`);
  }

  const baseWhereSql = baseWhere.length > 0 ? ` WHERE ${baseWhere.join(' AND ')}` : '';
  const countRes = await query(`SELECT COUNT(*)::int AS cnt FROM distributor_sales_records${baseWhereSql}`, baseParams);
  const totalRows = countRes.rows[0] ? Number(countRes.rows[0].cnt || 0) : 0;

  const rawLimit = Number(filters.limit);
  const safeLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 500) : 200;

  const pageWhere = baseWhere.slice();
  const pageParams = baseParams.slice();
  const decoded = filters.cursor ? decodeSalesCursor(filters.cursor) : null;
  if (decoded) {
    pageParams.push(decoded.month, decoded.id);
    pageWhere.push(`(sales_month, id) > ($${pageParams.length - 1}, $${pageParams.length})`);
  }
  pageParams.push(safeLimit + 1);
  const pageWhereSql = pageWhere.length > 0 ? ` WHERE ${pageWhere.join(' AND ')}` : '';
  const res = await query(
    `SELECT id, batch_id, distributor_id, sales_month, tx_date, product_id, product,
            line_id, area_id, area_raw, rep_id, dm_id, lm_id, pharmacy_code, pharmacy_name,
            quantity, value, sales_type, bulk_weight, split_percent, split_parent_id, zeroed_by_bulk, extra
     FROM distributor_sales_records${pageWhereSql}
     ORDER BY sales_month, id
     LIMIT $${pageParams.length}`,
    pageParams
  );

  const hasMore = res.rows.length > safeLimit;
  const slice = hasMore ? res.rows.slice(0, safeLimit) : res.rows;
  const rows = slice.map(sqlRowToFrontendObj);
  const last = rows.length > 0 ? rows[rows.length - 1] : null;
  const nextCursor = hasMore && last ? encodeSalesCursor(last.month, last.id) : null;
  return { rows, nextCursor, totalRows };
}

async function getAllSalesRows() {
  return getFilteredSalesRows({});
}

async function getSalesSummaryRows() {
  await ensureSalesRecordsTable();
  const res = await query(`
    SELECT
      sales_month AS month,
      product_id AS "productId",
      MAX(product) AS product,
      line_id AS "lineId",
      area_id AS "areaId",
      rep_id AS "repId",
      dm_id AS "dmId",
      lm_id AS "lmId",
      sales_type AS "salesType",
      distributor_id AS "distributorId",
      SUM(quantity)::float8 AS quantity,
      SUM(value)::float8 AS value
    FROM distributor_sales_records
    WHERE zeroed_by_bulk = FALSE AND product_id IS NOT NULL
    GROUP BY sales_month, product_id, line_id, area_id, rep_id, dm_id, lm_id, sales_type, distributor_id
  `);
  return res.rows.map((r, idx) => ({
    id: `sum_${idx}`,
    month: r.month || '',
    productId: r.productId || null,
    product: r.product || '',
    lineId: r.lineId || null,
    areaId: r.areaId || null,
    repId: r.repId || null,
    dmId: r.dmId || null,
    lmId: r.lmId || null,
    salesType: r.salesType || 'private',
    distributorId: r.distributorId || null,
    quantity: r.quantity === null || r.quantity === undefined ? null : Number(r.quantity),
    value: Number(r.value || 0)
  }));
}

module.exports = {
  ensureSalesRecordsTable,
  getSalesMeta,
  salesWritePlan,
  insertSalesRowsChunk,
  saveSalesRows,
  getFilteredSalesRows,
  getFilteredSalesRowsPage,
  getSalesPage,
  encodeSalesCursor,
  decodeSalesCursor,
  clampSalesReadLimit,
  DEFAULT_SALES_READ_LIMIT,
  MAX_SALES_READ_LIMIT,
  getAllSalesRows,
  getSalesSummaryRows,
  sqlRowToFrontendObj
};
