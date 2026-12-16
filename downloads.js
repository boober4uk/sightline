// Загрузки: всплывающая панель (прогресс, скорость, пауза, перетаскивание файла) и проверка в VirusTotal.
// Приватность: в VirusTotal уходит только SHA-256 хэш (сам файл НЕ загружается) и ваш API-ключ.
// Без ключа проверка не делает никаких запросов. Скачанные файлы браузер сам не открывает: только по вашему клику.
const { app, session, safeStorage, net, shell, BrowserWindow, ipcMain, dialog, nativeImage } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const VT_URL = 'https://www.virustotal.com/api/v3/files/';
const MAX_ITEMS = 30;
const PANEL_W = 420;
// Запасной значок для перетаскивания, пока система не отдала значок файла.
const FALLBACK_ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAXElEQVR4nGMUF5f6zzCAgGkgLR91wKBwAAshBS+SKbdEYi5uucEfAjCAzxe4ADGhN+AhMOqAUQeMOmDUAaMOGHXAqANGHTDgDiC6SUaNxik2MOAhwDjaNxzxDgAAhioIHjj0dlcAAAAASUVORK5CYII=';
// Такие файлы запускают код: перед открытием просим подтверждение.
const RISKY = /\.(exe|msi|bat|cmd|com|scr|ps1|vbs|vbe|js|jse|wsf|jar|lnk|reg|hta|appimage|sh|deb|rpm|dmg|pkg)$/i;

const items = [];           // новые сверху
let nextId = 1, cfgCache = null, ctx = { onChange() {}, getWindow: () => null, alert() {} };
let queue = Promise.resolve();
let panel = null, lastClosed = 0, dragUntil = 0, pushTimer = null, openSettingsCb = () => {};

/* ---------- Настройки (свой файл, чтобы не трогать общий store) ---------- */
const cfgFile = () => path.join(app.getPath('userData'), 'downloads-settings.json');
function loadCfg() {
  if (cfgCache) return cfgCache;
  try { cfgCache = JSON.parse(fs.readFileSync(cfgFile(), 'utf8')); } catch (_) { cfgCache = {}; }
  if (typeof cfgCache.vtEnabled !== 'boolean') cfgCache.vtEnabled = true;   // по умолчанию включено, но без ключа ничего не отправляется
  return cfgCache;
}
function getKey() {
  const c = loadCfg();
  if (!c.keyEnc || !safeStorage.isEncryptionAvailable()) return '';
  try { return safeStorage.decryptString(Buffer.from(c.keyEnc, 'base64')); } catch (_) { return ''; }
}
const publicCfg = () => ({ vtEnabled: loadCfg().vtEnabled, hasKey: !!getKey(), canStoreKey: safeStorage.isEncryptionAvailable() });
function setCfg(inc) {
  const c = loadCfg();
  if (typeof inc.vtEnabled === 'boolean') c.vtEnabled = inc.vtEnabled;
  if (inc.clearKey) delete c.keyEnc;
  else if (typeof inc.key === 'string' && inc.key.trim()) {
    const key = inc.key.trim();
    if (!/^[A-Za-z0-9]{32,128}$/.test(key)) return { ok: false, error: 'Ключ VirusTotal выглядит неверно: ожидаются латинские буквы и цифры.' };
    if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: 'В системе нет шифрования для хранения ключа.' };
    c.keyEnc = safeStorage.encryptString(key).toString('base64');
  }
  try { fs.writeFileSync(cfgFile(), JSON.stringify(c)); } catch (_) { return { ok: false, error: 'Не удалось записать настройки загрузок.' }; }
  ctx.onChange();
  return { ok: true, cfg: publicCfg() };
}

/* ---------- Проверка VirusTotal ---------- */
function sha256(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', d => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex')));
  });
}

