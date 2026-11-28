// Палитра команд (Ctrl+K): все действия браузера и переход между вкладками из одного окна.
const { ipcMain } = require('electron');
const popup = require('./popup');

let ctx = null, win = null;
const isPal = e => !!win && !win.isDestroyed() && e.sender === win.webContents;

function items() {
  const cmds = ctx.commands().map(c => ({ id: 'c:' + c.id, title: c.title, hint: c.hint || '' }));
  const tabs = ctx.getTabs().map(t => ({ id: 't:' + t.id, title: 'Перейти: ' + (t.title || t.url || 'Новая вкладка'), hint: 'вкладка' }));
  return [...cmds, ...tabs];
}

function open() {
  if (win && !win.isDestroyed()) { win.close(); return; }
  const parent = ctx.getWindow();
  if (!parent || parent.isDestroyed()) return;
  win = popup.open(parent, { file: 'palette.html', width: 560, height: 80, min: 80, max: 420, ...popup.anchorCenter(parent, 560, 90) });
  win.on('closed', () => { win = null; });
}

function init(c) {
  ctx = c;
  ipcMain.handle('pal:items', e => (isPal(e) ? items() : null));
  ipcMain.on('pal:close', e => { if (isPal(e)) win.close(); });
  ipcMain.on('pal:run', (e, id, query) => {
    if (!isPal(e) || typeof id !== 'string') return;
    win.close();
    // Небольшая пауза: сначала возвращаем фокус браузеру, потом выполняем команду.
    setTimeout(() => {
      if (id.startsWith('c:')) { const c2 = ctx.commands().find(x => 'c:' + x.id === id); if (c2) c2.run(); }
      else if (id.startsWith('t:')) ctx.switchTab(Number(id.slice(2)));
      else if (id === 'go' && typeof query === 'string' && query.trim()) ctx.go(query.trim().slice(0, 2000));
    }, 60);
  });
}

module.exports = { init, open };
