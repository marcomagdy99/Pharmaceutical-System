/**
 * The visits completion event must reach the screens, not just reassign a variable.
 *
 * store.refresh() dispatches pharma:store:changed with entity "visits" when the server
 * set lands. visits.js heard it and only refreshed its own array; no report listened at
 * all, so a report left open kept showing the rows it drew before the data arrived.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const repoRoot = path.resolve(__dirname, '..');

// A tiny document that records listeners and lets a test fire the event.
function makeDocument(visibleIds) {
  const listeners = {};
  return {
    listeners,
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener() {},
    getElementById(id) {
      if (!visibleIds.includes(id)) return null;
      return { style: { display: 'block' }, innerHTML: '', replaceChildren() {}, appendChild() {} };
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, appendChild() {}, addEventListener() {}, setAttribute() {}, replaceChildren() {} }),
    body: { appendChild() {}, classList: { add() {}, remove() {}, toggle() {} } },
    head: { appendChild() {} },
    dispatchEvent() {},
    documentElement: { dir: 'ltr', lang: 'en', setAttribute() {}, getAttribute() { return null; } },
    fire(type, detail) {
      (listeners[type] || []).forEach((fn) => fn({ type, detail }));
    }
  };
}

function loadAppHelper(documentStub) {
  const src = fs.readFileSync(path.join(repoRoot, 'js/core-time.js'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'js/core-default-data.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-persistence.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-helpers.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-engines.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-nav.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/core-shell.js'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'js/app.js'), 'utf8');
  const start = src.indexOf('window.onVisitsStoreChanged = function onVisitsStoreChanged(handler) {');
  assert.ok(start > 0, 'the helper exists in app.js');
  const end = src.indexOf('};', src.indexOf('});', start)) + 2;
  const sandbox = { console: { log() {}, warn() {}, error() {} }, document: documentStub, window: {} };
  sandbox.window = sandbox;
  vm.runInNewContext(src.slice(start, end), sandbox);
  return sandbox.onVisitsStoreChanged;
}

(async () => {
  // 1. The helper only answers the visits event.
  {
    const doc = makeDocument([]);
    const onVisitsStoreChanged = loadAppHelper(doc);
    let calls = 0;
    onVisitsStoreChanged(() => { calls++; });
    doc.fire('pharma:store:changed', { entity: 'doctors', action: 'update' });
    assert.strictEqual(calls, 0, 'other entities are ignored');
    doc.fire('pharma:store:changed', { entity: 'visits', action: 'refresh' });
    assert.strictEqual(calls, 1, 'a visits change runs the handler');
  }
  console.log('ok 1 - the shared helper answers only the visits event');

  // 2. Each report that draws visits registers a listener that re-renders when its
  //    results panel is on screen.
  {
    const reports = [
      { file: 'js/coverage-report.js', container: 'coverageResultsContainer', entry: 'renderCoverageReportView' },
      { file: 'js/sops-report.js', container: 'sopsResultsContainer', entry: 'window.renderSopsReport' },
      { file: 'js/missing-days-report.js', container: 'missingDaysResultsContainer', entry: 'window.renderMissingDaysReport' },
      { file: 'js/gps-tracing-report.js', container: 'gpsTracingResultsContainer', entry: 'window.renderGpsTracingReport' }
    ];
    for (const report of reports) {
      const doc = makeDocument([report.container]);
      const sandbox = {
        console: { log() {}, warn() {}, error() {}, info() {} },
        document: doc,
        navigator: { onLine: true, language: 'en' },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        setTimeout: (fn) => { if (typeof fn === 'function') fn(); return 0; },
        clearTimeout() {},
        setInterval: () => 0,
        clearInterval() {},
        URL,
        URLSearchParams,
        Date,
        JSON,
        Promise,
        Math,
        CustomEvent: function () {},
        MASTER_DATA: { visits: [], users: [] }
      };
      sandbox.window = sandbox;
      sandbox.renderCoverageReportView = function () { sandbox.__rendered = (sandbox.__rendered || 0) + 1; };
      sandbox.renderSopsReport = function () { sandbox.__rendered = (sandbox.__rendered || 0) + 1; };
      sandbox.renderMissingDaysReport = function () { sandbox.__rendered = (sandbox.__rendered || 0) + 1; };
      sandbox.renderGpsTracingReport = function () { sandbox.__rendered = (sandbox.__rendered || 0) + 1; };
      // The shared helper, as app.js defines it.
      sandbox.onVisitsStoreChanged = loadAppHelper(doc);

      const src = fs.readFileSync(path.join(repoRoot, report.file), 'utf8');
      const start = src.lastIndexOf('// A finished visits refresh repaints this report too');
      assert.ok(start > 0, `${report.file} registers a listener`);
      const end = src.indexOf('// end visits listener', start);
      assert.ok(end > start, `${report.file} marks the end of the block`);
      vm.runInNewContext(src.slice(start, end), sandbox, { filename: report.file });

      doc.fire('pharma:store:changed', { entity: 'visits', action: 'refresh' });
      assert.strictEqual(sandbox.__rendered, 1, `${report.file} re-renders when the visits set lands`);
    }
  }
  console.log('ok 2 - each visits report re-renders on the event');

  // 3. A report whose panel is closed does not re-render (no wasted work, no surprise).
  {
    const doc = makeDocument([]);
    const sandbox = { console: { log() {}, warn() {} }, document: doc, window: {} };
    sandbox.window = sandbox;
    sandbox.renderCoverageReportView = function () { sandbox.__rendered = (sandbox.__rendered || 0) + 1; };
    sandbox.onVisitsStoreChanged = loadAppHelper(doc);
    const src = fs.readFileSync(path.join(repoRoot, 'js/coverage-report.js'), 'utf8');
    const start = src.lastIndexOf('// A finished visits refresh repaints this report too');
    vm.runInNewContext(src.slice(start, src.indexOf('// end visits listener', start)), sandbox);
    doc.fire('pharma:store:changed', { entity: 'visits', action: 'refresh' });
    assert.strictEqual(sandbox.__rendered, undefined, 'a closed report stays closed');
  }
  console.log('ok 3 - a closed report does not re-render');

  // 4. The visits page repaints its timeline when the set arrives.
  {
    const src = fs.readFileSync(path.join(repoRoot, 'js/visits-core.js'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'js/visits-data.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/visits-export.js'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'js/visits.js'), 'utf8');
    const start = src.indexOf('document.addEventListener("pharma:store:changed"');
    const block = src.slice(start, src.indexOf('});', src.indexOf('});', start)) + 3);
    assert.ok(/hasLoadedTimelineOnce/.test(block), 'the visits page re-renders once the timeline is loaded');
    assert.ok(/renderVisitsTimeline\(true\)/.test(block), 'it repaints the timeline');
  }
  console.log('ok 4 - the visits page repaints its timeline on the event');

  console.log('\nAll visits event listener tests passed.');
})().catch((err) => {
  console.error('FAIL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
