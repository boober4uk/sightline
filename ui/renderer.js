const api = window.sightline;

const tabsEl = document.getElementById('tabs');
const addr = document.getElementById('address');
const backBtn = document.getElementById('back');
const fwdBtn = document.getElementById('forward');
const panel = document.getElementById('panel');
const summary = document.getElementById('summary');
const list = document.getElementById('list');
const demoBtn = document.getElementById('demobtn');

let state = { tabs: [], activeId: null };

/* ---------- Кнопки справа: плеер и перехват запросов ---------- */
const miCss = document.createElement('link');
miCss.rel = 'stylesheet'; miCss.href = 'intercept.css';
document.head.append(miCss);
const NS = 'http://www.w3.org/2000/svg';
const mk = (tag, attrs, cls) => {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (cls) n.setAttribute('class', cls);
  return n;
};

const miBtn = document.createElement('button');
miBtn.id = 'mibtn'; miBtn.type = 'button';
miBtn.title = 'Перехват запросов (Ctrl/Cmd+Shift+E)';
miBtn.setAttribute('aria-label', 'Перехват запросов');
miBtn.setAttribute('aria-pressed', 'false');
const miIcon = mk('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
const ticks = mk('g', {}, 'tick');
ticks.append(mk('path', { d: 'M12 1.5v4.5' }), mk('path', { d: 'M12 18v4.5' }), mk('path', { d: 'M1.5 12H6' }), mk('path', { d: 'M18 12h4.5' }));
miIcon.append(mk('circle', { cx: 12, cy: 12, r: 6.2 }), ticks, mk('circle', { cx: 12, cy: 12, r: 1.7 }, 'core'));
const miBadge = document.createElement('b'); miBadge.hidden = true;
miBtn.append(miIcon, miBadge);
miBtn.addEventListener('click', () => api.send('mi:toggle'));
miBadge.addEventListener('click', e => { e.stopPropagation(); api.send('mi:open'); });

const playerBtn = document.createElement('button');
playerBtn.id = 'playerbtn'; playerBtn.type = 'button';
playerBtn.title = 'Плеер (Ctrl/Cmd+Shift+M)';
playerBtn.setAttribute('aria-label', 'Плеер');
const plIcon = mk('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
plIcon.append(mk('path', { d: 'M5 17v-4M9.5 17V8M14 17v-6M18.5 17V6' }));
playerBtn.append(plIcon);
playerBtn.addEventListener('click', () => api.send('open-player'));

const dlBtn = document.createElement('button');
dlBtn.id = 'dlbtn'; dlBtn.type = 'button';
dlBtn.title = 'Загрузки'; dlBtn.setAttribute('aria-label', 'Загрузки');
const dlIcon = mk('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
dlIcon.append(mk('path', { d: 'M12 4v10M7.5 10l4.5 4.5 4.5-4.5M5 19h14' }));
dlBtn.append(dlIcon);
dlBtn.addEventListener('click', () => api.send('dl:menu'));

const permBtn = document.createElement('button');
permBtn.id = 'permbtn'; permBtn.type = 'button'; permBtn.hidden = true;
permBtn.title = 'Сайт запросил разрешения (заблокировано)'; permBtn.setAttribute('aria-label', 'Разрешения сайта');
const permIcon = mk('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
permIcon.append(mk('path', { d: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z' }));
const permBadge = document.createElement('b');
permBtn.append(permIcon, permBadge);
permBtn.addEventListener('click', () => api.send('perm:menu'));
addr.before(permBtn);

const panelBtnEl = document.getElementById('panelbtn');
panelBtnEl.before(dlBtn);
panelBtnEl.before(playerBtn);
panelBtnEl.before(miBtn);

let dragId = null, renderLater = false, tabsSignature = "";

function dropIndex(clientX) {
  let n = 0;
  for (const el of tabsEl.children) {
    if (Number(el.dataset.id) === dragId) continue;
    const rc = el.getBoundingClientRect();
    if (clientX > rc.left + rc.width / 2) n++;
  }
  return n;
}
const clearMarks = () => tabsEl.querySelectorAll('.drop-before,.drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after'));

function renderTabs() {
  if (dragId !== null) { renderLater = true; return; }   // не перерисовываем вкладки посреди перетаскивания
  const signature = JSON.stringify([state.activeId, state.tabs]);
  if (signature === tabsSignature) return;
  tabsSignature = signature;
  const scroll = tabsEl.scrollLeft;
  const focusedId = document.activeElement?.matches('.tab:focus-visible') ? document.activeElement.dataset.id : null;
  const previousActive = tabsEl.querySelector('.tab.active')?.dataset.id;
  tabsEl.replaceChildren();
  for (const t of state.tabs) {
    const el = document.createElement('div');
    el.className = 'tab' + (t.id === state.activeId ? ' active' : '') + (t.loading ? ' loading' : '') + (t.color ? ' colored' : '');
    el.dataset.id = t.id;
    el.draggable = true;
    el.tabIndex = 0; el.setAttribute('role', 'tab'); el.setAttribute('aria-selected', String(t.id === state.activeId));
    el.title = t.title || t.url || 'Новая вкладка';
    el.addEventListener('keydown', e => { if (e.target === el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); api.send('tab:switch', t.id); } });
    if (t.color) el.style.setProperty('--tc', t.color);
    const iconUrl = typeof t.favicon === 'string' && /^(https?:\/\/|data:image\/)/i.test(t.favicon) ? t.favicon : '';
    let favicon = null;
    if (iconUrl) {
      favicon = document.createElement('img');
      favicon.className = 'tab-icon'; favicon.alt = ''; favicon.draggable = false;
      favicon.loading = 'lazy'; favicon.referrerPolicy = 'no-referrer'; favicon.src = iconUrl;
      favicon.addEventListener('error', () => favicon.remove(), { once: true });
    }
    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = t.title || t.url || 'Новая вкладка';   // заголовки приходят от сайтов, только textContent
    const close = document.createElement('button');
    close.className = 'close';
    close.setAttribute('aria-label', 'Закрыть вкладку');
    close.addEventListener('click', e => { e.stopPropagation(); api.send('tab:close', t.id); });
    el.append(...(favicon ? [favicon] : []), title, close);
    el.addEventListener('click', () => api.send('tab:switch', t.id));
    el.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });
    el.addEventListener('auxclick', e => { if (e.button === 1) { e.preventDefault(); api.send('tab:close', t.id); } });
    el.addEventListener('contextmenu', e => { e.preventDefault(); api.send('tab:menu', t.id); });
    el.addEventListener('dragstart', e => {
      dragId = t.id;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(t.id));
      requestAnimationFrame(() => el.classList.add('dragging'));
    });
    el.addEventListener('dragend', () => {
      dragId = null; clearMarks(); el.classList.remove('dragging');
      if (renderLater) { renderLater = false; renderTabs(); } else el.classList.remove('dragging');
    });
    tabsEl.append(el);
  }
  tabsEl.scrollLeft = scroll;
  if (focusedId) tabsEl.querySelector(`[data-id="${focusedId}"]`)?.focus({ preventScroll: true });
  if (previousActive !== String(state.activeId)) revealActiveTab();
}
function revealActiveTab() {
  const active = tabsEl.querySelector('.tab.active');
  if (!active) return;
  const a = active.getBoundingClientRect(), b = tabsEl.getBoundingClientRect();
  if (a.left < b.left) tabsEl.scrollLeft -= b.left - a.left;
  else if (a.right > b.right) tabsEl.scrollLeft += a.right - b.right;
}
new ResizeObserver(revealActiveTab).observe(tabsEl);
tabsEl.addEventListener('dragover', e => {
  if (dragId === null) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'move';
  clearMarks();
  const others = [...tabsEl.children].filter(x => Number(x.dataset.id) !== dragId);
  const i = dropIndex(e.clientX);
  if (others[i]) others[i].classList.add('drop-before');
  else if (others.length) others[others.length - 1].classList.add('drop-after');
});
tabsEl.addEventListener('drop', e => {
  if (dragId === null) return;
  e.preventDefault();
  api.send('tab:move', dragId, dropIndex(e.clientX));
});


const bookmarkBar = document.getElementById('bookmarkbar');
const bookmarkItems = document.getElementById('bookmarkitems');
let bookmarksSignature = '';
function renderBookmarks(items) {
  const signature = JSON.stringify(items || []);
  if (signature === bookmarksSignature) return;
  bookmarksSignature = signature;
  const scroll = bookmarkBar.scrollLeft;
  bookmarkItems.replaceChildren();
  for (const b of (Array.isArray(items) ? items : [])) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'bookmark-item';
    button.textContent = b.title || b.url; button.title = b.url; button.dataset.url = b.url;
    button.addEventListener('click', () => api.send('nav:go', b.url));
    bookmarkItems.append(button);
  }
  bookmarkBar.scrollLeft = scroll;
}

api.on('state', s => {
  const changedTab = state.activeId !== s.activeId;
  state = s;
  renderTabs();
  renderBookmarks(s.bookmarks);
  renderSessions(s);
  const currentProfile = (s.cookieProfiles || []).find(p => p.id === s.activeCookieProfile);
  document.documentElement.style.setProperty('--session-color', currentProfile?.color || '#ff9b50');
  const pageAccent = typeof s.pageAccent === 'string' && /^#[0-9a-f]{6}$/i.test(s.pageAccent) ? s.pageAccent : '#000000';
  document.documentElement.style.setProperty('--page-accent', pageAccent);
  document.documentElement.dataset.faviconStyle = s.faviconStyle === 'mono' ? 'mono' : 'color';
  backBtn.disabled = !s.canBack;
  fwdBtn.disabled = !s.canForward;
  panel.hidden = !s.panelOpen;
  document.getElementById('ext-panel-close').hidden=!s.extensionPanel;renderPinnedExtensions(s.pinnedExtensions||[]);
  demoBtn.setAttribute('aria-pressed', String(s.presentation));
  demoBtn.dataset.private = String(s.captureProtected);
  demoBtn.querySelector('span').textContent = s.captureProtected ? 'Приватно' : 'Демо';
  document.getElementById('panelbtn').setAttribute('aria-pressed', String(s.panelOpen));
  document.getElementById('privacy-screen').hidden = !s.pageHidden;
  const active = s.tabs.find(t => t.id === s.activeId);
  if (s.pageHidden) { addr.value = ''; summary.textContent = 'Нет данных'; list.replaceChildren(); }
  else if (active && (changedTab || document.activeElement !== addr)) addr.value = active.url;
  const indicator = document.getElementById('siteindicator');
  indicator.dataset.scheme = active?.url?.startsWith('https://') ? 'https' : active?.url?.startsWith('http://') ? 'http' : 'local';
  indicator.title = indicator.dataset.scheme === 'https' ? 'HTTPS' : indicator.dataset.scheme === 'http' ? 'HTTP — соединение без шифрования' : 'Внутренняя страница';
  const chip = document.getElementById('envchip');
  const tb = document.getElementById('toolbar');
  if (active && active.env) {
    chip.hidden = false; chip.textContent = active.env.label; chip.style.background = active.env.color;
    tb.style.borderTop = '3px solid ' + active.env.color;
  } else { chip.hidden = true; tb.style.borderTop = ''; }
  document.getElementById('devchip').hidden = !s.devMode;
  permBtn.hidden = !s.perms; permBadge.textContent = s.perms ? String(s.perms) : '';
  const mi = s.intercept || { active: false, pending: 0 };
  miBtn.setAttribute('aria-pressed', String(mi.active));
  const dl = s.downloads || { active: 0, alert: false };
  dlBtn.dataset.active = String(dl.active > 0); dlBtn.dataset.alert = String(dl.alert);
  miBadge.hidden = !mi.pending; miBadge.textContent = String(mi.pending);
});

api.on('requests', data => {
  list.replaceChildren();
  const items = [...data.items].sort((a, b) => b.count - a.count);
  const third = items.filter(i => i.thirdParty);
  const total = items.reduce((n, i) => n + i.count, 0);
  const counts = items.length
    ? `${total} запросов, ${items.length} доменов, из них сторонних: ${third.length}`
    : 'Нет данных';
  const time = data.host && data.loadMs != null ? ` · Загрузка: ${data.loadMs} мс` : '';
  summary.textContent = counts + time;
  for (const i of items) {
    const li = document.createElement('li');
    if (i.thirdParty) li.className = 'third';
    const host = document.createElement('span');
    host.className = 'host';
    host.textContent = i.host;
    host.title = i.types.join(', ');
    const count = document.createElement('span');
    count.className = 'count';
    count.textContent = i.count;
    li.append(host, count);
    list.append(li);
  }
});

api.on('focus-address', () => { addr.focus(); addr.select(); });

addr.addEventListener('keydown', e => {
  if (e.key === 'Enter') { api.send('nav:go', addr.value); addr.blur(); }
});
backBtn.addEventListener('click', () => api.send('nav:back'));
fwdBtn.addEventListener('click', () => api.send('nav:forward'));
document.getElementById('reload').addEventListener('click', () => api.send('nav:reload'));
document.getElementById('newtab').addEventListener('click', () => api.send('tab:new'));
document.getElementById('panelbtn').addEventListener('click', () => api.send('panel:toggle'));
document.getElementById('settingsbtn').addEventListener('click', () => api.send('open-settings'));
document.getElementById('gmailbtn').addEventListener('click', () => api.send('open-gmail'));
document.getElementById('extensionsbtn').addEventListener('click', () => {
  const r = document.getElementById('extensionsbtn').getBoundingClientRect();
  api.send('open-extensions-popup', { left: r.left, right: r.right, top: r.top, bottom: r.bottom });
});
demoBtn.addEventListener('click', () => api.send('presentation:toggle'));

const sessionBtn = document.getElementById('sessionbtn');
const sessionLabel = document.getElementById('sessionlabel');
const sessionEditor = document.getElementById('sessioneditor');
const toolbar = document.getElementById('toolbar');
const sessionName = document.getElementById('sessionname');
const sessionColor = document.getElementById('sessioncolor');
const sessionSave = document.getElementById('sessionsave');
const sessionError = document.getElementById('sessionerror');
let editingId = null, savingSession = false;
function renderSessions(s) {
  const profile = (s.cookieProfiles || []).find(p => p.id === s.activeCookieProfile);
  sessionBtn.disabled = !profile || !sessionEditor.hidden;
  sessionLabel.textContent = profile?.name || 'Сессия';
  sessionBtn.title = profile ? `Сессия: ${profile.name} · вкладок: ${profile.count}` : 'Сессии браузера';
  sessionBtn.setAttribute('aria-label', sessionBtn.title);
}
sessionBtn.addEventListener('click', () => {
  const r = sessionBtn.getBoundingClientRect();
  sessionBtn.setAttribute('aria-expanded', 'true');
  api.send('profile:menu', r.left, r.bottom);
});
api.on('profile:menu-closed', () => sessionBtn.setAttribute('aria-expanded', 'false'));
api.on('profile:edit', id => {
  const profile = id === null ? null : (state.cookieProfiles || []).find(p => p.id === id);
  if (id !== null && !profile) return;
  editingId = id;
  document.getElementById('editorheading').textContent = profile ? 'Изменить сессию' : 'Новая сессия';
  sessionName.value = profile?.name || '';
  sessionColor.value = profile?.color || '#ff9b50';
  sessionError.textContent = ''; sessionSave.disabled = false; savingSession = false;
  toolbar.hidden = true; sessionEditor.hidden = false; sessionBtn.disabled = true;
  sessionName.focus(); sessionName.select();
});
function closeSessionEditor() {
  if (savingSession) return;
  sessionEditor.hidden = true; toolbar.hidden = false;
  renderSessions(state); sessionBtn.focus({ preventScroll: true });
}
document.getElementById('sessioncancel').addEventListener('click', closeSessionEditor);
sessionEditor.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); closeSessionEditor(); } });
sessionEditor.addEventListener('submit', e => {
  e.preventDefault(); if (savingSession) return;
  savingSession = true; sessionSave.disabled = true; sessionError.textContent = '';
  api.send('profile:save', editingId, sessionName.value, sessionColor.value);
});
api.on('profile:result', result => {
  savingSession = false; sessionSave.disabled = false;
  if (result.ok) closeSessionEditor(); else sessionError.textContent = result.error;
});

