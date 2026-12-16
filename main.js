const { app, BrowserWindow, WebContentsView, ipcMain, session, Menu, dialog, clipboard, net, nativeImage, Notification, screen, shell } = require('electron');
const store = require('./store');
const profiles = require('./profiles');
const proxy = require('./proxy');
const intercept = require('./intercept');
const manual = require('./manual-intercept');
const extensions = require('./extensions');
const { isDoubleRightClick } = require('./context-click');
const cookieKeeper = require('./cookie-keeper');
const permissions = require('./permissions');
const library = require('./library');
const findBar = require('./find-bar');
const palette = require('./palette');
const tabTools = require('./tab-tools');
const nowPlaying = require('./now-playing');
const downloads = require('./downloads');
const tabSession = require('./tab-session');
const googleAuth = require('./google-auth');
const gmailApi = require('./gmail-api');
const censor = require('./censor');
const updater = require('./updater');
const path = require('path');
const { pathToFileURL } = require('url');

const DEFAULT_CHROME_H = 108; // 38px tabs + 44px toolbar + 26px bookmarks
let chromeHeight = DEFAULT_CHROME_H;
const PANEL_W = 340;
const START_URL = pathToFileURL(path.join(__dirname, 'startpage', 'index.html')).toString();
const SETTINGS_URL = pathToFileURL(path.join(__dirname, 'ui', 'settings.html')).toString();
const EXTENSIONS_URL = pathToFileURL(path.join(__dirname, 'ui', 'extensions.html')).toString();
const EXTENSIONS_POPUP_URL = pathToFileURL(path.join(__dirname, 'ui', 'extensions-popup.html')).toString();
const PLAYER_URL = pathToFileURL(path.join(__dirname, 'ui', 'player.html')).toString();
const GMAIL_URL = pathToFileURL(path.join(__dirname, 'ui', 'gmail.html')).toString();

let win = null;
let extensionsPopupWin = null;
let extensionActionPopupWin = null;
let extensionActionContext=null,extensionPanel=null;
let tabs = [];
const tabsByContents = new Map();
let activeId = null;
let nextId = 1;
let profileList = [];
let currentCookieProfile = '0';
const lastActive = new Map();
const openedProfiles = new Set();
const profileSessions = new Map();
const profileTabs = (id = currentCookieProfile) => tabs.filter(t => t.profileId === id);
function getProfileSession(id) {
  if (profileSessions.has(id)) return profileSessions.get(id);
  const ses = session.fromPartition(profiles.partition(id));
  permissions.attach(ses, id);
  downloads.attach(ses);
  cookieKeeper.attach(ses);
  setupRequestTracking(ses);
  const ready=proxy.apply({ses}).then(()=>extensions.attach(ses,id));
  const entry = { ses, ready };
  profileSessions.set(id, entry);
  return entry;
}
function switchProfile(id) {
  if (!profileList.some(p => p.id === id)) return;
  if (currentCookieProfile !== id) {
    closeExtensionViews();if(extensionsPopupWin&&!extensionsPopupWin.isDestroyed())extensionsPopupWin.close();
    const current = activeTab();
    if (current) { lastActive.set(currentCookieProfile, current.id); win.contentView.removeChildView(current.view); }
    activeId = null; currentCookieProfile = id;
    store.get().activeProfileId = id; store.save();
  }
  const existing = profileTabs(id);
  if (existing.length) switchTab(existing.find(t => t.id === lastActive.get(id))?.id || existing[0].id);
  else if (!openedProfiles.has(id)) {
    openedProfiles.add(id);
    if (!tabSession.restore(id)) newTab(undefined, id);
  } else newTab(undefined, id);
  tabSession.save();
}
let panelOpen = false;
let requestsTimer = null;
let tabSaveTimer = null;
function scheduleTabSave() { clearTimeout(tabSaveTimer); tabSaveTimer = setTimeout(() => tabSession.save(), 350); tabSaveTimer.unref(); }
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
  // Показываем уведомление средствами ОС, а не только миганием панели задач.
  try {
    if (Notification.isSupported()) {
      const n = new Notification({ title: 'Sightline', body: 'Новое уведомление сайта' });
      n.on('click', () => { if (win && !win.isDestroyed()) { win.show(); win.focus(); } });
      n.show();
    }
  } catch (_) {}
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
  if (!url || url.startsWith(START_URL) || url.startsWith(SETTINGS_URL) || url.startsWith(EXTENSIONS_URL) || url.startsWith(PLAYER_URL) || url.startsWith(GMAIL_URL)) return '';
  return url;
}

// Берём цвет из theme-color или фона страницы. В UI передаётся только нормализованный HEX.
function readPageAccent(tab) {
  if (!tab || tab.view.webContents.isDestroyed()) return;
  const script = `(() => {
    try {
      const candidates = [
        document.querySelector('meta[name="theme-color" i]')?.content,
        getComputedStyle(document.documentElement).backgroundColor,
        getComputedStyle(document.body).backgroundColor,
        ...Array.from(document.querySelectorAll('header, nav, main, [role="main"]')).slice(0, 4).map(el => getComputedStyle(el).backgroundColor)
      ];
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const probe = document.createElement('span');
      if (!ctx) return '#000000';
      for (const candidate of candidates) {
        if (!candidate || /^(transparent|rgba?\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\))$/i.test(String(candidate).trim())) continue;
        probe.style.color = '';
        probe.style.color = String(candidate);
        if (!probe.style.color) continue;
        ctx.fillStyle = probe.style.color;
        const color = ctx.fillStyle;
        let m = color.match(/^#([0-9a-f]{3})$/i);
        if (m) return '#' + m[1].split('').map(x => x + x).join('').toLowerCase();
        m = color.match(/^#([0-9a-f]{6})$/i);
        if (m) return '#' + m[1].toLowerCase();
        m = color.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
        if (m) return '#' + m.slice(1, 4).map(x => Math.max(0, Math.min(255, Number(x))).toString(16).padStart(2, '0')).join('');
      }
    } catch (_) {}
    return '#ffffff';
  })()`;
  tab.view.webContents.executeJavaScript(script, true).then(color => {
    if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) color = '#000000';
    if (tab.pageAccent !== color) {
      tab.pageAccent = color;
      if (tab.id === activeId) sendState();
    }
  }).catch(() => {});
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
  if(presentation)closeExtensionViews();
  syncPrivacy();
  sendState();
  sendRequests();
}
const isSettingsSender = e => !!e.senderFrame && e.senderFrame.url === SETTINGS_URL;
const isGmailSender = e => !!e.senderFrame && e.senderFrame.url === GMAIL_URL;
const isExtensionManagerSender=e=>!!e.senderFrame&&e.senderFrame===e.sender.mainFrame&&tabsByContents.has(e.sender.id)&&(e.senderFrame.url===SETTINGS_URL||e.senderFrame.url===EXTENSIONS_URL);
const isExtensionsPopupSender = e => !!extensionsPopupWin && !extensionsPopupWin.isDestroyed() && e.sender === extensionsPopupWin.webContents && e.senderFrame?.url === EXTENSIONS_POPUP_URL;
function applyUA(tab) {
  const fp = store.get().fingerprint;
  const wc = tab.view.webContents;
  if (!tab.defaultUA) tab.defaultUA = wc.getUserAgent();
  wc.setUserAgent(fp.enabled && fp.userAgent ? fp.userAgent : tab.defaultUA);
}
function openSettings() {
  const t = profileTabs().find(x => x.url.startsWith(SETTINGS_URL));
  if (t) switchTab(t.id); else newTab(SETTINGS_URL);
}
function openExtensions() {
  const t = profileTabs().find(x => x.url.startsWith(EXTENSIONS_URL));
  if (t) switchTab(t.id); else newTab(EXTENSIONS_URL);
}
function openGmail() {
  const t = profileTabs().find(x => x.url.startsWith(GMAIL_URL));
  if (t) switchTab(t.id); else newTab(GMAIL_URL);
}

