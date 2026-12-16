// История и закладки: хранятся только на вашем компьютере (файл library.json в папке данных).
// Историю можно выключить и очистить в самой панели. Защищённые сайты (метки PROD) в историю не попадают.
const { app, ipcMain, Notification } = require('electron');
const fs = require('fs');
const path = require('path');
const popup = require('./popup');

const MAX_HISTORY = 5000, MAX_BOOKMARKS = 1000, SHOW_HISTORY = 1000;
let ctx = null, data = null, timer = null, win = null;

const file = () => path.join(app.getPath('userData'), 'library.json');
function load() {
  if (data) return data;
  let d = {}; try { d = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch (_) {}
  data = { record: d.record !== false, history: Array.isArray(d.history) ? d.history : [], bookmarks: Array.isArray(d.bookmarks) ? d.bookmarks : [] };
  return data;
}
function save() {
  clearTimeout(timer);
  timer = setTimeout(flush, 800);
}
function flush() {
  clearTimeout(timer); timer = null;
  if (!data) return;
  try { fs.writeFileSync(file(), JSON.stringify(data)); } catch (_) { /* диск недоступен: не мешаем работе */ }
}

const isWeb = u => /^https?:\/\//i.test(u || '');

function visit(url, title) {
  const d = load();
  if (!d.record || !isWeb(url)) return;
  const last = d.history[0];
  if (last && last.url === url && Date.now() - last.t < 5000) return;   // перезагрузка или редирект
  d.history.unshift({ url: url.slice(0, 2000), title: String(title || '').slice(0, 200), t: Date.now() });
  if (d.history.length > MAX_HISTORY) d.history.length = MAX_HISTORY;
  save();
}
function title(url, text) {
  const d = load();
  const e = d.history[0];
  if (d.record && e && e.url === url && text) { e.title = String(text).slice(0, 200); save(); }
  const b = d.bookmarks.find(x => x.url === url);
  if (b && text && !b.title) { b.title = String(text).slice(0, 200); save(); }
}

function note(text) {
  try {
    if (Notification.isSupported()) {
      const n = new Notification({ title: 'Sightline', body: text });
      n.on('click', () => { if (ctx && ctx.getWindow) { const w = ctx.getWindow(); if (w && !w.isDestroyed()) w.show(); w?.focus(); } });
      n.once('show', () => ctx.onNotification && ctx.onNotification());
      n.show();
    }
  } catch (_) {}
}
function toggleBookmark(url, name) {
  const d = load();
  if (!isWeb(url)) return note('Эту страницу в закладки добавить нельзя');
  const i = d.bookmarks.findIndex(x => x.url === url);
  if (i >= 0) { d.bookmarks.splice(i, 1); note('Закладка удалена'); }
  else if (d.bookmarks.length >= MAX_BOOKMARKS) note('Слишком много закладок');
  else { d.bookmarks.unshift({ url, title: String(name || '').slice(0, 200), t: Date.now() }); note('Добавлено в закладки'); }
  save();
}

function show(view) {
  if (win && !win.isDestroyed()) { win.close(); return; }
  const parent = ctx.getWindow();
  if (!parent || parent.isDestroyed()) return;
  win = popup.open(parent, { file: 'library.html', hash: view === 'bookmarks' ? 'bookmarks' : 'history', width: 460, height: 520, fixed: true, ...popup.anchorRight(parent, 460, 108) });
  win.on('closed', () => { win = null; });
}
const isLib = e => !!win && !win.isDestroyed() && e.sender === win.webContents;

function init(c) {
  ctx = c;
  app.on('before-quit', flush);
  ipcMain.handle('lib:get', e => {
    if (!isLib(e)) return null;
    const d = load();
    return { record: d.record, history: d.history.slice(0, SHOW_HISTORY), bookmarks: d.bookmarks };
  });
  ipcMain.on('lib:open', (e, url) => { if (isLib(e) && isWeb(url)) { win.close(); ctx.openUrl(url); } });
  ipcMain.on('lib:remove', (e, kind, url, t) => {
    if (!isLib(e)) return;
    const d = load(), list = kind === 'bookmarks' ? d.bookmarks : d.history;
    const i = list.findIndex(x => x.url === url && x.t === t);
    if (i >= 0) { list.splice(i, 1); save(); }
  });
  ipcMain.on('lib:close', e => { if (isLib(e)) win.close(); });
  ipcMain.on('lib:clear', e => { if (isLib(e)) { load().history = []; save(); } });
  ipcMain.on('lib:record', (e, on) => { if (isLib(e)) { load().record = !!on; save(); } });
}

function getBookmarks() { return load().bookmarks.slice(0, 100).map(b => ({ url: b.url, title: b.title || b.url })); }

module.exports = { init, visit, title, toggleBookmark, show, getBookmarks };
