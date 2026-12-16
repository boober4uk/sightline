const test = require('node:test');
const assert = require('node:assert/strict');
const { loopbackRedirectUri } = require('../oauth-redirect');

test('Google Desktop OAuth uses the IPv4 loopback origin without an extra path', () => {
  assert.equal(loopbackRedirectUri(49152), 'http://127.0.0.1:49152');
});

test('Google Desktop OAuth rejects invalid loopback ports', () => {
  for (const port of [0, -1, 65536, 1.5, 'abc', null]) {
    assert.throws(() => loopbackRedirectUri(port), TypeError);
  }
});
