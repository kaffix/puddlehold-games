// Group play without a game server (GitHub Pages is static): the first player in a room hosts
// and runs the night in their browser, up to seven guests connect over WebRTC (PeerJS). The
// PeerJS broker only brokers the handshake; game traffic flows directly between browsers.
// Control messages are JSON strings, snapshots are ArrayBuffers (see shared/snapshot.js).
import { Game, DT } from '../shared/game.js';
import { isHero, MAX_PLAYERS, MOVE_MAX } from '../shared/data.js';
import { encodeSnapshot, decodeSnapshot } from '../shared/snapshot.js';
import { daily, cleanDaily } from '../shared/daily.js';
import { loadPeerJs, openPeer, startTicker, cleanName } from './peer.js';
import { newKey, roomKey, seatTag, KEY_RE } from '../shared/seat.js';

export { cleanName };

// Versioned so an older cached client never joins a newer host's room.
const PREFIX = 'puddlehold-survivor-v1-';
export const SNAP_HZ = 12;
const INPUT_HZ = 20;
const MAX_MSGS_PER_SEC = 60;
const CONNECT_TIMEOUT_MS = 12000;
// WebRTC notices a vanished peer only after a long ICE timeout, so both sides ping and
// close the connection after a few seconds of silence.
const PING_MS = 2000;
const SILENCE_MS = 8000;
// Snapshots go over a reliable, ordered channel: whatever waits in the send buffer arrives
// before the next one. Keep that queue under about half a second of snapshots, else a short
// network hiccup turns into seconds of delay for that guest. Skipped snapshots cost nothing,
// the next one carries the full state.
const MAX_BUFFERED = 48 * 1024;
const ROOM_CODE = /^[a-z0-9-]{1,24}$/;
const CODE_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';

export const normalizeRoom = (code) => {
  const c = String(code || '').toLowerCase().trim();
  return ROOM_CODE.test(c) ? c : null;
};
export const randomRoom = () => Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
export const cleanPw = (s) => String(s ?? '').slice(0, 24);
export const cleanChat = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 100);
const CHAT_GAP_MS = 700;
const MAX_SEATS = 64;

const parse = (raw) => {
  if (typeof raw !== 'string' || raw.length > 4096) return null;
  try { const m = JSON.parse(raw); return m && typeof m === 'object' ? m : null; } catch { return null; }
};
const num = (v, lim) => (Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0);
// A picked card names itself (kind and key) as well as its place in the offer.
const cardRef = (m) => (typeof m.kind === 'string' && typeof m.key === 'string' && m.kind.length < 16 && m.key.length < 32 ? { kind: m.kind, key: m.key } : null);

// The seat key of this tab (SV-08): kept for the tab's life, so a reload finds the own hero again.
// Without storage (blocked, or Node) every guest gets a fresh one and comes back as a newcomer.
export function tabKey(storage = globalThis.sessionStorage) {
  try {
    const k = storage.getItem('survivor.seat');
    if (k && KEY_RE.test(k)) return k;
    const n = newKey();
    storage.setItem('survivor.seat', n);
    return n;
  } catch {
    try { return newKey(); } catch { return null; }
  }
}

// as: 'host' opens a new game under the given room id ('taken' when it is in use), 'guest'
// joins one ('err.gameGone' when it is not there). Without it: join, or host when nobody is there.
export async function joinRoom(opts, handlers) {
  const room = normalizeRoom(opts.room);
  if (!room) throw new Error('err.room');
  await loadPeerJs();
  if (opts.as === 'host') {
    const host = new Host(handlers);
    await host.open({ ...opts, room });
    return host;
  }
  if (opts.as === 'guest') {
    const guest = new Guest(handlers);
    try { await guest.open({ ...opts, room }); } catch (e) { throw e.message === 'nohost' ? new Error('err.gameGone') : e; }
    return guest;
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    const guest = new Guest(handlers);
    try { await guest.open({ ...opts, room }); return guest; } catch (e) { if (e.message !== 'nohost') throw e; }
    const host = new Host(handlers);
    try { await host.open({ ...opts, room }); return host; } catch (e) { if (e.message !== 'taken') throw e; }
  }
  throw new Error('err.connect');
}

