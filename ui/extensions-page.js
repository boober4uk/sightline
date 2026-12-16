(() => {
  const api = window.sl;
  const $ = id => document.getElementById(id);
  const url = $('extension-url'), status = $('status'), list = $('extension-list'), count = $('extension-count'), search = $('search');
  let items = [], busy = false;
  const expanded = new Set();
  const descriptions = {cookies:"Обычные cookies разрешённых сайтов в этой сессии",browsingData:"Очистка хранилищ указанных сайтов",proxy:"Управление прокси текущей сессии",sidePanel:"Боковая панель расширения"};
  const workerLabels = {running:"Активен",registered:"Зарегистрирован",error:"Ошибка",unknown:"Не проверен"};
  const make = (tag, cls, text) => {const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
  const button = (text,action,cls="") => {const b=make("button",cls,text);b.type="button";b.onclick=action;return b};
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
      } else {showStatus(result?.error || 'Не удалось выполнить операцию.', 'bad');await refresh();}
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
      const badge = make('div','ext-icon');
      if(item.icon){const img=make('img');img.src=item.icon;img.alt='';badge.append(img)}else badge.innerHTML=icon();
      const meta=make('div','ext-meta');
      const name=make('strong','',item.name||item.id);
      const missing=item.permissions.filter(g=>!item.granted.includes(g));
      const state=!item.enabled?'Отключено':!item.loaded?'Не загружено':item.problems.length?'Есть ошибки':missing.length?'Нужны разрешения':'Загружено';
      const statusBadge=make('span','state-badge '+(item.enabled&&(!item.loaded||item.problems.length||missing.length)?'attention':''),state);
      const title=make('div','ext-title');title.append(name,statusBadge);
      meta.append(title,make('small','',`Версия ${item.version||'?'} · Manifest V${item.mv||'?'}`));
      if(item.error)meta.append(make('small','error',item.error));
      const actions=make('div','ext-actions');
      const toggle=button('',()=>run('Меняю состояние…',()=>api.extToggle(item.id,!item.enabled)),'toggle');
      toggle.title=item.enabled?'Отключить':'Включить';toggle.setAttribute('aria-label',toggle.title);toggle.setAttribute('aria-pressed',String(item.enabled));toggle.innerHTML='<i></i>';
      const detail=button(expanded.has(item.id)?'Свернуть':'Подробнее',()=>{if(expanded.has(item.id))expanded.delete(item.id);else expanded.add(item.id);render()});
      detail.setAttribute('aria-expanded',String(expanded.has(item.id)));
      if(item.loaded&&item.hasPopup)actions.append(button('Открыть',()=>run('Открываю меню…',()=>api.extOpen(item.id,'popup')),'open-action'));
      if(item.loaded&&item.hasPanel)actions.append(button('Панель',()=>run('Открываю панель…',()=>api.extOpen(item.id,'panel'))));
      actions.append(detail,toggle);card.append(badge,meta,actions);
      if(expanded.has(item.id)){
        const details=make('div','ext-details');
        if(item.permissions.length){
          details.append(make('h3','','Разрешения текущей сессии'));
          for(const group of item.permissions){
            const row=make('div','permission-row'), label=make('div','permission-label');
            label.append(make('b','',group),make('small','',descriptions[group]));
            const granted=item.granted.includes(group);
            const grant=button(granted?'Отозвать':'Разрешить',()=>run('Применяю разрешение…',()=>api.extGrant(item.id,group,!granted)),granted?'granted':'');
            row.append(label,grant);details.append(row);
          }
          if(item.hosts.length){const hosts=make('details','hosts');hosts.append(make('summary','','Доступ к сайтам ('+item.hosts.length+')'),make('p','',item.hosts.join(', ')));details.append(hosts)}
        }
        if(item.background)details.append(make('p','worker-state','Фоновый процесс: '+(workerLabels[item.worker]||'Не проверен')));
        for(const issue of item.problems)details.append(make('p','diagnostic',issue));
        const tools=make('div','detail-actions');
        tools.append(button(item.pinned?'Открепить':'Закрепить',()=>run('Меняю закрепление…',()=>api.extPin(item.id,!item.pinned))));
        if(item.loaded&&item.hasOptions)tools.append(button('Настройки',()=>run('Открываю настройки…',()=>api.extOpen(item.id,'options'))));
        if(item.enabled)tools.append(button('Перезагрузить',()=>run('Перезагружаю…',()=>api.extReload(item.id))));
        if(item.loaded&&item.background)tools.append(button('Проверить фон',()=>run('Проверяю фоновый процесс…',()=>api.extCheck(item.id))));
        if(/^[a-p]{32}$/.test(item.id))tools.append(button('Обновить',()=>run('Обновляю…',()=>api.extInstall(item.id))));
        tools.append(button('Удалить',()=>{if(confirm('Удалить «'+item.name+'»?'))run('Удаляю…',()=>api.extRemove(item.id))},'remove'));
        details.append(tools,make('small','extension-id','ID: '+item.id));card.append(details);
      }
      return card;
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
  window.addEventListener("focus",refresh);
})();
