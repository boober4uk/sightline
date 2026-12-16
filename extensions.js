const { app, session, net } = require('electron');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const store = require('./store');

const MAX_ARCHIVE = 150 * 1024 * 1024;
const MAX_FILES = 5000;
const root = () => path.join(app.getPath('userData'), 'extensions');
const extApi = ses => ses.extensions || ses;
const attachedSessions = new Set();
const loadedBySession = new Map();
const errorsBySession = new Map();
const loadedFor = ses => { let m = loadedBySession.get(ses); if (!m) loadedBySession.set(ses, m = new Map()); return m; };
const errorsFor = ses => { let m = errorsBySession.get(ses); if (!m) errorsBySession.set(ses, m = new Map()); return m; };

const records = () => { const d = store.get(); return d.extensions || (d.extensions = []); };
const safeId = id => /^[a-p]{32}$/.test(String(id || '')) || /^local-[a-f0-9]{24}$/.test(String(id || ''));
const localId = data => 'local-' + crypto.createHash('sha256').update(data).digest('hex').slice(0, 24);

function parseId(input) {
  const s = String(input || '').trim();
  if (/^[a-p]{32}$/.test(s)) return s;
  let u;
  try { u = new URL(s); } catch (_) { return ''; }
  if (u.protocol !== 'https:' || !['chromewebstore.google.com', 'chrome.google.com'].includes(u.hostname)) return '';
  return u.pathname.split('/').find(x => /^[a-p]{32}$/.test(x)) || '';
}

function crxToZip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16 || buf.toString('latin1', 0, 4) !== 'Cr24') throw new Error('Файл не является CRX-расширением.');
  const version = buf.readUInt32LE(4);
  let start;
  if (version === 3) start = 12 + buf.readUInt32LE(8);
  else if (version === 2) start = 16 + buf.readUInt32LE(8) + buf.readUInt32LE(12);
  else throw new Error('Неподдерживаемая версия CRX: ' + version);
  if (start >= buf.length) throw new Error('Повреждённый CRX-файл.');
  return buf.subarray(start);
}

// Читаем только обычные ZIP с deflate/store. ZIP64 и зашифрованные записи не поддерживаются.
function readZip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22 || buf.length > MAX_ARCHIVE) throw new Error('Некорректный или слишком большой архив.');
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0 || eocd + 22 > buf.length) throw new Error('Повреждённый архив расширения.');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || p === 0xffffffff) throw new Error('ZIP64 не поддерживается.');
  if (count > MAX_FILES) throw new Error('В архиве слишком много файлов.');
  const out = [];
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Повреждённый архив расширения.');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    if (flags & 1) throw new Error('Зашифрованные ZIP-архивы не поддерживаются.');
    if (usize === 0xffffffff || csize === 0xffffffff || local === 0xffffffff) throw new Error('ZIP64 не поддерживается.');
    total += usize;
    if (total > MAX_ARCHIVE) throw new Error('Распакованный архив превышает 150 МБ.');
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    p += 46 + nl + el + cl;
    if (p > buf.length || !name || name.includes('\0')) throw new Error('Некорректное имя файла в архиве.');
    const isDir = name.endsWith('/') || name.endsWith('\\');
    if (isDir) { out.push({ name, dir: true }); continue; }
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new Error('Повреждённый архив расширения.');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    if (start + csize > buf.length) throw new Error('Повреждённые данные в архиве.');
    const raw = buf.subarray(start, start + csize);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) data = zlib.inflateRawSync(raw, { maxOutputLength: MAX_ARCHIVE });
    else throw new Error('Неподдерживаемый способ сжатия: ' + method);
    if (data.length !== usize) throw new Error('Размер файла в архиве не совпадает.');
    out.push({ name, dir: false, data });
  }
  return out;
}

