(() => {
  const $ = id => document.getElementById(id);
  let all = [], shown = [], sel = 0;
  const fit = () => window.tools.send('pop:size', document.documentElement.scrollHeight + 2);

  function draw() {
    const words = $('q').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    shown = all.filter(x => words.every(w => x.title.toLowerCase().includes(w)));
    const text = $('q').value.trim();
    if (text) shown.push({ id: 'go', title: 'Открыть «' + text.slice(0, 60) + '»', hint: 'адрес / поиск' });
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    $('list').replaceChildren(...shown.map((x, i) => {
      const li = document.createElement('li'); if (i === sel) li.className = 'sel';
      const t = document.createElement('div'); t.className = 't name'; t.textContent = x.title;
      const h = document.createElement('span'); h.className = 'hint'; h.textContent = x.hint;
      li.append(t, h);
      li.addEventListener('click', () => run(x));
      return li;
    }));
    $('empty').hidden = true;
    const cur = $('list').children[sel]; if (cur) cur.scrollIntoView({ block: 'nearest' });
    fit();
  }
  const run = x => window.tools.send('pal:run', x.id, $('q').value);

  $('q').addEventListener('input', () => { sel = 0; draw(); });
  $('q').addEventListener('keydown', e => {
    if (e.key === 'Escape') window.tools.send('pal:close');
    else if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(sel + 1, shown.length - 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(sel - 1, 0); draw(); }
    else if (e.key === 'Enter' && shown[sel]) { e.preventDefault(); run(shown[sel]); }
  });
  window.tools.invoke('pal:items').then(x => { all = x || []; draw(); $('q').focus(); });
})();
