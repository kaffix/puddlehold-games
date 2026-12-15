// Browser-to-browser multiplayer for static hosting (GitHub Pages has no game server).
// The first player in a room becomes the host and runs the authoritative simulation in
// their browser; guests connect over WebRTC. The PeerJS broker only brokers the
// handshake, game traffic flows directly between the browsers.
import { Game, MAX_PLAYERS } from '../shared/game.js';
import { cleanFromHost } from './hostclean.js';
import { createRoomAnnouncer } from './roomlist.js';
import { saveGame, loadGame } from '../shared/save.js';
import { cleanRoomName, randomRoomName, randomRoomId } from './lobbynames.js';
import { currentLang } from './i18n.js';

// Versioned so an older cached client never joins a newer host's room.
const PREFIX = 'puddle-dotp-v1-';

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
// Host migration: the host sends the whole game to its successor (the longest-connected guest)
// every few seconds, in chunks that stay well under WebRTC message limits. When the host is gone
// the successor takes over the room id and the other guests reconnect to it.
const SAVE_EVERY_S = 3;
// PeerJS refuses JSON messages from 16300 bytes on (and the host then drops the guest). Quotes
// double when the chunk is escaped again, so a chunk stays below half of that.
const SAVE_CHUNK = 7000;
const SAVE_MAX_AGE_MS = 20000;
// A crashed host keeps its id at the broker until the broker notices (up to about a minute).
const MIGRATE_MS = 90000;
const RETRY_MS = 2000;
// The leaving host needs a moment to free its id at the broker; trying earlier only hits the old one.
const MIGRATE_DELAY_MS = 1500;
// While migrating, a connect to an id the broker still holds would hang the full connect timeout.
const MIGRATE_CONNECT_MS = 5000;
// A host that lost the broker and every guest plays on alone while a successor takes the room;
// after this long it closes the game with a note instead.
const LONELY_MS = 10000;
// Events kept for a guest that cannot keep up, until its next snapshot goes out.
const MAX_PENDING_EVENTS = 600;
// Join errors that no retry can fix.
const FINAL_ERRORS = new Set(['err.wrongPassword', 'err.roomFull', 'err.version']);
// Build stamp written into index.html on deploy (scripts/stamp-modules.mjs); empty locally.
// Host and guest must run the same build: the game state goes over the wire as is.
const BUILD = typeof document !== 'undefined' ? document.querySelector('meta[name="ph-build"]')?.content || '' : '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Lobby mode id of a room (ledestru.github.io/lobby GAMES.dotp): every room is a team fight.
const ROOM_MODE = 'team';
// Human seats of a room: 2..MAX_PLAYERS as chosen in the lobby, otherwise all.
export const humanSeats = (n) => (Number.isInteger(n) && n >= 2 && n <= MAX_PLAYERS ? n : MAX_PLAYERS);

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