async function scan(it) {
  const key = getKey();
  if (!loadCfg().vtEnabled || !key) { it.vt = { state: 'off' }; return; }
  it.vt = { state: 'checking' }; changed();
  try {
    const hash = await sha256(it.path);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    let r;
    try { r = await net.fetch(VT_URL + hash, { headers: { 'x-apikey': key, accept: 'application/json' }, signal: ctl.signal }); }
    finally { clearTimeout(timer); }
    if (r.status === 404) it.vt = { state: 'unknown', hash };
    else if (r.status === 401 || r.status === 403) it.vt = { state: 'error', note: 'ключ не принят', hash };
    else if (r.status === 429) it.vt = { state: 'error', note: 'лимит запросов VirusTotal', hash };
    else if (!r.ok) it.vt = { state: 'error', note: 'ответ ' + r.status, hash };
    else {
      const j = await r.json();
      const s = (j && j.data && j.data.attributes && j.data.attributes.last_analysis_stats) || {};
      const total = Object.values(s).reduce((n, x) => n + (Number(x) || 0), 0);
      it.vt = { state: s.malicious > 0 ? 'malicious' : s.suspicious > 0 ? 'suspicious' : 'clean',
        malicious: s.malicious || 0, suspicious: s.suspicious || 0, total, hash };
    }
  } catch (_) { it.vt = { state: 'error', note: 'нет связи с VirusTotal' }; }
  changed();
  if (it.vt.state === 'malicious' || it.vt.state === 'suspicious') ctx.alert(it);
}

function vtLabel(vt) {
  if (!vt || vt.state === 'off') return '';
  return ({
    checking: 'VirusTotal: проверяется…',
    clean: `VirusTotal: угроз нет (0 из ${vt.total}). Это снижает риск, но не гарантирует безопасность`,
    suspicious: `VirusTotal: подозрительно (${vt.suspicious} из ${vt.total}). Не открывайте файл`,
    malicious: `VirusTotal: найдена угроза (${vt.malicious} из ${vt.total}). Не открывайте файл`,
    unknown: 'VirusTotal: файл не знаком базе. Это не значит, что он безопасен',
    error: 'VirusTotal: не удалось проверить (' + (vt.note || 'ошибка') + ')'
  })[vt.state] || '';
}

/* ---------- События загрузок ---------- */
const attached = new WeakSet();
function attach(ses = session.defaultSession) {
  if (attached.has(ses)) return;
  attached.add(ses);
  ses.on('will-download', (_e, item) => {
    const it = { id: nextId++, ref: item, name: item.getFilename(), total: item.getTotalBytes(), received: 0, state: 'progressing',
      paused: false, speed: 0, lastT: Date.now(), lastB: 0, path: '', icon: null, vt: null };
    items.unshift(it); if (items.length > MAX_ITEMS) items.length = MAX_ITEMS;
    item.on('updated', (_ev, state) => {
      it.received = item.getReceivedBytes(); it.total = item.getTotalBytes(); it.paused = item.isPaused();
      if (state === 'interrupted') it.state = 'interrupted';
      const now = Date.now(), dt = (now - it.lastT) / 1000;
      if (dt >= 0.5) {
        const inst = Math.max(0, (it.received - it.lastB) / dt);
        it.speed = it.speed ? it.speed * 0.6 + inst * 0.4 : inst;   // сглаживаем скачки скорости
        it.lastT = now; it.lastB = it.received;
      }
      changed();
    });
    item.once('done', (_ev, state) => {
      it.state = state; it.paused = false; it.speed = 0; it.path = item.getSavePath(); it.name = path.basename(it.path || it.name);
      it.received = state === 'completed' ? (it.total || it.received) : it.received;
      it.ref = null;
      if (state === 'completed' && it.path) {
        app.getFileIcon(it.path).then(img => { it.icon = img; }).catch(() => {});
        // Проверки идут по очереди: у бесплатного ключа VirusTotal малый лимит запросов в минуту.
        queue = queue.then(() => scan(it)).catch(() => {});
      }
      changed();
    });
  });
}

/* ---------- Данные для интерфейса ---------- */
const status = () => ({
  active: items.filter(i => i.state === 'progressing' && !i.paused).length,
  alert: items.some(i => i.vt && (i.vt.state === 'malicious' || i.vt.state === 'suspicious')),
  count: items.length
});

const view = it => ({
  id: it.id, name: it.name, received: it.received, total: it.total, speed: it.speed,
  state: it.state === 'progressing' && it.paused ? 'paused' : it.state,
  canResume: !!it.ref && (it.paused || (it.state === 'interrupted' && it.ref.canResume())),
  vt: it.vt ? { state: it.vt.state, label: vtLabel(it.vt) } : null
});

function changed() {
  ctx.onChange();
  if (!panel || panel.isDestroyed() || pushTimer) return;
  pushTimer = setTimeout(() => { pushTimer = null; push(); }, 300);   // не чаще трёх раз в секунду
}
function push() {
  if (panel && !panel.isDestroyed()) panel.webContents.send('dl:list', items.map(view));
}

