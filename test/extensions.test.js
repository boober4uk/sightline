const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const Module = require('node:module');

function makeZip(entries) {
  const local = [], central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const n = Buffer.from(name), raw = Buffer.from(content), packed = zlib.deflateRawSync(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(packed.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(n.length, 26);
    local.push(lh, n, packed);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(packed.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(offset, 42);
    central.push(ch, n);
    offset += lh.length + n.length + packed.length;
  }
  const c = Buffer.concat(central), l = Buffer.concat(local), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entries ? Object.keys(entries).length : 0, 8);
  e.writeUInt16LE(entries ? Object.keys(entries).length : 0, 10); e.writeUInt32LE(c.length, 12); e.writeUInt32LE(l.length, 16);
  return Buffer.concat([l, c, e]);
}

const originalLoad = Module._load;
let ext;
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'sightline-ext-data-'));
const fakeApp = { getPath: () => userData };
const fakeNet = { fetch: async () => { throw new Error('network not expected in this test'); } };
Module._load = function (id, ...args) {
  if (id === 'electron') return { app: fakeApp, session: { defaultSession: { extensions: { loadExtension: async () => ({ id: 'a'.repeat(32) }), removeExtension: async () => {} } } }, net: fakeNet, safeStorage: { isEncryptionAvailable: () => false } };
  return originalLoad.call(this, id, ...args);
};
try { ext = require('../extensions'); } finally { Module._load = originalLoad; }
test.before(async () => { await ext.loadAll(); });

test('accepts Chrome Web Store links and IDs, but not untrusted store URLs', () => {
  const id = 'a'.repeat(32);
  assert.equal(ext.parseId(id), id);
  assert.equal(ext.parseId(`https://chromewebstore.google.com/detail/example/${id}`), id);
  assert.equal(ext.parseId(`http://chromewebstore.google.com/detail/${id}`), '');
  assert.equal(ext.parseId(`https://example.com/${id}`), '');
  assert.equal(ext.suggestedFilename(`https://chromewebstore.google.com/detail/example/${id}`), id + '.crx');
});

