const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { pool, query, writeAuditLog } = require('../config/db');
const { requireAuth, requireRoles, normalizeRole, getSubordinateIds } = require('../middleware/auth');
const { resolveInitialPassword, generateRandomInitialPassword, isStrongPassword } = require('../utils/userInvite');
const { canAdministerUser } = require('../utils/userAdmin');

const router = express.Router();

const SAFE_USER_COLUMNS = `
  id, name, name_ar, email, employee_code, role, title, manager_id,
  line_id, line_ids, area_id, area_ids, product_ids, phone, hire_date,
  daily_target, leave_balance, status, must_change_password, created_at, updated_at
`;

router.get('/', requireAuth, async (req, res) => {
  try {
    const role = req.user.role;
    if (role === 'admin' || role === 'hr') {
      const result = await query(`SELECT ${SAFE_USER_COLUMNS} FROM users WHERE deleted_at IS NULL ORDER BY name ASC`);
      return res.json({ data: result.rows });
    }
    if (role === 'general_manager' || role === 'business_unit' || role === 'line_manager' || role === 'district_manager') {
      const subIds = await getSubordinateIds(req.user.id);
      const allowed = [req.user.id, ...subIds];
      const result = await query(
        `SELECT ${SAFE_USER_COLUMNS} FROM users WHERE deleted_at IS NULL AND id = ANY($1::text[]) ORDER BY name ASC`,
        [allowed]
      );
      return res.json({ data: result.rows });
    }
    const selfRes = await query(`SELECT ${SAFE_USER_COLUMNS} FROM users WHERE id = $1 AND deleted_at IS NULL`, [req.user.id]);
    return res.json({ data: selfRes.rows });
  } catch (err) {
    console.error('[Users] GET error:', err);
    return res.status(500).json({ error: 'Failed to fetch users.' });
  }
});

const VALID_ROLES = new Set([
  'admin', 'hr', 'general_manager', 'business_unit',
  'line_manager', 'district_manager', 'product_manager', 'medical_rep'
]);

