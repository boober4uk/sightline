/* Local, illustrative animations. No real accounts, requests or downloads. */
(() => {
  'use strict';
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const scenes = {
    sessions: [['personal', 3100], ['work', 2800], ['test', 3000]],
    permissions: [['blocked', 2800], ['ask', 3200], ['allowed', 2600]],
    palette: [['closed', 1300], ['open', 1600], ['scroll', 1900], ['return', 1500]],
    network: [['send', 1600], ['paused', 2200], ['edited', 2400], ['forward', 1900]],
    extensions: [['start', 1400], ['download', 2200], ['installed', 1800], ['use', 2400]]
  };
  const still = { sessions: 'personal', permissions: 'ask', palette: 'open', network: 'edited', extensions: 'use' };
  const demos = Array.from(document.querySelectorAll('[data-demo]'))
    .filter(el => scenes[el.dataset.demo]);
  const states = demos.map((el, i) => ({
    el, index: 0, time: -(i % 3) * 170, visible: !('IntersectionObserver' in window),
    sequence: scenes[el.dataset.demo]
  }));
  function show(state) {
    const [phase, duration] = state.sequence[state.index];
    state.el.dataset.phase = phase;
    state.el.style.setProperty('--phase-duration', duration + 'ms');
  }
  let paused = false, timer = null, last = 0;
  const toggle = document.getElementById('demo-toggle');
  const stop = () => { if (timer !== null) window.clearInterval(timer); timer = null; last = 0; };
  function tick() {
    const now = performance.now(), dt = last ? Math.min(350, now - last) : 0;
    last = now;
    states.forEach(state => {
      if (!state.visible) return;
      state.time += dt;
      const duration = state.sequence[state.index][1];
      if (state.time >= duration) {
        state.time -= duration;
        state.index = (state.index + 1) % state.sequence.length;
        show(state);
      }
    });
  }
  function apply() {
    const running = !motion.matches && !paused && !document.hidden;
    states.forEach(state => {
      state.el.classList.toggle('demo-paused', !running || !state.visible);
      if (motion.matches) {
        state.el.dataset.phase = still[state.el.dataset.demo];
      }
    });
    if (toggle) {
      toggle.hidden = motion.matches || states.length === 0;
      toggle.textContent = paused ? '▶ Продолжить' : 'Ⅱ Пауза';
      toggle.setAttribute('aria-pressed', String(paused));
    }
    if (running && states.some(state => state.visible) && timer === null) {
      last = performance.now();
      timer = window.setInterval(tick, 100);
    } else if (!running || !states.some(state => state.visible)) {
      stop();
    }
  }
  states.forEach(show);
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        const state = states.find(s => s.el === entry.target);
        if (state) state.visible = entry.isIntersecting;
      });
      apply();
    }, { threshold: .12 });
    states.forEach(state => observer.observe(state.el));
  }
  toggle?.addEventListener('click', () => { paused = !paused; apply(); });
  document.addEventListener('visibilitychange', apply);
  function motionChanged() {
    states.forEach(state => { state.index = 0; state.time = 0; show(state); });
    apply();
  }
  if (motion.addEventListener) motion.addEventListener('change', motionChanged);
  else motion.addListener?.(motionChanged);
  apply();

  // Tilt only the image, leaving its slow floating wrapper intact.
  const hero = document.querySelector('.hero');
  const mark = hero?.querySelector('.hero-mark');
  const art = hero?.querySelector('.hero-art');
  const clamp = (v, max) => Math.min(max, Math.max(-max, v));
  const reset = () => {
    mark?.style.setProperty('--tilt-x', '0deg');
    mark?.style.setProperty('--tilt-y', '0deg');
    mark?.style.setProperty('--tilt-z', '0deg');
  };
  hero?.addEventListener('pointermove', event => {
    if (motion.matches || event.pointerType === 'touch' || !mark || !art) return;
    const rect = art.getBoundingClientRect();
    const x = clamp((event.clientX - rect.left - rect.width / 2) / Math.max(1, rect.width / 2), 1);
    const y = clamp((event.clientY - rect.top - rect.height / 2) / Math.max(1, rect.height / 2), 1);
    mark.style.setProperty('--tilt-x', (-y * 7).toFixed(2) + 'deg');
    mark.style.setProperty('--tilt-y', (x * 9).toFixed(2) + 'deg');
    mark.style.setProperty('--tilt-z', (x * 2.5).toFixed(2) + 'deg');
  }, { passive: true });
  hero?.addEventListener('pointerleave', reset);
  hero?.addEventListener('pointercancel', reset);
  if (motion.addEventListener) motion.addEventListener('change', reset);

  // The navigation remains real HTML anchors; active styling follows the current section.
  const links = Array.from(document.querySelectorAll('.main-nav a[href^="#"]'));
  const sections = links.map(link => ({ link, section: document.getElementById(link.hash.slice(1)) }))
    .filter(item => item.section);
  const header = document.querySelector('.site-header');
  let navQueued = false;
  function updateNav() {
    navQueued = false;
    const threshold = (header?.getBoundingClientRect().height || 76) + 115;
    let active = null;
    sections.forEach(item => { if (item.section.getBoundingClientRect().top <= threshold) active = item; });
    sections.forEach(item => {
      if (item === active) item.link.setAttribute('aria-current', 'location');
      else item.link.removeAttribute('aria-current');
    });
  }
  function queueNav() {
    if (navQueued) return;
    navQueued = true; window.requestAnimationFrame(updateNav);
  }
  if (sections.length) {
    window.addEventListener('scroll', queueNav, { passive: true });
    window.addEventListener('resize', queueNav, { passive: true });
    updateNav();
  }
})();
