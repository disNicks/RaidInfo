import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';

const port = Number(process.env.PORT || 4317);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('PORT must be an integer from 1 to 65535.');
  process.exit(1);
}

const origin = `http://127.0.0.1:${port}`;
const files = new URL('../public/', import.meta.url);
const rootFiles = new Set(['index.html', 'app.mjs', 'core.mjs', 'style.css', 'icon.svg']);
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const server = createServer(async (request, response) => {
  if (request.headers.host !== `127.0.0.1:${port}`) {
    response.writeHead(400).end();
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  const pathname = request.url.split('?', 1)[0];
  const file = pathname === '/' ? 'index.html' : pathname.slice(1);
  const dataFile = /^data\/(manifest|pvp|pve|season)\.json$/.test(file);
  const mapFile = /^maps\/[a-z0-9-]+\.svg$/.test(file);
  if (!pathname.startsWith('/') || !(rootFiles.has(file) || dataFile || mapFile)) {
    response.writeHead(404).end();
    return;
  }

  let body;
  try {
    body = await readFile(new URL(file, files));
  } catch (error) {
    response.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
    return;
  }

  response.writeHead(200, {
    'Content-Type': contentTypes[extname(file)],
    'Content-Length': body.length,
    'Cache-Control': 'no-cache',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(request.method === 'HEAD' ? undefined : body);
});

server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${port} is already in use. Is RaidInfo already running at ${origin}?` : error.message);
  process.exitCode = 1;
});

server.listen(port, '127.0.0.1', () => {
  console.log(`RaidInfo is ready at ${origin}\nPress Ctrl+C to stop.`);
  if (process.platform === 'win32' && !process.argv.includes('--no-open')) {
    const browser = spawn('cmd.exe', ['/d', '/c', 'start', '', origin], { stdio: 'ignore', windowsHide: true });
    browser.on('error', () => console.log(`Open ${origin} in your browser.`));
    browser.unref();
  }
});
