'use strict';
const assert = require('assert');
const { loadStateRoute, callRoute } = require('./support/masterRouteStub');

console.log('=== Review M2: deleting a visit leaves an audit entry ===');

(async () => {
  const { router, auditLogs } = loadStateRoute({
    query: async (sql) => {
      if (/DELETE FROM visits/i.test(sql)) return { rows: [{ id: 'v_1' }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    }
  });

  const result = await callRoute(router, 'delete', '/visits/:id', {
    user: { id: 'u_rep1', role: 'medical_rep', email: 'rep1@example.test' },
    params: { id: 'v_1' }
  });
  assert.strictEqual(result.statusCode, 200, JSON.stringify(result.body));
  const entry = auditLogs.find((e) => e.action === 'VISIT_DELETED');
  assert.ok(entry, 'deleting a visit must write an audit entry');
  assert.strictEqual(entry.targetId, 'v_1');
  assert.strictEqual(entry.targetType, 'visit');
  assert.strictEqual(entry.actorId, 'u_rep1');
  assert.strictEqual(entry.actorRole, 'medical_rep');

  // A manager deleting a subordinate's visit is recorded with the manager's role
  const managerRoute = loadStateRoute({
    query: async (sql) => {
      if (/WITH RECURSIVE/i.test(sql)) return { rows: [{ id: 'u_rep1' }], rowCount: 1 };
      if (/DELETE FROM visits/i.test(sql)) return { rows: [{ id: 'v_2' }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    }
  });
  await callRoute(managerRoute.router, 'delete', '/visits/:id', {
    user: { id: 'u_dm1', role: 'district_manager', email: 'dm1@example.test' },
    params: { id: 'v_2' }
  });
  const managerEntry = managerRoute.auditLogs.find((e) => e.action === 'VISIT_DELETED');
  assert.ok(managerEntry, 'manager deletion must be audited too');
  assert.strictEqual(managerEntry.actorRole, 'district_manager');

  console.log('PASS: visit deletions are audited');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
