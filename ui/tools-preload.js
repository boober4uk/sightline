// Мост для панелей инструментов: только заранее известные каналы.
const { contextBridge, ipcRenderer } = require('electron');
const INVOKE = new Set(['lib:get', 'pal:items']);
const SEND = new Set(['find:q', 'find:close', 'lib:open', 'lib:remove', 'lib:clear', 'lib:record', 'pal:run', 'pal:close', 'lib:close', 'pop:size']);
const ON = new Set(['find:res', 'find:focus']);
contextBridge.exposeInMainWorld('tools', {
  invoke: (ch, ...a) => (INVOKE.has(ch) ? ipcRenderer.invoke(ch, ...a) : Promise.resolve(null)),
  send: (ch, ...a) => { if (SEND.has(ch)) ipcRenderer.send(ch, ...a); },
  on: (ch, cb) => { if (ON.has(ch)) ipcRenderer.on(ch, (_e, ...a) => cb(...a)); }
});
