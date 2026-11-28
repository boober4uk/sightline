// Цензурирование текста страниц: настройки и связь со страницами.
// Данные только локальные (файл в папке данных приложения), в сеть ничего не отправляется.
// Сами замены делает pagePreload.js внутри страницы; здесь хранится конфигурация и рассылка обновлений.
const { app, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

const MAX_WORDS = 300, MAX_LEN = 80;
// Только для показа в Настройках: основы слов. Фактический поиск идёт по шаблонам в pagePreload.js.
const SAMPLES = [
  'хуй', 'хуя', 'нахуй', 'похуй', 'охуеть', 'пизда', 'пиздец', 'блядь', 'блять', 'ебать', 'ебал', 'ебан-', 'заебись', 'выебал', 'уёбок', 'ёб',
  'мудак', 'мудила', 'залупа', 'гондон', 'пидор', 'пидар', 'долбоёб', 'шлюха', 'сука',
  'fuck', 'motherfucker', 'shit', 'bitch', 'asshole', 'bastard', 'cunt', 'whore', 'slut', 'nigger', 'nigga'
];
let ctx = { getContents: () => [], isSettingsSender: () => false };
let cache = null;

const file = () => path.join(app.getPath('userData'), 'censor-settings.json');
const clean = c => ({
  enabled: !!(c && c.enabled), profanity: !c || c.profanity !== false, emails: !!(c && c.emails),
  style: c && c.style === 'full' ? 'full' : 'edges',   // edges: видны первая и последняя буквы
  highlight: !!(c && c.highlight),
  // Слишком короткие слова (одна буква) не принимаем: они закрыли бы половину страницы.
  words: [...new Set(((c && c.words) || []).map(w => String(w).trim().slice(0, MAX_LEN)).filter(w => w.length >= 2))].slice(0, MAX_WORDS)
});
function load() {
  if (cache) return cache;
  let raw = {}; try { raw = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch (_) {}
  return (cache = clean(raw));
}
const forSettings = c => ({ ...c, samples: SAMPLES });

// Что нельзя применить «на лету»: уже скрытый текст сам не вернётся, а подсветка и стиль относятся к тексту, который уже на странице.
function needsReload(a, b) {
  return a.enabled && (!b.enabled || (a.profanity && !b.profanity) || (a.emails && !b.emails) ||
    a.style !== b.style || a.highlight !== b.highlight || a.words.some(w => !b.words.includes(w)));
}

function set(inc) {
  const old = load(), next = clean(inc);
  try { fs.writeFileSync(file(), JSON.stringify(next)); } catch (_) { return { ok: false, error: 'Не удалось записать настройки цензурирования.' }; }
  cache = next;
  const reload = needsReload(old, next);
  for (const wc of ctx.getContents()) {
    if (wc.isDestroyed() || !/^https?:/.test(wc.getURL())) continue;
    if (reload) wc.reload(); else wc.send('cs:update', next);
  }
  return { ok: true, cfg: forSettings(next), reloaded: reload };
}

function init(c) {
  ctx = Object.assign(ctx, c);
  // Страница спрашивает настройки при загрузке. Отдаём только обычным сайтам, не внутренним страницам Sightline.
  ipcMain.on('cs:page', e => {
    const url = e.senderFrame ? e.senderFrame.url : '';
    e.returnValue = /^https?:/.test(url) ? load() : null;
  });
  ipcMain.handle('cs:cfg-get', e => (ctx.isSettingsSender(e) ? forSettings(load()) : null));
  ipcMain.handle('cs:cfg-set', (e, inc) => (ctx.isSettingsSender(e) && inc ? set(inc) : { ok: false }));
}

module.exports = { init, get: load };
