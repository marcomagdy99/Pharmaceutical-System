'use strict';
const assert = require('assert');
const { loadStateRoute, callRoute } = require('./support/masterRouteStub');

console.log('=== Review M4: chat history is capped per channel, not globally ===');

(async () => {
  const rows = [
    { id: 'm1', conversation_id: 'direct_u1_u2', sender_id: 'u2', sender_name: 'B', sender_role: 'rep', text: 'hi', timestamp: '2026-12-21T10:00:00Z', status: 'sent', read_by: [], shared_card: null },
    { id: 'm2', conversation_id: 'line_1_group', sender_id: 'u3', sender_name: 'C', sender_role: 'rep', text: 'hello', timestamp: '2026-12-21T10:05:00Z', status: 'sent', read_by: [], shared_card: null }
  ];
  const { router, queryCalls } = loadStateRoute({
    query: async (sql) => {
      if (/MAX\(timestamp\)/i.test(sql)) return { rows: [{ max_ms: 1766311500000 }], rowCount: 1 };
      if (/DISTINCT conversation_id/i.test(sql)) return { rows: [], rowCount: 0 };
      if (/FROM chat_messages/i.test(sql)) return { rows, rowCount: 2 };
      return { rows: [], rowCount: 0 };
    }
  });

  const result = await callRoute(router, 'get', '/chat', {
    user: { id: 'u1', role: 'medical_rep', email: 'u1@example.test' },
    query: {}
  });
  assert.strictEqual(result.statusCode, 200, JSON.stringify(result.body));

  const chatSql = queryCalls.filter((c) => /FROM chat_messages/i.test(c.sql)).map((c) => c.sql).join('\n');
  assert.ok(/ROW_NUMBER\(\) OVER \(PARTITION BY conversation_id/i.test(chatSql), 'the chat read must window per conversation');
  assert.ok(/rn <= 200/.test(chatSql), 'each channel keeps its own 200 newest messages');
  // Round 11 finding 12: the per-channel window stays, and a global cap comes back on
  // top of it, so the response does not grow with the number of channels.
  assert.ok(/LIMIT 2000/.test(chatSql), 'the response carries a global row cap as well');
  assert.ok(result.body.payload.some((m) => m.id === 'm1'), 'readable messages are still returned');

  console.log('PASS: chat reads window per conversation');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