export class Host {
  constructor(h) {
    this.h = h; // onLobby, onStart, onEnd, onClose
    this.isHost = true;
    this.pid = 'host';
    this.members = [];
    this.clients = new Map(); // pid -> DataConnection
    this.nextPid = 1;
    this.seats = new Map(); // seat tag -> pid, so a guest who reloads gets the same hero back
    this.game = null;
    this.readInput = () => ({ mx: 0, my: 0 });
    this.localEvents = [];
    this.acc = 0;
    this.daily = false; // the next night is the daily challenge
    this.runDaily = null; // { day, mod } of the running daily night
  }

  async open({ room, name, hero, pw, title, daily: wantDaily, max }) {
    this.daily = !!wantDaily;
    // Seats the host chose in the lobby (2..8); the list shows them and the door closes there.
    this.max = Number.isInteger(max) && max >= 2 && max <= MAX_PLAYERS ? max : MAX_PLAYERS;
    this.peer = await openPeer(PREFIX + room);
    this.room = room;
    // The password only keeps the game off-limits to people who do not know it; the host checks it.
    this.pw = cleanPw(pw);
    this.title = String(title ?? '').slice(0, 24);
    this.members.push({ id: this.pid, name: cleanName(name), hero });
    this.peer.on('connection', (c) => this.accept(c));
    // Losing the broker keeps the night running; reconnect so new guests can still join. PeerJS
    // also emits "disconnected" inside destroy(), before it counts as destroyed: an own close must
    // not sign the room id in again (a ghost host while the page stays open).
    this.peer.on('disconnected', () => { if (!this.closing && !this.peer.destroyed) this.peer.reconnect(); });
    this.peer.on('error', () => {});
    this.pinger = setInterval(() => this.broadcast({ t: 'ping' }), PING_MS);
    this.onUnload = () => this.close();
    addEventListener('pagehide', this.onUnload);
    this.lobbyChanged();
  }

  running() { return !!this.game && !this.game.result; }

  // What the open-room list shows about this room (see rooms.js).
  roomState() { return { room: this.room, name: this.title, n: this.members.length, max: this.max, lock: !!this.pw, run: this.running(), mode: this.daily || this.runDaily ? 'dailyg' : 'coop' }; }

  // A new game name (the list refused the old one) reaches every lobby.
  setTitle(title) {
    this.title = String(title ?? '').slice(0, 24);
    this.lobbyChanged();
  }

  // Daily challenge for the whole group (01.11.2026): only the host switches it, in the lobby.
  setDaily(on) {
    if (this.running()) return;
    this.daily = !!on;
    this.lobbyChanged();
  }

  dailyInfo() {
    if (this.running()) return this.runDaily;
    if (!this.daily) return null;
    const d = daily();
    return { day: d.day, mod: d.mod };
  }

  startMsg() { return { t: 'start', daily: this.runDaily }; }

  lobbyMsg() {
    return { t: 'lobby', room: this.room, title: this.title, max: this.max, lock: !!this.pw, running: this.running(), daily: this.dailyInfo(), players: this.members.map((m) => ({ id: m.id, name: m.name, hero: m.hero })) };
  }

  lobbyChanged() {
    const msg = this.lobbyMsg();
    this.broadcast(msg);
    this.h.onLobby?.(msg);
  }

  broadcast(msg) {
    const s = JSON.stringify(msg);
    for (const c of this.clients.values()) if (c.open) c.send(s);
  }

  accept(c) {
    let pid = null;
    let joining = false;
    let budget = MAX_MSGS_PER_SEC;
    let last = performance.now();
    const watch = setInterval(() => {
      budget = MAX_MSGS_PER_SEC;
      if (performance.now() - last > SILENCE_MS) c.close();
    }, 1000);
    const reject = (key) => { c.send(JSON.stringify({ t: 'error', key })); setTimeout(() => c.close(), 500); };
    c.on('data', (raw) => {
      last = performance.now();
      if (--budget < 0) return;
      const msg = parse(raw);
      if (!msg || msg.t === 'ping') return;
      if (msg.t === 'join') {
        if (pid || joining) return;
        // a wrong password is turned away before any hashing
        if (this.pw && cleanPw(msg.pw) !== this.pw) { reject('err.password'); return; }
        joining = true;
        // only a tag of the room key is kept (shared/seat.js); a bad or missing key means a newcomer
        seatTag(msg.seat).catch(() => null).then((tag) => {
          joining = false;
          if (c.open) pid = this.admit(c, msg, tag, reject);
        });
        return;
      }
      if (!pid) return;
      if (msg.t === 'in' && this.running()) {
        this.game.setInput(pid, { mx: num(msg.mx, MOVE_MAX), my: num(msg.my, MOVE_MAX), x: num(msg.x, 1e5), y: num(msg.y, 1e5), sq: msg.sq | 0 });
      } else if (msg.t === 'pick' && this.running()) {
        this.game.choose(pid, msg.i | 0, cardRef(msg));
      } else if (msg.t === 'chat') {
        const now = performance.now();
        if (now - (c.lastChat || 0) < CHAT_GAP_MS) return;
        c.lastChat = now;
        this.chatFrom(pid, msg.text);
      } else if (msg.t === 'hero' && isHero(msg.hero) && !this.running()) {
        const m = this.members.find((x) => x.id === pid);
        if (m) { m.hero = msg.hero; this.lobbyChanged(); }
      }
    });
    c.on('close', () => {
      clearInterval(watch);
      // a seat taken over by a newer connection (reload, copied tab) stays with that one
      if (!pid || this.clients.get(pid) !== c) { pid = null; return; }
      this.clients.delete(pid);
      this.members = this.members.filter((m) => m.id !== pid);
      if (this.game) this.forgetSeats(this.game.removePlayer(pid));
      pid = null;
      this.lobbyChanged();
    });
    c.on('error', () => c.close());
  }

