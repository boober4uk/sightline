(() => {
  const q = document.getElementById('q'), cnt = document.getElementById('cnt');
  const go = (forward, next) => window.tools.send('find:q', q.value, forward, next);
  let last = '';
  q.addEventListener('input', () => { last = q.value; go(true, false); });
  q.addEventListener('keydown', e => {
    if (e.key === 'Escape') window.tools.send('find:close');
    else if (e.key === 'Enter') { e.preventDefault(); go(!e.shiftKey, q.value === last); last = q.value; }
  });
  document.getElementById('next').addEventListener('click', () => go(true, true));
  document.getElementById('prev').addEventListener('click', () => go(false, true));
  document.getElementById('close').addEventListener('click', () => window.tools.send('find:close'));
  window.tools.on('find:res', r => { cnt.textContent = r.total ? `${r.active} из ${r.total}` : (q.value ? 'Нет' : ''); });
  window.tools.on('find:focus', () => { q.focus(); q.select(); });
  q.focus();
})();
