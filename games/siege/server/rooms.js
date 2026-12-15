// Room management: one Game per room, fixed-rate simulation, snapshots at a lower rate.
import { Game, MAX_PLAYERS } from '../shared/game.js';

const SNAP_HZ = 15;
const ROOM_CODE = /^[a-z0-9-]{1,24}$/;

export class Room {
  constructor(code, opts = {}) {
    this.code = code;
    this.game = new Game({ seed: (Math.random() * 2 ** 31) | 0, difficulty: opts.difficulty, mutators: opts.mutators });
    this.onCrash = opts.onCrash || (() => {});
    this.clients = new Map(); // pid -> ws
    this.last = performance.now();
    this.snapAcc = 0;
    this.pendingEvents = [];
    this.timer = setInterval(() => this.tick(), 1000 / 60);
  }

  tick() {
    try {
      this.step();
    } catch (e) {
      console.error(`[room ${this.code}]`, e);
      this.onCrash(this);
    }
  }

  step() {
    const now = performance.now();
    const elapsed = (now - this.last) / 1000;
    this.last = now;
    this.game.advance(elapsed);
    this.pendingEvents.push(...this.game.drainEvents());
    this.snapAcc += elapsed;
    if (this.snapAcc >= 1 / SNAP_HZ) {
      this.snapAcc = 0;
      this.broadcast();
    }
  }

  broadcast() {
    const ev = this.pendingEvents;
    this.pendingEvents = [];
    for (const [pid, ws] of this.clients) {
      // Skip clients that cannot keep up instead of buffering without bound.
      if (ws.readyState !== 1 || ws.bufferedAmount > 1 << 20) continue;
      const snap = this.game.snapshot(pid);
      snap.ev = ev.filter((e) => e.pid === undefined || e.pid === pid);
      ws.send(JSON.stringify(snap));
    }
  }

  join(pid, ws, name, hero, key) {
    const p = this.game.addPlayer(pid, name, hero, key);
    if (!p) return null;
    this.clients.set(pid, ws);
    return p;
  }

  leave(pid) {
    this.clients.delete(pid);
    this.game.removePlayer(pid);
  }

  get empty() {
    return this.clients.size === 0;
  }

  get full() {
    return this.game.players.size >= MAX_PLAYERS;
  }

  dispose() {
    clearInterval(this.timer);
  }
}

export class RoomManager {
  constructor() {
    this.rooms = new Map();
  }

  static normalize(code) {
    const c = String(code || 'mumpitz').toLowerCase().trim();
    return ROOM_CODE.test(c) ? c : null;
  }

  get(code, opts) {
    let r = this.rooms.get(code);
    // A finished game is replaced by a fresh one for the next joiner.
    if (r && r.game.result && r.empty) {
      r.dispose();
      this.rooms.delete(code);
      r = null;
    }
    if (!r) {
      r = new Room(code, opts);
      this.rooms.set(code, r);
    }
    return r;
  }

  release(code) {
    const r = this.rooms.get(code);
    if (r && r.empty) {
      r.dispose();
      this.rooms.delete(code);
    }
  }

  list() {
    return [...this.rooms.values()].map((r) => ({
      code: r.code, players: r.game.players.size, wave: r.game.wave, difficulty: r.game.diffKey, over: !!r.game.result,
    }));
  }
}