/* ---------- Всплывающая панель ---------- */
const isPanelSender = e => !!panel && !panel.isDestroyed() && e.sender === panel.webContents;

function showMenu(win, openSettings) {
  if (panel && !panel.isDestroyed()) { panel.close(); return; }     // повторный клик по кнопке закрывает панель
  if (Date.now() - lastClosed < 250 || !win || win.isDestroyed()) return;   // панель только что закрылась из-за клика по кнопке
  openSettingsCb = openSettings || (() => {});
  const cb = win.getContentBounds();
  panel = new BrowserWindow({
    parent: win, width: PANEL_W, height: 200, x: cb.x + cb.width - PANEL_W - 10, y: cb.y + 84, show: false,
    frame: false, resizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, backgroundColor: '#0b0b0c',
    title: 'Загрузки',
    webPreferences: { preload: path.join(__dirname, 'ui', 'downloads-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  const wc = panel.webContents;
  wc.on('will-navigate', e => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  panel.setMenuBarVisibility(false);
  panel.loadFile(path.join(__dirname, 'ui', 'downloads.html')).catch(() => {});
  wc.once('did-finish-load', () => { push(); });
  panel.once('ready-to-show', () => panel && !panel.isDestroyed() && panel.show());
  // Как в Chrome: панель закрывается при клике мимо. Во время перетаскивания файла не закрываем.
  panel.on('blur', () => { if (panel && !panel.isDestroyed() && Date.now() > dragUntil) panel.close(); });
  panel.on('closed', () => { panel = null; lastClosed = Date.now(); });
}

function find(id) { return items.find(i => i.id === id); }

async function openFile(it) {
  if (!it || it.state !== 'completed' || !it.path) return;
  if (RISKY.test(it.path) || (it.vt && ['malicious', 'suspicious'].includes(it.vt.state))) {
    const r = await dialog.showMessageBox(panel && !panel.isDestroyed() ? panel : ctx.getWindow(), {
      type: 'warning', buttons: ['Отмена', 'Всё равно открыть'], defaultId: 0, cancelId: 0, title: 'Открыть файл?',
      message: 'Файл «' + it.name + '» может запускать код',
      detail: 'Открывайте только то, чему доверяете. Проверка снижает риск, но не гарантирует безопасность.' });
    if (r.response !== 1) return;
  }
  const err = await shell.openPath(it.path);
  if (err) dialog.showErrorBox('Не удалось открыть файл', err);
}

function setup() {
  ipcMain.on('dl:cmd', (e, name, id) => {
    if (!isPanelSender(e)) return;
    const it = find(id);
    if (name === 'settings') { panel.close(); return openSettingsCb(); }
    if (name === 'clear') { for (let i = items.length - 1; i >= 0; i--) if (items[i].state !== 'progressing') items.splice(i, 1); return changed(); }
    if (!it) return;
    if (name === 'pause' && it.ref) { try { it.ref.pause(); it.paused = true; } catch (_) {} }
    else if (name === 'resume' && it.ref) { try { if (it.ref.canResume()) { it.ref.resume(); it.paused = false; it.state = 'progressing'; } } catch (_) {} }
    else if (name === 'cancel' && it.ref) { try { it.ref.cancel(); } catch (_) {} }
    else if (name === 'open') return openFile(it);
    else if (name === 'folder' && it.path) shell.showItemInFolder(it.path);
    else if (name === 'remove' && !it.ref) items.splice(items.indexOf(it), 1);
    changed();
  });
  // Перетаскивание готового файла из панели в папку или другое окно.
  ipcMain.on('dl:drag', (e, id) => {
    if (!isPanelSender(e)) return;
    const it = find(id);
    if (!it || it.state !== 'completed' || !it.path || !fs.existsSync(it.path)) return;
    dragUntil = Date.now() + 5000;
    const icon = it.icon && !it.icon.isEmpty() ? it.icon : nativeImage.createFromDataURL(FALLBACK_ICON);
    e.sender.startDrag({ file: it.path, icon });
  });
  ipcMain.on('dl:size', (e, h) => {
    if (!isPanelSender(e) || !Number.isFinite(h)) return;
    const [w, ch] = panel.getContentSize();
    const next = Math.round(Math.min(520, Math.max(120, h)));
    if (next !== ch) panel.setContentSize(w, next);
  });
}

function init(c) { ctx = Object.assign(ctx, c); attach(); setup(); }
module.exports = { attach, init, status, showMenu, publicCfg, setCfg };
