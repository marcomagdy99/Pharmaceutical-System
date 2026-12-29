'use strict';
const assert = require('assert');
const { loadStateRoute, callRoute } = require('./support/masterRouteStub');

console.log('=== Chat history is capped per channel, joined-at filtered ===');

(async () => {
  const payload = {
    users: [
      { id: 'u1', role: 'medical_rep', managerId: 'dm1', lineId: 'line1' },
      { id: 'u2', role: 'medical_rep', managerId: 'dm1', lineId: 'line1' },
      { id: 'dm1', role: 'district_manager', lineId: 'line1' }
    ],
    productLines: [{ id: 'line1', name: 'Pioneers Line' }],
    areas: []
  };
  const rows = [
    { id: 'm1', conversation_id: 'direct2.u1.u2', sender_id: 'u2', sender_name: 'B', sender_role: 'rep', text: 'hi', timestamp: '2026-12-21T10:00:00Z', status: 'sent', read_by: [], shared_card: null }
  ];
  const { router, queryCalls } = loadStateRoute({
    query: async (sql) => {
      if (/FROM app_state/i.test(sql)) return { rows: [{ payload }], rowCount: 1 };
      if (/max_ms/i.test(sql)) return { rows: [{ max_ms: 1766311500000 }], rowCount: 1 };
      if (/DISTINCT conversation_id/i.test(sql)) return { rows: [{ conversation_id: 'direct2.u1.u2' }], rowCount: 1 };
      if (/ROW_NUMBER/i.test(sql)) return { rows, rowCount: 1 };
      return { rows: [], rowCount: 0 };
    }
  });

  const result = await callRoute(router, 'get', '/chat', {
    user: { id: 'u1', role: 'medical_rep', email: 'u1@example.test' },
    query: {}
  });
  assert.strictEqual(result.statusCode, 200, JSON.stringify(result.body));

  const chatSql = queryCalls.filter((c) => /ROW_NUMBER/i.test(c.sql)).map((c) => c.sql).join('\n');
  assert.ok(/PARTITION BY cm\.conversation_id/i.test(chatSql), 'the chat read must window per conversation');
  assert.ok(/rn <= 200/.test(chatSql), 'each channel keeps its own 200 newest messages');
  assert.ok(/LIMIT 2000/.test(chatSql), 'the response carries a global row cap as well');
  assert.ok(/joined_at/i.test(chatSql), 'history before joined_at is filtered in SQL');
  assert.ok(result.body.payload.some((m) => m.id === 'm1'), 'readable messages are still returned');
  assert.ok(result.body.channelIds.includes('g2_line_line1'), 'actor group channels are reported for client purge');
  assert.ok(queryCalls.some((c) => /INSERT INTO chat_memberships/i.test(c.sql)), 'memberships are seeded');

  console.log('PASS: chat reads window per conversation');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