  // Lets a guest in; returns its pid, or null after rejecting it. A known seat tag gets its old
  // hero back: in a running night the same hero (who had fallen stays fallen), on a connection
  // that is still open (the old tab has not closed yet, or a copied tab) the seat moves over.
  admit(c, msg, tag, reject) {
    if (this.pw && cleanPw(msg.pw) !== this.pw) { reject('err.password'); return null; }
    const name = cleanName(msg.name) || `#${this.nextPid}`;
    const hero = isHero(msg.hero) ? msg.hero : 'karl';
    const late = this.running();
    const back = tag ? this.seats.get(tag) : null;
    const member = back ? this.members.find((m) => m.id === back) : null;
    const welcome = (id) => {
      this.clients.set(id, c);
      c.send(JSON.stringify({ t: 'welcome', pid: id, room: this.room }));
      this.lobbyChanged();
      if (late) c.send(JSON.stringify(this.startMsg()));
      return id;
    };
    if (member) {
      const old = this.clients.get(back);
      member.name = name;
      const p = late ? this.game.player(back) : null;
      if (p) { p.name = name; p.claim = null; p.seq++; }
      welcome(back);
      if (old && old !== c) {
        try { old.send(JSON.stringify({ t: 'error', key: 'err.elsewhere' })); } catch { /* gone already */ }
        setTimeout(() => old.close(), 300);
      }
      return back;
    }
    if (this.members.length >= this.max) { reject('err.full'); return null; }
    if (back && late && this.game.player(back)?.gone) {
      let p;
      try { p = this.game.rejoin(back); } catch { reject('err.full'); return null; }
      p.name = name;
      this.members.push({ id: back, name, hero: p.hero });
      return welcome(back);
    }
    // a seat from an earlier night may keep its id, as long as nothing in the current one uses it
    const id = back && !this.game?.player(back) ? back : `p${this.nextPid++}`;
    // A running night takes the newcomer in right away (see Game.lateJoin).
    if (late) {
      try { this.game.addPlayer({ id, name, hero }); } catch { reject('err.full'); return null; }
    }
    if (tag) this.claimSeat(tag, id);
    this.members.push({ id, name, hero });
    return welcome(id);
  }

  // Seat table, bounded: only a new tag can push another out, and never a seat of a connected
  // member. Seats of heroes who left without kills go first, then the oldest who left; if
  // none qualifies the newcomer simply gets no seat.
  claimSeat(tag, id) {
    if (!this.seats.has(tag) && this.seats.size >= MAX_SEATS) {
      const live = new Set(this.members.map((m) => m.id));
      const gone = [...this.seats].filter(([, pid]) => !live.has(pid));
      const out = gone.find(([, pid]) => !this.game?.player(pid)?.kills) || gone[0];
      if (!out) return;
      this.seats.delete(out[0]);
    }
    this.seats.set(tag, id);
  }

  // Heroes dropped from the night (Game.trimGone) lose their seats too.
  forgetSeats(ids) {
    if (!ids?.length) return;
    for (const [tag, pid] of this.seats) if (ids.includes(pid)) this.seats.delete(tag);
  }

