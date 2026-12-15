// Pfützenschlucker online, without a lobby (07.11.2026): every visitor lands in the open
// world room w1 (or the next one when it is full). Whoever finds a room empty hosts it and runs
// the puddles in their browser; the others connect over WebRTC (PeerJS) and send where their
// puddle is. When the host leaves, the others race to take the room over with their own copy of
// the world (see gulp.js). Messages are JSON strings; this file only moves them.
import { loadPeerJs, openPeer, startTicker, cleanName } from '../js/peer.js';

export { startTicker, cleanName };
// Versioned so an older cached client never joins a newer host's room.
const PREFIX = 'puddlehold-gulp-v2-';
export const ROOMS = ['w1', 'w2', 'w3', 'w4', 'w5', 'w6'];
// PS-11: a quiet line shows after STALL_MS, after SILENCE_MS the other side counts as gone
const PING_MS = 1000;
const STALL_MS = 2500;
const SILENCE_MS = 4000;
const MAX_MSGS_PER_SEC = 60;
const CONNECT_TIMEOUT_MS = 12000;
const MAX_LEN = 256 * 1024;
const BYE = '{"t":"bye"}';

const parse = (raw, max = MAX_LEN) => {
  if (typeof raw !== 'string' || raw.length > max) return null;
  try { const m = JSON.parse(raw); return m && typeof m === 'object' ? m : null; } catch { return null; }
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Hosts `room`. h.join(cid, msg) returns (or resolves to) the player's id or throws an error key
// ('err.full'); h.joined(cid) runs after the welcome went out, h.msg(cid, msg) for everything
// else, h.leave(cid) when a guest is gone.
async function openHost(room, h) {
  const peer = await openPeer(PREFIX + room);
  const clients = new Map(); // cid -> DataConnection
  const watched = new Set(); // every open connection: { c, last, budget }
  let nextCid = 1;
  const send = (c, msg) => { if (c?.open) c.send(typeof msg === 'string' ? msg : JSON.stringify(msg)); };
  peer.on('connection', (c) => {
    let cid = null, asked = false;
    const w = { c, last: performance.now(), budget: MAX_MSGS_PER_SEC };
    watched.add(w);
    c.on('data', (raw) => {
      w.last = performance.now();
      if (--w.budget < 0) return;
      const msg = parse(raw, 2048);
      if (!msg || msg.t === 'ping') return;
      if (msg.t === 'bye') { c.close(); return; } // the guest closed its page: no need to wait for silence
      if (msg.t === 'join') {
        if (cid || asked) return;
        asked = true;
        const id = nextCid++;
        Promise.resolve().then(() => h.join(id, msg)).then((pid) => {
          // gone while the host checked the key: the puddle it got waits as away and then goes
          if (!c.open) { h.leave(id); return; }
          cid = id;
          clients.set(cid, c);
          send(c, { t: 'welcome', id: pid, room });
          h.joined(cid);
        }, (e) => {
          send(c, { t: 'error', key: String(e?.message || e) });
          setTimeout(() => c.close(), 500);
        });
        return;
      }
      if (cid) h.msg(cid, msg);
    });
    c.on('close', () => {
      watched.delete(w);
      if (!cid) return;
      clients.delete(cid);
      const id = cid;
      cid = null;
      h.leave(id);
    });
    c.on('error', () => c.close());
  });
  // Losing the broker keeps the round running; reconnect so new players can still join. PeerJS
  // also emits "disconnected" inside destroy(), before it counts as destroyed: after an own close a
  // reconnect would sign the room id in again and leave a ghost host while the page stays open.
  let closing = false;
  peer.on('disconnected', () => { if (!closing && !peer.destroyed) peer.reconnect(); });
  peer.on('error', () => {});
  // from a worker tick: a hidden host tab must neither drop its guests nor stop pinging them
  let lastPing = 0, lastBudget = performance.now();
  const ticker = startTicker(() => {
    const now = performance.now();
    if (now - lastBudget >= 1000) { lastBudget = now; for (const w of watched) w.budget = MAX_MSGS_PER_SEC; }
    for (const w of watched) if (now - w.last > SILENCE_MS) w.c.close();
    if (now - lastPing >= PING_MS) { lastPing = now; for (const c of clients.values()) send(c, '{"t":"ping"}'); }
  }, 250);
  const close = () => {
    closing = true;
    ticker.stop();
    for (const c of clients.values()) { try { send(c, BYE); } catch { /* closing anyway */ } }
    if (!peer.destroyed) peer.destroy();
  };
  addEventListener('pagehide', close);
  return {
    isHost: true, room,
    send: (cid, msg) => send(clients.get(cid), msg),
    broadcast: (msg) => { const s = JSON.stringify(msg); for (const c of clients.values()) send(c, s); },
    // bytes still waiting for this guest: a slow guest skips snapshots instead of lagging behind
    backlog: (cid) => { const c = clients.get(cid); return c ? (c.dataChannel?.bufferedAmount || 0) + (c.bufferSize || 0) : 0; },
    count: () => clients.size,
    close: () => { removeEventListener('pagehide', close); close(); },
  };
}

// Joins `room` as a guest; resolves after the host's welcome. Rejects with 'nohost' when the
// room is empty, or the host's error key. h.msg(msg) for the host's messages, h.close(key) when
// the host is gone, h.stall(on) while the host has been quiet for a moment.
function openGuest(room, join, h) {
  return openPeer(null).then((peer) => new Promise((resolve, reject) => {
    let welcomed = false, failed = false, closed = false, stalled = false, lastMsg = performance.now(), ticker = null;
    const fail = (err) => {
      if (welcomed || failed) return;
      failed = true;
      clearTimeout(timer);
      reject(err);
      peer.destroy();
    };
    const timer = setTimeout(() => fail(new Error('err.connect')), CONNECT_TIMEOUT_MS);
    peer.on('error', (e) => fail(new Error(e.type === 'peer-unavailable' ? 'nohost' : 'err.connect')));
    const conn = peer.connect(PREFIX + room, { reliable: true, serialization: 'raw' });
    const send = (msg) => { if (conn.open) conn.send(typeof msg === 'string' ? msg : JSON.stringify(msg)); };
    const onUnload = () => { try { send(BYE); } catch { /* closing anyway */ } peer.destroy(); };
    const close = () => {
      closed = true;
      ticker?.stop();
      removeEventListener('pagehide', onUnload);
      if (!peer.destroyed) peer.destroy();
    };
    const shut = (key) => { if (closed) return; if (stalled) h.stall?.(false); close(); h.close(key); };
    conn.on('open', () => send(join));
    conn.on('data', (raw) => {
      lastMsg = performance.now();
      if (stalled) { stalled = false; h.stall?.(false); }
      const msg = parse(raw);
      if (!msg || msg.t === 'ping') return;
      if (msg.t === 'bye') { shut('err.hostLeft'); return; } // the host closed its page: take over now
      if (msg.t === 'welcome') {
        welcomed = true;
        clearTimeout(timer);
        addEventListener('pagehide', onUnload);
        let lastPing = 0;
        ticker = startTicker(() => {
          const now = performance.now();
          if (now - lastPing >= PING_MS) { lastPing = now; send('{"t":"ping"}'); }
          const quiet = now - lastMsg;
          if (quiet > SILENCE_MS) { conn.close(); shut('err.hostLeft'); return; }
          if (quiet > STALL_MS && !stalled) { stalled = true; h.stall?.(true); }
        }, 250);
        resolve({ isHost: false, room, id: msg.id, send, close });
        return;
      }
      if (msg.t === 'error') {
        if (!welcomed) fail(new Error(String(msg.key)));
        else shut(String(msg.key));
        return;
      }
      if (welcomed) h.msg(msg);
    });
    conn.on('close', () => {
      if (!welcomed) { fail(new Error('err.connect')); return; }
      shut('err.hostLeft');
    });
    conn.on('error', () => conn.close());
  }));
}

// Hosts the first empty world room or joins the first one that has a seat. Hosting is tried
// first: the broker refuses a taken id at once, while a message to an id nobody holds only fails
// after the broker's expiry (about 5 s), which used to keep the first visitor waiting (PS-02) and
// slowed down every host change (PS-11). h.host and h.guest are the handler sets for the two
// roles. Resolves { isHost, room, ... }.
export async function joinWorld(join, h) {
  await loadPeerJs();
  for (const room of ROOMS) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try { return await openHost(room, h.host); } catch (e) {
        if (e.message !== 'taken') throw e;
      }
      try { return await openGuest(room, join, h.guest); } catch (e) {
        if (e.message === 'err.full') break;
        // the host left between the two tries: take the room
        if (e.message === 'nohost') { await wait(100 + Math.random() * 300); continue; }
        // a host that just vanished may still hold its id at the broker for a moment
        if (attempt === 2) throw e;
        await wait(800 + Math.random() * 800);
      }
    }
  }
  throw new Error('err.full');
}
