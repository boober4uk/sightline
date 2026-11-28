const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sightlineUpdater', {
  getState: () => ipcRenderer.invoke('update:get-state'),
  download: () => ipcRenderer.invoke('update:download'),
  install: () => ipcRenderer.invoke('update:install'),
  close: () => ipcRenderer.invoke('update:close'),
  onState: callback => {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('update:state', (_event, state) => callback(state));
  }
});
