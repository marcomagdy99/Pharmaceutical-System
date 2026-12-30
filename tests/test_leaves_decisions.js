'use strict';
/** Marco's Leaves decisions, 2026-12-30. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { enforceWorkflowGuards, enforceMasterWriteGuards, applyLeaveServerNotifications } = require('../backend/src/utils/masterGuards');
const { resolveLeaveInitialState } = require('../backend/src/utils/leaveChain');
const { computeLeaveBalance } = require('../backend/src/utils/leaveBalance');
const { isMasterItemVisibleToActor } = require('../backend/src/utils/masterScope');

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };

const users = [
  { id: 'rep1', name: 'Rep One', role: 'medical_rep', status: 'Active', managerId: 'dm1', dmId: 'dm1', lineId: 'L1', leaveBalance: { annual: 21, emergency: 6, sick: 7 } },
  { id: 'dm1', name: 'DM One', role: 'district_manager', status: 'Active', managerId: 'lm1', lineId: 'L1' },
  { id: 'lm1', name: 'LM One', role: 'line_manager', status: 'Active', managerId: 'bu1', lineId: 'L1' },
  { id: 'bu1', name: 'BU One', role: 'business_unit', status: 'Active', lineId: 'L1' },
  { id: 'pm1', name: 'PM One', role: 'product_manager', status: 'Active', lineId: 'L1' },
  { id: 'gm1', name: 'GM One', role: 'general_manager', status: 'Active' },
  { id: 'hr1', name: 'HR One', role: 'hr', status: 'Active', leaveBalance: { annual: 21, emergency: 6, sick: 7 } },
  { id: 'adm1', name: 'Admin', role: 'admin', status: 'Active' }
];
const policies = { approvalWorkflows: { leaves: { requireDm: true, requireLm: true, requireBu: true, requireHr: true } } };
const rep = { id: 'rep1', role: 'medical_rep' };
const sub = new Set(users.map((u) => u.id));
const run = (incoming, existing, actor) =>
  enforceWorkflowGuards('leaves', incoming, existing, actor, sub, new Set(['L1']), users, policies, users, []);

const cairoToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const shift = (days) => {
  const d = new Date(`${cairoToday}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
// Next working day at/after a date (skip Friday) so days>0.
const workday = (days) => {
  let s = shift(days);
  while (new Date(`${s}T00:00:00Z`).getUTCDay() === 5) s = shift(days += 1);
  return s;
};

// HR/Admin/GM/BU auto-approved; PM to HR directly only
for (const role of ['hr', 'admin', 'general_manager', 'business_unit']) {
  const init = resolveLeaveInitialState({ requesterRole: role, policies, users });
  ok(init.status === 'approved' && init.autoApproval, `${role} leave auto-approved`);
}
const pmInit = resolveLeaveInitialState({ requesterRole: 'product_manager', policies, users });
ok(pmInit.status === 'pending_hr' && Object.keys(pmInit.approvals).join() === 'hr',
  `PM leave goes to HR only, got ${pmInit.status} ${Object.keys(pmInit.approvals)}`);

// Sick attachment mandatory
let item = { id: 's1', userId: 'rep1', type: 'sick', startDate: workday(0), endDate: workday(0), status: 'pending' };
let res = run([item], [], rep);
ok(res.blocked && /attachment/i.test(res.error), 'sick without attachment refused');
item = { ...item, id: 's2', attachmentUrl: 'https://files.example/cert.pdf', attachmentName: 'cert.pdf' };
res = run([item], [], rep);
ok(!res.blocked, `sick with attachment accepted: ${res.error || ''}`);

// Annual at least 2 days ahead
item = { id: 'a1', userId: 'rep1', type: 'annual', startDate: workday(1), endDate: workday(1), status: 'pending' };
res = run([item], [], rep);
ok(res.blocked && /2 days/.test(res.error), 'annual tomorrow refused');
item = { id: 'a2', userId: 'rep1', type: 'annual', startDate: workday(3), endDate: workday(3), status: 'pending' };
res = run([item], [], rep);
ok(!res.blocked, `annual 3 days ahead accepted: ${res.error || ''}`);

// Sick/Emergency retroactive up to 7 days, not more
item = { id: 'e1', userId: 'rep1', type: 'emergency', startDate: workday(-6), endDate: workday(-6), status: 'pending' };
res = run([item], [], rep);
ok(!res.blocked, `emergency 6 days back accepted: ${res.error || ''}`);
item = { id: 'e2', userId: 'rep1', type: 'sick', startDate: workday(-10), endDate: workday(-10), status: 'pending', attachmentUrl: 'https://files.example/c.pdf' };
res = run([item], [], rep);
ok(res.blocked && /7 days/.test(res.error), 'sick 10 days back refused');

// Uncapped types stay uncapped
item = { id: 'u1', userId: 'rep1', type: 'unpaid', startDate: workday(3), endDate: workday(40), status: 'pending' };
res = run([item], [], rep);
ok(!res.blocked, `long unpaid leave accepted: ${res.error || ''}`);

// PM cannot see line leaves; GM sees subtree
const repLeave = { id: 'l1', userId: 'rep1', lineId: 'L1', status: 'pending_dm' };
ok(!isMasterItemVisibleToActor('leaves', repLeave, { id: 'pm1' }, 'product_manager', new Set(['pm1']), new Set(['L1'])),
  'PM cannot see line leaves');
ok(isMasterItemVisibleToActor('leaves', { ...repLeave, userId: 'pm1' }, { id: 'pm1' }, 'product_manager', new Set(['pm1']), new Set(['L1'])),
  'PM still sees own leave');
ok(isMasterItemVisibleToActor('leaves', repLeave, { id: 'gm1' }, 'general_manager', new Set(['gm1', 'rep1']), new Set()),
  'GM sees subtree leaves');
ok(!isMasterItemVisibleToActor('leaves', repLeave, { id: 'gm1' }, 'general_manager', new Set(['gm1']), new Set()),
  'GM does not see leaves outside subtree');

// Retroactive holiday refunds approved leave balance
const approved = { id: 'l2', userId: 'rep1', type: 'annual', startDate: '2027-04-05', endDate: '2027-04-06', days: 2, status: 'approved' };
const noHoliday = computeLeaveBalance({ annual: 21 }, [approved], '2027', { companySettings: {}, publicHolidays: [] });
ok(noHoliday.annual === 19, `2 days deducted, got ${noHoliday.annual}`);
const withHoliday = computeLeaveBalance({ annual: 21 }, [approved], '2027',
  { companySettings: {}, publicHolidays: [{ date: '2027-04-05', title: 'Retro' }] });
ok(withHoliday.annual === 20, `retroactive holiday refunds 1 day, got ${withHoliday.annual}`);
const halfHoliday = computeLeaveBalance({ annual: 21 }, [approved], '2027',
  { companySettings: {}, publicHolidays: [{ date: '2027-04-05', title: 'Retro', duration: 'half' }] });
ok(halfHoliday.annual === 19.5, `retroactive half holiday refunds 0.5, got ${halfHoliday.annual}`);

// Server notifications: creation notifies DM, forged client leave notif dropped
const base = { users, leaves: [], notifications: [], areas: [] };
const next = {
  users,
  leaves: [{ id: 'n1', userId: 'rep1', userName: 'Rep One', type: 'annual', days: 1, startDate: '2027-05-03', lineId: 'L1', status: 'pending_dm', approvals: { dm: { status: 'pending' } } }],
  notifications: [{ id: 'forged', userId: 'hr1', type: 'leave_request', title: 'Forged', message: 'x' }]
};
applyLeaveServerNotifications(next, base, rep, users, users);
ok(!next.notifications.some((n) => n.id === 'forged'), 'forged client leave notification dropped');
ok(next.notifications.some((n) => n.userId === 'dm1' && n.type === 'leave_request'),
  'server notifies the DM on creation');

// Decision notifies owner and next approver; retry does not duplicate
const base2 = { users, leaves: [JSON.parse(JSON.stringify(next.leaves[0]))], notifications: next.notifications, areas: [] };
const next2 = {
  users,
  leaves: [{ ...next.leaves[0], status: 'pending_lm' }],
  notifications: [...next.notifications]
};
applyLeaveServerNotifications(next2, base2, { id: 'dm1', role: 'district_manager' }, users, users);
ok(next2.notifications.some((n) => n.userId === 'rep1' && n.type === 'leave_approval'), 'owner notified of step approval');
ok(next2.notifications.some((n) => n.userId === 'lm1' && n.type === 'leave_request'), 'LM notified as next approver');
const countAfter = next2.notifications.length;
applyLeaveServerNotifications(next2, base2, { id: 'dm1', role: 'district_manager' }, users, users);
ok(next2.notifications.length === countAfter, 'deterministic ids: retry does not duplicate');

// PM leave notifies HR; auto-approved notifies owner
const next3 = {
  users,
  leaves: [
    { id: 'n2', userId: 'pm1', userName: 'PM One', type: 'annual', days: 1, startDate: '2027-05-03', lineId: 'L1', status: 'pending_hr', approvals: { hr: { status: 'pending' } } },
    { id: 'n3', userId: 'bu1', userName: 'BU One', type: 'annual', days: 1, startDate: '2027-05-03', lineId: 'L1', status: 'approved', approvals: {} }
  ],
  notifications: []
};
applyLeaveServerNotifications(next3, base, { id: 'pm1', role: 'product_manager' }, users, users);
ok(next3.notifications.some((n) => n.userId === 'hr1' && String(n.id).includes('n2')), 'HR notified of PM leave');
ok(next3.notifications.some((n) => n.userId === 'bu1' && n.type === 'leave_approval'), 'auto-approved owner notified');

// Frontend mirrors
const root = path.resolve(__dirname, '..');
const leavesJs = fs.readFileSync(path.join(root, 'js/leaves.js'), 'utf8');
const coreShell = fs.readFileSync(path.join(root, 'js/core-shell.js'), 'utf8');
ok(leavesJs.includes('Sick leave requires an attachment'), 'form requires sick attachment');
ok(leavesJs.includes('at least 2 days in advance'), 'form enforces annual window');
ok(leavesJs.includes('PM leave goes to HR directly'), 'form routes PM to HR');
ok(leavesJs.includes('auto-approved'), 'form auto-approves HR/Admin/GM/BU');
ok(coreShell.includes('leave notifications are written by the server'), 'browser cannot write leave notifications');

// Holidays list stays HR/Admin-only on the Leaves page (Calendar shows them to all)
ok(leavesJs.includes('hrHolidaySection.classList.toggle("d-none", !isHrOrAdmin)'),
  'official holidays list is HR/Admin only on Leaves');

// HR may edit their own balance through the real master-save guard
(async () => {
  const basePayload = { users: JSON.parse(JSON.stringify(users)), leaves: [], notifications: [], companySettings: {}, publicHolidays: [] };
  const incoming = JSON.parse(JSON.stringify(basePayload));
  incoming.users.find((u) => u.id === 'hr1').leaveBalance.annual = 25;
  const tx = { query: async (sql) => {
    if (sql.includes('company_settings')) return { rows: [{ settings: policies }] };
    if (sql.includes('FROM users')) return { rows: users };
    return { rows: [] };
  } };
  const saved = await enforceMasterWriteGuards(incoming, basePayload, { id: 'hr1', role: 'hr' }, tx);
  ok(saved.ok && saved.payload.users.find((u) => u.id === 'hr1').leaveBalance.annual === 25,
    'HR can edit own leave balance');
  console.log(`leaves decisions: ${checks} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
