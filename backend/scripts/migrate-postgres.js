/**
 * One-time PostgreSQL migration script (Supabase PostgreSQL -> Aiven / target PostgreSQL)
 * Usage (via env vars; never hardcode or commit credentials):
 *   SOURCE_DATABASE_URL="postgresql://..." TARGET_DATABASE_URL="postgres://..." node scripts/migrate-postgres.js
 */
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
const { Pool, types } = require('pg');

const envMigPath = path.join(__dirname, '..', '.env.migration');
if (fs.existsSync(envMigPath)) {
  dotenv.config({ path: envMigPath });
}

// Keep DATE columns as exact 'YYYY-MM-DD' strings to avoid timezone drift across hosts
types.setTypeParser(1082, (val) => val);

function normalizeDbUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    u.searchParams.delete('sslmode');
    return u.toString();
  } catch (_) {
    return urlStr;
  }
}

function makePool(urlStr) {
  const isLocal = !urlStr || urlStr.includes('localhost') || urlStr.includes('127.0.0.1');
  return new Pool({
    connectionString: normalizeDbUrl(urlStr),
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: 3,
    connectionTimeoutMillis: 15000
  });
}

// Dependency-safe table order matching backend/supabase/schema.sql
const TABLES_IN_ORDER = [
  'product_lines',
  'users',
  'territories',
  'territory_history',
  'doctors',
  'hospitals',
  'pharmacies',
  'visits',
  'expenses',
  'services',
  'service_shares',
  'leaves',
  'distributor_sales',
  'distributor_sales_records',
  'password_reset_tokens',
  'audit_logs',
  'company_settings',
  'chat_messages',
  'app_state'
];

function serializeValue(val, dataType) {
  if (val === undefined || val === null) return null;
  if (dataType === 'jsonb' || dataType === 'json') {
    return typeof val === 'string' ? val : JSON.stringify(val);
  }
  return val;
}

async function main() {
  const sourceUrl = process.env.SOURCE_DATABASE_URL;
  const targetUrl = process.env.TARGET_DATABASE_URL;
  if (!sourceUrl || !targetUrl) {
    console.error('Missing SOURCE_DATABASE_URL or TARGET_DATABASE_URL');
    process.exit(1);
  }

  const src = makePool(sourceUrl);
  const dst = makePool(targetUrl);

  try {
    // 1. Apply schema.sql on target
    const schemaPath = path.join(__dirname, '..', 'supabase', 'schema.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    await dst.query(schemaSql);
    console.log('[Migrate] Schema applied to target PostgreSQL.');

    const srcClient = await src.connect();
    const dstClient = await dst.connect();
    try {
      // 2. Inspect target column types (especially jsonb/json)
      const colRes = await dstClient.query(
        `SELECT table_name, column_name, udt_name
         FROM information_schema.columns
         WHERE table_schema = 'public'
         ORDER BY table_name, ordinal_position`
      );
      const colTypesByTable = new Map();
      for (const r of colRes.rows) {
        if (!colTypesByTable.has(r.table_name)) colTypesByTable.set(r.table_name, new Map());
        colTypesByTable.get(r.table_name).set(r.column_name, r.udt_name);
      }

      await dstClient.query('BEGIN');
      // Clean target tables in reverse order so reruns stay idempotent and match source exactly
      await dstClient.query(
        `TRUNCATE TABLE ${[...TABLES_IN_ORDER].reverse().join(', ')} CASCADE`
      );

      for (const table of TABLES_IN_ORDER) {
        const typeMap = colTypesByTable.get(table) || new Map();
        const cols = Array.from(typeMap.keys());
        if (cols.length === 0) {
          console.warn(`[Migrate] Skipping unknown table on target: ${table}`);
          continue;
        }

        const selectCols = cols.map((c) => `"${c}"`).join(', ');
        const srcRowsRes = await srcClient.query(`SELECT ${selectCols} FROM "${table}"`);
        const rows = srcRowsRes.rows;

        if (rows.length === 0) {
          console.log(`[Migrate] ${table}: 0 rows`);
          continue;
        }

        // Users self-FK: insert with manager_id = NULL first, then restore manager_id
        const deferUserManager = table === 'users';
        const colListSql = cols.map((c) => `"${c}"`).join(', ');
        const BATCH = 100;

        for (let i = 0; i < rows.length; i += BATCH) {
          const slice = rows.slice(i, i + BATCH);
          const values = [];
          const tuples = slice.map((row, rIdx) => {
            const ph = cols.map((col, cIdx) => {
              const rawVal = deferUserManager && col === 'manager_id' ? null : row[col];
              values.push(serializeValue(rawVal, typeMap.get(col)));
              return `$${rIdx * cols.length + cIdx + 1}`;
            });
            return `(${ph.join(', ')})`;
          });
          await dstClient.query(
            `INSERT INTO "${table}" (${colListSql}) VALUES ${tuples.join(', ')} ON CONFLICT DO NOTHING`,
            values
          );
        }

        if (deferUserManager) {
          for (const row of rows) {
            if (row.manager_id) {
              await dstClient.query(`UPDATE "users" SET "manager_id" = $1 WHERE "id" = $2`, [row.manager_id, row.id]);
            }
          }
        }

        console.log(`[Migrate] ${table}: copied ${rows.length} rows`);
      }

      await dstClient.query('COMMIT');

      // 3. Verify exact row count parity across all 19 tables
      let mismatch = false;
      for (const table of TABLES_IN_ORDER) {
        const [{ rows: sCnt }, { rows: dCnt }] = await Promise.all([
          srcClient.query(`SELECT COUNT(*)::int AS c FROM "${table}"`),
          dstClient.query(`SELECT COUNT(*)::int AS c FROM "${table}"`)
        ]);
        const sc = sCnt[0].c;
        const dc = dCnt[0].c;
        if (sc !== dc) {
          console.error(`[Verify FAIL] ${table}: source=${sc}, target=${dc}`);
          mismatch = true;
        } else {
          console.log(`[Verify OK] ${table}: ${dc} rows`);
        }
      }
      if (mismatch) process.exit(2);
      console.log('[Migrate] SUCCESS: All 19 tables match row counts 100%.');
    } catch (err) {
      await dstClient.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      srcClient.release();
      dstClient.release();
    }
  } finally {
    await src.end();
    await dst.end();
  }
}

main().catch((err) => {
  console.error('[Migrate ERROR]', err.message);
  process.exit(1);
});
