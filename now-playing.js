// Что играет во вкладках прямо сейчас: данные для карточек мини-плеера.
// Ничего не отправляется в сеть: читаем только то, что страница уже показывает (mediaSession и <audio>/<video>).
// Мессенджеры и звонки игнорируются: по списку доменов, по путям внутри сайтов и по признаку живого потока (WebRTC).
const { ipcMain, BrowserWindow } = require('electron');

// Сайты, которые целиком относятся к мессенджерам и звонкам.
const BLOCK_HOSTS = [
  'web.telegram.org', 'telegram.org', 'web.whatsapp.com', 'whatsapp.com', 'messenger.com', 'discord.com', 'discordapp.com',
  'slack.com', 'teams.microsoft.com', 'teams.live.com', 'skype.com', 'zoom.us', 'meet.google.com', 'chat.google.com',
  'hangouts.google.com', 'whereby.com', 'meet.jit.si', 'jitsi.org', 'webex.com', 'gotomeeting.com', 'signal.org',
  'viber.com', 'max.ru', 'element.io', 'matrix.org'
];
// Сайты, где мессенджер живёт в отдельном разделе, а музыка и видео остаются обычными (VK, Facebook, Gmail).
const BLOCK_PATHS = [
  { host: 'vk.com', path: /^\/(im|call|calls)(\/|$|\?)/ },
  { host: 'vk.ru', path: /^\/(im|call|calls)(\/|$|\?)/ },
  { host: 'facebook.com', path: /^\/(messages|messenger)(\/|$)/ },
  { host: 'mail.google.com', path: /./ }
];
const hostIs = (host, d) => host === d || host.endsWith('.' + d);
function isBlockedUrl(url) {
  let u; try { u = new URL(url); } catch (_) { return true; }
  const host = u.hostname.toLowerCase();
  if (BLOCK_HOSTS.some(d => hostIs(host, d))) return true;
  // vk.com/im?sel=... : выбранный диалог иногда передаётся параметром
  return BLOCK_PATHS.some(b => hostIs(host, b.host) && (b.path.test(u.pathname) || /[?&]sel=/.test(u.search) && b.host.startsWith('vk')));
}

// Выполняется внутри страницы. Берём элементы из документа и из window.__slMedia:
// многие плееры (SoundCloud, VK) создают звук через new Audio() и не вставляют его в страницу.
const PICK = `(() => {
  const found = new Set(document.querySelectorAll('video,audio'));
  // Многие современные плееры прячут media-элементы в открытых shadow DOM.
  const scan = root => {
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) {
        for (const media of el.shadowRoot.querySelectorAll('video,audio')) found.add(media);
        scan(el.shadowRoot);
      }
    }
  };
  try { scan(document); } catch (_) {}
  if (window.__slMedia) for (const r of window.__slMedia) { const e = r.deref(); if (e) found.add(e); }
  const all = [...found];
  if (all.some(e => typeof MediaStream !== 'undefined' && e.srcObject instanceof MediaStream)) return 'call';
  const ok = all.filter(e => e.readyState >= 1 && e.currentSrc !== '');
  const live = ok.filter(e => !e.paused && !e.ended && !e.muted && e.volume > 0);
  return live[0] || ok.sort((a, b) => (b.duration || 0) - (a.duration || 0))[0] || null;
})()`;
const PROBE = `(() => {
  const el = ${PICK};
  if (el === 'call') return { call: true };
  const md = (navigator.mediaSession && navigator.mediaSession.metadata) || {};
  if (!el) {
    // Некоторые сайты используют Web Audio/MediaSession без доступного audio/video элемента.
    if (!md.title && !md.artist) return null;
    return { title: String(md.title || document.title || '').slice(0, 200),
      artist: String(md.artist || '').slice(0, 120), t: 0, d: 0, paused: false, fallback: true };
  }
  return {
    title: String(md.title || document.title || '').slice(0, 200), artist: String(md.artist || '').slice(0, 120),
    t: el.currentTime || 0, d: isFinite(el.duration) ? el.duration : 0, paused: !!(el.paused || el.ended)
  };
})()`;
const ACT = body => `(() => { const el = ${PICK}; if (!el || el === 'call') return; ${body} })()`;
const COMMANDS = {
  toggle: () => ACT('if (el.paused) el.play(); else el.pause();'),
  seek: ratio => ACT(`if (isFinite(el.duration)) el.currentTime = el.duration * ${Math.min(1, Math.max(0, Number(ratio) || 0))};`)
};

