(() => {
  const $ = id => document.getElementById(id);
  const fmt = s => { if (!isFinite(s) || s < 0) s = 0; return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'); };
  const NS = 'http://www.w3.org/2000/svg';
  const icon = d => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.append(p); return s; };
  const PLAY = 'M8 5v14l11-7z', PAUSE = 'M7 5v14M17 5v14';
  const cards = new Map();   // tabId -> { el, ...ссылки на части карточки }

  function btn(cls, title, d, onClick) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = cls; b.title = title; b.setAttribute('aria-label', title);
    b.append(icon(d)); b.addEventListener('click', onClick); return b;
  }
  const setRange = (el, ratio) => el.style.setProperty('--p', (ratio * 100).toFixed(1) + '%');

  function make(tab) {
    const el = document.createElement('section'); el.className = 'card';
    const badge = document.createElement('div'); badge.className = 'badge';
    const meta = document.createElement('div'); meta.className = 'meta'; meta.title = 'Перейти на вкладку';
    const title = document.createElement('div'); title.className = 'title';
    const sub = document.createElement('div'); sub.className = 'sub';
    meta.append(title, sub);
    meta.addEventListener('click', () => window.playerWin.cmd('focus', tab));
    const seek = document.createElement('input');
    seek.type = 'range'; seek.className = 'range'; seek.min = 0; seek.max = 1000; seek.value = 0; seek.setAttribute('aria-label', 'Перемотка');
    const c = { el, badge, title, sub, seek, seeking: false };
    seek.addEventListener('input', () => { c.seeking = true; setRange(seek, seek.value / 1000); });
    seek.addEventListener('change', () => { window.playerWin.cmd('seek', tab, seek.value / 1000); c.seeking = false; });
    const cur = document.createElement('span'), dur = document.createElement('span');
    const time = document.createElement('span'); time.className = 'time'; time.append(cur, ' / ', dur);
    const play = btn('icon big', 'Пауза / играть', PLAY, () => window.playerWin.cmd('toggle', tab));
    const mute = btn('icon', 'Без звука', 'M4 9v6h4l5 4V5L8 9H4zM17 9.5a4 4 0 010 5', () => window.playerWin.cmd('mute', tab));
    const go = btn('icon', 'Перейти на вкладку', 'M14 4h6v6M20 4l-9 9M18 14v5H5V6h5', () => window.playerWin.cmd('focus', tab));
    const controls = document.createElement('div'); controls.className = 'controls'; controls.append(mute, play, go);
    const row = document.createElement('div'); row.className = 'row'; row.append(time, controls);
    const low = document.createElement('div'); low.className = 'low'; low.append(seek, row);
    el.append(badge, meta, low);
    Object.assign(c, { cur, dur, play, mute });
    return c;
  }

  function update(c, s) {
    c.el.classList.toggle('playing', !s.paused);
    c.badge.textContent = (s.host || '?').replace(/^www\./, '').charAt(0);
    c.title.textContent = s.title || s.host;
    c.sub.textContent = [s.artist, s.host, s.fallback ? 'пауза и перемотка недоступны' : ''].filter(Boolean).join(' · ');
    c.play.firstChild.firstChild.setAttribute('d', s.paused ? PLAY : PAUSE);
    c.play.disabled = !!s.fallback;
    c.mute.setAttribute('aria-pressed', String(!!s.muted));
    c.seek.disabled = !s.d;
    if (!c.seeking) {
      const r = s.d ? Math.min(1, s.t / s.d) : 0;
      c.seek.value = Math.round(r * 1000); setRange(c.seek, r);
      c.cur.textContent = s.fallback ? '' : fmt(s.t); c.dur.textContent = s.fallback ? '' : s.d ? fmt(s.d) : 'live';
    }
  }

  function render(list) {
    list = Array.isArray(list) ? list : [];
    const ids = new Set(list.map(s => s.tabId));
    for (const [id, c] of cards) if (!ids.has(id)) { c.el.remove(); cards.delete(id); }
    for (const s of list) {
      let c = cards.get(s.tabId);
      if (!c) { c = make(s.tabId); cards.set(s.tabId, c); $('cards').append(c.el); }
      update(c, s);
    }
    $('empty').hidden = list.length > 0;
    document.title = list.length ? 'Сейчас играет: ' + list.length : 'Сейчас играет';
    window.playerWin.resize(document.documentElement.scrollHeight);
  }

  window.playerWin.onState(render);
  $('closebtn').addEventListener('click', () => window.playerWin.close());
  render([]);
})();
