// Чистая логика решений о разрешениях сайтов (без Electron), чтобы её можно было проверять тестами.
// Правило из AGENTS.md: всё запрещено, пока пользователь явно не разрешил. Исключения ниже безопасны и нужны для обычной работы страниц.
const ALWAYS_ALLOWED = new Set(['fullscreen', 'clipboard-sanitized-write']);

const LABELS = {
  media: 'Камера и микрофон', geolocation: 'Геолокация', notifications: 'Уведомления', midi: 'MIDI-устройства', midiSysex: 'MIDI (расширенно)',
  'clipboard-read': 'Чтение буфера обмена', 'display-capture': 'Захват экрана', 'idle-detection': 'Определение простоя',
  'window-management': 'Управление окнами', openExternal: 'Открытие внешних программ', pointerLock: 'Захват курсора',
  hid: 'HID-устройства', serial: 'Последовательные порты', usb: 'USB-устройства', 'persistent-storage': 'Постоянное хранилище'
};
const label = perm => LABELS[perm] || String(perm);

// Возвращает origin только для обычных сайтов. У внутренних страниц (file:) его нет, им разрешения не выдаются.
function originOf(url) {
  try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? u.origin : ''; } catch (_) { return ''; }
}

// 'allow' | 'deny' | 'ask'. 'ask' сейчас тоже означает отказ, но запрос запоминается для индикатора.
function decide(origin, perm, saved) {
  if (ALWAYS_ALLOWED.has(perm)) return 'allow';
  if (!origin) return 'deny';
  const v = saved && saved[origin] && saved[origin][perm];
  return v === 'allow' ? 'allow' : v === 'deny' ? 'deny' : 'ask';
}

function isAllowed(url, perm, saved) {
  return decide(originOf(url), perm, saved) === 'allow';
}

module.exports = { ALWAYS_ALLOWED, decide, isAllowed, originOf, label };
