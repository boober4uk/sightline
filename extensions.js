const { app, session, net } = require('electron');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const store = require('./store');

const MAX_CRX = 150 * 1024 * 1024;
const root = () => path.join(app.getPath('userData'), 'extensions');
const extApi = () => session.defaultSession.extensions || session.defaultSession;
const loaded = new Map();
const errors = new Map();

const records = () => { const d = store.get(); return d.extensions || (d.extensions = []); };

function parseId(input) {
  const s = String(input || '').trim();
  if (/^[a-p]{32}$/.test(s)) return s;
  let u;
  try { u = new URL(s); } catch (_) { return ''; }
  if (u.protocol !== 'https:' || !['chromewebstore.google.com', 'chrome.google.com'].includes(u.hostname)) return '';
  return u.pathname.split('/').find(x => /^[a-p]{32}$/.test(x)) || '';
}

function crxToZip(buf) {
  if (buf.length < 16 || buf.toString('latin1', 0, 4) !== 'Cr24') throw new Error('Магазин вернул не CRX-файл.');
  const version = buf.readUInt32LE(4);
  let start;
  if (version === 3) start = 12 + buf.readUInt32LE(8);
  else if (version === 2) start = 16 + buf.readUInt32LE(8) + buf.readUInt32LE(12);
  else throw new Error('Неподдерживаемая версия CRX: ' + version);
  if (start >= buf.length) throw new Error('Повреждённый CRX-файл.');
  return buf.subarray(start);
}

// Мини-читалка ZIP на встроенном zlib: сторонние пакеты не нужны
function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Повреждённый архив расширения.');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || p === 0xffffffff) throw new Error('ZIP64 не поддерживается.');
  const out = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Повреждённый архив расширения.');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    p += 46 + nl + el + cl;
    if (name.endsWith('/')) { out.push({ name, dir: true }); continue; }
    if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error('Повреждённый архив расширения.');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) data = zlib.inflateRawSync(raw);
    else throw new Error('Неподдерживаемый способ сжатия: ' + method);
    out.push({ name, dir: false, data });
  }
  return out;
}

function extract(zipBuf, dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  const base = path.resolve(dest) + path.sep;
  for (const entry of readZip(zipBuf)) {
    const target = path.resolve(dest, entry.name);
    if (!target.startsWith(base)) throw new Error('Небезопасный путь в архиве.');
    if (entry.dir) { fs.mkdirSync(target, { recursive: true }); continue; }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, entry.data);
  }
}

function readManifest(dir) {
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8').replace(/^\uFEFF/, ''));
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
  return { name: name.slice(0, 80), version: String(m.version || ''), mv: m.manifest_version };
}

async function loadOne(rec) {
  const dir = path.join(root(), rec.id);
  try {
    const ext = await extApi().loadExtension(dir, { allowFileAccess: false });
    loaded.set(rec.id, ext.id); errors.delete(rec.id);
  } catch (err) { errors.set(rec.id, String(err.message || err).slice(0, 160)); }
}
async function unloadOne(id) {
  const eid = loaded.get(id);
  if (!eid) return;
  try { const api = extApi(); await (api.removeExtension ? api.removeExtension(eid) : session.defaultSession.removeExtension(eid)); } catch (_) {}
  loaded.delete(id);
}

async function loadAll() { for (const rec of records()) if (rec.enabled !== false) await loadOne(rec); }

async function install(input) {
  const id = parseId(input);
  if (!id) return { ok: false, error: 'Вставьте ссылку на страницу расширения в Chrome Web Store или его 32-символьный ID.' };
  try {
    const url = 'https://clients2.google.com/service/update2/crx?response=redirect&acceptformat=crx2,crx3' +
      '&prodversion=' + encodeURIComponent(process.versions.chrome) + '&x=' + encodeURIComponent('id=' + id + '&uc');
    const res = await net.fetch(url);
    if (!res.ok) throw new Error('Магазин ответил кодом ' + res.status + '. Расширение недоступно или удалено.');
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length) throw new Error('Магазин вернул пустой ответ. Проверьте ID расширения.');
    if (buf.length > MAX_CRX) throw new Error('Файл расширения слишком большой.');
    const dir = path.join(root(), id);
    await unloadOne(id);
    extract(crxToZip(buf), dir);
    const info = readManifest(dir);
    const list = records();
    const rec = list.find(x => x.id === id) || list[list.push({ id }) - 1];
    Object.assign(rec, { name: info.name, version: info.version, mv: info.mv, enabled: true });
    store.save();
    await loadOne(rec);
    if (errors.has(id)) return { ok: false, error: 'Расширение скачано, но не загрузилось: ' + errors.get(id) };
    return { ok: true, name: info.name };
  } catch (err) { return { ok: false, error: String(err.message || err).slice(0, 200) }; }
}

async function setEnabled(id, on) {
  const rec = records().find(x => x.id === id);
  if (!rec) return { ok: false };
  rec.enabled = on; store.save();
  if (on) await loadOne(rec); else await unloadOne(id);
  return { ok: !errors.has(id), error: errors.get(id) };
}

async function remove(id) {
  await unloadOne(id);
  const d = store.get(); d.extensions = records().filter(x => x.id !== id); store.save();
  fs.rmSync(path.join(root(), id), { recursive: true, force: true });
  return { ok: true };
}

function list() {
  return records().map(r => ({ id: r.id, name: r.name, version: r.version, mv: r.mv, enabled: r.enabled !== false,
    loaded: loaded.has(r.id), error: errors.get(r.id) || '' }));
}

module.exports = { install, setEnabled, remove, list, loadAll };
