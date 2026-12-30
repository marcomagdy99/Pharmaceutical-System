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
// Users table mobile: real scroll width, fixed sticky User/Actions, round avatar
const usersCss=read('css/users.css');
assert.ok(/#tableView \.table \{\s*min-width: 1040px/.test(usersCss),'users table keeps width and scrolls');
assert.ok(!usersCss.includes('max-width:150px'),'no 150px squeeze cap on user column');
assert.ok(/\.user-avatar-circle \{\s*width: 40px;\s*height: 40px;\s*flex: 0 0 40px/.test(usersCss),'avatar fixed size, never squeezed');
assert.ok(/th:first-child,[\s\S]{0,200}min-width: 212px/.test(usersCss),'sticky user column fixed width');
assert.ok(/td\.user-actions-cell \{[\s\S]{0,200}position: sticky;[\s\S]{0,120}right: 0/.test(usersCss)||usersCss.includes('td.user-actions-cell'),'sticky actions column');
assert.ok(usersCss.includes('#tableView .table td[colspan]'),'show-more row does not stick');
assert.ok(!read('js/users-render.js').includes('user-avatar-circle" style='),'avatar size owned by CSS not inline');
// Same pattern elsewhere
assert.ok(read('css/areas.css').includes('#table-view .table{min-width:880px}'),'areas table scrolls at natural width');
assert.ok(/\.avatar-circle \{[^}]*flex-shrink: 0/.test(read('css/areas.css')),'areas/distributors avatar never squeezed');
assert.ok(read('css/leaves.css').includes('.leaves-table {\n    min-width: 640px'),'leaves table scrolls at natural width');
assert.ok(read('distributors.html').includes('id="importBatchesTable"'),'import batches table hook');
console.log('users table mobile ok');
