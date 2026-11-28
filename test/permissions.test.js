// Запуск: npm test  (нужен Node 18+, Electron не требуется)
const test = require('node:test');
const assert = require('node:assert');
const { decide, isAllowed, originOf } = require('../permissions-policy');

test('камера, микрофон и геолокация по умолчанию запрещены', () => {
  for (const p of ['media', 'geolocation', 'notifications', 'clipboard-read', 'display-capture', 'midi', 'usb']) {
    assert.notStrictEqual(decide('https://example.com', p, {}), 'allow', p);
  }
});
test('неизвестное разрешение не разрешается само', () => {
  assert.strictEqual(decide('https://example.com', 'something-new', undefined), 'ask');
});
test('у внутренних страниц без origin разрешений нет', () => {
  assert.strictEqual(decide('', 'media', { '': { media: 'allow' } }), 'deny');
  assert.strictEqual(originOf('file:///C:/app/ui/settings.html'), '');
});
test('безопасные исключения разрешены без вопроса', () => {
  assert.strictEqual(decide('https://example.com', 'fullscreen', {}), 'allow');
  assert.strictEqual(decide('https://example.com', 'clipboard-sanitized-write', {}), 'allow');
});
test('сохранённое решение действует только для своего сайта и своего разрешения', () => {
  const saved = { 'https://a.example': { media: 'allow', geolocation: 'deny' } };
  assert.strictEqual(decide('https://a.example', 'media', saved), 'allow');
  assert.strictEqual(decide('https://a.example', 'geolocation', saved), 'deny');
  assert.strictEqual(decide('https://a.example', 'notifications', saved), 'ask');
  assert.strictEqual(decide('https://b.example', 'media', saved), 'ask');
});
test('уведомление без явного разрешения не считается разрешённым', () => {
  assert.strictEqual(isAllowed('https://example.com', 'notifications', {}), false);
  assert.strictEqual(isAllowed('https://example.com', 'notifications', {
    'https://example.com': { notifications: 'allow' }
  }), true);
  assert.strictEqual(isAllowed('https://other.example', 'notifications', {
    'https://example.com': { notifications: 'allow' }
  }), false);
});
test('origin извлекается только у http и https', () => {
  assert.strictEqual(originOf('https://sub.example.com:8443/path?q=1'), 'https://sub.example.com:8443');
  assert.strictEqual(originOf('javascript:alert(1)'), '');
  assert.strictEqual(originOf('not a url'), '');
});
