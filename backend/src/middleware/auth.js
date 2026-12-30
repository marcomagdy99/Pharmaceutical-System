const jwt = require('jsonwebtoken');
const { query, writeAuditLog } = require('../config/db');
const { ensureUserAuthColumns } = require('../utils/schemaEnsure');
const { sessionTokenFromCookie, csrfOriginOk } = require('../utils/sessionCookie');

const JWT_SECRET = process.env.JWT_SECRET || '';

function normalizeRole(role) {
  const r = String(role || '').toLowerCase().trim();
  if (r === 'dm' || r === 'district manager') return 'district_manager';
  if (r === 'lm' || r === 'line manager') return 'line_manager';
  if (r === 'bu' || r === 'business unit') return 'business_unit';
  if (r === 'gm' || r === 'general manager') return 'general_manager';
  if (r === 'pm' || r === 'product manager') return 'product_manager';
  if (r === 'rep' || r === 'medical rep') return 'medical_rep';
  if (r === 'administrator') return 'admin';
  return r;
}

function sanitizeUser(u) {
  if (!u) return null;
  const { password_hash, ...safe } = u;
  return safe;
}

async function requireAuth(req, res, next) {
  if (!JWT_SECRET) {
    return res.status(500).json({ error: 'Server JWT_SECRET is not configured.' });
  }
  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const cookieToken = sessionTokenFromCookie(req);
  // Cookie wins when present: cookie-mode clients send only a sentinel
  // Bearer value, which must never be treated as a real token.
  const token = cookieToken || bearerToken;
  if (!token) {
    return res.status(401).json({ error: 'Session expired. Please sign in again.' });
  }
  if (cookieToken && !csrfOriginOk(req)) {
    return res.status(403).json({ error: 'Request origin not allowed.' });
  }
  try {
    await ensureUserAuthColumns();
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    const result = await query(
      `SELECT id, name, name_ar, email, employee_code, role, title, manager_id,
              line_id, line_ids, area_id, area_ids, product_ids, phone, hire_date,
              daily_target, leave_balance, status, must_change_password, token_version, photo_url
       FROM users
       WHERE id = $1 AND deleted_at IS NULL
       LIMIT 1`,
      [decoded.sub]
    );
    const user = result.rows[0];
    if (!user) {
      return res.status(401).json({ error: 'User account not found.' });
    }
    const expectedTv = Number(user.token_version ?? 0);
    if (typeof decoded.tv !== 'number' || decoded.tv !== expectedTv) {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }
    const status = String(user.status || 'Active').toLowerCase();
    if (status === 'inactive' || status === 'suspended' || status === 'disabled') {
      return res.status(403).json({ error: 'Account is deactivated. Please contact HR or Admin.' });
    }
    user.role = normalizeRole(user.role);
    if (decoded.impersonatedBy) user.impersonatedBy = decoded.impersonatedBy;
    if (user.must_change_password) {
      const urlPath = String(req.originalUrl || req.url || '').split('?')[0];
      const allowedWhileForced = ['/api/auth/password', '/api/auth/me', '/api/auth/confirm-reset', '/api/auth/login', '/api/auth/branding'];
      if (!allowedWhileForced.includes(urlPath)) {
        return res.status(403).json({
          error: 'Password change required before accessing this resource.',
          mustChangePassword: true
        });
      }
    }
    req.user = user;
    const reqPath = String(req.originalUrl || req.url || '').split('?')[0];
    if (user.impersonatedBy && req.method !== 'GET' && reqPath !== '/api/state/master' && typeof writeAuditLog === 'function') {
      writeAuditLog({
        actorId: String(user.impersonatedBy),
        actorRole: 'admin',
        action: 'impersonated_write',
        targetType: 'user',
        targetId: String(user.id),
        metadata: { method: req.method, path: String(req.originalUrl || req.url || '').split('?')[0] },
        ipAddress: req.ip || null
      }).catch(() => {});
    }
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Session expired. Please sign in again.' });
  }
}

/**
 * Fail-Closed Role Guard.
 * Explicitly blocks general_manager from any write/approval action unless explicitly allowed.
 */
function requireRoles(allowedRoles = [], options = {}) {
  const normalizedAllowed = allowedRoles.map(normalizeRole);
  const blockGmWrites = options.blockGmWrites !== false;
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const role = normalizeRole(req.user.role);
    if (blockGmWrites && role === 'general_manager' && req.method !== 'GET') {
      return res.status(403).json({
        error: 'Access Denied: General Manager has view-only oversight and cannot perform write or approval actions.'
      });
    }
    if (!normalizedAllowed.includes(role)) {
      return res.status(403).json({ error: 'Access Denied: Insufficient role permissions.' });
    }
    next();
  };
}

/**
 * Recursive PostgreSQL CTE to return all subordinate user IDs under a manager.
 */
async function getSubordinateIds(managerId, txClient) {
  const exec = txClient && typeof txClient.query === 'function' ? txClient.query.bind(txClient) : query;
  const res = await exec(
    `WITH RECURSIVE tree AS (
       SELECT id FROM users WHERE (manager_id = $1 OR dm_id = $1) AND deleted_at IS NULL
       UNION
       SELECT u.id FROM users u
       INNER JOIN tree t ON (u.manager_id = t.id OR u.dm_id = t.id)
       WHERE u.deleted_at IS NULL
     )
     SELECT id FROM tree`,
    [managerId]
  );
  return res.rows.map((r) => r.id);
}

module.exports = {
  normalizeRole,
  sanitizeUser,
  requireAuth,
  requireRoles,
  getSubordinateIds
};
