'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Fix 18 (M8): CSP connect-src Matches PHARMA_API_BASE ===');

const cfgSrc = fs.readFileSync(path.resolve(__dirname, '../js/firebase-config.js'), 'utf8');
const match = cfgSrc.match(/PHARMA_API_BASE[\s\S]*?["'](https:\/\/[^"']+)["']/);
assert.ok(match && match[1], 'PHARMA_API_BASE backend origin must be defined in js/firebase-config.js');
const apiOrigin = new URL(match[1]).origin;

const vercelCfg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../vercel.json'), 'utf8'));
const globalRule = (vercelCfg.headers || []).find((h) => h.source === '/(.*)');
assert.ok(globalRule, 'vercel.json must define /(.*) headers rule');

const cspHeader = (globalRule.headers || []).find((h) => String(h.key).toLowerCase() === 'content-security-policy');
assert.ok(cspHeader && cspHeader.value, 'Content-Security-Policy header must exist in vercel.json');

const connectSrcMatch = cspHeader.value.match(/connect-src\s+([^;]+)/i);
assert.ok(connectSrcMatch && connectSrcMatch[1], 'CSP must include connect-src directive');

const allowedOrigins = connectSrcMatch[1].trim().split(/\s+/);
assert.ok(
  allowedOrigins.includes(apiOrigin),
  `CSP connect-src (${connectSrcMatch[1]}) must include PHARMA_API_BASE origin ${apiOrigin}`
);

// Same-origin proxy: /api/* rewrites to the backend, so connect-src 'self' covers it.
const rewrite = (vercelCfg.rewrites || []).find((r) => r.source === '/api/:path*');
assert.ok(rewrite, 'vercel.json must rewrite /api/:path* to the backend');
assert.ok(
  rewrite.destination.startsWith(apiOrigin + '/api/'),
  `API rewrite destination ${rewrite.destination} must target ${apiOrigin}/api/`
);
assert.ok(allowedOrigins.includes("'self'"), "CSP connect-src must include 'self' for the same-origin API proxy");

console.log('test_csp_host.js PASSED');
