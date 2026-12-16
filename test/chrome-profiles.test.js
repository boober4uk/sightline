const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { getChromeUserDataDir, listChromeProfiles, normalizeProfileDirectory } = require('../chrome-profiles');

test('resolves the Chrome user-data directory for Windows', () => {
  assert.equal(getChromeUserDataDir('win32', { LOCALAPPDATA: 'C:\\Users\\Test\\AppData\\Local' }, 'C:\\Users\\Test'), path.join('C:\\Users\\Test\\AppData\\Local', 'Google', 'Chrome', 'User Data'));
});

test('lists available Chrome profiles and marks the last used one', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sightline-chrome-profiles-'));
  try {
    fs.writeFileSync(path.join(dir, 'Local State'), JSON.stringify({
      profile: {
        last_used: 'Profile 2',
        info_cache: {
          Default: { name: 'Основной', user_name: 'main@example.com' },
          'Profile 2': { name: 'Работа', user_name: 'work@example.com' },
          '../escape': { name: 'Bad', user_name: 'bad@example.com' }
        }
      }
    }));
    const profiles = listChromeProfiles({ userDataDir: dir });
    assert.equal(profiles.length, 2);
    assert.equal(profiles[0].directory, 'Profile 2');
    assert.equal(profiles[0].lastUsed, true);
    assert.equal(profiles[0].email, 'work@example.com');
    assert.equal(profiles.some(profile => profile.directory.includes('..')), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('falls back to Default and rejects unknown profile directories', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sightline-chrome-empty-'));
  try {
    const profiles = listChromeProfiles({ userDataDir: dir });
    assert.equal(profiles.length, 1);
    assert.equal(normalizeProfileDirectory('Profile 99', profiles), 'Default');
    assert.equal(normalizeProfileDirectory('Default', profiles), 'Default');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
