'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');

console.log('=== Perf batch 2: lazy libs + FA subset + table caps ===');

// Heavy libs are not eager script tags anymore.
for (const [page, lib] of [
  ['distributors.html', 'xlsx.full.min.js'],
  ['distributors.html', 'egypt-bricks-data.js'],
  ['areas.html', 'egypt-bricks-data.js'],
  ['products.html', 'egypt-bricks-data.js'],
  ['users.html', 'egypt-bricks-data.js'],
  ['index.html', 'chart.umd.min.js'],
  ['reports.html', 'chart.umd.min.js'],
]) {
  assert.ok(!read(page).includes(`src="js/${lib}`) && !read(page).includes(`src="js/${lib}?`),
    `${page} must not eagerly load ${lib}`);
}
// Lazy loader present where needed, chart out of precache.
for (const page of ['distributors.html', 'areas.html', 'index.html', 'reports.html']) {
  assert.ok(read(page).includes('js/lazy-libs.js'), `${page} must load lazy-libs.js`);
}
assert.ok(!read('sw.js').includes("'./js/chart.umd.min.js'"), 'chart must not be precached');
assert.ok(read('sw.js').includes("'./js/lazy-libs.js'"), 'lazy-libs must be precached');

// Callers actually await the lazy loader.
assert.ok(read('js/distributors-sales.js').includes('await window.PharmLazy.loadXLSX()'));
assert.ok(read('js/areas.js').includes('window.PharmLazy.loadBricks()'));
assert.ok(read('js/interactive-charts.js').includes('window.PharmLazy.loadChart()'));

// FontAwesome subset: small, but every icon used in html/js keeps its rule.
const fa = read('css/fontawesome.min.css');
assert.ok(fa.length < 30000, `FA subset should be <30KB, got ${fa.length}`);
const used = new Set();
for (const dir of ['.', 'js']) {
  for (const f of fs.readdirSync(path.resolve(__dirname, '..', dir))) {
    if (!/\.(html|js)$/.test(f) || /xlsx|chart|bootstrap/.test(f)) continue;
    const src = read(path.join(dir, f));
    for (const m of src.matchAll(/fa-[a-z0-9-]+/g)) used.add(m[0]);
  }
}
for (const icon of used) {
  if (icon.startsWith('fa-brands-') || icon.startsWith('fa-regular-') || icon.startsWith('fa-solid-')) continue;
  // Only assert for icons that are glyphs (have a :before rule somewhere in subset or are utilities)
  if (['fa-spin', 'fa-2x', 'fa-chevron-'].includes(icon)) continue;
  assert.ok(fa.includes(`.${icon}:before`) || fa.includes(`.${icon}::before`),
    `icon ${icon} used in code but missing from FA subset`);
}

// Table caps: users + visits render first 100 with show-more.
assert.ok(read('js/users-render.js').includes('usersShowMoreBtn'));
assert.ok(read('js/users-render.js').includes('filtered.slice(0, limit)'));
assert.ok(read('js/visits.js').includes('visitsShowMoreBtn'));
assert.ok(read('js/visits.js').includes('renderLimitMedical') && read('js/visits.js').includes('renderLimitPharmacy')); // 100 per scope tab

// Bootstrap genuinely used on all 7 pages: it stays.
for (const page of ['areas.html', 'distributors.html', 'leaves.html', 'plans-review.html', 'products.html', 'quizzes.html', 'users.html']) {
  assert.ok(read(page).includes('bootstrap.min.css'), `${page} keeps bootstrap (verified in use)`);
}
console.log('perf batch 2 checks passed');
