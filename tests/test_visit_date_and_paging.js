/**
 * Two findings from the second review, both about GET/POST /api/visits.
 *
 * 6. The date check was a regex plus Date.parse. Date.parse rolls 2026-02-31 over to
 *    3 March and accepts year 0000, so both reached Postgres and came back as a 500.
 * 7. The paging tiebreaker landed on two paged reads and missed GET /api/visits, which
 *    the store pages 500 rows at a time: rows sharing a visit_date and created_at could
 *    repeat on one page and vanish from the next.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { isRealCalendarDate } = require('../backend/src/utils/visitDate');
const { loadRoute, loadStateRoute, callRoute } = require('./support/masterRouteStub');

const repoRoot = path.resolve(__dirname, '..');
const rep = { id: 'rep-1', role: 'medical_rep', email: 'rep@example.test' };

(async () => {
  // -------------------------------------------------------------------------
  // 6. A day that does not exist is refused, before it reaches the database.
  // -------------------------------------------------------------------------
  {
    const good = ['2026-12-22', '2024-02-29', '2026-01-01'];
    const bad = ['2026-02-31', '0000-01-01', '2026-13-01', '2026-12-32', '2026-02-30', '2023-02-29', '2026-1-1', '', null, 'tomorrow'];
    good.forEach((d) => assert.strictEqual(isRealCalendarDate(d), true, `${d} is a real day`));
    bad.forEach((d) => assert.strictEqual(isRealCalendarDate(d), false, `${String(d)} is not a real day`));
  }

  {
    const { router } = loadStateRoute({
      query: async (sql) => {
        if (/FROM doctors/i.test(sql)) return { rows: [{ lat: 30.01, lng: 31.2, rep_id: 'rep-1' }], rowCount: 1 };
        if (/^\s*INSERT INTO visits/i.test(sql)) return { rows: [{ updated_at: '2026-12-22T09:00:00.000Z' }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      }
    });
    for (const date of ['2026-02-31', '0000-01-01']) {
      const res = await callRoute(router, 'post', '/visits', {
        user: rep,
        body: { id: 'v_bad_date', doctorId: 'doc-1', doctorName: 'Dr One', date, status: 'planned' }
      });
      assert.strictEqual(res.statusCode, 400, `${date} must be a 400, got ${res.statusCode} ${JSON.stringify(res.body)}`);
      assert.ok(/real calendar day/i.test(String(res.body.error)), res.body.error);
    }
    const ok = await callRoute(router, 'post', '/visits', {
      user: rep,
      body: { id: 'v_good_date', doctorId: 'doc-1', doctorName: 'Dr One', date: '2024-02-29', status: 'planned' }
    });
    assert.strictEqual(ok.statusCode, 200, JSON.stringify(ok.body));
  }

  {
    const { router } = loadRoute('visits', {
      query: async () => ({ rows: [], rowCount: 0 })
    });
    for (const date of ['2026-02-31', '0000-01-01']) {
      const res = await callRoute(router, 'post', '/', {
        user: rep,
        body: { id: 'v_bad', doctorId: 'doc-1', date, status: 'planned' }
      });
      assert.strictEqual(res.statusCode, 400, `${date} must be a 400 on POST /api/visits too`);
    }
  }
  console.log('ok 1 - a day that does not exist is a 400, not a 500');

  // -------------------------------------------------------------------------
  // 7. Every paged read over visits ends on a unique column.
  // -------------------------------------------------------------------------
  {
    const src = fs.readFileSync(path.join(repoRoot, 'backend/src/routes/visits.js'), 'utf8');
    const orders = src.match(/ORDER BY[^`]*/g) || [];
    assert.ok(orders.length >= 4, `expected the four paged reads, found ${orders.length}`);
    orders.forEach((clause) => {
      assert.ok(/ORDER BY visit_date DESC, created_at DESC, id DESC/.test(clause), `a paged read has no unique tiebreaker: ${clause.trim()}`);
    });
  }

  // Through the route: the SQL actually issued carries the tiebreaker.
  {
    const { router, queryCalls } = loadRoute('visits', {
      query: async () => ({ rows: [], rowCount: 0 })
    });
    await callRoute(router, 'get', '/', { user: rep, query: { limit: '500', offset: '500' } });
    const paged = queryCalls.find((c) => /SELECT \* FROM visits/i.test(c.sql));
    assert.ok(paged, 'the read was issued');
    assert.ok(/ORDER BY visit_date DESC, created_at DESC, id DESC/.test(paged.sql), paged.sql);
    assert.strictEqual(JSON.stringify(paged.params), JSON.stringify(['rep-1', 500, 500]), 'the page parameters are unchanged');
  }
  console.log('ok 2 - GET /api/visits pages on a unique order');

  console.log('\nAll visit date and paging tests passed.');
})().catch((err) => {
  console.error('FAIL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
