const { app, session } = require('electron');

const KEEP_DAYS = 30;          // на сколько дней продлевать «сеансовые» куки
const FLUSH_EVERY_MS = 15000;  // как часто принудительно писать куки на диск
let quitting = false;

const persistKey = c => `${c.name}|${c.domain}|${c.path}`;

const attached = new Set();
function attach(ses, extendSessionCookies = false) {
  if (attached.has(ses)) return;
  attached.add(ses);
  if (!extendSessionCookies) return;
  const busy = new Set();

  // Куки без срока жизни Chromium стирает при закрытии. Даём им срок
  ses.cookies.on('changed', (_e, c, _cause, removed) => {
    if (removed || !c.session || !c.domain) return;
    const key = persistKey(c);
    if (busy.has(key)) return;
    busy.add(key);
    const host = c.domain.replace(/^\./, '');
    const details = {
      url: `${c.secure ? 'https' : 'http'}://${host}${c.path || '/'}`,
      name: c.name, value: c.value, path: c.path || '/', secure: c.secure, httpOnly: c.httpOnly,
      sameSite: c.sameSite, expirationDate: Math.floor(Date.now() / 1000) + KEEP_DAYS * 86400
    };
    if (!c.hostOnly) details.domain = c.domain;
    ses.cookies.set(details).catch(() => {}).finally(() => busy.delete(key));
  });

}
function start() {
  attach(session.defaultSession, true);
  const flush = () => Promise.allSettled([...attached].map(async ses => { await ses.cookies.flushStore(); ses.flushStorageData(); }));
  const timer = setInterval(flush, FLUSH_EVERY_MS);
  timer.unref();

  // Перед выходом дожидаемся записи на диск
  app.on('before-quit', e => {
    if (quitting) return;
    quitting = true;
    e.preventDefault();
    flush().finally(() => app.quit());
  });
}

module.exports = { start, attach };
