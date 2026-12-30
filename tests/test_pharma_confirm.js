'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

// 1. No native confirm() call remains anywhere in the site JS. Native
// confirm can be auto-cancelled by the browser without showing, silently
// aborting deletes/restores. (prompt() in chat is a different feature.)
const jsDir = path.join(root, 'js');
for (const file of fs.readdirSync(jsDir).filter((f) => f.endsWith('.js'))) {
  const src = fs.readFileSync(path.join(jsDir, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  const native = src.match(/(^|[^A-Za-z0-9_$.])confirm\s*\(/g) || [];
  const windowNative = src.match(/window\.confirm\s*\(/g) || [];
  assert.strictEqual(native.length + windowNative.length, 0,
    `${file} must not call native confirm()`);
}

// 2. Every former native-confirm site now goes through pharmaConfirm.
const sites = {
  'js/activities-init.js': 1, // delete Location Request
  'js/leaves.js': 1, // delete Leave Request
  'js/distributors-sales.js': 5, // override, unlink area, unlink product, batch, replace sheet
  'js/profile.js': 2, // restore backup x2
  'js/sales-report.js': 2, // replace sheet, delete Target
  'js/visits-export.js': 2, // export scope, delete Visit
  'js/visits-core.js': 1, // pin clinic location
  'js/quizzes.js': 1, // clear score / delete quiz via confirmClearScores
};
for (const [file, count] of Object.entries(sites)) {
  const hits = (read(file).match(/window\.pharmaConfirm\(/g) || []).length;
  assert.strictEqual(hits, count, `${file} pharmaConfirm call sites`);
}

// 3. Helper behaviour with a minimal DOM stub.
function makeEl(tag) {
  return {
    tagName: String(tag).toUpperCase(),
    children: [],
    style: {},
    className: '',
    textContent: '',
    type: '',
    _listeners: {},
    setAttribute() {},
    appendChild(child) { this.children.push(child); return child; },
    addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); },
    removeEventListener() {},
    remove() { this.removed = true; },
    focus() { this.focused = true; },
    click() { (this._listeners.click || []).forEach((fn) => fn({ target: this })); },
  };
}
const keyHandlers = [];
const sandbox = {
  console,
  Promise,
  document: {
    body: makeEl('body'),
    createElement: makeEl,
    addEventListener(type, fn) { if (type === 'keydown') keyHandlers.push(fn); },
    removeEventListener(type, fn) {
      const i = keyHandlers.indexOf(fn);
      if (i >= 0) keyHandlers.splice(i, 1);
    },
  },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(read('js/core-helpers.js'), sandbox);
assert.strictEqual(typeof sandbox.pharmaConfirm, 'function', 'pharmaConfirm defined');

function lastOverlay() {
  return sandbox.document.body.children[sandbox.document.body.children.length - 1];
}
function buttons(overlay) {
  const card = overlay.children[0];
  const footer = card.children[2];
  return { cancel: footer.children[0], confirm: footer.children[1], card };
}

(async () => {
  // Confirm resolves true, labels/message are text (no HTML injection).
  let p = sandbox.pharmaConfirm('Delete <b>this</b>?', { title: 'Delete?', confirmText: 'Delete', cancelText: 'Keep' });
  let overlay = lastOverlay();
  let { cancel, confirm, card } = buttons(overlay);
  assert.strictEqual(card.children[0].textContent, 'Delete?');
  assert.strictEqual(card.children[1].textContent, 'Delete <b>this</b>?');
  assert.strictEqual(confirm.textContent, 'Delete');
  assert.strictEqual(cancel.textContent, 'Keep');
  confirm.click();
  assert.strictEqual(await p, true, 'confirm resolves true');
  assert.ok(overlay.removed, 'overlay removed after confirm');

  // Cancel resolves false.
  p = sandbox.pharmaConfirm('Sure?');
  ({ cancel } = buttons(lastOverlay()));
  cancel.click();
  assert.strictEqual(await p, false, 'cancel resolves false');

  // Escape resolves false.
  p = sandbox.pharmaConfirm('Sure?');
  keyHandlers.slice().forEach((fn) => fn({ key: 'Escape', preventDefault() {} }));
  assert.strictEqual(await p, false, 'Escape resolves false');

  // Overlay click resolves false; card click does not.
  p = sandbox.pharmaConfirm('Sure?');
  overlay = lastOverlay();
  (overlay._listeners.click || []).forEach((fn) => fn({ target: overlay.children[0] }));
  let settled = false;
  p.then(() => { settled = true; });
  await Promise.resolve();
  assert.strictEqual(settled, false, 'card click does not dismiss');
  (overlay._listeners.click || []).forEach((fn) => fn({ target: overlay }));
  assert.strictEqual(await p, false, 'overlay click resolves false');

  // Queue: second confirm only renders after the first settles.
  const before = sandbox.document.body.children.length;
  const p1 = sandbox.pharmaConfirm('First?');
  const p2 = sandbox.pharmaConfirm('Second?');
  await Promise.resolve();
  assert.strictEqual(sandbox.document.body.children.length, before + 1, 'second confirm queued');
  buttons(lastOverlay()).confirm.click();
  assert.strictEqual(await p1, true);
  await Promise.resolve();
  assert.strictEqual(sandbox.document.body.children.length, before + 2, 'second confirm rendered after first');
  buttons(lastOverlay()).cancel.click();
  assert.strictEqual(await p2, false);

  console.log('PASS pharmaConfirm shared modal');
})().catch((e) => { console.error(e); process.exit(1); });
