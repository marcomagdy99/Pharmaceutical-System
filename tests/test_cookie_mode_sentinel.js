'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const config = read('js/firebase-config.js');
assert.ok(config.includes('PHARMA_COOKIE_MODE'), 'cookie mode flag defined');
assert.ok(config.includes('PHARMA_SESSION_SENTINEL'), 'sentinel defined');

const login = read('js/login.js');
assert.ok(
  login.includes('window.PHARMA_COOKIE_MODE ? window.PHARMA_SESSION_SENTINEL : data.token'),
  'login stores sentinel in cookie mode'
);

const users = read('js/users.js') + read('js/users-actions.js');
assert.ok(users.includes('storedTarget'), 'impersonation stores sentinel in cookie mode');

const auth = read('backend/src/middleware/auth.js');
assert.ok(auth.includes('const token = cookieToken || bearerToken'), 'cookie preferred over sentinel bearer');

const routes = read('backend/src/routes/auth.js');
assert.ok(routes.includes("'/stop-impersonation'"), 'stop-impersonation endpoint exists');

console.log('PASS: test_cookie_mode_sentinel');
