const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { rateLimit } = require('express-rate-limit');
const { pool, query, writeAuditLog } = require('../config/db');
const { normalizeRole, sanitizeUser, requireAuth, requireRoles } = require('../middleware/auth');
const { isStrongPassword } = require('../utils/userInvite');
const { ensureUserAuthColumns } = require('../utils/schemaEnsure');
const { setSessionCookie, clearSessionCookie } = require('../utils/sessionCookie');

const DUMMY_BCRYPT_HASH = '$2a$12$CwTycUXWue0Thq9StjUM0uJ8u8Y6uX0q4L8M3jI3b5J6yF9b6qG3m';

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many failed login attempts. Please try again in 15 minutes.' }
});

router.post('/login', loginLimiter, async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Valid email and password are required.' });
    }

    const result = await query(
      `SELECT * FROM users WHERE LOWER(email) = $1 AND deleted_at IS NULL LIMIT 1`,
      [email]
    );
    const user = result.rows[0];

    if (!user || !user.password_hash) {
      await bcrypt.compare(password, DUMMY_BCRYPT_HASH).catch(() => false);
      await writeAuditLog({
        actorEmail: email,
        action: 'LOGIN_FAILED',
        targetType: 'auth',
        ipAddress: req.ip
      });
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      await writeAuditLog({
        actorId: user.id,
        actorEmail: email,
        action: 'LOGIN_FAILED_PASSWORD',
        targetType: 'auth',
        ipAddress: req.ip
      });
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const status = String(user.status || 'Active').toLowerCase();
    if (status === 'inactive' || status === 'suspended' || status === 'disabled') {
      return res.status(403).json({ error: 'This account has been deactivated. Please contact HR or Admin.' });
    }

    const secret = process.env.JWT_SECRET;
    if (!secret) {
      return res.status(500).json({ error: 'Server JWT_SECRET not configured.' });
    }

    const canonicalRole = normalizeRole(user.role);
    const token = jwt.sign(
      { sub: user.id, email: user.email, role: canonicalRole, tv: Number(user.token_version || 0) },
      secret,
      { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
    );

    await writeAuditLog({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: canonicalRole,
      action: 'LOGIN_SUCCESS',
      targetType: 'auth',
      ipAddress: req.ip
    });

    const safeUser = sanitizeUser(user);
    safeUser.role = canonicalRole;
    setSessionCookie(res, token, 24 * 60 * 60 * 1000);
    return res.json({ token, user: safeUser });
  } catch (err) {
    console.error('[Auth] Login error:', err);
    return res.status(500).json({ error: 'Authentication service error.' });
  }
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.put('/password', requireAuth, async (req, res) => {
  try {
    if (req.user && req.user.impersonatedBy) {
      return res.status(403).json({ error: 'Password changes are not allowed while impersonating a user.' });
    }
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');

    if (!currentPassword || !isStrongPassword(newPassword)) {
      return res.status(400).json({
        error: 'New password must be 8-72 bytes and include letters and numbers.'
      });
    }

    const result = await query(
      `SELECT id, password_hash FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [req.user.id]
    );
    const row = result.rows[0];
    if (!row) return res.status(404).json({ error: 'User not found.' });

    const matchesCurrent = await bcrypt.compare(currentPassword, row.password_hash);
    if (!matchesCurrent) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }

    const sameAsOld = await bcrypt.compare(newPassword, row.password_hash);
    if (sameAsOld) {
      return res.status(400).json({ error: 'New password must be different from your current password.' });
    }

    const newHash = await bcrypt.hash(newPassword, 12);
    const upd = await query(
      `UPDATE users SET password_hash = $1, must_change_password = FALSE, token_version = COALESCE(token_version, 0) + 1, updated_at = NOW() WHERE id = $2 RETURNING token_version`,
      [newHash, req.user.id]
    );
    // Issue a fresh session so the current device stays signed in while
    // every other session (old token_version) is invalidated.
    const secret = process.env.JWT_SECRET;
    if (secret) {
      const token = jwt.sign(
        { sub: req.user.id, email: req.user.email, role: normalizeRole(req.user.role), tv: Number(upd.rows[0]?.token_version || 0) },
        secret,
        { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
      );
      setSessionCookie(res, token, 24 * 60 * 60 * 1000);
    }

    await writeAuditLog({
      actorId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      action: 'PASSWORD_CHANGED',
      targetType: 'user',
      targetId: req.user.id,
      ipAddress: req.ip
    });

    return res.json({ ok: true, message: 'Password updated successfully.' });
  } catch (err) {
    console.error('[Auth] Password update error:', err);
    return res.status(500).json({ error: 'Failed to update password.' });
  }
});

const resetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many password reset attempts. Please try again later.' }
});

router.post('/confirm-reset', resetLimiter, async (req, res) => {
  const client = await pool.connect();
  try {
    await ensureUserAuthColumns();
    const rawToken = String(req.body?.token || '').trim();
    const newPassword = String(req.body?.newPassword || '');

    if (!rawToken || !isStrongPassword(newPassword)) {
      return res.status(400).json({ error: 'Valid token and strong password (8-72 bytes, letters & numbers) are required.' });
    }

    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    await client.query('BEGIN');
    const tokRes = await client.query(
      `SELECT prt.*, u.status AS user_status, u.deleted_at AS user_deleted_at
       FROM password_reset_tokens prt
       JOIN users u ON u.id = prt.user_id
       WHERE prt.token_hash = $1 AND prt.used_at IS NULL AND prt.expires_at > NOW()
       FOR UPDATE OF prt`,
      [tokenHash]
    );
    const tokRow = tokRes.rows[0];
    if (!tokRow || tokRow.user_deleted_at) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Reset token is invalid or expired.' });
    }
    const uStatus = String(tokRow.user_status || 'Active').toLowerCase();
    if (['inactive', 'suspended', 'disabled'].includes(uStatus)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Account is deactivated.' });
    }

    const newHash = await bcrypt.hash(newPassword, 12);
    await client.query(`UPDATE users SET password_hash = $1, must_change_password = FALSE, token_version = COALESCE(token_version, 0) + 1, updated_at = NOW() WHERE id = $2`, [newHash, tokRow.user_id]);
    await client.query(`UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1`, [tokRow.id]);
    await client.query('COMMIT');

    await writeAuditLog({
      actorId: tokRow.user_id,
      action: 'PASSWORD_RESET_COMPLETED',
      targetType: 'user',
      targetId: tokRow.user_id,
      ipAddress: req.ip
    });

    return res.json({ ok: true, message: 'Password has been reset successfully.' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[Auth] Confirm reset error:', err);
    return res.status(500).json({ error: 'Failed to reset password.' });
  } finally {
    client.release();
  }
});

const SAFE_LINEAR_GRADIENT_RE = /^linear-gradient\(\s*\d{1,3}deg(?:\s*,\s*#[0-9a-fA-F]{3,8}(?:\s+\d{1,3}%)?){2,4}\s*\)$/;

function sanitizePublicBranding(raw) {
  const b = (raw && typeof raw === 'object') ? raw : {};
  const rawLogo = typeof b.logoUrl === 'string' ? b.logoUrl.trim() : '';
  const lowerLogo = rawLogo.toLowerCase();
  const isSafeLogo = Boolean(
    rawLogo &&
    rawLogo.length <= 200000 &&
    (
      /^images\/[a-zA-Z0-9._\-\/]+$/.test(rawLogo) ||
      lowerLogo.startsWith('https://') ||
      /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/.test(rawLogo)
    )
  );
  const rawGrad = typeof b.gradient === 'string' ? b.gradient.trim() : '';
  const safeGrad = SAFE_LINEAR_GRADIENT_RE.test(rawGrad)
    ? rawGrad
    : 'linear-gradient(135deg, #0d6efd 0%, #4dabf7 100%)';

  const clipText = (v, max) => (typeof v === 'string' ? v.replace(/[<>]/g, '').trim().slice(0, max) : '');

  return {
    logoUrl: isSafeLogo ? rawLogo : 'images/pharma-icon-192.png',
    taglineEn: clipText(b.taglineEn || b.taglineAr, 160) || 'Empowering Medical Representatives',
    taglineAr: clipText(b.taglineAr || b.taglineEn, 160) || 'Empowering Medical Representatives',
    descEn: clipText(b.descEn || b.descAr, 400) || 'Streamline your workflow, manage relationships, and drive performance with our comprehensive CRM solution.',
    descAr: clipText(b.descAr || b.descEn, 400) || 'Streamline your workflow, manage relationships, and drive performance with our comprehensive CRM solution.',
    gradient: safeGrad
  };
}

router.get('/branding', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    let rawBranding = null;
    try {
      const st = await query(`SELECT payload->'companySettings'->'branding' AS branding FROM app_state WHERE key = 'master_data' LIMIT 1`);
      if (st.rows[0] && st.rows[0].branding) rawBranding = st.rows[0].branding;
    } catch (_) {}

    if (!rawBranding) {
      try {
        const cfg = await query(`SELECT settings->'branding' AS branding FROM company_settings WHERE id = 'default' LIMIT 1`);
        if (cfg.rows[0] && cfg.rows[0].branding) rawBranding = cfg.rows[0].branding;
      } catch (_) {}
    }

    return res.json({ branding: sanitizePublicBranding(rawBranding) });
  } catch (err) {
    console.error('[Auth] GET /branding error:', err);
    return res.json({ branding: sanitizePublicBranding(null) });
  }
});

router.post('/impersonate', requireAuth, requireRoles(['admin']), async (req, res) => {
  try {
    const targetUserId = String(req.body?.targetUserId || '').trim();
    if (!targetUserId) {
      return res.status(400).json({ error: 'targetUserId is required.' });
    }
    const result = await query(
      `SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [targetUserId]
    );
    const target = result.rows[0];
    if (!target) {
      return res.status(404).json({ error: 'Target user not found.' });
    }
    const status = String(target.status || 'Active').toLowerCase();
    if (status === 'inactive' || status === 'suspended' || status === 'disabled') {
      return res.status(403).json({ error: 'Cannot impersonate an inactive user.' });
    }
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      return res.status(500).json({ error: 'Server JWT_SECRET not configured.' });
    }
    const canonicalRole = normalizeRole(target.role);
    if (canonicalRole === 'admin' && String(target.id) !== String(req.user.id)) {
      return res.status(403).json({ error: 'Cannot impersonate another Administrator account.' });
    }
    const token = jwt.sign(
      { sub: target.id, email: target.email, role: canonicalRole, tv: Number(target.token_version || 0), impersonatedBy: req.user.id },
      secret,
      { expiresIn: '2h' }
    );
    await writeAuditLog({
      actorId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      action: 'ADMIN_IMPERSONATE',
      targetType: 'user',
      targetId: target.id,
      ipAddress: req.ip
    });
    const safeTarget = sanitizeUser(target);
    safeTarget.role = canonicalRole;
    setSessionCookie(res, token, 2 * 60 * 60 * 1000);
    return res.json({ token, user: safeTarget });
  } catch (err) {
    console.error('[Auth] Impersonate error:', err);
    return res.status(500).json({ error: 'Failed to impersonate user.' });
  }
});

