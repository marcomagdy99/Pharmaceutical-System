'use strict';
/** Leaves full-cycle audit fixes: half day, frozen content/chain, owner, balance. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { enforceWorkflowGuards } = require('../backend/src/utils/masterGuards');
const { countLeaveWorkingDays } = require('../backend/src/utils/leaveBalance');
const { resolveLeaveTransition } = require('../backend/src/utils/leaveChain');

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };

const users = [
  { id: 'rep1', name: 'Rep One', role: 'medical_rep', status: 'Active', managerId: 'dm1', leaveBalance: { annual: 21, emergency: 6, sick: 7 } },
  { id: 'dm1', name: 'DM One', role: 'district_manager', status: 'Active', managerId: 'lm1' },
  { id: 'lm1', name: 'LM One', role: 'line_manager', status: 'Active' },
  { id: 'hr1', name: 'HR One', role: 'hr', status: 'Active' }
];
const policies = { approvalWorkflows: { leaves: { requireDm: true, requireLm: true, requireHr: true } } };
const rep = { id: 'rep1', role: 'medical_rep' };
const dm = { id: 'dm1', role: 'district_manager' };
const sub = new Set(['rep1', 'dm1']);
const run = (incoming, existing, actor) =>
  enforceWorkflowGuards('leaves', incoming, existing, actor, sub, new Set(), users, policies, users, []);

// Half day as the real form sends it (dayDuration, no isHalfDay) counts 0.5
let item = { id: 'l1', userId: 'rep1', type: 'annual', dayDuration: 'half', halfDaySide: 'am', startDate: '2027-01-06', endDate: '2027-01-06', status: 'pending' };
let res = run([item], [], rep);
ok(!res.blocked, `half day accepted: ${res.error || ''}`);
ok(item.days === 0.5 && item.isHalfDay === true, `half day is 0.5, got ${item.days}`);
ok(item.status === 'pending_dm', `server writes first status, got ${item.status}`);

// AM then PM same day is not an overlap; a second AM is
const amLeave = { ...item };
let pm = { id: 'l2', userId: 'rep1', type: 'annual', dayDuration: 'half', halfDaySide: 'pm', startDate: '2027-01-06', endDate: '2027-01-06', status: 'pending' };
res = run([pm], [amLeave], rep);
ok(!res.blocked, `PM after AM allowed: ${res.error || ''}`);
let am2 = { ...pm, id: 'l3', halfDaySide: 'am' };
res = run([am2], [amLeave], rep);
ok(res.blocked, 'second AM half day overlaps');

// Split owner ids, unknown owner, impossible date, unknown type, zero days
for (const bad of [
  { id: 'b1', requesterId: 'rep1', userId: 'dm1', type: 'annual', startDate: '2027-02-01', endDate: '2027-02-01' },
  { id: 'b2', userId: 'ghost', type: 'annual', startDate: '2027-02-01', endDate: '2027-02-01' },
  { id: 'b3', userId: 'rep1', type: 'annual', startDate: '2027-02-31', endDate: '2027-02-31' },
  { id: 'b4', userId: 'rep1', type: 'annual ', startDate: '2027-02-01', endDate: '2027-02-01', status: 'pending' },
  { id: 'b5', userId: 'rep1', type: 'bogus', startDate: '2027-02-01', endDate: '2027-02-01' },
  { id: 'b6', userId: 'rep1', type: 'casual', startDate: '2027-02-01', endDate: '2027-02-04' }
]) {
  const r = run([bad], [], rep);
  if (bad.id === 'b4') ok(!r.blocked && bad.type === 'annual', 'type is trimmed to canonical');
  else ok(r.blocked, `${bad.id} refused`);
}

// Balance cap applies with defaults even when HR never set a balance
const noBalUsers = users.map((u) => u.id === 'rep1' ? { ...u, leaveBalance: {} } : u);
let big = { id: 'l9', userId: 'rep1', type: 'sick', startDate: '2027-03-01', endDate: '2027-03-20', status: 'pending' };
res = enforceWorkflowGuards('leaves', [big], [], rep, sub, new Set(), noBalUsers, policies, users, []);
ok(res.blocked, 'sick leave beyond default 7 refused without stored balance');

// Frozen content: owner cannot turn an approved annual leave unpaid
const approved = { id: 'l10', userId: 'rep1', type: 'annual', startDate: '2027-04-05', endDate: '2027-04-06', days: 2, status: 'approved', approvals: { dm: { status: 'approved' } } };
let tampered = { ...approved, type: 'unpaid', days: 0, endDate: '2027-12-31' };
res = run([tampered], [approved], rep);
ok(!res.blocked && tampered.type === 'annual' && tampered.days === 2, 'approved leave content restored');

// Forged approvals: DM decides, HR step cannot be pre-approved or renamed
const pending = { id: 'l11', userId: 'rep1', type: 'annual', startDate: '2027-05-03', endDate: '2027-05-03', days: 1, status: 'pending_dm', approvals: { dm: { status: 'pending' }, lm: { status: 'pending' }, hr: { status: 'pending' } } };
let decided = JSON.parse(JSON.stringify(pending));
decided.status = 'pending_hr';
decided.approvals.dm = { status: 'approved', approverId: 'hr1', approverName: 'Forged' };
decided.approvals.hr = { status: 'approved', approverId: 'dm1', approverName: 'DM as HR' };
res = run([decided], [pending], dm);
ok(res.blocked, 'forging a later step is refused outright');
decided = JSON.parse(JSON.stringify(pending));
decided.status = 'pending_hr';
decided.approvals.dm = { status: 'approved', approverId: 'hr1', approverName: 'Forged' };
res = run([decided], [pending], dm);
ok(!res.blocked, `DM decision accepted: ${res.error || ''}`);
ok(decided.status === 'pending_lm', `frozen chain next step wins, got ${decided.status}`);
ok(decided.approvals.hr.status === 'pending', 'HR step not pre-approved');
ok(decided.approvals.dm.approverId === 'dm1' && decided.approvals.dm.approverName === 'DM One', 'approver stamped from actor');

// Duplicate ids stored once
const dupA = { ...pending, id: 'l12' };
const dupB = { ...pending, id: 'l12' };
const dupList = [dupA, dupB];
run(dupList, [pending], dm);
ok(dupList.length === 1, 'duplicate leave id deduped');

// Owner may delete own approved future leave (UI promise), not a past one
const future = { ...approved, id: 'l13', startDate: '2099-01-04', endDate: '2099-01-04' };
res = run([], [future], rep);
ok(!res.blocked, 'future approved leave deletable by owner');
const past = { ...approved, id: 'l14', startDate: '2020-01-06', endDate: '2020-01-06' };
res = run([], [past], rep);
ok(res.blocked, 'past approved leave not deletable');

// Half holiday on Friday deducts nothing (2027-01-01 is a Friday)
const cal = { companySettings: {}, publicHolidays: [{ date: '2027-01-01', duration: 'half' }] };
ok(countLeaveWorkingDays('2027-01-01', '2027-01-01', cal) === 0, 'half holiday on Friday = 0');

// Acting DM when LM is not a chain step (DM+HR)
const acting = resolveLeaveTransition({
  leave: { userId: 'rep1', status: 'pending_lm', approvals: { dm: { status: 'pending' }, hr: { status: 'pending' } } },
  requested: 'pending_hr', actorRole: 'line_manager', actorId: 'lm1'
});
ok(acting.ok && acting.nextStatus === 'pending_hr', `acting DM moves to HR, got ${JSON.stringify(acting)}`);

// Frontend guards
const root = path.resolve(__dirname, '..');
const leavesJs = fs.readFileSync(path.join(root, 'js/leaves.js'), 'utf8');
const navJs = fs.readFileSync(path.join(root, 'js/core-nav.js'), 'utf8');
const hrJs = fs.readFileSync(path.join(root, 'js/leaves-hr.js'), 'utf8');
ok(leavesJs.includes('isHalfDay: durationType === "half"'), 'form sends isHalfDay');
ok(!leavesJs.includes('l.status === "pending") {\n              pendingUsed'), 'pending_* counted in balance check');
ok(navJs.includes('pending_') && navJs.includes('myStage'), 'nav badge counts pending_* stage');
ok(!hrJs.includes('Skipped (Workflow Config)'), 'decision does not rewrite frozen chain from live Settings');

console.log(`leaves audit: ${checks} checks passed`);
