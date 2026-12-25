'use strict';
const assert = require('assert');
const {
  parseCookies,
  sessionTokenFromCookie,
  csrfOriginOk
} = require('../backend/src/utils/sessionCookie');

assert.deepStrictEqual(parseCookies({ headers: { cookie: 'a=1; pharma_session=tok123; b=2' } }), {
  a: '1',
  pharma_session: 'tok123',
  b: '2'
});
assert.strictEqual(sessionTokenFromCookie({ headers: {} }), '');
assert.strictEqual(sessionTokenFromCookie({ headers: { cookie: 'pharma_session=abc' } }), 'abc');

// CSRF: safe methods always pass
assert.strictEqual(csrfOriginOk({ method: 'GET', headers: {} }), true);
// Mutations need a known origin
assert.strictEqual(csrfOriginOk({ method: 'POST', headers: {} }), false);
assert.strictEqual(csrfOriginOk({ method: 'POST', headers: { origin: 'https://evil.example.com' } }), false);
assert.strictEqual(
  csrfOriginOk({ method: 'POST', headers: { origin: 'https://pharmacare-frontend-gray.vercel.app' } }),
  true
);
assert.strictEqual(
  csrfOriginOk({ method: 'PUT', headers: { origin: 'https://pharmacare-ab4b6.web.app' } }),
  true
);

console.log('PASS: test_session_cookie');
