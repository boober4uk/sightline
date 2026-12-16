const h = (t, p = {}, ...c) => {
  const e = document.createElement(t);
  for (const [k, v] of Object.entries(p)) {
    if (k === 'on') for (const [ev, f] of Object.entries(v)) e.addEventListener(ev, f);
    else if (k in e) e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...c); return e;
};


const svg = d => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  for (const part of d) { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', part); s.append(p); } return s; };
const ICONS = {
  laptop: ['M5 6h14v9H5z', 'M3 19h18'], phone: ['M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z', 'M11 18h2'],
  real: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 8v4l2.5 2']
};
const DEVICES = [
  { key: 'win', name: 'Windows', sub: 'Chrome', icon: 'laptop', fp: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36', platform: 'Win32', language: 'en-US', hardwareConcurrency: 8, deviceMemory: 8, screenWidth: 1920, screenHeight: 1080, colorDepth: 24, webglVendor: 'Google Inc. (NVIDIA)', webglRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 Direct3D11 vs_5_0 ps_5_0, D3D11)' } },
  { key: 'mac', name: 'macOS', sub: 'Chrome', icon: 'laptop', fp: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36', platform: 'MacIntel', language: 'en-US', hardwareConcurrency: 8, deviceMemory: 8, screenWidth: 1440, screenHeight: 900, colorDepth: 30, webglVendor: 'Google Inc. (Apple)', webglRenderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)' } },
  { key: 'linux', name: 'Linux', sub: 'Chrome', icon: 'laptop', fp: { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36', platform: 'Linux x86_64', language: 'en-US', hardwareConcurrency: 4, deviceMemory: 8, screenWidth: 1920, screenHeight: 1080, colorDepth: 24, webglVendor: 'Google Inc. (Intel)', webglRenderer: 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620, OpenGL 4.6)' } },
  { key: 'iphone', name: 'iPhone', sub: 'Safari', icon: 'phone', fp: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1', platform: 'iPhone', language: 'en-US', hardwareConcurrency: 6, deviceMemory: 0, screenWidth: 390, screenHeight: 844, colorDepth: 24, webglVendor: 'Apple Inc.', webglRenderer: 'Apple GPU' } },
  { key: 'android', name: 'Android', sub: 'Chrome, Pixel', icon: 'phone', fp: { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36', platform: 'Linux armv81', language: 'en-US', hardwareConcurrency: 8, deviceMemory: 8, screenWidth: 412, screenHeight: 915, colorDepth: 24, webglVendor: 'Google Inc. (Qualcomm)', webglRenderer: 'ANGLE (Qualcomm, Adreno (TM) 740, OpenGL ES 3.2)' } },
  { key: 'real', name: 'Это устройство', sub: 'Без подмены', icon: 'real', fp: null }
];
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

let cfg, activeSection = 0, dirty = false, hideTimer = 0;
const msg = document.getElementById('msg');
const saveButton = document.getElementById('save');
const bar = document.getElementById('savebar');
const say = (text, error = false, autohide = false) => {
  clearTimeout(hideTimer); msg.textContent = text; msg.classList.toggle('error', error); bar.hidden = !text && !dirty;
  if (autohide) hideTimer = setTimeout(() => { if (!dirty) bar.hidden = true; }, 2200);
};
const markDirty = () => { dirty = true; saveButton.disabled = false; say('Есть несохранённые изменения'); };

function field(label, obj, key, opts = {}) {
  const type = opts.type || 'text';
  const inp = h('input', { type, 'aria-label': label, className: opts.cls || 'w2', placeholder: opts.ph || '' });
  if (type === 'password') inp.autocomplete = 'new-password';
  if (type === 'checkbox') inp.checked = obj[key] == null ? !!opts.defaultChecked : !!obj[key]; else inp.value = obj[key] ?? '';
  inp.addEventListener('input', () => { obj[key] = type === 'checkbox' ? inp.checked : type === 'number' ? Number(inp.value) || 0 : inp.value; });
  return h('label', { className: type === 'checkbox' ? 'inline' : '' }, ...(type === 'checkbox' ? [inp, label] : [label, inp, ...(opts.hint ? [h('small', { textContent: opts.hint })] : [])]));
}

function listEditor(arr, cols, make, onUpdate = () => {}) {
  const box = h('div', { className: 'list-editor' });
  const draw = () => {
    box.replaceChildren();
    arr.forEach((item, i) => {
      const row = h('div', { className: 'row' });
      for (const c of cols) {
        if (c.type === 'headers') {
          const ta = h('textarea', { placeholder: 'Заголовок: значение\n-Заголовок (удалить)' });
          ta.value = (item.headers || []).map(x => x.remove ? '-' + x.name : x.name + ': ' + x.value).join('\n');
          ta.addEventListener('input', () => {
            item.headers = ta.value.split('\n').map(l => l.trim()).filter(Boolean).map(l => l[0] === '-' ? { name: l.slice(1).trim(), remove: true } : { name: l.split(':')[0].trim(), value: l.slice(l.indexOf(':') + 1).trim() }).filter(x => x.name);
          });
          row.append(h('label', {}, c.label, ta));
        } else if (c.type === 'select') {
          const s = h('select', {}, ...c.options.map(o => h('option', { value: o, textContent: o || 'любой' })));
          s.value = item[c.key] || ''; s.addEventListener('change', () => { item[c.key] = s.value; });
          row.append(h('label', {}, c.label, s));
        } else if (c.type === 'password') {
          const secret = field('Пароль', item, c.key, {
            ...c, ph: item.hasPass && !item.clearPass ? 'Сохранён' : '',
            hint: item.clearPass ? 'Пароль будет удалён при сохранении.' :
              item.lockedPass ? 'Старый пароль недоступен в этом профиле Windows. Введите его заново.' :
                item.hasPass ? 'Пароль сохранён. Пустое поле оставляет его без изменений.' : 'Используется только для HTTP и HTTPS.'
          });
          secret.addEventListener('input', () => { item.clearPass = false; });
          row.append(secret);
          if (item.hasPass || item.lockedPass) row.append(h('button', {
            textContent: item.clearPass ? 'Отменить удаление пароля' : 'Удалить сохранённый пароль',
            on: { click: () => { item.clearPass = !item.clearPass; item.pass = ''; draw(); markDirty(); } }
          }));
        } else row.append(field(c.label, item, c.key, c));
      }
      row.append(h('button', { textContent: 'Удалить', on: { click: () => { arr.splice(i, 1); draw(); onUpdate(); markDirty(); } } }));
      box.append(row);
    });
    box.append(h('button', { textContent: '+ Добавить', on: { click: () => { arr.push(make()); draw(); onUpdate(); markDirty(); } } }));
  };
  box.addEventListener('input', onUpdate);
  draw(); return box;
}


function section(title, lead, ...c) {
  return h('section', {}, h('h2', { textContent: title }), h('p', { className: 'lead', textContent: lead }), ...c);
}

function appearanceSection() {
  const draw = () => {
    const options = [
      { value: 'mono', title: 'Чёрно-белые', sub: 'Фильтр оттенков серого без перекрашивания в белый' },
      { value: 'color', title: 'Стандартные', sub: 'Оригинальные цвета значков сайтов' }
    ];
    box.replaceChildren(...options.map(option => {
      const preview = h('div', { className: 'icon-preview ' + option.value },
        h('span', {}, svg(['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 7v5l3 2'])),
        h('span', {}, svg(['M5 5h14v14H5z', 'M8 9h8', 'M8 13h5'])));
      const button = h('button', { className: 'appearance-option', type: 'button', 'aria-pressed': String((cfg.faviconStyle || 'color') === option.value),
        on: { click: () => { cfg.faviconStyle = option.value; draw(); markDirty(); } } },
        preview, h('span', { className: 'appearance-copy' }, h('b', { textContent: option.title }), h('small', { textContent: option.sub })));
      return button;
    }));
  };
  const box = h('div', { className: 'appearance-options' });
  draw();
  return section('Внешний вид', 'Настройте отображение элементов браузера. Изменения применяются после сохранения.',
    h('h3', { textContent: 'Иконки вкладок' }), box,
    h('p', { className: 'note', textContent: 'Используются настоящие favicon сайта, включая SVG-иконки, если сайт их предоставляет. Чёрно-белый режим применяет фильтр оттенков серого с сохранением светлоты и деталей; стандартный сохраняет исходные цвета.' }));
}

function realValues() {
  const rows = [['userAgent', navigator.userAgent], ['platform', navigator.platform], ['language', navigator.language],
    ['hardwareConcurrency', navigator.hardwareConcurrency], ['deviceMemory', navigator.deviceMemory], ['screen', screen.width + 'x' + screen.height], ['colorDepth', screen.colorDepth]];
  return h('table', {}, ...rows.map(r => h('tr', {}, h('th', { textContent: r[0] }), h('td', { textContent: String(r[1]) }))));
}

function proxySection() {
  const p = cfg.proxy;
  const mode = h('select', { 'aria-label': 'Режим' }, ...[['direct', 'Без прокси (напрямую)'], ['system', 'Системный прокси'], ['all', 'Весь трафик через прокси'], ['sites', 'Только для списка сайтов'], ['bypass', 'Обходить сайты из списка']].map(o => h('option', { value: o[0], textContent: o[1] })));
  mode.value = p.mode; mode.addEventListener('change', () => { p.mode = mode.value; });
  const active = h('select', { 'aria-label': 'Активный прокси' }, h('option', { value: '', textContent: 'Не выбран' }), ...p.list.map(x => h('option', { value: x.id, textContent: x.name || x.host })));
  active.value = p.activeId; active.addEventListener('change', () => { p.activeId = active.value; });
  const syncProxyOptions = () => {
    if (p.activeId && !p.list.some(x => x.id === p.activeId)) p.activeId = '';
    active.replaceChildren(h('option', { value: '', textContent: 'Не выбран' }),
      ...p.list.map((x, i) => h('option', { value: x.id, textContent: x.name || x.host || `Прокси ${i + 1}` })));
    active.value = p.activeId;
  };
  syncProxyOptions();
  p.bypass = p.bypass || [];
  const bypass = h('textarea', { placeholder: 'example.ru\nbank.ru' }); bypass.value = p.bypass.join('\n');
  bypass.addEventListener('input', () => { p.bypass = bypass.value.split('\n').map(s => s.trim()).filter(Boolean); });
  const sites = h('textarea', { placeholder: 'example.com\nanother.org' }); sites.value = p.sites.join('\n');
  sites.addEventListener('input', () => { p.sites = sites.value.split('\n').map(s => s.trim()).filter(Boolean); });
  const test = h('textarea'); test.value = p.testSites.join('\n');
  test.addEventListener('input', () => { p.testSites = test.value.split('\n').map(s => s.trim()).filter(Boolean); });
  const out = h('div');
  const run = h('button', { textContent: 'Измерить IP и задержки', on: { click: async () => {
    out.textContent = 'Измеряю… (сначала нажмите «Сохранить», если меняли список)';
    const res = [];
    for (const id of ['', ...p.list.map(x => x.id)]) res.push(await window.sl.probe(id));
    const sitesUrls = p.testSites;
    out.replaceChildren(h('table', {},
      h('tr', {}, h('th', { textContent: 'Маршрут' }), h('th', { textContent: 'Внешний IP' }), ...sitesUrls.map(u => h('th', { textContent: u.replace(/^https?:\/\//, '') }))),
      ...res.map(r => h('tr', {}, h('td', { textContent: r.name }), h('td', { textContent: r.ip ? r.ip + ' (' + r.ipMs + ' мс)' : 'не удалось' }),
        ...r.sites.map(s => h('td', { className: s.ok ? 'good' : 'bad', textContent: s.ok ? s.ms + ' мс, ' + s.status : 'ошибка: ' + s.error }))))));
  } } });
  return section('Подключение', 'Маршрут трафика браузера: напрямую, через системный или собственный прокси.',
    h('p', { className: 'note', textContent: cfg.skipSystemProxy ? 'Запуск с --no-proxy-server: системный прокси не используется. Режимы «Весь трафик через прокси» и «Только для списка сайтов» работают как обычно.' : '«Без прокси» игнорирует настройки Windows. Попробуйте этот режим, если на HTTPS-сайтах возникает ошибка −111.' }),
    h('p', { className: 'note', textContent: 'HTTP, HTTPS и SOCKS5. Логин и пароль поддерживаются для HTTP/HTTPS-прокси. Трафик пойдёт через сервер, которому вы доверяете: он видит адреса сайтов.' }),
    h('div', { className: 'grid' }, h('label', {}, 'Режим', mode), h('label', {}, 'Активный прокси', active)),
    listEditor(p.list, [{ key: 'name', label: 'Название' }, { key: 'scheme', label: 'Тип', type: 'select', options: ['http', 'https', 'socks5'] }, { key: 'host', label: 'Хост' }, { key: 'port', label: 'Порт', cls: 'w1' }, { key: 'user', label: 'Логин' }, { key: 'pass', label: 'Пароль', type: 'password' }], () => ({ id: crypto.randomUUID(), name: '', scheme: 'http', host: '', port: '', user: '', pass: '' }), syncProxyOptions),
    h('label', {}, 'Сайты для режима «по списку» (по одному в строке)', sites),
    h('label', {}, 'Сайты в обход прокси (режим «Обходить сайты из списка»)', bypass),
    h('label', {}, 'Тестовые сайты для замера', test), h('br'), run, out,
    h('p', { className: 'note', textContent: 'Для замера IP программа обращается к api.ipify.org (запасной: ifconfig.me). Список прокси сохраните перед замером.' }));
}

function protectedSection() {
  return section('Демонстрация', 'Скрывайте выбранные сайты при показе экрана.',
    h('p', { className: 'note', textContent: 'Добавьте домен и включите «Скрывать в режиме демо». Перед показом нажмите «Демо» в панели браузера или Ctrl+Shift+D.' }),
    h('p', { className: 'note', textContent: cfg.supportsWindowProtection
      ? 'Вы продолжаете работать с сайтом. Когда защищённая вкладка активна, Windows исключает всё окно Sightline из поддерживаемых способов захвата. Проверьте результат со стороны зрителя.'
      : 'На этой системе нет используемой Sightline защиты окна от захвата. В режиме демо защищённая вкладка скрывается и у вас.' }),
    listEditor(cfg.protected, [{ key: 'domain', label: 'Домен', ph: 'admin.example.com' }, { key: 'label', label: 'Метка (PROD)' }, { key: 'color', label: 'Цвет', type: 'color' }, { key: 'confirm', label: 'Подтверждать изменения', type: 'checkbox' }, { key: 'hideInPresentation', label: 'Скрывать в режиме демо', type: 'checkbox', defaultChecked: true }], () => ({ domain: '', label: 'PROD', color: '#c62828', confirm: true, hideInPresentation: true })));
}

function devSection() {
  const FIELDS = ['enabled', 'domain', 'method', 'urlContains', 'urlFind', 'urlReplace', 'bodyFind', 'bodyReplace', 'headers', 'block'];
  const blank = () => ({ enabled: true, domain: '', method: '', urlContains: '', urlFind: '', urlReplace: '', bodyFind: '', bodyReplace: '', headers: [], block: false });
  const PRESETS = [
    ['Блокировать запросы', { block: true, urlContains: '/analytics' }],
    ['Добавить заголовок', { method: '', headers: [{ name: 'X-Debug', value: '1' }] }],
    ['Заменить в URL', { urlFind: 'page=1', urlReplace: 'page=2' }],
    ['Заменить в теле', { method: 'POST', bodyFind: '"role":"user"', bodyReplace: '"role":"admin"' }]
  ];
  const box = h('div');
  const log = h('div');
  const filter = h('input', { type: 'search', placeholder: 'Фильтр журнала: URL, метод, действие', 'aria-label': 'Фильтр журнала', 'data-nodirty': '' });
  let rows = [];
  const drawLog = () => {
    const q = filter.value.trim().toLowerCase();
    const list = rows.filter(e => !q || [e.method, e.url, e.action].join(' ').toLowerCase().includes(q)).slice(0, 100);
    log.replaceChildren(list.length
      ? h('table', {}, h('tr', {}, ...['Время', 'Метод', 'URL', 'Действие'].map(t => h('th', { textContent: t }))),
        ...list.map(e => h('tr', {}, h('td', { textContent: e.time }), h('td', { textContent: e.method }), h('td', { textContent: e.url }), h('td', { textContent: e.action }))))
      : h('p', { className: 'note', textContent: rows.length ? 'Ничего не найдено по фильтру.' : 'Пока ни одно правило не сработало. Откройте сайт из правила и обновите страницу.' }));
  };
  const refresh = async () => { rows = (await window.sl.getLog()) || []; drawLog(); };
  filter.addEventListener('input', drawLog);
  // Журнал обновляется сам, пока раздел открыт; таймер гасится после смены раздела.
  const timer = setInterval(() => { if (!box.isConnected) clearInterval(timer); else refresh(); }, 1500);
  refresh();

  const rulesBox = h('div');
  const drawRules = () => rulesBox.replaceChildren(listEditor(cfg.rules, [
    { key: 'enabled', label: 'Вкл', type: 'checkbox' }, { key: 'domain', label: 'Домен (обязательно)', ph: 'example.com' },
    { key: 'method', label: 'Метод', type: 'select', options: ['', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE'] },
    { key: 'urlContains', label: 'URL содержит', cls: 'w3' }, { key: 'urlFind', label: 'В URL найти' }, { key: 'urlReplace', label: 'В URL заменить на' },
    { key: 'bodyFind', label: 'В теле найти', cls: 'w3' }, { key: 'bodyReplace', label: 'В теле заменить на', cls: 'w3' },
    { key: 'headers', label: 'Заголовки', type: 'headers' }, { key: 'block', label: 'Блокировать', type: 'checkbox' }], blank));
  const addPreset = p => { cfg.rules.push({ ...blank(), ...JSON.parse(JSON.stringify(p)) }); drawRules(); markDirty(); };
  const noDomain = h('p', { className: 'note', role: 'status' });
  const checkRules = () => { const n = cfg.rules.filter(r => r.enabled && !String(r.domain || '').trim()).length; noDomain.textContent = n ? `Правил без домена: ${n}. Они не сработают: укажите домен.` : ''; };
  rulesBox.addEventListener('input', checkRules);
  drawRules(); checkRules();

  const io = h('textarea', { rows: 6, spellcheck: false, 'aria-label': 'Правила в формате JSON', 'data-nodirty': '' });
  const ioMsg = h('p', { className: 'note', role: 'status' });
  const exportRules = () => { io.value = JSON.stringify(cfg.rules, null, 2); ioMsg.textContent = 'Правила выведены выше. Скопируйте текст и сохраните в файл.'; };
  const importRules = () => {
    try {
      const data = JSON.parse(io.value);
      if (!Array.isArray(data)) throw new Error();
      cfg.rules = data.filter(x => x && typeof x === 'object').map(x => {
        const r = blank(); for (const k of FIELDS) if (k in x) r[k] = x[k];
        r.headers = Array.isArray(r.headers) ? r.headers.filter(y => y && typeof y.name === 'string') : [];
        return r;
      });
      drawRules(); checkRules(); markDirty(); ioMsg.textContent = `Загружено правил: ${cfg.rules.length}. Нажмите «Сохранить».`;
    } catch (_) { ioMsg.textContent = 'Не удалось прочитать JSON. Нужен список правил, как при экспорте.'; }
  };

  const toggle = field('Включить режим разработчика', cfg, 'devMode', { type: 'checkbox' });
  toggle.addEventListener('change', () => { body.hidden = !cfg.devMode; });
  const body = h('div', {},
    h('p', { className: 'note', textContent: 'Правила применяются по порядку, срабатывает первое подходящее. Подмена тела работает для текстовых данных (JSON, формы). F12 открывает инструменты страницы. Для ручной правки одного запроса используйте кнопку «Перехват».' }),
    h('h3', { textContent: 'Быстрые шаблоны' }),
    h('div', { className: 'chips' }, ...PRESETS.map(([name, p]) => h('button', { type: 'button', className: 'chip', textContent: '+ ' + name, on: { click: () => addPreset(p) } }))),
    h('h3', { textContent: 'Правила' }), rulesBox, noDomain,
    h('h3', { textContent: 'Журнал срабатываний' }), filter,
    h('button', { type: 'button', textContent: 'Очистить', on: { click: async () => { await window.sl.clearLog(); refresh(); } } }), log,
    h('h3', { textContent: 'Экспорт и импорт' }), io,
    h('button', { type: 'button', textContent: 'Показать правила как JSON', on: { click: exportRules } }),
    h('button', { type: 'button', textContent: 'Загрузить из текста', on: { click: importRules } }), ioMsg);
  body.hidden = !cfg.devMode;
  box.append(toggle, body);
  return section('Правила запросов', 'Автоматическая подмена запросов по условиям. Работает по доменам, которые вы укажете.', box);
}

function currentDevice() {
  const fp = cfg.fingerprint;
  if (!fp.enabled) return 'real';
  const d = DEVICES.find(x => x.fp && x.fp.userAgent === fp.userAgent);
  return d ? d.key : 'custom';
}

async function save() {
  saveButton.disabled = true;
  app.inert = nav.inert = true;
  say('Сохранение…');
  try {
    const result = await window.sl.setConfig(cfg);
    if (!result?.ok) { say(result?.error || 'Настройки не сохранены.', true); saveButton.disabled = false; return false; }
    cfg = await window.sl.getConfig();
    dirty = false; render();
    say(result.warning || 'Сохранено', !!result.warning, true);
    return true;
  } catch (_) { say('Не удалось применить настройки. Проверьте параметры и повторите.', true); saveButton.disabled = false; return false; }
  finally { app.inert = nav.inert = false; }
}

function deviceSection() {
  const fp = cfg.fingerprint, now = currentDevice();
  const pick = async d => {
    if (d.fp) Object.assign(fp, d.fp, { enabled: true }); else fp.enabled = false;
    await save();
  };
  const cards = DEVICES.map(d => h('button', { className: 'device', type: 'button', 'aria-pressed': String(now === d.key), on: { click: () => pick(d) } },
    svg(ICONS[d.icon]), h('b', { textContent: d.name }), h('small', { textContent: d.sub })));
  const custom = now === 'custom' ? [h('p', { className: 'note', textContent: 'Сейчас используются свои значения. Выберите устройство выше, чтобы заменить их.' })] : [];
  const advanced = h('details', {}, h('summary', { textContent: 'Тонкая настройка' }),
    h('div', { className: 'grid' },
      field('Язык', fp, 'language', { ph: 'ru-RU' }), field('Ядра CPU', fp, 'hardwareConcurrency', { type: 'number' }),
      field('Экран, ширина', fp, 'screenWidth', { type: 'number' }), field('Экран, высота', fp, 'screenHeight', { type: 'number' }),
      field('User-Agent', fp, 'userAgent'), field('Платформа', fp, 'platform'),
      field('Память, ГБ', fp, 'deviceMemory', { type: 'number' }), field('Глубина цвета', fp, 'colorDepth', { type: 'number' }),
      field('WebGL vendor', fp, 'webglVendor'), field('WebGL renderer', fp, 'webglRenderer')),
    h('br'), field('Включить подмену', fp, 'enabled', { type: 'checkbox' }), field('Шум в canvas', fp, 'canvasNoise', { type: 'checkbox' }),
    h('details', {}, h('summary', { textContent: 'Исходные значения этого устройства' }), realValues()));
  return section('Устройство', 'Один клик: сайты увидят выбранное устройство. Открытые вкладки перезагрузятся сами.',
    h('div', { className: 'devices' }, ...cards), ...custom, advanced,
    h('p', { className: 'note', textContent: 'Подменяются User-Agent, платформа, язык, экран, WebGL. Не подменяются часовой пояс, Client Hints, касание и размер окна. Полной анонимности это не даёт.' }));
}

function chips(arr, options, label) {
  const box = h('div', { className: 'chips', role: 'group', 'aria-label': label });
  const draw = () => box.replaceChildren(...options.map(o => h('button', { className: 'chip', type: 'button', textContent: o, 'aria-pressed': String(arr.includes(o)),
    on: { click: () => { const i = arr.indexOf(o); if (i >= 0) arr.splice(i, 1); else arr.push(o); draw(); markDirty(); } } })));
  draw(); return box;
}

function interceptSection() {
  const c = cfg.intercept;
  const domains = h('textarea', { placeholder: 'example.com\napi.example.com', spellcheck: false });
  domains.value = (c.domains || []).join('\n');
  domains.addEventListener('input', () => { c.domains = domains.value.split('\n').map(s => s.trim().toLowerCase()).filter(Boolean); });
  return section('Перехват', 'Кнопка перехвата в правом верхнем углу браузера (или Ctrl/Cmd+Shift+E) останавливает выбранные запросы. Вы смотрите и меняете адрес, заголовки и тело, затем отправляете или отклоняете.',
    h('h3', { textContent: 'Методы' }), chips(c.methods, METHODS, 'Методы'),
    h('h3', { textContent: 'Что останавливать' }),
    field('Загрузка страниц и отправка форм', c, 'pages', { type: 'checkbox' }),
    field('Запросы сайта (XHR, fetch)', c, 'api', { type: 'checkbox' }),
    field('Остальное: картинки, скрипты, стили', c, 'other', { type: 'checkbox' }),
    h('h3', { textContent: 'Только для доменов' }), domains,
    h('p', { className: 'note', textContent: 'Пустое поле означает все сайты. С методом GET и включённым пунктом «Остальное» страница будет останавливаться на каждом файле, поэтому для GET лучше указать домен.' }),
    h('p', { className: 'note', textContent: 'Пока перехват включён, правила запросов приостановлены. WebSocket и другие окна Sightline не затрагиваются.' }));
}


function googleSection() {
  const g = cfg.googleOAuth || (cfg.googleOAuth = { clientId: '', connected: false, email: '' });
  const clientId = h('input', { type: 'text', value: g.clientId || '', placeholder: '1234567890-....apps.googleusercontent.com', spellcheck: false, autocomplete: 'off', 'aria-label': 'Google OAuth Client ID' });
  const chromeProfile = h('select', { 'aria-label': 'Профиль Chrome для входа' });
  const loadChromeProfiles = async (selected = g.profileDirectory || 'Default') => {
    try {
      const profiles = await window.sl.googleProfiles();
      chromeProfile.replaceChildren(...(profiles || []).map(profile => {
        const option = h('option', { value: profile.directory, textContent: `${profile.name}${profile.email ? ` · ${profile.email}` : ''}${profile.lastUsed ? ' · последний использованный' : ''}` });
        return option;
      }));
      if (!chromeProfile.options.length) chromeProfile.append(h('option', { value: 'Default', textContent: 'Профиль Chrome по умолчанию' }));
      chromeProfile.value = (profiles || []).some(profile => profile.directory === selected) ? selected : ((profiles || []).find(profile => profile.lastUsed)?.directory || 'Default');
    } catch (_) { chromeProfile.replaceChildren(h('option', { value: 'Default', textContent: 'Профиль Chrome по умолчанию' })); }
  };
  const status = h('p', { className: 'note', role: 'status', 'aria-live': 'polite', textContent: 'Проверяем подключение…' });
  const connect = h('button', { className: 'primary', type: 'button', textContent: 'Войти через Google' });
  const open = h('button', { className: 'secondary', type: 'button', textContent: 'Открыть Gmail в Sightline', disabled: true });
  const disconnect = h('button', { className: 'secondary', type: 'button', textContent: 'Отключить аккаунт', disabled: true });
  const refresh = async () => {
    try {
      const state = await window.sl.googleStatus();
      const connected = !!state?.connected;
      status.textContent = connected ? `Подключён аккаунт ${state.email || 'Google'}. Авторизация сохранена в защищённом хранилище Windows.` : 'Google ещё не подключён.';
      status.className = 'note ' + (connected ? 'good' : '');
      open.disabled = !connected; disconnect.disabled = !connected;
      if (state?.clientId && !clientId.value) clientId.value = state.clientId;
      await loadChromeProfiles(state?.profileDirectory || 'Default');
    } catch (error) { status.textContent = error.message || 'Не удалось проверить подключение.'; }
  };
  connect.addEventListener('click', async () => {
    const id = clientId.value.trim();
    if (!id) { status.textContent = 'Сначала вставьте Google OAuth Client ID.'; status.className = 'note bad'; clientId.focus(); return; }
    connect.disabled = true; status.textContent = 'Открываем системный браузер для входа…'; status.className = 'note';
    try {
      const result = await window.sl.googleConnect(id, chromeProfile.value || 'Default');
      if (!result?.ok) throw new Error(result?.error || 'Не удалось подключить Google.');
      g.clientId = id; g.connected = true; g.email = result.email || '';
      status.textContent = `Подключён аккаунт ${result.email || 'Google'}.`; status.className = 'note good';
      open.disabled = false; disconnect.disabled = false;
      markDirty();
      await save();
      await window.sl.googleOpenMail();
    } catch (error) { status.textContent = error.message || 'Ошибка авторизации.'; status.className = 'note bad'; }
    finally { connect.disabled = false; }
  });
  open.addEventListener('click', async () => {
    const result = await window.sl.googleOpenMail();
    if (!result?.ok) { status.textContent = 'Не удалось открыть Gmail.'; status.className = 'note bad'; }
  });
  disconnect.addEventListener('click', async () => {
    disconnect.disabled = true; status.textContent = 'Отключаем Google…';
    try { await window.sl.googleDisconnect(); g.connected = false; g.email = ''; status.textContent = 'Google-аккаунт отключён.'; status.className = 'note'; open.disabled = true; }
    catch (error) { status.textContent = error.message || 'Не удалось отключить аккаунт.'; status.className = 'note bad'; }
    finally { disconnect.disabled = false; }
  });
  refresh();
  return section('Google и Gmail', 'Выберите профиль Chrome, где уже выполнен вход в Google. Sightline откроет OAuth именно в этом профиле, а после подтверждения почта будет открываться внутри Sightline через Gmail API. Cookies и пароли не копируются.',
    h('div', { className: 'ext-install' },
      h('b', { textContent: 'OAuth 2.0 для настольного приложения' }),
      h('p', { className: 'note', textContent: 'В Google Cloud Console создайте OAuth Client ID типа Desktop app и включите Gmail API. Вставьте Client ID ниже. Не создавайте тип Web application и не добавляйте вручную Authorized redirect URI: Sightline использует loopback-адрес http://127.0.0.1 с динамическим портом (без пути). Client Secret не нужен: используется PKCE.' }),
      h('label', {}, 'Профиль Chrome с активным аккаунтом Google', chromeProfile),
      h('label', {}, 'Google OAuth Client ID', clientId),
      h('div', { className: 'ext-actions' }, connect, open, disconnect), status,
      h('p', { className: 'note', textContent: 'Sightline запрашивает доступ к чтению писем и отправке писем. Токены шифруются системным хранилищем Windows. Вы можете отозвать доступ кнопкой «Отключить аккаунт».' }),
      h('div', { className: 'ext-actions' },
        h('button', { type: 'button', className: 'secondary', textContent: 'Открыть Gmail API в Google Cloud', on: { click: () => window.sl.googleOpenConsole('api') } }),
        h('button', { type: 'button', className: 'secondary', textContent: 'Создать OAuth Client ID', on: { click: () => window.sl.googleOpenConsole('clients') } }))));
}

function extensionsSection() {
  const out = h('p', { className: 'note ext-status', role: 'status', 'aria-live': 'polite' });
  const input = h('input', { type: 'text', placeholder: 'Ссылка Chrome Web Store, ID или HTTPS-ссылка на .crx / .zip',
    'aria-label': 'Ссылка на расширение', spellcheck: false, autocomplete: 'url' });
  const list = h('div', { className: 'ext-list' });
  const installBtn = h('button', { className: 'primary', type: 'button', textContent: 'Скачать и установить' });
  const fileBtn = h('button', { className: 'secondary', type: 'button', textContent: 'Выбрать файл .CRX / .ZIP' });
  const folderBtn = h('button', { className: 'secondary', type: 'button', textContent: 'Выбрать папку расширения' });
  const downloadBtn = h('button', { className: 'secondary', type: 'button', textContent: 'Скачать CRX / ZIP' });
  const controls = [installBtn, fileBtn, folderBtn, downloadBtn];

  const draw = async () => {
    let items = [];
    try { items = await window.sl.extList(); } catch (_) {}
    list.replaceChildren(...(items.length ? items.map(x => {
      const toggle = h('input', { type: 'checkbox', checked: x.enabled, 'aria-label': 'Включено' });
      toggle.addEventListener('change', async () => {
        toggle.disabled = true;
        const result = await window.sl.extToggle(x.id, toggle.checked);
        out.textContent = result.ok ? 'Настройка применена. Для уже открытых страниц может понадобиться перезагрузка.' : (result.error || 'Не удалось изменить состояние расширения.');
        draw();
      });
      return h('article', { className: 'ext', 'data-nodirty': '' },
        h('div', { className: 'ext-info' },
          h('b', { textContent: x.name || x.id }),
          h('small', { textContent: `Версия ${x.version || '?'} · Manifest V${x.mv || '?'} · ${x.enabled ? (x.loaded ? 'Загружено' : 'Не загружено') : 'Отключено'}` }),
          ...(x.error ? [h('small', { className: 'bad', textContent: x.error })] : [])),
        toggle,
        h('button', { className: 'ghost danger', type: 'button', textContent: 'Удалить', on: { click: async () => {
          if (!confirm(`Удалить расширение «${x.name || x.id}»?`)) return;
          const result = await window.sl.extRemove(x.id);
          out.textContent = result.ok ? 'Расширение удалено.' : (result.error || 'Не удалось удалить расширение.');
          draw();
        } } }));
    }) : [h('div', { className: 'ext-empty' },
      h('b', { textContent: 'Расширения ещё не установлены' }),
      h('p', { textContent: 'Добавьте расширение из магазина, скачайте CRX / ZIP или выберите распакованную папку.' }))]));
  };

  const run = async (label, action) => {
    controls.forEach(button => { button.disabled = true; });
    out.textContent = label;
    try {
      const result = await action();
      if (result?.cancelled) { out.textContent = ''; return; }
      out.textContent = result?.ok
        ? `Установлено: ${result.name || 'расширение'}. Для применения на открытых страницах обновите вкладки.`
        : (result?.error || 'Не удалось установить расширение.');
      if (result?.ok) input.value = '';
      await draw();
    } catch (error) {
      out.textContent = error?.message || 'Не удалось установить расширение.';
    } finally { controls.forEach(button => { button.disabled = false; }); }
  };

  installBtn.addEventListener('click', () => run('Загружаю расширение по HTTPS…', () => window.sl.extInstall(input.value)));
  input.addEventListener('keydown', e => { if (e.key === 'Enter') installBtn.click(); });
  fileBtn.addEventListener('click', () => run('Открываю выбор файла…', () => window.sl.extPickFile()));
  folderBtn.addEventListener('click', () => run('Открываю выбор папки…', () => window.sl.extPickFolder()));
  downloadBtn.addEventListener('click', () => run('Скачиваю архив расширения…', () => window.sl.extDownload(input.value)));

  const installPanel = h('div', { className: 'ext-install', 'data-nodirty': '' },
    h('div', { className: 'ext-install-title' },
      h('b', { textContent: 'Добавить расширение' }),
      h('span', { textContent: 'Выберите удобный способ установки' })),
    h('div', { className: 'inline-form' }, input, installBtn),
    h('div', { className: 'ext-actions' }, fileBtn, folderBtn, downloadBtn),
    h('p', { className: 'note', textContent: 'Поддерживается Chrome Web Store по ссылке или ID, прямая HTTPS-загрузка CRX / ZIP, локальные файлы .crx / .zip и распакованные папки с manifest.json. Размер файла — до 150 МБ.' }));

  draw();
  return section('Расширения', 'Управляйте установленными дополнениями и добавляйте новые прямо из настроек.', installPanel, out, list,
    h('p', { className: 'note', textContent: 'Electron поддерживает не все возможности Chrome Extensions. Контент-скрипты и часть API обычно работают, но кнопки на панели и некоторые всплывающие окна могут быть недоступны. Устанавливайте только расширения, которым доверяете: они могут получать доступ к открываемым страницам.' }));
}


function downloadsSection() {
  const box = h('div', { 'data-nodirty': '' });
  const out = h('p', { className: 'note', role: 'status' });
  let vt = null;
  const draw = () => {
    const on = h('input', { type: 'checkbox', checked: vt.vtEnabled });
    const key = h('input', { type: 'password', autocomplete: 'off', placeholder: vt.hasKey ? 'Ключ сохранён' : 'Вставьте API-ключ VirusTotal', 'aria-label': 'API-ключ VirusTotal' });
    const save = async extra => {
      const res = await window.sl.dlSet({ vtEnabled: on.checked, key: key.value, ...extra });
      if (res && res.ok) { vt = res.cfg; out.textContent = 'Сохранено'; draw(); } else out.textContent = (res && res.error) || 'Не удалось сохранить.';
    };
    box.replaceChildren(
      h('label', { className: 'inline' }, on, 'Проверять скачанные файлы в VirusTotal'),
      h('p', { className: 'note', textContent: 'Проверка использует бесплатный ключ с virustotal.com (раздел профиля API key). На сервер уходит только хэш файла SHA-256 и ключ; сам файл не загружается. Если файл не знаком базе, это не значит, что он безопасен. Без ключа запросы не отправляются.' }),
      h('label', {}, 'API-ключ', key),
      h('button', { type: 'button', textContent: 'Сохранить', on: { click: () => save({}) } }),
      ...(vt.hasKey ? [h('button', { type: 'button', textContent: 'Удалить ключ', on: { click: () => save({ clearKey: true }) } })] : []),
      ...(vt.canStoreKey ? [] : [h('p', { className: 'note', textContent: 'В этой системе недоступно шифрование, ключ сохранить нельзя.' })]));
  };
  window.sl.dlGet().then(c => { vt = c || { vtEnabled: true, hasKey: false, canStoreKey: false }; draw(); });
  return section('Загрузки', 'Список скачанных файлов открывается кнопкой со стрелкой в панели браузера. Файлы сами не запускаются.', box, out);
}

function censorSection() {
  const box = h('div', { 'data-nodirty': '' });
  const out = h('p', { className: 'note', role: 'status' });
  let c = null;
  const draw = () => {
    const words = h('textarea', { rows: 6, placeholder: 'ivan@example.com\nИван Петров\nпример', spellcheck: false, 'aria-label': 'Свои слова' });
    words.value = (c.words || []).join('\n');
    const style = h('select', { 'aria-label': 'Как скрывать мат' },
      h('option', { value: 'edges', textContent: 'Видны первая и последняя буквы: х*й' }),
      h('option', { value: 'full', textContent: 'Только звёздочки: ***' }));
    style.value = c.style === 'full' ? 'full' : 'edges';
    style.addEventListener('change', () => { c.style = style.value; });
    const samples = Array.isArray(c.samples) ? c.samples : [];
    box.replaceChildren(
      field('Включить цензурирование', c, 'enabled', { type: 'checkbox' }),
      field('Заменять мат', c, 'profanity', { type: 'checkbox' }),
      h('label', {}, 'Как скрывать мат', style),
      field('Подсвечивать скрытое на странице', c, 'highlight', { type: 'checkbox' }),
      h('details', {},
        h('summary', { textContent: 'Какие слова считаются матом' }),
        h('p', { className: 'note', textContent: 'Это основы слов: приставки, окончания и формы тоже находятся. Список нельзя менять, лишнее добавляйте в «Свои слова».' }),
        h('p', { textContent: samples.join(', ') || 'Список недоступен.' })),
      field('Скрывать e-mail адреса', c, 'emails', { type: 'checkbox' }),
      h('p', { className: 'note', textContent: 'Почта скрывается так: ivanpetrov@gmail.com → ivanp*****@gmail.com. Видна первая половина имени и адрес сайта после @.' }),
      h('label', {}, 'Свои слова и фразы (по одному в строке). Скрываются полностью.', words),
      h('button', { type: 'button', textContent: 'Сохранить', on: { click: async () => {
        c.words = words.value.split('\n').map(x => x.trim()).filter(Boolean);
        const res = await window.sl.csSet(c);
        if (res && res.ok) { c = res.cfg; out.textContent = res.reloaded ? 'Сохранено. Открытые вкладки перезагружены, чтобы применить изменения.' : 'Сохранено. Действует во всех вкладках.'; draw(); }
        else out.textContent = (res && res.error) || 'Не удалось сохранить.';
      } } }));
  };
  window.sl.csGet().then(x => { c = x || { enabled: false, profanity: true, emails: false, style: 'edges', highlight: false, words: [], samples: [] }; draw(); });
  return section('Цензурирование', 'Заменяет мат и выбранные слова на звёздочки в тексте страниц. Действует во всех вкладках, пока включено, и не зависит от режима «Демо».', box, out,
    h('p', { className: 'note', textContent: 'Это снижает риск случайно показать текст, но не защищает данные: скрывается только текст на экране в основном окне страницы. Адреса, поля ввода, картинки и вложенные фреймы не обрабатываются, а исходный код страницы остаётся прежним. Список мата неполный, возможны пропуски и редкие ложные срабатывания.' }));
}

const sections = [
  ['Внешний вид', appearanceSection], ['Устройство', deviceSection], ['Перехват', interceptSection], ['Подключение', proxySection],
  ['Google и Gmail', googleSection], ['Расширения', extensionsSection], ['Загрузки', downloadsSection], ['Цензурирование', censorSection], ['Демонстрация', protectedSection], ['Правила', devSection]
];
const app = document.getElementById('app');
const nav = document.getElementById('nav');
function render() {
  nav.replaceChildren(...sections.map(([name], index) => h('button', {
    type: 'button', 'aria-current': String(index === activeSection), textContent: name,
    on: { click: () => { activeSection = index; render(); nav.children[index].focus(); } }
  })));
  app.replaceChildren(sections[activeSection][1]());
}

(async () => {
  cfg = await window.sl.getConfig();
  if (!cfg) throw new Error('Настройки недоступны');
  render();
  app.setAttribute('aria-busy', 'false');
  const onChange = e => { if (e.target.closest && e.target.closest('[data-nodirty]')) return; markDirty(); };
  app.addEventListener('input', onChange);
  app.addEventListener('change', onChange);
  saveButton.addEventListener('click', () => save());
})().catch(() => { app.setAttribute('aria-busy', 'false'); app.textContent = 'Не удалось загрузить настройки.'; });
