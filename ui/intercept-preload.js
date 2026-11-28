const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('mi', {
  list: () => ipcRenderer.invoke('mi:list'),
  resolve: (id, action, edits) => ipcRenderer.invoke('mi:resolve', id, action, edits),
  passAll: () => ipcRenderer.invoke('mi:pass-all'),
  stop: () => ipcRenderer.send('mi:toggle'),
  onQueue: cb => ipcRenderer.on('mi:queue', (_e, data) => cb(data))
});
