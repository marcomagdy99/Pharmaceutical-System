'use strict';

// HttpOnly session cookie, set on login/impersonate and accepted alongside
// Bearer tokens during the migration. The frontend proxies /api through its
// own origin, so this cookie is first-party there.
const COOKIE_NAME = 'pharma_session';

const ALLOWED_ORIGINS = new Set([
  'https://pharmacare-frontend-gray.vercel.app',
  'https://pharmacare-ab4b6.web.app',
  'https://pharmacare-ab4b6.firebaseapp.com'
]);

function parseCookies(req) {
  const header = String((req.headers && req.headers.cookie) || '');
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function sessionTokenFromCookie(req) {
  return parseCookies(req)[COOKIE_NAME] || '';
}

function setSessionCookie(res, token, maxAgeMs) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/api',
    maxAge: maxAgeMs
  });
}

function clearSessionCookie(res) {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/api'
  });
}

// Cookie-authenticated mutations must come from a known frontend origin.
// Bearer requests are not ambient, so they need no CSRF check.
function csrfOriginOk(req) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return true;
  const origin = String((req.headers && req.headers.origin) || '');
  if (!origin) return false;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    return new URL(origin).hostname.endsWith('.vercel.app');
  } catch (_) {
    return false;
  }
}

module.exports = {
  COOKIE_NAME,
  parseCookies,
  sessionTokenFromCookie,
  setSessionCookie,
  clearSessionCookie,
  csrfOriginOk
};
