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

let dragId = null, renderLater = false;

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
  tabsEl.replaceChildren();
  for (const t of state.tabs) {
    const el = document.createElement('div');
    el.className = 'tab' + (t.id === state.activeId ? ' active' : '') + (t.loading ? ' loading' : '') + (t.color ? ' colored' : '');
    el.dataset.id = t.id;
    el.draggable = true;
    if (t.color) el.style.setProperty('--tc', t.color);
    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = t.title || t.url || 'Новая вкладка';   // заголовки приходят от сайтов, только textContent
    const close = document.createElement('button');
    close.className = 'close';
    close.setAttribute('aria-label', 'Закрыть вкладку');
    close.addEventListener('click', e => { e.stopPropagation(); api.send('tab:close', t.id); });
    el.append(title, close);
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
      dragId = null; clearMarks();
      if (renderLater) { renderLater = false; renderTabs(); } else el.classList.remove('dragging');
    });
    tabsEl.append(el);
  }
}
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

api.on('state', s => {
  state = s;
  renderTabs();
  backBtn.disabled = !s.canBack;
  fwdBtn.disabled = !s.canForward;
  panel.hidden = !s.panelOpen;
  demoBtn.setAttribute('aria-pressed', String(s.presentation));
  demoBtn.dataset.private = String(s.captureProtected);
  demoBtn.querySelector('span').textContent = s.captureProtected ? 'Приватно' : 'Демо';
  document.getElementById('panelbtn').setAttribute('aria-pressed', String(s.panelOpen));
  document.getElementById('privacy-screen').hidden = !s.pageHidden;
  const active = s.tabs.find(t => t.id === s.activeId);
  if (s.pageHidden) { addr.value = ''; summary.textContent = 'Нет данных'; list.replaceChildren(); }
  else if (active && document.activeElement !== addr) addr.value = active.url;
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
demoBtn.addEventListener('click', () => api.send('presentation:toggle'));
