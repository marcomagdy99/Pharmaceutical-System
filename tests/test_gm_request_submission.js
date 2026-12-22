/**
 * D: a GM can submit a request, and is scoped like a medical rep while doing it.
 *
 * Until this, enforceMasterWriteGuards answered 403 for every GM write, so a GM's own
 * expense, service request or leave could not reach the chain at all. The guard now lets a
 * GM through as a requester only: their own records, no subordinates, no decisions, and
 * everything else (visits, settings, catalogs, users, other people's records) stays
 * view-only exactly as before.
 */
const assert = require('assert');
const stateRouter = require('../backend/src/routes/state');
const { enforceMasterWriteGuards } = stateRouter._testHelpers;

let checks = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  checks++;
}

const GM = { id: 'gm1', role: 'general_manager', email: 'gm@example.com', lineId: 'l1' };

function basePayload() {
  return {
    users: [
      { id: 'gm1', role: 'general_manager', name: 'GM', status: 'Active', lineId: 'l1' },
      { id: 'rep1', role: 'medical_rep', name: 'Rep', status: 'Active', lineId: 'l1' },
      { id: 'dm1', role: 'district_manager', name: 'DM', status: 'Active', lineId: 'l1' }
    ],
    leaves: [
      { id: 'lv-rep', requesterId: 'rep1', status: 'pending_dm', approvals: { dm: { status: 'pending' } } },
      { id: 'lv-gm', requesterId: 'gm1', status: 'pending_dm', approvals: { dm: { status: 'pending' } } }
    ],
    expenses: [],
    services: [],
    visits: [{ id: 'v1', repId: 'rep1', status: 'planned' }],
    companySettings: { approvalWorkflows: { leaves: { requireDM: true } } },
    productLines: [{ id: 'l1', name: 'Line 1' }]
  };
}

function clone(v) { return JSON.parse(JSON.stringify(v)); }

