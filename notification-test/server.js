const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const routes = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/sw.js', ['sw.js', 'text/javascript; charset=utf-8']]
]);

function createServer() {
  return http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }

    const route = routes.get(new URL(req.url, 'http://127.0.0.1').pathname);
    if (!route) {
      res.writeHead(404).end('Not found');
      return;
    }

    const [file, type] = route;
    fs.readFile(path.join(__dirname, file), (err, body) => {
      if (err) {
        console.error('[notification-test] Failed to read static file:', err.message);
        res.writeHead(500).end('Unable to load test page');
        return;
      }

      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': body.length,
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'"
      });
      if (req.method === 'HEAD') res.end();
      else res.end(body);
    });
  });
}

if (require.main === module) {
  const server = createServer();
  server.on('error', err => {
    console.error('[notification-test] Server failed:', err.message);
    process.exitCode = 1;
  });
  server.listen(4173, '127.0.0.1', () => {
    console.log('Sightline notification test: http://127.0.0.1:4173');
  });
}

module.exports = { createServer };
