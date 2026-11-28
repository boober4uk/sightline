const api = window.sightlineUpdater;

const currentVersion = document.getElementById('current-version');
const newVersion = document.getElementById('new-version');
const status = document.getElementById('status');
const releaseTitle = document.getElementById('release-title');
const releaseDate = document.getElementById('release-date');
const releaseNotes = document.getElementById('release-notes');
const error = document.getElementById('error');
const progressWrap = document.getElementById('progress-wrap');
const progressBar = document.getElementById('progress-bar');
const progressLabel = document.getElementById('progress-label');
const downloadButton = document.getElementById('download');
const installButton = document.getElementById('install');

function render(state) {
  if (!state) return;
  currentVersion.textContent = state.currentVersion || '—';
  newVersion.textContent = state.version || '—';
  releaseTitle.textContent = state.releaseName || 'Что нового';
  releaseNotes.textContent = state.releaseNotes || 'Для этой версии не опубликовано описание изменений.';
  error.hidden = !state.error;
  error.textContent = state.error || '';
  releaseDate.textContent = '';
  if (state.releaseDate) {
    const date = new Date(state.releaseDate);
    if (!Number.isNaN(date.getTime())) releaseDate.textContent = date.toLocaleString();
  }

  downloadButton.hidden = state.status !== 'available';
  installButton.hidden = state.status !== 'downloaded';
  downloadButton.disabled = state.status === 'downloading';
  progressWrap.hidden = !['downloading', 'downloaded'].includes(state.status);
  const percent = Math.max(0, Math.min(100, Number(state.percent) || 0));
  progressBar.style.width = percent + '%';
  progressLabel.textContent = Math.round(percent) + '%';

  const messages = {
    idle: 'Готово к проверке.',
    checking: 'Проверяем наличие новой версии…',
    available: 'Доступна новая версия. Загрузка начнётся после вашего нажатия.',
    downloading: 'Загружаем обновление…',
    downloaded: 'Обновление скачано и готово к установке.',
    'up-to-date': 'У вас установлена последняя версия.',
    unconfigured: 'Автообновление пока не настроено.',
    unavailable: 'Автообновление доступно только в установленной версии.',
    error: 'Не удалось завершить проверку или загрузку.'
  };
  status.textContent = messages[state.status] || 'Состояние обновления изменилось.';
}

document.getElementById('later').addEventListener('click', () => api.close());
downloadButton.addEventListener('click', async () => {
  downloadButton.disabled = true;
  await api.download();
});
installButton.addEventListener('click', () => api.install());

api.onState(render);
api.getState().then(render).catch(err => {
  status.textContent = 'Не удалось получить состояние обновления.';
  error.hidden = false;
  error.textContent = err.message;
});