let ctx = null, timer = null, busy = false;
const known = new Set();        // вкладки, у которых уже была карточка (остаются, даже если поставили на паузу)
const audibleTicks = new Map(); // сколько секунд подряд вкладка звучит (против мигания от одиночных звуков)

function init(c) {
  ctx = c;
  // Окно плеера подгоняет высоту под число карточек; якорь снизу, чтобы окно не уезжало за край экрана.
  ipcMain.on('np:size', (e, h) => {
    const url = e.senderFrame ? e.senderFrame.url : '';
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!/\/ui\/player\.html/.test(url) || !w || w.isDestroyed() || !Number.isFinite(h)) return;
    const next = Math.round(Math.min(560, Math.max(130, h)));
    const [cw, ch] = w.getContentSize();
    if (next === ch) return;
    const b = w.getBounds();
    w.setContentSize(cw, next);
    w.setPosition(b.x, b.y - (next - ch));
  });
}

async function probeTab(tab) {
  const wc = tab.view.webContents;
  try { return await wc.executeJavaScript(PROBE); } catch (_) { return null; }
}

async function tick() {
  if (busy) return;
  busy = true;
  try {
    const tabs = ctx.getTabs().filter(t => /^https?:/.test(t.url || ''));
    for (const id of [...known]) if (!tabs.some(t => t.id === id)) known.delete(id);
    const cards = [];
    for (const t of tabs) {
      const wc = t.view.webContents;
      if (wc.isDestroyed()) continue;
      const audible = wc.isCurrentlyAudible();
      audibleTicks.set(t.id, audible ? (audibleTicks.get(t.id) || 0) + 1 : 0);
      if ((!audible && !known.has(t.id)) || ctx.skip(t) || isBlockedUrl(t.url)) { known.delete(t.id); continue; }
      const host = new URL(t.url).hostname;
      const r = await probeTab(t);
      if (r && r.call) { known.delete(t.id); continue; }      // живой звонок: не показываем
      if (r) { known.add(t.id); cards.push({ ...r, tabId: t.id, host, muted: wc.isAudioMuted() }); }
      else if (audible && audibleTicks.get(t.id) >= 2) {
        // Звук есть, но элемента найти не удалось (например, Web Audio): показываем вкладку с ограниченным управлением.
        known.add(t.id);
        cards.push({ tabId: t.id, host, title: t.title || host, artist: '', t: 0, d: 0, paused: false, muted: wc.isAudioMuted(), fallback: true });
      } else known.delete(t.id);
    }
    cards.sort((a, b) => Number(a.paused) - Number(b.paused));   // играющие сверху
    ctx.send(cards);
  } finally { busy = false; }
}

function start() { stop(); tick(); timer = setInterval(tick, 1000); }
function stop() { if (timer) clearInterval(timer); timer = null; known.clear(); audibleTicks.clear(); }

// arg: { tab, v } — номер вкладки из карточки и значение (для перемотки).
async function command(name, arg) {
  const id = arg && Number(arg.tab);
  const tab = ctx.getTabs().find(t => t.id === id);
  if (!tab) return;
  const wc = tab.view.webContents;
  if (name === 'focus') return ctx.focusTab(tab.id);
  // Звук отключаем средствами браузера: это работает и для вкладок без найденного элемента.
  if (name === 'mute') { if (!wc.isDestroyed()) wc.setAudioMuted(!wc.isAudioMuted()); return tick(); }
  const make = COMMANDS[name];
  if (!make) return;
  try { await wc.executeJavaScript(make(arg.v), true); } catch (_) {}
  tick();
}

module.exports = { init, start, stop, command, isBlockedUrl };
