(() => {
  const $ = id => document.getElementById(id);
  let view = location.hash === '#bookmarks' ? 'bookmarks' : 'history', db = { record: true, history: [], bookmarks: [] };
  const host = u => { try { return new URL(u).hostname; } catch (_) { return u; } };

  function draw() {
    $('t-history').setAttribute('aria-pressed', String(view === 'history'));
    $('t-bookmarks').setAttribute('aria-pressed', String(view === 'bookmarks'));
    $('clear').hidden = view !== 'history';
    $('rec').parentElement.hidden = view !== 'history';
    const q = $('q').value.trim().toLowerCase();
    const items = (view === 'history' ? db.history : db.bookmarks).filter(e => !q || (e.title + ' ' + e.url).toLowerCase().includes(q));
    $('list').replaceChildren(...items.slice(0, 300).map(e => {
      const li = document.createElement('li');
      const t = document.createElement('div'); t.className = 't';
      const n = document.createElement('div'); n.className = 'name'; n.textContent = e.title || host(e.url);
      const s = document.createElement('div'); s.className = 'sub'; s.textContent = host(e.url) + ' · ' + new Date(e.t).toLocaleString();
      t.append(n, s);
      const d = document.createElement('button'); d.className = 'del'; d.type = 'button'; d.textContent = '×'; d.title = 'Удалить'; d.setAttribute('aria-label', 'Удалить');
      d.addEventListener('click', ev => { ev.stopPropagation(); window.tools.send('lib:remove', view, e.url, e.t); db[view] = db[view].filter(x => x !== e); draw(); });
      li.append(t, d);
      li.title = e.url;
      li.addEventListener('click', () => window.tools.send('lib:open', e.url));
      return li;
    }));
    $('empty').hidden = items.length > 0;
    $('empty').textContent = q ? 'Ничего не найдено.' : view === 'history' ? (db.record ? 'История пока пуста.' : 'Запись истории выключена.') : 'Закладок нет. Нажмите Ctrl+D на странице.';
    $('rec').checked = db.record;
  }

  $('t-history').addEventListener('click', () => { view = 'history'; draw(); });
  $('t-bookmarks').addEventListener('click', () => { view = 'bookmarks'; draw(); });
  $('q').addEventListener('input', draw);
  $('close').addEventListener('click', () => window.tools.send('lib:close'));
  $('rec').addEventListener('change', e => { db.record = e.target.checked; window.tools.send('lib:record', db.record); });
  $('clear').addEventListener('click', () => { window.tools.send('lib:clear'); db.history = []; draw(); });
  window.tools.invoke('lib:get').then(d => { if (d) db = d; draw(); $('q').focus(); });
})();
