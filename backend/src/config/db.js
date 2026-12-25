const { Pool, types } = require('pg');

// A DATE column is a calendar day, not an instant. pg turns it into a JS Date at local
// midnight, and JSON then serialises that as the previous day for any server east of
// UTC: a visit dated 2026-12-22 came back as 2026-12-21 with TZ=Africa/Cairo, and the
// client re-dated the row on the way back in. Hand back the text Postgres sent, so the
// day round-trips whatever the server's timezone is.
types.setTypeParser(1082, (value) => value);

const rawConnectionString = process.env.DATABASE_URL || '';
if (!rawConnectionString) {
  console.warn('[DB] DATABASE_URL is not set. PostgreSQL queries will fail until configured.');
}

// Strip sslmode from URL so pg v8.13+ doesn't override explicit ssl options with verify-full on self-signed/project CAs (e.g. Aiven)
function normalizeDbUrl(urlStr) {
  if (!urlStr) return undefined;
  try {
    const u = new URL(urlStr);
    u.searchParams.delete('sslmode');
    return u.toString();
  } catch (_) {
    return urlStr;
  }
}

const isLocal = !rawConnectionString || rawConnectionString.includes('localhost') || rawConnectionString.includes('127.0.0.1');
const connectionString = normalizeDbUrl(rawConnectionString);
const defaultPoolMax = process.env.VERCEL ? 1 : 2;
const poolMax = Number(process.env.PG_POOL_MAX) || defaultPoolMax;
const statementTimeoutMs = Number(process.env.PG_STATEMENT_TIMEOUT_MS) || 15000;

// TLS is verified unless the deployment opts out: PG_SSL_CA pins the project CA,
// PG_SSL_NO_VERIFY=true keeps the old accept-any-certificate behaviour.
function resolveSsl() {
  if (isLocal) return false;
  if (process.env.PG_SSL_CA) return { ca: process.env.PG_SSL_CA, rejectUnauthorized: true };
  if (String(process.env.PG_SSL_NO_VERIFY || '').toLowerCase() === 'true') {
    console.warn('[DB] PG_SSL_NO_VERIFY is set: the database server certificate is not verified.');
    return { rejectUnauthorized: false };
  }
  return { rejectUnauthorized: true };
}

const pool = new Pool({
  connectionString,
  ssl: resolveSsl(),
  max: poolMax,
  idleTimeoutMillis: 10000,
  connectionTimeoutMillis: 10000,
  statement_timeout: statementTimeoutMs,
  allowExitOnIdle: true
});

// An idle client error (network drop, Aiven restart) must not crash the process.
pool.on('error', (err) => {
  console.error('[DB] Idle pool client error:', err && err.message ? err.message : err);
});

async function query(text, params) {
  return pool.query(text, params);
}

async function writeAuditLog({ actorId, actorEmail, actorRole, action, targetType, targetId, metadata, ipAddress }) {
  try {
    await pool.query(
      `INSERT INTO audit_logs (actor_id, actor_email, actor_role, action, target_type, target_id, metadata, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        actorId || null,
        actorEmail || null,
        actorRole || null,
        action,
        targetType || null,
        targetId || null,
        JSON.stringify(metadata || {}),
        ipAddress || null
      ]
    );
  } catch (err) {
    console.warn('[AuditLog] Failed to record audit entry:', err.message);
  }
}

module.exports = { pool, query, writeAuditLog };
