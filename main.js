const { app, BrowserWindow, WebContentsView, ipcMain, session, Menu, dialog, clipboard, net, nativeImage, Notification } = require('electron');
const store = require('./store');
const proxy = require('./proxy');
const intercept = require('./intercept');
const manual = require('./manual-intercept');
const extensions = require('./extensions');
const cookieKeeper = require('./cookie-keeper');
const permissions = require('./permissions');
const library = require('./library');
const findBar = require('./find-bar');
const palette = require('./palette');
const tabTools = require('./tab-tools');
const nowPlaying = require('./now-playing');
const downloads = require('./downloads');
const tabSession = require('./tab-session');
const censor = require('./censor');
const updater = require('./updater');
const path = require('path');
const { pathToFileURL } = require('url');

const TABSTRIP_H = 36;
const TOOLBAR_H = 52;
const CHROME_H = TABSTRIP_H + TOOLBAR_H;
const PANEL_W = 340;
const START_URL = pathToFileURL(path.join(__dirname, 'startpage', 'index.html')).toString();
const SETTINGS_URL = pathToFileURL(path.join(__dirname, 'ui', 'settings.html')).toString();
const PLAYER_URL = pathToFileURL(path.join(__dirname, 'ui', 'player.html')).toString();

let win = null;
let tabs = [];
const tabsByContents = new Map();
let activeId = null;
let nextId = 1;
let panelOpen = false;
let requestsTimer = null;
let presentation = false;
let captureProtection = false;
let taskbarNotificationActive = false;

function clearTaskbarNotification() {
  taskbarNotificationActive = false;
  if (!win || win.isDestroyed()) return;
  if (process.platform === 'win32') win.setOverlayIcon(null, '');
  if (process.platform === 'win32' || process.platform === 'linux') win.flashFrame(false);
}

function signalTaskbarNotification() {
  if (!win || win.isDestroyed() || win.isFocused() || taskbarNotificationActive) return;
  taskbarNotificationActive = true;
  if (process.platform === 'win32') {
    const icon = nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.ico'));
    win.setOverlayIcon(icon.isEmpty() ? null : icon, 'Новое уведомление');
  }
  if (process.platform === 'win32' || process.platform === 'linux') win.flashFrame(true);
}

/* ---------- Вспомогательное ---------- */

function normalizeInput(text) {
  const t = String(text || '').trim();
  if (!t) return START_URL;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return t;
  if (/^localhost(:\d+)?(\/|$)/i.test(t)) return 'http://' + t;
  if (!/\s/.test(t) && t.includes('.')) return 'https://' + t;
  return 'https://duckduckgo.com/?q=' + encodeURIComponent(t);
}

function displayUrl(url) {
  if (!url || url.startsWith(START_URL) || url.startsWith(SETTINGS_URL) || url.startsWith(PLAYER_URL)) return '';
  return url;
}

// Очень упрощённо: сравниваем последние две части домена
function sameSite(a, b) {
  if (!a || !b) return true;
  const tail = h => h.split('.').slice(-2).join('.');
  return tail(a) === tail(b);
}

const hostOf = u => { try { return new URL(u).hostname; } catch (_) { return ''; } };
const inDomain = (h, d) => !!d && !!h && (h === d || h.endsWith('.' + d));
const envFor = host => {
  const p = store.get().protected.find(x => inDomain(host, String(x.domain || '').trim().toLowerCase()));
  return p ? { label: p.label || 'PROTECTED', color: p.color || '#c62828', domain: p.domain, confirm: p.confirm !== false } : null;
};
const captureHidden = host => store.get().protected.some(x =>
  x.hideInPresentation !== false && inDomain(host, String(x.domain || '').trim().toLowerCase()));
const protectedView = tab => !!tab && [tab.url, tab.pendingUrl, tab.failedUrl].some(url => captureHidden(hostOf(url)));
const useWindowProtection = () => process.platform === 'win32';
const isHidden = tab => presentation && protectedView(tab) && !useWindowProtection();
const maskTab = tab => presentation && protectedView(tab) && (!useWindowProtection() || tab.id !== activeId);
const restrictTools = tab => presentation && protectedView(tab);
function syncPrivacy() {
  if (!win || win.isDestroyed()) return;
  const tab = activeTab();
  const hideActive = isHidden(tab);
  if (hideActive) win.contentView.removeChildView(tab.view);
  if (useWindowProtection()) {
    const protect = protectedView(tab);
    if (protect !== captureProtection) {
      win.setContentProtection(protect);
      captureProtection = protect;
    }
  }
  if (tab && !hideActive && !win.contentView.children.includes(tab.view)) win.contentView.addChildView(tab.view);
  for (const item of tabs) {
    const wc = item.view.webContents;
    if (wc.isDestroyed()) continue;
    const hide = restrictTools(item);
    if (hide && item.wasMuted === undefined) {
      item.wasMuted = wc.isAudioMuted();
      wc.setAudioMuted(true);
      if (wc.isDevToolsOpened()) wc.closeDevTools();
    } else if (!hide && item.wasMuted !== undefined) {
      wc.setAudioMuted(item.wasMuted);
      delete item.wasMuted;
    }
  }
}
function togglePresentation() {
  presentation = !presentation;
  syncPrivacy();
  sendState();
  sendRequests();
}
const isSettingsSender = e => !!e.senderFrame && e.senderFrame.url === SETTINGS_URL;
function applyUA(tab) {
  const fp = store.get().fingerprint;
  const wc = tab.view.webContents;
  if (!tab.defaultUA) tab.defaultUA = wc.getUserAgent();
  wc.setUserAgent(fp.enabled && fp.userAgent ? fp.userAgent : tab.defaultUA);
}
function openSettings() {
  const t = tabs.find(x => x.url.startsWith(SETTINGS_URL));
  if (t) switchTab(t.id); else newTab(SETTINGS_URL);
}

