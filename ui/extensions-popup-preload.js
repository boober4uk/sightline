const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('extensionsPopup', {
  list: () => ipcRenderer.invoke('ext-popup:list'),
  pin: (id, value) => ipcRenderer.invoke('ext-popup:pin', id, value),
  toggle: (id, value) => ipcRenderer.invoke('ext-popup:toggle', id, value),
  remove: id => ipcRenderer.invoke('ext-popup:remove', id),
  open: (id, rect) => ipcRenderer.invoke('ext-popup:open', id, rect),
  panel:id=>ipcRenderer.invoke('ext-popup:panel',id),
  manage: () => ipcRenderer.send('ext-popup:manage'),
  add: () => ipcRenderer.send('ext-popup:add'),
  close: () => window.close()
});
