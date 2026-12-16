(() => {
  const api = window.sl;
  const $ = id => document.getElementById(id);
  const url = $('extension-url'), status = $('status'), list = $('extension-list'), count = $('extension-count'), search = $('search');
  let items = [], busy = false;
  const icon = () => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 4.5a3.2 3.2 0 1 1 6.4 0v2.2h2.1a2.8 2.8 0 1 1 0 5.6h-2.1v2.1a2.8 2.8 0 1 1-5.6 0v-2.1H6.8a2.8 2.8 0 1 1 0-5.6H9V4.5Z"/></svg>';
  const showStatus = (message, kind = '') => { status.textContent = message; status.className = 'status' + (kind ? ' ' + kind : ''); status.hidden = !message; };
  const setBusy = value => { busy = value; for (const id of ['install-url','download-file','pick-file','pick-folder','refresh']) $(id).disabled = value; };
  const run = async (label, action) => {
    if (busy) return;
    setBusy(true); showStatus(label);
    try {
      const result = await action();
      if (result?.cancelled) { showStatus('Действие отменено.'); return; }
      if (result?.ok) {
        showStatus(result.name ? `Готово: ${result.name}${result.bytes ? ` · ${(result.bytes / 1024 / 1024).toFixed(2)} МБ` : ''}` : 'Готово.', 'good');
        if (result.name && !result.bytes) url.value = '';
        await refresh();
      } else showStatus(result?.error || 'Не удалось выполнить операцию.', 'bad');
    } catch (error) { showStatus(error?.message || 'Произошла ошибка.', 'bad'); }
    finally { setBusy(false); }
  };
  const render = () => {
    const q = search.value.trim().toLowerCase();
    const visible = items.filter(x => [x.name, x.id, x.version].join(' ').toLowerCase().includes(q));
    count.textContent = String(items.length);
    if (!visible.length) {
      list.innerHTML = q
        ? '<div class="empty-state">По этому запросу ничего не найдено.</div>'
        : '<div class="empty-state"><strong>Пока нет установленных расширений</strong>Добавьте расширение по ссылке, скачайте CRX / ZIP или выберите папку с manifest.json.</div>';
      return;
    }
    list.replaceChildren(...visible.map(item => {
      const card = document.createElement('article'); card.className = 'extension-card';
      const badge = document.createElement('div'); badge.className = 'ext-icon'; badge.innerHTML = icon();
      const meta = document.createElement('div'); meta.className = 'ext-meta';
      const name = document.createElement('strong'); name.textContent = item.name || item.id;
      const info = document.createElement('small'); info.textContent = `Версия ${item.version || '?'} · Manifest V${item.mv || '?'} · ${item.enabled ? (item.loaded ? 'Работает' : 'Не загружено') : 'Отключено'} · ${item.id}`;
      meta.append(name, info);
      if (item.error) { const error = document.createElement('small'); error.className = 'error'; error.textContent = item.error; meta.append(error); }
      const actions = document.createElement('div'); actions.className = 'ext-actions';
      const toggle = document.createElement('button'); toggle.className = 'toggle'; toggle.type = 'button'; toggle.title = item.enabled ? 'Отключить' : 'Включить'; toggle.setAttribute('aria-pressed', String(item.enabled)); toggle.setAttribute('aria-label', toggle.title); toggle.innerHTML = '<i></i>';
      toggle.addEventListener('click', async () => {
        toggle.disabled = true;
        const result = await api.extToggle(item.id, !item.enabled);
        showStatus(result?.ok ? (item.enabled ? 'Расширение отключено.' : 'Расширение включено.') : (result?.error || 'Не удалось изменить состояние.'), result?.ok ? 'good' : 'bad');
        await refresh();
      });
      if (/^[a-p]{32}$/.test(item.id)) {
        const update = document.createElement('button'); update.type = 'button'; update.textContent = 'Обновить';
        update.addEventListener('click', () => run(`Обновляю «${item.name || item.id}»…`, () => api.extInstall(item.id)));
        actions.append(update);
      }
      const remove = document.createElement('button'); remove.className = 'remove'; remove.type = 'button'; remove.textContent = 'Удалить';
      remove.addEventListener('click', async () => {
        if (!window.confirm(`Удалить расширение «${item.name || item.id}»?`)) return;
        remove.disabled = true;
        const result = await api.extRemove(item.id);
        showStatus(result?.ok ? 'Расширение удалено.' : (result?.error || 'Не удалось удалить расширение.'), result?.ok ? 'good' : 'bad');
        await refresh();
      });
      actions.append(toggle, remove); card.append(badge, meta, actions); return card;
    }));
  };
  const refresh = async () => {
    try { items = await api.extList() || []; render(); }
    catch (_) { list.innerHTML = '<div class="empty-state">Не удалось получить список расширений.</div>'; }
  };
  $('install-url').addEventListener('click', () => run('Загружаю и устанавливаю расширение…', () => api.extInstall(url.value)));
  url.addEventListener('keydown', e => { if (e.key === 'Enter') $('install-url').click(); });
  $('download-file').addEventListener('click', () => run('Скачиваю архив расширения…', () => api.extDownload(url.value)));
  $('pick-file').addEventListener('click', () => run('Открываю выбор CRX / ZIP…', () => api.extPickFile()));
  $('pick-folder').addEventListener('click', () => run('Открываю выбор папки…', () => api.extPickFolder()));
  $('refresh').addEventListener('click', refresh);
  search.addEventListener('input', render);
  refresh();
})();
