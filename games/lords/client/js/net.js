// Transports with one interface: onMsg(msg) receives lobby ('L') and game ('s') snapshots.
// Local: simulation in this tab. Online: Node server (/rts-ws). P2P: the first browser in a
// game hosts the simulation, the others connect over WebRTC (PeerJS broker for the handshake).
import { Game } from '../shared/game.js';
import { randomRoomId, cleanRoomName } from './lobbynames.js';

const LOBBY_HZ = 3;
const LOCAL_HZ = 20;
const GUEST_HZ = 10;

class Base {
  constructor() {
    this.onMsg = () => {};
    this.onError = () => {};
    this.onClose = () => {};
    this.pid = null;
  }
}

// Runs a Game and feeds snapshots to local and remote recipients. Used by Local and P2PHost.
export class HostLoop {
  constructor(game, ticker) {
    this.game = game;
    this.last = performance.now();
    this.acc = new Map();
    this.events = new Map();
    this.recipients = new Map(); // pid -> {send, hz, ready}
    this.ticker = ticker(() => this.tick());
  }

  // `ready()` says whether the link can take a snapshot now. It is asked before the snapshot is
  // built: building one advances one-time state (map init, felled trees, ruins, loot, events), so
  // a snapshot that is built and then dropped would lose that state for the guest for good.
  add(pid, send, hz, ready = () => true) {
    this.recipients.set(pid, { send, hz, ready });
    this.acc.set(pid, 1);
    this.events.set(pid, []);
  }

  remove(pid) {
    this.recipients.delete(pid);
  }

  tick() {
    const now = performance.now();
    const dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    const g = this.game;
    g.advance(dt);
    const ev = g.drainEvents();
    for (const [pid, r] of this.recipients) {
      if (ev.length) this.events.get(pid).push(...ev);
      // The start countdown goes out at game rate so every chat shows the same number.
      const hz = g.phase === 'lobby' && !g.starting ? LOBBY_HZ : r.hz;
      const a = this.acc.get(pid) + dt;
      if (a < 1 / hz || !r.ready()) { this.acc.set(pid, a); continue; }
      this.acc.set(pid, 0);
      const snap = g.snapshot(pid);
      if (snap.t === 's') snap.ev = g.eventsFor(pid, this.events.get(pid));
      this.events.set(pid, []);
      r.send(snap);
    }
  }

  stop() {
    this.ticker.stop();
  }
}

// Hidden tabs throttle timers; worker timers keep their rate, so a host keeps ticking.
function workerTicker(fn) {
  try {
    const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 25);'], { type: 'text/javascript' }));
    const w = new Worker(url);
    URL.revokeObjectURL(url);
    w.onmessage = fn;
    return { stop: () => w.terminate() };
  } catch {
    const id = setInterval(fn, 25);
    return { stop: () => clearInterval(id) };
  }
}

export class LocalConnection extends Base {
  async start({ name, fac }) {
    this.pid = 'local';
    this.game = new Game({ seed: (Math.random() * 2 ** 31) | 0 });
    this.game.addPlayer(this.pid, name, { fac });
    this.loop = new HostLoop(this.game, (fn) => { const id = setInterval(fn, 25); return { stop: () => clearInterval(id) }; });
    this.loop.add(this.pid, (m) => this.onMsg(m), LOCAL_HZ);
    return { pid: this.pid, room: null, local: true };
  }

  send(msg) {
    if (!this.paused) this.game.handle(this.pid, msg);
  }

  // Single player can pause.
  setPaused(p) {
    this.paused = p;
    if (p) this.loop.ticker.stop();
    else { this.loop.last = performance.now(); this.loop.ticker = (() => { const id = setInterval(() => this.loop.tick(), 25); return { stop: () => clearInterval(id) }; })(); }
    return true;
  }

  stop() {
    this.loop?.stop();
  }
}

export class OnlineConnection extends Base {
  constructor(url) {
    super();
    this.url = url;
  }

  start({ room, name, fac, rejoin }) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      let welcomed = false;
      const timer = setTimeout(() => { if (!welcomed) { ws.close(); reject(new Error('err.connect')); } }, 8000);
      ws.onopen = () => ws.send(JSON.stringify({ t: 'join', room, name, fac, rejoin }));
      ws.onerror = () => { if (!welcomed) reject(new Error('err.connect')); };
      ws.onclose = () => { if (welcomed) { this.onError('err.closed'); this.onClose(); } else reject(new Error('err.connect')); };
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.t === 'welcome') { welcomed = true; clearTimeout(timer); this.pid = msg.pid; resolve(msg); }
        else if (msg.t === 'error') { if (welcomed) this.onError(msg.key); else reject(new Error(msg.key)); ws.onclose = null; ws.close(); }
        else this.onMsg(msg);
      };
    });
  }

  send(msg) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(msg));
  }

  setPaused() { return false; }

  stop() {
    if (this.ws) { this.ws.onclose = null; this.ws.close(); }
  }
}

