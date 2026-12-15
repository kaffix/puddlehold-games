// HTTP static server + WebSocket game server. Also used by the Electron shell.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream';
import { WebSocketServer } from 'ws';
import { RoomManager } from './rooms.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MOUNTS = [
  ['/shared/', path.join(ROOT, 'shared')],
  ['/', path.join(ROOT, 'client')],
];
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8',
};
// Open game connections per address; more is a script, not a family on one router.
export const MAX_CONN_PER_IP = 8;
const MAX_MSGS_PER_SEC = 60;
const MAX_ROOMS = 64;
const JOIN_TIMEOUT_MS = 15000;
const HEARTBEAT_MS = 15000;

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

export function createServer({ port = 8080, host = '0.0.0.0', log = console.log, heartbeatMs = HEARTBEAT_MS } = {}) {
  const rooms = new RoomManager();

  const server = http.createServer((req, res) => {
    if (req.url === '/api/rooms') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(rooms.list()));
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

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
  // A simulation error closes only the affected room.
  const crashRoom = (room) => {
    log(`[room ${room.code}] simulation error, room closed`);
    for (const ws of room.clients.values()) {
      try { ws.send(JSON.stringify({ t: 'error', key: 'err.crash' })); ws.close(); } catch { /* ignore */ }
    }
    room.dispose();
    rooms.rooms.delete(room.code);
  };
  let nextPid = 1;

  // Heartbeat: a client that misses a pong is half-open (sleeping laptop, dropped Wi-Fi), so its
  // hero would linger in the room forever. Terminate it; the normal close path then cleans up.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) { ws.terminate(); continue; }
      ws.isAlive = false;
      try { ws.ping(); } catch { ws.terminate(); }
    }
  }, heartbeatMs);
  wss.on('close', () => clearInterval(heartbeat));

  const perIp = new Map();
  wss.on('connection', (ws, req) => {
    const ip = req?.socket?.remoteAddress || '?';
    const open = (perIp.get(ip) || 0) + 1;
    if (open > MAX_CONN_PER_IP) { ws.close(1008, 'too many connections'); return; }
    perIp.set(ip, open);
    ws.on('close', () => { const n = (perIp.get(ip) || 1) - 1; if (n > 0) perIp.set(ip, n); else perIp.delete(ip); });
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    const pid = `p${nextPid++}`;
    let room = null;
    let budget = MAX_MSGS_PER_SEC;
    const refill = setInterval(() => { budget = MAX_MSGS_PER_SEC; }, 1000);
    // Oversized frames raise 'error'; without a handler that would crash the process.
    ws.on('error', () => ws.terminate());
    const joinTimeout = setTimeout(() => { if (!room) ws.close(); }, JOIN_TIMEOUT_MS);

    ws.on('message', (data) => {
      if (--budget < 0) return;
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'join') {
        if (room) return;
        const code = RoomManager.normalize(msg.room);
        if (!code) { ws.send(JSON.stringify({ t: 'error', key: 'err.room' })); return; }
        if (!rooms.rooms.has(code) && rooms.rooms.size >= MAX_ROOMS) { ws.send(JSON.stringify({ t: 'error', key: 'err.roomFull' })); return; }
        const r = rooms.get(code, { difficulty: String(msg.difficulty), mutators: Array.isArray(msg.mutators) ? msg.mutators.slice(0, 8).filter((k) => typeof k === 'string') : [], onCrash: (rm) => crashRoom(rm) });
        if (r.full) { ws.send(JSON.stringify({ t: 'error', key: 'err.roomFull' })); return; }
        const p = r.join(pid, ws, String(msg.name ?? ''), String(msg.hero ?? ''), String(msg.key ?? ''));
        if (!p) { ws.send(JSON.stringify({ t: 'error', key: 'err.roomFull' })); return; }
        room = r;
        ws.send(JSON.stringify({ t: 'welcome', pid, room: code, slot: p.slot, difficulty: r.game.diffKey }));
        log(`[room ${code}] ${p.name} joined as ${p.type} (${r.game.players.size} players)`);
        return;
      }
      // A bad message must not take the whole server down.
      try {
        if (room) room.game.handle(pid, msg);
      } catch (e) {
        log(`[room ${room?.code}] bad message from ${pid}: ${e?.message || e}`);
      }
    });

    ws.on('close', () => {
      clearInterval(refill);
      clearTimeout(joinTimeout);
      if (!room) return;
      room.leave(pid);
      log(`[room ${room.code}] ${pid} left`);
      rooms.release(room.code);
    });
  });

  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const addr = server.address();
      resolve({ server, wss, rooms, port: addr.port, close: () => new Promise((r) => { clearInterval(heartbeat); wss.close(); server.close(r); for (const room of rooms.rooms.values()) room.dispose(); }) });
    });
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.on('uncaughtException', (e) => console.error('uncaught', e));
  process.on('unhandledRejection', (e) => console.error('unhandled', e));
  const port = Number(process.env.PORT) || 8080;
  createServer({ port }).then(({ port: p }) => {
    console.log(`Puddlehold: Siege Happens server running: http://localhost:${p}`);
  });
}
