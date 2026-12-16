/* Original, local monochrome halftone field. No tracking, network or dependencies. */
(() => {
  'use strict';
  const canvas = document.getElementById('ambient');
  const ctx = canvas?.getContext('2d', { alpha: true });
  if (!ctx) return;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = t => t * t * (3 - 2 * t);
  function hash(x, y, seed = 0) {
    let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed + 11, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }
  function noise(x, y, seed) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = smooth(x - ix), fy = smooth(y - iy);
    return mix(mix(hash(ix, iy, seed), hash(ix + 1, iy, seed), fx),
               mix(hash(ix, iy + 1, seed), hash(ix + 1, iy + 1, seed), fx), fy);
  }
  let width = 0, height = 0, dpr = 1, step = 7, points = [], stars = [];
  let frame = 0, last = 0, seconds = 0;
  // A grid of stationary marks changes size and brightness as a flowing noise field moves over it.
  function resize() {
    width = Math.max(1, window.innerWidth);
    height = Math.max(1, window.innerHeight);
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Keep density and CPU work bounded on large screens.
    step = Math.max(width < 650 ? 6 : 6.5, Math.sqrt(width * height / 45000));
    points = []; stars = [];
    const size = Math.max(480, Math.min(width, height));
    const scale = size * .29;
    for (let r = 0, y = step / 2; y < height; y += step, r++) {
      for (let c = 0, x = step / 2; x < width; x += step, c++) {
        const nx = x / width, ny = y / height;
        const center = Math.exp(-((nx - .51) ** 2 * 11 + (ny - .5) ** 2 * 7));
        const grit = hash(c, r, 9);
        points.push({ x, y, u: x / scale, v: y / scale, center, top: 1 - ny, grit });
        if (hash(c, r, 37) > .9978) stars.push({ x, y, phase: grit * 6.283, bright: hash(c,r,4) });
      }
    }
    draw(seconds);
  }
  function draw(t) {
    ctx.clearRect(0, 0, width, height);
    // Smooth drifting islands with a second, finer noise octave.
    const drift = t * .034;
    ctx.fillStyle = '#d7d7d7';
    for (const p of points) {
      const u = p.u + drift, v = p.v - drift * .52;
      const base = noise(u + .7, v + 3.1, 2);
      const detail = noise(u * 2.45 - t * .023, v * 2.45 + t * .028, 7);
      const grain = p.grit;
      const field = base * .68 + detail * .27 + grain * .05;
      const threshold = .51 + p.center * .14 - p.top * .075;
      const amount = clamp((field - threshold) / .235, 0, 1);
      if (amount < .05) continue;
      const a = amount * amount;
      ctx.globalAlpha = (.065 + a * .48) * (1 - p.center * .48) * (.8 + grain * .2);
      const radius = .52 + amount * 1.30;
      const x = Math.round(p.x * dpr) / dpr, y = Math.round(p.y * dpr) / dpr;
      if (amount > .68 && grain > .58) {
        ctx.fillRect(x - radius, y - .42, radius * 2, .84);
        ctx.fillRect(x - .42, y - radius, .84, radius * 2);
      } else {
        const dot = Math.max(.85, radius * 1.37);
        ctx.fillRect(x - dot / 2, y - dot / 2, dot, dot);
      }
    }
    for (const star of stars) {
      const intensity = .5 + .5 * Math.sin(star.phase + t * (.3 + star.bright * .45));
      ctx.globalAlpha = .075 + .16 * intensity;
      const len = star.bright > .85 ? 2.2 : 1;
      ctx.fillRect(star.x - len / 2, star.y - .5, len, 1);
      if (len > 1) ctx.fillRect(star.x - .5, star.y - len / 2, 1, len);
    }
    ctx.globalAlpha = 1;
  }
  function animate(now) {
    frame = 0;
    if (document.hidden || motion.matches) return;
    if (!last || now - last >= 70) {
      seconds += last ? Math.min((now - last) / 1000, .14) : 0;
      last = now;
      draw(seconds);
    }
    frame = window.requestAnimationFrame(animate);
  }
  function sync() {
    if (frame) window.cancelAnimationFrame(frame);
    frame = 0; last = 0;
    if (!document.hidden && !motion.matches) frame = window.requestAnimationFrame(animate);
    else draw(seconds);
  }
  window.addEventListener('resize', resize, { passive: true });
  document.addEventListener('visibilitychange', sync);
  if (motion.addEventListener) motion.addEventListener('change', sync);
  else motion.addListener?.(sync);
  resize();
  sync();
})();
