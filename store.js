const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  fingerprint: { enabled: false, userAgent: '', platform: '', language: '', hardwareConcurrency: 0, deviceMemory: 0,
    screenWidth: 0, screenHeight: 0, colorDepth: 0, webglVendor: '', webglRenderer: '', canvasNoise: true, seed: 0 },
  proxy: { mode: 'direct', activeId: '', list: [], sites: [], testSites: ['https://example.com', 'https://www.wikipedia.org'] },
  devMode: false,
  faviconStyle: 'color',
  googleOAuth: { clientId: '', profileDirectory: 'Default', refreshTokenEnc: '', accessTokenEnc: '', expiresAt: 0, email: '' },
  rules: [],
  protected: [],
  edits: {}
};

let data = null, file = '', timer = null;

function load() {
  file = path.join(app.getPath('userData'), 'sightline-data.json');
  let d = {};
  try { d = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (_) {}
  data = { ...structuredClone(DEFAULTS), ...d };
  data.fingerprint = { ...DEFAULTS.fingerprint, ...d.fingerprint };
  data.proxy = { ...DEFAULTS.proxy, ...d.proxy };
  data.faviconStyle = d.faviconStyle === 'mono' ? 'mono' : 'color';
  data.googleOAuth = { ...DEFAULTS.googleOAuth, ...(d.googleOAuth || {}) };
  if (data.proxy.mode === 'off') data.proxy.mode = 'direct';
  return data;
}
const get = () => data || load();
function saveNow(next = get()) {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (_) {}
    throw e;
  }
  clearTimeout(timer);
  data = next;
}
function save() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    try { saveNow(); } catch (e) { console.error('[settings write]', e.code); }
  }, 200);
}
const canEncrypt = () => safeStorage.isEncryptionAvailable() &&
  !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text');
function enc(s) {
  if (!canEncrypt()) throw new Error('Профиль ОС не предоставил защищённое хранилище. Пароль не сохранён.');
  return 'e:' + safeStorage.encryptString(s).toString('base64');
}
const dec = s => {
  if (!s) return '';
  try { return s[0] === 'e' ? safeStorage.decryptString(Buffer.from(s.slice(2), 'base64')) : Buffer.from(s.slice(2), 'base64').toString(); } catch (_) { return ''; }
};

module.exports = { load, get, save, saveNow, enc, dec };
