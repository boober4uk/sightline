// Мост для панели загрузок: список, команды над файлами, перетаскивание и подгонка высоты окна.
const { contextBridge, ipcRenderer } = require('electron');
const CMDS = new Set(['pause', 'resume', 'cancel', 'open', 'folder', 'remove', 'clear', 'settings']);
contextBridge.exposeInMainWorld('dlPanel', {
  cmd: (name, id) => { if (CMDS.has(name) && Number.isInteger(id)) ipcRenderer.send('dl:cmd', name, id); },
  drag: id => { if (Number.isInteger(id)) ipcRenderer.send('dl:drag', id); },
  resize: h => { if (Number.isFinite(h)) ipcRenderer.send('dl:size', h); },
  onList: cb => ipcRenderer.on('dl:list', (_e, list) => cb(list))
});
