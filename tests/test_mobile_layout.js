'use strict';
const assert=require('assert'),fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'..');const read=f=>fs.readFileSync(path.join(root,f),'utf8');
// Activities: tabs single scroll row, Log Activity full width
assert.ok(/\.requests-nav-tabs\s*\{[^}]*flex-wrap:\s*nowrap/.test(read('css/activities.css')),'tabs nowrap scroll');
assert.ok(read('css/activities.css').includes('.period-footer-bar .log-btn { width: 100%'),'log btn full width');
// FAB clearance + smaller
assert.ok(read('css/style.css').includes('padding-bottom: 92px'),'content clears FAB');
assert.ok(read('css/chat.css').includes('.pharma-chat-floating-btn { width: 46px'),'FAB 46px');
// Topbar fits 360: cloud pill hidden, brand shrinks
assert.ok(read('css/style.css').includes('.cloud-sync-status-wrap{display:none}'),'cloud pill hidden mobile');
// No inline padding defeating mobile shell
for(const f of ['areas.html','distributors.html','products.html','quizzes.html'])
  assert.ok(!/style="padding: ?1\.5rem/.test(read(f)),f+' no inline padding');
// Dark unreadable boxes fixed
assert.ok(!read('css/profile.css').includes('background: var(--text-primary);\n  border-color: var(--text-secondary)'),'go-live dark readable');
assert.ok(!read('css/areas.css').includes('background-color:var(--text-primary)'),'areas dark readable');
// Overflow grids
assert.ok(read('css/dashboard.css').includes('minmax(min(320px,100%),1fr)'),'trend grid fits');
assert.ok(read('css/reports.css').includes('.import-result-table-wrapper{overflow-x:auto'),'import table scrolls');
console.log('mobile layout ok');
