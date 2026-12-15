import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { register } from 'node:module';

// The browser loads ../shared/ beside js/ (client/js -> /shared); map it for Node.
register(`data:text/javascript,${encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec === '../shared/game.js' && ctx.parentURL?.endsWith('/client/js/net.js')) spec = new URL('../../shared/game.js', ctx.parentURL).href;
  return next(spec, ctx);
}`)}`);

// In-memory stand-in for the PeerJS broker and data channels, enough for the join handshake.
const peers = new Map();
class FakeConn extends EventEmitter {
  constructor(peer) { super(); this.peer = peer; this.open = false; this.other = null; }
  send(msg) { const o = this.other; if (this.open && o) setTimeout(() => o.emit('data', JSON.parse(JSON.stringify(msg))), 1); }
  close() { if (!this.open) return; this.open = false; this.emit('close'); this.other?.close(); }
}
class FakePeer extends EventEmitter {
  constructor(id) {
    super();
    this.id = typeof id === 'string' ? id : `anon-${Math.random().toString(36).slice(2)}`;
    this.destroyed = false;
    this.conns = [];
    setTimeout(() => {
      if (peers.has(this.id)) { this.emit('error', { type: 'unavailable-id' }); return; }
      peers.set(this.id, this);
      this.emit('open', this.id);
    }, 1);
  }
  connect(id) {
    const mine = new FakeConn(this);
    this.conns.push(mine);
    setTimeout(() => {
      const host = peers.get(id);
      if (!host) { this.emit('error', { type: 'peer-unavailable' }); return; }
      const theirs = new FakeConn(host);
      mine.other = theirs; theirs.other = mine;
      mine.open = theirs.open = true;
      host.emit('connection', theirs);
      mine.emit('open');
    }, 1);
    return mine;
  }
  off(ev, fn) { return fn ? super.off(ev, fn) : this.removeAllListeners(ev); }
  // Like PeerJS: destroy closes this peer's connections at once.
  destroy() { this.destroyed = true; peers.delete(this.id); for (const c of this.conns) c.close(); }
  reconnect() {}
}
globalThis.window = { Peer: FakePeer, addEventListener() {}, removeEventListener() {} };
globalThis.location = { search: '' };

const { joinP2P, hostP2P } = await import('../client/js/net.js');
const base = { name: 'Tester', fac: 'kingdom' };

test('p2p: a game with a password lets in only guests who know it', async () => {
  const { conn: host, welcome } = await hostP2P({ ...base, gameName: 'Ritter der Kokosnuss', pw: 'geheim' });
  try {
    assert.match(welcome.room, /^\d{8}$/);
    assert.equal(welcome.name, 'Ritter der Kokosnuss');
    assert.equal(welcome.lock, true);
    const room = welcome.room;
    await assert.rejects(joinP2P({ ...base, room, pw: 'falsch' }), /err\.password/);
    await assert.rejects(joinP2P({ ...base, room }), /err\.password/);
    assert.equal(host.game.players.size, 1);
    const g = await joinP2P({ ...base, room, pw: 'geheim' });
    assert.equal(g.welcome.name, 'Ritter der Kokosnuss');
    assert.equal(g.welcome.lock, true);
    assert.equal(host.game.players.size, 2);
    assert.deepEqual(host.roomState(), { room, name: 'Ritter der Kokosnuss', n: 2, max: 8, lock: true, run: false, mode: 'battle' });
    // A new name (worker refused the old one) reaches the guest.
    const renamed = new Promise((r) => { g.conn.onMsg = (m) => { if (m.t === 'room') r(m.name); }; });
    host.setName('Rostige Rübe');
    assert.equal(await renamed, 'Rostige Rübe');
    g.conn.stop();
  } finally {
    host.stop();
  }
});

test('p2p: an open game takes anyone; a vanished game says so', async () => {
  const { conn: host, welcome } = await hostP2P({ ...base, gameName: 'Matschige Mühle' });
  try {
    assert.equal(welcome.lock, false);
    const g = await joinP2P({ ...base, room: welcome.room, pw: 'egal' });
    assert.equal(g.welcome.name, 'Matschige Mühle');
    g.conn.stop();
    await assert.rejects(joinP2P({ ...base, room: '99999999' }), /err\.gone/);
    await assert.rejects(joinP2P({ ...base, room: '99999999', rejoin: 'x' }), /err\.rejoin/);
  } finally {
    host.stop();
  }
});

test('p2p: the seats and mode from the lobby limit the room and go into the list', async () => {
  const { conn: host, welcome } = await hostP2P({ ...base, gameName: 'Krumme Gans', mode: 'battle', max: 2 });
  try {
    const g = await joinP2P({ ...base, room: welcome.room });
    await assert.rejects(joinP2P({ ...base, room: welcome.room }), /err\.roomFull/);
    assert.deepEqual(host.roomState(), { room: welcome.room, name: 'Krumme Gans', n: 2, max: 2, lock: false, run: false, mode: 'battle' });
    g.conn.stop();
  } finally {
    host.stop();
  }
});

test('host loop builds no snapshot while a guest link is backed up, and keeps its events', async () => {
  const { HostLoop } = await import('../client/js/net.js');
  let built = 0;
  const game = {
    phase: 'play', starting: false,
    advance() {},
    drainEvents() { return [{ k: 'hit' }]; },
    // building a snapshot hands out one-time state, so count every build
    snapshot() { built++; return { t: 's', n: built }; },
    eventsFor(_pid, ev) { return ev; },
  };
  const loop = new HostLoop(game, () => ({ stop() {} }));
  const got = [];
  let ready = false;
  loop.add('p1', (m) => got.push(m), 1000, () => ready);
  loop.tick(); loop.tick();
  assert.equal(built, 0);
  assert.equal(got.length, 0);
  ready = true;
  loop.tick();
  assert.equal(built, 1);
  assert.equal(got.length, 1);
  assert.equal(got[0].ev.length, 3);
});

test('p2p: a guest with another build is turned away; without a build on either side nothing is compared', async () => {
  const page = (build) => { globalThis.document = { querySelector: () => (build ? { content: build } : null) }; };
  page('aaa111');
  const { conn: host, welcome } = await hostP2P({ ...base, gameName: 'Neue Mühle' });
  try {
    const room = welcome.room;
    page('bbb222');
    await assert.rejects(joinP2P({ ...base, room }), /err\.version/);
    page('aaa111');
    const same = await joinP2P({ ...base, room });
    page(null);
    const local = await joinP2P({ ...base, room });
    assert.equal(host.game.players.size, 3);
    same.conn.stop();
    local.conn.stop();
  } finally {
    host.stop();
    delete globalThis.document;
  }
});
