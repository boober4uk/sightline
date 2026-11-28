// Режим разработчика: правила подмены запросов через Chrome DevTools Protocol (Fetch domain)
const store = require('./store');

const log = [];
const attached = new Set();
let getHost = () => '';

const hostOf = u => { try { return new URL(u).hostname; } catch (_) { return ''; } };
const inDomain = (h, d) => !!d && (h === d || h.endsWith('.' + d));

function matches(r, req, pageHost) {
  if (!r.enabled || !r.domain) return false;               // правило обязано быть привязано к домену
  const d = r.domain.trim().toLowerCase();
  if (!inDomain(hostOf(req.url), d) && !inDomain(pageHost, d)) return false;
  if (r.method && r.method.toUpperCase() !== req.method) return false;
  if (r.urlContains && !req.url.includes(r.urlContains)) return false;
  return true;
}

function onPaused(wc, params) {
  const req = params.request;
  const send = (m, p) => wc.debugger.sendCommand(m, p).catch(() => {});
  const rule = store.get().rules.find(r => matches(r, req, getHost(wc)));
  if (!rule) return send('Fetch.continueRequest', { requestId: params.requestId });

  log.unshift({ time: new Date().toLocaleTimeString(), method: req.method, url: req.url.slice(0, 200), action: rule.block ? 'блок' : 'изменён', domain: rule.domain });
  if (log.length > 200) log.pop();
  if (rule.block) return send('Fetch.failRequest', { requestId: params.requestId, errorReason: 'BlockedByClient' });

  const o = { requestId: params.requestId };
  if (rule.urlFind) o.url = req.url.split(rule.urlFind).join(rule.urlReplace || '');
  let headers = Object.entries(req.headers).map(([name, value]) => ({ name, value }));
  const hs = rule.headers || [];
  for (const h of hs) {
    headers = headers.filter(x => x.name.toLowerCase() !== h.name.toLowerCase());
    if (!h.remove) headers.push({ name: h.name, value: h.value });
  }
  if (rule.bodyFind && req.postData) {
    o.postData = Buffer.from(req.postData.split(rule.bodyFind).join(rule.bodyReplace || '')).toString('base64');
    headers = headers.filter(x => x.name.toLowerCase() !== 'content-length');
    o.headers = headers;
  } else if (hs.length) o.headers = headers;
  send('Fetch.continueRequest', o);
}

function attach(wc) {
  if (attached.has(wc.id)) return;
  try {
    wc.debugger.attach('1.3');
    wc.debugger.on('message', (_e, method, params) => { if (method === 'Fetch.requestPaused') onPaused(wc, params); });
    wc.debugger.sendCommand('Fetch.enable', { patterns: [{ urlPattern: '*' }] }).catch(() => {});
    attached.add(wc.id);
  } catch (err) { console.log('[intercept] attach failed:', err.message); }
}

function detach(wc) {
  if (!attached.has(wc.id)) return;
  try { wc.debugger.sendCommand('Fetch.disable').catch(() => {}); wc.debugger.detach(); } catch (_) {}
  attached.delete(wc.id);
}

const init = o => { getHost = o.getHost; };
const sync = (wcs, on) => wcs.forEach(wc => (on ? attach(wc) : detach(wc)));
const clear = () => { log.length = 0; };

module.exports = { init, attach, detach, sync, log, clear };
