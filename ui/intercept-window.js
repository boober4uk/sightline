const $ = id => document.getElementById(id);
let data = { active: false, items: [] };
let selected = null;
const drafts = new Map();

const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k in e) e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids); return e;
};
const short = u => { try { const x = new URL(u); return x.host + x.pathname + x.search; } catch (_) { return u; } };
const headersToText = hs => hs.map(x => x.name + ': ' + x.value).join('\n');
const textToHeaders = t => t.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
  const i = l.indexOf(':');
  return i < 0 ? { name: l, value: '' } : { name: l.slice(0, i).trim(), value: l.slice(i + 1).trim() };
});

function drawQueue() {
  const q = $('queue');
  q.replaceChildren(...data.items.map(it => h('button', {
    className: 'item', 'aria-current': String(it.id === selected), on: { click: () => { selected = it.id; draw(true); } }
  }, h('span', { className: 'm', textContent: it.method }), h('span', { className: 'path', textContent: short(it.url) }),
  h('small', { textContent: `${it.type} · ${it.tab || 'вкладка'} · ${it.time}` }))));
}

function drawDetail() {
  const box = $('detail');
  const it = data.items.find(x => x.id === selected);
  if (!it) {
    box.replaceChildren(h('div', { className: 'empty' },
      h('b', { textContent: data.active ? 'Ждём запросы' : 'Перехват выключен' }),
      data.active ? 'Откройте страницу или отправьте форму: подходящий запрос появится здесь.'
        : 'Нажмите кнопку перехвата в правом верхнем углу браузера, чтобы начать.'));
    return;
  }
  const d = drafts.get(it.id) || { method: it.method, url: it.url, headers: headersToText(it.headers), body: it.body };
  drafts.set(it.id, d);
  const msg = h('span', { id: 'msg' });
  const method = h('input', { value: d.method, 'aria-label': 'Метод', spellcheck: false });
  const url = h('input', { value: d.url, 'aria-label': 'Адрес', spellcheck: false });
  const headers = h('textarea', { value: d.headers, spellcheck: false });
  const body = h('textarea', { id: 'body', value: d.body, spellcheck: false, disabled: it.bodyKind === 'binary' });
  const keep = () => Object.assign(d, { method: method.value, url: url.value, headers: headers.value, body: body.value });
  [method, url, headers, body].forEach(x => x.addEventListener('input', keep));
  const act = async action => {
    keep(); msg.textContent = '';
    const res = await window.mi.resolve(it.id, action, action === 'send' ? {
      method: d.method, url: d.url, headers: textToHeaders(d.headers), body: d.body } : null);
    if (!res.ok) msg.textContent = res.error || 'Ошибка';
    else drafts.delete(it.id);
  };
  const fmt = h('button', { type: 'button', textContent: 'Форматировать JSON', hidden: it.bodyKind !== 'text', on: { click: () => {
    try { body.value = JSON.stringify(JSON.parse(body.value), null, 2); keep(); msg.textContent = ''; }
    catch (_) { msg.textContent = 'Тело не является корректным JSON.'; }
  } } });
  box.replaceChildren(h('div', { className: 'form' },
    h('div', { className: 'line' }, h('label', {}, 'Метод', method), h('label', {}, 'Адрес', url)),
    h('label', {}, 'Заголовки (по одному в строке: Имя: значение)', headers),
    h('label', {}, it.bodyKind === 'none' ? 'Тело (в запросе его нет)' : it.bodyKind === 'binary' ? 'Тело (бинарное, уйдёт без изменений)' : 'Тело', body),
    h('div', { className: 'actions' },
      h('button', { className: 'primary', type: 'button', textContent: 'Отправить', on: { click: () => act('send') } }),
      h('button', { className: 'danger', type: 'button', textContent: 'Отклонить', on: { click: () => act('drop') } }), fmt, msg),
    h('p', { className: 'note', textContent: 'Тип: ' + it.type + '. «Отклонить» отменяет запрос: сайт получит ошибку сети.' })));
}

function draw(force = false) {
  if (!data.items.some(x => x.id === selected)) selected = data.items[0] ? data.items[0].id : null;
  $('dot').classList.toggle('on', data.active);
  $('state').textContent = !data.active ? 'Перехват выключен' : data.items.length ? `В очереди: ${data.items.length}` : 'Перехват включён';
  $('passall').disabled = !data.items.length;
  $('stop').textContent = data.active ? 'Выключить' : 'Включить';
  drawQueue();
  const focused = document.activeElement && document.activeElement.closest && document.activeElement.closest('#detail');
  const same = $('detail').dataset.id === (selected || '');
  if (force || !(focused && same)) { drawDetail(); $('detail').dataset.id = selected || ''; }
}

$('passall').addEventListener('click', () => window.mi.passAll());
$('stop').addEventListener('click', () => window.mi.stop());
window.mi.onQueue(d => { data = d; draw(); });
window.mi.list().then(d => { data = d; draw(); });