// A WebContentsView sits above HTML; report the real bottom of the chrome in CSS pixels.
const chromeEl = document.getElementById('chrome');
let lastHeight = -1;
function reportChromeHeight() {
  const height = chromeEl.getBoundingClientRect().bottom;
  if (height !== lastHeight) {
    lastHeight = height;
    document.documentElement.style.setProperty('--chrome-height', `${height}px`);
    api.send('chrome:height', height);
  }
}
new ResizeObserver(reportChromeHeight).observe(chromeEl);
window.addEventListener('resize', reportChromeHeight);
reportChromeHeight();
for (const el of [tabsEl, bookmarkBar]) el.addEventListener('wheel', e => {
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && el.scrollWidth > el.clientWidth) {
    e.preventDefault(); el.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 20 : 1);
  }
}, { passive: false });

let pinnedKey='';
function renderPinnedExtensions(items){
  const key=JSON.stringify(items);if(key===pinnedKey)return;pinnedKey=key;
  document.getElementById('pinned-extensions').replaceChildren(...items.map(item=>{
    const button=document.createElement('button');button.type='button';button.title=item.name;button.setAttribute('aria-label',item.name);
    if(item.icon){const img=document.createElement('img');img.src=item.icon;img.alt='';button.append(img)}else button.textContent='◇';
    button.onclick=()=>{const r=button.getBoundingClientRect();api.send('ext:toolbar-open',item.id,{right:r.right,bottom:r.bottom})};return button;
  }));
}
document.getElementById('ext-panel-close').onclick=()=>api.send('ext:panel-close');
