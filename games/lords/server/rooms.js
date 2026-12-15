// RTS rooms on the Node server: lobby until the host starts, then a fixed-rate simulation with
// per-player snapshots (fog of war is applied on the server, so clients never get hidden units).
import { randomBytes } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { Game, MAX_PLAYERS } from '../shared/game.js';

const SNAP_HZ = 10;
const LOBBY_HZ = 2;
const ROOM_CODE = /^[a-z0-9-]{1,24}$/;
const MAX_ROOMS = 64;
const MAX_MSGS_PER_SEC = 40;
const JOIN_TIMEOUT_MS = 15000;

export class RtsRoom {
  constructor(code, onCrash) {
    this.code = code;
    this.game = new Game({ seed: (Math.random() * 2 ** 31) | 0 });
    this.clients = new Map();
    this.onCrash = onCrash;
    this.last = performance.now();
    this.snapAcc = 0;
    this.events = [];
    this.timer = setInterval(() => {
      try { this.step(); } catch (e) { console.error(`[rts ${code}]`, e); this.onCrash(this); }
    }, 1000 / 40);
  }

  step() {
    const now = performance.now();
    const dt = (now - this.last) / 1000;
    this.last = now;
    this.game.advance(dt);
    this.events.push(...this.game.drainEvents());
    this.snapAcc += dt;
    // The start countdown goes out at game rate so every chat shows the same number.
    const hz = this.game.phase === 'lobby' && !this.game.starting ? LOBBY_HZ : SNAP_HZ;
    if (this.snapAcc >= 1 / hz) {
      this.snapAcc = 0;
      const ev = this.events;
      this.events = [];
      for (const [pid, ws] of this.clients) {
        if (ws.readyState !== 1 || ws.bufferedAmount > 1 << 20) continue;
        const snap = this.game.snapshot(pid);
        if (snap.t === 's') snap.ev = this.game.eventsFor(pid, ev);
        ws.send(JSON.stringify(snap));
      }
    }
  }

  get full() {
    return this.game.phase !== 'lobby' || this.game.starting > 0 || this.game.players.size >= MAX_PLAYERS;
  }

  dispose() {
    clearInterval(this.timer);
  }
}

export function normalizeRoom(code) {
  const c = String(code || '').toLowerCase().trim();
  return ROOM_CODE.test(c) ? c : null;
}

// WebSocket endpoint for the RTS; the caller routes HTTP upgrades on its path here.
export function createRtsServer({ log = console.log } = {}) {
  const rooms = new Map();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8192 });
  let nextPid = 1;
  const crash = (room) => {
    for (const ws of room.clients.values()) { try { ws.send(JSON.stringify({ t: 'error', key: 'err.crash' })); ws.close(); } catch { /* ignore */ } }
    room.dispose();
    rooms.delete(room.code);
  };

  wss.on('connection', (ws) => {
    let pid = `p${nextPid++}`;
    let room = null;
    let budget = MAX_MSGS_PER_SEC;
    const refill = setInterval(() => { budget = MAX_MSGS_PER_SEC; }, 1000);
    const joinTimeout = setTimeout(() => { if (!room) ws.close(); }, JOIN_TIMEOUT_MS);
    ws.on('error', () => ws.terminate());
    ws.on('message', (data) => {
      if (--budget < 0) return;
      let msg;
      try { msg = JSON.parse(data.toString()); } catch { return; }
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'join') {
        if (room) return;
        const code = normalizeRoom(msg.room);
        if (!code) { ws.send(JSON.stringify({ t: 'error', key: 'err.room' })); return; }
        let r = rooms.get(code);
        if (!r) {
          if (rooms.size >= MAX_ROOMS) { ws.send(JSON.stringify({ t: 'error', key: 'err.roomFull' })); return; }
          r = new RtsRoom(code, crash);
          rooms.set(code, r);
        }
        let p = null;
        if (r.full) {
          // A running battle only takes back players who dropped (Game.rejoin).
          p = r.game.phase === 'play' ? r.game.rejoin(msg.rejoin) : null;
          if (!p) { ws.send(JSON.stringify({ t: 'error', key: r.game.phase === 'lobby' && !r.game.starting ? 'err.roomFull' : 'err.running' })); return; }
          pid = p.pid;
        } else {
          p = r.game.addPlayer(pid, String(msg.name ?? ''), { fac: msg.fac });
          if (!p) { ws.send(JSON.stringify({ t: 'error', key: 'err.roomFull' })); return; }
          p.token = randomBytes(16).toString('hex');
        }
        room = r;
        r.clients.set(pid, ws);
        ws.send(JSON.stringify({ t: 'welcome', pid, room: code, token: p.token }));
        log(`[rts ${code}] ${p.name} joined (${r.game.players.size})`);
        return;
      }
      if (room) room.game.handle(pid, msg);
    });
    ws.on('close', () => {
      clearInterval(refill);
      clearTimeout(joinTimeout);
      if (!room) return;
      room.clients.delete(pid);
      room.game.removePlayer(pid);
      if (room.clients.size === 0) {
        room.dispose();
        rooms.delete(room.code);
      }
    });
  });

  return {
    wss,
    rooms,
    list: () => [...rooms.values()].map((r) => ({ code: r.code, players: r.game.players.size, phase: r.game.phase, host: r.game.players.get(r.game.hostPid)?.name || null })),
    close: () => { wss.close(); for (const r of rooms.values()) r.dispose(); },
  };
}
