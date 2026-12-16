const test = require('node:test');
const assert = require('node:assert/strict');
const googlePath = require.resolve('../google-auth');
require.cache[googlePath] = { id: googlePath, filename: googlePath, loaded: true, exports: { accessToken: async () => 'test-access-token' } };
const gmail = require('../gmail-api');
const originalFetch = global.fetch;
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

test.afterEach(() => { global.fetch = originalFetch; });

test('lists Inbox and maps Gmail metadata into safe display fields', async () => {
  const urls = [];
  global.fetch = async (url, options) => {
    urls.push(String(url));
    if (String(url).includes('/messages?')) return json({ resultSizeEstimate: 1, messages: [{ id: 'm1' }] });
    return json({ id: 'm1', threadId: 't1', snippet: 'Preview', labelIds: ['INBOX', 'UNREAD'], payload: { headers: [
      { name: 'From', value: 'sender@example.com' }, { name: 'To', value: 'me@example.com' },
      { name: 'Subject', value: 'Hello' }, { name: 'Date', value: 'Mon, 15 Dec 2025 12:00:00 +0000' }
    ] } });
  };
  const result = await gmail.list(25);
  assert.equal(result.messages.length, 1);
  assert.equal(result.messages[0].from, 'sender@example.com');
  assert.equal(result.messages[0].subject, 'Hello');
  assert.equal(result.messages[0].unread, true);
  assert.match(urls[0], /labelIds=INBOX/);
});

test('reads UTF-8 plain-text message bodies', async () => {
  global.fetch = async () => json({ id: 'm2', threadId: 't2', snippet: 'snippet', payload: {
    mimeType: 'text/plain', headers: [{ name: 'Subject', value: 'Привет' }],
    body: { data: Buffer.from('Текст письма').toString('base64url') }
  } });
  const result = await gmail.get('m2');
  assert.equal(result.subject, 'Привет');
  assert.equal(result.body, 'Текст письма');
});

test('sends a Gmail API message with UTF-8 encoded subject', async () => {
  let requestBody;
  global.fetch = async (_url, options) => { requestBody = JSON.parse(options.body); return json({ id: 'sent-1' }); };
  const result = await gmail.send({ to: 'recipient@example.com', subject: 'Привет', body: 'Тестовое письмо' });
  assert.equal(result.ok, true);
  const raw = Buffer.from(requestBody.raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  assert.match(raw, /Subject: =\?UTF-8\?B\?/);
  assert.match(raw, /Тестовое письмо/);
});
