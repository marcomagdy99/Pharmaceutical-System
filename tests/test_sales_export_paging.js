'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Reports 1: the sales export pages through every row ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/sales-report.js'), 'utf8');
const match = src.match(/async function fetchAllPharmSalesPages\(fetchPage\) \{[\s\S]*?\n\}/);
assert.ok(match, 'fetchAllPharmSalesPages must exist');
const fetchAllPharmSalesPages = new Function(`${match[0]}\nreturn fetchAllPharmSalesPages;`)();

// 1. The export no longer asks for 50,000 rows in one request
assert.ok(!/pageSize: 50000/.test(src), 'the 50,000-row request must be gone');
assert.ok(/pageSize: 250/.test(src), 'it must ask for the size the server allows');

(async () => {
  // 2. Two full pages and a short one are all collected
  const pages = [
    { rows: new Array(250).fill({ id: 'a' }), totalRows: 501 },
    { rows: new Array(250).fill({ id: 'b' }), totalRows: 501 },
    { rows: [{ id: 'c' }], totalRows: 501 }
  ];
  const seen = [];
  const result = await fetchAllPharmSalesPages(async (page) => {
    seen.push(page);
    return pages[page - 1] || { rows: [], totalRows: 501 };
  });
  assert.strictEqual(result.rows.length, 501, 'every row must be in the export');
  assert.strictEqual(result.truncated, false);
  assert.deepStrictEqual(seen, [1, 2, 3], 'pages are requested in order until a short one');

  // 3. A short page that is not the end is reported as truncated, not silently kept
  const cut = await fetchAllPharmSalesPages(async (page) => (
    page === 1 ? { rows: new Array(250).fill({ id: 'a' }), totalRows: 900 } : { rows: [], totalRows: 900 }
  ));
  assert.strictEqual(cut.rows.length, 250);
  assert.strictEqual(cut.truncated, true, 'a short export must say so');
  assert.strictEqual(cut.total, 900);

  console.log('PASS: the export pages to the end and reports a short file');
})().catch((err) => { console.error(err); process.exit(1); });
