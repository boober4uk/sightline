const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
test('legacy migration, lazy restoration, isolated persistence, empty lists and opt-out', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sightline-tabs-'));
  const file = path.join(dir,'session-tabs.json');
  fs.writeFileSync(file, JSON.stringify({ enabled: true, tabs: [{url:'https://old.example'}], active: 0 }));
  const orig = Module._load;
  Module._load = function(id, ...args) { return id === 'electron' ? {app:{getPath:()=>dir,on(){}}} : orig.call(this,id,...args); };
  let service; try { service = require('../tab-session'); } finally { Module._load = orig; }
  const tabs = {'0':[], '1':[]}, active = {}, opened = new Set(['0']); let serial=0;
  const newTab = (url,id) => { const t={url,id:++serial,profileId:id}; tabs[id].push(t); return t; };
  service.init({getProfileIds:()=>['0','1'],isOpened:id=>opened.has(id),getTabs:id=>tabs[id],getActiveId:id=>active[id],newTab,
    switchTab:id=>{const t=Object.values(tabs).flat().find(t=>t.id===id);active[t.profileId]=id;},refresh(){},skip:t=>t.url.includes('private.example')});
  assert.equal(service.restore('0'),true); assert.equal(tabs['0'][0].url,'https://old.example');
  assert.equal(service.restore('1'),false);
  opened.add('1'); newTab('https://work.example','1'); active['1']=newTab('https://work2.example','1').id;
  newTab('https://private.example','1'); service.save();
  let data=JSON.parse(fs.readFileSync(file));
  assert.deepEqual(data.profiles['0'].tabs.map(t=>t.url),['https://old.example']);
  assert.deepEqual(data.profiles['1'].tabs.map(t=>t.url),['https://work.example','https://work2.example']);
  assert.equal(data.profiles['1'].active,1);
  opened.delete('1'); tabs['1']=[]; tabs['0']=[]; service.save();
  data=JSON.parse(fs.readFileSync(file)); assert.equal(data.profiles['1'].tabs.length,2); assert.equal(data.profiles['0'].tabs.length,0);
  assert.equal(service.restore('1'),true); assert.equal(tabs['1'].find(t=>t.id===active['1']).url,'https://work2.example');
  service.setEnabled(false); assert.equal(service.restore('1'),false); assert.deepEqual(JSON.parse(fs.readFileSync(file)).profiles,{});
  fs.rmSync(dir,{recursive:true,force:true});
});