// Joins the room as guest, or hosts it when nobody is there yet.
export async function joinP2P(opts) {
  const room = normalizeRoom(opts.room);
  if (!room) throw new Error('err.room');
  await loadPeerJs();
  // as 'host' opens a new game, as 'guest' only joins one that exists (no silent hosting of a dead game).
  if (opts.as === 'host') {
    // A fresh id can collide with a live game (8 digits, so very rarely): draw a new one once.
    let id = room;
    for (let attempt = 0; ; attempt++) {
      const host = new P2PHost();
      try {
        const welcome = await host.start({ ...opts, room: id });
        return { conn: new P2PSession({ ...opts, room: id }, host, welcome.name), welcome };
      } catch (e) {
        if (e.message !== 'taken') throw e;
        if (attempt >= 1) throw new Error('err.connect');
        id = randomRoomId();
      }
    }
  }
  if (opts.as === 'guest') {
    const guest = new P2PGuest();
    try {
      const welcome = await guest.start({ ...opts, room });
      return { conn: new P2PSession({ ...opts, room }, guest, cleanRoomName(welcome.name)), welcome };
    } catch (e) {
      throw e.message === 'nohost' ? new Error('err.gameGone') : e;
    }
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    const guest = new P2PGuest();
    try {
      const welcome = await guest.start({ ...opts, room });
      return { conn: new P2PSession({ ...opts, room }, guest, cleanRoomName(welcome.name)), welcome };
    } catch (e) {
      if (e.message !== 'nohost') throw e;
    }
    const host = new P2PHost();
    try {
      const welcome = await host.start({ ...opts, room });
      return { conn: new P2PSession({ ...opts, room }, host, welcome.name), welcome };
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
    this.pid = null;
    this.local = false;
    this.peer = null;
    this.conn = null;
    this.closed = false;
    // Set by P2PSession: called instead of onClose when the host vanishes mid-game.
    this.onHostLost = null;
    this.lastSave = null;
    this.saveParts = null;
    // Called when the host renames the game (its name was refused by the worker).
    this.onRoomName = () => {};
  }

  // Collects the chunks of one save; a newer save replaces an unfinished one.
  takeSave(raw) {
    const { id, i, n, d } = raw;
    if (!Number.isInteger(id) || !Number.isInteger(i) || !Number.isInteger(n) || n < 1 || n > 200 || i < 0 || i >= n || typeof d !== 'string') return;
    if (!this.saveParts || this.saveParts.id !== id) this.saveParts = { id, n, got: 0, parts: new Array(n) };
    const sp = this.saveParts;
    if (sp.n !== n || sp.parts[i] !== undefined) return;
    sp.parts[i] = d;
    if (++sp.got < n) return;
    this.saveParts = null;
    try {
      const env = JSON.parse(sp.parts.join(''));
      if (env && typeof env === 'object' && env.save) this.lastSave = { save: env.save, lk: typeof env.lk === 'string' ? env.lk : '', pw: typeof env.pw === 'string' ? env.pw : '', nm: typeof env.nm === 'string' ? env.nm : '', mx: Number.isInteger(env.mx) ? env.mx : 0, at: performance.now() };
    } catch { /* broken save: keep the previous one */ }
  }

  async start({ room, name, hero, difficulty, team, key, pw = '', timeoutMs = CONNECT_TIMEOUT_MS }) {
    const peer = await openPeer(null);
    this.peer = peer;
    return new Promise((resolve, reject) => {
      let welcomed = false;
      let failed = false;
      // Reject before destroying: destroy fires 'close' at once, which would report a plain
      // connection error instead of the host's reason (full room, wrong password).
      const fail = (err) => {
        if (welcomed || failed) return;
        failed = true;
        clearTimeout(timer);
        reject(err);
        peer.destroy();
      };
      const timer = setTimeout(() => fail(new Error('err.connect')), timeoutMs);
      // A missing host is reported on the peer, not on the connection.
      peer.on('error', (e) => fail(new Error(e.type === 'peer-unavailable' ? 'nohost' : 'err.connect')));
      const conn = peer.connect(PREFIX + room, { reliable: true, serialization: 'json' });
      this.conn = conn;
      conn.on('open', () => conn.send({ t: 'join', name, hero, difficulty, key, team, pw, build: BUILD }));
      conn.on('data', (raw) => {
        if (!raw || typeof raw !== 'object') return;
        this.lastMsg = performance.now();
        // The save is checked as a whole when it is loaded (shared/save.js).
        if (raw.t === 'save') { if (welcomed) this.takeSave(raw); return; }
        const msg = cleanFromHost(raw);
        // The host says goodbye: start the handover now instead of waiting for silence.
        if (msg.t === 'bye') { if (welcomed) conn.close(); return; }
        if (msg.t === 'welcome') {
          welcomed = true;
          clearTimeout(timer);
          this.pid = msg.pid;
          this.watch = setInterval(() => {
            this.send({ t: 'ping' });
            if (performance.now() - this.lastMsg > SILENCE_MS) conn.emit('close');
          }, PING_MS);
          resolve(msg);
        } else if (msg.t === 'name') {
          if (welcomed && typeof msg.name === 'string') this.onRoomName(msg.name);
        } else if (msg.t === 'error') {
          if (welcomed) this.onError(msg.key);
          else fail(new Error(msg.key));
          this.stop();
          if (welcomed) this.onClose();
        } else if (msg.t === 's') {
          this.onSnapshot(msg);
        }
      });
      conn.on('close', () => {
        if (!welcomed) { fail(new Error('err.connect')); return; }
        if (this.closed) return;
        this.closed = true;
        clearInterval(this.watch);
        if (this.onHostLost) { this.onHostLost(); return; }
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
    this.nextPid = 1;
    this.onRoomName = () => {};
  }

  // resume: { save, pid, lk, pw, nm, mx } takes over a running game from a host that left.
  // pw: room password; empty means anyone may join. It never leaves the players' browsers.
  // roomName: public game name (shown in the list and the top bar).
  // max: human seats chosen in the lobby (2..8); bots keep the other seats.
  async start({ room, name, hero, difficulty, team, key, pw = '', roomName = '', max = 0, resume }) {
    this.password = String((resume ? resume.pw : pw) || '').slice(0, 24);
    this.maxHumans = humanSeats(resume ? resume.mx : max);
    this.roomName = cleanRoomName(resume ? resume.nm : roomName) || randomRoomName(currentLang());
    let game = null;
    if (resume) {
      game = loadGame(resume.save);
      if (!game || !game.players.has(resume.pid)) throw new Error('err.connect');
    }
    this.peer = await openPeer(PREFIX + room);
    this.room = room;
    if (game) {
      this.game = game;
      this.pid = resume.pid;
      // Everyone else is offline until they reconnect; bots hold their seats (and heroes) meanwhile.
      for (const p of game.humans()) if (p.pid !== this.pid) game.removePlayer(p.pid);
      game.hostPid = this.pid;
      game.drainEvents();
      this.nextPid = 1 + Math.max(0, ...[...game.players.keys()].map((k) => Number(/^p(\d+)$/.exec(k)?.[1] || 0)));
    } else {
      this.game = new Game({ seed: (Math.random() * 2 ** 31) | 0, difficulty });
      this.game.addPlayer(this.pid, name, hero, key, team);
    }
    this.peer.on('connection', (c) => this.accept(c));
    // Losing the broker keeps running games alive; reconnect so new guests can still join.
    this.peer.on('disconnected', () => { if (!this.peer.destroyed) this.peer.reconnect(); });
    this.peer.on('error', () => {});
    this.last = performance.now();
    this.hostAcc = 0;
    this.guestAcc = 0;
    this.hostEvents = [];
    this.guestEvents = [];
    this.saveAcc = 0;
    this.saveId = 0;
    this.pending = new Map();
    this.hadGuests = false;
    this.lonelySince = 0;
    this.listing = createRoomAnnouncer(room, {
      max: this.maxHumans,
      mode: ROOM_MODE,
      key: resume?.lk,
      name: this.roomName,
      randomName: () => randomRoomName(currentLang()),
      onRename: (n) => {
        this.roomName = n;
        for (const c of this.clients.values()) if (c.open) c.send({ t: 'name', name: n });
        this.onRoomName(n);
      },
    });
    this.timer = startTicker(() => this.tick(), 1000 / 60);
    // Closing the tab tells guests right away instead of after the silence timeout.
    this.onUnload = () => { this.sayBye(); this.listing.close(); this.peer.destroy(); };
    window.addEventListener('pagehide', this.onUnload);
    return { pid: this.pid, room, name: this.roomName, slot: this.game.players.get(this.pid)?.slot ?? 0, difficulty: this.game.diffKey, host: true };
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
      if (msg.t === 'join') {
        if (pid) return;
        if (BUILD && msg.build && String(msg.build) !== BUILD) { reject('err.version'); return; }
        if (this.password && String(msg.pw ?? '') !== this.password) { reject('err.wrongPassword'); return; }
        if (this.game.humans().length >= this.maxHumans) { reject('err.roomFull'); return; }
        const id = `p${this.nextPid++}`;
        const p = this.game.addPlayer(id, String(msg.name ?? ''), String(msg.hero ?? ''), String(msg.key ?? ''), Number(msg.team));
        if (!p) { reject('err.roomFull'); return; }
        pid = id;
        this.clients.set(pid, c);
        this.hadGuests = true;
        c.send({ t: 'welcome', pid, room: this.room, name: this.roomName, slot: p.slot, difficulty: this.game.diffKey });
        return;
      }
      if (pid) this.game.handle(pid, msg);
    });
    c.on('close', () => {
      clearInterval(refill);
      if (!pid) return;
      this.clients.delete(pid);
      this.pending.delete(pid);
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
    // Cut off from the broker and from all guests: they have handed the room to a successor.
    const alone = this.hadGuests && this.peer.disconnected && ![...this.clients.values()].some((c) => c.open);
    if (!alone) this.lonelySince = 0;
    else if (!this.lonelySince) this.lonelySince = now;
    else if (now - this.lonelySince > LONELY_MS && !this.game.result) {
      this.onError('err.hostCut');
      this.stop();
      this.onClose();
      return;
    }
    const elapsed = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    this.game.advance(elapsed);
    // Listed until the match is decided; joining mid-match takes over a bot's seat.
    const g = this.game;
    this.listing.tick(now, { n: g.humans().length, run: g.phase !== 'lobby', lock: !!this.password, open: !g.result && g.phase !== 'end' });
    const ev = this.game.drainEvents();
    this.hostEvents.push(...ev);
    this.guestEvents.push(...ev);
    this.hostAcc += elapsed;
    this.guestAcc += elapsed;
    if (this.hostAcc >= 1 / HOST_SNAP_HZ) {
      this.hostAcc = 0;
      const snap = this.game.snapshot(this.pid);
      snap.ev = this.game.filterEvents(this.hostEvents, this.pid);
      this.hostEvents = [];
      this.onSnapshot(snap);
    }
    this.saveAcc += elapsed;
    if (this.saveAcc >= SAVE_EVERY_S && !g.result) {
      this.saveAcc = 0;
      this.sendSave();
    }
    if (this.guestAcc >= 1 / SNAP_HZ) {
      this.guestAcc = 0;
      const ev2 = this.guestEvents;
      this.guestEvents = [];
      for (const [pid, c] of this.clients) {
        if (!c.open) continue;
        // A guest that cannot keep up skips snapshots; its events wait for the next one it gets.
        const evs = this.game.filterEvents(ev2, pid);
        const held = this.pending.get(pid);
        const all = held ? held.concat(evs) : evs;
        if (c.dataChannel && c.dataChannel.bufferedAmount > 1 << 20) {
          this.pending.set(pid, all.length > MAX_PENDING_EVENTS ? all.slice(-MAX_PENDING_EVENTS) : all);
          continue;
        }
        this.pending.delete(pid);
        const snap = this.game.snapshot(pid);
        snap.ev = all;
        c.send(snap);
      }
    }
  }

  // The successor is the guest connected longest (Map keeps join order).
  sendSave() {
    let succ = null;
    for (const c of this.clients.values()) if (c.open) { succ = c; break; }
    if (!succ || (succ.dataChannel && succ.dataChannel.bufferedAmount > 1 << 19)) return false;
    const str = JSON.stringify({ save: saveGame(this.game), lk: this.listing.key, pw: this.password, nm: this.roomName, mx: this.maxHumans });
    const n = Math.ceil(str.length / SAVE_CHUNK);
    const id = ++this.saveId;
    for (let i = 0; i < n; i++) succ.send({ t: 'save', id, i, n, d: str.slice(i * SAVE_CHUNK, (i + 1) * SAVE_CHUNK) });
    return true;
  }

  send(msg) {
    this.game.handle(this.pid, msg);
  }

  setPaused() {
    return false;
  }

  sayBye() {
    for (const c of this.clients.values()) if (c.open) c.send({ t: 'bye' });
  }

  stop() {
    this.timer?.stop();
    if (this.peer && !this.peer.destroyed) this.sayBye();
    this.listing?.close();
    window.removeEventListener('pagehide', this.onUnload);
    if (this.peer && !this.peer.destroyed) this.peer.destroy();
  }
}

// What the game talks to in multiplayer. Wraps the current guest or host connection and swaps it
// when the host leaves: the successor resumes the game as the new host, everyone else rejoins.
export class P2PSession {
  constructor(opts, inner, roomName = '') {
    this.opts = opts;
    this.roomName = roomName || '';
    this.onSnapshot = () => {};
    this.onClose = () => {};
    this.onError = () => {};
    this.onNotice = () => {};
    this.onRoomName = () => {};
    this.local = false;
    this.stopped = false;
    this.migrating = false;
    this.attach(inner);
  }

  get pid() {
    return this.inner?.pid ?? null;
  }

  get host() {
    return this.inner instanceof P2PHost;
  }

  attach(inner) {
    this.inner = inner;
    inner.onSnapshot = (s) => { if (s.res) this.ended = true; this.onSnapshot(s); };
    inner.onError = (k) => this.onError(k);
    inner.onClose = () => this.onClose();
    inner.onRoomName = (n) => { this.roomName = cleanRoomName(n) || this.roomName; this.onRoomName(this.roomName); };
    // After the end screen there is nothing left to save.
    if (inner instanceof P2PGuest) inner.onHostLost = () => (this.ended ? (this.onError('err.hostLeft'), this.onClose()) : this.migrate());
  }

  async migrate() {
    if (this.migrating || this.stopped) return;
    this.migrating = true;
    const old = this.inner;
    const fresh = old.lastSave && performance.now() - old.lastSave.at < SAVE_MAX_AGE_MS ? old.lastSave : null;
    const resume = fresh && { save: fresh.save, pid: old.pid, lk: fresh.lk, pw: fresh.pw, nm: this.roomName || fresh.nm, mx: fresh.mx };
    old.stop();
    this.onNotice('msg.hostMigrating');
    const until = performance.now() + MIGRATE_MS;
    await sleep(MIGRATE_DELAY_MS);
    while (!this.stopped && performance.now() < until) {
      // The successor takes the room over; while the old id is still taken it tries to rejoin,
      // in case the host is alive and only this connection dropped.
      if (resume) {
        const host = new P2PHost();
        try {
          await host.start({ ...this.opts, resume });
          if (this.stopped) { host.stop(); return; }
          this.attach(host);
          this.migrating = false;
          this.onNotice('msg.hostMigratedYou');
          return;
        } catch (e) {
          // An unexpected failure (broker hiccup, say) is no reason to give up: retry until the deadline.
          if (e.message !== 'taken' && e.message !== 'err.connect') console.warn('[p2p migrate]', e);
        }
      }
      const guest = new P2PGuest();
      try {
        await guest.start({ ...this.opts, timeoutMs: MIGRATE_CONNECT_MS });
        if (this.stopped) { guest.stop(); return; }
        this.attach(guest);
        this.migrating = false;
        this.onNotice('msg.hostMigrated');
        return;
      } catch (e) {
        if (FINAL_ERRORS.has(e.message)) { this.onError(e.message); break; }
      }
      await sleep(RETRY_MS);
    }
    this.migrating = false;
    if (this.stopped) return;
    this.stopped = true;
    this.onError('err.hostLeft');
    this.onClose();
  }

  send(msg) {
    if (!this.migrating) this.inner?.send(msg);
  }

  setPaused() {
    return false;
  }

  stop() {
    this.stopped = true;
    this.inner?.stop();
  }
}
