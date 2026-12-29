'use strict';
const assert = require('assert');
const {
  canReadChannel, canPostChannel, listGroupChannels, directChannelId, isChannelOwner, isDoctorInSenderScope
} = require('../backend/src/utils/chatAccess');

console.log('=== Chat groups rebuild: hierarchy membership ===');

// GM > BU1 (line1+line2 via LM1/DM1) ; LM1 > DM1 (reps in line1+line2), DM2 (line1)
// PM1 line1, HR, admin, inactive rep, rep in line3 under DM9/LM9/BU9
const users = [
  { id: 'gm', role: 'general_manager' },
  { id: 'bu1', role: 'business_unit', managerId: 'gm' },
  { id: 'lm1', role: 'line_manager', managerId: 'bu1', lineIds: ['line1', 'line2'] },
  { id: 'dm1', role: 'district_manager', managerId: 'lm1' },
  { id: 'dm2', role: 'district_manager', managerId: 'lm1', lineId: 'line1' },
  { id: 'rep1', role: 'medical_rep', managerId: 'dm1', lineId: 'line1' },
  { id: 'rep2', role: 'medical_rep', managerId: 'dm1', lineId: 'line2' },
  { id: 'rep3', role: 'medical_rep', managerId: 'dm2', lineId: 'line1' },
  { id: 'repOff', role: 'medical_rep', managerId: 'dm1', lineId: 'line1', status: 'Inactive' },
  { id: 'pm1', role: 'product_manager', lineId: 'line1' },
  { id: 'hr1', role: 'hr' },
  { id: 'adm', role: 'admin' },
  { id: 'bu9', role: 'business_unit', managerId: 'gm' },
  { id: 'lm9', role: 'line_manager', managerId: 'bu9', lineId: 'line3' },
  { id: 'dm9', role: 'district_manager', managerId: 'lm9', lineId: 'line3' },
  { id: 'rep9', role: 'medical_rep', managerId: 'dm9', lineId: 'line3' }
];
const lines = [
  { id: 'line1', name: 'Pioneers Line', lineManagerId: 'lm1' },
  { id: 'line2', name: 'Challengers Line', lineManagerId: 'lm1' },
  { id: 'line3', name: 'Third Line', lineManagerId: 'lm9' }
];
const ctx = { users, lines, areas: [] };
const byId = Object.fromEntries(users.map((u) => [u.id, u]));
const channels = listGroupChannels(ctx);
const find = (id) => channels.find((c) => c.id === id);

// Line all-hands: everyone in line incl PM/GM/BU, not HR/admin/inactive/other line
const line1 = find('g2_line_line1');
assert.ok(line1, 'line group exists');
['gm', 'bu1', 'lm1', 'dm1', 'dm2', 'rep1', 'rep3', 'pm1'].forEach((id) =>
  assert.ok(line1.memberIds.includes(id), `${id} in line1 group`));
['hr1', 'adm', 'repOff', 'rep2', 'rep9'].forEach((id) =>
  assert.ok(!line1.memberIds.includes(id), `${id} not in line1 group`));
assert.strictEqual(line1.defaultName, 'Pioneers Line');
assert.deepStrictEqual(line1.ownerIds.sort(), ['bu1', 'gm', 'lm1']);

// Managers group: no reps
const mgrs = find('g2_managers_line1');
assert.ok(mgrs.memberIds.includes('pm1') && !mgrs.memberIds.includes('rep1'));
assert.strictEqual(mgrs.defaultName, 'Pioneers Line Managers');

// LM groups per line with that line's DMs only
assert.deepStrictEqual(find('g2_lm_lm1_line1').memberIds.sort(), ['dm1', 'dm2', 'lm1']);
assert.deepStrictEqual(find('g2_lm_lm1_line2').memberIds.sort(), ['dm1', 'lm1']);
assert.ok(!find('g2_lm_lm9_line1'), 'LM9 has no group in a line he does not cover');