  // Chat lines carry the sender's colour slot: in a night the hero's slot, else the lobby place.
  chatFrom(pid, raw) {
    const text = cleanChat(raw);
    if (!text) return;
    const i = this.members.findIndex((m) => m.id === pid);
    if (i < 0) return;
    const p = this.game?.player(pid);
    const msg = { t: 'chat', id: pid, name: this.members[i].name, c: p ? p.slot : i, text };
    this.broadcast(msg);
    this.h.onChat?.(msg);
  }

  chat(text) { this.chatFrom(this.pid, text); }

  setHero(hero) {
    const m = this.members[0];
    if (m && isHero(hero) && !this.running()) { m.hero = hero; this.lobbyChanged(); }
  }

  start() {
    if (this.running()) return;
    const d = this.daily ? daily() : null;
    this.runDaily = d ? { day: d.day, mod: d.mod } : null;
    this.game = new Game({ seed: d ? d.seed : (Math.random() * 2 ** 31) >>> 0, mod: d?.mod });
    for (const m of this.members) this.game.addPlayer({ id: m.id, name: m.name, hero: m.hero });
    this.localEvents = [];
    this.guestEvents = [];
    this.acc = 0;
    this.snapAcc = 0;
    this.endSent = false;
    this.last = performance.now();
    this.broadcast(this.startMsg());
    this.h.onStart?.(this.startMsg());
    this.lobbyChanged();
    this.ticker?.stop();
    this.ticker = startTicker(() => this.tick(), 1000 / 60);
  }

  tick() {
    try { this.step(); } catch (e) {
      console.error('[host]', e);
      this.broadcast({ t: 'error', key: 'err.crash' });
      this.close();
      this.h.onClose?.('err.crash');
    }
  }

  step() {
    const g = this.game;
    if (!g) return;
    const now = performance.now();
    const elapsed = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    // events also come from outside a step (giving up ends the night)
    const drain = () => {
      const ev = g.events.splice(0);
      this.localEvents.push(...ev);
      this.guestEvents.push(...ev);
    };
    if (!g.result) {
      this.acc += elapsed;
      while (this.acc >= DT) {
        this.acc -= DT;
        for (const p of g.players) { p.px = p.x; p.py = p.y; }
        for (const e of g.enemies) { e.px = e.x; e.py = e.y; }
        g.setInput(this.pid, this.readInput());
        g.step();
        if (g.result) break;
      }
      drain();
      // a hidden host tab draws nothing; keep the queue bounded
      if (this.localEvents.length > 3000) this.localEvents.splice(0, this.localEvents.length - 3000);
    }
    drain();
    this.snapAcc += elapsed;
    if (this.endSent || (this.snapAcc < 1 / SNAP_HZ && !g.result)) return;
    // keep the remainder so snapshots leave on an even beat (resetting to 0 alternated 83/100 ms)
    this.snapAcc = Math.min(this.snapAcc - 1 / SNAP_HZ, 1 / SNAP_HZ);
    const ev = this.guestEvents;
    this.guestEvents = [];
    for (const [pid, c] of this.clients) {
      const q = c.evq ? c.evq.concat(ev) : ev;
      // skip guests that cannot keep up instead of buffering without bound; keep their
      // lasting events (levels, bosses, falls) for the next snapshot, drop stale numbers
      if (!c.open || (c.dataChannel && c.dataChannel.bufferedAmount > MAX_BUFFERED) || c.bufferSize > 0) {
        c.evq = q.filter((e) => e.t !== 'dmg' && e.t !== 'fx' && e.t !== 'death').slice(-300);
        continue;
      }
      c.evq = null;
      c.send(encodeSnapshot(g, pid, q));
    }
    if (g.result) {
      this.endSent = true;
      this.broadcast({ t: 'end', summary: g.summary() });
      this.ticker?.stop();
      this.ticker = null;
      this.h.onEnd?.(g.summary());
    }
  }

  pick(i) { if (this.running()) this.game.choose(this.pid, i); }

  // Leaves the finished night; the room stays open for the next one.
  toLobby() {
    if (this.running()) return;
    this.ticker?.stop();
    this.ticker = null;
    this.game = null;
    this.lobbyChanged();
  }

  close() {
    this.closing = true;
    this.ticker?.stop();
    clearInterval(this.pinger);
    removeEventListener('pagehide', this.onUnload);
    if (this.peer && !this.peer.destroyed) this.peer.destroy();
  }
}

