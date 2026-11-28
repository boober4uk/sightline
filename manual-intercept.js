const { BrowserWindow, app, ipcMain } = require('electron');
const path = require('path');

const ALL_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const DEFAULTS = { methods: ['POST', 'PUT', 'PATCH', 'DELETE'], pages: true, api: true, other: false, domains: [] };
const MAX_BODY = 5 * 1024 * 1024;

let hooks = null;
let cfg = { ...DEFAULTS };
let active = false;
let editor = null;
let quitting = false;
let seq = 0;
const pending = new Map();
const attached = new Map();

function sanitize(c) {
  c = c && typeof c === 'object' ? c : {};
  const methods = Array.isArray(c.methods) ? ALL_METHODS.filter(m => c.methods.includes(m)) : DEFAULTS.methods;
  const domains = Array.isArray(c.domains)
    ? [...new Set(c.domains.map(x => String(x).trim().toLowerCase()).filter(Boolean))].slice(0, 100) : [];
  const flag = (v, d) => (typeof v === 'boolean' ? v : d);
  return { methods, pages: flag(c.pages, true), api: flag(c.api, true), other: flag(c.other, false), domains };
}

const init = h => { hooks = h; app.on('before-quit', () => { quitting = true; }); };
const configure = c => { cfg = sanitize(c); };
const isActive = () => active;
const status = () => ({ active, pending: pending.size });
const refresh = () => { try { hooks.refresh(); } catch (_) {} pushQueue(); };

