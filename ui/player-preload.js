// Мост для мини-плеера: закрытие, получение списка «что играет», команды карточек и подгонка высоты окна.
const { contextBridge, ipcRenderer } = require('electron');
const CMDS = new Set(['toggle', 'mute', 'seek', 'focus']);
contextBridge.exposeInMainWorld('playerWin', {
  close: () => ipcRenderer.send('player:close'),
  // tab: номер вкладки из карточки, value: число от 0 до 1 для перемотки
  cmd: (name, tab, value) => { if (CMDS.has(name) && Number.isInteger(tab)) ipcRenderer.send('np:cmd', name, { tab, v: Number(value) || 0 }); },
  resize: h => { if (Number.isFinite(h)) ipcRenderer.send('np:size', h); },
  onState: cb => ipcRenderer.on('np:state', (_e, s) => cb(s))
});
