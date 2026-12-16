function loopbackRedirectUri(port) {
  const value = Number(port);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new TypeError('OAuth loopback port must be an integer from 1 to 65535.');
  }
  return `http://127.0.0.1:${value}`;
}

module.exports = { loopbackRedirectUri };