test('imports a ZIP extension with a root manifest', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sightline-ext-zip-'));
  try {
    const zip = makeZip({ 'manifest.json': JSON.stringify({ manifest_version: 3, name: 'Test extension', version: '1.2.3' }), 'worker.js': 'self.addEventListener("install",()=>{});' });
    const entries = ext.readZip(zip);
    assert.equal(entries.length, 2);
    const dir = path.join(tmp, 'unpacked');
    ext.extract(zip, dir);
    assert.deepEqual(ext.readManifest(dir), { name: 'Test extension', version: '1.2.3', mv: 3 });
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('rejects ZIP path traversal before writing outside the target folder', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sightline-ext-traversal-'));
  try {
    const zip = makeZip({ '../escape.txt': 'nope' });
    assert.throws(() => ext.extract(zip, path.join(tmp, 'target')), /небезопасный путь/i);
    assert.equal(fs.existsSync(path.join(tmp, 'escape.txt')), false);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('rejects unsupported manifest versions and unsafe record IDs', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sightline-ext-manifest-'));
  try {
    fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify({ manifest_version: 1, name: 'Legacy', version: '1' }));
    assert.throws(() => ext.readManifest(tmp), /Manifest V2 и V3/);
    assert.equal(ext.safeId('../extensions'), false);
    assert.equal(ext.safeId('local-' + 'b'.repeat(24)), true);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});


test('installs a local CRX/ZIP file and records it for the next launch', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sightline-ext-file-'));
  try {
    const zip = makeZip({ 'manifest.json': JSON.stringify({ manifest_version: 3, name: 'Local extension', version: '2.0' }), 'service.js': 'chrome.runtime.onInstalled.addListener(()=>{});' });
    const file = path.join(tmp, 'extension.zip');
    fs.writeFileSync(file, zip);
    const secondSession = { extensions: { loadExtension: async () => ({ id: 'b'.repeat(32) }), removeExtension: async () => {} } };
    await ext.attach(secondSession);
    const result = await ext.installFile(file);
    assert.equal(result.ok, true);
    assert.equal(result.name, 'Local extension');
    const installed = ext.list().find(x => x.name === 'Local extension');
    assert.ok(installed);
    assert.equal(installed.enabled, true);
    assert.equal(installed.loaded, true);
    assert.equal(installed.pinned, false);
    assert.deepEqual(ext.setPinned(installed.id, true), { ok: true, pinned: true });
    assert.equal(ext.list().find(x => x.id === installed.id).pinned, true);
    assert.equal((await ext.setEnabled(installed.id, false)).ok, true);
    assert.equal(ext.list().find(x => x.id === installed.id).loaded, false);
    assert.equal((await ext.setEnabled(installed.id, true)).ok, true);
    assert.equal(ext.list().find(x => x.id === installed.id).loaded, true);
    assert.equal((await ext.remove(installed.id)).ok, true);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('installs an unpacked extension folder', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sightline-ext-folder-'));
  try {
    fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Folder extension', version: '1.0', action: { default_popup: 'popup.html' } }));
    fs.writeFileSync(path.join(tmp, 'worker.js'), 'chrome.runtime.onInstalled.addListener(()=>{});');
    fs.writeFileSync(path.join(tmp, 'popup.html'), '<!doctype html><title>Popup</title>');
    const result = await ext.installDirectory(tmp);
    assert.equal(result.ok, true);
    assert.equal(result.name, 'Folder extension');
    const installed = ext.list().find(x => x.name === 'Folder extension');
    assert.ok(installed?.loaded);
    assert.equal(installed.hasPopup, true);
    assert.equal(ext.hasPopup(installed.id), true);
    assert.equal(ext.getPopupUrl(installed.id), `chrome-extension://${'a'.repeat(32)}/popup.html`);
    const isolatedSession = { extensions: { loadExtension: async () => ({ id: 'b'.repeat(32) }), removeExtension: async () => {} } };
    await ext.attach(isolatedSession);
    assert.equal(ext.getPopupUrl(installed.id, isolatedSession), `chrome-extension://${'b'.repeat(32)}/popup.html`);
    assert.equal(ext.getPopupUrl(installed.id, {}), '', 'a popup URL must not be built for a session where the extension is not loaded');
    await ext.remove(installed.id);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test.after(() => fs.rmSync(userData, { recursive: true, force: true }));


test('downloads a direct HTTPS ZIP URL and rejects plain HTTP', async () => {
  const zip = makeZip({ 'manifest.json': JSON.stringify({ manifest_version: 3, name: 'Direct download', version: '1.0' }) });
  fakeNet.fetch = async url => {
    assert.equal(url, 'https://cdn.example.test/addon.zip');
    return new Response(zip, { status: 200, headers: { 'content-type': 'application/zip' } });
  };
  try {
    const insecure = await ext.install('http://cdn.example.test/addon.zip');
    assert.equal(insecure.ok, false);
    assert.match(insecure.error, /только по HTTPS/i);
    const result = await ext.install('https://cdn.example.test/addon.zip');
    assert.equal(result.ok, true);
    assert.equal(result.name, 'Direct download');
    const installed = ext.list().find(x => x.name === 'Direct download');
    assert.ok(installed);
    await ext.remove(installed.id);
  } finally { fakeNet.fetch = async () => { throw new Error('network not expected in this test'); }; }
});

test('downloads a Chrome Web Store CRX directly to a user-selected file', async () => {
  const id = 'c'.repeat(32);
  const zip = makeZip({ 'manifest.json': JSON.stringify({ manifest_version: 3, name: 'Downloaded CWS', version: '1.0' }) });
  const crx = Buffer.alloc(12 + 4 + zip.length);
  crx.write('Cr24', 0, 'latin1'); crx.writeUInt32LE(3, 4); crx.writeUInt32LE(4, 8); crx.write('test', 12, 'latin1'); zip.copy(crx, 16);
  fakeNet.fetch = async url => {
    assert.match(url, /^https:\/\/clients2\.google\.com\/service\/update2\/crx/);
    assert.ok(url.includes(id));
    return new Response(crx, { status: 200, headers: { 'content-type': 'application/x-chrome-extension' } });
  };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sightline-ext-download-'));
  try {
    const target = path.join(tmp, 'downloaded.zip');
    const result = await ext.downloadFile(id, target);
    assert.equal(result.ok, true);
    assert.equal(result.name, 'downloaded.crx');
    assert.equal(fs.readFileSync(path.join(tmp, 'downloaded.crx')).toString('latin1', 0, 4), 'Cr24');
  } finally {
    fakeNet.fetch = async () => { throw new Error('network not expected in this test'); };
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

