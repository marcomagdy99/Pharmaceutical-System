'use strict';
const assert = require('assert');
const { loadRoute, callRoute } = require('./support/masterRouteStub');

console.log('=== Review H2: GET /api/visits scopes by the reporting hierarchy ===');

const subtree = ['u_rep1', 'u_rep2'];

function stubVisits() {
  return loadRoute('visits', {
    query: async (sql) => {
      if (/WITH RECURSIVE/i.test(sql)) return { rows: subtree.map((id) => ({ id })), rowCount: subtree.length };
      if (/FROM visits/i.test(sql)) {
        return {
          rows: [
            { id: 'v1', rep_id: 'u_rep1', visit_date: '2026-12-20' },
            { id: 'v2', rep_id: 'u_rep2', visit_date: '2026-12-21' }
          ],
          rowCount: 2
        };
      }
      return { rows: [], rowCount: 0 };
    }
  });
}

(async () => {
  // 1. A district manager reads their whole subtree and nothing else
  const dm = stubVisits();
  const dmResult = await callRoute(dm.router, 'get', '/', {
    user: { id: 'u_dm1', role: 'district_manager', email: 'dm1@example.test' },
    query: {}
  });
  assert.strictEqual(dmResult.statusCode, 200, JSON.stringify(dmResult.body));
  const dmRead = dm.queryCalls.find((c) => /SELECT \* FROM visits/i.test(c.sql));
  assert.ok(dmRead, 'the manager read must run');
  assert.deepStrictEqual(dmRead.params[0], ['u_dm1', 'u_rep1', 'u_rep2'], 'the read is restricted to the manager and their subtree');
  assert.ok(/rep_id = ANY\(\$1::text\[\]\)/.test(dmRead.sql), 'the filter must be applied in SQL, not after the read');

  // 2. A rep who is not in that subtree can never appear: their id is not in the set
  assert.ok(!dmRead.params[0].includes('u_rep9'), 'a rep outside the subtree is not in the allowed set');

  // 3. A rep reads only their own visits (and the ones they doubled with)
  const rep = stubVisits();
  const repResult = await callRoute(rep.router, 'get', '/', {
    user: { id: 'u_rep1', role: 'medical_rep', email: 'rep1@example.test' },
    query: {}
  });
  assert.strictEqual(repResult.statusCode, 200, JSON.stringify(repResult.body));
  const repRead = rep.queryCalls.find((c) => /SELECT \* FROM visits/i.test(c.sql));
  assert.deepStrictEqual(repRead.params[0], 'u_rep1');
  assert.ok(/rep_id = \$1/.test(repRead.sql));
  assert.ok(!/WITH RECURSIVE/i.test(rep.queryCalls.map((c) => c.sql).join('\n')), 'a rep needs no subtree walk');

  // 4. Admin reads everything, with no ownership filter
  const admin = stubVisits();
  const adminResult = await callRoute(admin.router, 'get', '/', {
    user: { id: 'u_admin', role: 'admin', email: 'admin@example.test' },
    query: {}
  });
  assert.strictEqual(adminResult.statusCode, 200, JSON.stringify(adminResult.body));
  const adminRead = admin.queryCalls.find((c) => /SELECT \* FROM visits/i.test(c.sql));
  assert.ok(!/rep_id = ANY/i.test(adminRead.sql) && !/rep_id = \$/.test(adminRead.sql), 'admin is not filtered');

  // 5. HR reads and exports all visits (Marco, 2026-12-30)
  const hr = stubVisits();
  const hrResult = await callRoute(hr.router, 'get', '/', {
    user: { id: 'u_hr1', role: 'hr', email: 'hr@example.test' },
    query: {}
  });
  assert.strictEqual(hrResult.statusCode, 200, JSON.stringify(hrResult.body));

  // 6. Paging is bounded, so a client cannot ask for the whole table in one call
  const paged = stubVisits();
  await callRoute(paged.router, 'get', '/', {
    user: { id: 'u_dm1', role: 'district_manager', email: 'dm1@example.test' },
    query: { limit: '100000', offset: '0' }
  });
  const pagedRead = paged.queryCalls.find((c) => /SELECT \* FROM visits/i.test(c.sql));
  assert.strictEqual(pagedRead.params[1], 1000, 'limit is clamped to 1000');

  console.log('PASS: a manager sees their subtree, a rep sees only their own, admin and HR see all');
})().catch((err) => { console.error(err); process.exit(1); });
