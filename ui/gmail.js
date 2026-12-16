const $ = id => document.getElementById(id);
const status = $('status'), account = $('account'), list = $('messages'), reader = $('reader');
const modal = $('composeModal'), form = $('composeForm');
let selectedId = '', rows = [];
const say = (text, error = false) => { status.textContent = text; status.classList.toggle('error', error); };
const safeDate = value => { const date = new Date(value); return Number.isNaN(date.getTime()) ? value || '' : date.toLocaleString(); };
const renderList = () => {
  list.replaceChildren();
  if (!rows.length) { list.append(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'Входящих писем пока нет.' })); return; }
  for (const mail of rows) {
    const button = document.createElement('button'); button.className = `mail-row${mail.unread ? ' unread' : ''}${mail.id === selectedId ? ' selected' : ''}`;
    const add = (cls, value) => { const el = document.createElement('span'); el.className = cls; el.textContent = value || ''; button.append(el); };
    add('from', mail.from); add('subject', mail.subject); add('snippet', mail.snippet); add('date', safeDate(mail.date));
    button.addEventListener('click', () => openMessage(mail.id)); list.append(button);
  }
};
async function loadInbox() {
  say('Загружаем входящие…'); $('refresh').disabled = true;
  try {
    const result = await window.sl.gmailList();
    if (!result?.ok) throw new Error(result?.error || 'Не удалось загрузить письма.');
    rows = result.messages || []; renderList();
    say(`Писем в списке: ${rows.length}.`);
    if (selectedId && rows.some(x => x.id === selectedId)) await openMessage(selectedId);
    else { selectedId = ''; reader.replaceChildren(Object.assign(document.createElement('div'), { className: 'placeholder', textContent: 'Выберите письмо, чтобы прочитать его.' })); }
  } catch (error) { say(error.message || 'Ошибка загрузки Gmail.', true); }
  finally { $('refresh').disabled = false; }
}
async function openMessage(id) {
  selectedId = id; renderList(); reader.replaceChildren(Object.assign(document.createElement('div'), { className: 'placeholder', textContent: 'Открываем письмо…' }));
  try {
    const result = await window.sl.gmailGet(id);
    if (!result?.ok) throw new Error(result?.error || 'Не удалось открыть письмо.');
    const mail = result.message;
    const title = document.createElement('h1'); title.textContent = mail.subject || '(без темы)';
    const meta = document.createElement('div'); meta.className = 'meta'; meta.textContent = `${mail.from || ''}\nКому: ${mail.to || ''}\n${safeDate(mail.date)}`;
    const body = document.createElement('div'); body.className = 'mail-body'; body.textContent = mail.body || mail.snippet || '(Пустое письмо)';
    reader.replaceChildren(title, meta, body);
  } catch (error) { reader.replaceChildren(Object.assign(document.createElement('div'), { className: 'placeholder', textContent: error.message || 'Не удалось открыть письмо.' })); }
}
function showCompose() { modal.hidden = false; $('to').focus(); }
function hideCompose() { modal.hidden = true; form.reset(); $('sendStatus').textContent = ''; }
$('compose').addEventListener('click', showCompose); $('closeCompose').addEventListener('click', hideCompose);
modal.addEventListener('click', e => { if (e.target === modal) hideCompose(); });
$('refresh').addEventListener('click', loadInbox);
form.addEventListener('submit', async e => {
  e.preventDefault(); const button = $('send'); button.disabled = true; $('sendStatus').textContent = 'Отправляем…';
  try {
    const result = await window.sl.gmailSend({ to: $('to').value, subject: $('subject').value, body: $('body').value });
    if (!result?.ok) throw new Error(result?.error || 'Не удалось отправить письмо.');
    $('sendStatus').textContent = 'Письмо отправлено.'; setTimeout(hideCompose, 900);
  } catch (error) { $('sendStatus').textContent = error.message || 'Ошибка отправки.'; }
  finally { button.disabled = false; }
});
(async () => {
  try {
    const state = await window.sl.googleStatus();
    if (!state?.connected) {
      account.textContent = 'Google не подключён'; say('Откройте Настройки → Google и Gmail и подключите аккаунт.', true);
      list.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'Нет подключённого Google-аккаунта.' })); return;
    }
    account.textContent = state.email || 'Google подключён'; await loadInbox();
  } catch (error) { say(error.message || 'Не удалось проверить Google-аккаунт.', true); }
})();
