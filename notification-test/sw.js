self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', event => {
  if (!event.data || event.data.type !== 'show-test-notification') return;
  event.waitUntil(self.registration.showNotification('Sightline: service worker', {
    body: 'Проверка уведомления из контекста service worker завершена.',
    tag: 'sightline-service-worker-test'
  }).then(() => {
    if (event.ports[0]) event.ports[0].postMessage({ ok: true });
  }).catch(err => {
    if (event.ports[0]) event.ports[0].postMessage({ ok: false, error: err.message });
  }));
});
