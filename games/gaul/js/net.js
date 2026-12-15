// Mehrspieler bis 8 without a game server (GitHub Pages is static): the host's browser runs the
// town, up to seven guests connect over WebRTC (PeerJS, as in Survivor). The broker only brokers
// the handshake; game traffic flows between the browsers. Guest messages are hostile input:
// parsed with a size limit, rate limited, numbers clamped, commands from a fixed list.
const PREFIX = 'puddlehold-gaul-v1-';
const CONNECT_TIMEOUT_MS = 12000;
const PING_MS = 2000;
const SILENCE_MS = 8000;
const MAX_MSGS_PER_SEC = 60;
const MAX_BUFFERED = 64 * 1024;
// eight digits, as the other games' rooms: easy to read out, and they never spell a word
const ROOM_CODE = /^\d{8}$/;
export const SEATS = 8;
export const INPUT_HZ = 20;
export const COMMANDS = ['act', 'whistle', 'decline', 'jump', 'fire', 'cycle', 'weapon'];
const WEAPON_KEYS = ['sling', 'bow', 'eggs'];

export const normalizeRoom = (code) => { const c = String(code || '').replace(/\D/g, ''); return ROOM_CODE.test(c) ? c : null; };
export const randomRoom = () => { const b = new Uint8Array(8); crypto.getRandomValues(b); return [...b].map((x) => x % 10).join('').replace(/^0/, '1'); };
export const cleanName = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 12);
const parse = (raw) => {
  if (typeof raw !== 'string' || raw.length > 2048) return null;
  try { const m = JSON.parse(raw); return m && typeof m === 'object' && !Array.isArray(m) ? m : null; } catch { return null; }
};
const num = (v, lim) => (Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0);

/** A guest's input and commands, cleaned; null for anything else. */
export function cleanMsg(m) {
  if (!m || typeof m.t !== 'string') return null;
  if (m.t === 'in') return { t: 'in', x: num(m.x, 1), y: num(m.y, 1), run: m.run === true };
  if (m.t === 'cmd' && COMMANDS.includes(m.c)) {
    const out = { t: 'cmd', c: m.c };
    if (m.c === 'fire' && Number.isFinite(m.a)) out.a = num(m.a, 7);
    if (m.c === 'weapon') { if (!WEAPON_KEYS.includes(m.k)) return null; out.k = m.k; }
    return out;
  }
  if (m.t === 'join') return { t: 'join', name: cleanName(m.name) };
  if (m.t === 'ping') return m;
  return null;
}