router.post('/', requireAuth, requireRoles(['admin']), async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const employeeCode = String(req.body?.employeeCode || req.body?.code || '').trim().toUpperCase();
    const role = normalizeRole(req.body?.role || 'medical_rep');
    const rawSuppliedPwd = req.body?.password !== undefined && req.body?.password !== null ? String(req.body.password) : '';
    const pwdDecision = resolveInitialPassword({ password: rawSuppliedPwd });
    const password = pwdDecision.generated ? generateRandomInitialPassword() : rawSuppliedPwd;

    if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !VALID_ROLES.has(role)) {
      return res.status(400).json({ error: 'Valid name, email, and role are required.' });
    }
    if (!pwdDecision.generated && !isStrongPassword(rawSuppliedPwd)) {
      return res.status(400).json({ error: 'Password must be 8-72 bytes and include letters and numbers.' });
    }
    // Without a mail key the invite and reset routes both answer 503, so a generated
    // password would leave an account nobody can sign in to.
    if (pwdDecision.generated && !process.env.RESEND_API_KEY) {
      return res.status(400).json({
        error: 'Email delivery is not configured on this server. Supply a password when creating the account.'
      });
    }
    const rawDaily = req.body?.dailyTarget !== undefined ? Number(req.body.dailyTarget) : 8;
    const dailyTarget = Number.isFinite(rawDaily) && rawDaily >= 1 && rawDaily <= 100 ? Math.round(rawDaily) : 8;
    if (!canAdministerUser(req.user.role, role)) {
      return res.status(403).json({ error: `Access Denied: Your role cannot create ${role} accounts.` });
    }

    const id = req.body?.id || `u_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const passwordHash = await bcrypt.hash(password, 12);

    const inserted = await query(
      `INSERT INTO users (
         id, name, name_ar, email, employee_code, password_hash, role, title,
         manager_id, line_id, line_ids, area_id, area_ids, product_ids,
         phone, hire_date, daily_target, status, must_change_password
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8,
         $9, $10, $11, $12, $13, $14,
         $15, $16, $17, 'Active', TRUE
       )
       RETURNING ${SAFE_USER_COLUMNS}`,
      [
        id, name, req.body?.nameAr || name, email, employeeCode || null, passwordHash, role, req.body?.title || role,
        req.body?.managerId || null, req.body?.lineId || null, JSON.stringify(Array.isArray(req.body?.lineIds) ? req.body.lineIds : []),
        req.body?.areaId || null, JSON.stringify(Array.isArray(req.body?.areaIds) ? req.body.areaIds : []), JSON.stringify(Array.isArray(req.body?.productIds) ? req.body.productIds : []),
        req.body?.phone || null, req.body?.hireDate || null, dailyTarget
      ]
    );

    await writeAuditLog({
      actorId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      action: 'USER_CREATED',
      targetType: 'user',
      targetId: id,
      metadata: { role, email },
      ipAddress: req.ip
    });

    const responseBody = { data: inserted.rows[0] };
    if (pwdDecision.generated) {
      responseBody.inviteRequired = true;
    }
    return res.status(201).json(responseBody);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Email or employee code already exists.' });
    }
    console.error('[Users] POST error:', err);
    return res.status(500).json({ error: 'Failed to create user.' });
  }
});

router.put('/:id/password', requireAuth, requireRoles(['admin']), async (req, res) => {
  try {
    const targetId = String(req.params.id || '').trim();
    const targetEmail = String(req.body?.email || '').trim().toLowerCase();
    const newPassword = String(req.body?.password || '');
    const mustChange = req.body?.mustChangePassword !== false;

    if (!isStrongPassword(newPassword)) {
      return res.status(400).json({ error: 'Password must be 8-72 bytes and include letters and numbers.' });
    }

    let uRes = await query(
      `SELECT id, email, name, role FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [targetId]
    );
    if (!uRes.rows[0] && targetEmail) {
      uRes = await query(
        `SELECT id, email, name, role FROM users WHERE LOWER(email) = $1 AND deleted_at IS NULL LIMIT 1`,
        [targetEmail]
      );
    }

    const targetUser = uRes.rows[0];
    if (!targetUser) return res.status(404).json({ error: 'User not found.' });

    if (!canAdministerUser(req.user.role, targetUser.role)) {
      return res.status(403).json({ error: `Access Denied: Your role cannot change passwords for ${normalizeRole(targetUser.role)} accounts.` });
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await query(
      `UPDATE users
       SET password_hash = $1, must_change_password = $2, token_version = COALESCE(token_version, 0) + 1, updated_at = NOW()
       WHERE id = $3`,
      [passwordHash, mustChange, targetUser.id]
    );

    await writeAuditLog({
      actorId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      action: 'USER_PASSWORD_UPDATED',
      targetType: 'user',
      targetId: targetUser.id,
      metadata: { email: targetUser.email, targetRole: normalizeRole(targetUser.role), mustChangePassword: mustChange },
      ipAddress: req.ip
    });

    return res.json({ message: 'Password updated successfully.', userId: targetUser.id });
  } catch (err) {
    console.error('[Users] Password update error:', err);
    return res.status(500).json({ error: 'Failed to update password.' });
  }
});