router.post('/stop-impersonation', requireAuth, async (req, res) => {
  try {
    const adminId = req.user && req.user.impersonatedBy;
    if (!adminId) {
      return res.status(400).json({ error: 'Not impersonating.' });
    }
    const result = await query(
      `SELECT id, name, name_ar, email, employee_code, role, title, manager_id,
              line_id, line_ids, area_id, area_ids, product_ids, phone, hire_date,
              daily_target, leave_balance, status, must_change_password, token_version
       FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [adminId]
    );
    const admin = result.rows[0];
    if (!admin || normalizeRole(admin.role) !== 'admin') {
      return res.status(403).json({ error: 'Original admin account unavailable.' });
    }
    const secret = process.env.JWT_SECRET;
    if (!secret) return res.status(500).json({ error: 'Server JWT_SECRET not configured.' });
    const token = jwt.sign(
      { sub: admin.id, email: admin.email, role: 'admin', tv: Number(admin.token_version || 0) },
      secret,
      { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
    );
    await writeAuditLog({
      actorId: admin.id,
      actorEmail: admin.email,
      actorRole: 'admin',
      action: 'ADMIN_STOP_IMPERSONATE',
      targetType: 'user',
      targetId: req.user.id,
      ipAddress: req.ip
    });
    const safeAdmin = sanitizeUser(admin);
    safeAdmin.role = 'admin';
    setSessionCookie(res, token, 24 * 60 * 60 * 1000);
    return res.json({ token, user: safeAdmin });
  } catch (err) {
    console.error('[Auth] Stop impersonation error:', err);
    return res.status(500).json({ error: 'Failed to restore admin session.' });
  }
});

router.post('/logout', (req, res) => {
  clearSessionCookie(res);
  return res.json({ ok: true });
});

module.exports = router;
