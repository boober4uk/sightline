const permissionEl = document.getElementById('permission');
const contextEl = document.getElementById('context');
const workerEl = document.getElementById('worker');
const pushEl = document.getElementById('push');
const messageEl = document.getElementById('message');
const pageButton = document.getElementById('page');
const workerButton = document.getElementById('worker-notification');

let registration = null;

function refresh() {
  const supported = 'Notification' in window;
  permissionEl.textContent = supported ? Notification.permission : 'API недоступен';
  contextEl.textContent = isSecureContext ? 'защищённый (OK)' : 'не защищённый — API может быть отключён';
  pageButton.disabled = !supported || Notification.permission !== 'granted';
  workerButton.disabled = !supported || Notification.permission !== 'granted' || !('serviceWorker' in navigator);
}

document.getElementById('request').addEventListener('click', async () => {
  if (!('Notification' in window)) {
    messageEl.textContent = 'Браузер не предоставляет Notification API.';
    return;
  }
  try {
    const result = await Notification.requestPermission();
    messageEl.textContent = 'Ответ браузера: ' + result + '. Если отказано, разрешите уведомления в меню разрешений Sightline и обновите страницу.';
    refresh();
  } catch (err) {
    messageEl.textContent = 'Не удалось запросить разрешение: ' + err.message;
  }
});

pageButton.addEventListener('click', () => {
  try {
    const notification = new Notification('Sightline: обычное уведомление', {
      body: 'Проверка через Notification API завершена.',
      tag: 'sightline-notification-test'
    });
    notification.addEventListener('show', () => { messageEl.textContent = 'Обычное уведомление создано. Проверьте баннер Windows и значок панели задач.'; }, { once: true });
    notification.addEventListener('error', () => { messageEl.textContent = 'Windows или браузер не смогли показать уведомление.'; }, { once: true });
  } catch (err) {
    messageEl.textContent = 'Не удалось создать уведомление: ' + err.message;
  }
});

workerButton.addEventListener('click', async () => {
  try {
    registration = registration || await navigator.serviceWorker.register('/sw.js');
    registration = await navigator.serviceWorker.ready;
    if (!registration.active) throw new Error('Service worker ещё не активен');
    await new Promise((resolve, reject) => {
      const channel = new MessageChannel();
      const timeout = setTimeout(() => reject(new Error('Service worker не ответил')), 5000);
      channel.port1.onmessage = event => {
        clearTimeout(timeout);
        if (event.data && event.data.ok) resolve();
        else reject(new Error(event.data && event.data.error || 'Service worker не смог показать уведомление'));
      };
      registration.active.postMessage({ type: 'show-test-notification' }, [channel.port2]);
    });
    messageEl.textContent = 'Service worker создал уведомление. Проверьте баннер Windows.';
    refresh();
  } catch (err) {
    messageEl.textContent = 'Не удалось показать уведомление service worker: ' + err.message;
    refresh();
  }
});

async function initialize() {
  refresh();
  if (!('serviceWorker' in navigator)) {
    workerEl.textContent = 'API недоступен';
    pushEl.textContent = 'недоступен';
    return;
  }
  try {
    registration = await navigator.serviceWorker.register('/sw.js');
    registration = await navigator.serviceWorker.ready;
    workerEl.textContent = 'установлен и активен';
    if (!registration.pushManager) {
      pushEl.textContent = 'PushManager недоступен';
    } else {
      const subscription = await registration.pushManager.getSubscription();
      pushEl.textContent = subscription
        ? 'подписка есть; тестовая страница не отправляет push'
        : 'API доступен, подписки нет (нужен внешний сервер/VAPID)';
    }
  } catch (err) {
    workerEl.textContent = 'ошибка: ' + err.message;
    pushEl.textContent = 'недоступен';
  }
  refresh();
}

initialize();
