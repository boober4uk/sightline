const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
test('permission grants never cross profile boundaries', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sightline-permissions-'));
  let menu;
  const orig = Module._load;
  Module._load = function(id,...args) {return id==='electron'?{app:{getPath:()=>dir},Menu:{buildFromTemplate(t){menu=t;return {popup(){}};}}}:orig.call(this,id,...args);};
  let perms;try{perms=require('../permissions');}finally{Module._load=orig;}
  const session=()=>({setPermissionRequestHandler(fn){this.request=fn;},setPermissionCheckHandler(fn){this.check=fn;}});
  const a=session(), b=session(), url='https://same.example';
  perms.attach(a,'0');perms.attach(b,'1');
  assert.equal(a.check(null,'notifications',url),false);
  assert.equal(b.check(null,'notifications',url),false);
  perms.showMenu({}, {url,profileId:'0'});
  menu.find(x=>x.submenu).submenu.find(x=>x.label==='Разрешить').click();
  assert.equal(a.check(null,'notifications',url),true);
  assert.equal(b.check(null,'notifications',url),false);
  assert.equal(perms.isAllowed(url,'notifications','1'),false);
  fs.rmSync(dir,{recursive:true,force:true});
});