// ---------- P2P ----------
const PREFIX = 'puddlehold-lords-v1-';
// Build id the deploy writes into the page (scripts/stamp-modules.mjs, QUE-22): host and guest must
// run the same rules and map. Empty in a local run, then nothing is compared.
const buildId = () => (typeof document !== 'undefined' && document.querySelector?.('meta[name="ph-build"]')?.content) || '';
const ROOM_CODE = /^[a-z0-9-]{1,24}$/;
const CONNECT_TIMEOUT_MS = 12000;
const PING_MS = 2000;
const SILENCE_MS = 9000;

// Game password: plain text shared among friends, kept only in the host's memory.
export const cleanPw = (s) => String(s ?? '').slice(0, 24);

let loading = null;
// Secret that lets a dropped player take their base back (Game.rejoin).
function newToken() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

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

function peerOptions() {
  const q = new URLSearchParams(location.search);
  const host = q.get('peerhost');
  if (!host) return { debug: 0 };
  return { debug: 0, host, port: Number(q.get('peerport')) || 9000, path: q.get('peerpath') || '/', secure: q.get('peersecure') === '1', config: { iceServers: [] } };
}

function openPeer(id) {
  return new Promise((resolve, reject) => {
    const peer = id ? new window.Peer(id, peerOptions()) : new window.Peer(peerOptions());
    const fail = (err) => { peer.destroy(); reject(err); };
    const timer = setTimeout(() => fail(new Error('err.connect')), CONNECT_TIMEOUT_MS);
    peer.once('open', () => { clearTimeout(timer); peer.off('error'); resolve(peer); });
    peer.once('error', (e) => { clearTimeout(timer); fail(e.type === 'unavailable-id' ? new Error('taken') : new Error('err.connect')); });
  });
}

// Joins an existing game as a guest. A game whose host is gone is not reopened.
export async function joinP2P(opts) {
  const room = String(opts.room || '').toLowerCase().trim();
  if (!ROOM_CODE.test(room)) throw new Error('err.room');
  await loadPeerJs();
  const guest = new P2PGuest();
  try {
    const welcome = await guest.start({ ...opts, room });
    return { conn: guest, welcome };
  } catch (e) {
    if (e.message !== 'nohost') throw e;
    throw new Error(opts.rejoin ? 'err.rejoin' : 'err.gone');
  }
}

// Opens a new game under a fresh hidden room id; this browser hosts it.
export async function hostP2P(opts) {
  await loadPeerJs();
  for (let attempt = 0; attempt < 3; attempt++) {
    const host = new P2PHost();
    try {
      const welcome = await host.start({ ...opts, room: randomRoomId() });
      return { conn: host, welcome };
    } catch (e) {
      if (e.message !== 'taken') throw e;
    }
  }
  throw new Error('err.connect');
}

export class P2PGuest extends Base {
  async start({ room, name, fac, rejoin, pw }) {
    const build = buildId();
    const peer = await openPeer(null);
    this.peer = peer;
    return new Promise((resolve, reject) => {
      let welcomed = false, failed = false;
      // Reject before destroy: destroy() closes the connection synchronously, and that close
      // would otherwise replace the host's reason (wrong password, full, running).
      const fail = (err) => { if (welcomed || failed) return; failed = true; clearTimeout(timer); reject(err); peer.destroy(); };
      const timer = setTimeout(() => fail(new Error('err.connect')), CONNECT_TIMEOUT_MS);
      peer.on('error', (e) => fail(new Error(e.type === 'peer-unavailable' ? 'nohost' : 'err.connect')));
      const conn = peer.connect(PREFIX + room, { reliable: true, serialization: 'json' });
      this.conn = conn;
      conn.on('open', () => conn.send({ t: 'join', name, fac, rejoin, pw: cleanPw(pw), build }));
      conn.on('data', (msg) => {
        if (!msg || typeof msg !== 'object') return;
        this.lastMsg = performance.now();
        if (msg.t === 'welcome') {
          welcomed = true;
          clearTimeout(timer);
          this.pid = msg.pid;
          this.watch = setInterval(() => {
            this.send({ t: 'ping' });
            if (performance.now() - this.lastMsg > SILENCE_MS) conn.emit('close');
          }, PING_MS);
          resolve({ ...msg, room, name: cleanRoomName(msg.name) || '' });
        } else if (msg.t === 'room') {
          this.onMsg({ t: 'room', name: cleanRoomName(msg.name) || '' });
        } else if (msg.t === 'error') {
          if (welcomed) { this.onError(msg.key); this.stop(); this.onClose(); } else fail(new Error(msg.key));
        } else this.onMsg(msg);
      });
      conn.on('close', () => {
        if (!welcomed) { fail(new Error('err.connect')); return; }
        if (this.closed) return;
        this.closed = true;
        clearInterval(this.watch);
        // A closed channel or 9 s of silence does not prove the host left (network blip): the
        // caller keeps its rejoin ticket and learns from the rejoin whether the battle still runs.
        this.onClose({ lost: true });
      });
      conn.on('error', () => conn.close());
    });
  }

