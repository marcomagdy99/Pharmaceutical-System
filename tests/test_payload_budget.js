'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('=== Fix 13: Master Payload Budget & Non-Silent Save Failure Tests ===');

const appSrc = fs.readFileSync(path.resolve(__dirname, '../js/core-time.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-default-data.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-persistence.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-helpers.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-engines.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-nav.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-shell.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/app.js'), 'utf8');

const bodyChildren = [];
const elementsById = {};
function makeDomNode(tag) {
  return {
    tagName: String(tag || 'div').toUpperCase(),
    id: '',
    type: '',
    textContent: '',
    innerHTML: '',
    style: {},
    children: [],
    parentNode: null,
    onclick: null,
    setAttribute(k, v) { this[k] = v; },
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      if (child.id) elementsById[child.id] = child;
      return child;
    },
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx !== -1) this.children.splice(idx, 1);
      if (child.id && elementsById[child.id] === child) delete elementsById[child.id];
      child.parentNode = null;
      return child;
    }
  };
}
const bodyNode = makeDomNode('body');
bodyNode.children = bodyChildren;

let quotaMustThrow = false;
const storageMap = {};

const sandbox = {
  console: { log() {}, warn() {}, error() {}, info() {} },
  Date,
  Math,
  JSON,
  Set,
  Map,
  Array,
  Object,
  String,
  Number,
  Boolean,
  RegExp,
  Error,
  Promise,
  isNaN,
  isFinite,
  parseFloat,
  parseInt,
  setTimeout: () => 0,
  clearTimeout: () => {},
  setInterval: () => 0,
  clearInterval: () => {},
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent() {},
  location: { pathname: '/index.html', href: 'http://localhost/index.html', origin: 'http://localhost' },
  navigator: { onLine: true },
  localStorage: {
    getItem(k) { return Object.prototype.hasOwnProperty.call(storageMap, k) ? storageMap[k] : null; },
    setItem(k, v) {
      if (quotaMustThrow) throw new Error('QuotaExceededError');
      storageMap[k] = String(v);
    },
    removeItem(k) { delete storageMap[k]; }
  },
  sessionStorage: {
    getItem() { return null; },
    setItem() {},
    removeItem() {}
  },
  document: {
    readyState: 'loading',
    documentElement: { lang: 'en', setAttribute() {}, getAttribute() { return 'light'; } },
    body: bodyNode,
    getElementById(id) { return elementsById[id] || null; },
    createElement(tag) { return makeDomNode(tag); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    dispatchEvent() {}
  },
  CustomEvent: function (name, opts) { this.type = name; this.detail = opts && opts.detail; }
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(appSrc, sandbox);

// 1. Payload under 3.5 MB passes
const smallPayload = { users: [{ id: 'u1', name: 'Rep' }], expenses: [] };
const serialized = sandbox.assertPayloadBudget(smallPayload);
assert.strictEqual(typeof serialized, 'string');
assert.ok(serialized.length < sandbox.MAX_MASTER_PAYLOAD_BYTES);

// 2. Payload over 3.5 MB throws with the byte/char size in the error message
const hugePayload = { users: [], expenses: [{ id: 'e_big', notes: 'X'.repeat(3700000) }] };
const expectedSize = JSON.stringify(hugePayload).length;
assert.throws(
  () => sandbox.assertPayloadBudget(hugePayload),
  (err) => err instanceof sandbox.Error && err.message.includes(String(expectedSize)),
  'Oversized payload must throw naming its exact size'
);

// 3. saveDataToStorage surfaces failure via window.__saveFailed + banner, does not swallow error, and clears on retry
sandbox.MASTER_DATA = { users: [{ id: 'u1' }], expenses: [] };
quotaMustThrow = true;
assert.throws(() => sandbox.saveDataToStorage(), /QuotaExceededError/);
assert.ok(sandbox.__saveFailed && sandbox.__saveFailed.message.includes('QuotaExceededError'), '__saveFailed must be populated');
assert.ok(elementsById.pharmaSaveFailureBanner, 'Persistent save failure banner must be rendered');

// Free quota and save again -> banner cleared and __saveFailed reset
quotaMustThrow = false;
sandbox.saveDataToStorage();
assert.strictEqual(sandbox.__saveFailed, null, '__saveFailed cleared on successful save');
assert.strictEqual(elementsById.pharmaSaveFailureBanner, undefined, 'Banner removed on successful save');

console.log('test_payload_budget.js PASSED');
