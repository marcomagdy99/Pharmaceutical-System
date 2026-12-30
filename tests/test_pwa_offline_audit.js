'use strict';
const assert=require('assert'),fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'..');
const sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
const precache=new Set([...sw.matchAll(/'\.\/([^']+)'/g)].map(m=>m[1]));
// Core pages precached; heavy pages runtime-cached on first online visit
// (Marco, 2026-12-30). Their assets must not tax every update.
const corePages=new Set(['index.html','login.html','visits.html','calendar.html','leaves.html','activities.html','chat.html','login.html']);
const lazy=new Set(['js/xlsx.full.min.js','js/shared-report.js']);
for(const f of fs.readdirSync(root).filter(x=>x.endsWith('.html')&&!x.includes('test-suite'))){
  const html=fs.readFileSync(path.join(root,f),'utf8');
  assert.ok(html.includes('rel="manifest"'),f+' manifest link');
  assert.ok(html.includes('name="theme-color"'),f+' theme-color');
  if(corePages.has(f)) for(const m of html.matchAll(/(?:src|href)="((?:js|css)\/[^"?]+\.(?:js|css))(?:\?v=[^"]*)?"/g)){
    assert.ok(precache.has(m[1])||lazy.has(m[1]),`${f} references ${m[1]} which is not precached`);
  }
}
for(const a of precache) assert.ok(fs.existsSync(path.join(root,a)),'precache exists '+a);
assert.ok(sw.includes("key.startsWith('pharmacare-')"),'activate only deletes own caches');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));
for(const icon of manifest.icons){
  const buf=fs.readFileSync(path.join(root,icon.src));
  assert.strictEqual(buf.slice(1,4).toString(),'PNG',icon.src+' is a real PNG');
  const w=buf.readUInt32BE(16),h=buf.readUInt32BE(20);
  assert.strictEqual(`${w}x${h}`,icon.sizes,icon.src+' size matches manifest');
}
const shell=fs.readFileSync(path.join(root,'js/core-shell.js'),'utf8');
assert.ok(shell.includes('hadController'),'first install does not reload');
assert.ok(shell.includes('pharmaUpdateBanner'),'update banner, no silent reload');
assert.ok(!shell.includes('refreshing = true'),'no silent reload path');
const persist=fs.readFileSync(path.join(root,'js/core-persistence.js'),'utf8');
assert.ok(persist.includes('pharma_master_dirty'),'dirty marker persisted');
assert.ok(persist.includes('clearPrefix'),'IDB prefix clear exists');
const sync=fs.readFileSync(path.join(root,'js/firebase-sync.js'),'utf8');
assert.ok(sync.includes('persistedMasterDirty'),'sync restores dirty marker');
assert.ok(sync.indexOf('await pushLocalToCloud(true)')<sync.indexOf('const salesSyncMode'),'push before pull');
const store=fs.readFileSync(path.join(root,'js/store.js'),'utf8');
assert.ok(store.includes('pendingEdit'),'visit edits queue');
assert.ok(store.includes('pharma_visit_delete_queue'),'visit deletes queue');
const chat=fs.readFileSync(path.join(root,'js/chat-service.js'),'utf8');
assert.ok(chat.includes('status: "pending"'),'chat pending before post');
const auth=fs.readFileSync(path.join(root,'js/auth-service.js'),'utf8');
assert.ok(auth.includes('purgeScopedData'),'scoped purge');
assert.ok(auth.includes('Unsynced changes'),'logout warns on unsynced work');
assert.ok(auth.includes('pageshow'),'bfcache auth recheck');
console.log('PASS pwa offline audit');
