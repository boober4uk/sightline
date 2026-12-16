// Поиск по странице (Ctrl+F): маленькая панель сверху справа, поиск средствами Chromium.
const { ipcMain } = require('electron');
const popup = require('./popup');

let ctx = null, bar = null;
const hooked = new WeakSet();
const isBar = e => !!bar && !bar.isDestroyed() && e.sender === bar.webContents;

function activeWC() { const wc = ctx.getActiveWC(); return wc && !wc.isDestroyed() ? wc : null; }
function stopFind() { const wc = activeWC(); if (wc) { try { wc.stopFindInPage('clearSelection'); } catch (_) {} } }

function open() {
  if (bar && !bar.isDestroyed()) { bar.focus(); bar.webContents.send('find:focus'); return; }
  const win = ctx.getWindow();
  if (!win || win.isDestroyed()) return;
  bar = popup.open(win, { file: 'find.html', width: 380, height: 48, fixed: true, closeOnBlur: false, ...popup.anchorRight(win, 380, 112) });
  bar.on('closed', () => { stopFind(); bar = null; });
}

function hook(wc) {
  if (hooked.has(wc)) return;
  hooked.add(wc);
  wc.on('found-in-page', (_e, r) => {
    if (bar && !bar.isDestroyed()) bar.webContents.send('find:res', { active: r.activeMatchOrdinal, total: r.matches });
  });
}

function init(c) {
  ctx = c;
  ipcMain.on('find:q', (e, text, forward, next) => {
    if (!isBar(e)) return;
    const wc = activeWC(); if (!wc) return;
    const t = String(text || '').slice(0, 200);
    hook(wc);
    if (!t) { wc.stopFindInPage('clearSelection'); bar.webContents.send('find:res', { active: 0, total: 0 }); return; }
    wc.findInPage(t, { forward: forward !== false, findNext: !!next });
  });
  ipcMain.on('find:close', e => {
    if (!isBar(e)) return;
    bar.close();
    const wc = activeWC(); if (wc) wc.focus();
  });
}

module.exports = { init, open };
