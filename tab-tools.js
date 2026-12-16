// Мелкие инструменты вкладок: возврат закрытой вкладки, масштаб, печать, запись истории.
const MAX_CLOSED = 20;
let ctx = null;
const closed = [];

function init(c) { ctx = c; }

// Подписка на события новой вкладки: история посещений и заголовки.
function watchTab(tab) {
  const wc = tab.view.webContents;
  wc.on('did-navigate', (_e, url) => { if (!ctx.skipUrl(url)) ctx.library.visit(url, tab.title); });
  wc.on('page-title-updated', (_e, t) => { const u = wc.getURL(); if (!ctx.skipUrl(u)) ctx.library.title(u, t); });
}

function remember(tab) {
  if (!tab || !/^https?:\/\//i.test(tab.url || '') || ctx.skipUrl(tab.url)) return;   // защищённые сайты не запоминаем
  closed.push({ url: tab.url, profileId: tab.profileId, color: tab.color || '' });
  if (closed.length > MAX_CLOSED) closed.shift();
}
function reopen() {
  const index = closed.findLastIndex(c => c.profileId === ctx.getProfileId());
  if (index < 0) return false;
  const [c] = closed.splice(index, 1);
  const t = ctx.newTab(c.url, c.profileId);
  if (t && c.color) t.color = c.color;
  ctx.refresh();
  return true;
}

// Масштаб относится к странице во вкладке, а не к интерфейсу браузера.
function zoom(step) {
  const wc = ctx.getActiveWC();
  if (!wc || wc.isDestroyed()) return;
  const f = step === 0 ? 1 : Math.min(5, Math.max(0.25, Math.round((wc.getZoomFactor() + step) * 100) / 100));
  wc.setZoomFactor(f);
}
function print() {
  const wc = ctx.getActiveWC();
  if (wc && !wc.isDestroyed()) wc.print();   // в окне печати можно выбрать «Сохранить как PDF»
}

module.exports = { init, watchTab, remember, reopen, zoom, print };