// DM multi-line: team group + per-line groups; single-line DM: team only
assert.deepStrictEqual(find('g2_dmteam_dm1').memberIds.sort(), ['dm1', 'rep1', 'rep2']);
assert.deepStrictEqual(find('g2_dmline_dm1_line1').memberIds.sort(), ['dm1', 'rep1']);
assert.deepStrictEqual(find('g2_dmline_dm1_line2').memberIds.sort(), ['dm1', 'rep2']);
assert.ok(find('g2_dmteam_dm2') && !find('g2_dmline_dm2_line1'));

// Access checks mirror membership; legacy channels denied for everyone
assert.strictEqual(canPostChannel('g2_line_line1', byId.rep1, ctx), true);
assert.strictEqual(canReadChannel('g2_line_line1', byId.hr1, ctx), false);
assert.strictEqual(canReadChannel('g2_line_line1', byId.adm, ctx), false);
assert.strictEqual(canReadChannel('g2_managers_line1', byId.rep1, ctx), false);
assert.strictEqual(canReadChannel('group_announcements', byId.adm, ctx), false);
assert.strictEqual(canReadChannel('group_line_line1', byId.rep1, ctx), false);
assert.strictEqual(canReadChannel('group_district_dm1', byId.dm1, ctx), false);
assert.strictEqual(canReadChannel('g2_line_line1', byId.repOff, ctx), false, 'inactive excluded');

// Rename ownership
assert.strictEqual(isChannelOwner('g2_line_line1', byId.bu1, ctx), true);
assert.strictEqual(isChannelOwner('g2_line_line1', byId.gm, ctx), true);
assert.strictEqual(isChannelOwner('g2_line_line1', byId.lm1, ctx), true);
assert.strictEqual(isChannelOwner('g2_line_line1', byId.dm1, ctx), false);
assert.strictEqual(isChannelOwner('g2_dmteam_dm1', byId.dm1, ctx), true);
assert.strictEqual(isChannelOwner('g2_lm_lm1_line1', byId.lm1, ctx), true);

// Direct: same line, same manager across lines, HR; not other line/admin/inactive
const dm = (a, b) => canPostChannel(directChannelId(a, b), byId[a], ctx);
assert.strictEqual(dm('rep1', 'rep3'), true, 'same line');
assert.strictEqual(dm('rep1', 'rep2'), true, 'same DM across two lines');
assert.strictEqual(dm('rep1', 'rep9'), false, 'different line and manager');
assert.strictEqual(dm('rep1', 'hr1'), true, 'anyone can DM HR');
assert.strictEqual(dm('hr1', 'rep9'), true);
assert.strictEqual(dm('rep1', 'adm'), false, 'admin not in chat');
assert.strictEqual(dm('rep1', 'repOff'), false, 'inactive peer');
assert.strictEqual(dm('rep1', 'pm1'), true, 'same line PM');
assert.strictEqual(dm('rep2', 'pm1'), false, 'PM other line');
assert.strictEqual(canReadChannel(directChannelId('rep1', 'rep3'), byId.rep9, ctx), false, 'third party');
assert.strictEqual(canReadChannel('direct_rep1_rep3', byId.rep1, ctx), false, 'legacy direct denied');

