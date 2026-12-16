const {app,session,ipcMain,BrowserWindow}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'sightline-ext-smoke-'));app.setPath('userData',temp);
const ext=require('../extensions'),store=require('../store');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(fn,timeout=6000){const t=Date.now();while(Date.now()-t<timeout){if(await fn())return;await sleep(100)}throw new Error('Condition timed out')}
app.whenReady().then(async()=>{
  const a=session.fromPartition('persist:sightline-test-A'),b=session.fromPartition('persist:sightline-test-B');
  store.get().proxy.mode='direct';await a.setProxy({mode:'direct'});await b.setProxy({mode:'direct'});
  ext.configure({ipcMain});await ext.attach(a,'A');await ext.attach(b,'B');
  const r=await ext.installDirectory(path.join(__dirname,'fixture'));assert.equal(r.ok,true,JSON.stringify(r));
  const rec=ext.list(a).find(x=>x.name.includes('fixture'));assert.ok(rec);assert.equal(rec.loaded,false);
  for(const group of ['cookies','browsingData','sidePanel','proxy']){const result=await ext.grantPermission(rec.id,a,group,true);if(group==='proxy')assert.equal(result.ok,true,JSON.stringify(result))}
  await waitFor(async()=> (await a.cookies.get({name:'sightline_test'})).some(c=>c.value==='synthetic'));
  assert.equal(ext.list(b).find(x=>x.id===rec.id).loaded,false);assert.equal((await b.cookies.get({name:'sightline_test'})).length,0);
  assert.ok(ext.getPanelUrl(rec.id,a));
  const win=new BrowserWindow({show:false,webPreferences:{session:a,sandbox:true,contextIsolation:true,nodeIntegration:false}});
  await win.loadURL(ext.getPopupUrl(rec.id,a));
  const js=code=>win.webContents.executeJavaScript(code);
  assert.deepEqual(await js('testCompat'),{cookies:true,events:true,proxy:true,data:true,panel:true});
  assert.equal((await js("chrome.cookies.get({url:'https://example.test/',name:'sightline_test'})")).value,'synthetic');
  await a.cookies.set({url:'https://example.test/',name:'protected',value:'synthetic-secret',httpOnly:true,secure:true});
  assert.equal(await js("chrome.cookies.get({url:'https://example.test/',name:'protected'})"),null);
  assert.equal((await js("chrome.cookies.getAll({})")).some(c=>c.name==='protected'),false);
  await assert.rejects(js("chrome.cookies.getAll({url:'https://outside.test/'})"));
  await js("chrome.proxy.settings.set({value:{mode:'fixed_servers',rules:{singleProxy:{scheme:'http',host:'127.0.0.1',port:12345}}},scope:'regular'})");
  assert.match(await a.resolveProxy('https://example.test/'),/127\.0\.0\.1:12345/);
  assert.equal(await b.resolveProxy('https://example.test/'),'DIRECT');
  await js("chrome.proxy.settings.clear({scope:'regular'})");
  assert.equal(await a.resolveProxy('https://example.test/'),'DIRECT');
  await js("chrome.sidePanel.setOptions({enabled:false})");assert.equal(ext.getPanelUrl(rec.id,a),'');
  await js("chrome.sidePanel.setOptions({enabled:true,path:'popup.html'})");assert.ok(ext.getPanelUrl(rec.id,a));
  await js("chrome.browsingData.remove({origins:['https://example.test']},{localStorage:true})");
  await assert.rejects(js("chrome.browsingData.remove({},{localStorage:true})"));
  win.destroy();await ext.grantPermission(rec.id,a,'proxy',false);assert.equal(ext.list(a).find(x=>x.id===rec.id).loaded,false);
  assert.equal(await a.resolveProxy('https://example.test/'),'DIRECT');await ext.remove(rec.id);
  console.log('PASS: real Electron worker, popup, permissions, synthetic cookies, proxy, side panel, profile isolation');app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
setTimeout(()=>{console.error('Integration timeout');app.exit(2)},30000).unref();
