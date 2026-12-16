// Stable partition IDs must never depend on the editable name or order.
const { randomUUID } = require('node:crypto');
const defaults = [
  { id: '0', name: 'Основной', color: '#ff9b50' },
  { id: '1', name: 'Работа', color: '#60a5fa' },
  { id: '2', name: 'Личный', color: '#a78bfa' },
  { id: '3', name: 'Тест', color: '#34d399' }
];
const validId = id => typeof id === 'string' && /^(?:[0-3]|[a-f0-9-]{36})$/.test(id);
const validColor = color => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);
const partition = id => { if (!validId(id)) throw new Error('Invalid profile ID'); return 'persist:sightline-profile-' + id; };
function normalize(raw) {
  const seen = new Set();
  const list = (Array.isArray(raw) ? raw : defaults).filter(p => p && validId(p.id) && !seen.has(p.id) && seen.add(p.id))
    .map(p => ({ id: p.id, name: String(p.name || 'Сессия').trim().slice(0, 40) || 'Сессия', color: validColor(p.color) ? p.color : '#ff9b50' }));
  return list.length ? list : defaults.map(p => ({ ...p }));
}
function change(list, id, name, color) {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 40 || !validColor(color)) throw new Error('Укажите название (1–40 символов) и цвет.');
  if (id !== null && !list.some(p => p.id === id)) throw new Error('Сессия не найдена.');
  if (id === null && list.length >= 40) throw new Error('Достигнут лимит в 40 сессий.');
  const profile = { id: id === null ? randomUUID() : id, name: name.trim(), color: color.toLowerCase() };
  return { profile, list: id === null ? [...list, profile] : list.map(p => p.id === id ? profile : p) };
}
module.exports = { normalize, partition, change, validColor };
