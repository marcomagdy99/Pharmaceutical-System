'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

// Minimal browser stubs so chat-service.js loads under Node.
const store = new Map();
global.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
global.window = global;
window.location = { pathname: '/index.html' };
window.addEventListener = () => {};
window.removeEventListener = () => {};
window.checkAuth = () => ({ id: 'rep1', name: 'Rep One', role: 'medical_rep' });
global.document = {
  readyState: 'loading',
  hidden: false,
  addEventListener: () => {},
  removeEventListener: () => {},
  getElementById: () => null,
  querySelector: () => null,
};
window.MASTER_DATA = {
  users: [
    { id: 'rep1', name: 'Rep One', role: 'medical_rep' },
    { id: 'rep2', name: 'Rep Two', role: 'rep' },
    { id: 'dm1', name: 'Dee Em', role: 'dm' },
    { id: 'bu1', name: 'Bee You', role: 'business_unit' },
    { id: 'lm1', name: 'El Em', role: 'line_manager' },
  ],
};

const code = fs.readFileSync(path.join(__dirname, '..', 'js', 'chat-service.js'), 'utf8');
eval(code);

console.log('=== Chat group members list ===');

const conv = {
  id: 'g2_line_line1', type: 'group', name: 'Pioneers Line',
  participantIds: ['rep2', 'rep1', 'dm1', 'bu1', 'lm1', 'ghost'],
  ownerIds: ['lm1', 'bu1'],
};
const members = window.ChatService.getGroupMembers(conv);

// Unknown ids dropped; owners first (BU before LM), then DM, then reps by name.
assert.deepStrictEqual(members.map((m) => m.id), ['bu1', 'lm1', 'dm1', 'rep1', 'rep2']);
assert.deepStrictEqual(members.map((m) => m.isOwner), [true, true, false, false, false]);
assert.strictEqual(members.find((m) => m.id === 'rep1').isMe, true);
assert.strictEqual(members.find((m) => m.id === 'dm1').role, 'district_manager', 'role aliases normalized');
assert.strictEqual(members.find((m) => m.id === 'rep2').role, 'medical_rep');

// Direct conversations and junk input yield no members.
assert.deepStrictEqual(window.ChatService.getGroupMembers({ type: 'direct', participantIds: ['rep1', 'dm1'] }), []);
assert.deepStrictEqual(window.ChatService.getGroupMembers(null), []);
assert.deepStrictEqual(window.ChatService.getGroupMembers({ type: 'group' }), []);

console.log('test_chat_group_members.js PASSED');
process.exit(0);
