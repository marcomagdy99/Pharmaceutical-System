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
window.MASTER_DATA = { users: [{ id: 'rep1', name: 'Rep One', role: 'medical_rep' }] };

class FakeEl {
  constructor(tag, className) {
    this.tagName = tag;
    this.className = className || '';
    this.children = [];
    this.style = {};
    this.textContent = '';
    this.parent = null;
  }
  get classList() {
    const self = this;
    return {
      contains: (c) => self.className.split(/\s+/).includes(c),
      add: (c) => { if (!self.classList.contains(c)) self.className += ' ' + c; },
      remove: (c) => { self.className = self.className.split(/\s+/).filter((x) => x && x !== c).join(' '); },
    };
  }
  appendChild(child) { child.parent = this; this.children.push(child); return child; }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  querySelector(sel) {
    const cls = sel.replace('.', '');
    return this.children.find((c) => c.classList.contains(cls)) || null;
  }
}

const topLink = new FakeEl('a', 'pharma-nav-item');
const sideLink = new FakeEl('a', 'nav-link sidebar-nav-link');
const floatBadge = new FakeEl('span', 'pharma-chat-badge pharma-chat-hidden');

global.document = {
  readyState: 'loading',
  hidden: false,
  addEventListener: () => {},
  removeEventListener: () => {},
  createElement: (tag) => new FakeEl(tag),
  getElementById: (id) => (id === 'pharmaChatUnreadBadge' ? floatBadge : null),
  querySelector: () => null,
  querySelectorAll: (sel) => (sel === 'a[href="chat.html"]' ? [topLink, sideLink] : []),
};

const code = fs.readFileSync(path.join(__dirname, '..', 'js', 'chat-service.js'), 'utf8');
eval(code);

console.log('=== Chat nav unread badge ===');

let total = 1;
window.ChatService.getTotalUnreadCount = () => total;

// Nav rendered before chat sync: no badge element exists yet, must be created.
window.ChatService.updateNavUnreadBadge();
assert.strictEqual(topLink.querySelector('.nav-pending-badge').textContent, '1', 'top nav badge created');
const sideBadge = sideLink.querySelector('.nav-pending-badge');
assert.strictEqual(sideBadge.textContent, '1', 'sidebar badge created');
assert.ok(sideBadge.classList.contains('sidebar-pending-badge'), 'sidebar badge keeps sidebar styling');
assert.strictEqual(floatBadge.textContent, '1');
assert.ok(!floatBadge.classList.contains('pharma-chat-hidden'));

// Updates in place, caps at 99+.
total = 150;
window.ChatService.updateNavUnreadBadge();
assert.strictEqual(topLink.children.length, 1, 'no duplicate badge');
assert.strictEqual(topLink.querySelector('.nav-pending-badge').textContent, '99+');

// Zero removes nav badges and hides the floating one.
total = 0;
window.ChatService.updateNavUnreadBadge();
assert.strictEqual(topLink.querySelector('.nav-pending-badge'), null, 'top nav badge removed at zero');
assert.strictEqual(sideLink.querySelector('.nav-pending-badge'), null, 'sidebar badge removed at zero');
assert.ok(floatBadge.classList.contains('pharma-chat-hidden'));

// Dark unread card must not use the near-white text color as background.
const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'chat.css'), 'utf8');
const darkUnread = css.match(/\[data-theme="dark"\] \.pharma-chat-conv-card\.has-unread \{([^}]*)\}/);
assert.ok(darkUnread, 'dark unread rule exists');
assert.ok(!/var\(--text-primary\)/.test(darkUnread[1]), 'dark unread background is not text-primary');

console.log('test_chat_nav_unread_badge.js PASSED');
// chat-service starts a poll interval on load; exit explicitly.
process.exit(0);