/* ---------- Мини-плеер: маленькое окно поверх браузера ---------- */
// Зачем отдельное окно, а не вкладка: музыка играет, пока вы листаете сайты,
// а плеер не занимает место среди вкладок. Окно дочернее: сворачивается вместе с браузером.
const PLAYER_SIZE = { w: 360, h: 150 };
let playerWin = null;

function openPlayer() {
  if (playerWin && !playerWin.isDestroyed()) { playerWin.show(); playerWin.focus(); return; }
  if (!win || win.isDestroyed()) return;
  const b = win.getBounds();
  playerWin = new BrowserWindow({
    parent: win,
    width: PLAYER_SIZE.w, height: PLAYER_SIZE.h,
    x: b.x + b.width - PLAYER_SIZE.w - 20, y: b.y + b.height - PLAYER_SIZE.h - 20,
    frame: false, resizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, backgroundColor: '#0b0b0c', title: 'Сейчас играет',
    webPreferences: {
      preload: path.join(__dirname, 'ui', 'player-preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false
    }
  });
  const wc = playerWin.webContents;
  // Окно плеера показывает только свой файл: никаких переходов и новых окон.
  wc.on('will-navigate', e => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  playerWin.setMenuBarVisibility(false);
  playerWin.loadURL(PLAYER_URL).catch(() => {});
  // Опрос вкладок идёт только пока окно плеера открыто (правило производительности).
  wc.once('did-finish-load', () => nowPlaying.start());
  playerWin.on('closed', () => { nowPlaying.stop(); playerWin = null; });
}
const isPlayerSender = e => !!playerWin && !playerWin.isDestroyed() && e.sender === playerWin.webContents;

/* ---------- Недавние сайты для стартовой страницы ---------- */

const RECENT_MAX = 48;
const MIN_VISITS = 2;   // сколько раз нужно зайти, чтобы сайт появился на главной
const recentList = () => { const d = store.get(); return d.recent || (d.recent = []); };
function trackVisit(tab, u) {
  let p;
  try { p = new URL(u); } catch (_) { return; }
  const prev = tab.recentHost;
  tab.recentHost = '';
  if (!/^https?:$/.test(p.protocol) || envFor(p.hostname)) return;   // защищённые сайты не запоминаем
  const list = recentList();
  let e = list.find(x => x.host === p.hostname);
  if (!e) { e = { host: p.hostname, url: p.origin + '/', icon: '', count: 0, last: 0 }; list.push(e); }
  if (prev !== p.hostname) e.count++;
  e.last = Date.now();
  list.sort((a, b) => b.last - a.last);
  if (list.length > RECENT_MAX) list.length = RECENT_MAX;
  tab.recentHost = p.hostname;
  store.save();
}
function setRecentIcon(tab, icon) {
  if (!tab.recentHost || typeof icon !== 'string' || !/^https:\/\//i.test(icon) || icon.length > 600) return;
  const e = recentList().find(x => x.host === tab.recentHost);
  if (e && e.icon !== icon) { e.icon = icon; store.save(); }
}
const isStartSender = e => !!e.senderFrame && e.senderFrame.url === START_URL;

const activeTab = () => tabs.find(t => t.id === activeId) || null;

/* ---------- Вкладки ---------- */

function newTab(input) {
  const url = input ? normalizeInput(input) : START_URL;
  const view = new WebContentsView({
    webPreferences: {
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      preload: path.join(__dirname, 'pagePreload.js')
    }
  });
  const wc = view.webContents;
  const tab = { id: nextId++, view, title: '', url, loading: false, mainHost: '', requests: new Map(), defaultUA: '' };
  applyUA(tab);
  if (manual.isActive()) manual.attach(wc);
  else if (store.get().devMode) intercept.attach(wc);
  attachContextMenu(tab);
  tabTools.watchTab(tab);

  wc.on('page-title-updated', (_e, title) => { tab.title = title; sendState(); });
  wc.on('page-favicon-updated', (_e, icons) => setRecentIcon(tab, icons && icons[0]));
  wc.on('did-start-loading', () => { tab.loading = true; tab.loadStartedAt = performance.now(); tab.loadMs = null; sendState(); });
  wc.on('did-stop-loading', () => {
    tab.loading = false;
    if (tab.loadStartedAt != null) tab.loadMs = Math.round(performance.now() - tab.loadStartedAt);
    sendState(); if (tab.id === activeId) scheduleRequests();
  });
  wc.on('did-navigate', (_e, u) => {
    if (u !== tab.errorPageUrl) { tab.failedUrl = ''; tab.errorPageUrl = ''; }
    tab.url = u; tab.pendingUrl = ''; trackVisit(tab, u); syncPrivacy(); sendState(); sendRequests();
  });
  wc.on('did-navigate-in-page', (_e, u) => { tab.url = u; sendState(); });
  wc.on('did-fail-load', (_e, code, desc, failedUrl, isMainFrame) => {
    console.log('[did-fail-load]', code, desc, failedUrl);
    if (!isMainFrame || code === -3) return;   // -3: обычная отмена навигации
    const esc = x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const advice = code === -111
      ? 'Не удалось установить туннель через прокси. В настройках Sightline выберите «Подключение → Без прокси (напрямую)» и повторите открытие.'
      : 'Проверьте адрес и интернет-соединение. Сайт может быть недоступен из вашей сети.';
    const html = '<!doctype html><meta charset="utf-8"><title>Ошибка загрузки</title>' +
      '<body style="background:#000;color:#e8e8e8;font:14px monospace;padding:60px;line-height:1.7">' +
      '<h2 style="color:#ff7a1a;font-weight:normal">Не удалось открыть страницу</h2>' +
      '<p>' + esc(failedUrl) + '</p><p style="color:#7a7a7a">' + esc(desc) + ' (код ' + code + ')</p>' +
      '<p style="color:#7a7a7a">' + advice + '</p>';
    tab.failedUrl = failedUrl;
    tab.errorPageUrl = 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
    wc.loadURL(tab.errorPageUrl).catch(() => {});
  });
  wc.on('render-process-gone', (_e, details) => console.log('[render-process-gone]', details.reason));
  wc.setWindowOpenHandler(({ url: target }) => {
    newTab(target);
    return { action: 'deny' };
  });

  tabs.push(tab);
  const contentsId = wc.id;
  tabsByContents.set(contentsId, tab);
  wc.once('destroyed', () => { tabsByContents.delete(contentsId); manual.forget(contentsId); });
  switchTab(tab.id);
  wc.loadURL(url).catch(() => {});
  return tab;
}

function switchTab(id) {
  const next = tabs.find(t => t.id === id);
  if (!next) return;
  const current = activeTab();
  if (current) win.contentView.removeChildView(current.view);
  activeId = id;
  syncPrivacy();
  layout();
  sendState();
  sendRequests();
}

function closeTab(id) {
  const idx = tabs.findIndex(t => t.id === id);
  if (idx === -1) return;
  const [tab] = tabs.splice(idx, 1);
  tabTools.remember(tab);
  try { win.contentView.removeChildView(tab.view); } catch (_) {}
  try { tab.view.webContents.close(); } catch (_) {}
  if (tabs.length === 0) {
    activeId = null;
    newTab();
  } else if (id === activeId) {
    switchTab(tabs[Math.min(idx, tabs.length - 1)].id);
  } else {
    sendState();
  }
}

function layout() {
  const tab = activeTab();
  if (!tab || !win) return;
  const [w, h] = win.getContentSize();
  tab.view.setBounds({
    x: 0,
    y: CHROME_H,
    width: Math.max(0, w - (panelOpen ? PANEL_W : 0)),
    height: Math.max(0, h - CHROME_H)
  });
}

/* ---------- Контекстное меню (ПКМ) ---------- */

function attachContextMenu(tab) {
  const wc = tab.view.webContents;
  wc.on('context-menu', (_e, p) => {
    const internal = tab.url.startsWith(SETTINGS_URL);
    const cmd = type => () => wc.send('sl:cmd', { type, x: p.x, y: p.y });
    const nh = wc.navigationHistory;
    const t = [];
    if (p.linkURL) t.push(
      { label: 'Открыть ссылку в новой вкладке', click: () => newTab(p.linkURL) },
      { label: 'Копировать адрес ссылки', click: () => clipboard.writeText(p.linkURL) }, { type: 'separator' });
    if (p.selectionText) t.push({ role: 'copy', label: 'Копировать' });
    if (p.isEditable) t.push({ role: 'cut', label: 'Вырезать' }, { role: 'paste', label: 'Вставить' });
    if (p.selectionText || p.isEditable) t.push({ type: 'separator' });
    t.push(
      { label: 'Назад', enabled: nh ? nh.canGoBack() : wc.canGoBack(), click: () => (nh || wc).goBack() },
      { label: 'Вперёд', enabled: nh ? nh.canGoForward() : wc.canGoForward(), click: () => (nh || wc).goForward() },
      { label: 'Обновить', click: () => wc.reload() }, { type: 'separator' });
    if (!internal) t.push({
      label: 'Sightline: правки страницы',
      submenu: [
        { label: 'Заменить текст…', click: cmd('text') },
        { label: 'Переместить элемент', click: cmd('move') },
        { label: 'Скрыть элемент', click: cmd('hide') },
        { type: 'separator' },
        { label: 'Сбросить все правки этого сайта', click: () => { const h = hostOf(tab.url); const d = store.get(); delete d.edits[h]; store.save(); wc.reload(); } }
      ]
    });
    t.push({ label: 'Сведения об элементе', enabled: !restrictTools(tab), click: () => wc.inspectElement(p.x, p.y) },
      { label: 'Настройки Sightline', click: openSettings });
    Menu.buildFromTemplate(t).popup({ window: win });
  });
}

/* ---------- Состояние для интерфейса ---------- */

function sendState() {
  if (!win || win.isDestroyed()) return;
  const tab = activeTab();
  const wc = tab ? tab.view.webContents : null;
  const nh = wc && wc.navigationHistory;
  win.webContents.send('state', {
    tabs: tabs.map(t => maskTab(t)
      ? { id: t.id, title: 'Скрытая вкладка', url: '', loading: false, env: null, color: '' }
      : { id: t.id, title: t.title, url: displayUrl(t.url), loading: t.loading, env: envFor(hostOf(t.url)), color: t.color || '' }),
    presentation,
    captureProtected: presentation && captureProtection,
    pageHidden: isHidden(tab),
    devMode: store.get().devMode,
    intercept: manual.status(),
    perms: permissions.count(tab),
    downloads: downloads.status(),
    proxyMode: store.get().proxy.mode,
    activeId,
    canBack: wc ? (nh ? nh.canGoBack() : wc.canGoBack()) : false,
    canForward: wc ? (nh ? nh.canGoForward() : wc.canGoForward()) : false,
    panelOpen
  });
}

function sendRequests() {
  if (!panelOpen || !win || win.isDestroyed()) return;
  const tab = activeTab();
  const items = tab && !isHidden(tab)
    ? [...tab.requests.entries()].map(([host, e]) => ({
        host, count: e.count, thirdParty: e.thirdParty, types: [...e.types]
      }))
    : [];
  win.webContents.send('requests', { host: tab && !isHidden(tab) ? tab.mainHost : '', loadMs: tab && !isHidden(tab) ? tab.loadMs : null, items });
}

function scheduleRequests() {
  if (!panelOpen || requestsTimer) return;
  requestsTimer = setTimeout(() => { requestsTimer = null; sendRequests(); }, 250);
}

/* ---------- Учёт сетевых запросов (главная идея Sightline) ---------- */

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const allowUntil = new Map();
const pendingAsk = new Map();

// Защита 5.1: подтверждение изменяющих запросов на защищённых сайтах
function gate(tab, details, host) {
  if (!MUTATING.has(details.method) || !['mainFrame', 'subFrame', 'xhr'].includes(details.resourceType)) return true;
  const env = envFor(tab.mainHost || host) || envFor(host);
  if (!env || !env.confirm) return true;
  const key = String(env.domain).toLowerCase();
  if ((allowUntil.get(key) || 0) > Date.now()) return true;
  if (!pendingAsk.has(key)) {
    const q = dialog.showMessageBox(win, {
      type: 'warning', buttons: ['Отмена', 'Разрешить один раз', 'Разрешить на 60 секунд'], defaultId: 0, cancelId: 0,
      title: 'Защищённый сайт: ' + env.label,
      message: details.method + ' ' + details.url.slice(0, 140),
      detail: 'Это запрос, который может что-то изменить. Среда: ' + env.label + ' (' + env.domain + ').'
    }).then(r => { if (r.response === 2) allowUntil.set(key, Date.now() + 60000); pendingAsk.delete(key); return r.response !== 0; });
    pendingAsk.set(key, q);
  }
  return pendingAsk.get(key);
}

function setupRequestTracking() {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, callback) => {
    const tab = tabsByContents.get(details.webContentsId);
    if (!tab) return callback({});
    let host;
    try {
      const u = new URL(details.url);
      if (!/^https?:|^wss?:/.test(u.protocol)) return callback({});
      host = u.hostname;
    } catch (_) { return callback({}); }

    if (details.resourceType === 'mainFrame') {
      // Redirects update the pending URL, but the committed page stays protected
      // until Chromium actually commits another document.
      tab.pendingUrl = details.url;
      syncPrivacy();
      if (tab.id === activeId || presentation) { sendState(); sendRequests(); }
    }
    const finish = ok => {
      callback(ok ? {} : { cancel: true });
      if (!ok) return;
      if (details.resourceType === 'mainFrame') { tab.mainHost = host; tab.requests = new Map(); }
      const entry = tab.requests.get(host) || { count: 0, types: new Set(), thirdParty: false };
      entry.count++;
      entry.types.add(details.resourceType);
      entry.thirdParty = !sameSite(host, tab.mainHost);
      tab.requests.set(host, entry);
      if (tab.id === activeId) scheduleRequests();
    };
    if (!MUTATING.has(details.method)) return finish(true);
    if (isHidden(tab)) return finish(false);
    const decision = gate(tab, details, host);
    if (typeof decision === 'boolean') return finish(decision);
    decision.then(finish, () => finish(false));
  });
}

/* ---------- IPC ---------- */

function setupIpc() {
  ipcMain.on('open-settings', openSettings);
  ipcMain.on('updates:check', e => {
    if (win && e.sender === win.webContents) updater.check(true);
  });

  ipcMain.on('sl:notification', e => {
    const tab = tabsByContents.get(e.sender.id);
    if (tab && e.senderFrame && permissions.isAllowed(e.senderFrame.url, 'notifications')) signalTaskbarNotification();
  });

  ipcMain.on('sl:page-config', e => {
    const frame = e.senderFrame;
    const url = frame ? frame.url : '';
    const host = hostOf(url);
    e.returnValue = {
      isSettings: url === SETTINGS_URL,
      isStart: url === START_URL,
      fp: store.get().fingerprint,
      edits: (store.get().edits[host] || []),
      env: envFor(host)
    };
  });
  ipcMain.on('sl:save-edit', (e, host, ed) => {
    if (!e.senderFrame || hostOf(e.senderFrame.url) !== host || !ed || typeof ed.type !== 'string') return;
    const d = store.get();
    const list = d.edits[host] || (d.edits[host] = []);
    if (ed.type !== 'text') { const i = list.findIndex(x => x.type === ed.type && x.sel === ed.sel); if (i >= 0) list.splice(i, 1); }
    list.push(ed);
    store.save();
  });

  ipcMain.handle('cfg:get', e => {
    if (!isSettingsSender(e)) return null;
    const d = store.get();
    return JSON.parse(JSON.stringify({
      ...d, edits: undefined, recent: undefined,
      intercept: manual.sanitize(d.intercept),
      skipSystemProxy: proxy.skipSystemProxy,
      supportsWindowProtection: useWindowProtection(),
      proxy: { ...d.proxy, list: d.proxy.list.map(({ passEnc, ...p }) => {
        const hasPass = !!store.dec(passEnc);
        return { ...p, hasPass, lockedPass: !!passEnc && !hasPass, pass: '' };
      }) }
    }));
  });
  ipcMain.handle('cfg:set', async (e, inc) => {
    if (!isSettingsSender(e) || !inc) return { ok: false };
    const d = store.get();
    const oldList = new Map(d.proxy.list.map(p => [p.id, p]));
    const proxyConfig = {
      mode: ['direct', 'system', 'all', 'sites', 'bypass'].includes(inc.proxy.mode) ? inc.proxy.mode : 'direct',
      activeId: inc.proxy.activeId, sites: inc.proxy.sites, testSites: inc.proxy.testSites,
      bypass: Array.isArray(inc.proxy.bypass) ? inc.proxy.bypass : [], list: []
    };
    try {
      proxyConfig.list = inc.proxy.list.map(p => {
        const old = oldList.get(p.id);
        let passEnc = '';
        if (p.pass && !p.clearPass) {
          if (p.scheme === 'socks5') throw new Error('Вход по логину и паролю не поддерживается для SOCKS5. Выберите HTTP или HTTPS.');
          passEnc = store.enc(p.pass);
        } else if (!p.clearPass && old && ['scheme', 'host', 'port', 'user'].every(k => String(old[k]) === String(p[k]))) {
          passEnc = old.passEnc || '';
        }
        return { id: p.id, name: p.name, scheme: p.scheme, host: String(p.host).trim(), port: String(p.port).trim(), user: p.user, passEnc };
      });
    } catch (err) { return { ok: false, error: err.message }; }
    const next = {
      ...d, proxy: proxyConfig, devMode: !!inc.devMode, rules: inc.rules || [], protected: inc.protected || [],
      intercept: manual.sanitize(inc.intercept),
      fingerprint: { ...inc.fingerprint, seed: d.fingerprint.seed || (Math.random() * 4e9) | 0 }
    };
    try { store.saveNow(next); }
    catch (_) { return { ok: false, error: 'Не удалось записать файл настроек. Проверьте права на папку профиля и свободное место.' }; }
    tabs.forEach(applyUA);
    manual.configure(next.intercept);
    if (!manual.isActive()) intercept.sync(tabs.map(t => t.view.webContents), next.devMode);
    if (JSON.stringify(d.fingerprint) !== JSON.stringify(next.fingerprint)) {
      for (const t of tabs) if (!t.url.startsWith(SETTINGS_URL) && !t.view.webContents.isDestroyed()) t.view.webContents.reload();
    }
    syncPrivacy();
    sendState();
    sendRequests();
    if (proxy.routeKey(d.proxy) !== proxy.routeKey(proxyConfig)) {
      try { await proxy.apply({ closeConnections: true }); }
      catch (_) { return { ok: true, warning: 'Настройки записаны, но прокси не удалось переключить. Проверьте адрес и перезапустите Sightline.' }; }
    }
    return { ok: true };
  });
  ipcMain.handle('probe:run', (e, id) => (isSettingsSender(e) ? proxy.probe(id) : null));
  ipcMain.on('mi:toggle', e => {
    if (e.sender === win?.webContents || manual.isEditor(e.sender)) manual.toggle();
  });
  ipcMain.on('mi:open', e => { if (e.sender === win?.webContents) manual.showEditor(); });
  ipcMain.on('open-player', e => { if (win && e.sender === win.webContents) openPlayer(); });
  ipcMain.on('player:close', e => { if (isPlayerSender(e)) playerWin.close(); });
  ipcMain.on('dl:menu', e => { if (win && e.sender === win.webContents) downloads.showMenu(win, openSettings); });
  ipcMain.handle('dl:cfg-get', e => (isSettingsSender(e) ? downloads.publicCfg() : null));
  ipcMain.handle('dl:cfg-set', (e, inc) => (isSettingsSender(e) && inc ? downloads.setCfg(inc) : { ok: false }));
  ipcMain.on('np:cmd', (e, name, arg) => { if (isPlayerSender(e)) nowPlaying.command(name, arg); });
  ipcMain.handle('start:get', e => (isStartSender(e)
    ? recentList().filter(x => x.count >= MIN_VISITS).slice(0, 8).map(({ host, url, icon }) => ({ host, url, icon })) : []));
  ipcMain.handle('start:remove', (e, host) => {
    if (!isStartSender(e)) return false;
    const d = store.get(); d.recent = recentList().filter(x => x.host !== host); store.save(); return true;
  });
  const suggestCache = new Map();
  ipcMain.handle('start:suggest', async (e, text) => {
    const out = { sites: [], web: [] };
    if (!isStartSender(e) || typeof text !== 'string') return out;
    const q = text.trim().slice(0, 100);
    if (!q) return out;
    const low = q.toLowerCase();
    out.sites = recentList().filter(x => x.count >= MIN_VISITS && x.host.replace(/^www\./, '').startsWith(low))
      .slice(0, 2).map(x => ({ host: x.host, url: x.url }));
    if (store.get().suggestWeb === false || /^[a-z][a-z0-9+.-]*:\/\//i.test(q)) return out;
    if (suggestCache.has(low)) { out.web = suggestCache.get(low); return out; }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 2500);
    try {
      const r = await net.fetch('https://duckduckgo.com/ac/?q=' + encodeURIComponent(q), { signal: ctl.signal });
      const j = await r.json();
      const raw = Array.isArray(j) && Array.isArray(j[1]) ? j[1] : Array.isArray(j) ? j.map(x => x && x.phrase) : [];
      out.web = raw.filter(s => typeof s === 'string' && s.length < 120).slice(0, 6);
      if (suggestCache.size > 100) suggestCache.delete(suggestCache.keys().next().value);
      suggestCache.set(low, out.web);
    } catch (_) {} finally { clearTimeout(timer); }
    return out;
  });
  ipcMain.handle('ext:list', e => (isSettingsSender(e) ? extensions.list() : []));
  ipcMain.handle('ext:install', (e, input) => (isSettingsSender(e) ? extensions.install(input) : { ok: false }));
  ipcMain.handle('ext:toggle', (e, id, on) => (isSettingsSender(e) ? extensions.setEnabled(id, !!on) : { ok: false }));
  ipcMain.handle('ext:remove', (e, id) => (isSettingsSender(e) ? extensions.remove(id) : { ok: false }));

  const TAB_COLORS = [['Без цвета', ''], ['Оранжевый', '#ff7a1a'], ['Красный', '#ef5350'], ['Жёлтый', '#fbc02d'],
    ['Зелёный', '#66bb6a'], ['Голубой', '#29b6f6'], ['Синий', '#5c6bc0'], ['Фиолетовый', '#ab47bc'], ['Розовый', '#ec407a'], ['Белый', '#ffffff']];
  ipcMain.on('tab:move', (e, id, index) => {
    if (!win || e.sender !== win.webContents || !Number.isInteger(index)) return;
    const from = tabs.findIndex(t => t.id === id);
    if (from < 0) return;
    const [t] = tabs.splice(from, 1);
    tabs.splice(Math.max(0, Math.min(index, tabs.length)), 0, t);
    sendState();
  });
  ipcMain.on('tab:menu', (e, id) => {
    if (!win || e.sender !== win.webContents) return;
    const tab = tabs.find(t => t.id === id);
    if (!tab) return;
    Menu.buildFromTemplate([
      ...TAB_COLORS.map(([label, color]) => ({ label, type: 'radio', checked: (tab.color || '') === color,
        click: () => { tab.color = color; sendState(); } })),
      { type: 'separator' },
      { label: 'Закрыть вкладку', click: () => closeTab(id) }
    ]).popup({ window: win });
  });
  ipcMain.handle('log:get', e => (isSettingsSender(e) ? intercept.log : []));
  ipcMain.handle('log:clear', e => { if (isSettingsSender(e)) intercept.clear(); return true; });

  ipcMain.on('perm:menu', e => { if (win && e.sender === win.webContents) permissions.showMenu(win, activeTab()); });
  ipcMain.on('tab:new', () => newTab());
  ipcMain.on('presentation:toggle', e => {
    if (win && e.sender === win.webContents) togglePresentation();
  });
  ipcMain.on('tab:close', (_e, id) => closeTab(id));
  ipcMain.on('tab:switch', (_e, id) => switchTab(id));
  ipcMain.on('nav:go', (_e, text) => {
    const tab = activeTab();
    if (tab) tab.view.webContents.loadURL(normalizeInput(text)).catch(() => {});
  });
  ipcMain.on('nav:back', () => {
    const tab = activeTab(); if (!tab) return;
    const wc = tab.view.webContents;
    (wc.navigationHistory || wc).goBack();
  });
  ipcMain.on('nav:forward', () => {
    const tab = activeTab(); if (!tab) return;
    const wc = tab.view.webContents;
    (wc.navigationHistory || wc).goForward();
  });
  ipcMain.on('nav:reload', () => {
    const tab = activeTab(); if (tab) tab.view.webContents.reload();
  });
  ipcMain.on('panel:toggle', () => {
    panelOpen = !panelOpen;
    layout();
    sendState();
    sendRequests();
  });
}

/* ---------- Окно и меню ---------- */

/* ---------- Инструменты 0.4: закладки, палитра команд ---------- */

const activeWC = () => { const t = activeTab(); return t && !t.view.webContents.isDestroyed() ? t.view.webContents : null; };
function bookmarkActive() { const t = activeTab(); if (t) library.toggleBookmark(t.url, t.title); }
// Команды палитры (Ctrl+K). Новое действие добавляется одной строкой.
function paletteCommands() {
  const cmds = [
    ['new-tab', 'Новая вкладка', 'Ctrl+T', () => newTab()],
    ['close-tab', 'Закрыть вкладку', 'Ctrl+W', () => activeId && closeTab(activeId)],
    ['reopen', 'Вернуть закрытую вкладку', 'Ctrl+Shift+T', () => tabTools.reopen()],
    ['find', 'Найти на странице', 'Ctrl+F', () => findBar.open()],
    ['bookmark', 'Добавить в закладки / убрать', 'Ctrl+D', bookmarkActive],
    ['bookmarks', 'Закладки', 'Ctrl+Shift+O', () => library.show('bookmarks')],
    ['history', 'История', 'Ctrl+H', () => library.show('history')],
    ['downloads', 'Загрузки', '', () => { if (typeof downloads !== 'undefined') downloads.showMenu(win, openSettings); }],
    ['player', 'Плеер: что играет сейчас', 'Ctrl+Shift+M', openPlayer],
    ['intercept', 'Перехват запросов', 'Ctrl+Shift+E', () => manual.toggle()],
    ['demo', 'Режим демонстрации', 'Ctrl+Shift+D', togglePresentation],
    ['settings', 'Настройки', 'Ctrl+,', openSettings],
    ['updates', 'Проверить обновления', '', () => updater.check(true)],
    ['permissions', 'Разрешения сайта', '', () => permissions.showMenu(win, activeTab())],
    ['zoom-in', 'Увеличить масштаб', 'Ctrl+=', () => tabTools.zoom(0.1)],
    ['zoom-out', 'Уменьшить масштаб', 'Ctrl+-', () => tabTools.zoom(-0.1)],
    ['zoom-reset', 'Масштаб 100%', 'Ctrl+0', () => tabTools.zoom(0)],
    ['print', 'Печать или сохранить в PDF', 'Ctrl+P', () => tabTools.print()],
    ['reload', 'Обновить страницу', 'Ctrl+R', () => { const w = activeWC(); if (w) w.reload(); }]
  ];
  return cmds.map(([id, title, hint, run]) => ({ id, title, hint, run }));
}

function buildMenu() {
  const template = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    {
      label: 'Tab',
      submenu: [
        { label: 'New Tab', accelerator: 'CmdOrCtrl+T', click: () => newTab() },
        { label: 'Close Tab', accelerator: 'CmdOrCtrl+W', click: () => activeId && closeTab(activeId) },
        { label: 'Focus Address Bar', accelerator: 'CmdOrCtrl+L', click: () => { win.webContents.focus(); win.webContents.send('focus-address'); } },
        { label: 'Page DevTools', accelerator: 'F12', click: () => { const t = activeTab(); if (t && !restrictTools(t)) t.view.webContents.openDevTools({ mode: 'detach' }); } },
        { label: 'Режим демонстрации', accelerator: 'CmdOrCtrl+Shift+D', click: togglePresentation },
        { label: 'Перехват запросов', accelerator: 'CmdOrCtrl+Shift+E', click: () => manual.toggle() },
        { label: 'Плеер', accelerator: 'CmdOrCtrl+Shift+M', click: openPlayer },
        { label: 'Восстанавливать вкладки при запуске', type: 'checkbox', checked: tabSession.enabled(), click: item => tabSession.setEnabled(item.checked) },
        { label: 'Найти на странице', accelerator: 'CmdOrCtrl+F', click: () => findBar.open() },
        { label: 'Палитра команд', accelerator: 'CmdOrCtrl+K', click: () => palette.open() },
        { label: 'Вернуть закрытую вкладку', accelerator: 'CmdOrCtrl+Shift+T', click: () => tabTools.reopen() },
        { label: 'Добавить в закладки / убрать', accelerator: 'CmdOrCtrl+D', click: bookmarkActive },
        { label: 'Закладки', accelerator: 'CmdOrCtrl+Shift+O', click: () => library.show('bookmarks') },
        { label: 'История', accelerator: 'CmdOrCtrl+H', click: () => library.show('history') },
        { label: 'Разрешения сайта', click: () => permissions.showMenu(win, activeTab()) },
        { label: 'Проверить обновления', click: () => updater.check(true) },
        { label: 'Печать', accelerator: 'CmdOrCtrl+P', click: () => tabTools.print() },
        { label: 'Settings', accelerator: 'CmdOrCtrl+,', click: openSettings },
        { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => { const t = activeTab(); if (t) t.view.webContents.reload(); } }
      ]
    },
    { role: 'editMenu' },
    { label: 'Вид', submenu: [
      { label: 'Увеличить масштаб', accelerator: 'CmdOrCtrl+=', click: () => tabTools.zoom(0.1) },
      { label: 'Уменьшить масштаб', accelerator: 'CmdOrCtrl+-', click: () => tabTools.zoom(-0.1) },
      { label: 'Масштаб 100%', accelerator: 'CmdOrCtrl+0', click: () => tabTools.zoom(0) },
      { type: 'separator' }, { role: 'togglefullscreen' }
    ] }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  captureProtection = false;
  taskbarNotificationActive = false;
  win = new BrowserWindow({
    icon: path.join(__dirname, 'build', 'icon.ico'),   // значок окна и панели задач
    width: 1280,
    height: 800,
    minWidth: 720,
    minHeight: 480,
    backgroundColor: '#000000',
    title: 'Sightline',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  });
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.on('resize', layout);
  win.on('focus', clearTaskbarNotification);
  win.webContents.once('did-finish-load', () => {
    if (!tabSession.restore()) newTab();
    if (app.isPackaged) updater.check(false);
  });
  win.on('close', () => { tabSession.save(); manual.shutdown(); if (playerWin && !playerWin.isDestroyed()) playerWin.destroy(); });
  win.on('closed', () => { win = null; });
}

app.whenReady().then(async () => {
  if (process.platform === 'win32') app.setAppUserModelId('com.sightline.browser');   // чтобы закрепление на панели задач не терялось
  store.load();
  cookieKeeper.start();
  // Разрешения сайтов запрещены по умолчанию: обработчик ставится до открытия первой вкладки.
  permissions.init({ onChange: () => sendState() });
  library.init({ getWindow: () => win, openUrl: url => newTab(url), onNotification: signalTaskbarNotification });
  findBar.init({ getWindow: () => win, getActiveWC: activeWC });
  tabTools.init({ getActiveWC: activeWC, newTab: url => newTab(url), refresh: () => sendState(), library,
    skipUrl: url => !!envFor(hostOf(url)) });   // защищённые сайты не попадают в историю и список закрытых вкладок
  palette.init({ getWindow: () => win, getTabs: () => tabs, switchTab: id => switchTab(id), go: text => newTab(text), commands: paletteCommands });
  tabSession.init({
    getTabs: () => tabs,
    getActiveId: () => activeId,
    newTab: url => newTab(url),
    switchTab: id => switchTab(id),
    refresh: () => sendState(),
    // Защищённые сайты в файл сеанса не попадают.
    skip: tab => !!envFor(hostOf(tab.url))
  });
  censor.init({ getContents: () => tabs.map(t => t.view.webContents), isSettingsSender });
  updater.init({ getWindow: () => win });
  downloads.init({
    onChange: () => sendState(),
    getWindow: () => win,
    // Громкое предупреждение: файл не открывается сам, решение остаётся за пользователем.
    alert: it => {
      signalTaskbarNotification();
      try {
        if (Notification.isSupported()) {
          const n = new Notification({ title: 'Sightline', body: 'Файл «' + it.name + '» помечен как опасный' });
          n.on('click', () => { if (win && !win.isDestroyed()) { win.show(); win.focus(); } });
          n.show();
        }
      } catch (_) {}
      if (win && !win.isDestroyed()) dialog.showMessageBox(win, { type: 'warning', buttons: ['Понятно'], title: 'VirusTotal',
        message: 'Файл «' + it.name + '» помечен как опасный', detail: 'Не открывайте его. Это сообщение снижает риск, но не гарантирует полную безопасность.' }).catch(() => {});
    }
  });
  nowPlaying.init({
    getTabs: () => tabs,
    // Вкладки защищённых сайтов не показываем в плеере (иначе название утечёт в окно, которое видно при демо).
    skip: tab => protectedView(tab),
    focusTab: id => { switchTab(id); if (win && !win.isDestroyed()) win.focus(); },
    send: state => { if (playerWin && !playerWin.isDestroyed()) playerWin.webContents.send('np:state', state); }
  });
  manual.init({
    getWindow: () => win,
    getContents: () => tabs.map(t => t.view.webContents).filter(wc => !wc.isDestroyed()),
    describe: wc => { const t = tabsByContents.get(wc.id); return t ? (t.title || hostOf(t.url)) : ''; },
    suspendRules: () => intercept.sync(tabs.map(t => t.view.webContents), false),
    resumeRules: () => intercept.sync(tabs.map(t => t.view.webContents), store.get().devMode),
    refresh: sendState
  });
  manual.configure(store.get().intercept);
  intercept.init({ getHost: wc => tabsByContents.get(wc.id)?.mainHost || '' });
  app.on('login', (e, _wc, _details, authInfo, cb) => {
    if (!authInfo.isProxy) return;
    const { list, activeId } = store.get().proxy;
    const matching = list.filter(x => String(x.host).toLowerCase() === String(authInfo.host).toLowerCase() && Number(x.port) === Number(authInfo.port));
    const p = matching.find(x => x.id === activeId) || matching[0];
    const password = p && store.dec(p.passEnc);
    if (p && p.user && (!p.passEnc || password)) { e.preventDefault(); cb(p.user, password); }
  });
  await proxy.apply();
  extensions.loadAll().catch(err => console.log('[extensions]', err.message));
  buildMenu();
  setupIpc();
  setupRequestTracking();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) { tabs = []; activeId = null; createWindow(); } });
}).catch(err => {
  console.error('[Sightline startup]', err);
  dialog.showErrorBox('Не удалось запустить Sightline', err.message);
  app.quit();
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
