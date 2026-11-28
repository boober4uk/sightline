(() => {
  const $ = id => document.getElementById(id);
  const mb = n => n >= 1073741824 ? (n / 1073741824).toFixed(2) + ' ГБ' : n >= 1048576 ? (n / 1048576 >= 100 ? Math.round(n / 1048576) : (n / 1048576).toFixed(1)) + ' МБ' : Math.max(1, Math.round(n / 1024)) + ' КБ';
  const eta = s => !isFinite(s) ? '' : s < 60 ? 'ещё ' + Math.ceil(s) + ' с' : s < 3600 ? 'ещё ' + Math.ceil(s / 60) + ' мин' : 'ещё ' + (s / 3600).toFixed(1) + ' ч';
  const ext = n => (n.match(/\.([^.]{1,5})$/) || [, 'file'])[1];
  const rows = new Map();

  function button(text, name, id) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = text;
    b.addEventListener('click', e => { e.stopPropagation(); window.dlPanel.cmd(name, id); }); return b;
  }

  function build(s) {
    const el = document.createElement('section'); el.className = 'row';
    const badge = document.createElement('div'); badge.className = 'badge';
    const name = document.createElement('div'); name.className = 'name';
    const track = document.createElement('div'); track.className = 'bar-track';
    const fill = document.createElement('div'); fill.className = 'bar-fill'; track.append(fill);
    const info = document.createElement('div'); info.className = 'info';
    const vt = document.createElement('div'); vt.className = 'vt';
    const acts = document.createElement('div'); acts.className = 'acts';
    el.append(badge, name, track, info, vt, acts);
    // Готовый файл можно перетащить в папку или другое окно (перетаскивание запускает основной процесс).
    el.draggable = true;
    el.addEventListener('dragstart', e => { e.preventDefault(); if (el.classList.contains('done')) window.dlPanel.drag(s.id); });
    return { el, badge, name, track, fill, info, vt, acts, key: '' };
  }

  function update(r, s) {
    const done = s.state === 'completed', active = s.state === 'progressing' || s.state === 'paused';
    r.el.classList.toggle('done', done);
    r.el.title = done ? 'Перетащите файл в папку или другое окно' : '';
    r.badge.textContent = ext(s.name);
    r.name.textContent = s.name; r.name.title = s.name;
    r.track.hidden = !active;
    r.fill.classList.toggle('paused', s.state === 'paused');
    r.fill.style.width = s.total > 0 ? Math.min(100, s.received / s.total * 100).toFixed(1) + '%' : '30%';
    r.info.classList.toggle('bad', s.state === 'interrupted' || s.state === 'cancelled');
    if (active) {
      const left = s.total > 0 && s.speed > 1 ? (s.total - s.received) / s.speed : NaN;
      r.info.textContent = s.state === 'paused'
        ? `Пауза · ${mb(s.received)}${s.total > 0 ? ' из ' + mb(s.total) : ''}`
        : [s.total > 0 ? `${mb(s.received)} из ${mb(s.total)}` : mb(s.received), s.speed > 1 ? mb(s.speed) + '/с' : '', eta(left)].filter(Boolean).join(' · ');
    } else r.info.textContent = done ? mb(s.total || s.received) : s.state === 'cancelled' ? 'Отменено' : 'Не удалось скачать';
    r.vt.textContent = s.vt && s.vt.label || '';
    r.vt.className = 'vt' + (s.vt && ['malicious', 'suspicious'].includes(s.vt.state) ? ' bad' : s.vt && s.vt.state === 'clean' ? ' ok' : '');
    // Кнопки пересобираем только при смене набора, чтобы не сбивать клик.
    const key = s.state + ':' + s.canResume;
    if (key !== r.key) {
      r.key = key; r.acts.replaceChildren();
      if (active) r.acts.append(s.state === 'paused' ? button('Продолжить', 'resume', s.id) : button('Пауза', 'pause', s.id), button('Отменить', 'cancel', s.id));
      else if (s.canResume) r.acts.append(button('Продолжить', 'resume', s.id), button('Убрать', 'remove', s.id));
      else if (done) r.acts.append(button('Открыть', 'open', s.id), button('В папке', 'folder', s.id), button('Убрать', 'remove', s.id));
      else r.acts.append(button('Убрать', 'remove', s.id));
    }
  }

  function render(list) {
    list = Array.isArray(list) ? list : [];
    const ids = new Set(list.map(s => s.id));
    for (const [id, r] of rows) if (!ids.has(id)) { r.el.remove(); rows.delete(id); }
    let prev = null;
    for (const s of list) {
      let r = rows.get(s.id);
      if (!r) { r = build(s); rows.set(s.id, r); }
      update(r, s);
      if (prev ? prev.nextSibling !== r.el : $('list').firstChild !== r.el) $('list').insertBefore(r.el, prev ? prev.nextSibling : $('list').firstChild);
      prev = r.el;
    }
    $('empty').hidden = list.length > 0;
    window.dlPanel.resize(document.documentElement.scrollHeight);
  }

  window.dlPanel.onList(render);
  $('clear').addEventListener('click', () => window.dlPanel.cmd('clear', 0));
  $('settings').addEventListener('click', () => window.dlPanel.cmd('settings', 0));
  render([]);
})();
