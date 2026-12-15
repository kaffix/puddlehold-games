// Follow-up to the second security review: the hold time is spent once per hero, departed heroes and
// seats stay bounded, a guest sees the time-up ending, card picks never take a foreign card, and a
// wrong password costs no hashing.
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

const { joinRoom } = await import('../client/js/net.js');
const { GuestView } = await import('../client/js/view.js');
const { Game } = await import('../shared/game.js');
const { encodeSnapshot, decodeSnapshot } = await import('../shared/snapshot.js');

const { AWAY_HOLD, MAX_GONE, DT } = await import('../shared/game.js');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const key = (i) => i.toString(16).padStart(32, '0');
const drop = (g) => { g.conn.close(); g.close(); };
const steps = (g, sec) => { for (let i = 0; i < Math.round(sec / DT); i++) g.step(); };

// Two heroes, the first fallen: the second is the last one standing.
function lastStanding() {
  const g = new Game({ seed: 11 });
  g.addPlayer({ id: 'p0', hero: 'karl' });
  g.addPlayer({ id: 'p1', hero: 'robin' });
  const a = g.player('p0');
  a.alive = false; a.ghost = true; a.hp = 0; a.grave = { x: 0, y: 0 };
  return g;
}

test('the hold time is spent once: leaving and coming back again does not keep a lost night open', () => {
  const g = lastStanding();
  const p = g.player('p1');
  let away = 0;
  for (let i = 0; i < 40 && !g.result; i++) {
    g.removePlayer('p1');
    steps(g, 4); away += 4;
    if (g.result) break;
    g.rejoin('p1');
    p.invulnT = 1e9; // enemies are not what this test is about
    steps(g, 1);
  }
  assert.equal(g.result, 'loss');
  assert.ok(away <= AWAY_HOLD + 4 + 1, `held for ${away} s of absence in all`);
});

test('one reload still keeps the night open and the hero comes back alive', () => {
  const g = lastStanding();
  const p = g.player('p1');
  g.removePlayer('p1');
  steps(g, 10);
  assert.equal(g.result, null);
  assert.equal(g.rejoin('p1'), p);
  assert.equal(p.alive, true);
  steps(g, 1);
  assert.equal(g.result, null);
  // what is left of the hold time is what was not used up
  assert.ok(p.holdLeft > AWAY_HOLD - 10.5 && p.holdLeft < AWAY_HOLD - 9.5);
});

test('a hero who left with the hold used up does not keep the night open', () => {
  const g = lastStanding();
  g.player('p1').holdLeft = 0;
  g.removePlayer('p1');
  g.step();
  assert.equal(g.result, 'loss');
});

test('departed heroes are bounded: no kills first, then past the hold time, then the oldest', () => {
  const g = new Game({ seed: 3 });
  g.addPlayer({ id: 'h', hero: 'karl' });
  g.addPlayer({ id: 'k', hero: 'karl' });
  g.player('k').kills = 40;
  g.removePlayer('k');
  g.t = 100; // k is out of its hold time
  for (let i = 0; i < 60; i++) {
    g.addPlayer({ id: `x${i}`, hero: 'karl' });
    const dropped = g.removePlayer(`x${i}`);
    g.t += 30;
    assert.ok(g.players.filter((q) => q.gone).length <= MAX_GONE);
    for (const id of dropped) assert.equal(g.player(id), null);
  }
  assert.ok(g.player('k'), 'the guest with kills stays in the summary');
  assert.equal(g.summary().players.find((q) => q.id === 'k').kills, 40);
  // all with kills: the oldest goes
  const h = new Game({ seed: 3 });
  h.addPlayer({ id: 'h', hero: 'karl' });
  for (let i = 0; i < MAX_GONE + 1; i++) { h.addPlayer({ id: `y${i}`, hero: 'karl' }); h.player(`y${i}`).kills = 1; h.removePlayer(`y${i}`); h.t += 30; }
  assert.equal(h.player('y0'), null);
  assert.ok(h.player('y1') && h.player(`y${MAX_GONE}`));
  // a hero in its hold time is spared while others can go
  const w = new Game({ seed: 3 });
  w.addPlayer({ id: 'h', hero: 'karl' });
  for (let i = 0; i < MAX_GONE; i++) { w.addPlayer({ id: `z${i}`, hero: 'karl' }); w.removePlayer(`z${i}`); w.t += 30; }
  w.addPlayer({ id: 'new', hero: 'karl' });
  w.player('z0').holdLeft = 1e9; w.player('z0').away.left = 1e9; // z0 is holding
  w.removePlayer('new');
  assert.ok(w.player('z0'), 'the one in its hold time stays');
  assert.equal(w.player('z1'), null, 'the oldest other one goes');
});