let loading = null;
function loadPeerJs() {
  if (window.Peer) return Promise.resolve();
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/peerjs.min.js', import.meta.url).href;
    s.onload = resolve;
    s.onerror = () => { loading = null; reject(new Error('netFail')); };
    document.head.appendChild(s);
  });
  return loading;
}
// ?peerhost=127.0.0.1&peerport=9000 points at a local broker, only on a local test server
function peerOptions() {
  const q = new URLSearchParams(location.search);
  const host = q.get('peerhost');
  if (!host || !['localhost', '127.0.0.1'].includes(location.hostname)) return { debug: 0 };
  return { debug: 0, host, port: Number(q.get('peerport')) || 9000, path: q.get('peerpath') || '/', secure: false, config: { iceServers: [] } };
}
function openPeer(id) {
  return new Promise((resolve, reject) => {
    const peer = id ? new window.Peer(id, peerOptions()) : new window.Peer(peerOptions());
    const fail = (err) => { peer.destroy(); reject(err); };
    const timer = setTimeout(() => fail(new Error('netFail')), CONNECT_TIMEOUT_MS);
    peer.once('open', () => { clearTimeout(timer); peer.off('error'); resolve(peer); });
    peer.once('error', (e) => { clearTimeout(timer); fail(new Error(e.type === 'unavailable-id' ? 'netTaken' : 'netFail')); });
  });
}
/** The host ticks from a worker: hidden tabs slow timers to once a second, which would freeze every guest. */
export function startTicker(fn, ms) {
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms});`], { type: 'text/javascript' }));
    const w = new Worker(url);
    URL.revokeObjectURL(url);
    w.onmessage = fn;
    return { stop: () => w.terminate() };
  } catch {
    const id = setInterval(fn, ms);
    return { stop: () => clearInterval(id) };
  }
}

/** h: onJoin(seat, name) → bool, onLeave(seat), onMsg(seat, msg). */
export class Host {
  constructor(h) { this.h = h; this.clients = new Map(); this.closing = false; }

  async open(room, seed) {
    await loadPeerJs();
    this.peer = await openPeer(PREFIX + room);
    this.room = room; this.seed = seed;
    this.peer.on('connection', (c) => this.accept(c));
    // own close must not sign the room in again (PeerJS emits "disconnected" inside destroy())
    this.peer.on('disconnected', () => { if (!this.closing && !this.peer.destroyed) this.peer.reconnect(); });
    this.peer.on('error', () => {});
    this.pinger = setInterval(() => { for (const c of this.clients.values()) if (c.open) c.send('{"t":"ping"}'); }, PING_MS);
    this.onUnload = () => this.close();
    addEventListener('pagehide', this.onUnload);
  }

  get count() { return 1 + this.clients.size; }

  accept(c) {
    let seat = 0, budget = MAX_MSGS_PER_SEC, last = performance.now();
    const watch = setInterval(() => { budget = MAX_MSGS_PER_SEC; if (performance.now() - last > SILENCE_MS) c.close(); }, 1000);
    c.on('data', (raw) => {
      last = performance.now();
      if (--budget < 0) return;
      const m = cleanMsg(parse(raw));
      if (!m || m.t === 'ping') return;
      if (m.t === 'join') {
        if (seat) return;
        const free = Array.from({ length: SEATS - 1 }, (_, i) => i + 1).find((i) => ![...this.clients.keys()].includes(i));
        if (!free || !this.h.onJoin(free, m.name)) { c.send(JSON.stringify({ t: 'error', key: 'netFull' })); setTimeout(() => c.close(), 500); return; }
        seat = free;
        this.clients.set(seat, c);
        c.send(JSON.stringify({ t: 'welcome', seat, seed: this.seed, room: this.room }));
        return;
      }
      if (seat) this.h.onMsg(seat, m);
    });
    c.on('close', () => {
      clearInterval(watch);
      if (seat && this.clients.get(seat) === c) { this.clients.delete(seat); this.h.onLeave(seat); }
      seat = 0;
    });
    c.on('error', () => c.close());
  }

  /** Sends to one guest; skips a guest whose line is full (the next snapshot carries everything). */
  send(seat, str) {
    const c = this.clients.get(seat);
    if (!c || !c.open || (c.dataChannel && c.dataChannel.bufferedAmount > MAX_BUFFERED)) return false;
    c.send(str);
    return true;
  }

  close() {
    this.closing = true;
    clearInterval(this.pinger);
    removeEventListener('pagehide', this.onUnload);
    if (this.peer && !this.peer.destroyed) this.peer.destroy();
  }
}

/** h: onSnap(snap), onClose(key). open() resolves { seat, seed }. */
export class Guest {
  constructor(h) { this.h = h; this.closed = false; this.lastIn = 0; }

  async open(room, name) {
    await loadPeerJs();
    const peer = await openPeer(null);
    this.peer = peer;
    return new Promise((resolve, reject) => {
      let welcomed = false, failed = false;
      const fail = (err) => { if (welcomed || failed) return; failed = true; clearTimeout(timer); reject(err); peer.destroy(); };
      const timer = setTimeout(() => fail(new Error('netFail')), CONNECT_TIMEOUT_MS);
      peer.on('error', (e) => fail(new Error(e.type === 'peer-unavailable' ? 'netGone' : 'netFail')));
      const conn = peer.connect(PREFIX + room, { reliable: true, serialization: 'raw' });
      this.conn = conn;
      conn.on('open', () => conn.send(JSON.stringify({ t: 'join', name: cleanName(name) })));
      conn.on('data', (raw) => {
        this.lastMsg = performance.now();
        if (typeof raw !== 'string' || raw.length > 1_000_000) return;
        let m;
        try { m = JSON.parse(raw); } catch { return; }
        if (!m || typeof m !== 'object') return;
        if (m.t === 'welcome' && !welcomed) {
          welcomed = true; clearTimeout(timer);
          this.onUnload = () => peer.destroy();
          addEventListener('pagehide', this.onUnload);
          this.watch = setInterval(() => { this.send({ t: 'ping' }); if (performance.now() - this.lastMsg > SILENCE_MS) conn.close(); }, PING_MS);
          resolve({ seat: m.seat | 0, seed: m.seed | 0, room });
        } else if (m.t === 'error') {
          if (!welcomed) fail(new Error(String(m.key)));
          else this.shut(String(m.key));
        } else if (welcomed && m.t === 's') this.h.onSnap(m.s);
      });
      conn.on('close', () => { if (!welcomed) fail(new Error('netFail')); else this.shut('netHostLeft'); });
      conn.on('error', () => conn.close());
    });
  }

  send(m) { if (this.conn && this.conn.open) this.conn.send(JSON.stringify(m)); }
  input(inp, now = performance.now()) {
    if (now - this.lastIn < 1000 / INPUT_HZ) return;
    this.lastIn = now;
    this.send({ t: 'in', x: +inp.x.toFixed(3), y: +inp.y.toFixed(3), run: !!inp.run });
  }
  cmd(c, extra = {}) { this.send({ t: 'cmd', c, ...extra }); }
  shut(key) { if (this.closed) return; this.close(); this.h.onClose(key); }
  close() {
    this.closed = true;
    clearInterval(this.watch);
    if (this.onUnload) removeEventListener('pagehide', this.onUnload);
    if (this.peer && !this.peer.destroyed) this.peer.destroy();
  }
}
