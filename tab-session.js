// Persistent tab lists, keyed by immutable browser profile ID.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const MAX_TABS = 60;
let ctx, cache;
const file = () => path.join(app.getPath('userData'), 'session-tabs.json');
function load() {
  if (cache) return cache;
  try { cache = JSON.parse(fs.readFileSync(file(), 'utf8')) || {}; } catch (_) { cache = {}; }
  if (typeof cache.enabled !== 'boolean') cache.enabled = true;
  // Old versions did not record profile IDs. Restore those URLs in the original primary profile only.
  if (!cache.profiles || typeof cache.profiles !== 'object' || Array.isArray(cache.profiles)) {
    cache.profiles = { '0': { tabs: Array.isArray(cache.tabs) ? cache.tabs : [], active: cache.active || 0 } };
  }
  delete cache.tabs; delete cache.active;
  return cache;
}
function write() {
  const tmp = file() + '.tmp';
  try { fs.writeFileSync(tmp, JSON.stringify(cache), { mode: 0o600 }); fs.renameSync(tmp, file()); }
  catch (_) { try { fs.unlinkSync(tmp); } catch (_) {} }
}
const enabled = () => load().enabled;
function setEnabled(on) {
  const c = load(); c.enabled = !!on;
  if (!on) c.profiles = {}; else save();
  write();
}
function save() {
  const c = load();
  if (!c.enabled || !ctx) return;
  for (const id of ctx.getProfileIds()) {
    if (!ctx.isOpened(id)) continue;
    const keep = ctx.getTabs(id).filter(t => /^https?:\/\//i.test(t.url || '') && !ctx.skip(t)).slice(0, MAX_TABS);
    c.profiles[id] = { tabs: keep.map(t => ({ url: t.url, color: t.color || '', title: String(t.title || '').slice(0, 120) })),
      active: Math.max(0, keep.findIndex(t => t.id === ctx.getActiveId(id))) };
  }
  write();
}
function restore(id) {
  const c = load();
  const data = c.profiles[id];
  if (!c.enabled || !data || !Array.isArray(data.tabs)) return false;
  const opened = [];
  for (const saved of data.tabs.slice(0, MAX_TABS)) {
    if (!saved || !/^https?:\/\//i.test(saved.url || '')) continue;
    const tab = ctx.newTab(saved.url, id);
    if (tab) { tab.color = /^#[0-9a-f]{6}$/i.test(saved.color || '') ? saved.color : ''; tab.title = String(saved.title || '').slice(0,120); opened.push(tab); }
  }
  const pick = opened[Math.min(Math.max(0, data.active | 0), opened.length - 1)];
  if (pick) ctx.switchTab(pick.id);
  ctx.refresh();
  return opened.length > 0;
}
function count(id) { const c = load(); return c.enabled && Array.isArray(c.profiles[id]?.tabs) ? c.profiles[id].tabs.length : 0; }
function init(c) { ctx = c; load(); const timer = setInterval(save, 30000); timer.unref(); app.on('before-quit', save); }
module.exports = { init, save, restore, count, enabled, setEnabled };