  send(msg) {
    if (this.conn?.open) this.conn.send(msg);
  }

  setPaused() { return false; }

  stop() {
    this.closed = true;
    clearInterval(this.watch);
    this.peer?.destroy();
  }
}

export class P2PHost extends Base {
  async start({ room, name, fac, gameName, pw, mode, max }) {
    this.build = buildId();
    this.peer = await openPeer(PREFIX + room);
    this.pid = 'host';
    this.room = room;
    this.name = cleanRoomName(gameName) || '';
    this.pw = cleanPw(pw);
    // Mode id from the Puddlehold lobby (GAMES.lords), shown in every room list.
    this.mode = typeof mode === 'string' && /^[a-z0-9]{1,12}$/.test(mode) ? mode : 'battle';
    this.game = new Game({ seed: (Math.random() * 2 ** 31) | 0, maxPlayers: max });
    this.game.addPlayer(this.pid, name, { fac });
    this.loop = new HostLoop(this.game, workerTicker);
    this.loop.add(this.pid, (m) => this.onMsg(m), LOCAL_HZ);
    this.nextPid = 1;
    this.links = new Set();
    this.peer.on('connection', (c) => this.accept(c));
    this.peer.on('disconnected', () => { if (!this.peer.destroyed) this.peer.reconnect(); });
    this.peer.on('error', () => {});
    this.onUnload = () => { this.bye(); this.peer.destroy(); };
    window.addEventListener('pagehide', this.onUnload);
    return { pid: this.pid, room, name: this.name, host: true, lock: !!this.pw };
  }

  // Renames the game (e.g. after the worker refused the name); every guest gets the new name.
  setName(name) {
    this.name = cleanRoomName(name) || this.name;
    for (const r of this.loop.recipients.values()) r.send({ t: 'room', name: this.name });
  }

  // What the open-games list shows; null once the battle is over.
  roomState() {
    const g = this.game;
    if (g.result || g.phase === 'over') return null;
    return { room: this.room, name: this.name, n: g.players.size, max: g.maxPlayers, lock: !!this.pw, run: g.phase !== 'lobby', mode: this.mode };
  }

  // Tells every guest that the host leaves on purpose, so nobody waits to rejoin (best effort:
  // a closing tab may drop it, then the guest's rejoin finds no host).
  bye() {
    for (const c of this.links || []) {
      try { if (c.open) c.send({ t: 'error', key: 'err.hostLeft' }); } catch { /* closing */ }
    }
  }

  accept(c) {
    this.links.add(c);
    let pid = null;
    let budget = 40;
    let last = performance.now();
    const refill = setInterval(() => { budget = 40; if (performance.now() - last > SILENCE_MS) c.close(); }, 1000);
    const reject = (key) => { c.send({ t: 'error', key }); setTimeout(() => c.close(), 500); };
    c.on('data', (msg) => {
      last = performance.now();
      if (--budget < 0 || !msg || typeof msg !== 'object' || msg.t === 'ping') return;
      if (msg.t === 'join') {
        if (pid) return;
        // Also for a rejoin: a page from another deploy may draw another map from the same seed.
        if (this.build && msg.build && String(msg.build) !== this.build) { reject('err.version'); return; }
        let p = null;
        if (this.game.phase !== 'lobby' || this.game.starting > 0) {
          // The rejoin token is proof enough: only players who were in the battle have one.
          p = this.game.rejoin(msg.rejoin);
          if (!p) { reject('err.running'); return; }
        } else {
          if (this.pw && cleanPw(msg.pw) !== this.pw) { reject('err.password'); return; }
          if (this.game.players.size >= this.game.maxPlayers) { reject('err.roomFull'); return; }
          p = this.game.addPlayer(`p${this.nextPid++}`, String(msg.name ?? ''), { fac: msg.fac });
          if (!p) { reject('err.roomFull'); return; }
          p.token = newToken();
        }
        pid = p.pid;
        c.send({ t: 'welcome', pid, room: this.room, name: this.name, lock: !!this.pw, token: p.token });
        this.loop.add(pid, (m) => c.send(m), GUEST_HZ,
          () => c.open && !(c.dataChannel && c.dataChannel.bufferedAmount > 1 << 20));
        return;
      }
      if (pid) this.game.handle(pid, msg);
    });
    c.on('close', () => {
      clearInterval(refill);
      this.links.delete(c);
      if (!pid) return;
      this.loop.remove(pid);
      this.game.removePlayer(pid);
      pid = null;
    });
    c.on('error', () => c.close());
  }

  send(msg) {
    this.game.handle(this.pid, msg);
  }

  setPaused() { return false; }

  stop() {
    this.bye();
    this.loop?.stop();
    window.removeEventListener('pagehide', this.onUnload);
    if (this.peer && !this.peer.destroyed) this.peer.destroy();
  }
}