test('1000 join-and-leave cycles leave 16 departed heroes at most, a small snapshot and the guest with kills', async () => {
  const host = await joinRoom({ name: 'Host', hero: 'karl', as: 'host', room: 'flood1' }, {});
  try {
    const anna = await joinRoom({ name: 'Anna', hero: 'robin', as: 'guest', room: 'flood1', seat: key(100000) }, {});
    await wait(20);
    host.start();
    host.ticker?.stop();
    const pid = anna.pid;
    host.game.player(pid).kills = 55;
    drop(anna);
    await wait(10);
    host.game.t += 40; // Anna's hold time is over
    for (let i = 1; i <= 1000; i++) {
      const g = await joinRoom({ name: 'X', hero: 'karl', as: 'guest', room: 'flood1', seat: key(i) }, {});
      drop(g);
      if (i % 50 === 0) host.game.t += 30;
    }
    await wait(20);
    const players = host.game.players;
    assert.ok(players.filter((p) => p.gone).length <= MAX_GONE, `${players.length} heroes in the night`);
    const size = encodeSnapshot(host.game, host.pid, []).byteLength;
    assert.ok(size < 6000, `the snapshot head stays small (${size} bytes)`);
    assert.ok(host.seats.size <= 64);
    // no seat points to a hero that is no longer there
    for (const id of host.seats.values()) assert.ok(host.game.player(id), `seat of ${id} without a hero`);
    assert.equal(host.game.summary().players.find((p) => p.id === pid)?.kills, 55, 'Anna stays in the summary');
    // Anna reloads after all that and gets her own hero back
    const again = await joinRoom({ name: 'Anna', hero: 'robin', as: 'guest', room: 'flood1', seat: key(100000) }, {});
    await wait(20);
    assert.equal(again.pid, pid);
    assert.equal(host.game.player(pid).kills, 55);
    assert.equal(host.game.player(pid).gone, false);
    again.close();
  } finally {
    host.close();
  }
});

test('a seat of a connected member is never pushed out, a new key needs a place first', async () => {
  const host = await joinRoom({ name: 'Host', hero: 'karl', as: 'host', room: 'seats1' }, {});
  try {
    const anna = await joinRoom({ name: 'Anna', hero: 'robin', as: 'guest', room: 'seats1', seat: key(7) }, {});
    await wait(20);
    for (let i = 1; i <= 63; i++) host.seats.set(`${i}`.padStart(24, 'a'), `old${i}`);
    host.claimSeat('f'.repeat(24), 'pNew');
    assert.equal(host.seats.size, 64);
    assert.ok([...host.seats.values()].includes(anna.pid), 'the connected guest keeps the seat');
    // an existing tag is only updated
    const first = [...host.seats.keys()][1];
    host.claimSeat(first, 'other');
    assert.equal(host.seats.get(first), 'other');
    assert.equal(host.seats.size, 64);
    anna.close();
  } finally {
    host.close();
  }
});

