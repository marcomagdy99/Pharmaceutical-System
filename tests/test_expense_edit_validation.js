'use strict';
const assert = require('assert');
const { loadRoute, callRoute } = require('./support/masterRouteStub');

console.log('=== Review L2: a bad amount on an expense edit is a 400 ===');

function stubExpenses(amount) {
  return loadRoute('expenses', {
    query: async () => ({ rows: [], rowCount: 0 }),
    clientQuery: async (sql) => {
      if (/SELECT \* FROM expenses WHERE id/i.test(sql)) {
        return {
          rows: [{
            id: 'exp_1', requester_id: 'u_rep1', line_id: 'line_1', area_id: 'a1', category: 'Fuel',
            amount: 100, expense_date: '2026-12-21', status: 'pending', next_approver_id: null,
            receipt_url: null, notes: null, approvals: {}, created_at: '2026-12-21T10:00:00Z'
          }],
          rowCount: 1
        };
      }
      if (/UPDATE expenses/i.test(sql)) return { rows: [{ id: 'exp_1', requester_id: 'u_rep1', amount: amount }], rowCount: 1 };
      if (/SELECT payload FROM app_state/i.test(sql)) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 0 };
    }
  });
}

(async () => {
  const rep = { id: 'u_rep1', role: 'medical_rep', email: 'rep1@example.test', line_id: 'line_1' };

  const notANumber = await callRoute(stubExpenses(100).router, 'patch', '/:id', { user: rep, params: { id: 'exp_1' }, body: { amount: 'abc' } });
  assert.strictEqual(notANumber.statusCode, 400, JSON.stringify(notANumber.body));

  const negative = await callRoute(stubExpenses(100).router, 'patch', '/:id', { user: rep, params: { id: 'exp_1' }, body: { amount: -5 } });
  assert.strictEqual(negative.statusCode, 400, JSON.stringify(negative.body));

  const ok = await callRoute(stubExpenses(150).router, 'patch', '/:id', { user: rep, params: { id: 'exp_1' }, body: { amount: 150 } });
  assert.strictEqual(ok.statusCode, 200, JSON.stringify(ok.body));

  console.log('PASS: an invalid amount is refused with 400, a valid one still saves');
})().catch((err) => { console.error(err); process.exit(1); });
