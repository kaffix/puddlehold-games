// HTTP static server + authoritative RTS WebSocket server (/rts-ws). Also used by the Electron shell.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream';
import { createRtsServer } from './rooms.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MOUNTS = [
  ['/shared/', path.join(ROOT, 'shared')],
  ['/', path.join(ROOT, 'client')],
];
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf',
};

export function resolveStatic(urlPath) {
  let p;
  try {
    p = decodeURIComponent(urlPath.split('?')[0]);
  } catch {
    return null;
  }
  if (p.includes('\0')) return null;
  for (const [prefix, dir] of MOUNTS) {
    if (!p.startsWith(prefix)) continue;
    let rel = p.slice(prefix.length) || 'index.html';
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.resolve(dir, rel);
    // Reject traversal outside the mount.
    if (file !== dir && !file.startsWith(dir + path.sep)) return null;
    return file;
  }
  return null;
}

export function createServer({ port = 8080, host = '0.0.0.0', log = console.log } = {}) {
  const rts = createRtsServer({ log });
  const server = http.createServer((req, res) => {
    if (req.url === '/api/rts-rooms') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(rts.list()));
      return;
    }
    const file = resolveStatic(req.url || '/');
    if (!file) { res.writeHead(400); res.end('bad path'); return; }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, {
        'content-type': MIME[path.extname(file)] || 'application/octet-stream',
        'cache-control': 'no-cache',
      });
      pipeline(fs.createReadStream(file), res, () => {});
    });
  });

  server.on('upgrade', (req, socket, head) => {
    if ((req.url || '').split('?')[0] !== '/rts-ws') { socket.destroy(); return; }
    rts.wss.handleUpgrade(req, socket, head, (ws) => rts.wss.emit('connection', ws, req));
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const addr = server.address();
      log(`Puddlehold: Lords of the Puddle on http://localhost:${addr.port}/`);
      resolve({ server, port: addr.port, close: () => new Promise((r) => { rts.close(); server.close(r); }) });
    });
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.on('uncaughtException', (e) => console.error('uncaught', e));
  process.on('unhandledRejection', (e) => console.error('unhandled', e));
  createServer({ port: Number(process.env.PORT) || 8080 });
}
