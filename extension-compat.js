// Partial Chrome API bridge. The main process authenticates extension origins,
// checks the actual profile, declared permissions, and explicit local grants.
const path = require('node:path');
const CHANNEL='sl:extension-api', EVENT='sl:extension-event';
const GROUPS=['cookies','browsingData','proxy','sidePanel'];
const fail=message=>{throw new Error(message)};
const object=v=>v&&typeof v==='object'&&!Array.isArray(v)?v:{};
function extensionId(value){try{const u=new URL(value);return u.protocol==='chrome-extension:'&&/^[a-p]{32}$/.test(u.hostname)?u.hostname:''}catch(_){return ''}}
function webURL(value){try{const u=new URL(value);if(['http:','https:'].includes(u.protocol)&&!u.username&&!u.password)return u}catch(_){}fail('Требуется HTTP(S)-адрес без логина и пароля.')}
function hostAllowed(m,url){
  let u;try{u=webURL(url)}catch(_){return false}
  const patterns=[...(Array.isArray(m?.permissions)?m.permissions:[]),...(Array.isArray(m?.host_permissions)?m.host_permissions:[])];
  return patterns.some(p=>{
    if(p==='<all_urls>')return true;if(typeof p!=='string')return false;
    const x=/^(https?|\*):\/\/(\*|\*\.[a-z0-9.-]+|[a-z0-9.-]+)\/.*$/i.exec(p);
    if(!x||(x[1]!=='*'&&x[1].toLowerCase()+':'!==u.protocol))return false;
    const h=x[2].toLowerCase();return h==='*'||h===u.hostname||(h.startsWith('*.')&&(u.hostname===h.slice(2)||u.hostname.endsWith('.'+h.slice(2))));
  });
}
const declared=(m,g)=>Array.isArray(m?.permissions)&&m.permissions.includes(g);
function cookieAllowed(m,c){
  if(!c||c.httpOnly||!c.domain)return false;
  const h=c.domain.replace(/^\./,'');
  return hostAllowed(m,'https://'+h+'/')||(!c.secure&&hostAllowed(m,'http://'+h+'/'));
}
const chromeCookie=c=>c?{...c,hostOnly:c.hostOnly??!String(c.domain).startsWith('.'),session:c.session??c.expirationDate==null,storeId:'0'}:null;
function proxyConfig(value){
  const v=object(value);if(!['direct','system','fixed_servers'].includes(v.mode))fail('Поддерживаются direct, system и fixed_servers (без PAC).');
  if(v.mode!=='fixed_servers')return {mode:v.mode};
  const r=object(v.rules),p=object(r.singleProxy);
  if(Object.keys(r).some(k=>!['singleProxy','bypassList'].includes(k)))fail('Поддерживается только singleProxy.');
  const scheme=p.scheme||'http',host=String(p.host||''),port=Number(p.port??(scheme==='socks5'?1080:scheme==='https'?443:80));
  if(!['http','https','socks5'].includes(scheme)||!/^[a-z0-9.-]+$/i.test(host)||!Number.isInteger(port)||port<1||port>65535)fail('Некорректный адрес прокси.');
  const bypass=r.bypassList||[];
  if(!Array.isArray(bypass)||bypass.length>50||bypass.some(x=>typeof x!=='string'||!/^(?:<local>|\*\.[a-z0-9.-]+|[a-z0-9.-]+)$/i.test(x)))fail('Неподдерживаемый bypassList.');
  return {mode:'fixed_servers',proxyRules:scheme+'://'+host+':'+port,proxyBypassRules:['<local>',...bypass].join(';')};
}
const STORAGE={localStorage:'localstorage',indexedDB:'indexdb',serviceWorkers:'serviceworkers',cacheStorage:'cachestorage'};
function createCompat({identity,grant,restoreConnection,manualProxy,sidePanel,report=()=>{}}){
  const contexts=new WeakMap(),clients=new WeakMap(),workers=new WeakSet(),owners=new WeakMap(),queues=new WeakMap();
  function authorize(ses,origin,group){
    const id=extensionId(origin),ctx=contexts.get(ses),item=id&&ctx&&identity(ses,id);
    if(!item||!item.enabled||!declared(item.manifest,group)||!grant(item.recordId,ctx.profile,group))fail('API не разрешён для этого расширения в текущей сессии.');
    return item;
  }
  function allowedURL(item,url){const u=webURL(url);if(!hostAllowed(item.manifest,u.href))fail('У расширения нет разрешения для этого сайта.');return u.href}
  function queue(ses,fn){const n=(queues.get(ses)||Promise.resolve()).catch(()=>{}).then(fn);queues.set(ses,n);return n}
  async function restoreProxy(ses,id=''){return queue(ses,async()=>{const owner=owners.get(ses);if(!owner||id&&owner.id!==id)return;await restoreConnection(ses);owners.delete(ses);emit(ses,owner.id,'proxy',{value:{mode:'direct'},levelOfControl:'controllable_by_this_extension'})})}
  async function call(ses,origin,group,method,args){
    if(!GROUPS.includes(group)||typeof method!=='string'||!Array.isArray(args)||args.length>3)fail('Неизвестный метод расширения.');
    const item=authorize(ses,origin,group),d=object(args[0]);
    if(group==='cookies'){
      if(d.storeId!=null&&d.storeId!=='0'||d.partitionKey!=null)fail('Доступно только обычное хранилище текущей сессии.');
      if(!['get','getAll','set','remove','getAllCookieStores'].includes(method))fail('Метод cookies не поддерживается.');
      if(method==='getAllCookieStores')return [{id:'0',tabIds:[]}];
      const filter={};
      if(d.url!=null)filter.url=allowedURL(item,d.url);
      if(d.domain!=null){const h=String(d.domain).replace(/^\./,'');if(!/^[a-z0-9.-]+$/i.test(h)||!hostAllowed(item.manifest,'https://'+h+'/')&&!hostAllowed(item.manifest,'http://'+h+'/'))fail('Нет доступа к домену.');filter.domain=d.domain;}
      for(const k of ['name','path','secure','session'])if(d[k]!=null)filter[k]=d[k];
      if(method==='getAll'){const rows=await ses.cookies.get(filter);authorize(ses,origin,group);return rows.filter(c=>cookieAllowed(item.manifest,c)).map(chromeCookie)}
      if(!filter.url||typeof d.name!=='string'||!d.name||d.name.length>1024)fail('Нужны URL и имя cookie.');
      const rows=await ses.cookies.get({url:filter.url,name:d.name});authorize(ses,origin,group);
      if(method==='get')return chromeCookie(rows.find(c=>cookieAllowed(item.manifest,c)));
      if(rows.some(c=>c.httpOnly)||d.httpOnly)fail('HttpOnly cookies недоступны через слой совместимости.');
      if(method==='remove'){if(!rows.length)return null;if(!rows.every(c=>cookieAllowed(item.manifest,c)))fail('Нет доступа к cookie.');await ses.cookies.remove(filter.url,d.name);return {url:filter.url,name:d.name,storeId:'0'}}
      if(typeof d.value!=='string'||d.value.length>4096)fail('Некорректное значение cookie.');
      const entry={url:filter.url,name:d.name,value:d.value,httpOnly:false};
      if(filter.domain){const domain=String(filter.domain).replace(/^\./,'').toLowerCase(),host=new URL(entry.url).hostname;if(host!==domain&&!host.endsWith('.'+domain))fail('Домен cookie не соответствует URL.');entry.domain=filter.domain;}
      for(const k of ['path','secure','expirationDate','sameSite'])if(d[k]!=null)entry[k]=d[k];
      const target=(entry.domain||new URL(entry.url).hostname).replace(/^\./,'').toLowerCase();
      const all=await ses.cookies.get({name:entry.name,domain:target});
      if(all.some(c=>c.httpOnly&&c.domain.replace(/^\./,'').toLowerCase()===target))fail('HttpOnly cookies недоступны через слой совместимости.');
      authorize(ses,origin,group);await ses.cookies.set(entry);
      const result=await ses.cookies.get({url:entry.url,name:entry.name});authorize(ses,origin,group);return chromeCookie(result.find(c=>cookieAllowed(item.manifest,c)));
    }
    if(group==='browsingData'){
      if(method!=='remove')fail('Метод browsingData не поддерживается.');
      if(d.since!=null&&d.since!==0||d.excludeOrigins||d.originTypes)fail('Дополнительные фильтры и очистка по времени не поддерживаются.');
      if(!Array.isArray(d.origins)||!d.origins.length||d.origins.length>30)fail('Укажите конкретные origins — глобальная очистка запрещена.');
      const origins=[...new Set(d.origins.map(x=>new URL(allowedURL(item,x)).origin))],types=Object.entries(object(args[1])).filter(([,on])=>on===true).map(([k])=>k);
      if(types.some(k=>!Object.hasOwn(STORAGE,k)))fail('Поддерживаются localStorage, indexedDB, serviceWorkers и cacheStorage.');
      if(types.length)for(const originURL of origins){authorize(ses,origin,group);await ses.clearStorageData({origin:originURL,storages:types.map(k=>STORAGE[k])})}
      return null;
    }
    if(group==='proxy'){
      if(!['get','set','clear'].includes(method))fail('Метод proxy не поддерживается.');
      if(d.scope&&d.scope!=='regular'||d.incognito)fail('Доступен только текущий профиль.');
      return queue(ses,async()=>{
        authorize(ses,origin,group);const owner=owners.get(ses),locked=manualProxy()||owner&&owner.id!==item.recordId;
        if(method==='get')return {value:owner?.id===item.recordId?owner.value:{mode:'direct'},levelOfControl:locked?'not_controllable':owner?'controlled_by_this_extension':'controllable_by_this_extension'};
        if(locked)fail('Прокси управляется настройками Sightline или другим расширением.');
        if(method==='clear'){if(owner){await restoreConnection(ses);owners.delete(ses);emit(ses,item.recordId,group,{value:{mode:'direct'},levelOfControl:'controllable_by_this_extension'})}return null}
        const config=proxyConfig(d.value);await ses.setProxy(config);owners.set(ses,{id:item.recordId,value:structuredClone(d.value)});await ses.closeAllConnections();emit(ses,item.recordId,group,{value:d.value,levelOfControl:'controlled_by_this_extension'});return null;
      });
    }
    return sidePanel(ses,item,method,d);
  }
  function emit(ses,recordId,group,payload){
    for(const [client,sub] of clients.get(ses)||[]){
      if(!sub.groups.has(group)||recordId&&sub.id!==recordId)continue;
      try{
        const item=authorize(ses,sub.origin,group);
        if(group==='cookies'&&!cookieAllowed(item.manifest,payload.cookie))continue;
        if(client.isDestroyed?.()||extensionId(client.scope||client.url)!==extensionId(sub.origin)){clients.get(ses).delete(client);continue}
        sub.send(EVENT,group,payload);
      }catch(_){}
    }
  }
  function invoke(ses,origin,client,send,group,method,args){
    if(method==='subscribe'&&['cookies','proxy'].includes(group)){
      const item=authorize(ses,origin,group);let list=clients.get(ses);if(!list)clients.set(ses,list=new Map());
      let sub=list.get(client);if(!sub)list.set(client,sub={origin,id:item.recordId,groups:new Set(),send});
      sub.groups.add(group);return true;
    }
    return call(ses,origin,group,method,args);
  }
  function bindWorker(ses,versionId){
    const w=ses.serviceWorkers?.getWorkerFromVersionID?.(versionId);if(!w||workers.has(w)||!extensionId(w.scope))return;
    workers.add(w);w.ipc.handle(CHANNEL,(e,g,m,a)=>{if(e.session!==ses||e.serviceWorker!==w)fail('Неверная сессия worker.');return invoke(ses,w.scope,w,w.send.bind(w),g,m,a)});
  }
  function attach(ses,profile){
    if(contexts.has(ses))return;contexts.set(ses,{profile});
    if(typeof ses.registerPreloadScript!=='function')return;
    for(const type of ['frame','service-worker'])try{ses.registerPreloadScript({type,filePath:path.join(__dirname,'extension-compat-preload.js'),matches:['chrome-extension://*/*']})}catch(_){report(ses,'','Ошибка preload '+type)}
    ses.serviceWorkers?.on('running-status-changed',info=>{
      if(['starting','running'].includes(info.runningStatus))try{bindWorker(ses,info.versionId)}catch(_){}
      else if(info.runningStatus==='stopped'){const list=clients.get(ses);if(list)for(const client of list.keys())if(client.versionId===info.versionId)list.delete(client)}
    });
    ses.cookies?.on('changed',(_e,c,cause,removed)=>{if(!c.httpOnly)emit(ses,'','cookies',{cookie:chromeCookie(c),cause,removed})});
  }
  function handleFrames(ipcMain){ipcMain.handle(CHANNEL,(e,g,m,a)=>{const f=e.senderFrame,ses=e.sender.session;if(!f||!extensionId(f.url)||!contexts.has(ses))fail('Недопустимый источник IPC.');return invoke(ses,f.url,f,f.send.bind(f),g,m,a)})}
  return {attach,handleFrames,call,authorize,restoreProxy,forget(ses,id){const list=clients.get(ses);if(list)for(const [client,sub]of list)if(sub.id===id)list.delete(client)}};
}
module.exports={createCompat,extensionId,hostAllowed,declared,cookieAllowed,proxyConfig,GROUPS,CHANNEL};
