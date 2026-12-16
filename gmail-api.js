const google = require('./google-auth');
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

async function request(path, options = {}) {
  const token = await google.accessToken();
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: { authorization: `Bearer ${token}`, ...(options.headers || {}) }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = body.error?.message || `Gmail API вернул HTTP ${response.status}`;
    throw new Error(response.status === 403 ? `${message}. Проверьте, что Gmail API включён в Google Cloud и доступ выдан.` : message);
  }
  return body;
}
function header(payload, name) {
  return (payload?.headers || []).find(h => String(h.name).toLowerCase() === name.toLowerCase())?.value || '';
}
function decode(data) {
  if (!data) return '';
  return Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}
function bodyText(payload) {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) return decode(payload.body.data);
  const parts = payload.parts || [];
  for (const part of parts) { const found = bodyText(part); if (found) return found; }
  if (payload.mimeType === 'text/html' && payload.body?.data) {
    return decode(payload.body.data).replace(/<\/(p|div|br|li|h[1-6])\s*>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/[ \t]+/g, ' ').trim();
  }
  return ''; // Never render binary attachments as message text.
}
function summary(message) {
  const payload = message.payload || {};
  return { id: message.id, threadId: message.threadId, snippet: message.snippet || '', from: header(payload, 'From'), to: header(payload, 'To'), subject: header(payload, 'Subject') || '(без темы)', date: header(payload, 'Date'), unread: (message.labelIds || []).includes('UNREAD') };
}
async function list(maxResults = 25) {
  const data = await request(`/messages?maxResults=${Math.max(1, Math.min(50, Number(maxResults) || 25))}&labelIds=INBOX`);
  const ids = data.messages || [];
  const messages = await Promise.all(ids.map(async item => {
    const message = await request(`/messages/${encodeURIComponent(item.id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`);
    return summary(message);
  }));
  return { messages, resultSizeEstimate: data.resultSizeEstimate || messages.length };
}
async function get(id) {
  const message = await request(`/messages/${encodeURIComponent(String(id))}?format=full`);
  return { ...summary(message), body: bodyText(message.payload) };
}
async function send({ to, subject, body }) {
  to = String(to || '').trim(); subject = String(subject || '').trim(); body = String(body || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new Error('Укажите корректный адрес получателя.');
  if (!body.trim() && !subject) throw new Error('Письмо пустое.');
  const safeSubject = subject.replace(/[\r\n]/g, ' ');
  const encodedSubject = safeSubject ? `=?UTF-8?B?${Buffer.from(safeSubject, 'utf8').toString('base64')}?=` : '';
  const raw = [`To: ${to}`, `Subject: ${encodedSubject}`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: 8bit', '', body].join('\r\n');
  const encoded = Buffer.from(raw, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  const result = await request('/messages/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ raw: encoded }) });
  return { ok: true, id: result.id };
}
module.exports = { list, get, send };