function groupOf(type) {
  if (type === 'Document') return 'pages';
  if (type === 'XHR' || type === 'Fetch') return 'api';
  return 'other';
}
function shouldHold(p) {
  const r = p.request;
  if (!cfg.methods.includes(String(r.method).toUpperCase())) return false;
  if (!/^https?:\/\//i.test(r.url)) return false;
  if (!cfg[groupOf(p.resourceType)]) return false;
  if (cfg.domains.length) {
    let host = '';
    try { host = new URL(r.url).hostname.toLowerCase(); } catch (_) { return false; }
    if (!cfg.domains.some(d => host === d || host.endsWith('.' + d))) return false;
  }
  return true;
}

function readBody(p) {
  const r = p.request;
  if (!r.hasPostData && !r.postData && !r.postDataEntries) return { kind: 'none', text: '' };
  let buf = null;
  if (Array.isArray(r.postDataEntries) && r.postDataEntries.length) {
    if (r.postDataEntries.every(x => typeof x.bytes === 'string')) {
      buf = Buffer.concat(r.postDataEntries.map(x => Buffer.from(x.bytes, 'base64')));
    }
  } else if (typeof r.postData === 'string') buf = Buffer.from(r.postData, 'utf8');
  if (!buf || buf.length > MAX_BODY) return { kind: 'binary', text: '' };
  try { return { kind: 'text', text: new TextDecoder('utf-8', { fatal: true }).decode(buf) }; }
  catch (_) { return { kind: 'binary', text: '' }; }
}

const send = (wc, method, params, sessionId) => {
  if (wc.isDestroyed()) return Promise.reject(new Error('destroyed'));
  return wc.debugger.sendCommand(method, params || {}, sessionId);
};
// Только http(s): локальные страницы Sightline (главная, настройки, плеер) в перехват не попадают
const enableFetch = (wc, sessionId) =>
  send(wc, 'Fetch.enable', { patterns: [
    { urlPattern: 'http://*', requestStage: 'Request' },
    { urlPattern: 'https://*', requestStage: 'Request' }
  ] }, sessionId).catch(() => {});
const autoAttach = (wc, sessionId) =>
  send(wc, 'Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sessionId).catch(() => {});

async function onPaused(wc, p, sessionId) {
  if (!active || !shouldHold(p)) {
    send(wc, 'Fetch.continueRequest', { requestId: p.requestId }, sessionId).catch(() => {});
    return;
  }
  const r = p.request;
  const body = readBody(p);
  const item = {
    id: 'r' + (++seq), wcId: wc.id, sessionId, requestId: p.requestId,
    method: String(r.method).toUpperCase(), url: r.url, type: p.resourceType,
    headers: Object.entries(r.headers || {}).map(([name, value]) => ({ name, value: String(value) })),
    bodyKind: body.kind, body: body.text, tab: hooks.describe(wc), time: new Date().toLocaleTimeString('ru-RU')
  };
  pending.set(item.id, item);
  showEditor();
  refresh();
}

function attach(wc) {
  if (!wc || wc.isDestroyed() || attached.has(wc.id)) return;
  const dbg = wc.debugger;
  let owned = false;
  try { if (!dbg.isAttached()) { dbg.attach('1.3'); owned = true; } }
  catch (err) { console.log('[manual-intercept] attach failed:', err.message); return; }
  const onMessage = (_e, method, params, sessionId) => {
    if (method === 'Fetch.requestPaused') onPaused(wc, params, sessionId);
    else if (method === 'Target.attachedToTarget' && params.targetInfo && params.targetInfo.type === 'iframe') {
      enableFetch(wc, params.sessionId);
      autoAttach(wc, params.sessionId);
    }
  };
  const onDetach = () => { attached.delete(wc.id); dropFor(wc.id); };
  dbg.on('message', onMessage);
  dbg.on('detach', onDetach);
  attached.set(wc.id, { wc, owned, onMessage, onDetach });
  enableFetch(wc);
  autoAttach(wc);
}

function detach(entry) {
  const { wc, owned, onMessage, onDetach } = entry;
  attached.delete(wc.id);
  if (wc.isDestroyed()) return;
  wc.debugger.removeListener('message', onMessage);
  wc.debugger.removeListener('detach', onDetach);
  send(wc, 'Fetch.disable').catch(() => {});
  if (owned) { try { wc.debugger.detach(); } catch (_) {} }
}

function dropFor(wcId) {
  let changed = false;
  for (const [id, it] of pending) if (it.wcId === wcId) { pending.delete(id); changed = true; }
  if (changed) refresh();
}
function forget(wcId) { attached.delete(wcId); dropFor(wcId); }

const bad = error => ({ ok: false, error });
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

async function resolve(id, action, edits) {
  const it = pending.get(id);
  if (!it) return bad('Запрос уже завершён.');
  const entry = attached.get(it.wcId);
  if (!entry) { pending.delete(id); refresh(); return bad('Вкладка закрыта.'); }
  const wc = entry.wc;
  const params = { requestId: it.requestId };
  if (action === 'drop') {
    pending.delete(id);
    await send(wc, 'Fetch.failRequest', { requestId: it.requestId, errorReason: 'BlockedByClient' }, it.sessionId).catch(() => {});
    refresh();
    return { ok: true };
  }
  if (action === 'send' && edits && typeof edits === 'object') {
    if (typeof edits.url === 'string' && edits.url !== it.url) {
      if (edits.url.length > 8192 || !/^https?:\/\//i.test(edits.url)) return bad('Адрес должен начинаться с http:// или https://');
      try { new URL(edits.url); } catch (_) { return bad('Некорректный адрес.'); }
      params.url = edits.url;
    }
    if (typeof edits.method === 'string' && edits.method.toUpperCase() !== it.method) {
      const m = edits.method.trim().toUpperCase();
      if (!/^[A-Z]{3,10}$/.test(m)) return bad('Некорректный метод.');
      params.method = m;
    }
    let headers = null;
    if (Array.isArray(edits.headers)) {
      headers = [];
      for (const h of edits.headers.slice(0, 200)) {
        const name = String(h && h.name || '').trim();
        if (!name) continue;
        if (!HEADER_NAME.test(name)) return bad('Недопустимое имя заголовка: ' + name.slice(0, 40));
        headers.push({ name, value: String(h.value ?? '').replace(/[\r\n]+/g, ' ') });
      }
      if (JSON.stringify(headers) === JSON.stringify(it.headers)) headers = null;
    }
    const bodyChanged = it.bodyKind !== 'binary' && typeof edits.body === 'string' && edits.body !== it.body;
    if (bodyChanged) {
      if (Buffer.byteLength(edits.body, 'utf8') > MAX_BODY) return bad('Тело больше 5 МБ.');
      params.postData = Buffer.from(edits.body, 'utf8').toString('base64');
      headers = (headers || it.headers).filter(h => h.name.toLowerCase() !== 'content-length');
    }
    if (headers) params.headers = headers;
  }
  pending.delete(id);
  try { await send(wc, 'Fetch.continueRequest', params, it.sessionId); }
  catch (err) { refresh(); return bad('Не удалось отправить: ' + String(err.message || err).slice(0, 120)); }
  refresh();
  return { ok: true };
}

async function passAll() {
  for (const id of [...pending.keys()]) await resolve(id, 'send');
}

async function toggle() {
  if (active) {
    active = false;
    await passAll();
    for (const entry of [...attached.values()]) detach(entry);
    try { hooks.resumeRules(); } catch (_) {}
  } else {
    try { hooks.suspendRules(); } catch (_) {}
    active = true;
    for (const wc of hooks.getContents()) attach(wc);
  }
  refresh();
}

const isEditor = sender => !!editor && !editor.isDestroyed() && sender === editor.webContents;

function showEditor() {
  const parent = hooks.getWindow();
  if (!editor || editor.isDestroyed()) {
    editor = new BrowserWindow({
      width: 900, height: 660, minWidth: 640, minHeight: 440, parent: parent || undefined,
      title: 'Перехват запросов', backgroundColor: '#0b0b0c', autoHideMenuBar: true, show: false,
      webPreferences: {
        preload: path.join(__dirname, 'ui', 'intercept-preload.js'),
        contextIsolation: true, sandbox: true, nodeIntegration: false
      }
    });
    editor.setMenu(null);
    editor.loadFile(path.join(__dirname, 'ui', 'intercept.html'));
    editor.once('ready-to-show', () => editor && !editor.isDestroyed() && editor.show());
    editor.on('close', e => { if (!quitting) { e.preventDefault(); editor.hide(); } });
    editor.on('closed', () => { editor = null; });
    editor.webContents.on('did-finish-load', pushQueue);
  } else if (!editor.isVisible()) editor.show();
}

function snapshot() {
  return { active, items: [...pending.values()].map(({ sessionId, requestId, wcId, ...rest }) => rest) };
}
function pushQueue() {
  if (editor && !editor.isDestroyed() && !editor.webContents.isLoading()) editor.webContents.send('mi:queue', snapshot());
}

function shutdown() {
  quitting = true;
  if (editor && !editor.isDestroyed()) editor.destroy();
  editor = null;
}

ipcMain.handle('mi:list', e => (isEditor(e.sender) ? snapshot() : { active: false, items: [] }));
ipcMain.handle('mi:resolve', (e, id, action, edits) => (isEditor(e.sender) && typeof id === 'string' ? resolve(id, action, edits) : bad('Нет доступа.')));
ipcMain.handle('mi:pass-all', e => (isEditor(e.sender) ? passAll().then(() => ({ ok: true })) : bad('Нет доступа.')));

module.exports = { init, configure, sanitize, isActive, status, attach, forget, toggle, showEditor, isEditor, shutdown };
