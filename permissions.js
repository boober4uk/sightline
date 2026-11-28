// Разрешения сайтов: по умолчанию всё запрещено (AGENTS.md, раздел 7). Решение хранится по сайту.
// Ненавязчивый индикатор рядом с адресной строкой показывает, сколько запросов заблокировано; клик открывает меню решений.
const { app, session, Menu } = require('electron');
const fs = require('fs');
const path = require('path');
const { decide, isAllowed: hasExplicitPermission, originOf, label } = require('./permissions-policy');

let ctx = { onChange() {} };
let saved = null;
const blocked = new Map();   // origin -> Set(разрешение), запрошенные и отклонённые в этом сеансе

const file = () => path.join(app.getPath('userData'), 'site-permissions.json');
function load() {
  if (saved) return saved;
  try { saved = JSON.parse(fs.readFileSync(file(), 'utf8')) || {}; } catch (_) { saved = {}; }
  return saved;
}
function write() { try { fs.writeFileSync(file(), JSON.stringify(saved)); } catch (_) {} }

function note(origin, perm) {
  if (!origin) return;
  if (!blocked.has(origin)) blocked.set(origin, new Set());
  blocked.get(origin).add(perm);
  ctx.onChange();
}

function init(c) {
  ctx = Object.assign(ctx, c);
  const ses = session.defaultSession;
  // Никогда не вызываем callback(true) без явного решения пользователя.
  ses.setPermissionRequestHandler((_wc, perm, cb, details) => {
    const origin = originOf((details && details.requestingUrl) || '');
    const d = decide(origin, perm, load());
    if (d === 'ask') note(origin, perm);
    cb(d === 'allow');
  });
  ses.setPermissionCheckHandler((_wc, perm, requestingOrigin, details) => {
    const origin = originOf(requestingOrigin || (details && details.requestingUrl) || '');
    const d = decide(origin, perm, load());
    if (d === 'ask') note(origin, perm);
    return d === 'allow';
  });
}

// Сколько запросов без решения у открытой вкладки (для индикатора).
function count(tab) {
  const origin = tab ? originOf(tab.url) : '';
  const set = origin && blocked.get(origin);
  if (!set) return 0;
  const s = load()[origin] || {};
  return [...set].filter(p => !s[p]).length;
}

function setDecision(origin, perm, value) {
  const s = load();
  if (!s[origin]) s[origin] = {};
  if (value) s[origin][perm] = value; else delete s[origin][perm];
  if (!Object.keys(s[origin]).length) delete s[origin];
  write();
  ctx.onChange();
}

function isAllowed(url, perm) {
  return hasExplicitPermission(url, perm, load());
}

function showMenu(win, tab) {
  const origin = tab ? originOf(tab.url) : '';
  if (!origin) return;
  const perms = new Set([...(blocked.get(origin) || []), ...Object.keys(load()[origin] || {})]);
  const tpl = [{ label: 'Разрешения для ' + new URL(origin).host, enabled: false }, { type: 'separator' }];
  if (!perms.size) tpl.push({ label: 'Сайт ничего не запрашивал', enabled: false });
  for (const p of perms) {
    const cur = (load()[origin] || {})[p] || '';
    const radio = (text, value) => ({ label: text, type: 'radio', checked: cur === value, click: () => setDecision(origin, p, value) });
    tpl.push({ label: label(p), submenu: [radio('Спрашивать (пока запрещено)', ''), radio('Разрешить', 'allow'), radio('Запретить', 'deny')] });
  }
  tpl.push({ type: 'separator' }, { label: 'Обновить страницу, чтобы применить', click: () => tab.view.webContents.reload() });
  Menu.buildFromTemplate(tpl).popup({ window: win });
}

module.exports = { init, count, isAllowed, showMenu };
