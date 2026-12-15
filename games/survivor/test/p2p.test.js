import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { register } from 'node:module';

// The browser loads ../shared/ from the site root (client/js -> /shared); map it for Node.
register(`data:text/javascript,${encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec.startsWith('../shared/') && ctx.parentURL?.endsWith('/client/js/net.js')) spec = new URL('../' + spec, ctx.parentURL).href;
  return next(spec, ctx);
}`)}`);

// In-memory stand-in for the PeerJS broker and data channels, enough for the join handshake.
const peers = new Map();
class FakeConn extends EventEmitter {
  constructor(peer) { super(); this.peer = peer; this.open = false; this.other = null; }
  send(msg) { const o = this.other; if (this.open && o) setTimeout(() => o.emit('data', msg), 1); }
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
globalThis.window = { Peer: FakePeer };
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.location = { search: '' };

const { joinRoom } = await import('../client/js/net.js');
const base = { name: 'Tester', hero: 'karl' };
const lobbyOf = () => { const h = { last: null, onLobby: (m) => { h.last = m; } }; return h; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('a game with a password lets in only guests who know it', async () => {
  const host = await joinRoom({ ...base, as: 'host', room: '12345678', pw: 'geheim', title: 'Ritter der Kokosnuss' }, {});
  try {
    assert.equal(host.isHost, true);
    assert.deepEqual(host.roomState(), { room: '12345678', name: 'Ritter der Kokosnuss', n: 1, max: 8, lock: true, run: false, mode: 'coop' });
    await assert.rejects(joinRoom({ ...base, as: 'guest', room: '12345678', pw: 'falsch' }, {}), /err\.password/);
    await assert.rejects(joinRoom({ ...base, as: 'guest', room: '12345678' }, {}), /err\.password/);
    const h = lobbyOf();
    const g = await joinRoom({ ...base, as: 'guest', room: '12345678', pw: 'geheim' }, h);
    await wait(20);
    assert.equal(h.last.title, 'Ritter der Kokosnuss');
    assert.equal(host.roomState().n, 2);
    host.setTitle('Rostige Rübe');
    await wait(20);
    assert.equal(h.last.title, 'Rostige Rübe');
    g.close();
  } finally {
    host.close();
  }
});

test('the host chooses the seats; the door closes there and the list shows the mode', async () => {
  const host = await joinRoom({ ...base, as: 'host', room: '13571357', title: 'Kleine Runde', max: 2, daily: true }, {});
  try {
    assert.equal(host.roomState().max, 2);
    assert.equal(host.roomState().mode, 'dailyg');
    const g = await joinRoom({ ...base, as: 'guest', room: '13571357' }, {});
    await assert.rejects(joinRoom({ ...base, as: 'guest', room: '13571357' }, {}), /err\.full/);
    g.close();
  } finally {
    host.close();
  }
});

test('an open game takes anyone; a vanished game says so; a taken id is reported', async () => {
  const host = await joinRoom({ ...base, as: 'host', room: '87654321', title: 'Matschige Mühle' }, {});
  try {
    const g = await joinRoom({ ...base, as: 'guest', room: '87654321', pw: 'egal' }, {});
    g.close();
    await assert.rejects(joinRoom({ ...base, as: 'host', room: '87654321' }, {}), /taken/);
    await assert.rejects(joinRoom({ ...base, as: 'guest', room: '11111111' }, {}), /err\.gameGone/);
  } finally {
    host.close();
  }
});

test('a daily group night carries seed and handicap to every player', async () => {
  const { daily } = await import('../shared/daily.js');
  const d = daily();
  const host = await joinRoom({ ...base, as: 'host', room: '24682468', title: 'Tagesrunde', daily: true }, {});
  try {
    const h = lobbyOf();
    let started = null;
    h.onStart = (m) => { started = m; };
    const g = await joinRoom({ ...base, as: 'guest', room: '24682468' }, h);
    await wait(20);
    assert.deepEqual(h.last.daily, { day: d.day, mod: d.mod });
    host.start();
    await wait(20);
    assert.equal(host.game.seed, d.seed);
    assert.equal(host.game.modKey, d.mod);
    assert.deepEqual(started.daily, { day: d.day, mod: d.mod });
    host.ticker?.stop();
    g.close();
  } finally {
    host.close();
  }
  const plain = await joinRoom({ ...base, as: 'host', room: '13571357', title: 'Normal' }, {});
  try {
    assert.equal(plain.lobbyMsg().daily, null);
    plain.setDaily(true);
    assert.equal(plain.lobbyMsg().daily.mod, d.mod);
  } finally {
    plain.close();
  }
});
