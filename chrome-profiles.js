'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

function getChromeUserDataDir(platform = process.platform, env = process.env, home = os.homedir()) {
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    return path.join(local, 'Google', 'Chrome', 'User Data');
  }
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Google', 'Chrome');
  return path.join(home, '.config', 'google-chrome');
}

function listChromeProfiles(options = {}) {
  const userDataDir = options.userDataDir || getChromeUserDataDir(options.platform, options.env, options.home);
  const statePath = path.join(userDataDir, 'Local State');
  let state;
  try { state = JSON.parse(fs.readFileSync(statePath, 'utf8')); }
  catch (_) { return [{ directory: 'Default', name: 'Профиль Chrome по умолчанию', email: '', lastUsed: true }]; }

  const cache = state?.profile?.info_cache && typeof state.profile.info_cache === 'object' ? state.profile.info_cache : {};
  const lastUsed = typeof state?.profile?.last_used === 'string' ? state.profile.last_used : 'Default';
  const profiles = Object.entries(cache).map(([directory, info]) => {
    if (!/^(Default|Profile \d+|Guest Profile|System Profile)$/.test(directory)) return null;
    const name = String(info?.name || (directory === 'Default' ? 'Профиль по умолчанию' : directory)).slice(0, 80);
    const email = String(info?.user_name || '').slice(0, 254);
    return { directory, name, email, lastUsed: directory === lastUsed };
  }).filter(Boolean);

  if (!profiles.some(profile => profile.directory === 'Default')) {
    profiles.push({ directory: 'Default', name: 'Профиль Chrome по умолчанию', email: '', lastUsed: lastUsed === 'Default' });
  }
  profiles.sort((a, b) => Number(b.lastUsed) - Number(a.lastUsed) || a.name.localeCompare(b.name, 'ru'));
  return profiles;
}

function normalizeProfileDirectory(value, profiles = listChromeProfiles()) {
  const candidate = String(value || '').trim();
  return profiles.some(profile => profile.directory === candidate) ? candidate : (profiles.find(profile => profile.lastUsed)?.directory || 'Default');
}

module.exports = { getChromeUserDataDir, listChromeProfiles, normalizeProfileDirectory };