test('a guest who sees the host vanish after a time-up shows the time ending, not a plain loss', () => {
  const g = new Game({ seed: 5 });
  g.addPlayer({ id: 'p0', hero: 'karl' });
  g.addPlayer({ id: 'p1', hero: 'robin' });
  g.end('loss', 'time');
  const v = new GuestView('p1');
  v.apply(decodeSnapshot(encodeSnapshot(g, 'p1', [])));
  assert.equal(v.summary().timeUp, true);
  // everybody fallen: a plain loss
  const h = new Game({ seed: 5 });
  h.addPlayer({ id: 'p0', hero: 'karl' });
  h.addPlayer({ id: 'p1', hero: 'robin' });
  for (const p of h.players) { p.alive = false; p.ghost = true; }
  h.end('loss');
  const w = new GuestView('p1');
  w.apply(decodeSnapshot(encodeSnapshot(h, 'p1', [])));
  assert.equal(w.summary().timeUp, false);
});

test('with two open picks, a pick for a card that is not on offer takes nothing', () => {
  const g = new Game({ seed: 11 });
  g.addPlayer({ id: 'p0', hero: 'karl' });
  const p = g.player('p0');
  p.pending = 2;
  for (let i = 0; i < 5 && !p.offer; i++) g.step();
  assert.ok(p.offer);
  const first = { kind: p.offer[0].kind, key: p.offer[0].key };
  assert.equal(g.choose('p0', 0, first), true);
  assert.equal(p.pending, 1);
  assert.equal(p.picks.length, 1);
  // a level-up in between; the second offer is drawn
  p.pending++;
  for (let i = 0; i < 5 && !p.offer; i++) g.step();
  assert.ok(p.offer, 'second offer open');
  const picks = p.picks.length, pending = p.pending;
  const onOffer = (c) => p.offer.some((o) => o.kind === c.kind && o.key === c.key);
  // a stale message for the first card, or one for something never offered, must not pick anything else
  const stale = [first, { kind: 'weapon', key: 'no-such-card' }, { kind: 'passive', key: 'no-such-card' }];
  for (const c of stale) {
    if (onOffer(c)) continue;
    assert.equal(g.choose('p0', 0, c), false);
    assert.equal(p.picks.length, picks);
    assert.equal(p.pending, pending);
    assert.ok(p.offer, 'the offer stays open');
  }
  // the card it names is the card it gets, wherever it stands
  const last = p.offer.length - 1;
  const want = { kind: p.offer[last].kind, key: p.offer[last].key };
  assert.equal(g.choose('p0', 0, want), true);
  assert.deepEqual(p.picks.at(-1), want);
});

test('a wrong password is turned away before any hash is computed', async () => {
  const host = await joinRoom({ name: 'Host', hero: 'karl', as: 'host', room: 'hash1', pw: 'geheim' }, {});
  const subtle = globalThis.crypto.subtle, real = subtle.digest;
  let calls = 0;
  subtle.digest = function (...a) { calls++; return real.apply(this, a); };
  // a bare client: no hashing of its own, so every call counted is the host's
  const ask = (pw) => new Promise((resolve) => {
    const conn = new FakePeer().connect('puddlehold-survivor-v1-hash1');
    const got = [];
    conn.on('data', (m) => got.push(String(m)));
    conn.on('open', () => conn.send(JSON.stringify({ t: 'join', name: 'Eve', hero: 'karl', pw, seat: 'c'.repeat(32) })));
    setTimeout(() => { resolve(got); conn.close(); }, 60);
  });
  try {
    const bad = await ask('falsch');
    assert.ok(bad.some((m) => m.includes('err.password')), 'told the password is wrong');
    assert.equal(calls, 0, 'no hash for a wrong password');
    const none = await ask(undefined);
    assert.ok(none.some((m) => m.includes('err.password')));
    assert.equal(calls, 0);
    // control: the right password does reach the hash, so the count above means something
    const ok = await ask('geheim');
    assert.ok(ok.some((m) => m.includes('welcome')));
    assert.ok(calls > 0);
  } finally {
    subtle.digest = real;
    host.close();
  }
});
