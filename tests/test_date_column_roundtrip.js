/**
 * A visit date has to come back as the same calendar day whatever the server timezone.
 *
 * pg turns a DATE column into a JS Date at local midnight; JSON then serialises that
 * as the previous day east of UTC. A 2026-12-22 visit read back as 2026-12-21 under
 * TZ=Africa/Cairo. The connection now hands back the text Postgres sent.
 */
const assert = require('assert');
const path = require('path');

process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://nobody@127.0.0.1:1/none';
const { types } = require(require.resolve('pg', { paths: [path.resolve(__dirname, '../backend')] }));

require(path.resolve(__dirname, '../backend/src/config/db'));

const parseDate = types.getTypeParser(1082);
assert.strictEqual(typeof parseDate, 'function', 'the DATE parser is registered');
assert.strictEqual(parseDate('2026-12-22'), '2026-12-22', 'a DATE comes back as the day it is, not a Date object');
assert.strictEqual(parseDate('2026-02-28'), '2026-02-28');
assert.strictEqual(parseDate(null), null, 'a null date stays null');

// The same day, whatever the process timezone is.
const originalTz = process.env.TZ;
for (const tz of ['UTC', 'Africa/Cairo', 'America/Los_Angeles', 'Asia/Tokyo']) {
  process.env.TZ = tz;
  assert.strictEqual(parseDate('2026-12-22'), '2026-12-22', `TZ=${tz} must not shift the day`);
}
process.env.TZ = originalTz;

// A JSON round trip keeps the day too, which is what the API actually sends.
const body = JSON.stringify({ visit_date: parseDate('2026-12-22') });
assert.ok(/"visit_date":"2026-12-22"/.test(body), body);

console.log('PASS: a DATE column round-trips as the same calendar day in every timezone');
