/**
 * A planned visit keeps the plan it came from all the way to the database and back.
 *
 * The screens decide "Planned & Executed" vs "Actual without Plan" from
 * visit.planId / visit.source (js/visits.js getPlanStatusLabel), and the bulk
 * planner sets both on every planned visit. Neither column existed on visits, the
 * upsert did not send them, and the row map did not read them, so every planned
 * visit came back looking unplanned.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const repoRoot = path.resolve(__dirname, '..');
const { loadRoute, loadStateRoute, callRoute } = require('./support/masterRouteStub');

const rep = { id: 'rep-1', role: 'medical_rep', email: 'rep@example.test' };
const PLAN_ID = 'plan_1790626000123_ab12';
const PLAN_BODY = {
  id: 'v_bulk_1',
  planId: PLAN_ID,
  source: 'plan',
  repId: 'rep-1',
  doctorId: 'doc-1',
  doctorName: 'Dr. Planned',
  date: '2026-12-22',
  time: '09:30',
  period: 'am',
  visitType: 'single',
  status: 'planned'
};

(async () => {
  // -------------------------------------------------------------------------
  // 1. The schema and the migration both carry the two columns.
  // -------------------------------------------------------------------------
  const schema = fs.readFileSync(path.join(repoRoot, 'backend/supabase/schema.sql'), 'utf8');
  const visitsTable = schema.slice(schema.indexOf('CREATE TABLE IF NOT EXISTS visits'), schema.indexOf('CREATE INDEX IF NOT EXISTS idx_visits_rep_date'));
  assert.ok(/plan_id TEXT/.test(visitsTable), 'schema.sql visits table must have plan_id');
  assert.ok(/\bsource TEXT/.test(visitsTable), 'schema.sql visits table must have source');

  const migrationPath = path.join(repoRoot, 'backend/supabase/migrations/2026-12-22-visits-plan-id-source.sql');
  assert.ok(fs.existsSync(migrationPath), 'a migration must add the columns to a live database');
  const migration = fs.readFileSync(migrationPath, 'utf8');
  assert.ok(/ADD COLUMN IF NOT EXISTS plan_id TEXT/.test(migration));
  assert.ok(/ADD COLUMN IF NOT EXISTS source TEXT/.test(migration));
  console.log('ok 1 - schema and migration add plan_id and source to visits');

  // -------------------------------------------------------------------------
  // 2. POST /api/state/visits writes both columns.
  // -------------------------------------------------------------------------
  let insertCall = null;
  const stateRoute = loadStateRoute({
    query: async (sql, params) => {
      if (/FROM doctors/i.test(sql)) return { rows: [{ lat: 30.01, lng: 31.2, rep_id: 'rep-1' }], rowCount: 1 };
      if (/app_state/i.test(sql)) return { rows: [{ payload: { users: [{ id: 'rep-1', role: 'medical_rep' }], areas: [], doctors: [{ id: 'doc-1', repId: 'rep-1' }] } }], rowCount: 1 };
      if (/^\s*INSERT INTO visits/i.test(sql)) {
        insertCall = { sql, params };
        return { rows: [{ updated_at: '2026-12-22T09:00:00.000Z' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }
  });

  const saved = await callRoute(stateRoute.router, 'post', '/visits', { user: rep, body: PLAN_BODY });
  assert.strictEqual(saved.statusCode, 200, JSON.stringify(saved.body));
  assert.ok(insertCall, 'the route must issue the upsert');
  assert.ok(/plan_id/.test(insertCall.sql.split('ON CONFLICT')[0]), 'the insert must list plan_id');
  assert.ok(/\bsource\b/.test(insertCall.sql.split('ON CONFLICT')[0]), 'the insert must list source');
  assert.ok(/plan_id = EXCLUDED\.plan_id/.test(insertCall.sql), 'a later write must update plan_id');
  assert.ok(/source = EXCLUDED\.source/.test(insertCall.sql), 'a later write must update source');
  assert.ok(insertCall.params.includes(PLAN_ID), `planId must be sent as a parameter, got ${JSON.stringify(insertCall.params)}`);
  assert.ok(insertCall.params.includes('plan'), 'source must be sent as a parameter');
  assert.strictEqual(insertCall.params[insertCall.params.indexOf(PLAN_ID) + 1], 'plan', 'plan_id and source sit in that order');
  console.log('ok 2 - the visits upsert sends plan_id and source');

  // -------------------------------------------------------------------------
  // 3. GET /api/visits returns them, and the store maps them onto the row the
  //    screens read. A planned visit survives the round trip unchanged.
  // -------------------------------------------------------------------------
  const storedRow = {
    id: PLAN_BODY.id,
    rep_id: PLAN_BODY.repId,
    doctor_id: PLAN_BODY.doctorId,
    doctor_name: PLAN_BODY.doctorName,
    visit_date: PLAN_BODY.date,
    visit_time: PLAN_BODY.time,
    period: PLAN_BODY.period,
    status: PLAN_BODY.status,
    plan_id: PLAN_ID,
    source: 'plan',
    updated_at: '2026-12-22T09:00:00.000Z'
  };

  let getCall = null;
  const visitsRoute = loadRoute('visits', {
    query: async (sql, params) => {
      getCall = { sql, params };
      return { rows: [storedRow], rowCount: 1 };
    }
  });
  const read = await callRoute(visitsRoute.router, 'get', '/', { user: rep });
  assert.strictEqual(read.statusCode, 200, JSON.stringify(read.body));
  assert.strictEqual(read.body.data.length, 1);
  assert.ok(/SELECT \* FROM visits/.test(getCall.sql), 'the read must select the row whole, so new columns reach the client');
  assert.strictEqual(read.body.data[0].plan_id, PLAN_ID, 'the read returns plan_id');
  assert.strictEqual(read.body.data[0].source, 'plan', 'the read returns source');

  const storeSource = fs.readFileSync(path.join(repoRoot, 'js/store.js'), 'utf8');
  const sandbox = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    document: {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
      createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, addEventListener() {} }),
      body: { classList: { add() {}, remove() {}, toggle() {} }, appendChild() {} },
      head: { appendChild() {} }
    },
    navigator: { onLine: true },
    location: { href: 'https://app.example.test/visits.html', pathname: '/visits.html', replace() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ data: [] }) }),
    setTimeout: (fn) => { if (typeof fn === 'function') fn(); return 0; },
    clearTimeout() {},
    setInterval: () => 0,
    clearInterval() {},
    addEventListener() {},
    dispatchEvent() {},
    CustomEvent: function () {},
    URL,
    URLSearchParams,
    Promise,
    Date,
    JSON,
    USE_SUPABASE_BACKEND: true,
    PHARMA_API_BASE: 'https://api.example.test',
    MASTER_DATA: { visits: [] }
  };
  sandbox.window = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(storeSource, context, { filename: 'js/store.js' });

  const mapped = context.store.visits._mapRow(read.body.data[0]);
  assert.strictEqual(mapped.planId, PLAN_ID, 'the store maps plan_id onto planId, which the screens read');
  assert.strictEqual(mapped.source, 'plan', 'the store maps source onto the row');

  // The label the user sees is the point of the whole round trip.
  const getPlanStatusLabel = (visit) => {
    const fromPlan = Boolean(visit.planId) || visit.source === 'plan';
    const executed = String(visit.status || '').toLowerCase() === 'completed';
    if (fromPlan) return executed ? 'Planned & Executed' : 'Planned';
    return 'Actual without Plan';
  };
  assert.strictEqual(getPlanStatusLabel(mapped), 'Planned');
  assert.strictEqual(getPlanStatusLabel({ ...mapped, status: 'completed' }), 'Planned & Executed');
  console.log('ok 3 - a planned visit keeps its planId and source through save and read');

  console.log('\nAll visits plan id tests passed.');
})().catch((err) => {
  console.error('FAIL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
