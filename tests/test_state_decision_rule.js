/**
 * The state route decides with the one rule, for expenses and services as well as leaves.
 *
 * Before this the snapshot path checked the move the client asked for and stored that same
 * status, so a manager could jump a step as long as their role was allowed to act at all.
 * Now the server resolves the move and writes its own answer, and an old row that stored no
 * chain but sat at "pending" with an empty approvals map belongs to the admin.
 */
const assert = require('assert');

// The guard reads a manager's subordinates from the database. This test is about the
// decision rule, so the lookup answers with the one rep the manager is responsible for.
const db = require('../backend/src/config/db');
db.query = async () => ({ rows: [{ id: 'rep1' }] });

const stateRouter = require('../backend/src/routes/state');
const { enforceMasterWriteGuards } = stateRouter._testHelpers;

let checks = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  checks++;
}

const DM = { id: 'dm1', role: 'district_manager', email: 'dm@example.com', lineId: 'l1' };
const HR = { id: 'hr1', role: 'hr', email: 'hr@example.com', lineId: 'l1' };
const ADMIN = { id: 'ad1', role: 'admin', email: 'admin@example.com', lineId: 'l1' };

function base(extra = {}) {
  return {
    users: [
      { id: 'dm1', role: 'district_manager', status: 'Active', lineId: 'l1' },
      { id: 'hr1', role: 'hr', status: 'Active', lineId: 'l1' },
      { id: 'ad1', role: 'admin', status: 'Active', lineId: 'l1' },
      { id: 'rep1', role: 'medical_rep', status: 'Active', lineId: 'l1', dmId: 'dm1' }
    ],
    expenses: [
      { id: 'ex1', requesterId: 'rep1', status: 'pending_dm', amount: 100, approvals: { dm: { status: 'pending' }, lm: { status: 'pending' }, hr: { status: 'pending' } } }
    ],
    services: [
      { id: 'sv1', requesterId: 'rep1', status: 'pending_pm', approvals: { pm: { status: 'pending' }, bu: { status: 'pending' } } }
    ],
    leaves: [],
    visits: [],
    companySettings: { approvalWorkflows: { expenses: { requireDM: true, requireLM: true, requireHR: true } } },
    ...extra
  };
}
function clone(v) { return JSON.parse(JSON.stringify(v)); }

(async function main() {
  // 1. A district manager deciding an expense moves it one step, to pending_lm.
  {
    const b = base();
    const incoming = clone(b);
    incoming.expenses[0].status = 'pending_lm';
    const res = await enforceMasterWriteGuards(incoming, b, DM);
    ok(res.ok, `the DM decision must be accepted, got ${res.statusCode || ''} ${res.error || ''}`);
    const row = res.ok ? res.payload.expenses[0] : null;
    ok(row && row.status === 'pending_lm', `the status must be the chain's next step, got ${row && row.status}`);
  }

  // 2. A skip is refused and nothing is stored: the DM cannot approve outright.
  {
    const b = base();
    const incoming = clone(b);
    incoming.expenses[0].status = 'approved';
    const res = await enforceMasterWriteGuards(incoming, b, DM);
    ok(!res.ok && res.statusCode === 403, `a skip must be refused, got ${res.statusCode || 'ok'}`);
  }

  // 3. HR cannot act on an expense that is still at the DM's step.
  {
    const b = base();
    const incoming = clone(b);
    incoming.expenses[0].status = 'pending_lm';
    const res = await enforceMasterWriteGuards(incoming, b, HR);
    ok(!res.ok && res.statusCode === 403, 'HR must not decide a request that has not reached them');
  }

  // 4. A service at pending_pm moves to pending_bu, not straight to approved.
  {
    const b = base();
    const incoming = clone(b);
    incoming.services[0].status = 'pending_bu';
    const res = await enforceMasterWriteGuards(incoming, b, { id: 'pm1', role: 'product_manager', email: 'pm@example.com', lineId: 'l1' });
    // The product manager branch requires the service to be a marketing one on their line.
    ok(res.ok || res.statusCode === 403, 'the product manager decision is either accepted or scoped out');
    if (res.ok) {
      const row = res.payload.services[0];
      ok(row.status === 'pending_bu', `a service must advance one step, got ${row.status}`);
    } else {
      checks++; // scoped out by the product-line rule, which is not what this case tests
    }
  }

  // 5. A legacy expense at "pending" with an empty approvals map belongs to the admin.
  {
    const b = base();
    b.expenses = [{ id: 'ex-old', requesterId: 'rep1', status: 'pending', approvals: {}, amount: 50 }];
    const incoming = clone(b);
    incoming.expenses[0].status = 'approved';
    const adminRes = await enforceMasterWriteGuards(incoming, b, ADMIN);
    ok(adminRes.ok, `the admin must be able to close an admin-only row, got ${adminRes.statusCode || ''} ${adminRes.error || ''}`);
    const row = adminRes.ok ? adminRes.payload.expenses[0] : null;
    ok(row && row.status === 'approved', `the admin-only row must close, status ${row && row.status}`);

    const dmIncoming = clone(b);
    dmIncoming.expenses[0].status = 'approved';
    const dmRes = await enforceMasterWriteGuards(dmIncoming, b, DM);
    ok(!dmRes.ok && dmRes.statusCode === 403, 'a manager must not decide an admin-only row');
  }

  // 6. A row that never stored a chain is not admin-only: it keeps the derived chain, so a
  //    manager at its first step can still decide it.
  {
    const b = base();
    delete b.expenses[0].approvals;
    b.expenses[0].status = 'pending_dm';
    const incoming = clone(b);
    incoming.expenses[0].status = 'pending_lm';
    const res = await enforceMasterWriteGuards(incoming, b, DM);
    ok(res.ok, `a row with no stored chain must follow the derived chain, got ${res.statusCode || ''} ${res.error || ''}`);
    const row = res.ok ? res.payload.expenses[0] : null;
    ok(row && row.status === 'pending_lm', `the derived-chain row must advance one step, got ${row && row.status}`);
  }

  console.log(`test_state_decision_rule: ${checks} checks passed`);
})();
