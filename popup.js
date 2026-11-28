// Общий помощник: маленькое окно-панель поверх браузера (поиск, палитра, история).
// Окно дочернее, без рамки, показывает только свой локальный файл и не может переходить по ссылкам.
const { BrowserWindow, ipcMain } = require('electron');
const path = require('path');

const limits = new WeakMap();   // окно -> { min, max } для автоподбора высоты

function open(parent, o) {
  const w = new BrowserWindow({
    parent, width: o.width, height: o.height, x: o.x, y: o.y, show: false,
    frame: false, resizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, backgroundColor: '#0b0b0c',
    webPreferences: { preload: path.join(__dirname, 'ui', 'tools-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  limits.set(w, { min: o.min || 48, max: o.max || 520, fixed: !!o.fixed });
  const wc = w.webContents;
  wc.on('will-navigate', e => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.setMenuBarVisibility(false);
  w.loadFile(path.join(__dirname, 'ui', o.file), o.hash ? { hash: o.hash } : undefined).catch(() => {});
  w.once('ready-to-show', () => { if (!w.isDestroyed()) w.show(); });
  // Как в Chrome: панель закрывается при клике мимо (кроме панели поиска).
  if (o.closeOnBlur !== false) w.on('blur', () => { if (!w.isDestroyed()) w.close(); });
  return w;
}

// Правый верхний угол области страницы, под панелью инструментов.
function anchorRight(win, width, top = 90) {
  const b = win.getContentBounds();
  return { x: b.x + b.width - width - 10, y: b.y + top };
}
function anchorCenter(win, width, top = 100) {
  const b = win.getContentBounds();
  return { x: Math.round(b.x + (b.width - width) / 2), y: b.y + top };
}

// Страница сообщает свою высоту, окно подстраивается (только окна, созданные здесь).
ipcMain.on('pop:size', (e, h) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  const lim = w && limits.get(w);
  if (!lim || lim.fixed || w.isDestroyed() || !Number.isFinite(h)) return;
  const [cw, ch] = w.getContentSize();
  const next = Math.round(Math.min(lim.max, Math.max(lim.min, h)));
  if (next !== ch) w.setContentSize(cw, next);
});

module.exports = { open, anchorRight, anchorCenter };
