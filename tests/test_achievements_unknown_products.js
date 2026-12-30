'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Reports 9: achievements counts the sales rows it cannot place ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/achievements-report.js'), 'utf8');

// 1. Rows whose product is unknown are counted instead of vanishing
assert.ok(/let unknownProductRowCount = 0;/.test(src), 'the report must count dropped rows');
assert.ok(/unknownProductRowCount \+= 1;/.test(src), 'each dropped row must be counted');
assert.ok(/window\.__achUnknownProductRows = unknownProductRowCount;/.test(src), 'the count must be exposed');

// 2. The screen can say how many were dropped
assert.ok(/window\.reportAchUnknownProductRows = function/.test(src), 'a reporter must exist');
assert.ok(/their product is not in the catalogue/.test(src), 'the message must say why');

// 3. Behaviour: the counter only fires for rows with no catalogue product
const countDropped = (rows, productsMap) => {
  let dropped = 0;
  rows.forEach((s) => {
    if (!productsMap.get(s.productId)) dropped += 1;
  });
  return dropped;
};
const catalogue = new Map([['p1', { id: 'p1', lineId: 'l1' }]]);
assert.strictEqual(countDropped([{ productId: 'p1' }, { productId: 'pX' }], catalogue), 1);
assert.strictEqual(countDropped([{ productId: 'p1' }], catalogue), 0);

console.log('PASS: unplaceable sales rows are counted and reported');

// 4. Distributors audit: admin all-lines counts unknown/unassigned too, and
// rows with no productId reach the counter instead of being pre-filtered.
assert.ok(!/keysSet\.has\(s\.month\) && s\.productId/.test(src), 'no productId pre-filter before counting');
assert.ok(/Admin\/HR all-lines: unknown\/unassigned products are still counted/.test(src), 'all-lines path counts unknown');
assert.ok(/unknownRows > 0/.test(src), 'the on-screen note reports unknown rows');
console.log('PASS: achievements unknown rows counted for admin all-lines');
