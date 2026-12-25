'use strict';
const assert = require('assert');
const { loadRoute, callRoute } = require('./support/masterRouteStub');

console.log('=== Review M6: expenses and services stay on the actor\'s own lines ===');

const masterPayload = {
  areas: [
    { id: 'a1', lineId: 'line_1', repId: 'u_rep1', dmId: 'u_dm1', lmId: 'u_lm1' },
    { id: 'a2', lineId: 'line_2', repId: 'u_rep9', dmId: 'u_dm9', lmId: 'u_lm9' }
  ],
  productLines: [{ id: 'line_1', lineManagerId: 'u_lm1' }, { id: 'line_2', lineManagerId: 'u_lm9' }]
};

const rep = { id: 'u_rep1', role: 'medical_rep', email: 'rep1@example.test', line_id: 'line_1' };

function expenseRow(over) {
  return Object.assign({
    id: 'exp_1', requester_id: 'u_rep1', line_id: 'line_1', area_id: 'a1', category: 'Fuel',
    amount: 100, expense_date: '2026-12-21', status: 'pending', next_approver_id: null,
    receipt_url: null, notes: null, approvals: {}, created_at: '2026-12-21T10:00:00Z'
  }, over);
}

function stubExpenses() {
  return loadRoute('expenses', {
    query: async (sql) => {
      if (/SELECT payload FROM app_state/i.test(sql)) return { rows: [{ payload: masterPayload }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    },
    clientQuery: async (sql) => {
      if (/INSERT INTO expenses/i.test(sql)) return { rows: [expenseRow()], rowCount: 1 };
      if (/SELECT payload FROM app_state/i.test(sql)) return { rows: [{ payload: masterPayload }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    }
  });
}

function stubServices() {
  return loadRoute('services', {
    query: async (sql) => {
      if (/SELECT payload FROM app_state/i.test(sql)) return { rows: [{ payload: masterPayload }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    },
    clientQuery: async (sql) => {
      if (/INSERT INTO services/i.test(sql)) {
        return {
          rows: [{
            id: 'srv_1', requester_id: 'u_rep1', department: 'sales', line_id: 'line_1', area_id: 'a1',
            target_type: null, target_id: null, target_name: null, category: 'Sample', title: 'Sample',
            cost: 100, service_date: '2026-12-21', is_shared: false, status: 'pending',
            next_approver_id: null, notes: null, created_at: '2026-12-21T10:00:00Z'
          }],
          rowCount: 1
        };
      }
      if (/SELECT payload FROM app_state/i.test(sql)) return { rows: [{ payload: masterPayload }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    }
  });
}

(async () => {
  // 1. An expense filed against another product line is refused
  const foreign = stubExpenses();
  const refused = await callRoute(foreign.router, 'post', '/', {
    user: rep,
    body: { amount: 100, category: 'Fuel', lineId: 'line_2' }
  });
  assert.strictEqual(refused.statusCode, 403, JSON.stringify(refused.body));
  assert.ok(!foreign.clientCalls.some((c) => /INSERT INTO expenses/i.test(c.sql)), 'nothing may be written');

  // 2. The same claim on the actor's own line is accepted
  const own = stubExpenses();
  const accepted = await callRoute(own.router, 'post', '/', {
    user: rep,
    body: { amount: 100, category: 'Fuel', lineId: 'line_1' }
  });
  assert.strictEqual(accepted.statusCode, 201, JSON.stringify(accepted.body));

  // 3. An area the actor does not own is refused too
  const foreignArea = stubExpenses();
  const areaRefused = await callRoute(foreignArea.router, 'post', '/', {
    user: rep,
    body: { amount: 100, category: 'Fuel', areaId: 'a2' }
  });
  assert.strictEqual(areaRefused.statusCode, 403, JSON.stringify(areaRefused.body));

  // 4. A service share pointed at another line is refused
  const shareRoute = stubServices();
  const shareRefused = await callRoute(shareRoute.router, 'post', '/', {
    user: rep,
    body: {
      cost: 100,
      category: 'Sample',
      lineId: 'line_1',
      shares: [{ lineId: 'line_2', percentage: 50 }]
    }
  });
  assert.strictEqual(shareRefused.statusCode, 403, JSON.stringify(shareRefused.body));
  assert.ok(!shareRoute.clientCalls.some((c) => /INSERT INTO services/i.test(c.sql)));

  // 5. A share on the actor's own line is accepted
  const ownShare = stubServices();
  const shareAccepted = await callRoute(ownShare.router, 'post', '/', {
    user: rep,
    body: { cost: 100, category: 'Sample', lineId: 'line_1', shares: [{ lineId: 'line_1', percentage: 100 }] }
  });
  assert.strictEqual(shareAccepted.statusCode, 201, JSON.stringify(shareAccepted.body));

  console.log('PASS: a claim cannot be filed against a line or area the actor does not own');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
