/**
 * Two findings from the second review, both about a number the screen shows.
 *
 * 8. Coverage expectation is scaled to the range, so it can be a fraction. The
 *    percentage was Math.round(actual / expected * 100) with no ceiling: ten visits
 *    against an expectation of 0.44 read 2250%, and the CSV's expected-visits total
 *    printed 26.666666666666668.
 * 9. The achievements report counted the sales rows it could not place and only wrote
 *    them to the console, so the total on screen gave no hint that some rows were not
 *    in it.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const repoRoot = path.resolve(__dirname, '..');

function extract(src, startMarker, endMarker) {
  const start = src.indexOf(startMarker);
  assert.ok(start >= 0, `${startMarker} not found`);
  const end = src.indexOf(endMarker, start);
  assert.ok(end > start, `${endMarker} not found after ${startMarker}`);
  return src.slice(start, end);
}

const coverageSrc = fs.readFileSync(path.join(repoRoot, 'js/coverage-report.js'), 'utf8');
const helpers = extract(coverageSrc, 'function _covCoveragePct(', 'function _covCsvCell(');
const sandbox = { console: { log() {}, warn() {} }, Math, Number };
vm.runInNewContext(helpers, sandbox);

(async () => {
  // 1. The percentage is a whole number between 0 and 100.
  {
    const pct = sandbox._covCoveragePct;
    assert.strictEqual(pct(10, 0.44), 100, 'ten visits against a fractional expectation does not read 2250%');
    assert.strictEqual(pct(3, 4), 75);
    assert.strictEqual(pct(4, 4), 100);
    assert.strictEqual(pct(0, 4), 0);
    assert.strictEqual(pct(5, 0), 0, 'no expectation, no percentage');
    assert.strictEqual(pct(undefined, 4), 0);
    assert.ok(pct(1, 3) <= 100 && Number.isInteger(pct(1, 3)), 'still a whole number');
  }
  console.log('ok 1 - coverage is a whole percentage capped at 100');

  // 2. A fractional expectation is shown at two decimals.
  {
    const round2 = sandbox._covRound2;
    assert.strictEqual(round2(26.666666666666668), 26.67);
    assert.strictEqual(round2(0.4444), 0.44);
    assert.strictEqual(round2(8), 8);
    assert.strictEqual(round2(undefined), 0);
  }
  console.log('ok 2 - a fractional expectation is rounded for display and export');

  // 3. Both call sites use them.
  {
    assert.ok(/_covCoveragePct\(totalVisitsExecuted, totalTargetFreq\)/.test(coverageSrc), 'the KPI uses the helper');
    assert.ok(/_covCoveragePct\(totalExecuted, totalTarget\)/.test(coverageSrc), 'the CSV total uses the helper');
    assert.ok(/totalTargetFreqShown/.test(coverageSrc), 'the KPI target card shows the rounded total');
    assert.ok(/totalTargetShown/.test(coverageSrc), 'the CSV total row shows the rounded total');
    assert.ok(!/Math\.round\(\(totalVisitsExecuted \/ totalTargetFreq\) \* 100\)/.test(coverageSrc), 'the uncapped formula is gone');
  }
  console.log('ok 3 - the KPI and the CSV both use them');

  // 4. The achievements note says how many rows could not be placed.
  {
    const achSrc = fs.readFileSync(path.join(repoRoot, 'js/achievements-report.js'), 'utf8');
    const noteFn = extract(achSrc, 'function renderAchUnassignedNote() {', 'window.renderAchUnassignedNote = renderAchUnassignedNote;');
    const el = { style: { display: 'none' }, textContent: '' };
    const sandbox2 = {
      console: { log() {}, warn() {} },
      Number,
      window: { __achUnassignedSales: { rows: 7, value: 12345 } },
      document: { getElementById: (id) => (id === 'achUnassignedNote' ? el : null) }
    };
    sandbox2.window.window = sandbox2.window;
    vm.runInNewContext(noteFn + '\nrenderAchUnassignedNote();', sandbox2);
    assert.strictEqual(el.style.display, 'block', 'the note is shown');
    assert.ok(/7 sales row\(s\)/.test(el.textContent), el.textContent);
    assert.ok(/12,345/.test(el.textContent), el.textContent);

    // Nothing unplaced: no note.
    el.style.display = 'block';
    el.textContent = 'stale';
    sandbox2.window.__achUnassignedSales = { rows: 0, value: 0 };
    vm.runInNewContext(noteFn + '\nrenderAchUnassignedNote();', sandbox2);
    assert.strictEqual(el.style.display, 'none');
    assert.strictEqual(el.textContent, '');

    // The report draws the note, and the page has somewhere to put it.
    assert.ok(/renderAchUnassignedNote\(\);/.test(achSrc), 'the report renders the note');
    const html = fs.readFileSync(path.join(repoRoot, 'reports.html'), 'utf8');
    assert.ok(/id="achUnassignedNote"/.test(html), 'reports.html has the element');
  }
  console.log('ok 4 - the unplaced sales rows are shown on screen');

  console.log('\nAll coverage and achievements number tests passed.');
})().catch((err) => {
  console.error('FAIL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
