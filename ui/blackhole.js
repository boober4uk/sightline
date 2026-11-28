// ASCII-чёрная дыра для фона настроек (тот же рендер, что на стартовой странице).
(() => {
  const canvas = document.getElementById('bh');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const RAMP = ' .,:;-=+*#%@';
  const SPEED = 3.0;
  const BAND_TILT = 0.12;
  const FPS = 12;

  function hash(i, j) {
    let h = Math.imul(i, 374761393) + Math.imul(j, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }
  const sm = f => f * f * (3 - 2 * f);
  function vnoise(x, y, per) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = sm(x - xi), fy = sm(y - yi);
    const y0 = ((yi % per) + per) % per, y1 = (((yi + 1) % per) + per) % per;
    const a = hash(xi, y0), b = hash(xi + 1, y0), c = hash(xi, y1), d = hash(xi + 1, y1);
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
  }
  const cosA = Math.cos(BAND_TILT), sinA = Math.sin(BAND_TILT), TAU = Math.PI * 2;

  function sample(x, y, t) {
    const r = Math.hypot(x, y), th = Math.atan2(y, x);
    let L = 0, warm = 0;
    if (r > 0.98) {
      L += 1.15 * Math.exp(-Math.pow((r - 1.03) / 0.028, 2));
      const fall = Math.exp(-(r - 1.0) / 0.55);
      const shift = t * 0.035 / Math.pow(r, 1.5);
      const u = th / TAU;
      const n = 0.55 * vnoise(r * 24, u * 8 + shift * 8, 8) + 0.30 * vnoise(r * 60 + 10, u * 16 - shift * 14, 16) + 0.15;
      L += 1.05 * fall * n * (0.55 + 0.45 * (-Math.cos(th))) * (0.7 + 0.3 * Math.sin(th));
    }
    const a = x * cosA + y * sinA, b = -x * sinA + y * cosA + 0.09, absA = Math.abs(a);
    const prof = Math.exp(-Math.pow(b / (0.045 + 0.04 * absA), 2));
    if (prof > 0.02) {
      const radial = absA > 0.9 ? Math.exp(-(absA - 0.9) / 1.8) : 0.5;
      const omega = 0.9 / Math.pow(Math.max(absA, 0.8), 1.5);
      const n2 = 0.35 + 0.75 * vnoise(a * 2.4 - t * omega * 0.18, b * 16 + 40, 1024);
      const v = prof * radial * n2 * Math.max(0.25, 0.7 - 0.4 * a / (1 + absA)) * 1.35;
      L += v; warm += v;
    }
    L = Math.min(1, L);
    return [L, L > 0 ? Math.min(1, warm / (L + 0.001)) : 0];
  }

  let W, H, cw, chh, cols, rows, scale, cx, cy;
  function resize() {
    W = window.innerWidth; H = window.innerHeight;
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const fs = Math.max(8, Math.min(14, Math.round(H / 58)));
    ctx.font = fs + 'px "SF Mono", Menlo, Consolas, monospace';
    ctx.textBaseline = 'top';
    cw = ctx.measureText('M').width; chh = fs * 1.08;
    cols = Math.floor(W / cw); rows = Math.floor(H / chh);
    scale = Math.min(W, H) * 0.24;
    cx = W / 2; cy = H / 2 - H * 0.04;
  }

  const start = performance.now();
  let last = -Infinity, raf = 0;
  const step = 1000 / FPS;
  const schedule = () => { if (!document.hidden && !raf) raf = requestAnimationFrame(draw); };

  function draw(now) {
    raf = 0;
    if (!reduce) schedule();
    if (now - last < step) return;
    last = now;
    const el = (now - start) / 1000;
    const t = reduce ? 20 : el * SPEED;
    const prog = reduce ? 1 : Math.min(1, el / 2.5);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    let lastStyle = '';
    for (let j = 0; j < rows; j++) {
      const y = (cy - (j + 0.5) * chh) / scale;
      for (let i = 0; i < cols; i++) {
        const x = ((i + 0.5) * cw - cx) / scale;
        if (prog < 1 && hash(i, j) > prog * 1.4 - Math.hypot(x, y) / 12) continue;
        const [L, w] = sample(x, y, t);
        if (L < 0.04) continue;
        const idx = Math.min(RAMP.length - 1, Math.floor(Math.pow(L, 0.85) * (RAMP.length - 1) + 0.5));
        if (!idx) continue;
        const v = 75 + 180 * L;
        const style = 'rgb(' + Math.min(255, Math.round(v + w * 35)) + ',' + Math.min(255, Math.round(v + w * 8)) + ',' + Math.min(255, Math.round(v - w * 35 + (1 - w) * 12)) + ')';
        if (style !== lastStyle) { ctx.fillStyle = style; lastStyle = style; }
        ctx.fillText(RAMP[idx], i * cw, j * chh);
      }
    }
  }
  window.addEventListener('resize', () => { resize(); last = -Infinity; schedule(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && raf) { cancelAnimationFrame(raf); raf = 0; } else schedule();
  });
  resize();
  schedule();
})();
