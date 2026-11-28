const { app, session } = require('electron');
const store = require('./store');

// Sightline interprets the launch flag as "never inherit the OS proxy".
// Consume Chromium's global veto before its networking session starts.
const skipSystemProxy = app.commandLine.hasSwitch('no-proxy-server') || process.argv.includes('--no-proxy-server');
if (app.commandLine.hasSwitch('no-proxy-server')) app.commandLine.removeSwitch('no-proxy-server');

const pacScheme = p => (p.scheme === 'socks5' ? 'SOCKS5' : p.scheme === 'https' ? 'HTTPS' : 'PROXY');
const activeProxy = cfg => cfg.list.find(x => x.id === cfg.activeId);
const siteDomains = sites => [...new Set((sites || []).map(s => String(s).trim().toLowerCase().replace(/\.$/, '')).filter(Boolean))].sort();

function routeKey(cfg) {
  const p = activeProxy(cfg);
  if (p && (cfg.mode === 'all' || cfg.mode === 'sites' || cfg.mode === 'bypass')) {
    return JSON.stringify([cfg.mode, p.scheme, p.host, p.port, p.user, p.passEnc,
      cfg.mode === 'sites' ? siteDomains(cfg.sites) : null,
      cfg.mode === 'bypass' ? siteDomains(cfg.bypass) : null]);
  }
  return cfg.mode === 'system' && !skipSystemProxy ? 'system' : 'direct';
}

async function apply({ closeConnections = false } = {}) {
  const cfg = store.get().proxy;
  const { mode, sites } = cfg;
  const p = activeProxy(cfg);
  const ses = session.defaultSession;
  let config = { mode: 'direct' };
  if (mode === 'system' && !skipSystemProxy) config = { mode: 'system' };
  if (p && mode === 'all') config = { mode: 'fixed_servers', proxyRules: `${p.scheme}://${p.host}:${p.port}`, proxyBypassRules: '<local>' };
  if (p && mode === 'bypass') {
    const rules = ['<local>', ...siteDomains(cfg.bypass).flatMap(d => [d, '*.' + d])].join(';');
    config = { mode: 'fixed_servers', proxyRules: `${p.scheme}://${p.host}:${p.port}`, proxyBypassRules: rules };
  }
  if (p && mode === 'sites') {
    const domains = siteDomains(sites);
    const route = JSON.stringify(`${pacScheme(p)} ${p.host}:${p.port}; DIRECT`);
    const pacBody = `function FindProxyForURL(u,h){h=h.toLowerCase().replace(/\\.$/,"");var L=${JSON.stringify(domains)};` +
      `for(var i=0;i<L.length;i++){if(h===L[i]||dnsDomainIs(h,"."+L[i]))return ${route};}return "DIRECT";}`;
    config = { mode: 'pac_script', pacScript: 'data:application/x-ns-proxy-autoconfig;base64,' + Buffer.from(pacBody).toString('base64') };
  }
  await ses.setProxy(config);
  if (closeConnections) {
    await ses.clearAuthCache();
    await ses.closeAllConnections();
  }
}

// Замер: внешний IP и время ответа тестовых сайтов (напрямую или через выбранный прокси)
async function probe(id) {
  const cfg = store.get().proxy;
  const p = cfg.list.find(x => x.id === id);
  const ses = session.fromPartition('probe-' + Date.now() + Math.random());
  await ses.setProxy(p ? { proxyRules: `${p.scheme}://${p.host}:${p.port}` } : { mode: 'direct' });
  const timed = async (url, wantBody) => {
    const t0 = Date.now();
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await ses.fetch(url, { signal: ctl.signal, cache: 'no-store' });
      let body = '';
      if (wantBody) body = await r.text(); else if (r.body) r.body.cancel();
      return { ok: true, ms: Date.now() - t0, status: r.status, body };
    } catch (err) {
      return { ok: false, ms: Date.now() - t0, error: String(err.message || err).slice(0, 80) };
    } finally { clearTimeout(to); }
  };
  let ip = '', ipMs = 0;
  for (const u of ['https://api.ipify.org', 'https://ifconfig.me/ip']) {
    const r = await timed(u, true);
    if (r.ok && r.body.trim()) { ip = r.body.trim().slice(0, 64); ipMs = r.ms; break; }
  }
  const sites = await Promise.all(cfg.testSites.filter(Boolean).map(async url => ({ url, ...(await timed(url, false)) })));
  return { name: p ? p.name : 'Напрямую', ip, ipMs, sites };
}

module.exports = { apply, probe, routeKey, skipSystemProxy };
