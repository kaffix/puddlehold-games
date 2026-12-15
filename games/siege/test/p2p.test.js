import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { register } from 'node:module';

// The browser loads ../shared/ from the site root (client/js -> /shared); map it for Node.
register(`data:text/javascript,${encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec === '../shared/game.js' && ctx.parentURL?.endsWith('/client/js/p2p.js')) spec = new URL('../../shared/game.js', ctx.parentURL).href;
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
    setTimeout(() => {
      if (peers.has(this.id)) { this.emit('error', { type: 'unavailable-id' }); return; }
      peers.set(this.id, this);
      this.emit('open', this.id);
    }, 1);
  }
  connect(id) {
    const mine = new FakeConn(this);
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
  destroy() { this.destroyed = true; peers.delete(this.id); }
  reconnect() {}
}
globalThis.window = { Peer: FakePeer, addEventListener() {}, removeEventListener() {} };
globalThis.location = { search: '' };

const { joinP2P } = await import('../client/js/p2p.js');
const base = { name: 'Tester', hero: 'jeanne', difficulty: 'normal', mutators: [], key: 'k1' };

test('a game with a password lets in only guests who know it', async () => {
  const { conn: host, welcome } = await joinP2P({ ...base, as: 'host', room: '12345678', pw: 'geheim', title: 'Ritter der Kokosnuss' });
  try {
    assert.equal(welcome.host, true);
    assert.equal(welcome.title, 'Ritter der Kokosnuss');
    await assert.rejects(joinP2P({ ...base, key: 'k2', as: 'guest', room: '12345678', pw: 'falsch' }), /err\.password/);
    await assert.rejects(joinP2P({ ...base, key: 'k3', as: 'guest', room: '12345678' }), /err\.password/);
    const g = await joinP2P({ ...base, key: 'k4', as: 'guest', room: '12345678', pw: 'geheim' });
    assert.equal(g.welcome.title, 'Ritter der Kokosnuss');
    assert.equal(host.game.players.size, 2);
    // A new name reaches the guest.
    const renamed = new Promise((r) => { g.conn.onTitle = r; });
    host.setTitle('Rostige Rübe');
    assert.equal(await renamed, 'Rostige Rübe');
    g.conn.stop();
  } finally {
    host.stop();
  }
});

test('an open game takes anyone; a vanished game says so; a taken id is reported', async () => {
  const { conn: host } = await joinP2P({ ...base, as: 'host', room: '87654321', title: 'Matschige Mühle' });
  try {
    const g = await joinP2P({ ...base, key: 'k5', as: 'guest', room: '87654321', pw: 'egal' });
    assert.equal(g.welcome.title, 'Matschige Mühle');
    g.conn.stop();
    await assert.rejects(joinP2P({ ...base, as: 'host', room: '87654321' }), /taken/);
    await assert.rejects(joinP2P({ ...base, as: 'guest', room: '11111111' }), /err\.gameGone/);
  } finally {
    host.stop();
  }
});

test('a guest with another build is turned away; without a build on either side nothing is compared', async () => {
  const page = (build) => { globalThis.document = { querySelector: () => (build ? { content: build } : null) }; };
  page('aaa111');
  const { conn: host } = await joinP2P({ ...base, as: 'host', room: '24681357', title: 'Neue Mühle' });
  try {
    page('bbb222');
    await assert.rejects(joinP2P({ ...base, key: 'k6', as: 'guest', room: '24681357' }), /err\.version/);
    page('aaa111');
    const same = await joinP2P({ ...base, key: 'k7', as: 'guest', room: '24681357' });
    page(null);
    const local = await joinP2P({ ...base, key: 'k8', as: 'guest', room: '24681357' });
    assert.equal(host.game.players.size, 3);
    same.conn.stop();
    local.conn.stop();
  } finally {
    host.stop();
    delete globalThis.document;
  }
});
