(() => {
  const api = window.extensionsPopup;
  const items = document.getElementById('items');
  const status=document.getElementById('popup-status');
  async function act(fn){try{const r=await fn();if(!r?.ok){status.textContent=r?.error||'Не удалось выполнить действие.';status.hidden=false}}catch(e){status.textContent=e.message;status.hidden=false}}
  const pinSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 3 5 5-4 1-4 4 1 4-2 2-3-6-5-5 2-2 4 1 4-4z"/><path d="m5 19-2 2"/></svg>';
  const make = (tag, cls, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (text != null) el.textContent = text; return el; };
  async function refresh() {
    let list = [];
    try { list = await api.list() || []; } catch (_) {}
    items.replaceChildren();
    const visible = list.filter(x => x.enabled).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
    if (!visible.length) { items.append(make('div', 'empty', 'Нет включённых расширений')); return; }
    for (const ext of visible) {
      const row = make('div', 'item'); row.classList.toggle('disabled', !ext.enabled);
      if (ext.icon) { const image = make('img', 'item-icon'); image.src = ext.icon; image.alt = ''; row.append(image); }
      else row.append(make('span', 'item-fallback', '◇'));
      const name = make('span', 'item-name', ext.name || ext.id); name.title = `${ext.name || ext.id}\nВерсия ${ext.version || '?'}`; row.append(name);
      if(ext.loaded&&(ext.hasPopup||ext.hasPanel)){name.tabIndex=0;name.setAttribute('role','button');row.classList.add('has-popup');row.title='Открыть расширение';const open=()=>{const r=row.getBoundingClientRect();act(()=>api.open(ext.id,{left:r.left,right:r.right,top:r.top,bottom:r.bottom}))};row.addEventListener('click',open);name.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open()}})}else if(!ext.loaded||ext.problems?.length){name.title=ext.error||'Проверьте расширение в менеджере';name.classList.add('issue');}
      const pin = make('button', 'pin'); pin.type = 'button'; pin.title = ext.pinned ? 'Открепить' : 'Закрепить'; pin.setAttribute('aria-label', pin.title); pin.setAttribute('aria-pressed', String(ext.pinned)); pin.innerHTML = pinSvg;
      pin.addEventListener('click', async event => { event.stopPropagation(); pin.disabled = true; await api.pin(ext.id, !ext.pinned); await refresh(); });
      const more = make('button', 'more', '⋮'); more.type = 'button'; more.title = 'Дополнительные действия'; more.setAttribute('aria-label', more.title);
      more.addEventListener('click', event => { event.stopPropagation();
        const existing = row.querySelector('.item-menu');
        if (existing) { existing.remove(); return; }
        items.querySelectorAll('.item-menu').forEach(x => x.remove());
        const menu = make('div', 'item-menu');
        const toggle = make('button', '', 'Отключить расширение');
        toggle.addEventListener('click', async event => { event.stopPropagation(); await api.toggle(ext.id, false); await refresh(); });
        const remove = make('button', '', 'Удалить расширение');
        remove.addEventListener('click', async event => { event.stopPropagation(); if (!confirm(`Удалить «${ext.name || ext.id}»?`)) return; await api.remove(ext.id); await refresh(); });
        if(ext.hasPanel){const panel=make('button','','Открыть боковую панель');panel.onclick=e=>{e.stopPropagation();act(()=>api.panel(ext.id))};menu.append(panel)}
        const manage=make('button','','Управление расширением');manage.onclick=e=>{e.stopPropagation();api.manage()};menu.append(manage,toggle,remove);row.append(menu);
      });
      row.append(pin, more); items.append(row);
    }
  }
  document.getElementById('close').addEventListener('click', api.close);
  document.getElementById('add').addEventListener('click', api.add);
  document.getElementById('manage').addEventListener('click', api.manage);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') api.close(); });
  refresh();
})();
