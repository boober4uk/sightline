(() => {
  const api = window.extensionsPopup;
  const items = document.getElementById('items');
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
      if (ext.hasPopup) { row.classList.add('has-popup'); row.title = 'Открыть всплывающее окно расширения'; row.addEventListener('click', () => { const r = row.getBoundingClientRect(); api.open(ext.id, { left: r.left, right: r.right, top: r.top, bottom: r.bottom }); }); }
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
        menu.append(toggle, remove); row.append(menu);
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
