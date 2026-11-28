const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

let getMainWindow = () => null;
let updateWindow = null;
let autoUpdater = null;

let state = {
  status: 'idle',
  currentVersion: app.getVersion(),
  version: '',
  releaseName: '',
  releaseDate: '',
  releaseNotes: '',
  percent: 0,
  error: ''
};

function hasUpdateFeed() {
  try {
    const config = fs.readFileSync(path.join(process.resourcesPath, 'app-update.yml'), 'utf8');
    const provider = (config.match(/^provider:\s*['"]?([^'"\r\n]+)/m) || [])[1];
    if (provider && provider.trim() === 'github') {
      const owner = (config.match(/^owner:\s*['"]?([^'"\r\n]+)/m) || [])[1];
      const repo = (config.match(/^repo:\s*['"]?([^'"\r\n]+)/m) || [])[1];
      return !!owner && !!repo;
    }
    const match = config.match(/^url:\s*['"]?([^'"\r\n]+)/m);
    return !!match && /^https:\/\//i.test(match[1]) && !/example\.com/i.test(match[1]);
  } catch (err) {
    console.error('[Updater] Could not read app-update.yml:', err.message);
    return false;
  }
}

function releaseNotesText(notes) {
  if (typeof notes === 'string') return notes.trim();
  if (!Array.isArray(notes)) return '';
  return notes.map(item => item && typeof item.note === 'string' ? item.note.trim() : '')
    .filter(Boolean).join('\n\n');
}

function sendState() {
  if (!updateWindow || updateWindow.isDestroyed() || updateWindow.webContents.isLoading()) return;
  updateWindow.webContents.send('update:state', state);
}

function setState(next) {
  state = { ...state, ...next };
  sendState();
}

function openWindow() {
  if (updateWindow && !updateWindow.isDestroyed()) {
    updateWindow.show();
    updateWindow.focus();
    sendState();
    return;
  }

  const mainWindow = getMainWindow();
  const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
  updateWindow = new BrowserWindow({
    width: 560,
    height: 620,
    minWidth: 480,
    minHeight: 540,
    resizable: true,
    maximizable: false,
    title: 'Обновление Sightline',
    parent,
    modal: false,
    backgroundColor: '#0b0b0c',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'ui', 'update-preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  });

  const page = path.join(__dirname, 'ui', 'update.html');
  const { pathToFileURL } = require('url');
  const pageUrl = pathToFileURL(page).toString();
  updateWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== pageUrl) event.preventDefault();
  });
  updateWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  updateWindow.once('ready-to-show', () => updateWindow && updateWindow.show());
  updateWindow.webContents.once('did-finish-load', sendState);
  updateWindow.on('closed', () => { updateWindow = null; });
  updateWindow.loadFile(page).catch(err => {
    console.error('[Updater] Could not open update window:', err);
  });
}

function getPublicState() {
  return { ...state };
}

function isUpdateSender(event) {
  return !!updateWindow && !updateWindow.isDestroyed() && event.sender === updateWindow.webContents;
}

async function download() {
  if (!autoUpdater || state.status !== 'available') return { ok: false };
  setState({ status: 'downloading', percent: 0, error: '' });
  try {
    await autoUpdater.downloadUpdate();
    return { ok: true };
  } catch (err) {
    setState({ status: 'error', error: err.message || 'Не удалось скачать обновление' });
    return { ok: false, error: state.error };
  }
}

async function check(showWindow) {
  if (showWindow) openWindow();

  if (!app.isPackaged) {
    setState({ status: 'unavailable', error: 'Проверка обновлений доступна в установленной версии Sightline.' });
    return;
  }
  if (!hasUpdateFeed()) {
    setState({
      status: 'unconfigured',
      error: 'Провайдер обновлений не настроен. Проверьте конфигурацию публикации в package.json и пересоберите установщик.'
    });
    return;
  }

  setState({ status: 'checking', error: '' });
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    setState({ status: 'error', error: err.message || 'Не удалось проверить обновления' });
  }
}

function init(options) {
  getMainWindow = options.getWindow;
  ipcMain.handle('update:get-state', event => isUpdateSender(event) ? getPublicState() : null);
  ipcMain.handle('update:download', event => isUpdateSender(event) ? download() : { ok: false });
  ipcMain.handle('update:install', event => {
    if (!isUpdateSender(event) || !autoUpdater || state.status !== 'downloaded') return false;
    autoUpdater.quitAndInstall(false, true);
    return true;
  });
  ipcMain.handle('update:close', event => {
    if (!isUpdateSender(event)) return false;
    updateWindow.close();
    return true;
  });

  if (!app.isPackaged) return;

  autoUpdater = require('electron-updater').autoUpdater;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on('checking-for-update', () => setState({ status: 'checking', error: '' }));
  autoUpdater.on('update-available', info => {
    setState({
      status: 'available',
      version: info.version || '',
      releaseName: info.releaseName || '',
      releaseDate: info.releaseDate || '',
      releaseNotes: releaseNotesText(info.releaseNotes),
      percent: 0,
      error: ''
    });
    openWindow();
  });
  autoUpdater.on('update-not-available', info => {
    setState({
      status: 'up-to-date',
      currentVersion: app.getVersion(),
      version: info.version || app.getVersion(),
      releaseName: '',
      releaseDate: '',
      releaseNotes: '',
      error: ''
    });
  });
  autoUpdater.on('download-progress', progress => {
    setState({ status: 'downloading', percent: Math.max(0, Math.min(100, progress.percent || 0)) });
  });
  autoUpdater.on('update-downloaded', info => {
    setState({
      status: 'downloaded',
      version: info.version || state.version,
      releaseName: info.releaseName || state.releaseName,
      releaseDate: info.releaseDate || state.releaseDate,
      releaseNotes: releaseNotesText(info.releaseNotes) || state.releaseNotes,
      percent: 100,
      error: ''
    });
    openWindow();
  });
  autoUpdater.on('error', err => {
    setState({ status: 'error', error: err.message || 'Не удалось выполнить обновление' });
  });
}

module.exports = { init, check };
