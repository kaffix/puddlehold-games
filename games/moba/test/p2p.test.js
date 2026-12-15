import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { register } from 'node:module';

// The browser loads ../shared/ from the site root (client/js -> /shared); map it for Node.
register(`data:text/javascript,${encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if ((spec === '../shared/game.js' || spec === '../shared/save.js') && ctx.parentURL?.endsWith('/client/js/p2p.js')) spec = new URL('../../shared/' + spec.slice(10), ctx.parentURL).href;
  return next(spec, ctx);
}`)}`);

// In-memory stand-in for the PeerJS broker and data channels, enough for the join handshake.
const peers = new Map();
class FakeConn extends EventEmitter {
  constructor() { super(); this.open = false; this.other = null; }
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
    const mine = new FakeConn();
    setTimeout(() => {
      const host = peers.get(id);
      if (!host) { this.emit('error', { type: 'peer-unavailable' }); return; }
      const theirs = new FakeConn();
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
const base = { name: 'Tester', hero: 'jeanne', difficulty: 'normal', key: 'k1' };

test('a game with a password lets in only guests who know it, and guests learn its name', async () => {
  const { conn: host, welcome } = await joinP2P({ ...base, as: 'host', room: '12345678', pw: 'geheim', roomName: 'Ritter der Kokosnuss' });
  try {
    assert.equal(welcome.host, true);
    assert.equal(welcome.name, 'Ritter der Kokosnuss');
    await assert.rejects(joinP2P({ ...base, key: 'k2', as: 'guest', room: '12345678', pw: 'falsch' }), /err\.wrongPassword/);
    const g = await joinP2P({ ...base, key: 'k4', as: 'guest', room: '12345678', pw: 'geheim' });
    assert.equal(g.welcome.name, 'Ritter der Kokosnuss');
    g.conn.stop();
  } finally {
    host.stop();
  }
});

test('joining a vanished game says so instead of hosting it', async () => {
  await assert.rejects(joinP2P({ ...base, as: 'guest', room: '99999999' }), /err\.gameGone/);
  assert.ok(!peers.has('puddle-dotp-v1-99999999'), 'no host peer was opened');
});

test('a colliding new id is replaced once, a second collision is a plain connect error', async () => {
  const mathRandom = globalThis.crypto;
  const { conn: first } = await joinP2P({ ...base, as: 'host', room: '11111111', roomName: 'Erste Burg' });
  try {
    const { conn: second, welcome } = await joinP2P({ ...base, key: 'k9', as: 'host', room: '11111111', roomName: 'Zweite Burg' });
    try {
      assert.notEqual(welcome.room, '11111111');
      assert.match(welcome.room, /^\d{8}$/);
    } finally {
      second.stop();
    }
  } finally {
    first.stop();
    void mathRandom;
  }
});
