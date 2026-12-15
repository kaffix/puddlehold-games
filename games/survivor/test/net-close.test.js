// An own close must free the room id at the broker (netfix, 11.11.2026). PeerJS 1.5.5 emits
// "disconnected" synchronously inside destroy(), before the peer counts as destroyed; a host that
// answered it with reconnect() signed its old id in again and stayed behind as a ghost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { register } from 'node:module';

// The browser loads ../shared/ from the site root (client/js -> /shared); map it for Node.
register(`data:text/javascript,${encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec.startsWith('../shared/') && ctx.parentURL?.includes('/client/js/')) spec = new URL('../' + spec, ctx.parentURL).href;
  return next(spec, ctx);
}`)}`);

// Broker and peers with the event order of PeerJS 1.5.5 (destroy -> disconnect -> "disconnected"
// -> cleanup -> destroyed), so a reconnect from the "disconnected" handler really comes back.
const broker = new Map();
const made = [];
class FakeConn extends EventEmitter {
  constructor() { super(); this.open = false; this.other = null; }
  send(msg) { const o = this.other; if (this.open && o) setTimeout(() => o.emit('data', msg), 1); }
  close() { if (!this.open) return; this.open = false; this.emit('close'); this.other?.close(); }
}
class FakePeer extends EventEmitter {
  constructor(id) {
    super();
    if (typeof id !== 'string') id = null;
    this.id = id || `anon-${Math.random().toString(36).slice(2)}`;
    this._destroyed = false;
    this._disconnected = false;
    this.reconnects = 0;
    this.conns = [];
    made.push(this);
    setTimeout(() => {
      if (broker.has(this.id)) { this.emit('error', { type: 'unavailable-id' }); return; }
      broker.set(this.id, this);
      this.emit('open', this.id);
    }, 1);
  }
  get destroyed() { return this._destroyed; }
  get disconnected() { return this._disconnected; }
  connect(id) {
    const mine = new FakeConn();
    this.conns.push(mine);
    setTimeout(() => {
      const host = broker.get(id);
      if (!host) { this.emit('error', { type: 'peer-unavailable' }); return; }
      const theirs = new FakeConn();
      host.conns.push(theirs);
      mine.other = theirs; theirs.other = mine;
      mine.open = theirs.open = true;
      host.emit('connection', theirs);
      mine.emit('open');
    }, 1);
    return mine;
  }
  off(ev, fn) { return fn ? super.off(ev, fn) : this.removeAllListeners(ev); }
  // the socket to the broker closes (own disconnect or lost network)
  disconnect() {
    if (this._disconnected) return;
    this._disconnected = true;
    if (broker.get(this.id) === this) broker.delete(this.id);
    this.emit('disconnected', this.id);
  }
  reconnect() {
    if (this._destroyed) throw new Error('This peer cannot reconnect to the server. It has already been destroyed.');
    if (!this._disconnected) return;
    this.reconnects++;
    this._disconnected = false;
    if (!broker.has(this.id)) broker.set(this.id, this);
  }
  destroy() {
    if (this._destroyed) return;
    this.disconnect();
    for (const c of this.conns) c.close();
    this._destroyed = true;
    this.emit('close');
  }
}
const pagehide = new Set();
globalThis.window = { Peer: FakePeer };
globalThis.addEventListener = (ev, fn) => { if (ev === 'pagehide') pagehide.add(fn); };
globalThis.removeEventListener = (ev, fn) => { if (ev === 'pagehide') pagehide.delete(fn); };
globalThis.location = { search: '', hostname: 'puddlehold.com' };

const gulpNet = await import('../client/gulp/net.js');
const svNet = await import('../client/js/net.js');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const lastPeer = () => made[made.length - 1];
const hidePage = () => { for (const fn of [...pagehide]) fn(); };
const gulpHandlers = {
  host: { join: () => 1, joined() {}, msg() {}, leave() {} },
  guest: { msg() {}, close() {}, stall() {} },
};
const GULP_ID = 'puddlehold-gulp-v2-w1';
const SV_ID = 'puddlehold-survivor-v1-netfix';

test('gulp host: own close frees the room id, no reconnect', async () => {
  broker.clear();
  const n = await gulpNet.joinWorld({ t: 'join', name: 'A' }, gulpHandlers);
  assert.equal(n.isHost, true);
  const peer = lastPeer();
  assert.equal(broker.get(GULP_ID), peer);
  n.close();
  assert.equal(peer.reconnects, 0);
  assert.equal(broker.has(GULP_ID), false);
  // a newcomer (or the guest taking the room over) gets the old id
  const next = await gulpNet.joinWorld({ t: 'join', name: 'B' }, gulpHandlers);
  assert.equal(next.isHost, true);
  assert.equal(next.room, 'w1');
  next.close();
});

test('gulp host: closing the page frees the room id too', async () => {
  broker.clear();
  const n = await gulpNet.joinWorld({ t: 'join', name: 'A' }, gulpHandlers);
  const peer = lastPeer();
  hidePage();
  assert.equal(peer.reconnects, 0);
  assert.equal(peer.destroyed, true);
  assert.equal(broker.has(GULP_ID), false);
  n.close(); // a later close after pagehide does nothing more
  assert.equal(peer.reconnects, 0);
});

test('gulp host: losing the broker without an own close still reconnects', async () => {
  broker.clear();
  const n = await gulpNet.joinWorld({ t: 'join', name: 'A' }, gulpHandlers);
  const peer = lastPeer();
  peer.disconnect();
  assert.equal(peer.reconnects, 1);
  assert.equal(broker.get(GULP_ID), peer);
  n.close();
  assert.equal(broker.has(GULP_ID), false);
});

test('gulp: a guest takes the room over after the host gave up', async () => {
  broker.clear();
  const host = await gulpNet.joinWorld({ t: 'join', name: 'A' }, gulpHandlers);
  let gone = null;
  const guest = await gulpNet.joinWorld({ t: 'join', name: 'B' }, { ...gulpHandlers, guest: { ...gulpHandlers.guest, close: (k) => { gone = k; } } });
  assert.equal(guest.isHost, false);
  host.close();
  await wait(20);
  assert.equal(gone, 'err.hostLeft');
  const taken = await gulpNet.joinWorld({ t: 'join', name: 'B' }, gulpHandlers);
  assert.equal(taken.isHost, true);
  assert.equal(taken.room, 'w1');
  taken.close();
});

test('survivor host: own close frees the room id, no reconnect', async () => {
  broker.clear();
  const host = await svNet.joinRoom({ room: 'netfix', as: 'host', name: 'A', hero: 'karl' }, {});
  const peer = host.peer;
  assert.equal(broker.get(SV_ID), peer);
  host.close();
  assert.equal(peer.reconnects, 0);
  assert.equal(broker.has(SV_ID), false);
  const again = await svNet.joinRoom({ room: 'netfix', as: 'host', name: 'B', hero: 'karl' }, {});
  assert.equal(again.isHost, true);
  again.close();
});

test('survivor host: closing the page frees the room id too', async () => {
  broker.clear();
  const host = await svNet.joinRoom({ room: 'netfix', as: 'host', name: 'A', hero: 'karl' }, {});
  const peer = host.peer;
  hidePage();
  assert.equal(peer.reconnects, 0);
  assert.equal(peer.destroyed, true);
  assert.equal(broker.has(SV_ID), false);
  assert.equal(pagehide.size, 0);
});

test('survivor host: losing the broker without an own close still reconnects', async () => {
  broker.clear();
  const host = await svNet.joinRoom({ room: 'netfix', as: 'host', name: 'A', hero: 'karl' }, {});
  const peer = host.peer;
  peer.disconnect();
  assert.equal(peer.reconnects, 1);
  assert.equal(broker.get(SV_ID), peer);
  host.close();
  assert.equal(broker.has(SV_ID), false);
});
