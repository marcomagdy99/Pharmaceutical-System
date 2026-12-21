'use strict';
// Test harness: loads backend/src/routes/state.js with a stubbed pg layer so a
// single route handler can be driven without a database.
const path = require('path');

const BACKEND_SRC = path.resolve(__dirname, '../../backend/src');

function clearBackendCache() {
  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(BACKEND_SRC)) delete require.cache[key];
  }
}

function makeRes() {
  const captured = { statusCode: 200, body: null };
  const res = {
    status(code) { captured.statusCode = code; return res; },
    json(body) { captured.body = body; return res; },
    send(body) { captured.body = body; return res; }
  };
  return { res, captured };
}

function findHandler(router, method, routePath) {
  for (const layer of router.stack) {
    if (!layer.route) continue;
    if (layer.route.path !== routePath) continue;
    if (!layer.route.methods[method]) continue;
    const stack = layer.route.stack.map((s) => s.handle);
    return stack[stack.length - 1];
  }
  throw new Error(`Route ${method.toUpperCase()} ${routePath} not found`);
}

/**
 * options.query(sql, params) -> { rows, rowCount }
 * options.clientQuery(sql, params) -> { rows, rowCount }
 */
function loadRoute(routeModule, options = {}) {
  clearBackendCache();
  const dbPath = require.resolve('../../backend/src/config/db');
  const auditLogs = [];
  const queryCalls = [];
  const clientCalls = [];
  const query = async (sql, params) => {
    queryCalls.push({ sql, params });
    return options.query ? options.query(sql, params) : { rows: [], rowCount: 0 };
  };
  const clientQuery = async (sql, params) => {
    clientCalls.push({ sql, params });
    return options.clientQuery ? options.clientQuery(sql, params) : { rows: [], rowCount: 0 };
  };
  const client = { query: clientQuery, release() {} };
  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: {
      query,
      pool: { connect: async () => client },
      writeAuditLog: async (entry) => { auditLogs.push(entry); }
    }
  };
  const router = require(`../../backend/src/routes/${routeModule}`);
  return { router, queryCalls, clientCalls, auditLogs };
}

function loadStateRoute(options = {}) {
  return loadRoute('state', options);
}

function callRoute(router, method, routePath, { user, body = {}, params = {}, query = {} }) {
  const handler = findHandler(router, method, routePath);
  const { res, captured } = makeRes();
  const req = { user, body, params, query, ip: '127.0.0.1', headers: {} };
  return Promise.resolve(handler(req, res)).then(() => captured);
}

module.exports = { loadRoute, loadStateRoute, callRoute, clearBackendCache, findHandler, makeRes };