function closeExtensionPanel(){
  const p=extensionPanel;if(!p)return;extensionPanel=null;
  try{win?.contentView.removeChildView(p.view)}catch(_){}try{p.view.webContents.close()}catch(_){}layout();sendState();
}
function closeExtensionViews(id=null,ses=null){
  const match=ctx=>ctx&&(!id||ctx.id===id)&&(!ses||ctx.ses===ses);
  if(match(extensionActionContext)&&extensionActionPopupWin&&!extensionActionPopupWin.isDestroyed())extensionActionPopupWin.close();
  if(match(extensionPanel))closeExtensionPanel();
}
function configureExtensionView(wc,url,profile,id,ses){
  const own=new URL(url).hostname;
  const same=target=>{try{const u=new URL(target);return u.protocol==='chrome-extension:'&&u.hostname===own}catch(_){return false}};
  const external=target=>{if(/^https?:\/\//i.test(target||'')&&currentCookieProfile===profile&&!presentation)newTab(target,profile)};
  wc.setWindowOpenHandler(({url:target})=>{external(target);return {action:'deny'}});
  const navigate=(e,target)=>{const dest=typeof target==='string'?target:e.url;if(same(dest))return;e.preventDefault();external(dest)};
  wc.on('will-navigate',navigate);wc.on('will-redirect',navigate);
  wc.on('console-message',(e,level,msg)=>{if(e.level==='error'||level===3)extensions.reportPageError(ses,id,e.message||msg)});
}
async function openExtensionPanel(id){
  if(!win||win.isDestroyed()||presentation)return {ok:false,error:'Панель недоступна в режиме демонстрации.'};
  const profile=currentCookieProfile,entry=getProfileSession(profile);try{await entry.ready}catch(_){return {ok:false,error:'Сессия ещё не готова.'}}
  if(currentCookieProfile!==profile)return {ok:false,error:'Сессия сменилась.'};
  const url=extensions.getPanelUrl(id,entry.ses);if(!url)return {ok:false,error:'У расширения нет доступной боковой панели.'};
  closeExtensionPanel();panelOpen=false;
  const view=new WebContentsView({webPreferences:{session:entry.ses,contextIsolation:true,sandbox:true,nodeIntegration:false,webSecurity:true}});
  extensionPanel={view,id,ses:entry.ses,profile};view.setBackgroundColor('#0a0a0a');configureExtensionView(view.webContents,url,profile,id,entry.ses);
  win.contentView.addChildView(view);layout();sendState();
  try{await view.webContents.loadURL(url);if(extensionPanel?.view!==view)return {ok:false,error:'Панель закрыта.'};if(extensionsPopupWin&&!extensionsPopupWin.isDestroyed())extensionsPopupWin.close();return {ok:true}}
  catch(_){extensions.reportPageError(entry.ses,id,'Ошибка загрузки боковой панели');if(extensionPanel?.view===view)closeExtensionPanel();return {ok:false,error:'Не удалось загрузить боковую панель.'}}
}
async function openExtensionActionPopup(id,rect=null,fromToolbar=false){
  if(!win||win.isDestroyed()||presentation)return {ok:false,error:'Меню недоступно в режиме демонстрации.'};
  const profile=currentCookieProfile,entry=getProfileSession(profile);try{await entry.ready}catch(_){return {ok:false,error:'Сессия ещё не готова.'}}
  if(currentCookieProfile!==profile)return {ok:false,error:'Сессия сменилась.'};
  const url=extensions.getPopupUrl(id,entry.ses);
  if(!url){if(extensions.getPanelUrl(id,entry.ses))return openExtensionPanel(id);return {ok:false,error:'У расширения нет доступного всплывающего окна.'}}
  if(extensionActionPopupWin&&!extensionActionPopupWin.isDestroyed())extensionActionPopupWin.close();
  const bounds=!fromToolbar&&extensionsPopupWin&&!extensionsPopupWin.isDestroyed()?extensionsPopupWin.getBounds():win.getContentBounds(),zoom=fromToolbar?win.webContents.getZoomFactor()||1:1;
  const x=bounds.x+(Number.isFinite(rect?.right)?rect.right*zoom:bounds.width),y=bounds.y+(Number.isFinite(rect?.bottom)?rect.bottom*zoom:chromeHeight),area=screen.getDisplayNearestPoint({x,y}).workArea;
  const w=Math.min(380,area.width-16),h=Math.min(560,area.height-16);
  const position=(pw,ph)=>({x:Math.round(Math.max(area.x+8,Math.min(x-pw,area.x+area.width-pw-8))),y:Math.round(Math.max(area.y+8,Math.min(y+5,area.y+area.height-ph-8))),width:Math.round(pw),height:Math.round(ph)});
  const popup=new BrowserWindow({parent:win,...position(w,h),show:false,frame:false,resizable:false,movable:false,minimizable:false,maximizable:false,fullscreenable:false,skipTaskbar:true,hasShadow:true,backgroundColor:'#ffffff',webPreferences:{session:entry.ses,contextIsolation:true,sandbox:true,nodeIntegration:false,webSecurity:true}});
  extensionActionPopupWin=popup;extensionActionContext={id,ses:entry.ses};popup.setMenuBarVisibility(false);configureExtensionView(popup.webContents,url,profile,id,entry.ses);
  let timer;popup.on('blur',()=>{clearTimeout(timer);timer=setTimeout(()=>{if(!popup.isDestroyed()&&!popup.isFocused())popup.close()},180);timer.unref?.()});popup.on('focus',()=>clearTimeout(timer));popup.on('closed',()=>{clearTimeout(timer);if(extensionActionPopupWin===popup){extensionActionPopupWin=null;extensionActionContext=null}});
  popup.webContents.on('before-input-event',(_e,input)=>{if(input.key==='Escape')popup.close()});
  try{await popup.loadURL(url);if(popup.isDestroyed()||currentCookieProfile!==profile)return {ok:false,error:'Меню закрыто или сессия сменилась.'};
    try{const size=await popup.webContents.executeJavaScript('({w:document.body?.scrollWidth||0,h:document.body?.scrollHeight||0})');if(!popup.isDestroyed())popup.setBounds(position(Math.min(area.width-16,Math.max(280,Math.min(520,Number(size.w)||w))),Math.min(area.height-16,Math.max(180,Math.min(620,Number(size.h)||h)))))}catch(_){}
    if(popup.isDestroyed())return {ok:false,error:'Меню закрыто.'};
    if(extensionsPopupWin&&!extensionsPopupWin.isDestroyed())extensionsPopupWin.close();popup.show();popup.focus();return {ok:true};
  }catch(_){extensions.reportPageError(entry.ses,id,'Ошибка загрузки popup');if(!popup.isDestroyed())popup.close();return {ok:false,error:'Не удалось открыть меню расширения.'}}
}
function openExtensionsPopup(rect = null) {
  if (!win || win.isDestroyed()) return;
  if (extensionsPopupWin && !extensionsPopupWin.isDestroyed()) {
    extensionsPopupWin.close();
    return;
  }
  const width = 320;
  const count = extensions.list(getProfileSession(currentCookieProfile).ses).filter(x=>x.enabled).length;
  const height=Math.min(520,Math.max(220,164+Math.min(count,6)*58+(count>6?20:0)));
  const bounds = win.getContentBounds();
  const zoom = win.webContents.getZoomFactor() || 1;
  const right = Number.isFinite(rect?.right) ? rect.right * zoom : bounds.width - 12;
  const bottom = Number.isFinite(rect?.bottom) ? rect.bottom * zoom : chromeHeight;
  const display = screen.getDisplayNearestPoint({ x: bounds.x + right, y: bounds.y + bottom });
  const area = display.workArea;
  const x = Math.max(area.x + 8, Math.min(bounds.x + right - width, area.x + area.width - width - 8));
  const y = Math.max(area.y + 8, Math.min(bounds.y + bottom + 5, area.y + area.height - height - 8));
  extensionsPopupWin = new BrowserWindow({
    parent: win, x: Math.round(x), y: Math.round(y), width, height,
    frame: false, transparent: true, backgroundColor: '#00000000',
    resizable: false, movable: false, minimizable: false, maximizable: false,
    fullscreenable: false, skipTaskbar: true, hasShadow: true,
    webPreferences: { preload: path.join(__dirname, 'ui', 'extensions-popup-preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  const popup = extensionsPopupWin;
  popup.setMenuBarVisibility(false);
  popup.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  popup.on('blur', () => { if (!popup.isDestroyed()) popup.close(); });
  popup.on('closed', () => { if (extensionsPopupWin === popup) extensionsPopupWin = null; });
  popup.loadFile(path.join(__dirname, 'ui', 'extensions-popup.html')).then(() => {
    if (!popup.isDestroyed()) { popup.show(); popup.focus(); }
  }).catch(() => { if (!popup.isDestroyed()) popup.close(); });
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

function newTab(input, profileId = currentCookieProfile) {
  if (!profileList.some(p => p.id === profileId)) return null;
  const entry = getProfileSession(profileId);
  openedProfiles.add(profileId);
  const url = input ? normalizeInput(input) : START_URL;
  const view = new WebContentsView({
    webPreferences: {
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      session: entry.ses,
      preload: path.join(__dirname, 'pagePreload.js')
    }
  });
  const wc = view.webContents;
  const tab = { id: nextId++, profileId, view, title: '', url, loading: false, mainHost: '', requests: new Map(), defaultUA: '', pageAccent: '#000000', favicon: '', lastRightDown: null, lastNativeContextGestureAt: 0, lastMenuShownAt: 0, contextGestureSeq: 0 };
  applyUA(tab);
  if (manual.isActive()) manual.attach(wc);
  else if (store.get().devMode) intercept.attach(wc);
  attachContextMenu(tab);
  tabTools.watchTab(tab);

  wc.on('page-title-updated', (_e, title) => { tab.title = title; sendState(); });
  wc.on('page-favicon-updated', (_e, icons) => {
    const valid = Array.isArray(icons) ? icons.filter(value => typeof value === 'string' && /^(https?:|data:image\/)/i.test(value)) : [];
    const icon = valid.find(value => /\.svg(?:[?#]|$)|data:image\/svg\+xml/i.test(value)) || valid[0] || '';
    if (icon && icon !== tab.favicon) { tab.favicon = icon; sendState(); }
    setRecentIcon(tab, icon);
  });
  wc.on('did-start-loading', () => { tab.loading = true; tab.pageAccent = '#000000'; tab.favicon = ''; tab.loadStartedAt = performance.now(); tab.loadMs = null; sendState(); });
  wc.on('did-stop-loading', () => {
    if (tab.fakeVisibility) setFakeVisibility(tab, tab.fakeVisibility);
    tab.loading = false;
    if (tab.loadStartedAt != null) tab.loadMs = Math.round(performance.now() - tab.loadStartedAt);
    readPageAccent(tab);
    sendState(); if (tab.id === activeId) scheduleRequests();
  });
  wc.on('did-navigate', (_e, u) => {
    if (u !== tab.errorPageUrl) { tab.failedUrl = ''; tab.errorPageUrl = ''; }
    tab.url = u; tab.pendingUrl = ''; trackVisit(tab, u); syncPrivacy(); sendState(); sendRequests(); scheduleTabSave();
  });
  wc.on('did-navigate-in-page', (_e, u, isMainFrame) => { if (!isMainFrame) return; tab.url = u; readPageAccent(tab); sendState(); scheduleTabSave(); });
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
    newTab(target, tab.profileId);
    return { action: 'deny' };
  });

  tabs.push(tab);
  const contentsId = wc.id;
  tabsByContents.set(contentsId, tab);
  wc.once('destroyed', () => { tabsByContents.delete(contentsId); manual.forget(contentsId); });
  if (profileId === currentCookieProfile) switchTab(tab.id);
  else lastActive.set(profileId, tab.id);
  navigateTab(tab, url);
  scheduleTabSave();
  return tab;
}

function navigateTab(tab, url) {
  const wc = tab.view.webContents;
  const serial = tab.navigationSerial = (tab.navigationSerial || 0) + 1;
  const entry = profileSessions.get(tab.profileId);
  entry.ready.then(() => {
    if (!wc.isDestroyed() && tab.navigationSerial === serial) return wc.loadURL(url);
  }, err => {
    if (wc.isDestroyed() || tab.navigationSerial !== serial) return;
    console.error('[profile proxy]', err.message);
    tab.title = 'Ошибка настройки прокси'; tab.loading = false; sendState();
    if (tab.id === activeId && win && !win.isDestroyed()) dialog.showMessageBox(win, { type: 'error', title: 'Sightline', message: 'Не удалось настроить подключение для сессии.', detail: 'Проверьте настройки прокси. Запрос к сайту не был отправлен.' }).catch(() => {});
  }).catch(() => {});
}

function switchTab(id) {
  const next = tabs.find(t => t.id === id);
  if (!next) return;
  if (next.profileId !== currentCookieProfile) { lastActive.set(next.profileId, id); switchProfile(next.profileId); return; }
  const current = activeTab();
  if (current) win.contentView.removeChildView(current.view);
  activeId = id;
  lastActive.set(currentCookieProfile, id);
  scheduleTabSave();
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
  const remaining = profileTabs(tab.profileId);
  if (lastActive.get(tab.profileId) === id) lastActive.set(tab.profileId, remaining[0]?.id);
  if (id === activeId) {
    activeId = null;
    if (!remaining.length) newTab();
    else switchTab(remaining[0].id);
  } else sendState();
  tabSession.save();
}

function layout() {
  const tab = activeTab();
  if (!tab || !win) return;
  const [w, h] = win.getContentSize();
  const top = Math.min(h, Math.ceil(chromeHeight * win.webContents.getZoomFactor()));
  tab.view.setBounds({
    x: 0,
    y: top,
    width: Math.max(0, w - (extensionPanel ? Math.min(PANEL_W,Math.floor(w*.46)) : panelOpen ? PANEL_W : 0)),
    height: Math.max(0, h - top)
  });
  if(extensionPanel&&!extensionPanel.view.webContents.isDestroyed()){const width=Math.min(PANEL_W,Math.floor(w*.46)),view=extensionPanel.view;win.contentView.addChildView(view);view.setBounds({x:w-width,y:top,width,height:Math.max(0,h-top)})}
}

/* ---------- Контекстное меню (ПКМ) ---------- */


// Бета: подмена только JS-признаков видимости страницы. Это не меняет реальный фокус ОС.
function setFakeVisibility(tab, mode) {
  tab.fakeVisibility = mode || null;
  const script = `(() => {
    const mode = ${JSON.stringify(tab.fakeVisibility)};
    const hidden = mode === 'hidden';
    const value = hidden ? 'hidden' : 'visible';
    try {
      Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => value });
      Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => hidden });
      Object.defineProperty(Document.prototype, 'webkitVisibilityState', { configurable: true, get: () => value });
      Object.defineProperty(Document.prototype, 'webkitHidden', { configurable: true, get: () => hidden });
      if (mode) document.dispatchEvent(new Event('visibilitychange'));
    } catch (_) {}
  })()`;
  if (!tab.view.webContents.isDestroyed()) tab.view.webContents.executeJavaScript(script).catch(() => {});
}

function showBrowserContextMenu(tab, p = {}) {
  if (!win || win.isDestroyed() || !tab || tab.view.webContents.isDestroyed()) return;
  const wc = tab.view.webContents;
  const safeUrl = value => typeof value === 'string' && /^https?:\/\//i.test(value) ? value : '';
  const linkURL = safeUrl(p.linkURL);
  const srcURL = safeUrl(p.srcURL);
  const selectionText = String(p.selectionText || '').slice(0, 1000);
  const x = Number.isFinite(p.x) ? p.x : 0;
  const y = Number.isFinite(p.y) ? p.y : 0;
  const internal = tab.url.startsWith(SETTINGS_URL) || tab.url.startsWith(EXTENSIONS_URL);
  const cmd = type => () => wc.send('sl:cmd', { type, x, y });
  const nh = wc.navigationHistory;
  const t = [];
  if (linkURL) t.push(
    { label: 'Открыть ссылку в новой вкладке', click: () => newTab(linkURL, tab.profileId) },
    { label: 'Копировать адрес ссылки', click: () => clipboard.writeText(linkURL) },
    { type: 'separator' });
  if (srcURL) t.push(
    { label: 'Открыть изображение в новой вкладке', click: () => newTab(srcURL, tab.profileId) },
    { label: 'Копировать адрес изображения', click: () => clipboard.writeText(srcURL) },
    { type: 'separator' });
  if (selectionText) t.push(
    { role: 'copy', label: 'Копировать выделенное' },
    { label: 'Найти выделенное в интернете', click: () => newTab('https://duckduckgo.com/?q=' + encodeURIComponent(selectionText), tab.profileId) },
    { type: 'separator' });
  if (p.isEditable) t.push(
    { role: 'cut', label: 'Вырезать' }, { role: 'copy', label: 'Копировать' },
    { role: 'paste', label: 'Вставить' }, { role: 'selectAll', label: 'Выделить всё' }, { type: 'separator' });
  t.push(
    { label: 'Назад', enabled: nh ? nh.canGoBack() : wc.canGoBack(), click: () => (nh || wc).goBack() },
    { label: 'Вперёд', enabled: nh ? nh.canGoForward() : wc.canGoForward(), click: () => (nh || wc).goForward() },
    { label: 'Обновить страницу', click: () => wc.reload() },
    { label: 'Копировать адрес страницы', click: () => clipboard.writeText(tab.url || '') },
    { type: 'separator' });
  if (!internal) t.push({
    label: 'Бета: имитация видимости страницы',
    submenu: [
      { label: 'Показывать сайту, что вкладка активна', type: 'radio', checked: tab.fakeVisibility === 'visible', click: () => setFakeVisibility(tab, 'visible') },
      { label: 'Показывать сайту, что вкладка скрыта', type: 'radio', checked: tab.fakeVisibility === 'hidden', click: () => setFakeVisibility(tab, 'hidden') },
      { type: 'separator' },
      { label: 'Отключить имитацию', type: 'radio', checked: !tab.fakeVisibility, click: () => setFakeVisibility(tab, null) }
    ]
  });
  if (!internal) t.push({
    label: 'Sightline: инструменты страницы',
    submenu: [
      { label: 'Заменить текст…', click: cmd('text') },
      { label: 'Переместить элемент', click: cmd('move') },
      { label: 'Скрыть элемент', click: cmd('hide') },
      { type: 'separator' },
      { label: 'Сбросить все правки этого сайта', click: () => { const h = hostOf(tab.url); const d = store.get(); delete d.edits[h]; store.save(); wc.reload(); } }
    ]
  });
  t.push(
    { label: 'Сведения об элементе', enabled: !restrictTools(tab), click: () => wc.inspectElement(x, y) },
    { label: 'Расширения', click: () => openExtensionsPopup() },
    { label: 'Настройки Sightline', click: openSettings });
  tab.lastMenuShownAt = Date.now();
  const zoom = win.webContents.getZoomFactor();
  Menu.buildFromTemplate(t).popup({ window: win, x: Math.max(0, Math.round(x)), y: Math.max(0, Math.round(y + chromeHeight * zoom)) });
}

function attachContextMenu(tab) {
  const wc = tab.view.webContents;
  wc.on('context-menu', (event, p) => {
    event.preventDefault();
    const now = Date.now();
    // Chromium emits this only when the page did not cancel its own contextmenu.
    // The browser menu therefore remains available with a single right click.
    if (tab.lastRightDown && now - tab.lastRightDown.time <= 260 && Math.hypot(p.x - tab.lastRightDown.x, p.y - tab.lastRightDown.y) <= 32) {
      tab.lastNativeContextGestureAt = tab.lastRightDown.time;
    }
    if (now - tab.lastMenuShownAt < 100) return;
    showBrowserContextMenu(tab, p);
  });
}

/* ---------- Состояние для интерфейса ---------- */

function sendState() {
  if (!win || win.isDestroyed()) return;
  const tab = activeTab();
  const wc = tab ? tab.view.webContents : null;
  const nh = wc && wc.navigationHistory;
  const ses=profileSessions.get(currentCookieProfile)?.ses;
  win.webContents.send('state', {
    tabs: profileTabs().map(t => maskTab(t)
      ? { id: t.id, title: 'Скрытая вкладка', url: '', loading: false, env: null, color: '', favicon: '' }
      : { id: t.id, title: t.title, url: displayUrl(t.url), loading: t.loading, env: envFor(hostOf(t.url)), color: t.color || '', favicon: t.favicon || '' }),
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
    panelOpen,
    extensionPanel:!!extensionPanel,
    pinnedExtensions:ses&&!presentation?extensions.pinned(ses).slice(0,10):[],
    bookmarks: library.getBookmarks(),
    cookieProfiles: profileList.map(p => ({ ...p, count: openedProfiles.has(p.id) ? profileTabs(p.id).length : tabSession.count(p.id) })),
    activeCookieProfile: currentCookieProfile,
    faviconStyle: store.get().faviconStyle === 'mono' ? 'mono' : 'color',
    pageAccent: maskTab(tab) ? '#000000' : (tab?.pageAccent || '#000000')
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
  const key = tab.profileId + "|" + String(env.domain).toLowerCase();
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

function setupRequestTracking(ses) {
  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, callback) => {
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
    if (isHidden(tab) || (tab.id !== activeId && presentation && protectedView(tab))) return finish(false);
    const decision = gate(tab, details, host);
    if (typeof decision === 'boolean') return finish(decision);
    decision.then(finish, () => finish(false));
  });
}

/* ---------- IPC ---------- */

function setupIpc() {
  const isChrome = e => !!win && !win.isDestroyed() && e.sender === win.webContents && e.senderFrame?.url === pathToFileURL(path.join(__dirname, 'ui', 'index.html')).toString();
  ipcMain.on('open-settings', e => { if (isChrome(e)) openSettings(); });
  ipcMain.on('open-gmail', e => { if (isChrome(e)) openGmail(); });
  ipcMain.on('open-extensions', e => { if (isChrome(e)) openExtensions(); });
  ipcMain.on('open-extensions-popup', (e, rect) => { if (isChrome(e)) openExtensionsPopup(rect); });
  ipcMain.on('ext:toolbar-open',async(e,id,rect)=>{if(!isChrome(e))return;const r=await openExtensionActionPopup(id,rect,true);if(!r.ok&&win&&!win.isDestroyed())dialog.showMessageBox(win,{type:'info',title:'Расширения',message:r.error}).catch(()=>{})});
  ipcMain.on('ext:panel-close',e=>{if(isChrome(e))closeExtensionPanel()});
  const handleStorePageAction = async (e, action) => {
    const tab = tabsByContents.get(e.sender.id);
    const frameUrl = e.senderFrame?.url || '';
    if (!win || win.isDestroyed() || !tab || !['chromewebstore.google.com', 'chrome.google.com'].includes(hostOf(frameUrl)) || !['chromewebstore.google.com', 'chrome.google.com'].includes(hostOf(tab.url)) || !tab.url.startsWith('https://')) return;
    const id = extensions.parseId(tab.url);
    if (!id) return;
    let result;
    if (action === 'install') {
      const existing = extensions.list().find(item => item.id === id);
      result = existing ? await extensions.setEnabled(id, true) : await extensions.install(id);
    } else {
      const picked = await dialog.showSaveDialog(win, { title: 'Скачать расширение из Chrome Web Store', defaultPath: extensions.suggestedFilename(id),
        filters: [{ name: 'Chrome extension', extensions: ['crx'] }] });
      result = picked.canceled || !picked.filePath ? { ok: false, cancelled: true } : await extensions.downloadFile(id, picked.filePath);
    }
    if (!e.sender.isDestroyed()) e.sender.send('ext:store-action-result', { action, ...result });
    sendState();
  };
  ipcMain.on('ext:store-install', (e) => { handleStorePageAction(e, 'install').catch(err => { if (!e.sender.isDestroyed()) e.sender.send('ext:store-action-result', { action: 'install', ok: false, error: err.message }); }); });
  ipcMain.on('ext:store-download', (e) => { handleStorePageAction(e, 'download').catch(err => { if (!e.sender.isDestroyed()) e.sender.send('ext:store-action-result', { action: 'download', ok: false, error: err.message }); }); });

  ipcMain.on('sl:page-accent', (e, color) => {
    const tab = tabsByContents.get(e.sender.id);
    if (!tab || typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) return;
    if (tab.pageAccent !== color) { tab.pageAccent = color.toLowerCase(); if (tab.id === activeId) sendState(); }
  });
  ipcMain.on('sl:context-down', (e, payload) => {
    const tab = tabsByContents.get(e.sender.id);
    if (!tab || !payload || !Number.isFinite(payload.x) || !Number.isFinite(payload.y)) return;
    const now = Date.now();
    const point = { x: payload.x, y: payload.y };
    const doubled = isDoubleRightClick(tab.lastRightDown, point, now, 650, 32);
    tab.lastRightDown = { time: now, ...point };
    if (!doubled) return;
    const seq = ++tab.contextGestureSeq;
    setTimeout(() => {
      if (tab.contextGestureSeq !== seq || tab.view.webContents.isDestroyed()) return;
      // A native context-menu event for this same gesture means the browser
      // menu has already appeared. Otherwise the page swallowed both clicks.
      if (tab.lastNativeContextGestureAt === now) return;
      showBrowserContextMenu(tab, payload);
    }, 140);
  });
  ipcMain.on('chrome:height', (e, height) => {
    if (!isChrome(e) || !Number.isFinite(height) || height < 50 || height > 300) return;
    chromeHeight = height;
    layout();
  });
  ipcMain.on('profile:menu', (e, x, y) => {
    if (!isChrome(e)) return;
    const edit = id => { if (win && !win.isDestroyed()) win.webContents.send('profile:edit', id); };
    const menu = Menu.buildFromTemplate([
      ...profileList.map(p => ({
        label: p.name.replace(/&/g, '&&') + '  ·  ' + (openedProfiles.has(p.id) ? profileTabs(p.id).length : tabSession.count(p.id)),
        type: 'radio', checked: p.id === currentCookieProfile,
        click: () => switchProfile(p.id)
      })),
      { type: 'separator' },
      { label: 'Создать сессию…', enabled: profileList.length < 40, click: () => edit(null) },
      { label: 'Название и цвет текущей сессии…', click: () => edit(currentCookieProfile) }
    ]);
    const [w, h] = win.getContentSize();
    const zoom = win.webContents.getZoomFactor();
    const position = Number.isFinite(x) && Number.isFinite(y) ? {
      x: Math.max(0, Math.min(w - 1, Math.round(x * zoom))),
      y: Math.max(0, Math.min(h - 1, Math.round(y * zoom)))
    } : {};
    menu.popup({ window: win, ...position, callback: () => {
      if (win && !win.isDestroyed()) win.webContents.send('profile:menu-closed');
    } });
  });
  ipcMain.on('profile:set', (e, id) => { if (isChrome(e)) switchProfile(id); });
  ipcMain.on('profile:save', (e, id, name, color) => {
    if (!isChrome(e)) return;
    try {
      const changed = profiles.change(profileList, id, name, color);
      store.saveNow({ ...store.get(), browserProfiles: changed.list });
      profileList = changed.list;
      if (id === null) switchProfile(changed.profile.id); else sendState();
      e.sender.send('profile:result', { ok: true });
    } catch (err) { e.sender.send('profile:result', { ok: false, error: err.message }); }
  });
  ipcMain.on('updates:check', e => {
    if (win && e.sender === win.webContents) updater.check(true);
  });

  ipcMain.on('sl:notification', e => {
    const tab = tabsByContents.get(e.sender.id);
    if (tab && e.senderFrame && permissions.isAllowed(e.senderFrame.url, 'notifications', tab.profileId)) signalTaskbarNotification();
  });

  ipcMain.on('sl:page-config', e => {
    const frame = e.senderFrame;
    const url = frame ? frame.url : '';
    const host = hostOf(url);
    e.returnValue = {
      isSettings: url === SETTINGS_URL,
      isExtensions: url === EXTENSIONS_URL,
      isGmail: url === GMAIL_URL,
      isChromeWebStore: (() => { try { const u = new URL(url); return u.protocol === 'https:' && ['chromewebstore.google.com', 'chrome.google.com'].includes(u.hostname); } catch (_) { return false; } })(),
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

  ipcMain.handle('google:status', e => ((isSettingsSender(e) || isGmailSender(e)) ? googleAuth.status() : null));
  ipcMain.handle('google:profiles', e => (isSettingsSender(e) ? googleAuth.profiles() : []));
  ipcMain.handle('google:connect', async (e, clientId, profileDirectory) => {
    if (!isSettingsSender(e)) return { ok: false, error: 'Недостаточно прав.' };
    try {
      const result = await googleAuth.connect(clientId, profileDirectory);
      if (win && !win.isDestroyed()) { win.show(); win.focus(); }
      return result;
    } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('google:disconnect', async e => (isSettingsSender(e) ? googleAuth.disconnect() : { ok: false }));
  ipcMain.handle('google:open-console', async (e, page) => {
    if (!isSettingsSender(e)) return { ok: false };
    const url = page === 'api' ? 'https://console.cloud.google.com/apis/library/gmail.googleapis.com' : 'https://console.cloud.google.com/auth/clients';
    try { await shell.openExternal(url); return { ok: true }; } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('google:open-mail', e => {
    if (!isSettingsSender(e)) return { ok: false };
    openGmail(); return { ok: true };
  });
  ipcMain.handle('gmail:list', async e => {
    if (!isGmailSender(e)) return { ok: false, error: 'Недостаточно прав.' };
    try { return { ok: true, ...(await gmailApi.list(25)) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('gmail:get', async (e, id) => {
    if (!isGmailSender(e) || typeof id !== 'string' || id.length > 200) return { ok: false, error: 'Недостаточно прав.' };
    try { return { ok: true, message: await gmailApi.get(id) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('gmail:send', async (e, message) => {
    if (!isGmailSender(e) || !message || typeof message !== 'object') return { ok: false, error: 'Недостаточно прав.' };
    try { return await gmailApi.send(message); }
    catch (err) { return { ok: false, error: err.message }; }
  });

  ipcMain.handle('cfg:get', e => {
    if (!isSettingsSender(e)) return null;
    const d = store.get();
    return JSON.parse(JSON.stringify({
      ...d, edits: undefined, recent: undefined,
      googleOAuth: { clientId: d.googleOAuth?.clientId || '', connected: !!d.googleOAuth?.refreshTokenEnc, email: d.googleOAuth?.email || '', profileDirectory: d.googleOAuth?.profileDirectory || 'Default' },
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
      ...d, googleOAuth: { ...(d.googleOAuth || {}), clientId: String(inc.googleOAuth?.clientId || '').trim() }, proxy: proxyConfig, devMode: !!inc.devMode, faviconStyle: inc.faviconStyle === 'mono' ? 'mono' : 'color', rules: inc.rules || [], protected: inc.protected || [],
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
      try { await Promise.all([proxy.apply({ closeConnections: true }), ...[...profileSessions.values()].map(entry => { entry.ready=entry.ready.catch(()=>{}).then(async()=>{if(proxyConfig.mode==='direct'){await proxy.apply({ses:entry.ses,closeConnections:true});await extensions.applyProxyPolicy(entry.ses)}else{await extensions.applyProxyPolicy(entry.ses);await proxy.apply({ses:entry.ses,closeConnections:true})}}); return entry.ready; })]); }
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
  ipcMain.handle('ext-popup:list', e => (isExtensionsPopupSender(e) ? extensions.list(getProfileSession(currentCookieProfile).ses) : []));
  ipcMain.handle('ext-popup:pin', (e, id, pinned) => (isExtensionsPopupSender(e) ? extensions.setPinned(id, !!pinned) : { ok: false }));
  ipcMain.handle('ext-popup:toggle', (e, id, enabled) => (isExtensionsPopupSender(e) ? extensions.setEnabled(id, !!enabled) : { ok: false }));
  ipcMain.handle('ext-popup:remove', (e, id) => (isExtensionsPopupSender(e) ? extensions.remove(id) : { ok: false }));
  ipcMain.handle('ext-popup:open', async (e, id, rect) => (isExtensionsPopupSender(e) ? await openExtensionActionPopup(id, rect) : { ok: false }));
  ipcMain.handle('ext-popup:panel',(e,id)=>isExtensionsPopupSender(e)?openExtensionPanel(id):{ok:false});
  ipcMain.on('ext-popup:manage', e => { if (isExtensionsPopupSender(e)) { if (extensionsPopupWin && !extensionsPopupWin.isDestroyed()) extensionsPopupWin.close(); openExtensions(); } });
  ipcMain.on('ext-popup:add', e => { if (isExtensionsPopupSender(e)) { if (extensionsPopupWin && !extensionsPopupWin.isDestroyed()) extensionsPopupWin.close(); newTab('https://chromewebstore.google.com/category/extensions'); } });
  ipcMain.handle('ext:list', e => (isExtensionManagerSender(e) ? extensions.list(e.sender.session) : []));
  ipcMain.handle('ext:install', (e, input) => (isExtensionManagerSender(e) ? extensions.install(input) : { ok: false }));
  ipcMain.handle('ext:pick-file', async e => {
    if (!isExtensionManagerSender(e) || !win || win.isDestroyed()) return { ok: false };
    const picked = await dialog.showOpenDialog(win, { title: 'Выберите файл расширения', properties: ['openFile'],
      filters: [{ name: 'Расширения Chrome', extensions: ['crx', 'zip'] }] });
    if (picked.canceled || !picked.filePaths[0]) return { ok: false, cancelled: true };
    return extensions.installFile(picked.filePaths[0]);
  });
  ipcMain.handle('ext:pick-folder', async e => {
    if (!isExtensionManagerSender(e) || !win || win.isDestroyed()) return { ok: false };
    const picked = await dialog.showOpenDialog(win, { title: 'Выберите распакованную папку расширения', properties: ['openDirectory'] });
    if (picked.canceled || !picked.filePaths[0]) return { ok: false, cancelled: true };
    return extensions.installDirectory(picked.filePaths[0]);
  });
  ipcMain.handle('ext:download', async (e, input) => {
    if (!isExtensionManagerSender(e) || !win || win.isDestroyed()) return { ok: false };
    const picked = await dialog.showSaveDialog(win, { title: 'Скачать расширение', defaultPath: extensions.suggestedFilename(input),
      filters: [{ name: 'Архив расширения', extensions: ['crx', 'zip'] }] });
    if (picked.canceled || !picked.filePath) return { ok: false, cancelled: true };
    return extensions.downloadFile(input, picked.filePath);
  });
  ipcMain.handle('ext:toggle', (e, id, on) => (isExtensionManagerSender(e) ? extensions.setEnabled(id, !!on) : { ok: false }));
  ipcMain.handle('ext:remove', (e, id) => (isExtensionManagerSender(e) ? extensions.remove(id) : { ok: false }));
  ipcMain.handle('ext:reload',(e,id)=>isExtensionManagerSender(e)?extensions.reload(id,e.sender.session):{ok:false});
  ipcMain.handle('ext:check',(e,id)=>isExtensionManagerSender(e)?extensions.checkWorker(id,e.sender.session):{ok:false});
  ipcMain.handle('ext:pin',(e,id,value)=>isExtensionManagerSender(e)?extensions.setPinned(id,!!value):{ok:false});
  ipcMain.handle('ext:grant',async(e,id,group,value)=>{
    if(!isExtensionManagerSender(e))return {ok:false};const ses=e.sender.session;
    if(value){const labels={cookies:'Чтение и изменение обычных cookies разрешённых сайтов (без HttpOnly)',browsingData:'Удаление данных указанных сайтов',proxy:'Изменение подключения текущей сессии',sidePanel:'Управление боковой панелью'};
      if(!Object.hasOwn(labels,group))return {ok:false};const item=extensions.list(ses).find(x=>x.id===id&&x.permissions.includes(group));if(!item)return {ok:false};
      const r=await dialog.showMessageBox(win,{type:'warning',title:'Разрешение расширения',message:'Разрешить «'+item.name+'»?',detail:labels[group]+'. Разрешение только в выбранной сессии. Доверяйте источнику расширения.',buttons:['Отмена','Разрешить'],defaultId:0,cancelId:0});if(r.response!==1)return {ok:false,cancelled:true};
    }
    return extensions.grantPermission(id,ses,group,!!value);
  });
  ipcMain.handle('ext:open',(e,id,kind)=>{
    if(!isExtensionManagerSender(e)||e.sender.session!==getProfileSession(currentCookieProfile).ses)return {ok:false,error:'Сессия сменилась.'};
    if(kind==='panel')return openExtensionPanel(id);
    if(kind==='options'){const url=extensions.getOptionsUrl(id,e.sender.session);if(!url)return {ok:false,error:'Нет страницы настроек.'};newTab(url,currentCookieProfile);return {ok:true}}
    return openExtensionActionPopup(id,null,true);
  });

  const TAB_COLORS = [['Без цвета', ''], ['Оранжевый', '#ff7a1a'], ['Красный', '#ef5350'], ['Жёлтый', '#fbc02d'],
    ['Зелёный', '#66bb6a'], ['Голубой', '#29b6f6'], ['Синий', '#5c6bc0'], ['Фиолетовый', '#ab47bc'], ['Розовый', '#ec407a'], ['Белый', '#ffffff']];
  ipcMain.on('tab:move', (e, id, index) => {
    if (!win || e.sender !== win.webContents || !Number.isInteger(index)) return;
    const own = profileTabs();
    const from = own.findIndex(t => t.id === id);
    if (from < 0) return;
    const [t] = own.splice(from, 1);
    own.splice(Math.max(0, Math.min(index, own.length)), 0, t);
    let i = 0; tabs = tabs.map(t => t.profileId === currentCookieProfile ? own[i++] : t);
    sendState(); tabSession.save();
  });
  ipcMain.on('tab:menu', (e, id) => {
    if (!win || e.sender !== win.webContents) return;
    const tab = profileTabs().find(t => t.id === id);
    if (!tab) return;
    Menu.buildFromTemplate([
      ...TAB_COLORS.map(([label, color]) => ({ label, type: 'radio', checked: (tab.color || '') === color,
        click: () => { tab.color = color; sendState(); tabSession.save(); } })),
      { type: 'separator' },
      { label: 'Закрыть вкладку', click: () => closeTab(id) }
    ]).popup({ window: win });
  });
  ipcMain.handle('log:get', e => (isSettingsSender(e) ? intercept.log : []));
  ipcMain.handle('log:clear', e => { if (isSettingsSender(e)) intercept.clear(); return true; });

  ipcMain.on('perm:menu', e => { if (win && e.sender === win.webContents) permissions.showMenu(win, activeTab()); });
  ipcMain.on('tab:new', e => { if (isChrome(e)) newTab(); });
  ipcMain.on('presentation:toggle', e => {
    if (win && e.sender === win.webContents) togglePresentation();
  });
  ipcMain.on('tab:close', (e, id) => { if (isChrome(e) && profileTabs().some(t => t.id === id)) closeTab(id); });
  ipcMain.on('tab:switch', (e, id) => { if (isChrome(e) && profileTabs().some(t => t.id === id)) switchTab(id); });
  ipcMain.on('nav:go', (e, text) => {
    if (!isChrome(e)) return;
    const tab = activeTab();
    if (tab) navigateTab(tab, normalizeInput(text));
  });
  ipcMain.on('nav:back', e => {
    if (!isChrome(e)) return;
    const tab = activeTab(); if (!tab) return;
    const wc = tab.view.webContents;
    (wc.navigationHistory || wc).goBack();
  });
  ipcMain.on('nav:forward', e => {
    if (!isChrome(e)) return;
    const tab = activeTab(); if (!tab) return;
    const wc = tab.view.webContents;
    (wc.navigationHistory || wc).goForward();
  });
  ipcMain.on('nav:reload', e => {
    if (!isChrome(e)) return;
    const tab = activeTab(); if (tab) tab.view.webContents.reload();
  });
  ipcMain.on('panel:toggle', e => {
    if (!isChrome(e)) return;
    if(extensionPanel)closeExtensionPanel();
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
    ['extensions', 'Расширения', '', openExtensions],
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
        { label: 'Расширения', click: openExtensions },
        { label: 'Gmail', click: openGmail },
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
  chromeHeight = DEFAULT_CHROME_H;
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
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.on('resize', layout);
  win.on('focus', clearTaskbarNotification);
  win.webContents.once('did-finish-load', () => {
    win.webContents.setZoomFactor(1);
    switchProfile(currentCookieProfile);
    if (app.isPackaged) updater.check(false);
  });
  win.on('close', () => { closeExtensionViews();tabSession.save(); manual.shutdown(); if (playerWin && !playerWin.isDestroyed()) playerWin.destroy(); if (extensionsPopupWin && !extensionsPopupWin.isDestroyed()) extensionsPopupWin.destroy(); if (extensionActionPopupWin && !extensionActionPopupWin.isDestroyed()) extensionActionPopupWin.destroy(); });
  win.on('closed', () => { clearTimeout(tabSaveTimer); win = null; for (const tab of tabs) { try { if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close(); } catch (_) {} } });
}

app.whenReady().then(async () => {
  if (process.platform === 'win32') app.setAppUserModelId('com.sightline.browser');   // чтобы закрепление на панели задач не терялось
  store.load();
  profileList = profiles.normalize(store.get().browserProfiles);
  currentCookieProfile = profileList.some(p => p.id === store.get().activeProfileId) ? store.get().activeProfileId : profileList[0].id;
  cookieKeeper.start();
  // Разрешения сайтов запрещены по умолчанию: обработчик ставится до открытия первой вкладки.
  permissions.init({ onChange: () => sendState() });
  library.init({ getWindow: () => win, openUrl: url => newTab(url), onNotification: signalTaskbarNotification });
  findBar.init({ getWindow: () => win, getActiveWC: activeWC });
  tabTools.init({ getActiveWC: activeWC, newTab: (url, id) => newTab(url, id), getProfileId: () => currentCookieProfile, refresh: () => sendState(), library,
    skipUrl: url => !!envFor(hostOf(url)) });   // защищённые сайты не попадают в историю и список закрытых вкладок
  palette.init({ getWindow: () => win, getTabs: () => profileTabs().filter(t => !maskTab(t)), switchTab: id => switchTab(id), go: text => newTab(text), commands: paletteCommands });
  tabSession.init({
    getProfileIds: () => profileList.map(p => p.id),
    isOpened: id => openedProfiles.has(id),
    getTabs: id => profileTabs(id),
    getActiveId: id => lastActive.get(id),
    newTab: (url, id) => newTab(url, id),
    switchTab: id => switchTab(id),
    refresh: () => sendState(),
    // Защищённые сайты в файл сеанса не попадают.
    skip: tab => [tab.url, tab.pendingUrl, tab.failedUrl].some(url => !!envFor(hostOf(url)))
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
  extensions.configure({ipcMain,onChange:sendState,closeViews:closeExtensionViews});
  buildMenu();
  setupIpc();
  setupRequestTracking(session.defaultSession);
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) { tabs = []; activeId = null; openedProfiles.clear(); lastActive.clear(); createWindow(); } });
}).catch(err => {
  console.error('[Sightline startup]', err);
  dialog.showErrorBox('Не удалось запустить Sightline', err.message);
  app.quit();
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
