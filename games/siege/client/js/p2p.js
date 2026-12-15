// Browser-to-browser multiplayer for static hosting (GitHub Pages has no game server).
// The first player in a room becomes the host and runs the authoritative simulation in
// their browser; guests connect over WebRTC. The PeerJS broker only brokers the
// handshake, game traffic flows directly between the browsers.
import { Game, MAX_PLAYERS } from '../shared/game.js';
import { cleanFromHost } from './hostclean.js';

// Versioned so an older cached client never joins a newer host's room.
const PREFIX = 'feudal-siege-v3-';
// Build id the deploy writes into the page (scripts/stamp-modules.mjs, QUE-22): host and guest
// must run the same rules. Empty in a local run, then nothing is compared.
const buildId = () => (typeof document !== 'undefined' && document.querySelector?.('meta[name="ph-build"]')?.content) || '';

// The host runs the game for everyone. Browsers slow timers in a hidden tab down to once a
// second (or less), which freezes the game for all guests while the host looks at another tab
// or window. Timer messages from a worker keep their rate, so the host ticks from one.
function startTicker(fn, ms) {
  try {
    const src = `setInterval(() => postMessage(0), ${ms});`;
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const w = new Worker(url);
    URL.revokeObjectURL(url);
    w.onmessage = fn;
    return { stop: () => w.terminate() };
  } catch {
    const id = setInterval(fn, ms);
    return { stop: () => clearInterval(id) };
  }
}
const SNAP_HZ = 15;
const HOST_SNAP_HZ = 30;
const MAX_MSGS_PER_SEC = 60;
const CONNECT_TIMEOUT_MS = 12000;
const ROOM_CODE = /^[a-z0-9-]{1,24}$/;
// WebRTC notices a vanished peer only after a long ICE timeout, so both sides
// watch for silence: guests ping, the host streams snapshots.
const PING_MS = 2000;
const SILENCE_MS = 8000;
// Guests show "connection interrupted" after this long without data from the host.
const STALL_MS = 3000;
// Guest messages are a few dozen bytes; anything bigger is junk or an attack.
export const MAX_MSG_BYTES = 4096;
// Events kept per guest while its channel is backed up (oldest dropped first).
const MAX_PENDING_EVENTS = 600;

let loading = null;
function loadPeerJs() {
  if (window.Peer) return Promise.resolve();
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/peerjs.min.js', import.meta.url).href;
    s.onload = resolve;
    s.onerror = () => { loading = null; reject(new Error('err.connect')); };
    document.head.appendChild(s);
  });
  return loading;
}

// ?peerhost=localhost&peerport=9000 points at a self-hosted broker (used by tests).
function peerOptions() {
  const q = new URLSearchParams(location.search);
  const host = q.get('peerhost');
  if (!host) return { debug: 0 };
  return {
    debug: 0,
    host,
    port: Number(q.get('peerport')) || 9000,
    path: q.get('peerpath') || '/',
    secure: q.get('peersecure') === '1',
    config: { iceServers: [] },
  };
}

// True when a guest message is larger than any real command (checked after PeerJS parsed it).
export function tooBig(msg) {
  try {
    return JSON.stringify(msg).length > MAX_MSG_BYTES;
  } catch {
    return true;
  }
}

export function normalizeRoom(code) {
  const c = String(code || '').toLowerCase().trim();
  return ROOM_CODE.test(c) ? c : null;
}

function openPeer(id) {
  return new Promise((resolve, reject) => {
    const Peer = window.Peer;
    const peer = id ? new Peer(id, peerOptions()) : new Peer(peerOptions());
    const fail = (err) => { peer.destroy(); reject(err); };
    const timer = setTimeout(() => fail(new Error('err.connect')), CONNECT_TIMEOUT_MS);
    peer.once('open', () => { clearTimeout(timer); peer.off('error'); resolve(peer); });
    peer.once('error', (e) => {
      clearTimeout(timer);
      fail(e.type === 'unavailable-id' ? new Error('taken') : new Error('err.connect'));
    });
  });
}

// as: 'host' opens a new game under the given room id, 'guest' joins one; without it the old
// rule applies (join when someone hosts, else host). A taken id is reported as 'taken'.
export async function joinP2P(opts) {
  const room = normalizeRoom(opts.room);
  if (!room) throw new Error('err.room');
  await loadPeerJs();
  if (opts.as === 'host') {
    const host = new P2PHost();
    return { conn: host, welcome: await host.start({ ...opts, room }) };
  }
  if (opts.as === 'guest') {
    const guest = new P2PGuest();
    try {
      return { conn: guest, welcome: await guest.start({ ...opts, room }) };
    } catch (e) {
      throw e.message === 'nohost' ? new Error('err.gameGone') : e;
    }
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    const guest = new P2PGuest();
    try {
      const welcome = await guest.start({ ...opts, room });
      return { conn: guest, welcome };
    } catch (e) {
      if (e.message !== 'nohost') throw e;
    }
    const host = new P2PHost();
    try {
      const welcome = await host.start({ ...opts, room });
      return { conn: host, welcome };
    } catch (e) {
      // Someone else became host in the meantime: join them instead.
      if (e.message !== 'taken') throw e;
    }
  }
  throw new Error('err.connect');
}