export class Guest {
  constructor(h) {
    this.h = h; // onLobby, onStart, onSnapshot, onEnd, onClose
    this.isHost = false;
    this.pid = null;
    this.closed = false;
    this.lastIn = 0;
    this.inNight = false; // the host's night runs (also when joining one late)
  }

  async open({ room, name, hero, pw, seat }) {
    const key = seat === undefined ? tabKey() : seat;
    const rk = key ? await roomKey(key, room).catch(() => null) : null;
    return openPeer(null).then((peer) => new Promise((resolve, reject) => {
      this.peer = peer;
      let welcomed = false;
      let failed = false;
      // Reject before destroy: destroying closes the connection, whose close handler calls fail
      // again and would otherwise replace the host's reason (full, running, password).
      const fail = (err) => {
        if (welcomed || failed) return;
        failed = true;
        clearTimeout(timer);
        reject(err);
        peer.destroy();
      };
      const timer = setTimeout(() => fail(new Error('err.connect')), CONNECT_TIMEOUT_MS);
      // A missing host is reported on the peer, not on the connection.
      peer.on('error', (e) => fail(new Error(e.type === 'peer-unavailable' ? 'nohost' : 'err.connect')));
      const conn = peer.connect(PREFIX + room, { reliable: true, serialization: 'raw' });
      this.conn = conn;
      conn.on('open', () => conn.send(JSON.stringify({ t: 'join', name: cleanName(name), hero, pw: cleanPw(pw), seat: rk || undefined })));
      conn.on('data', (raw) => {
        this.lastMsg = performance.now();
        if (raw instanceof ArrayBuffer) {
          if (!welcomed) return;
          let snap;
          try { snap = decodeSnapshot(raw); } catch (e) { console.warn('[guest] bad snapshot', e); return; }
          this.h.onSnapshot?.(snap);
          return;
        }
        const msg = parse(raw);
        if (!msg) return;
        if (msg.t === 'welcome') {
          welcomed = true;
          clearTimeout(timer);
          this.pid = String(msg.pid);
          this.room = room;
          this.onUnload = () => peer.destroy();
          addEventListener('pagehide', this.onUnload);
          this.watch = setInterval(() => {
            this.send({ t: 'ping' });
            if (performance.now() - this.lastMsg > SILENCE_MS) conn.close();
          }, PING_MS);
          resolve();
        } else if (msg.t === 'error') {
          if (!welcomed) { fail(new Error(String(msg.key))); return; }
          this.shut(String(msg.key));
        } else if (welcomed && msg.t === 'lobby') {
          this.h.onLobby?.(msg);
        } else if (welcomed && msg.t === 'start') {
          this.inNight = true;
          this.h.onStart?.({ daily: cleanDaily(msg.daily) });
        } else if (welcomed && msg.t === 'chat') {
          this.h.onChat?.({ id: String(msg.id), name: String(msg.name ?? ''), c: msg.c | 0, text: cleanChat(msg.text) });
        } else if (welcomed && msg.t === 'end') {
          this.inNight = false;
          this.h.onEnd?.(msg.summary);
        }
      });
      conn.on('close', () => {
        if (!welcomed) { fail(new Error('err.connect')); return; }
        this.shut('err.hostLeft');
      });
      conn.on('error', () => conn.close());
    }));
  }

  shut(key) {
    if (this.closed) return;
    this.close();
    this.h.onClose?.(key);
  }

  send(msg) {
    if (this.conn && this.conn.open) this.conn.send(JSON.stringify(msg));
  }

  // Movement and own position, at most INPUT_HZ times a second.
  sendInput(inp, pos, seq = 0, now = performance.now()) {
    if (now - this.lastIn < 1000 / INPUT_HZ) return;
    this.lastIn = now;
    this.send({ t: 'in', mx: +inp.mx.toFixed(3), my: +inp.my.toFixed(3), x: pos ? +pos.x.toFixed(2) : undefined, y: pos ? +pos.y.toFixed(2) : undefined, sq: seq });
  }

  // `card` is the card this guest sees at place i; the host takes that card, wherever it is now.
  pick(i, card) { this.send({ t: 'pick', i, kind: card?.kind, key: card?.key }); }
  chat(text) { const s = cleanChat(text); if (s) this.send({ t: 'chat', text: s }); }
  setHero(hero) { this.send({ t: 'hero', hero }); }

  close() {
    this.closed = true;
    clearInterval(this.watch);
    if (this.onUnload) removeEventListener('pagehide', this.onUnload);
    if (this.peer && !this.peer.destroyed) this.peer.destroy();
  }
}
