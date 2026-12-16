const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { shell } = require('electron');
const store = require('./store');
const { listChromeProfiles, normalizeProfileDirectory } = require('./chrome-profiles');
const { loopbackRedirectUri } = require('./oauth-redirect');

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
const SCOPES = ['openid', 'email', 'profile', 'https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/gmail.send'];
let activeFlow = null;

function authData() { return store.get().googleOAuth || {}; }
function status() {
  const data = authData();
  return { connected: !!(data.refreshTokenEnc && store.dec(data.refreshTokenEnc)), email: data.email || '', clientId: data.clientId || '', profileDirectory: data.profileDirectory || 'Default' };
}
function profiles() { return listChromeProfiles(); }
function saveAuth(patch) {
  const current = store.get();
  store.saveNow({ ...current, googleOAuth: { ...(current.googleOAuth || {}), ...patch } });
}
function b64url(buffer) { return Buffer.from(buffer).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, ''); }
function randomToken(bytes = 32) { return b64url(crypto.randomBytes(bytes)); }
async function openSystemBrowser(url, profileDirectory = 'Default') {
  const profiles = listChromeProfiles();
  const selectedProfile = normalizeProfileDirectory(profileDirectory, profiles);
  const candidates = [];
  if (process.platform === 'win32') {
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
    for (const root of roots) candidates.push(path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', path.join(process.env.HOME || '', 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'));
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/snap/bin/chromium');
  }
  const executable = candidates.find(file => file && fs.existsSync(file));
  if (executable) {
    await new Promise((resolve, reject) => {
      const child = spawn(executable, [`--profile-directory=${selectedProfile}`, url], { detached: true, stdio: 'ignore', windowsHide: true });
      child.once('error', reject);
      child.once('spawn', () => { child.unref(); resolve(); });
    });
    return selectedProfile;
  }
  await shell.openExternal(url);
  return 'system-default';
}

async function postForm(url, values) {
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(values) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error_description || body.error || `Google вернул HTTP ${response.status}`);
  return body;
}

async function connect(clientId, profileDirectory = authData().profileDirectory || 'Default') {
  clientId = String(clientId || authData().clientId || '').trim();
  if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
    throw new Error('Укажите OAuth Client ID типа Desktop app из Google Cloud Console.');
  }
  if (activeFlow) throw new Error('Авторизация Google уже открыта. Завершите её в системном браузере.');
  const availableProfiles = listChromeProfiles();
  profileDirectory = normalizeProfileDirectory(profileDirectory, availableProfiles);
  const selectedProfile = availableProfiles.find(profile => profile.directory === profileDirectory);

  const state = randomToken(24);
  const verifier = randomToken(48);
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const server = http.createServer();
  activeFlow = { server, state };

  try {
    const port = await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolve(server.address().port));
    });
    // Google Desktop app loopback redirects use the origin only (no callback path).
    const redirectUri = loopbackRedirectUri(port);
    const authUrl = new URL(AUTH_URL);
    Object.entries({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: SCOPES.join(' '),
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256'
    }).forEach(([key, value]) => authUrl.searchParams.set(key, value));
    // Hint Google to reuse the account already signed in to the selected Chrome profile.
    if (selectedProfile?.email) authUrl.searchParams.set('login_hint', selectedProfile.email);

    const result = await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (err, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        try { server.close(); } catch (_) {}
        err ? reject(err) : resolve(value);
      };
      const timeout = setTimeout(() => finish(new Error('Время ожидания входа истекло. Попробуйте ещё раз.')), 5 * 60 * 1000);
      timeout.unref?.();
      server.on('request', async (req, res) => {
        const callback = new URL(req.url, redirectUri);
        if (callback.pathname !== '/') { res.writeHead(404); res.end('Not found'); return; }
        if (callback.searchParams.get('state') !== state) {
          res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Invalid OAuth state');
          finish(new Error('Проверка безопасности OAuth не пройдена.')); return;
        }
        const oauthError = callback.searchParams.get('error');
        if (oauthError) {
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
          res.end('<!doctype html><meta charset="utf-8"><title>Sightline</title><p>Вход отменён. Вернитесь в Sightline.</p>');
          finish(new Error(oauthError === 'access_denied' ? 'Вы отменили вход в Google.' : `Google: ${oauthError}`)); return;
        }
        const code = callback.searchParams.get('code');
        if (!code) { res.writeHead(400); res.end('Missing authorization code'); finish(new Error('Google не вернул код авторизации.')); return; }
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end('<!doctype html><meta charset="utf-8"><title>Sightline</title><body style="background:#080808;color:#eee;font:16px Segoe UI,Arial;padding:48px"><h2>Готово!</h2><p>Google подключён. Вернитесь в Sightline — это окно можно закрыть.</p></body>');
        finish(null, { code, redirectUri });
      });
      openSystemBrowser(authUrl.toString(), profileDirectory).catch(err => finish(new Error(`Не удалось открыть Chrome с выбранным профилем: ${err.message}`)));
    });

    const tokens = await postForm(TOKEN_URL, {
      client_id: clientId,
      code: result.code,
      code_verifier: verifier,
      grant_type: 'authorization_code',
      redirect_uri: result.redirectUri
    });
    const previous = authData();
    const refreshToken = tokens.refresh_token || store.dec(previous.refreshTokenEnc);
    if (!refreshToken) throw new Error('Google не выдал refresh token. Повторите вход и подтвердите доступ.');
    const userResponse = await fetch(USERINFO_URL, { headers: { authorization: `Bearer ${tokens.access_token}` } });
    const user = await userResponse.json().catch(() => ({}));
    if (!userResponse.ok) throw new Error('Не удалось получить адрес Google-аккаунта.');
    // Tokens are encrypted using the OS-backed Electron safeStorage store.
    const refreshTokenEnc = store.enc(refreshToken);
    const accessTokenEnc = store.enc(tokens.access_token);
    saveAuth({ clientId, profileDirectory, refreshTokenEnc, accessTokenEnc, expiresAt: Date.now() + Number(tokens.expires_in || 3600) * 1000, email: user.email || '' });
    return { ok: true, ...status() };
  } finally {
    if (activeFlow?.server === server) activeFlow = null;
    try { if (server.listening) server.close(); } catch (_) {}
  }
}

async function accessToken() {
  const data = authData();
  if (!data.refreshTokenEnc) throw new Error('Сначала подключите Google в настройках Sightline.');
  const access = store.dec(data.accessTokenEnc);
  if (access && Number(data.expiresAt) > Date.now() + 60_000) return access;
  const refresh = store.dec(data.refreshTokenEnc);
  if (!refresh) throw new Error('Не удалось расшифровать токен Google. Подключите аккаунт заново.');
  const tokens = await postForm(TOKEN_URL, { client_id: data.clientId, refresh_token: refresh, grant_type: 'refresh_token' });
  const current = store.get();
  const nextAuth = { ...data, accessTokenEnc: store.enc(tokens.access_token), expiresAt: Date.now() + Number(tokens.expires_in || 3600) * 1000 };
  store.saveNow({ ...current, googleOAuth: nextAuth });
  return tokens.access_token;
}

async function disconnect() {
  const data = authData();
  const token = store.dec(data.refreshTokenEnc) || store.dec(data.accessTokenEnc);
  if (token) {
    try { await postForm(REVOKE_URL, { token }); } catch (err) { console.warn('[Google OAuth] revoke:', err.message); }
  }
  saveAuth({ refreshTokenEnc: '', accessTokenEnc: '', expiresAt: 0, email: '' });
  return { ok: true };
}

module.exports = { connect, status, profiles, accessToken, disconnect, scopes: SCOPES };