export class P2PGuest {
  constructor() {
    this.onSnapshot = () => {};
    this.onClose = () => {};
    this.onError = () => {};
    this.onTitle = () => {};
    this.onStall = () => {};
    this.pid = null;
    this.local = false;
    this.peer = null;
    this.conn = null;
    this.closed = false;
  }

  async start({ room, name, hero, difficulty, key, pw }) {
    const build = buildId();
    const peer = await openPeer(null);
    this.peer = peer;
    return new Promise((resolve, reject) => {
      let welcomed = false;
      const fail = (err) => {
        if (welcomed) return;
        clearTimeout(timer);
        peer.destroy();
        reject(err);
      };
      const timer = setTimeout(() => fail(new Error('err.connect')), CONNECT_TIMEOUT_MS);
      // A missing host is reported on the peer, not on the connection.
      peer.on('error', (e) => fail(new Error(e.type === 'peer-unavailable' ? 'nohost' : 'err.connect')));
      const conn = peer.connect(PREFIX + room, { reliable: true, serialization: 'json' });
      this.conn = conn;
      conn.on('open', () => conn.send({ t: 'join', name, hero, difficulty, key, pw: String(pw ?? '').slice(0, 24), build }));
      conn.on('data', (raw) => {
        if (!raw || typeof raw !== 'object') return;
        const msg = cleanFromHost(raw);
        this.lastMsg = performance.now();
        if (this.stalled) { this.stalled = false; this.onStall(false); }
        if (msg.t === 'welcome') {
          welcomed = true;
          clearTimeout(timer);
          this.pid = msg.pid;
          let lastPing = 0;
          this.watch = setInterval(() => {
            const now = performance.now();
            if (now - lastPing >= PING_MS) { lastPing = now; this.send({ t: 'ping' }); }
            const quiet = now - this.lastMsg;
            if (quiet > SILENCE_MS) conn.emit('close');
            else if (quiet > STALL_MS && !this.stalled) { this.stalled = true; this.onStall(true); }
          }, 500);
          resolve(msg);
        } else if (msg.t === 'error') {
          if (welcomed) this.onError(msg.key);
          else fail(new Error(msg.key));
          this.stop();
          if (welcomed) this.onClose();
        } else if (msg.t === 's') {
          this.onSnapshot(msg);
        } else if (msg.t === 'title' && welcomed) {
          this.onTitle(msg.title);
        }
      });
      conn.on('close', () => {
        if (!welcomed) { fail(new Error('err.connect')); return; }
        if (this.closed) return;
        this.closed = true;
        this.onError('err.hostLeft');
        this.onClose();
      });
      conn.on('error', () => conn.close());
    });
  }

  send(msg) {
    if (this.conn && this.conn.open) this.conn.send(msg);
  }

  setPaused() {
    return false;
  }

  stop() {
    this.closed = true;
    clearInterval(this.watch);
    if (this.peer) this.peer.destroy();
  }
}

export class P2PHost {
  constructor() {
    this.onSnapshot = () => {};
    this.onClose = () => {};
    this.onError = () => {};
    this.pid = 'host';
    this.local = false;
    this.clients = new Map(); // pid -> DataConnection
    this.pending = new Map(); // pid -> events not yet sent to that guest
    this.nextPid = 1;
  }

  // The player a join key belongs to when the same browser tab is already seated (a reload).
  ghostOf(key) {
    const dot = key.indexOf('.');
    const browser = (dot >= 0 ? key.slice(0, dot) : key).slice(0, 64);
    const tab = dot >= 0 ? key.slice(dot + 1, 64) : '';
    if (!browser) return null;
    for (const p of this.game.players.values()) if (p.pid !== this.pid && p.key === browser && p.tab === tab) return p;
    return null;
  }

  async start({ room, name, hero, difficulty, mutators, key, pw, title, max }) {
    // Seats the host chose in the lobby (2..8); the list shows them and the door closes there.
    this.max = Number.isInteger(max) && max >= 2 && max <= MAX_PLAYERS ? max : MAX_PLAYERS;
    this.build = buildId();
    this.peer = await openPeer(PREFIX + room);
    this.room = room;
    // The password only keeps the game off-limits to people who do not know it; the host checks it.
    this.pw = String(pw ?? '').slice(0, 24);
    this.title = String(title ?? '');
    this.game = new Game({ seed: (Math.random() * 2 ** 31) | 0, difficulty, mutators });
    this.game.addPlayer(this.pid, name, hero, key);
    this.peer.on('connection', (c) => this.accept(c));
    // Losing the broker keeps running games alive; reconnect so new guests can still join.
    this.peer.on('disconnected', () => { if (!this.peer.destroyed) this.peer.reconnect(); });
    this.peer.on('error', () => {});
    this.last = performance.now();
    this.hostAcc = 0;
    this.guestAcc = 0;
    this.hostEvents = [];
    this.guestEvents = [];
    this.timer = startTicker(() => this.tick(), 1000 / 60);
    // Closing the tab tells guests right away instead of after the silence timeout.
    this.onUnload = () => this.peer.destroy();
    window.addEventListener('pagehide', this.onUnload);
    return { pid: this.pid, room, title: this.title, slot: 0, difficulty: this.game.diffKey, host: true };
  }

