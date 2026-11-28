const { randomUUID } = require('node:crypto');

// Synthetic POSTs stay inside this module. It does not have a network client,
// accept a destination, or intercept any browser/renderer traffic.
const pending = new Map();
const ROUTE = 'POST /lab/echo';

function decode(raw) {
  if (typeof raw !== 'string' || Buffer.byteLength(raw, 'utf8') > 65536) {
    return { ok: false, error: 'Тело запроса должно занимать не больше 64 КБ.' };
  }
  try { return { ok: true, body: JSON.stringify(JSON.parse(raw), null, 2) }; }
  catch (_) { return { ok: false, error: 'Некорректный JSON. Проверьте кавычки, запятые и скобки.' }; }
}

function drop(owner) {
  const job = pending.get(owner);
  if (!job) return;
  clearTimeout(job.timer);
  pending.delete(owner);
}

const receipt = body => ({ ok: true, state: 'received', route: ROUTE, body });
const handlers = {
  'lab:post'(owner, pause, raw) {
    if (pending.has(owner)) return { ok: false, error: 'Сначала завершите предыдущий тестовый запрос.' };
    const decoded = decode(raw);
    if (!decoded.ok) return decoded;
    if (pause !== true) return receipt(decoded.body);
    const id = randomUUID();
    const timer = setTimeout(() => drop(owner), 10 * 60 * 1000);
    timer.unref();
    pending.set(owner, { id, timer });
    return { ok: true, state: 'paused', route: ROUTE, id, body: decoded.body };
  },
  'lab:resolve'(owner, id, send, raw) {
    if (pending.get(owner)?.id !== id) return { ok: false, expired: true, error: 'Запрос уже завершён или истёк.' };
    if (send !== true) { drop(owner); return { ok: true, state: 'cancelled' }; }
    const decoded = decode(raw);
    if (!decoded.ok) return decoded;
    drop(owner);
    return receipt(decoded.body);
  }
};

module.exports = { handlers, drop };