router.patch('/:id/status', requireAuth, requireRoles(['admin']), async (req, res) => {
  try {
    const targetId = String(req.params.id || '').trim();
    const targetEmail = String(req.body?.email || '').trim().toLowerCase();
    const rawStatus = String(req.body?.status || '').trim().toLowerCase();
    if (rawStatus !== 'active' && rawStatus !== 'inactive') {
      return res.status(400).json({ error: 'Status must be Active or Inactive.' });
    }
    const nextStatus = rawStatus === 'inactive' ? 'Inactive' : 'Active';

    let uRes = await query(
      `SELECT id, email, name, role, status FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [targetId]
    );
    if (!uRes.rows[0] && targetEmail) {
      uRes = await query(
        `SELECT id, email, name, role, status FROM users WHERE LOWER(email) = $1 AND deleted_at IS NULL LIMIT 1`,
        [targetEmail]
      );
    }

    const targetUser = uRes.rows[0];
    if (!targetUser) return res.status(404).json({ error: 'User not found.' });

    if (String(targetUser.id) === String(req.user.id) && nextStatus === 'Inactive') {
      return res.status(400).json({ error: 'You cannot deactivate your own active account.' });
    }
    if (!canAdministerUser(req.user.role, targetUser.role)) {
      return res.status(403).json({ error: `Access Denied: Your role cannot change account status for ${normalizeRole(targetUser.role)} accounts.` });
    }

    await query(
      `UPDATE users SET status = $1, updated_at = NOW() WHERE id = $2`,
      [nextStatus, targetUser.id]
    );

    await writeAuditLog({
      actorId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      action: 'USER_STATUS_UPDATED',
      targetType: 'user',
      targetId: targetUser.id,
      metadata: { email: targetUser.email, status: nextStatus },
      ipAddress: req.ip
    });

    return res.json({ ok: true, userId: targetUser.id, status: nextStatus });
  } catch (err) {
    console.error('[Users] Status update error:', err);
    return res.status(500).json({ error: 'Failed to update user status.' });
  }
});

async function issueOneTimePasswordTokenEmail(targetUser, actorId, subject, introLine) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  await query(
    `INSERT INTO password_reset_tokens (user_id, token_hash, created_by, expires_at)
     VALUES ($1, $2, $3, NOW() + INTERVAL '30 minutes')`,
    [targetUser.id, tokenHash, actorId]
  );

  let emailOk = false;
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || 'PharmaCare <noreply@pharmacare.app>',
        to: [targetUser.email],
        subject,
        text: `Hello ${targetUser.name},\n\n${introLine}\n${rawToken}`
      })
    });
    emailOk = Boolean(r && r.ok);
  } catch (sendErr) {
    emailOk = false;
  }

  if (emailOk) {
    await query(
      `UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL AND token_hash <> $2`,
      [targetUser.id, tokenHash]
    ).catch(() => {});
  }
  if (!emailOk) {
    await query(
      `DELETE FROM password_reset_tokens WHERE user_id = $1 AND token_hash = $2`,
      [targetUser.id, tokenHash]
    ).catch(() => {});
    return { ok: false };
  }

  await query(`UPDATE users SET must_change_password = TRUE, updated_at = NOW() WHERE id = $1`, [targetUser.id]);
  return { ok: true };
}

router.post('/:id/invite', requireAuth, requireRoles(['admin']), async (req, res) => {
  try {
    const targetId = String(req.params.id || '').trim();
    const targetEmail = String(req.body?.email || '').trim().toLowerCase();
    let uRes = await query(`SELECT id, email, name, role FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`, [targetId]);
    if (!uRes.rows[0] && targetEmail) {
      uRes = await query(`SELECT id, email, name, role FROM users WHERE LOWER(email) = $1 AND deleted_at IS NULL LIMIT 1`, [targetEmail]);
    }
    const targetUser = uRes.rows[0];
    if (!targetUser) return res.status(404).json({ error: 'User not found.' });

    if (!canAdministerUser(req.user.role, targetUser.role)) {
      return res.status(403).json({ error: `Access Denied: Your role cannot invite ${normalizeRole(targetUser.role)} accounts.` });
    }

    if (!process.env.RESEND_API_KEY || !targetUser.email) {
      return res.status(503).json({
        error: !targetUser.email
          ? 'Target user has no email address configured.'
          : 'Invite email delivery is not configured on the server.'
      });
    }

    const dispatched = await issueOneTimePasswordTokenEmail(
      targetUser,
      req.user.id,
      'PharmaCare Account Invite',
      'Welcome to PharmaCare. Use this one-time link token within 30 minutes to set your password:'
    );
    if (!dispatched.ok) {
      return res.status(502).json({ error: 'Failed to dispatch invite email.' });
    }

    await writeAuditLog({
      actorId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      action: 'USER_INVITE_ISSUED',
      targetType: 'user',
      targetId: targetUser.id,
      metadata: { emailDispatched: true, targetRole: normalizeRole(targetUser.role) },
      ipAddress: req.ip
    });

    return res.json({
      ok: true,
      message: 'One-time invite link sent to user email.'
    });
  } catch (err) {
    console.error('[Users] Invite error:', err);
    return res.status(500).json({ error: 'Failed to issue user invite.' });
  }
});

router.post('/:id/reset-password', requireAuth, requireRoles(['admin']), async (req, res) => {
  try {
    const targetId = req.params.id;
    const targetEmail = String(req.body?.email || '').trim().toLowerCase();
    let uRes = await query(`SELECT id, email, name, role FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`, [targetId]);
    if (!uRes.rows[0] && targetEmail) {
      uRes = await query(`SELECT id, email, name, role FROM users WHERE LOWER(email) = $1 AND deleted_at IS NULL LIMIT 1`, [targetEmail]);
    }
    const targetUser = uRes.rows[0];
    if (!targetUser) return res.status(404).json({ error: 'User not found.' });
    if (!canAdministerUser(req.user.role, targetUser.role)) {
      return res.status(403).json({ error: `Access Denied: Your role cannot reset password for ${normalizeRole(targetUser.role)} accounts.` });
    }

    if (!process.env.RESEND_API_KEY || !targetUser.email) {
      return res.status(503).json({
        error: !targetUser.email
          ? 'Target user has no email address configured.'
          : 'Password reset email delivery is not configured on the server.'
      });
    }

    const dispatched = await issueOneTimePasswordTokenEmail(
      targetUser,
      req.user.id,
      'PharmaCare Password Reset',
      'Use this one-time reset token within 30 minutes to set a new password:'
    );
    if (!dispatched.ok) {
      return res.status(502).json({ error: 'Failed to dispatch password reset email.' });
    }

    await writeAuditLog({
      actorId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      action: 'ADMIN_PASSWORD_RESET_ISSUED',
      targetType: 'user',
      targetId: targetUser.id,
      metadata: { emailDispatched: true },
      ipAddress: req.ip
    });

    return res.json({
      ok: true,
      emailDispatched: true,
      message: `Password reset email sent to ${targetUser.email}.`
    });
  } catch (err) {
    console.error('[Users] Reset password error:', err);
    return res.status(500).json({ error: 'Failed to issue password reset.' });
  }
});

async function syncUserIntoMaster(userRow, updatedBy) {
  if (!userRow || !userRow.id) return;
  const client = pool && typeof pool.connect === 'function' ? await pool.connect() : null;
  const exec = client ? client.query.bind(client) : query;
  try {
    if (client) await exec('BEGIN');
    const mRes = await exec(`SELECT payload FROM app_state WHERE key = 'master_data'${client ? ' FOR UPDATE' : ''}`);
    if (mRes.rows.length === 0) {
      if (client) await exec('ROLLBACK');
      return;
    }
    const payload = mRes.rows[0].payload && typeof mRes.rows[0].payload === 'object' ? mRes.rows[0].payload : {};
    if (!Array.isArray(payload.users)) {
      if (client) await exec('ROLLBACK');
      return;
    }
    const idx = payload.users.findIndex((u) => u && String(u.id) === String(userRow.id));
    if (idx < 0) {
      if (client) await exec('ROLLBACK');
      return;
    }
    const merged = { ...payload.users[idx] };
    if (userRow.name !== undefined) merged.name = userRow.name;
    if (userRow.phone !== undefined) merged.phone = userRow.phone;
    if (userRow.role !== undefined) merged.role = userRow.role;
    if (userRow.status !== undefined) merged.status = userRow.status;
    if (userRow.title !== undefined) merged.title = userRow.title;
    if (userRow.manager_id !== undefined) merged.managerId = userRow.manager_id;
    if (userRow.line_id !== undefined) merged.lineId = userRow.line_id;
    if (Array.isArray(userRow.line_ids)) merged.lineIds = userRow.line_ids;
    if (userRow.area_id !== undefined) merged.areaId = userRow.area_id;
    if (Array.isArray(userRow.area_ids)) merged.areaIds = userRow.area_ids;
    if (Array.isArray(userRow.product_ids)) merged.productIds = userRow.product_ids;
    if (userRow.lang !== undefined) merged.lang = userRow.lang;
    if (userRow.photo_url !== undefined) merged.photoURL = userRow.photo_url;
    payload.users[idx] = merged;
    await exec(
      `UPDATE app_state SET payload = $1::jsonb, updated_at = NOW(), updated_by = $2 WHERE key = 'master_data'`,
      [JSON.stringify(payload), updatedBy]
    );
    if (client) await exec('COMMIT');
  } catch (err) {
    if (client) await exec('ROLLBACK').catch(() => {});
    console.warn('[Users] Failed to dual-write user to master_data:', err && err.message ? err.message : err);
  } finally {
    if (client) client.release();
  }
}

router.patch('/me', requireAuth, async (req, res) => {
  try {
    if (req.user && req.user.impersonatedBy) {
      return res.status(403).json({ error: 'Profile changes are not allowed while impersonating a user.' });
    }
    const body = req.body || {};
    // Marco, 2026-12-30: Name and Phone are Admin-only, including this API.
    // Sending the stored value back unchanged is ignored (client mirrors do
    // that); actually changing either one as a non-admin is refused.
    if (normalizeRole(req.user.role) !== 'admin' && (body.name !== undefined || body.phone !== undefined)) {
      const curRes = await query('SELECT name, phone FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1', [String(req.user.id)]);
      const cur = curRes.rows[0] || {};
      const nameChanged = body.name !== undefined && String(body.name || '').trim() !== String(cur.name || '').trim();
      const phoneChanged = body.phone !== undefined &&
        String(body.phone === null ? '' : body.phone).trim() !== String(cur.phone || '').trim();
      if (nameChanged || phoneChanged) {
        return res.status(403).json({ error: 'Name and Phone are managed by the System Administrator.' });
      }
      delete body.name;
      delete body.phone;
    }
    if (typeof body.name === 'string' && body.name.trim().length > 120) {
      return res.status(400).json({ error: 'Name is too long.' });
    }
    if (body.phone !== undefined && body.phone !== null && !/^[+0-9][0-9\s-]{3,19}$/.test(String(body.phone).trim())) {
      return res.status(400).json({ error: 'Phone number format is invalid.' });
    }
    const rawPhotoCheck = body.photoURL !== undefined ? body.photoURL : body.photo_url;
    if (rawPhotoCheck !== undefined && rawPhotoCheck !== null) {
      const photoStr = String(rawPhotoCheck).trim();
      if (photoStr.length > 150000 || !/^(https:\/\/|images\/|data:image\/(png|jpeg|webp|gif);base64,)/i.test(photoStr)) {
        return res.status(400).json({ error: 'Photo URL is invalid.' });
      }
    }
    const setClauses = [];
    const params = [];

    if (typeof body.name === 'string' && body.name.trim()) {
      params.push(body.name.trim());
      setClauses.push(`name = $${params.length}`);
    }
    if (body.phone !== undefined) {
      params.push(body.phone === null ? null : String(body.phone).trim());
      setClauses.push(`phone = $${params.length}`);
    }
    if (body.lang === 'en' || body.lang === 'ar') {
      params.push(body.lang);
      setClauses.push(`lang = $${params.length}`);
    }
    if (body.photoURL !== undefined || body.photo_url !== undefined) {
      const rawPhoto = body.photoURL !== undefined ? body.photoURL : body.photo_url;
      params.push(rawPhoto === null ? null : String(rawPhoto).trim());
      setClauses.push(`photo_url = $${params.length}`);
    }

    if (setClauses.length === 0) {
      return res.status(400).json({ error: 'No editable profile fields provided.' });
    }
    params.push(String(req.user.id));
    const upd = await query(
      `UPDATE users SET ${setClauses.join(', ')}, updated_at = NOW()
       WHERE id = $${params.length} AND deleted_at IS NULL
       RETURNING ${SAFE_USER_COLUMNS}, lang, photo_url`,
      params
    );
    if (upd.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }
    const updatedUser = upd.rows[0];
    await syncUserIntoMaster(updatedUser, req.user.email || req.user.id || 'self');
    await writeAuditLog({
      actorId: req.user.id, actorEmail: req.user.email, actorRole: req.user.role,
      action: 'PROFILE_UPDATED', targetType: 'user', targetId: req.user.id, ipAddress: req.ip
    }).catch(() => {});
    return res.json({ ok: true, user: updatedUser });
  } catch (err) {
    console.error('[Users] PATCH /me error:', err);
    return res.status(500).json({ error: 'Failed to update profile.' });
  }
});

router.patch('/:id', requireAuth, async (req, res) => {
  try {
    const targetId = String(req.params.id || '').trim();
    const actorRole = normalizeRole(req.user.role);
    const isAdmin = actorRole === 'admin';
    const isHr = false;
    if (!isAdmin) {
      return res.status(403).json({ error: 'Access Denied: Insufficient role permissions.' });
    }

    const curRes = await query(`SELECT ${SAFE_USER_COLUMNS} FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`, [targetId]);
    if (curRes.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }
    const target = curRes.rows[0];
    const targetRole = normalizeRole(target.role);
    const canManageFull = isAdmin || (isHr && canAdministerUser('hr', targetRole));

    const body = req.body || {};
    const setClauses = [];
    const params = [];

    const pushField = (col, val, cast = '') => {
      params.push(val);
      setClauses.push(`${col} = $${params.length}${cast}`);
    };

    if (typeof body.name === 'string' && body.name.trim()) pushField('name', body.name.trim());
    if (body.phone !== undefined) pushField('phone', body.phone === null ? null : String(body.phone).trim());

    if (canManageFull) {
      if (body.title !== undefined) pushField('title', body.title === null ? null : String(body.title).trim());
      if (body.status !== undefined) {
        const nextStatus = String(body.status).trim();
        if (!['Active', 'Inactive', 'Suspended'].includes(nextStatus)) {
          return res.status(400).json({ error: 'Invalid status value.' });
        }
        if (String(targetId) === String(req.user.id) && nextStatus !== 'Active') {
          return res.status(400).json({ error: 'You cannot deactivate your own account.' });
        }
        pushField('status', nextStatus);
      }
      if (body.managerId !== undefined || body.manager_id !== undefined) {
        const mgr = body.managerId !== undefined ? body.managerId : body.manager_id;
        pushField('manager_id', mgr ? String(mgr) : null);
      }
      if (body.lineId !== undefined || body.line_id !== undefined) {
        const lid = body.lineId !== undefined ? body.lineId : body.line_id;
        pushField('line_id', lid ? String(lid) : null);
      }
      if (Array.isArray(body.lineIds || body.line_ids)) {
        pushField('line_ids', JSON.stringify(body.lineIds || body.line_ids), '::jsonb');
      }
      if (body.areaId !== undefined || body.area_id !== undefined) {
        const aid = body.areaId !== undefined ? body.areaId : body.area_id;
        pushField('area_id', aid ? String(aid) : null);
      }
      if (Array.isArray(body.areaIds || body.area_ids)) {
        pushField('area_ids', JSON.stringify(body.areaIds || body.area_ids), '::jsonb');
      }
      if (Array.isArray(body.productIds || body.product_ids)) {
        pushField('product_ids', JSON.stringify(body.productIds || body.product_ids), '::jsonb');
      }
      if (isAdmin && body.role !== undefined) {
        const nextRole = normalizeRole(body.role);
        if (!VALID_ROLES.has(nextRole)) {
          return res.status(400).json({ error: 'Invalid role value.' });
        }
        pushField('role', nextRole);
      }
    } else if (
      body.role !== undefined ||
      body.status !== undefined ||
      body.managerId !== undefined ||
      body.manager_id !== undefined ||
      body.lineId !== undefined ||
      body.lineIds !== undefined ||
      body.areaId !== undefined ||
      body.areaIds !== undefined
    ) {
      return res.status(403).json({
        error: `Access Denied: HR cannot modify authorization fields on ${targetRole} accounts.`
      });
    }

    if (setClauses.length === 0) {
      return res.status(400).json({ error: 'No permitted fields provided for update.' });
    }
    params.push(targetId);
    const upd = await query(
      `UPDATE users SET ${setClauses.join(', ')}, updated_at = NOW()
       WHERE id = $${params.length} AND deleted_at IS NULL
       RETURNING ${SAFE_USER_COLUMNS}`,
      params
    );
    const updatedUser = upd.rows[0];
    await syncUserIntoMaster(updatedUser, req.user.email || req.user.id || 'system');
    return res.json({ ok: true, user: updatedUser });
  } catch (err) {
    console.error('[Users] PATCH /:id error:', err);
    return res.status(500).json({ error: 'Failed to update user.' });
  }
});

module.exports = router;
