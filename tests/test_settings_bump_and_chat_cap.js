/**
 * Two findings from the second review, both about one request growing without a bound
 * or failing without a word.
 *
 * 11. The settings version bump on a master write ran after COMMIT with
 *     .catch(() => {}): if it failed, the master row was saved and the version never
 *     moved, so a stale settings save could still overwrite a newer one.
 * 12. GET /api/state/chat kept its newest-200-per-channel window and lost the global
 *     row cap, so the response grew with the number of channels a user is in.
 */
const assert = require('assert');
const { loadStateRoute, callRoute } = require('./support/masterRouteStub');

const admin = { id: 'u_admin', role: 'admin', email: 'admin@example.test' };
const BASE_PAYLOAD = {
  users: [], doctors: [], productLines: [], areas: [], pharmacies: [], hospitals: [],
  visits: [], leaves: [], expenses: [], services: [], notifications: [], distributors: [],
  announcements: [], specialties: [], targets: [], importBatches: [], pharmacyOverrides: [],
  companySettings: { gpsMaxDistanceMeters: 250 }
};

function masterStub({ bumpFails = false } = {}) {
  const clientCalls = [];
  const { router, clientCalls: calls } = loadStateRoute({
    query: async () => ({ rows: [], rowCount: 0 }),
    clientQuery: async (sql, params) => {
      calls.push({ sql, params });
      if (/INSERT INTO company_settings/i.test(sql)) {
        if (bumpFails) throw new Error('company_settings write failed');
        return { rows: [{ version: 2 }], rowCount: 1 };
      }
      if (/SELECT payload, updated_at FROM app_state/i.test(sql)) {
        return { rows: [{ payload: JSON.parse(JSON.stringify(BASE_PAYLOAD)), updated_at: new Date('2026-12-21T10:00:00Z') }], rowCount: 1 };
      }
      if (/INSERT INTO app_state/i.test(sql)) {
        return { rows: [{ updated_at: new Date('2026-12-21T10:01:00Z') }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }
  });
  return { router, clientCalls: calls };
}

(async () => {
  // -------------------------------------------------------------------------
  // 11. The bump is inside the transaction, and its failure fails the write.
  // -------------------------------------------------------------------------
  {
    const { router, clientCalls } = masterStub();
    const res = await callRoute(router, 'put', '/master', {
      user: admin,
      body: { payload: BASE_PAYLOAD, baseUpdatedAt: '2026-12-21T10:00:00.000Z' }
    });
    assert.strictEqual(res.statusCode, 200, JSON.stringify(res.body));
    const bumpIndex = clientCalls.findIndex((c) => /INSERT INTO company_settings/i.test(c.sql));
    const masterIndex = clientCalls.findIndex((c) => /INSERT INTO app_state/i.test(c.sql));
    const commitIndex = clientCalls.findIndex((c) => /^COMMIT/i.test(c.sql.trim()));
    assert.ok(bumpIndex >= 0, 'the version is bumped');
    assert.ok(bumpIndex < masterIndex, 'the bump runs before the master row is locked, so the lock order matches PUT /api/settings');
    assert.ok(commitIndex > masterIndex, 'and inside the transaction that commits the master write');
  }
  console.log('ok 1 - the settings version is bumped inside the master transaction');

  {
    const { router, clientCalls } = masterStub({ bumpFails: true });
    const res = await callRoute(router, 'put', '/master', {
      user: admin,
      body: { payload: BASE_PAYLOAD, baseUpdatedAt: '2026-12-21T10:00:00.000Z' }
    });
    assert.strictEqual(res.statusCode, 500, `a failed bump must not be swallowed: ${JSON.stringify(res.body)}`);
    const rolledBack = clientCalls.some((c) => /^ROLLBACK/i.test(c.sql.trim()));
    const committed = clientCalls.some((c) => /^COMMIT/i.test(c.sql.trim()));
    assert.ok(rolledBack, 'the transaction is rolled back');
    assert.ok(!committed, 'nothing is committed');
  }
  console.log('ok 2 - a failed version bump fails the write instead of hiding');

  // -------------------------------------------------------------------------
  // 12. Chat keeps the per-channel window and a global cap.
  // -------------------------------------------------------------------------
  {
    const rows = Array.from({ length: 2500 }, (_, i) => ({
      id: `m${i}`,
      conversation_id: 'g2_line_line_1',
      sender_id: 'u_rep1',
      sender_name: 'Rep One',
      sender_role: 'medical_rep',
      text: 'hello',
      timestamp: new Date(Date.UTC(2026, 11, 22, 8, 0, 0) - i * 1000),
      status: 'sent',
      read_by: [],
      shared_card: null
    }));
    const { router, queryCalls } = loadStateRoute({
      query: async (sql) => {
        if (/FROM app_state/i.test(sql)) {
          return { rows: [{ payload: {
            users: [{ id: 'u_rep1', role: 'medical_rep', lineId: 'line_1' }],
            productLines: [{ id: 'line_1', name: 'Line 1' }],
            areas: []
          } }], rowCount: 1 };
        }
        if (/max_ms/i.test(sql)) return { rows: [{ max_ms: 1766311500000 }], rowCount: 1 };
        if (/FROM chat_messages/i.test(sql) && /ROW_NUMBER\(\)/i.test(sql)) {
          // Model the LIMIT the database applies.
          const limitMatch = /LIMIT (\d+)/.exec(sql);
          const limited = limitMatch ? rows.slice(0, Number(limitMatch[1])) : rows;
          return { rows: limited, rowCount: limited.length };
        }
        return { rows: [], rowCount: 0 };
      }
    });
    const res = await callRoute(router, 'get', '/chat', {
      user: { id: 'u_rep1', role: 'medical_rep', email: 'rep@example.test', line_id: 'line_1' }
    });
    assert.strictEqual(res.statusCode, 200, JSON.stringify(res.body).slice(0, 200));
    assert.ok(Array.isArray(res.body.payload), 'the payload is a list');
    assert.strictEqual(res.body.payload.length, 2000, `the response is capped at 2000, got ${res.body.payload.length}`);
    const chatRead = queryCalls.find((c) => /ROW_NUMBER\(\)/i.test(c.sql));
    assert.ok(/LIMIT 2000/.test(chatRead.sql), 'the read carries a global cap');
    assert.ok(/rn <= 200/.test(chatRead.sql), 'and keeps the per-channel window');
  }
  console.log('ok 3 - the chat read keeps its per-channel window and a global cap');

  console.log('\nAll settings version and chat cap tests passed.');
})().catch((err) => {
  console.error('FAIL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
