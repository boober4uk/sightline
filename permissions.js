// Decisions are scoped to a browser profile and an origin. Default is deny.
const { app, session, Menu } = require('electron');
const fs = require('fs');
const path = require('path');
const { decide, isAllowed: hasExplicitPermission, originOf, label } = require('./permissions-policy');
let ctx = { onChange() {} }, saved;
const blocked = new Map(), attached = new WeakSet();
const file = () => path.join(app.getPath('userData'), 'site-permissions.json');
function load() {
  if (saved) return saved;
  let old; try { old = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch (_) {}
  saved = old?.version === 2 ? old : { version: 2, profiles: { default: old || {} } };
  saved.profiles ||= {};
  return saved;
}
const decisions = id => load().profiles[id] || (load().profiles[id] = {});
const key = (id, origin) => `${id}|${origin}`;
function write() { try { fs.writeFileSync(file(), JSON.stringify(saved), { mode: 0o600 }); } catch (_) {} }
function note(id, origin, perm) {
  if (!origin) return;
  const k = key(id, origin);
  if (!blocked.has(k)) blocked.set(k, new Set());
  blocked.get(k).add(perm); ctx.onChange();
}
function attach(ses, id) {
  if (attached.has(ses)) return;
  attached.add(ses);
  ses.setPermissionRequestHandler((_wc, perm, cb, details) => {
    const origin = originOf(details?.requestingUrl || '');
    const d = decide(origin, perm, decisions(id));
    if (d === 'ask') note(id, origin, perm);
    cb(d === 'allow');
  });
  ses.setPermissionCheckHandler((_wc, perm, requestingOrigin, details) => {
    const origin = originOf(requestingOrigin || details?.requestingUrl || '');
    const d = decide(origin, perm, decisions(id));
    if (d === 'ask') note(id, origin, perm);
    return d === 'allow';
  });
}
function init(c) { ctx = Object.assign(ctx, c); attach(session.defaultSession, 'default'); }
function count(tab) {
  if (!tab) return 0;
  const origin = originOf(tab.url), set = blocked.get(key(tab.profileId, origin));
  if (!set) return 0;
  return [...set].filter(p => !decisions(tab.profileId)[origin]?.[p]).length;
}
function setDecision(id, origin, perm, value) {
  const s = decisions(id); s[origin] ||= {};
  if (value) s[origin][perm] = value; else delete s[origin][perm];
  if (!Object.keys(s[origin]).length) delete s[origin];
  write(); ctx.onChange();
}
function isAllowed(url, perm, id = 'default') { return hasExplicitPermission(url, perm, decisions(id)); }
function showMenu(win, tab) {
  const origin = tab ? originOf(tab.url) : '';
  if (!origin) return;
  const id = tab.profileId, s = decisions(id);
  const perms = new Set([...(blocked.get(key(id, origin)) || []), ...Object.keys(s[origin] || {})]);
  const tpl = [{ label: 'Разрешения для ' + new URL(origin).host, enabled: false }, { type: 'separator' }];
  if (!perms.size) tpl.push({ label: 'Сайт ничего не запрашивал', enabled: false });
  for (const p of perms) {
    const cur = s[origin]?.[p] || '';
    const radio = (text, value) => ({ label: text, type: 'radio', checked: cur === value, click: () => setDecision(id, origin, p, value) });
    tpl.push({ label: label(p), submenu: [radio('Спрашивать (пока запрещено)', ''), radio('Разрешить', 'allow'), radio('Запретить', 'deny')] });
  }
  tpl.push({ type: 'separator' }, { label: 'Обновить страницу, чтобы применить', click: () => { if (!tab.view.webContents.isDestroyed()) tab.view.webContents.reload(); } });
  Menu.buildFromTemplate(tpl).popup({ window: win });
}
module.exports = { init, attach, count, isAllowed, showMenu };