function extract(zipBuf, dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  const base = path.resolve(dest) + path.sep;
  for (const entry of readZip(zipBuf)) {
    const normalized = entry.name.replace(/\\/g, '/');
    if (normalized.startsWith('/') || /^[a-z]:/i.test(normalized) || normalized.split('/').includes('..')) {
      throw new Error('В архиве обнаружен небезопасный путь.');
    }
    const parts = normalized.split('/').filter(x => x && x !== '.');
    if (!parts.length) continue;
    const target = path.resolve(dest, ...parts);
    if (!target.startsWith(base)) throw new Error('Небезопасный путь в архиве.');
    if (entry.dir) { fs.mkdirSync(target, { recursive: true }); continue; }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, entry.data, { flag: 'wx' });
  }
}

function promoteManifestRoot(dir) {
  if (fs.existsSync(path.join(dir, 'manifest.json'))) return dir;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const folders = entries.filter(x => x.isDirectory());
  if (entries.length === 1 && folders.length === 1) {
    const nested = path.join(dir, folders[0].name);
    if (fs.existsSync(path.join(nested, 'manifest.json'))) {
      const temp = dir + '.root-' + process.pid;
      fs.renameSync(nested, temp);
      fs.rmSync(dir, { recursive: true, force: true });
      fs.renameSync(temp, dir);
    }
  }
  if (!fs.existsSync(path.join(dir, 'manifest.json'))) throw new Error('В архиве не найден manifest.json в корне расширения.');
  return dir;
}

function readManifest(dir) {
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8').replace(/^\uFEFF/, ''));
  if (![2, 3].includes(Number(m.manifest_version))) throw new Error('Поддерживаются расширения Manifest V2 и V3.');
  let name = String(m.name || 'Расширение');
  const msg = name.match(/^__MSG_(.+)__$/);
  if (msg) {
    for (const loc of [m.default_locale, 'en', 'ru'].filter(Boolean)) {
      try {
        const j = JSON.parse(fs.readFileSync(path.join(dir, '_locales', loc, 'messages.json'), 'utf8'));
        const key = Object.keys(j).find(k => k.toLowerCase() === msg[1].toLowerCase());
        if (key && j[key].message) { name = j[key].message; break; }
      } catch (_) {}
    }
  }
  return { name: name.slice(0, 80), version: String(m.version || ''), mv: Number(m.manifest_version) };
}

function copyUnpacked(source, dest) {
  const base = fs.realpathSync(source);
  if (!fs.statSync(base).isDirectory() || !fs.existsSync(path.join(base, 'manifest.json'))) {
    throw new Error('Выберите папку распакованного расширения с manifest.json.');
  }
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  let count = 0, bytes = 0;
  const walk = (from, to) => {
    const st = fs.lstatSync(from);
    if (st.isSymbolicLink()) throw new Error('Символические ссылки в расширениях не поддерживаются.');
    if (st.isDirectory()) {
      fs.mkdirSync(to, { recursive: true });
      for (const name of fs.readdirSync(from)) walk(path.join(from, name), path.join(to, name));
      return;
    }
    if (!st.isFile()) return;
    count++; bytes += st.size;
    if (count > MAX_FILES || bytes > MAX_ARCHIVE) throw new Error('Папка расширения слишком большая или содержит слишком много файлов.');
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
  };
  for (const name of fs.readdirSync(base)) walk(path.join(base, name), path.join(dest, name));
}

async function loadOne(rec, ses = session.defaultSession) {
  const loaded = loadedFor(ses), errors = errorsFor(ses);
  if (loaded.has(rec.id)) return;
  const dir = path.join(root(), rec.id);
  try {
    const ext = await extApi(ses).loadExtension(dir, { allowFileAccess: false });
    loaded.set(rec.id, ext.id); errors.delete(rec.id);
  } catch (err) { errors.set(rec.id, String(err.message || err).slice(0, 200)); }
}
async function unloadOne(id, ses = null) {
  const targets = ses ? [ses] : [...attachedSessions];
  for (const target of targets) {
    const loaded = loadedFor(target), eid = loaded.get(id);
    if (!eid) continue;
    try {
      const api = extApi(target);
      if (api.removeExtension) await api.removeExtension(eid);
      else if (target.removeExtension) await target.removeExtension(eid);
    } catch (_) {}
    loaded.delete(id);
    errorsFor(target).delete(id);
  }
}
async function loadAll(ses = session.defaultSession) {
  attachedSessions.add(ses);
  for (const rec of records()) if (rec.enabled !== false && safeId(rec.id)) await loadOne(rec, ses);
}
function attach(ses) { return loadAll(ses); }

