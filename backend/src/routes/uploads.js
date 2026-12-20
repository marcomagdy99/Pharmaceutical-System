const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const { supabaseAdmin, storageBucket } = require('../config/supabase');
const { requireAuth, requireRoles, normalizeRole, getSubordinateIds } = require('../middleware/auth');
const { validateReceiptSignRequest } = require('../utils/receiptPath');

const RECEIPT_ROLES = ['admin', 'business_unit', 'line_manager', 'district_manager', 'medical_rep', 'product_manager', 'hr'];
const UPLOAD_URL_TTL_SECONDS = 60 * 60 * 24 * 7;
const SIGN_URL_TTL_SECONDS = 10 * 60;

const router = express.Router();

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf'
]);

const ALLOWED_EXT_RE = /\.(jpe?g|png|webp|pdf)$/i;

function matchesMagicBytes(buf, mime) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return false;
  if (mime === 'application/pdf') return buf.slice(0, 4).toString('ascii') === '%PDF';
  if (mime === 'image/png') return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (mime === 'image/jpeg' || mime === 'image/jpg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (mime === 'image/webp') return buf.length >= 12 && buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';
  return false;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // Strict 5MB limit
  fileFilter: (_req, file, cb) => {
    const mime = String(file.mimetype || '').toLowerCase();
    const origName = String(file.originalname || '');
    if (!ALLOWED_MIME_TYPES.has(mime) || (origName && !ALLOWED_EXT_RE.test(origName))) {
      return cb(new Error('Only JPG, PNG, WebP images and PDF documents are allowed.'));
    }
    cb(null, true);
  }
});

router.post(
  '/receipts',
  requireAuth,
  requireRoles(RECEIPT_ROLES),
  (req, res) => {
    upload.single('file')(req, res, async (err) => {
      if (err) {
        return res.status(400).json({ error: err.message || 'Invalid upload.' });
      }
      if (!req.file) {
        return res.status(400).json({ error: 'No file uploaded.' });
      }
      if (!matchesMagicBytes(req.file.buffer, String(req.file.mimetype || '').toLowerCase())) {
        return res.status(400).json({ error: 'File content does not match declared file type.' });
      }
      if (!supabaseAdmin) {
        return res.status(503).json({ error: 'Supabase Storage is not configured on the server.' });
      }

      try {
        const extMap = {
          'image/jpeg': 'jpg',
          'image/jpg': 'jpg',
          'image/png': 'png',
          'image/webp': 'webp',
          'application/pdf': 'pdf'
        };
        const ext = extMap[req.file.mimetype.toLowerCase()] || 'bin';
        const objectPath = `receipts/${req.user.id}/${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${ext}`;

        const { error: uploadError } = await supabaseAdmin.storage
          .from(storageBucket)
          .upload(objectPath, req.file.buffer, {
            contentType: req.file.mimetype,
            upsert: false
          });

        if (uploadError) {
          console.error('[Uploads] Supabase Storage error:', uploadError);
          return res.status(500).json({ error: 'Storage upload failed.' });
        }

        const { data: signedData, error: signedErr } = await supabaseAdmin.storage
          .from(storageBucket)
          .createSignedUrl(objectPath, UPLOAD_URL_TTL_SECONDS); // 7-day signed URL

        if (signedErr || !signedData || !signedData.signedUrl) {
          return res.status(500).json({ error: 'File uploaded but failed to generate signed URL.' });
        }

        return res.status(201).json({
          ok: true,
          path: objectPath,
          url: signedData.signedUrl,
          expiresAt: new Date(Date.now() + UPLOAD_URL_TTL_SECONDS * 1000).toISOString()
        });
      } catch (uploadEx) {
        console.error('[Uploads] Exception:', uploadEx);
        return res.status(500).json({ error: 'Unexpected error while uploading file.' });
      }
    });
  }
);

router.get('/receipts/sign', requireAuth, requireRoles(RECEIPT_ROLES), async (req, res) => {
  try {
    const path = typeof req.query.path === 'string' ? req.query.path : '';
    const role = normalizeRole(req.user.role);
    const needsSubs = role !== 'admin' && role !== 'hr' && role !== 'medical_rep';
    const subIds = needsSubs ? await getSubordinateIds(req.user.id) : [];
    const check = validateReceiptSignRequest(path, { id: req.user.id, role }, subIds);
    if (!check.ok) return res.status(check.status).json({ error: check.error });
    if (!supabaseAdmin) {
      return res.status(503).json({ error: 'Supabase Storage is not configured on the server.' });
    }
    const { data, error } = await supabaseAdmin.storage.from(storageBucket).createSignedUrl(path, SIGN_URL_TTL_SECONDS);
    if (error || !data || !data.signedUrl) {
      return res.status(404).json({ error: 'Receipt not found.' });
    }
    return res.json({ url: data.signedUrl, expiresAt: new Date(Date.now() + SIGN_URL_TTL_SECONDS * 1000).toISOString() });
  } catch (err) {
    console.error('[Uploads] Sign error:', err);
    return res.status(500).json({ error: 'Failed to sign receipt URL.' });
  }
});

module.exports = router;