  accept(c) {
    let pid = null;
    let budget = MAX_MSGS_PER_SEC;
    let lastMsg = performance.now();
    const refill = setInterval(() => {
      budget = MAX_MSGS_PER_SEC;
      if (performance.now() - lastMsg > SILENCE_MS) c.close();
    }, 1000);
    const reject = (key) => { c.send({ t: 'error', key }); setTimeout(() => c.close(), 500); };
    c.on('data', (msg) => {
      lastMsg = performance.now();
      if (--budget < 0 || !msg || typeof msg !== 'object' || msg.t === 'ping') return;
      if (tooBig(msg)) return;
      if (msg.t === 'join') {
        if (pid) return;
        if (this.build && msg.build && String(msg.build) !== this.build) { reject('err.version'); return; }
        if (this.pw && String(msg.pw ?? '') !== this.pw) { reject('err.password'); return; }
        // A finished game takes nobody new: they would only see the end screen.
        if (this.game.result) { reject('err.gameOver'); return; }
        // The same tab coming back (reload) takes over its old seat before the room counts as
        // full; its old connection is closed and its hero parked for the new one.
        const ghost = this.ghostOf(String(msg.key ?? ''));
        if (ghost) {
          const old = this.clients.get(ghost.pid);
          this.clients.delete(ghost.pid);
          this.pending.delete(ghost.pid);
          old?.close();
        } else if (this.game.players.size >= this.max) { reject('err.roomFull'); return; }
        const id = `p${this.nextPid++}`;
        const p = this.game.addPlayer(id, String(msg.name ?? ''), String(msg.hero ?? ''), String(msg.key ?? ''));
        if (!p) { reject('err.roomFull'); return; }
        pid = id;
        this.clients.set(pid, c);
        this.pending.set(pid, []);
        c.send({ t: 'welcome', pid, room: this.room, title: this.title, slot: p.slot, difficulty: this.game.diffKey });
        return;
      }
      if (pid) this.game.handle(pid, msg);
    });
    c.on('close', () => {
      clearInterval(refill);
      if (!pid) return;
      // A seat taken over by a reload is already gone from the list: leave the new one alone.
      if (this.clients.get(pid) === c) {
        this.clients.delete(pid);
        this.pending.delete(pid);
      }
      this.game.removePlayer(pid);
      pid = null;
    });
    c.on('error', () => c.close());
  }

  tick() {
    try {
      this.step();
    } catch (e) {
      console.error('[p2p host]', e);
      for (const c of this.clients.values()) c.send({ t: 'error', key: 'err.crash' });
      this.onError('err.crash');
      this.stop();
      this.onClose();
    }
  }

  step() {
    const now = performance.now();
    const elapsed = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    this.game.advance(elapsed);
    const ev = this.game.drainEvents();
    this.hostEvents.push(...ev);
    this.guestEvents.push(...ev);
    this.hostAcc += elapsed;
    this.guestAcc += elapsed;
    if (this.hostAcc >= 1 / HOST_SNAP_HZ) {
      this.hostAcc = 0;
      const snap = this.game.snapshot(this.pid);
      snap.ev = this.hostEvents.filter((e) => e.pid === undefined || e.pid === this.pid);
      this.hostEvents = [];
      this.onSnapshot(snap);
    }
    if (this.guestAcc >= 1 / SNAP_HZ) {
      this.guestAcc = 0;
      const ev2 = this.guestEvents;
      this.guestEvents = [];
      for (const [pid, c] of this.clients) {
        // Each guest keeps its own queue, so a guest that is backed up gets the events later
        // instead of losing them; the queue is capped so it cannot grow without bound.
        const q = this.pending.get(pid) || [];
        for (const e of ev2) if (e.pid === undefined || e.pid === pid) q.push(e);
        if (q.length > MAX_PENDING_EVENTS) q.splice(0, q.length - MAX_PENDING_EVENTS);
        this.pending.set(pid, q);
        if (!c.open || (c.dataChannel && c.dataChannel.bufferedAmount > 1 << 20)) continue;
        const snap = this.game.snapshot(pid);
        snap.ev = q;
        this.pending.set(pid, []);
        c.send(snap);
      }
    }
  }

  send(msg) {
    this.game.handle(this.pid, msg);
  }

  // A new game name (the list refused the old one) reaches the guests' top bar.
  setTitle(title) {
    this.title = String(title ?? '');
    for (const c of this.clients.values()) if (c.open) c.send({ t: 'title', title: this.title });
  }

  setPaused() {
    return false;
  }

  stop() {
    this.timer?.stop();
    window.removeEventListener('pagehide', this.onUnload);
    if (this.peer && !this.peer.destroyed) this.peer.destroy();
  }
}
