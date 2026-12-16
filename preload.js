const { contextBridge, ipcRenderer } = require('electron');

const SEND = new Set(['ext:toolbar-open','ext:panel-close','tab:new', 'tab:close', 'tab:switch', 'tab:move', 'tab:menu', 'nav:go', 'nav:back', 'nav:forward', 'nav:reload',
  'panel:toggle', 'open-settings', 'open-gmail', 'open-extensions', 'open-extensions-popup', 'open-player', 'perm:menu', 'dl:menu', 'presentation:toggle', 'mi:toggle', 'mi:open', 'updates:check', 'profile:set', 'profile:save', 'profile:menu', 'chrome:height']);
const RECEIVE = new Set(['state', 'requests', 'focus-address', 'profile:result', 'profile:edit', 'profile:menu-closed']);

contextBridge.exposeInMainWorld('sightline', {
  send: (channel, ...args) => { if (SEND.has(channel)) ipcRenderer.send(channel, ...args); },
  on: (channel, cb) => { if (RECEIVE.has(channel)) ipcRenderer.on(channel, (_e, ...args) => cb(...args)); }
});
