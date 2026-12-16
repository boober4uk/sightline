const { ipcRenderer, webFrame, contextBridge } = require('electron');

const cfg = ipcRenderer.sendSync('sl:page-config', location.hostname);

/* ---------- Подмена признаков (выполняется в мире страницы) ---------- */
function spoof(c) {
  const def = (o, p, g) => { try { Object.defineProperty(o, p, { get: g, configurable: true }); } catch (_) {} };
  const N = Navigator.prototype, S = Screen.prototype;
  if (c.platform) def(N, 'platform', () => c.platform);
  if (c.language) {
    def(N, 'language', () => c.language);
    def(N, 'languages', () => Object.freeze([c.language, c.language.split('-')[0]]));
  }
  if (c.hardwareConcurrency) def(N, 'hardwareConcurrency', () => c.hardwareConcurrency);
  if (c.deviceMemory) def(N, 'deviceMemory', () => c.deviceMemory);
  if (c.userAgent) {
    def(N, 'userAgent', () => c.userAgent);
    def(N, 'appVersion', () => c.userAgent.replace(/^Mozilla\//, ''));
    def(N, 'userAgentData', () => undefined);
  }
  if (c.screenWidth && c.screenHeight) {
    def(S, 'width', () => c.screenWidth); def(S, 'availWidth', () => c.screenWidth);
    def(S, 'height', () => c.screenHeight); def(S, 'availHeight', () => c.screenHeight - 40);
  }
  if (c.colorDepth) { def(S, 'colorDepth', () => c.colorDepth); def(S, 'pixelDepth', () => c.colorDepth); }
  for (const K of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
    const P = window[K] && window[K].prototype;
    if (!P) continue;
    const orig = P.getParameter;
    P.getParameter = function (p) {
      if (p === 37445 && c.webglVendor) return c.webglVendor;
      if (p === 37446 && c.webglRenderer) return c.webglRenderer;
      return orig.call(this, p);
    };
  }
  if (c.canvasNoise) {
    let s = (c.seed >>> 0) || 1;
    const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
    const noise = d => {
      for (let i = 0; i < 24; i++) d[Math.floor(rnd() * (d.length / 4)) * 4 + Math.floor(rnd() * 3)] ^= 1;
    };
    const gid = CanvasRenderingContext2D.prototype.getImageData;
    CanvasRenderingContext2D.prototype.getImageData = function (...a) { const im = gid.apply(this, a); noise(im.data); return im; };
    const td = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (...a) {
      try {
        const w = this.width, h = this.height;
        if (w * h > 0 && w * h < 4e6) {
          const t = document.createElement('canvas'); t.width = w; t.height = h;
          const x = t.getContext('2d'); x.drawImage(this, 0, 0);
          const im = gid.call(x, 0, 0, w, h); noise(im.data); x.putImageData(im, 0, 0);
          return td.apply(t, a);
        }
      } catch (_) {}
      return td.apply(this, a);
    };
  }
}

/* ---------- Внутренние страницы управления: настройки и расширения ---------- */
if (cfg.isGmail) {
  const call = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
  contextBridge.exposeInMainWorld('sl', {
    googleStatus: () => call('google:status'),
    gmailList: () => call('gmail:list'),
    gmailGet: id => call('gmail:get', id),
    gmailSend: message => call('gmail:send', message)
  });
} else if (cfg.isSettings || cfg.isExtensions) {
  const call = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
  contextBridge.exposeInMainWorld('sl', {
    googleStatus: () => call('google:status'),
    googleProfiles: () => call('google:profiles'),
    googleConnect: (clientId, profileDirectory) => call('google:connect', clientId, profileDirectory),
    googleDisconnect: () => call('google:disconnect'),
    googleOpenConsole: page => call('google:open-console', page),
    googleOpenMail: () => call('google:open-mail'),
    getConfig: () => call('cfg:get'),
    setConfig: c => call('cfg:set', c),
    probe: id => call('probe:run', id),
    getLog: () => call('log:get'),
    clearLog: () => call('log:clear'),
    extList: () => call('ext:list'),
    extInstall: input => call('ext:install', input),
    extDownload: input => call('ext:download', input),
    extPickFile: () => call('ext:pick-file'),
    extPickFolder: () => call('ext:pick-folder'),
    extToggle: (id, on) => call('ext:toggle', id, on),
    extRemove: id => call('ext:remove', id),
    extReload:id=>call('ext:reload',id),extCheck:id=>call('ext:check',id),extPin:(id,value)=>call('ext:pin',id,value),extGrant:(id,group,value)=>call('ext:grant',id,group,value),extOpen:(id,kind)=>call('ext:open',id,kind),
    dlGet: () => call('dl:cfg-get'),
    dlSet: c => call('dl:cfg-set', c),
    csGet: () => call('cs:cfg-get'),
    csSet: c => call('cs:cfg-set', c)
  });
} else {
  // Capture the physical right-click gesture before page handlers can suppress
  // the contextmenu event. Main opens Sightline's menu on a second click only
  // when Chromium did not emit its native context-menu event.
  if (process.isMainFrame) {
    const describeTarget = event => {
      const target = event.target instanceof Element ? event.target : null;
      const link = target && target.closest('a[href]');
      const image = target && (target.closest('img') || target);
      const editable = target && (target.isContentEditable || !!target.closest('input,textarea,select,[contenteditable="true"],[role="textbox"]'));
      let selectionText = '';
      try { selectionText = String(window.getSelection()?.toString() || '').slice(0, 1000); } catch (_) {}
      return {
        x: Number(event.clientX) || 0,
        y: Number(event.clientY) || 0,
        linkURL: link?.href || '',
        srcURL: image && image.tagName === 'IMG' ? image.currentSrc || image.src || '' : '',
        selectionText,
        isEditable: !!editable
      };
    };
    window.addEventListener('pointerdown', event => {
      if (event.button !== 2 || event.isPrimary === false) return;
      try { ipcRenderer.send('sl:context-down', describeTarget(event)); } catch (_) {}
    }, true);

    const accentColor = () => {
      try {
        const meta = document.querySelector('meta[name="theme-color" i]')?.content;
        const candidates = [meta, getComputedStyle(document.documentElement).backgroundColor,
          document.body && getComputedStyle(document.body).backgroundColor,
          ...Array.from(document.querySelectorAll('header,nav,main,[role="main"]')).slice(0, 3).map(el => getComputedStyle(el).backgroundColor)];
        const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
        if (!ctx) return '#ffffff';
        for (const candidate of candidates) {
          if (!candidate || /^(transparent|rgba?\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\))$/i.test(String(candidate).trim())) continue;
          const probe = document.createElement('span'); probe.style.color = String(candidate);
          if (!probe.style.color) continue;
          ctx.fillStyle = probe.style.color;
          const color = ctx.fillStyle;
          let match = color.match(/^#([0-9a-f]{3})$/i);
          if (match) return '#' + match[1].split('').map(x => x + x).join('').toLowerCase();
          match = color.match(/^#([0-9a-f]{6})$/i);
          if (match) return '#' + match[1].toLowerCase();
          match = color.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
          if (match) return '#' + match.slice(1, 4).map(x => Number(x).toString(16).padStart(2, '0')).join('');
        }
      } catch (_) {}
      return '#ffffff';
    };
    let accentTimer = 0, lastAccent = '';
    const reportAccent = () => {
      clearTimeout(accentTimer);
      accentTimer = setTimeout(() => {
        const color = accentColor();
        if (color !== lastAccent) { lastAccent = color; try { ipcRenderer.send('sl:page-accent', color); } catch (_) {} }
      }, 180);
    };
    const observeAccent = () => {
      if (!document.documentElement || window.__slAccentObserver) return;
      window.__slAccentObserver = new MutationObserver(reportAccent);
      window.__slAccentObserver.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class', 'content'] });
      reportAccent();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', observeAccent, { once: true });
    else observeAccent();
    window.addEventListener('load', reportAccent, { once: true });

    // Replace the Chrome-only install control on Chrome Web Store pages with
    // native Sightline actions. The original button is hidden, not intercepted.
    if (cfg.isChromeWebStore) {
      const extensionId = () => {
        const match = location.pathname.match(/(?:^|\/)([a-p]{32})(?:\/|$)/);
        return match ? match[1] : '';
      };
      const actionStyle = `
        #sl-store-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0;max-width:100%;font:500 13px/1.2 Arial,sans-serif}
        #sl-store-actions button{appearance:none;border:1px solid #222;border-radius:999px;padding:11px 18px;min-height:40px;font:600 13px Arial,sans-serif;cursor:pointer;transition:filter .15s,transform .15s}
        #sl-store-actions button:hover{filter:brightness(1.12)} #sl-store-actions button:active{transform:translateY(1px)}
        #sl-store-download{background:#111;color:#fff;border-color:#111} #sl-store-install{background:#fff;color:#202124;border-color:#dadce0}
        #sl-store-status{flex-basis:100%;font-size:12px;color:#5f6368;min-height:14px}
        #sl-store-status[data-kind=bad]{color:#b3261e} #sl-store-status[data-kind=good]{color:#137333}
      `;
      const roots = new Set();
      const observed = new WeakSet();
      const addStyle = root => {
        if (root.querySelector?.('#sl-store-actions-style')) return;
        const style = document.createElement('style'); style.id = 'sl-store-actions-style'; style.textContent = actionStyle;
        (root instanceof ShadowRoot ? root : (root.head || root)).appendChild(style);
      };
      const allElements = root => {
        const found = [];
        const visit = node => {
          if (!node?.querySelectorAll) return;
          for (const el of node.querySelectorAll('*')) {
            found.push(el);
            if (el.shadowRoot) visit(el.shadowRoot);
          }
        };
        visit(root); return found;
      };
      const scanStore = () => {
        if (!extensionId()) return;
        const candidates = [];
        const rootsToScan = [document, ...allElements(document).map(el => el.shadowRoot).filter(Boolean)];
        for (const root of rootsToScan) {
          if (!root || !root.querySelectorAll) continue;
          if (!observed.has(root)) {
            observed.add(root);
            try { new MutationObserver(scanStore).observe(root, { subtree: true, childList: true, attributes: true }); } catch (_) {}
          }
          for (const el of root.querySelectorAll('button,[role="button"],cr-button')) {
            if (el.id === 'sl-store-actions' || el.closest?.('#sl-store-actions')) continue;
            const visible = String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
            const label = String(el.getAttribute('aria-label') || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
            const isStoreInstall = /^(add to chrome|добавить в chrome|установить|install)$/i.test(visible) || /^(add to chrome|добавить в chrome|install)$/i.test(label);
            if (isStoreInstall) candidates.push({ el, root, priority: /^(add to chrome|добавить в chrome)$/i.test(visible) ? 0 : 1 });
          }
        }
        const target = candidates.filter(x => x.el.isConnected && !x.el.closest?.('#sl-store-actions')).sort((a, b) => a.priority - b.priority)[0];
        if (!target || target.el.parentElement?.querySelector('#sl-store-actions')) return;
        const native = target.el;
        native.style.setProperty('display', 'none', 'important');
        const root = target.root;
        addStyle(root);
        const wrap = document.createElement('div'); wrap.id = 'sl-store-actions';
        const download = document.createElement('button'); download.id = 'sl-store-download'; download.type = 'button'; download.textContent = 'Скачать CRX';
        const install = document.createElement('button'); install.id = 'sl-store-install'; install.type = 'button'; install.textContent = 'Установить в Sightline';
        const status = document.createElement('span'); status.id = 'sl-store-status'; status.setAttribute('role', 'status');
        const setBusy = value => { download.disabled = value; install.disabled = value; };
        const run = action => {
          const id = extensionId(); if (!id) return;
          setBusy(true); status.dataset.kind = ''; status.textContent = action === 'download' ? 'Подготавливаю загрузку…' : 'Устанавливаю расширение…';
          ipcRenderer.send(action === 'download' ? 'ext:store-download' : 'ext:store-install');
        };
        download.addEventListener('click', () => run('download'));
        install.addEventListener('click', () => run('install'));
        wrap.append(download, install, status);
        native.parentElement?.insertBefore(wrap, native.nextSibling);
        roots.add(root);
      };
      ipcRenderer.on('ext:store-action-result', (_event, result) => {
        for (const root of roots) {
          const status = root.querySelector?.('#sl-store-status');
          const download = root.querySelector?.('#sl-store-download');
          const install = root.querySelector?.('#sl-store-install');
          if (!status) continue;
          status.dataset.kind = result?.ok ? 'good' : result?.cancelled ? '' : 'bad';
          status.textContent = result?.cancelled ? 'Загрузка отменена.' : result?.ok
            ? (result.action === 'download' ? `Сохранено: ${result.name || 'расширение'}` : `Установлено: ${result.name || 'расширение'}`)
            : (result?.error || 'Не удалось выполнить действие.');
          if (download) download.disabled = false;
          if (install) install.disabled = false;
        }
      });
      const observer = new MutationObserver(scanStore);
      if (document.documentElement) observer.observe(document.documentElement, { subtree: true, childList: true });
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scanStore, { once: true });
      else scanStore();
      const timer = setInterval(scanStore, 900);
      setTimeout(() => clearInterval(timer), 30000);
    }
  }
  contextBridge.exposeInMainWorld('sightlineNotify', {
    shown: () => ipcRenderer.send('sl:notification')
  });
  webFrame.executeJavaScript(`(() => {
    const reportShown = () => {
      try { window.sightlineNotify && window.sightlineNotify.shown(); } catch (_) {}
    };
    if (window.Notification && !window.Notification.__sightlineWrapped) {
      const NativeNotification = window.Notification;
      window.Notification = new Proxy(NativeNotification, {
        construct(target, args) {
          const notification = Reflect.construct(target, args);
          notification.addEventListener('show', reportShown);
          return notification;
        }
      });
      try { window.Notification.__sightlineWrapped = true; } catch (_) {}
    }
    const registration = window.ServiceWorkerRegistration && window.ServiceWorkerRegistration.prototype;
    if (registration && typeof registration.showNotification === 'function' && !registration.showNotification.__sightlineWrapped) {
      const showNotification = registration.showNotification;
      registration.showNotification = function (...args) {
        return showNotification.apply(this, args).then(result => {
          reportShown();
          return result;
        });
      };
      try { registration.showNotification.__sightlineWrapped = true; } catch (_) {}
    }
  })()`);
  if (cfg.isStart) contextBridge.exposeInMainWorld('slStart', {
    getRecent: () => ipcRenderer.invoke('start:get'),
    remove: host => ipcRenderer.invoke('start:remove', host),
    suggest: text => ipcRenderer.invoke('start:suggest', text)
  });
  if (cfg.fp && cfg.fp.enabled) webFrame.executeJavaScript('(' + spoof.toString() + ')(' + JSON.stringify(cfg.fp) + ')');
  // Мини-плеер: запоминаем элементы <audio>/<video>, которые начали играть, даже если их нет в DOM
  // (SoundCloud и VK создают звук через new Audio()). Ничего не отправляется в сеть.
  if (window.top === window) webFrame.executeJavaScript(`(() => {
    if (window.__slMedia) return;
    const list = new Set(), seen = new WeakSet();
    Object.defineProperty(window, '__slMedia', { value: list });
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (...a) {
      try { if (!seen.has(this) && list.size < 20) { seen.add(this); list.add(new WeakRef(this)); } } catch (_) {}
      return play.apply(this, a);
    };
  })()`);
  // Цензурирование: мат, e-mail и ваши слова в тексте страницы заменяются звёздочками.
  // Работает во всех вкладках, пока включено в Настройках, и не зависит от режима «Демо».
  // Меняется только показ текста на экране. Исходный код страницы, адреса, поля ввода и вложенные фреймы не затрагиваются.
  if (window.top === window) {
    const B = '(?<![\\p{L}\\p{N}])', L = '[\\p{L}]*';
    const PROFANITY = [
      B + '(?:на|по|до|за|от|у|вы|не|ни|о|во|в)?х[уy](?:й|я|ё|е|и|ю)' + L,
      B + '(?:вы|за|на|по|от|до|об|у|про|раз|под|при|пере|вз|съ|с|не)?(?:еб(?:а[лнтш]|у[тч]|ё[тш]|и[сл]|ло|лан|ну|ок|ищ)|ёб(?:н|т|ы))' + L,
      B + '(?:вы|за|на|по|от|до|рас|вз|рас|с|о|пере)?пизд' + L,
      B + 'ёб(?![\\p{L}\\p{N}])',
      B + 'бля(?:д|ть|т)' + L, B + 'мудак' + L, B + 'мудил' + L, B + 'залуп' + L, B + 'г[оа]ндон' + L,
      B + 'п[ие]д[оа]р' + L, B + 'долбо[её]б' + L, B + 'шлюх' + L, B + 'сук(?:а|и|е|у|ой|ам|ами)(?![\\p{L}\\p{N}])',
      B + '(?:mother)?fuck' + L, B + 'shit' + L, B + 'bitch' + L, B + 'asshole' + L, B + 'bastard' + L, B + 'cunt' + L,
      B + 'whore' + L, B + 'slut' + L, B + 'nigg(?:er|a)' + L
    ];
    const EMAIL = '[\\p{L}\\p{N}._%+-]+@[\\p{L}\\p{N}-]+(?:\\.[\\p{L}\\p{N}-]+)+';
    const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT']);
    const esc = w => String(w).replace(/[.*+?^$()|[\]{}\\]/g, '\\$&');
    // Способы скрытия. Длина текста не меняется, поэтому повторный проход ничего не находит.
    const star = m => '*'.repeat(m.length);
    const edges = m => (m.length <= 2 ? star(m) : m[0] + '*'.repeat(m.length - 2) + m[m.length - 1]);   // видны первая и последняя буквы
    const email = m => {   // видна первая половина имени до @, остальное имя скрыто, адрес сайта после @ не трогаем
      const at = m.lastIndexOf('@'), keep = Math.floor(at / 2);
      return m.slice(0, keep) + '*'.repeat(at - keep) + m.slice(at);
    };
    let rules = [], watching = false, marks = null, added = 0;

    // Порядок важен: свои слова скрываются полностью раньше, чем сработает правило для почты.
    const build = c => {
      if (!c || !c.enabled) return [];
      const out = [];
      const words = (c.words || []).map(esc);
      if (words.length) out.push({ rx: new RegExp(words.join('|'), 'giu'), mask: star });
      if (c.emails) out.push({ rx: new RegExp(EMAIL, 'giu'), mask: email });
      if (c.profanity) out.push({ rx: new RegExp(PROFANITY.join('|'), 'giu'), mask: c.style === 'full' ? star : edges });
      return out;
    };

    // Подсветка через CSS Custom Highlight: текст страницы не оборачивается в новые элементы.
    const setMarks = on => {
      try {
        if (!on) { if (marks) { CSS.highlights.delete('sl-censor'); marks = null; } return; }
        if (marks || !('highlights' in CSS)) return;
        marks = new Highlight();
        CSS.highlights.set('sl-censor', marks);
        const sheet = new CSSStyleSheet();
        sheet.replaceSync('::highlight(sl-censor){background-color:rgba(255,122,26,.45);color:inherit}');
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      } catch (_) { marks = null; }
    };

    function fix(n) {
      const p = n.parentElement;
      if (!p || SKIP.has(p.tagName) || p.isContentEditable || !n.nodeValue) return;
      const src = n.nodeValue, hits = [];
      let t = src;
      for (const r of rules) t = t.replace(r.rx, (m, off) => { hits.push([off, m.length]); return r.mask(m); });
      if (t === src) return;
      n.nodeValue = t;
      if (!marks) return;
      for (const [off, len] of hits) {
        try { const r = document.createRange(); r.setStart(n, off); r.setEnd(n, off + len); marks.add(r); } catch (_) {}
      }
      // Убираем подсветку у удалённых со страницы узлов, чтобы не копить память.
      if (++added % 500 === 0) for (const r of [...marks]) if (!r.startContainer.isConnected) marks.delete(r);
    }
    function scan(root) {
      if (root.nodeType === 3) return fix(root);
      if (root.nodeType !== 1 && root.nodeType !== 9) return;
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) fix(n);
    }
    const mo = new MutationObserver(list => {
      if (!rules.length) return;
      for (const m of list) {
        if (m.type === 'characterData') fix(m.target);
        else for (const a of m.addedNodes) scan(a);
      }
    });
    const apply = c => {
      rules = build(c);
      setMarks(rules.length > 0 && !!c.highlight);
      if (!rules.length) return;
      if (!watching) { mo.observe(document, { childList: true, subtree: true, characterData: true }); watching = true; }
      scan(document);
    };
    try { apply(ipcRenderer.sendSync('cs:page')); } catch (_) {}
    document.addEventListener('DOMContentLoaded', () => { if (rules.length) scan(document); });
    ipcRenderer.on('cs:update', (_e, c) => apply(c));
  }
  if (window.top === window) initPage();
}

/* ---------- Правки страницы, баннер защищённого сайта ---------- */
function initPage() {
  const edits = cfg.edits || [];
  let root = null, host = null;
  const MOVE_CSS = '.hl{position:fixed;pointer-events:none;border:2px solid #ff7a1a;border-radius:4px;background:#ff7a1a14;box-shadow:0 0 0 1px #000a,0 0 18px #ff7a1a40}' +
    '.hl i{position:absolute;top:-22px;left:-2px;padding:1px 7px;border-radius:4px 4px 0 0;background:#ff7a1a;color:#1a1006;font:600 11px/18px system-ui,sans-serif;white-space:nowrap;font-style:normal}' +
    '.hud{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);display:flex;align-items:center;gap:14px;padding:9px 10px 9px 16px;background:#111113ee;color:#ececee;border:1px solid #2d2d33;border-radius:999px;box-shadow:0 12px 36px #000a;font:12.5px system-ui,sans-serif}' +
    '.hud b{font-weight:600}.hud span{color:#8d8d95}.hud kbd{font:11px ui-monospace,Consolas,monospace;padding:1px 5px;border:1px solid #333;border-radius:4px;color:#b5b5b5}' +
    '.hud button{padding:6px 14px;background:transparent;color:#ececee;border:1px solid #2d2d33;border-radius:999px;font:inherit;cursor:pointer;margin:0}.hud button:hover{border-color:#ff7a1a;color:#ececee}' +
    '.hud button.ok{background:#ff7a1a;border-color:#ff7a1a;color:#1a1006;font-weight:600}';

  function R() {
    if (root) return root;
    const h = document.createElement('div');
    h.style.cssText = 'all:initial;position:fixed;z-index:2147483647;top:0;left:0;';
    host = h;
    root = h.attachShadow({ mode: 'closed' });
    root.innerHTML = '<style>.t{position:fixed;top:30px;left:50%;transform:translateX(-50%);background:#000;color:#fff;border:1px solid #ff7a1a;border-radius:8px;padding:8px 14px;font:13px monospace}' +
      '.p{position:fixed;top:30px;left:50%;transform:translateX(-50%);width:min(520px,90vw);background:#050505;color:#eee;border:1px solid #ff7a1a;border-radius:10px;padding:14px;font:13px monospace}' +
      '.p textarea{width:100%;height:110px;background:#000;color:#fff;border:1px solid #333;border-radius:6px;padding:8px;font:inherit;box-sizing:border-box}' +
      '.p button{margin:10px 8px 0 0;padding:6px 14px;background:#000;color:#fff;border:1px solid #444;border-radius:6px;font:inherit;cursor:pointer}' +
      '.p button:hover{border-color:#ff7a1a;color:#ff7a1a}.b{position:fixed;top:0;left:0;right:0;height:20px;text-align:center;font:bold 11px/20px monospace;color:#fff;pointer-events:none;letter-spacing:.15em}' + MOVE_CSS + '</style>';
    (document.documentElement || document).appendChild(h);
    return root;
  }
  const el = (cls, html) => { const d = document.createElement('div'); d.className = cls; if (html) d.textContent = html; R().appendChild(d); return d; };
  const toast = msg => { const t = el('t', msg); setTimeout(() => t.remove(), 3500); };

  function sel(e) {
    const parts = [];
    while (e && e.nodeType === 1 && e !== document.body) {
      if (e.id && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); break; }
      let i = 1, s = e;
      while ((s = s.previousElementSibling)) if (s.tagName === e.tagName) i++;
      parts.unshift(e.tagName.toLowerCase() + ':nth-of-type(' + i + ')');
      e = e.parentElement;
    }
    return (parts[0] && parts[0][0] === '#' ? '' : 'body > ') + parts.join(' > ');
  }
  const save = ed => ipcRenderer.send('sl:save-edit', location.hostname, ed);

  function findText(old) {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n; while ((n = w.nextNode())) if (n.nodeValue === old) return n;
    return null;
  }
  function applyEdits() {
    if (!document.body) return;
    for (const e of edits) {
      try {
        if (e.type === 'text' && e.old !== e.new) {
          const host = document.querySelector(e.sel);
          let node = host && e.idx >= 0 ? host.childNodes[e.idx] : null;
          if (!node || node.nodeType !== 3 || node.nodeValue !== e.old) node = findText(e.old);
          if (node) node.nodeValue = e.new;
        } else if (e.type === 'move') {
          const x = document.querySelector(e.sel); if (x) x.style.setProperty('translate', e.dx + 'px ' + e.dy + 'px');
        } else if (e.type === 'hide') {
          const x = document.querySelector(e.sel); if (x) x.style.setProperty('display', 'none', 'important');
        }
      } catch (_) {}
    }
  }
  let timer = null;
  const schedule = () => { clearTimeout(timer); timer = setTimeout(applyEdits, 300); };

  document.addEventListener('DOMContentLoaded', () => {
    applyEdits();
    if (edits.length) new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, characterData: true });
    if (cfg.env) { const b = el('b', cfg.env.label); b.style.background = cfg.env.color; }
  });

  /* Команды из контекстного меню */
  function editText(x, y) {
    const t = document.elementFromPoint(x, y); if (!t) return;
    let node = null;
    const r = document.caretRangeFromPoint && document.caretRangeFromPoint(x, y);
    if (r && r.startContainer.nodeType === 3 && t.contains(r.startContainer)) node = r.startContainer;
    if (!node) node = [...t.childNodes].find(n => n.nodeType === 3 && n.nodeValue.trim());
    if (!node) return toast('Здесь нет текста для замены');
    const parent = node.parentElement, idx = [...parent.childNodes].indexOf(node), old = node.nodeValue;
    const p = el('p');
    const ta = document.createElement('textarea'); ta.value = old; p.appendChild(ta);
    const ok = document.createElement('button'); ok.textContent = 'Сохранить';
    const no = document.createElement('button'); no.textContent = 'Отмена';
    p.append(ok, no); ta.focus();
    no.onclick = () => p.remove();
    ok.onclick = () => {
      const val = ta.value; p.remove();
      if (val === old) return;
      node.nodeValue = val;
      const ed = { type: 'text', sel: sel(parent), idx, old, new: val };
      edits.push(ed); save(ed); toast('Правка сохранена для ' + location.hostname);
    };
  }

  function moveMode(x, y) {
    const t = document.elementFromPoint(x, y);
    if (!t || t === document.body || t === document.documentElement) return;
    const s = sel(t), ex = edits.find(e => e.type === 'move' && e.sel === s);
    let dx = ex ? ex.dx : 0, dy = ex ? ex.dy : 0, sx = 0, sy = 0, bx = dx, by = dy, drag = false;
    const prev = { translate: t.style.getPropertyValue('translate'), cursor: t.style.cursor, opacity: t.style.opacity, select: document.documentElement.style.userSelect };
    R();
    const box = document.createElement('div'); box.className = 'hl';
    const tag = document.createElement('i'); box.append(tag);
    const hud = document.createElement('div'); hud.className = 'hud';
    const title = document.createElement('b'); title.textContent = 'Перенос элемента';
    const pos = document.createElement('span');
    const hint = document.createElement('span');
    hint.append('Тяните мышью или ', Object.assign(document.createElement('kbd'), { textContent: '←↑↓→' }), ' (Shift: шаг 10)');
    const mk = (label, cls, fn) => { const b = document.createElement('button'); b.textContent = label; if (cls) b.className = cls; b.addEventListener('click', fn); return b; };
    hud.append(title, pos, hint, mk('Сбросить', '', () => { dx = 0; dy = 0; apply(); }), mk('Отмена', '', () => finish(false)), mk('Готово', 'ok', () => finish(true)));
    root.append(box, hud);
    t.style.cursor = 'grab';
    document.documentElement.style.userSelect = 'none';

    const paint = () => {
      const r = t.getBoundingClientRect();
      Object.assign(box.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
      tag.textContent = t.tagName.toLowerCase() + (t.id ? '#' + t.id : '');
      pos.textContent = 'X ' + Math.round(dx) + '  Y ' + Math.round(dy);
    };
    const apply = () => { t.style.setProperty('translate', dx + 'px ' + dy + 'px'); paint(); };
    paint();

    const own = e => e.target === host;     // клики по панели не перехватываем
    const down = e => {
      if (own(e)) return;
      e.preventDefault(); e.stopPropagation();
      if (e.button !== 0 || !t.contains(e.target)) return;
      drag = true; sx = e.clientX; sy = e.clientY; bx = dx; by = dy;
      t.style.cursor = 'grabbing'; t.style.opacity = '.85';
    };
    const move = e => {
      if (!drag) return;
      dx = bx + e.clientX - sx; dy = by + e.clientY - sy;
      apply(); e.preventDefault();
    };
    const up = () => { if (!drag) return; drag = false; t.style.cursor = 'grab'; t.style.opacity = prev.opacity; };
    const block = e => { if (!own(e)) { e.preventDefault(); e.stopPropagation(); } };
    const key = e => {
      if (e.key === 'Enter') { e.preventDefault(); return finish(true); }
      if (e.key === 'Escape') { e.preventDefault(); return finish(false); }
      const step = e.shiftKey ? 10 : 1;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (d) { e.preventDefault(); e.stopPropagation(); dx += d[0]; dy += d[1]; apply(); }
    };
    const repaint = () => paint();
    function finish(ok) {
      window.removeEventListener('mousedown', down, true); window.removeEventListener('mousemove', move, true);
      window.removeEventListener('mouseup', up, true); window.removeEventListener('keydown', key, true);
      window.removeEventListener('click', block, true); window.removeEventListener('scroll', repaint, true);
      window.removeEventListener('resize', repaint, true);
      box.remove(); hud.remove();
      t.style.cursor = prev.cursor; t.style.opacity = prev.opacity; document.documentElement.style.userSelect = prev.select;
      if (!ok) { prev.translate ? t.style.setProperty('translate', prev.translate) : t.style.removeProperty('translate'); return; }
      const ed = { type: 'move', sel: s, dx, dy };
      const i = edits.findIndex(q => q.type === 'move' && q.sel === s); if (i >= 0) edits.splice(i, 1);
      edits.push(ed); save(ed); toast('Положение сохранено');
    }
    window.addEventListener('mousedown', down, true); window.addEventListener('mousemove', move, true);
    window.addEventListener('mouseup', up, true); window.addEventListener('keydown', key, true);
    window.addEventListener('click', block, true); window.addEventListener('scroll', repaint, true);
    window.addEventListener('resize', repaint, true);
  }

  function hideEl(x, y) {
    const t = document.elementFromPoint(x, y); if (!t || t === document.body || t === document.documentElement) return;
    t.style.setProperty('display', 'none', 'important');
    const ed = { type: 'hide', sel: sel(t) }; edits.push(ed); save(ed); toast('Элемент скрыт');
  }

  ipcRenderer.on('sl:cmd', (_e, m) => {
    if (m.type === 'text') editText(m.x, m.y);
    else if (m.type === 'move') moveMode(m.x, m.y);
    else if (m.type === 'hide') hideEl(m.x, m.y);
  });
}
