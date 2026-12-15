// Revision 11.11.2026, batch surv3, review fixes: hero names from the network (H1), the last one
// standing reloads (M1), what a guest does when the room closes (M2, M4), card picks and seats.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';

// The browser loads ../shared/ from the site root (client/js -> /shared); map it for Node.
register(`data:text/javascript,${encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec.startsWith('../shared/') && ctx.parentURL?.includes('/client/js/')) spec = new URL('../' + spec, ctx.parentURL).href;
  return next(spec, ctx);
}`)}`);

// In-memory stand-in for the PeerJS broker and data channels (as in p2p.test.js), which also
// records the options a peer was opened with.
const peers = new Map();
const opened = [];
class FakeConn extends EventEmitter {
  constructor(peer) { super(); this.peer = peer; this.open = false; this.other = null; }
  send(msg) { const o = this.other; if (this.open && o) setTimeout(() => o.emit('data', msg), 1); }
  close() { if (!this.open) return; this.open = false; this.emit('close'); this.other?.close(); }
}
class FakePeer extends EventEmitter {
  constructor(id, opts) {
    super();
    if (typeof id !== 'string') { opts = id; id = null; }
    opened.push(opts);
    this.id = id || `anon-${Math.random().toString(36).slice(2)}`;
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
globalThis.location = { search: '', hostname: 'puddlehold.com' };

const { joinRoom, tabKey } = await import('../client/js/net.js');
const { openPeer } = await import('../client/js/peer.js');
const { GuestView, afterRoomClosed } = await import('../client/js/view.js');
const { Game } = await import('../shared/game.js');
const { encodeSnapshot, decodeSnapshot } = await import('../shared/snapshot.js');
const { newKey, roomKey, seatTag, KEY_RE, TAG_RE } = await import('../shared/seat.js');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY_A = 'a'.repeat(32), KEY_B = 'b'.repeat(32);
// A reload: the tab's connection drops, a new one comes with the same seat key.
const drop = (g) => { g.conn.close(); g.close(); };

const { AWAY_HOLD } = await import('../shared/game.js');
const BAD_HEROES = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'nobody', 42, null];

// A raw connection that sends what it likes, as a modified client would.
async function rawGuest(room, join) {
  const peer = new FakePeer(null, {});
  await wait(5);
  const c = peer.connect(`puddlehold-survivor-v1-${room}`);
  const got = [];
  c.on('data', (m) => got.push(typeof m === 'string' ? JSON.parse(m) : m));
  await wait(10);
  c.send(JSON.stringify({ t: 'join', name: 'x', ...join }));
  await wait(30);
  return { c, got, peer };
}

test('H1: hero names that are not own heroes never reach the night (lobby)', async () => {
  const host = await joinRoom({ name: 'Host', hero: 'karl', as: 'host', room: 'h1lobby' }, {});
  try {
    for (const hero of BAD_HEROES) {
      const g = await rawGuest('h1lobby', { hero });
      assert.ok(g.got.some((m) => m.t === 'welcome'), `${hero} is let in as karl`);
      g.c.send(JSON.stringify({ t: 'hero', hero }));
    }
    await wait(30);
    assert.ok(host.members.every((m) => m.hero === 'karl'), JSON.stringify(host.members.map((m) => m.hero)));
    host.setHero('constructor');
    assert.equal(host.members[0].hero, 'karl');
    host.start();
    host.ticker?.stop();
    assert.equal(host.game.players.length, 1 + BAD_HEROES.length);
    for (let i = 0; i < 30; i++) host.game.step();
  } finally {
    host.close();
  }
});

test('H1: a bad hero name joining a running night does not break it', async () => {
  let closed = null;
  const host = await joinRoom({ name: 'Host', hero: 'karl', as: 'host', room: 'h1night' }, { onClose: (k) => { closed = k; } });
  try {
    host.start();
    host.ticker?.stop();
    for (let i = 0; i < 30; i++) host.game.step();
    for (const hero of BAD_HEROES) await rawGuest('h1night', { hero });
    assert.equal(host.game.players.length, 1 + BAD_HEROES.length);
    assert.ok(host.game.players.every((p) => p.s && p.hero === 'karl'));
    for (let i = 0; i < 30; i++) host.game.step();
    host.tick();
    assert.equal(closed, null, 'the room stays open');
    assert.equal(host.game.result, null);
  } finally {
    host.close();
  }
});

test('H1: Game.addPlayer refuses inherited names and leaves no half-made hero', () => {
  const g = new Game({ seed: 3 });
  g.addPlayer({ id: 'a', hero: 'karl' });
  for (const hero of ['constructor', '__proto__', 'toString']) assert.throws(() => g.addPlayer({ id: hero, hero }), /unknown hero/);
  assert.equal(g.players.length, 1);
  for (let i = 0; i < 10; i++) g.step();
});

test('M1: the last one standing reloads: the night waits for them, then ends', () => {
  const g = new Game({ seed: 5 });
  g.addPlayer({ id: 'host', hero: 'karl' });
  g.addPlayer({ id: 'p1', hero: 'karl' });
  for (let i = 0; i < 30; i++) g.step();
  const h = g.player('host');
  h.alive = false; h.ghost = true; h.grave = { x: 0, y: 0 };
  g.removePlayer('p1');
  g.step();
  assert.equal(g.result, null, 'still running while the guest reloads');
  assert.ok(g.rejoin('p1'));
  assert.equal(g.player('p1').alive, true);
  g.step();
  assert.equal(g.result, null);
  // gone for good: after AWAY_HOLD the night is lost
  g.removePlayer('p1');
  const t0 = g.t;
  while (!g.result && g.t - t0 < AWAY_HOLD + 2) g.step();
  assert.equal(g.result, 'loss');
  assert.ok(g.t - t0 >= AWAY_HOLD - 0.1);
});

test('M1: a hero who was already down when leaving does not hold the night', () => {
  const g = new Game({ seed: 5 });
  g.addPlayer({ id: 'host', hero: 'karl' });
  g.addPlayer({ id: 'p1', hero: 'karl' });
  for (let i = 0; i < 30; i++) g.step();
  for (const p of g.players) { p.alive = false; p.ghost = true; p.grave = { x: 0, y: 0 }; }
  g.removePlayer('p1');
  g.step();
  assert.equal(g.result, 'loss');
});

test('M2, M4: what a guest does when the room closes', () => {
  const view = new GuestView('p1');
  view.t = 120;
  assert.equal(afterRoomClosed('err.elsewhere', view, null), 'silent', 'the night goes on in another tab: no report');
  assert.equal(afterRoomClosed('err.elsewhere', null, null), 'silent');
  assert.equal(afterRoomClosed('err.hostLeft', null, null), 'menu', 'before the night: menu with the note');
  assert.equal(afterRoomClosed('err.hostLeft', view, null), 'cut', 'a running night: what was reached');
  assert.equal(afterRoomClosed('err.crash', view, null), 'cut');
  assert.equal(afterRoomClosed('err.full', view, null), 'menu');
  assert.equal(afterRoomClosed('err.hostLeft', view, { win: true }), 'end', 'the end message came: the end screen as it is');
  view.result = 'win';
  assert.equal(afterRoomClosed('err.hostLeft', view, null), 'end', 'decided night, end message lost: its outcome');
  assert.equal(view.summary().win, true);
  view.result = 'loss';
  assert.equal(afterRoomClosed('err.hostLeft', view, null), 'end');
  assert.equal(view.summary().win, false);
});

test('cards over the network: a card no longer on offer is not taken, a second pick changes nothing', async () => {
  const host = await joinRoom({ name: 'Host', hero: 'karl', as: 'host', room: 'pick2' }, {});
  try {
    const gu = await joinRoom({ name: 'Gast', hero: 'robin', as: 'guest', room: 'pick2', seat: null }, {});
    await wait(20);
    host.start();
    host.ticker?.stop();
    const p = host.game.player(gu.pid);
    p.pending = 1;
    host.game.levelUps(0);
    const offer = p.offer.map((c) => ({ ...c }));
    gu.pick(0, { kind: 'weapon', key: 'no-such-card' });
    await wait(20);
    assert.deepEqual(p.offer, offer, 'nothing taken, the offer stays');
    assert.equal(p.picks.length, 0);
    gu.pick(1, offer[1]);
    gu.pick(1, offer[1]);
    gu.pick(0, offer[0]);
    await wait(30);
    assert.equal(p.offer, null);
    assert.equal(p.pending, 0);
    assert.equal(p.picks.filter((c) => c.kind !== 'heal').length <= 1, true);
    if (offer[1].kind !== 'heal') assert.deepEqual(p.picks.at(-1), { kind: offer[1].kind, key: offer[1].key });
    gu.close();
  } finally {
    host.close();
  }
});

test('a seat key made for another room gets no seat here', async () => {
  const host = await joinRoom({ name: 'Host', hero: 'karl', as: 'host', room: 'seata' }, {});
  try {
    const g1 = await joinRoom({ name: 'Anna', hero: 'robin', as: 'guest', room: 'seata', seat: KEY_A }, {});
    await wait(20);
    host.start();
    host.ticker?.stop();
    const pid = g1.pid;
    drop(g1);
    await wait(20);
    // somebody who saw Anna's key for another room replays it here
    const other = await roomKey(KEY_A, 'seatb');
    const r = await rawGuest('seata', { hero: 'karl', seat: other });
    const w = r.got.find((m) => m.t === 'welcome');
    assert.ok(w);
    assert.notEqual(w.pid, pid);
    assert.equal(host.game.player(pid).gone, true, "Anna's hero stays hers");
    // the right room key does get it back
    const r2 = await rawGuest('seata', { hero: 'karl', seat: await roomKey(KEY_A, 'seata') });
    assert.equal(r2.got.find((m) => m.t === 'welcome').pid, pid);
  } finally {
    host.close();
  }
});

test('a wrong password is turned away before the seat key is looked at', async () => {
  const host = await joinRoom({ name: 'Host', hero: 'karl', as: 'host', room: 'pw2', pw: 'geheim' }, {});
  try {
    const r = await rawGuest('pw2', { hero: 'karl', pw: 'falsch', seat: await roomKey(KEY_A, 'pw2') });
    assert.ok(r.got.some((m) => m.t === 'error' && m.key === 'err.password'));
    assert.equal(host.seats.size, 0);
  } finally {
    host.close();
  }
});

test('the seat table stays bounded', async () => {
  const host = await joinRoom({ name: 'Host', hero: 'karl', as: 'host', room: 'many1' }, {});
  try {
    for (let i = 0; i < 70; i++) {
      const r = await rawGuest('many1', { hero: 'karl', seat: await roomKey(newKey(), 'many1') });
      r.c.close();
    }
    await wait(30);
    assert.ok(host.seats.size <= 64, `${host.seats.size}`);
  } finally {
    host.close();
  }
});
