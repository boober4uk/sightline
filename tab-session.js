// Сохранение вкладок: при закрытии браузера (в том числе для обновления) список открытых сайтов
// записывается в файл, а при следующем запуске вкладки открываются снова.
// Приватность: защищённые сайты (метки PROD и т.п.), страницы настроек и стартовая страница не сохраняются.
// Файл лежит только на вашем компьютере. Отключить: меню Tab → «Восстанавливать вкладки при запуске».
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const MAX_TABS = 60;
const AUTOSAVE_MS = 30000;   // на случай аварийного закрытия или принудительной установки обновления
let ctx = null, timer = null, cache = null;

const file = () => path.join(app.getPath('userData'), 'session-tabs.json');
function load() {
  if (cache) return cache;
  try { cache = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch (_) { cache = {}; }
  if (typeof cache.enabled !== 'boolean') cache.enabled = true;
  if (!Array.isArray(cache.tabs)) cache.tabs = [];
  return cache;
}
function write() {
  try { fs.writeFileSync(file(), JSON.stringify(cache)); } catch (_) { /* диск недоступен: не мешаем закрытию */ }
}

const enabled = () => load().enabled;
function setEnabled(on) {
  const c = load(); c.enabled = !!on;
  if (!on) { c.tabs = []; c.active = 0; } else save();
  write();
}

function save() {
  const c = load();
  if (!c.enabled || !ctx) return;
  const tabs = ctx.getTabs();
  const keep = tabs.filter(t => /^https?:\/\//i.test(t.url || '') && !ctx.skip(t));
  if (!keep.length) return;   // не затираем прошлый сеанс пустым списком (например, только стартовая страница)
  const activeTab = tabs.find(t => t.id === ctx.getActiveId());
  c.tabs = keep.slice(0, MAX_TABS).map(t => ({ url: t.url, color: t.color || '', title: String(t.title || '').slice(0, 120) }));
  c.active = Math.max(0, keep.indexOf(activeTab));
  write();
}

// Возвращает true, если вкладки восстановлены (тогда пустую вкладку открывать не нужно).
function restore() {
  const c = load();
  if (!c.enabled || !c.tabs.length) return false;
  const list = c.tabs.filter(t => t && /^https?:\/\//i.test(t.url));
  if (!list.length) return false;
  const opened = [];
  for (const saved of list) {
    const tab = ctx.newTab(saved.url);
    if (tab) { tab.color = typeof saved.color === 'string' ? saved.color : ''; if (saved.title) tab.title = saved.title; opened.push(tab); }
  }
  const pick = opened[Math.min(Math.max(0, c.active | 0), opened.length - 1)];
  if (pick) ctx.switchTab(pick.id);
  ctx.refresh();
  return opened.length > 0;
}

// ctx: getTabs, getActiveId, newTab(url), switchTab(id), refresh(), skip(tab)
function init(c) {
  ctx = c; load();
  timer = setInterval(save, AUTOSAVE_MS);
  timer.unref();
  app.on('before-quit', save);
}

module.exports = { init, save, restore, enabled, setEnabled };