async function readResponseLimited(res) {
  const length = Number(res.headers.get('content-length') || 0);
  if (length > MAX_ARCHIVE) throw new Error('Файл расширения слишком большой (лимит 150 МБ).');
  if (!res.body || typeof res.body.getReader !== 'function') {
    const b = Buffer.from(await res.arrayBuffer());
    if (b.length > MAX_ARCHIVE) throw new Error('Файл расширения слишком большой (лимит 150 МБ).');
    return b;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_ARCHIVE) { try { await reader.cancel(); } catch (_) {} throw new Error('Файл расширения слишком большой (лимит 150 МБ).'); }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks, total);
}

async function fetchArchive(url) {
  const chromeVersion = process.versions.chrome || '120.0.0.0';
  const headers = { 'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`, 'Accept': 'application/octet-stream,application/zip,*/*' };
  const res = await net.fetch(url, { headers, signal: AbortSignal.timeout(60000) });
  if (res.url) {
    let finalUrl;
    try { finalUrl = new URL(res.url); } catch (_) { throw new Error('Сервер вернул некорректный адрес загрузки.'); }
    if (finalUrl.protocol !== 'https:') throw new Error('Сервер перенаправил загрузку на небезопасный адрес.');
  }
  if (!res.ok) throw new Error('Сервер ответил кодом ' + res.status + '. Проверьте ссылку.');
  return readResponseLimited(res);
}

async function finishInstall(id, staging) {
  promoteManifestRoot(staging);
  const info = readManifest(staging);
  await unloadOne(id);
  const dest = path.join(root(), id);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.renameSync(staging, dest);
  const list = records();
  const rec = list.find(x => x.id === id) || list[list.push({ id }) - 1];
  Object.assign(rec, { name: info.name, version: info.version, mv: info.mv, enabled: true });
  store.save();
  await Promise.all([...attachedSessions].map(ses => loadOne(rec, ses)));
  const loadErrors = [...attachedSessions].map(ses => errorsFor(ses).get(id)).filter(Boolean);
  if (loadErrors.length) return { ok: false, error: 'Файлы установлены, но Chromium не смог загрузить расширение во всех сессиях: ' + loadErrors[0] };
  return { ok: true, name: info.name };
}

async function installBuffer(buf, idHint = '') {
  if (!Buffer.isBuffer(buf) || !buf.length || buf.length > MAX_ARCHIVE) return { ok: false, error: 'Файл пустой или превышает 150 МБ.' };
  const isCrx = buf.toString('latin1', 0, 4) === 'Cr24';
  const isZip = buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && [0x03, 0x05, 0x07].includes(buf[2]);
  if (!isCrx && !isZip) return { ok: false, error: 'Неизвестный формат. Нужен CRX или ZIP с manifest.json.' };
  const id = idHint || localId(buf);
  if (!safeId(id)) return { ok: false, error: 'Некорректный идентификатор расширения.' };
  const staging = path.join(root(), '.install-' + id + '-' + process.pid + '-' + Date.now());
  try {
    fs.mkdirSync(root(), { recursive: true });
    const zip = isCrx ? crxToZip(buf) : buf;
    extract(zip, staging);
    return await finishInstall(id, staging);
  } catch (err) {
    fs.rmSync(staging, { recursive: true, force: true });
    return { ok: false, error: String(err.message || err).slice(0, 220) };
  }
}

function sourceFor(input) {
  const value = String(input || '').trim();
  if (!value) throw new Error('Вставьте ссылку на расширение.');
  const id = parseId(value);
  if (id) {
    const url = 'https://clients2.google.com/service/update2/crx?response=redirect&acceptformat=crx2,crx3' +
      '&prodversion=' + encodeURIComponent(process.versions.chrome) + '&x=' + encodeURIComponent('id=' + id + '&uc');
    return { url, id, filename: id + '.crx' };
  }
  let url;
  try { url = new URL(value); } catch (_) { throw new Error('Укажите ссылку Chrome Web Store, ID или прямую HTTPS-ссылку на CRX/ZIP.'); }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Прямая загрузка разрешена только по HTTPS.');
  const leaf = path.basename(decodeURIComponent(url.pathname)).replace(/[^a-z0-9._-]/gi, '_').slice(0, 100);
  const filename = /\.(crx|zip)$/i.test(leaf) ? leaf : ((leaf || 'extension') + '.crx');
  return { url: url.href, id: '', filename };
}

function suggestedFilename(input) {
  try { return sourceFor(input).filename; }
  catch (_) { return 'extension.crx'; }
}

async function downloadBuffer(input) {
  const source = sourceFor(input);
  const buffer = await fetchArchive(source.url);
  const isCrx = buffer.toString('latin1', 0, 4) === 'Cr24';
  const isZip = buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b;
  if (!isCrx && !isZip) throw new Error('Сервер не вернул CRX или ZIP. Проверьте ссылку: возможно, она ведёт на HTML-страницу магазина.');
  return { source, buffer, extension: isCrx ? '.crx' : '.zip' };
}

async function install(input) {
  try {
    const { source, buffer } = await downloadBuffer(input);
    return installBuffer(buffer, source.id);
  } catch (err) { return { ok: false, error: String(err.message || err).slice(0, 220) }; }
}

async function downloadFile(input, filePath) {
  try {
    const { buffer, extension } = await downloadBuffer(input);
    let target = String(filePath || '');
    if (!target) throw new Error('Не выбран путь сохранения.');
    if (!/\.(crx|zip)$/i.test(target)) target += extension;
    else if (path.extname(target).toLowerCase() !== extension) target = target.replace(/\.(crx|zip)$/i, extension);
    fs.writeFileSync(target, buffer, { flag: 'w' });
    return { ok: true, name: path.basename(target), bytes: buffer.length };
  } catch (err) { return { ok: false, error: String(err.message || err).slice(0, 220) }; }
}

async function installFile(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size > MAX_ARCHIVE) throw new Error('Выберите файл CRX или ZIP размером не более 150 МБ.');
    const ext = path.extname(filePath).toLowerCase();
    if (!['.crx', '.zip'].includes(ext)) throw new Error('Поддерживаются файлы .crx и .zip.');
    return await installBuffer(fs.readFileSync(filePath));
  } catch (err) { return { ok: false, error: String(err.message || err).slice(0, 220) }; }
}

async function installDirectory(source) {
  let staging = '';
  try {
    const base = fs.realpathSync(source);
    const manifest = fs.readFileSync(path.join(base, 'manifest.json'));
    const id = localId(Buffer.concat([Buffer.from(base), manifest]));
    staging = path.join(root(), '.install-' + id + '-' + process.pid + '-' + Date.now());
    fs.mkdirSync(root(), { recursive: true });
    copyUnpacked(base, staging);
    return await finishInstall(id, staging);
  } catch (err) {
    if (staging) fs.rmSync(staging, { recursive: true, force: true });
    return { ok: false, error: String(err.message || err).slice(0, 220) };
  }
}

async function setEnabled(id, on) {
  if (!safeId(id)) return { ok: false, error: 'Некорректный идентификатор расширения.' };
  const rec = records().find(x => x.id === id);
  if (!rec) return { ok: false };
  rec.enabled = on; store.save();
  if (on) await Promise.all([...attachedSessions].map(ses => loadOne(rec, ses)));
  else await unloadOne(id);
  const errors = [...attachedSessions].map(ses => errorsFor(ses).get(id)).filter(Boolean);
  return { ok: errors.length === 0, error: errors[0] };
}

async function remove(id) {
  if (!safeId(id)) return { ok: false, error: 'Некорректный идентификатор расширения.' };
  await unloadOne(id);
  const d = store.get(); d.extensions = records().filter(x => x.id !== id); store.save();
  fs.rmSync(path.join(root(), id), { recursive: true, force: true });
  for (const ses of attachedSessions) errorsFor(ses).delete(id);
  return { ok: true };
}

function iconData(id) {
  try {
    const dir = path.join(root(), id);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8').replace(/^\uFEFF/, ''));
    const icons = manifest.icons || {};
    const candidates = typeof icons === 'string' ? [icons] : Object.entries(icons)
      .sort((a, b) => Number(b[0]) - Number(a[0])).map(([, value]) => value);
    for (const relative of candidates) {
      if (typeof relative !== 'string' || !relative || path.isAbsolute(relative)) continue;
      const target = path.resolve(dir, relative);
      if (target !== dir && !target.startsWith(dir + path.sep)) continue;
      const real = fs.realpathSync(target);
      if (real !== dir && !real.startsWith(dir + path.sep)) continue;
      const stat = fs.statSync(real);
      if (!stat.isFile() || stat.size > 512 * 1024) continue;
      const ext = path.extname(real).toLowerCase();
      const mime = ext === '.svg' ? 'image/svg+xml' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
      return `data:${mime};base64,${fs.readFileSync(real).toString('base64')}`;
    }
  } catch (_) {}
  return '';
}


function popupFileFor(id) {
  try {
    if (!safeId(id)) return '';
    const dir = path.join(root(), id);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8').replace(/^\uFEFF/, ''));
    const popup = manifest.action?.default_popup || manifest.browser_action?.default_popup || manifest.page_action?.default_popup;
    if (typeof popup !== 'string' || !popup.trim() || path.isAbsolute(popup)) return '';
    const target = path.resolve(dir, popup);
    if (target !== dir && !target.startsWith(dir + path.sep)) return '';
    const real = fs.realpathSync(target);
    if (real !== dir && !real.startsWith(dir + path.sep)) return '';
    if (!fs.statSync(real).isFile()) return '';
    return path.relative(dir, real).split(path.sep).map(encodeURIComponent).join('/');
  } catch (_) { return ''; }
}

function popupUrlFor(id, ses = session.defaultSession) {
  const relative = popupFileFor(id);
  if (!relative) return '';
  // Chromium may assign a different runtime ID to unpacked/local extensions.
  // Always use the ID returned by loadExtension for this exact profile session.
  const runtimeId = loadedFor(ses).get(id);
  if (!runtimeId || !/^[a-p]{32}$/.test(String(runtimeId))) return '';
  return `chrome-extension://${runtimeId}/${relative}`;
}

function getPopupUrl(id, ses = session.defaultSession) { return popupUrlFor(id, ses); }
function hasPopup(id) { return !!popupFileFor(id); }

function setPinned(id, pinned) {
  if (!safeId(id)) return { ok: false, error: 'Некорректный идентификатор расширения.' };
  const rec = records().find(x => x.id === id);
  if (!rec) return { ok: false, error: 'Расширение не найдено.' };
  rec.pinned = !!pinned;
  store.save();
  return { ok: true, pinned: rec.pinned };
}

function list() {
  return records().filter(r => safeId(r.id)).map(r => {
    const loaded = [...attachedSessions].every(ses => loadedFor(ses).has(r.id));
    const error = [...attachedSessions].map(ses => errorsFor(ses).get(r.id)).find(Boolean) || '';
    return { id: r.id, name: r.name, version: r.version, mv: r.mv, enabled: r.enabled !== false, loaded, error,
      pinned: !!r.pinned, icon: iconData(r.id), hasPopup: hasPopup(r.id) };
  });
}

module.exports = { install, downloadFile, suggestedFilename, installFile, installDirectory, setEnabled, setPinned, remove, list, loadAll, attach,
  parseId, getPopupUrl, hasPopup, crxToZip, readZip, extract, readManifest, safeId };
