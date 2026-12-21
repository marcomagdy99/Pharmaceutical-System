'use strict';
const assert = require('assert');
const { loadRoute, callRoute } = require('./support/masterRouteStub');

console.log('=== Review L12: paging over a timestamp orders by a unique column too ===');

(async () => {
  for (const routeName of ['expenses', 'services']) {
    const route = loadRoute(routeName, { query: async () => ({ rows: [], rowCount: 0 }) });
    const result = await callRoute(route.router, 'get', '/', {
      user: { id: 'u_admin', role: 'admin', email: 'admin@example.test' },
      query: { limit: '10', offset: '10' }
    });
    assert.strictEqual(result.statusCode, 200, JSON.stringify(result.body));
    const read = route.queryCalls.find((c) => /ORDER BY .*created_at DESC/.test(c.sql));
    assert.ok(read, routeName + ' read must order by created_at');
    assert.ok(
      /created_at DESC,\s*(s\.)?id DESC/.test(read.sql),
      routeName + ' must break ties on id: ' + read.sql
    );
  }
  console.log('PASS: both paged reads have a unique tiebreaker');
})().catch((err) => { console.error(err); process.exit(1); });