// Rep managerId may point at the LM while dmId is the real DM: per-line DM
// groups must contain only that DM's own reps, never every rep in the line,
// and a DM must not see another DM's team/per-line groups.
const dmCtx = {
  users: [
    { id: 'lmA', role: 'line_manager', lineIds: ['line1', 'line2'] },
    { id: 'dmA', role: 'district_manager', managerId: 'lmA' },
    { id: 'dmB', role: 'district_manager', managerId: 'lmA' },
    { id: 'repA1', role: 'medical_rep', managerId: 'lmA', dmId: 'dmA', lineId: 'line1' },
    { id: 'repA2', role: 'medical_rep', managerId: 'lmA', dmId: 'dmA', lineId: 'line2' },
    { id: 'repB1', role: 'medical_rep', managerId: 'lmA', dmId: 'dmB', lineId: 'line1' },
    { id: 'repB2', role: 'medical_rep', managerId: 'dmB', lineId: 'line2' }
  ],
  lines,
  areas: []
};
const dmChannels = listGroupChannels(dmCtx);
const dmFind = (id) => dmChannels.find((c) => c.id === id);
assert.deepStrictEqual(dmFind('g2_dmteam_dmA').memberIds.sort(), ['dmA', 'repA1', 'repA2']);
assert.deepStrictEqual(dmFind('g2_dmline_dmA_line1').memberIds.sort(), ['dmA', 'repA1']);
assert.deepStrictEqual(dmFind('g2_dmline_dmA_line2').memberIds.sort(), ['dmA', 'repA2']);
assert.deepStrictEqual(dmFind('g2_dmteam_dmB').memberIds.sort(), ['dmB', 'repB1', 'repB2']);
assert.deepStrictEqual(dmFind('g2_dmline_dmB_line1').memberIds.sort(), ['dmB', 'repB1']);
const dmById = Object.fromEntries(dmCtx.users.map((u) => [u.id, u]));
assert.strictEqual(canReadChannel('g2_dmline_dmB_line1', dmById.dmA, dmCtx), false, 'DM must not see another DM per-line group');
assert.strictEqual(canReadChannel('g2_dmteam_dmB', dmById.dmA, dmCtx), false, 'DM must not see another DM team group');
assert.strictEqual(canReadChannel('g2_lm_lmA_line1', dmById.dmA, dmCtx), true, 'DM still in LM group');
assert.strictEqual(canPostChannel(directChannelId('repA1', 'repA2'), dmById.repA1, dmCtx), true, 'same DM via dmId across lines');
assert.strictEqual(canPostChannel(directChannelId('repA1', 'dmA'), dmById.repA1, dmCtx), true, 'rep can DM his dmId manager');

// Doctor-card scope: own/subtree/area doctors only; PM by line; no whole-line reach for reps/DMs
const areas = [
  { id: 'area1', repId: 'rep1', dmId: 'dm1', lineId: 'line1' },
  { id: 'area9', repId: 'rep9', dmId: 'dm9', lineId: 'line3' }
];
const dctx = { users, lines, areas };
const doc = (over) => Object.assign({ id: 'd1' }, over);
assert.strictEqual(isDoctorInSenderScope(doc({ repId: 'rep1' }), byId.rep1, dctx), true, 'own doctor');
assert.strictEqual(isDoctorInSenderScope(doc({ repId: 'rep3' }), byId.rep1, dctx), false, 'same-line colleague doctor denied for rep');
assert.strictEqual(isDoctorInSenderScope(doc({ repId: 'rep9' }), byId.rep1, dctx), false, 'other line doctor denied');
assert.strictEqual(isDoctorInSenderScope(doc({ areaId: 'area1' }), byId.rep1, dctx), true, 'doctor in own area');
assert.strictEqual(isDoctorInSenderScope(doc({ repId: 'rep2' }), byId.dm1, dctx), true, 'DM subtree doctor');
assert.strictEqual(isDoctorInSenderScope(doc({ repId: 'rep3' }), byId.dm1, dctx), false, 'DM other team same line denied');
assert.strictEqual(isDoctorInSenderScope(doc({ repId: 'rep3' }), byId.lm1, dctx), true, 'LM subtree doctor');
assert.strictEqual(isDoctorInSenderScope(doc({ repId: 'rep9', lineId: 'line3' }), byId.lm1, dctx), false, 'LM other line denied');
assert.strictEqual(isDoctorInSenderScope(doc({ repId: 'rep9', lineId: 'line3' }), byId.bu1, dctx), false, 'BU other line denied');
assert.strictEqual(isDoctorInSenderScope(doc({ lineId: 'line1' }), byId.pm1, dctx), true, 'PM own line doctor');
assert.strictEqual(isDoctorInSenderScope(doc({ lineId: 'line3' }), byId.pm1, dctx), false, 'PM other line denied');
assert.strictEqual(isDoctorInSenderScope(doc({ repId: 'rep9' }), byId.gm, dctx), true, 'GM subtree doctor');
assert.strictEqual(isDoctorInSenderScope(doc({ repId: 'rep1' }), byId.hr1, dctx), false, 'HR out of chat');
assert.strictEqual(isDoctorInSenderScope(doc({}), byId.rep1, dctx), false, 'unowned doctor not shareable');

console.log('test_chat_access.js PASSED');
