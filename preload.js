const { contextBridge, ipcRenderer } = require('electron');

const SEND = new Set(['tab:new', 'tab:close', 'tab:switch', 'tab:move', 'tab:menu', 'nav:go', 'nav:back', 'nav:forward', 'nav:reload',
  'panel:toggle', 'open-settings', 'open-player', 'perm:menu', 'dl:menu', 'presentation:toggle', 'mi:toggle', 'mi:open', 'updates:check']);
const RECEIVE = new Set(['state', 'requests', 'focus-address']);

contextBridge.exposeInMainWorld('sightline', {
  send: (channel, ...args) => { if (SEND.has(channel)) ipcRenderer.send(channel, ...args); },
  on: (channel, cb) => { if (RECEIVE.has(channel)) ipcRenderer.on(channel, (_e, ...args) => cb(...args)); }
});