(async function main() {
  // 1. A GM's own leave reaches the chain.
  {
    const base = basePayload();
    const incoming = clone(base);
    incoming.leaves.push({ id: 'lv-new', requesterId: 'gm1', status: 'pending_dm', approvals: { dm: { status: 'pending' } } });
    const res = await enforceMasterWriteGuards(incoming, base, GM);
    ok(res.ok, `a GM's own leave must be accepted, got ${res.statusCode || ''} ${res.error || ''}`);
    ok(res.payload.leaves.some((l) => l && l.id === 'lv-new'), 'the new leave must be in the merged payload');
  }

  // 2. A GM's own expense and service request reach the chain too.
  for (const key of ['expenses', 'services']) {
    const base = basePayload();
    const incoming = clone(base);
    incoming[key].push({ id: `${key}-new`, requesterId: 'gm1', status: 'pending_dm' });
    const res = await enforceMasterWriteGuards(incoming, base, GM);
    ok(res.ok, `a GM's own ${key} request must be accepted, got ${res.statusCode || ''} ${res.error || ''}`);
    ok(res.payload[key].some((i) => i && i.id === `${key}-new`), `the new ${key} record must be in the merged payload`);
  }

  // 3. Submitting on behalf of someone else is refused, exactly as it is for a rep.
  {
    const base = basePayload();
    const incoming = clone(base);
    incoming.leaves.push({ id: 'lv-for-rep', requesterId: 'rep1', status: 'pending_dm' });
    const res = await enforceMasterWriteGuards(incoming, base, GM);
    ok(!res.ok && res.statusCode === 403, `a GM must not submit on behalf of another user, got ${res.statusCode || 'ok'}`);
    ok(/on behalf of another user/.test(String(res.error || '')), `the refusal must say why, got ${res.error}`);
  }

  // 4. Deciding another person's request changes nothing, and the record is carried back
  //    exactly as it was.
  {
    const base = basePayload();
    const incoming = clone(base);
    const target = incoming.leaves.find((l) => l.id === 'lv-rep');
    target.status = 'approved';
    target.approvals = { dm: { status: 'approved' } };
    const res = await enforceMasterWriteGuards(incoming, base, GM);
    const after = res.ok ? res.payload.leaves.find((l) => l.id === 'lv-rep') : null;
    ok(after && after.status === 'pending_dm', `a GM must not approve another person's leave, status became ${after && after.status}`);
  }

  // 5. Approving their own request is refused outright, with the self-approval rule.
  {
    const base = basePayload();
    const incoming = clone(base);
    const own = incoming.leaves.find((l) => l.id === 'lv-gm');
    own.status = 'approved';
    own.approvals = { dm: { status: 'approved' } };
    const res = await enforceMasterWriteGuards(incoming, base, GM);
    ok(!res.ok && res.statusCode === 403, 'a GM must not approve their own leave');
    ok(/Self-approval|self-approval/i.test(String(res.error || '')), `the refusal must name self-approval, got ${res.error}`);
  }

  // 6. Creating a request already approved is refused, so the chain cannot be skipped at
  //    submission time.
  {
    const base = basePayload();
    const incoming = clone(base);
    incoming.leaves.push({ id: 'lv-pre', requesterId: 'gm1', status: 'approved' });
    const res = await enforceMasterWriteGuards(incoming, base, GM);
    ok(!res.ok && res.statusCode === 403, 'a GM must not create a pre-approved request');
    ok(/pre-approved/.test(String(res.error || '')), `the refusal must say pre-approved, got ${res.error}`);
  }

  // 7. Cancelling their own open request is allowed, which is what the transition rule
  //    allows for any requester.
  {
    const base = basePayload();
    const incoming = clone(base);
    const own = incoming.leaves.find((l) => l.id === 'lv-gm');
    own.status = 'cancelled';
    const res = await enforceMasterWriteGuards(incoming, base, GM);
    ok(res.ok, `a GM must be able to cancel their own open leave, got ${res.statusCode || ''} ${res.error || ''}`);
    const after = res.ok ? res.payload.leaves.find((l) => l.id === 'lv-gm') : null;
    ok(after && after.status === 'cancelled', `the cancel must stick, status is ${after && after.status}`);
  }

  // 8. Everything else stays view-only. Settings, lines, visits and other users' records
  //    come back from the stored payload, not from the GM's body.
  {
    const base = basePayload();
    const incoming = clone(base);
    incoming.companySettings = { approvalWorkflows: { leaves: { requireDM: false } } };
    incoming.productLines = [{ id: 'l9', name: 'Injected' }];
    incoming.visits = [{ id: 'v1', repId: 'rep1', status: 'verified' }];
    incoming.users = incoming.users.map((u) => (u.id === 'rep1' ? { ...u, role: 'admin' } : u));
    const res = await enforceMasterWriteGuards(incoming, base, GM);
    ok(res.ok, 'the request itself is not refused; the writes are dropped');
    ok(JSON.stringify(res.payload.companySettings) === JSON.stringify(base.companySettings), 'a GM must not change company settings');
    ok(JSON.stringify(res.payload.productLines) === JSON.stringify(base.productLines), 'a GM must not change product lines');
    ok(JSON.stringify(res.payload.visits) === JSON.stringify(base.visits), 'a GM must not write visits');
    const rep = res.payload.users.find((u) => u && u.id === 'rep1');
    ok(rep && rep.role === 'medical_rep', `a GM must not change another user's role, it became ${rep && rep.role}`);
  }

  // 9. Another person's record cannot be deleted by leaving it out of the body: the merge
  //    carries back whatever the actor cannot see, so the record survives untouched.
  {
    const base = basePayload();
    const incoming = clone(base);
    incoming.leaves = incoming.leaves.filter((l) => l.id !== 'lv-rep');
    const res = await enforceMasterWriteGuards(incoming, base, GM);
    ok(res.ok, 'omitting an invisible record is not a refusal; it is restored');
    const kept = res.payload.leaves.find((l) => l && l.id === 'lv-rep');
    ok(kept, 'another user\'s leave must still be in the payload after a GM write');
    ok(kept.status === 'pending_dm', `the restored record must be unchanged, status is ${kept.status}`);
  }

  console.log(`test_gm_request_submission: ${checks} checks passed`);
})();
