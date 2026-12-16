// Isolated preload for extension-owned documents and service workers only.
const {contextBridge,ipcRenderer}=require('electron');
(()=>{
  try{contextBridge.executeInMainWorld({
    func:(invoke,listen)=>{
      if(globalThis.location?.protocol!=='chrome-extension:'||!globalThis.chrome)return;
      const c=globalThis.chrome;let permissions=[];try{permissions=c.runtime.getManifest().permissions||[]}catch(_){}
      const requested=g=>permissions.includes(g);
      const method=(g,m)=>(...args)=>{
        const cb=typeof args.at(-1)==='function'?args.pop():null,promise=invoke(g,m,args);
        if(!cb)return promise;
        promise.then(v=>cb(v),e=>{
          let set=false;
          try{Object.defineProperty(c.runtime,'lastError',{configurable:true,value:{message:String(e.message||e)}});set=true}catch(_){}
          try{cb()}finally{if(set)try{delete c.runtime.lastError}catch(_){}}
        });
      };
      function event(group){
        const listeners=new Set();let subscribed=false,detach=null;
        const subscribe=()=>{if(subscribed)return;subscribed=true;detach=listen(group,v=>{for(const cb of listeners)try{cb(v)}catch(_){}});invoke(group,'subscribe',[]).catch(()=>{subscribed=false;detach?.();detach=null})};
        return {addListener(fn){if(typeof fn==='function'){listeners.add(fn);subscribe()}},removeListener(fn){listeners.delete(fn)},hasListener(fn){return listeners.has(fn)},hasListeners(){return !!listeners.size}};
      }
      const fill=(g,v)=>{if(requested(g)&&!c[g])try{Object.defineProperty(c,g,{value:v,configurable:true})}catch(_){}};
      const methods=(g,n)=>Object.fromEntries(n.map(m=>[m,method(g,m)]));
      fill('cookies',{...methods('cookies',['get','getAll','set','remove','getAllCookieStores']),onChanged:event('cookies')});
      const data=methods('browsingData',['remove']);
      for(const t of ['localStorage','indexedDB','serviceWorkers','cacheStorage'])data['remove'+t[0].toUpperCase()+t.slice(1)]=(opts,cb)=>data.remove(opts,{[t]:true},cb);
      fill('browsingData',data);
      // Electron 44 exposes chrome.proxy but denies calls in unpacked
      // extensions; provide the restricted, explicitly approved bridge.
      if(requested('proxy')){const settings={...methods('proxy',['get','set','clear']),onChange:event('proxy')};try{Object.defineProperty(c,'proxy',{value:{settings},configurable:true})}catch(_){try{Object.defineProperty(c.proxy,'settings',{value:settings,configurable:true})}catch(_){}}}
      fill('sidePanel',methods('sidePanel',['getOptions','setOptions','open']));
    },
    args:[
      async(g,m,a)=>{for(let i=0;;i++){try{return await ipcRenderer.invoke('sl:extension-api',g,m,a)}catch(e){if(i>=4||!/no handler registered/i.test(String(e.message)))throw e;await new Promise(r=>setTimeout(r,50*(i+1)))}}},
      (g,cb)=>{const l=(_e,n,v)=>{if(n===g)cb(v)};ipcRenderer.on('sl:extension-event',l);return()=>ipcRenderer.removeListener('sl:extension-event',l)}
    ]
  })}catch(_){}
})();
