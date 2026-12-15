// Revision 11.11.2026, batch surv3: coming back after a reload (SV-08), the host gone (SV-14),
// picking a card after a new draw, the broker switch and the page's connection list (X-18, X-20).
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
const { GuestView } = await import('../client/js/view.js');
const { Game } = await import('../shared/game.js');
const { encodeSnapshot, decodeSnapshot } = await import('../shared/snapshot.js');
const { newKey, roomKey, seatTag, KEY_RE, TAG_RE } = await import('../shared/seat.js');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY_A = 'a'.repeat(32), KEY_B = 'b'.repeat(32);
// A reload: the tab's connection drops, a new one comes with the same seat key.
const drop = (g) => { g.conn.close(); g.close(); };

function group(n) {
  const g = new Game({ seed: 11 });
  for (let i = 0; i < n; i++) g.addPlayer({ id: `p${i}`, hero: 'karl' });
  return g;
}

test('seat keys: a host sees a key for its own room only and keeps a short tag of it', async () => {
  const k = newKey();
  assert.match(k, KEY_RE);
  const a = await roomKey(k, 'room1'), b = await roomKey(k, 'room2');
  assert.match(a, KEY_RE);
  assert.notEqual(a, b);
  assert.notEqual(a, k);
  assert.equal(await roomKey(k, 'room1'), a);
  const tag = await seatTag(a);
  assert.match(tag, TAG_RE);
  assert.notEqual(tag, await seatTag(b));
  for (const bad of [null, '', 'xyz', 'A'.repeat(32), `${'a'.repeat(31)}g`, 42, { length: 32 }]) {
    assert.equal(await roomKey(bad, 'room1'), null);
    assert.equal(await seatTag(bad), null);
  }
});

test('the tab keeps its seat key for its whole life; a broken one is replaced', () => {
  const box = new Map();
  const storage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
  const k = tabKey(storage);
  assert.match(k, KEY_RE);
  assert.equal(tabKey(storage), k);
  box.set('survivor.seat', 'not a key');
  const k2 = tabKey(storage);
  assert.match(k2, KEY_RE);
  assert.notEqual(k2, 'not a key');
  // blocked storage: a fresh key each time, so nobody shares a seat
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.notEqual(tabKey(blocked), tabKey(blocked));
});

test('a guest who left and comes back gets the same hero: level, kills and cards stay', () => {
  const g = group(3);
  const p = g.player('p1');
  for (let i = 0; i < 60; i++) g.step();
  p.level = 7; p.kills = 120; p.pending = 2;
  const weapons = p.weapons.map((w) => w.key);
  g.removePlayer('p1');
  assert.equal(p.gone, true);
  const back = g.rejoin('p1');
  assert.equal(back, p);
  assert.equal(p.gone, false);
  assert.equal(p.alive, true);
  assert.equal(p.level, 7);
  assert.equal(p.kills, 120);
  assert.equal(p.pending, 2);
  assert.deepEqual(p.weapons.map((w) => w.key), weapons);
  assert.ok(p.invulnT > 0 && p.invulnT <= 3);
  // one hero, no second entry marked as left
  const sum = g.summary().players;
  assert.equal(sum.length, 3);
  assert.equal(sum.filter((q) => q.gone).length, 0);
  assert.equal(g.rejoin('p1'), null, 'only a hero that left can come back');
  assert.equal(g.rejoin('nobody'), null);
});

test('who had fallen stays fallen after a reload: a ghost at the same grave', () => {
  const g = group(2);
  for (let i = 0; i < 30; i++) g.step();
  const p = g.player('p1');
  p.hp = 0;
  p.alive = false; p.ghost = true; p.grave = { x: 3, y: 4 };
  g.removePlayer('p1');
  g.rejoin('p1');
  assert.equal(p.alive, false);
  assert.equal(p.ghost, true);
  assert.deepEqual(p.grave, { x: 3, y: 4 });
  assert.equal(p.invulnT, 0);
});

test('a returning hero whose slot was taken meanwhile gets a free one; a full night says no', () => {
  const g = group(8);
  for (let i = 0; i < 30; i++) g.step();
  g.removePlayer('p3');
  g.addPlayer({ id: 'late', hero: 'karl' }); // takes slot 3
  assert.throws(() => g.rejoin('p3'), /full/);
  g.removePlayer('p5');
  const p = g.rejoin('p3');
  assert.equal(p.slot, 5);
  assert.equal(new Set(g.players.filter((q) => !q.gone).map((q) => q.slot)).size, 8);
});

test('after a new draw the guest gets the card it saw, not the one now at that place', () => {
  const g = group(2);
  const p = g.player('p1');
  p.pending = 1;
  for (let i = 0; i < 3 && !p.offer; i++) g.step();
  assert.ok(p.offer, 'an offer is open');
  const seen = p.offer.map((c) => ({ ...c }));
  // the host draws the offer anew (a chest) until the seen first card moved or is gone
  let tries = 0;
  do { g.rerollOffer(p); tries++; } while (tries < 50 && p.offer[0].kind === seen[0].kind && p.offer[0].key === seen[0].key);
  const at = p.offer.findIndex((c) => c.kind === seen[0].kind && c.key === seen[0].key);
  const before = p.picks.length;
  const ok = g.choose('p1', 0, { kind: seen[0].kind, key: seen[0].key });
  if (at < 0) {
    assert.equal(ok, false, 'a card no longer on offer is not taken');
    assert.equal(p.picks.length, before);
    assert.ok(p.offer, 'the offer stays open');
  } else {
    assert.equal(ok, true);
    assert.deepEqual(p.picks.at(-1), { kind: seen[0].kind, key: seen[0].key });
  }
  // the place in the list still works for the solo game
  p.pending = 1;
  for (let i = 0; i < 3 && !p.offer; i++) g.step();
  const first = { ...p.offer[0] };
  assert.equal(g.choose('p1', 0), true);
  assert.equal(p.picks.at(-1)?.key ?? first.key, first.key);
});

test('a card named by key reaches the host over the network', async () => {
  const host = await joinRoom({ name: 'Host', hero: 'karl', as: 'host', room: 'pick1' }, {});
  try {
    const gu = await joinRoom({ name: 'Gast', hero: 'robin', as: 'guest', room: 'pick1', seat: null }, {});
    await wait(20);
    host.start();
    host.ticker?.stop();
    const p = host.game.player(gu.pid);
    p.pending = 1;
    host.game.levelUps(0);
    const card = { ...p.offer[2] };
    // the guest still sees the old list where the card was third; the host moved it to the front
    p.offer = [p.offer[2], p.offer[0], p.offer[1]];
    gu.pick(2, card);
    await wait(20);
    assert.equal(p.offer, null);
    assert.deepEqual(p.picks.at(-1), { kind: card.kind, key: card.key });
    gu.close();
  } finally {
    host.close();
  }
});

test('reloading in a running night brings the guest back to the same hero; others stay newcomers', async () => {
  const host = await joinRoom({ name: 'Host', hero: 'karl', as: 'host', room: 'back1' }, {});
  try {
    const g1 = await joinRoom({ name: 'Anna', hero: 'robin', as: 'guest', room: 'back1', seat: KEY_A }, {});
    await wait(20);
    host.start();
    host.ticker?.stop();
    const pid = g1.pid;
    const hero = host.game.player(pid);
    hero.level = 9; hero.kills = 77;
    drop(g1);
    await wait(20);
    assert.equal(hero.gone, true);
    assert.equal(host.members.length, 1);
    const g2 = await joinRoom({ name: 'Anna', hero: 'jeanne', as: 'guest', room: 'back1', seat: KEY_A }, {});
    await wait(20);
    assert.equal(g2.pid, pid, 'same seat, same id');
    assert.equal(host.game.player(pid), hero);
    assert.equal(hero.gone, false);
    assert.equal(hero.hero, 'robin', 'the hero of the night, not a new pick');
    assert.equal(hero.level, 9);
    assert.equal(hero.kills, 77);
    assert.equal(host.game.players.length, 2, 'no second entry');
    assert.equal(host.members.length, 2);
    // another key is somebody else: a new hero
    const g3 = await joinRoom({ name: 'Bert', hero: 'karl', as: 'guest', room: 'back1', seat: KEY_B }, {});
    await wait(20);
    assert.notEqual(g3.pid, pid);
    assert.equal(host.game.players.length, 3);
    // no key at all: a newcomer too, never somebody's seat
    const g4 = await joinRoom({ name: 'Cleo', hero: 'karl', as: 'guest', room: 'back1', seat: null }, {});
    await wait(20);
    assert.equal(host.game.players.length, 4);
    for (const g of [g2, g3, g4]) g.close();
  } finally {
    host.close();
  }
});

test('a fallen guest who reloads stays a ghost', async () => {
  const host = await joinRoom({ name: 'Host', hero: 'karl', as: 'host', room: 'ghost1' }, {});
  try {
    const g1 = await joinRoom({ name: 'Anna', hero: 'robin', as: 'guest', room: 'ghost1', seat: KEY_A }, {});
    await wait(20);
    host.start();
    host.ticker?.stop();
    const p = host.game.player(g1.pid);
    p.alive = false; p.ghost = true; p.grave = { x: 1, y: 1 }; p.hp = 0;
    drop(g1);
    await wait(20);
    const g2 = await joinRoom({ name: 'Anna', hero: 'robin', as: 'guest', room: 'ghost1', seat: KEY_A }, {});
    await wait(20);
    assert.equal(g2.pid, g1.pid);
    assert.equal(p.alive, false);
    assert.equal(p.ghost, true);
    g2.close();
  } finally {
    host.close();
  }
});

test('the same seat on a second connection moves over; the old one is told and closed', async () => {
  const host = await joinRoom({ name: 'Host', hero: 'karl', as: 'host', room: 'copy1' }, {});
  try {
    let oldKey = null;
    const g1 = await joinRoom({ name: 'Anna', hero: 'robin', as: 'guest', room: 'copy1', seat: KEY_A }, { onClose: (k) => { oldKey = k; } });
    await wait(20);
    host.start();
    host.ticker?.stop();
    const g2 = await joinRoom({ name: 'Anna', hero: 'robin', as: 'guest', room: 'copy1', seat: KEY_A }, {});
    await wait(400);
    assert.equal(g2.pid, g1.pid);
    assert.equal(oldKey, 'err.elsewhere');
    assert.equal(host.members.length, 2);
    assert.equal(host.game.players.length, 2);
    // the old connection closing does not take the hero away from the new one
    assert.equal(host.game.player(g2.pid).gone, false);
    assert.equal(host.clients.size, 1);
    g2.close();
  } finally {
    host.close();
  }
});

test('a password is still checked for a returning seat', async () => {
  const host = await joinRoom({ name: 'Host', hero: 'karl', as: 'host', room: 'pw1', pw: 'geheim' }, {});
  try {
    const g1 = await joinRoom({ name: 'Anna', hero: 'robin', as: 'guest', room: 'pw1', pw: 'geheim', seat: KEY_A }, {});
    await wait(20);
    host.start();
    host.ticker?.stop();
    drop(g1);
    await wait(20);
    await assert.rejects(joinRoom({ name: 'Anna', hero: 'robin', as: 'guest', room: 'pw1', pw: 'falsch', seat: KEY_A }, {}), /err.password/);
    assert.equal(host.game.player(g1.pid).gone, true);
  } finally {
    host.close();
  }
});

test('the host keeps only seat tags, never the key a guest sent', async () => {
  const host = await joinRoom({ name: 'Host', hero: 'karl', as: 'host', room: 'tag1' }, {});
  try {
    const g1 = await joinRoom({ name: 'Anna', hero: 'robin', as: 'guest', room: 'tag1', seat: KEY_A }, {});
    await wait(20);
    const rk = await roomKey(KEY_A, 'tag1');
    assert.deepEqual([...host.seats.keys()], [await seatTag(rk)]);
    const dump = JSON.stringify({ seats: [...host.seats], members: host.members });
    assert.ok(!dump.includes(KEY_A) && !dump.includes(rk));
    g1.close();
  } finally {
    host.close();
  }
});

test('a guest totals the night it saw when the host vanishes (SV-14)', () => {
  const g = group(2);
  for (let i = 0; i < 120; i++) g.step();
  g.bosses = 1; g.bossT[0] = 40;
  g.player('p1').kills = 12;
  const v = new GuestView('p1');
  v.apply(decodeSnapshot(encodeSnapshot(g, 'p1', [])));
  const s = v.summary();
  assert.equal(s.bosses, 1);
  assert.deepEqual(s.bossT.slice(0, 1), [40]);
  assert.equal(s.kills, g.kills);
  assert.equal(s.win, false);
  assert.ok(s.score > 0);
  assert.ok(Math.abs(s.seconds - g.t) <= 1);
  const me = s.players.find((p) => p.id === 'p1'), other = s.players.find((p) => p.id === 'p0');
  assert.equal(me.kills, 12);
  assert.equal(other.kills, null, 'what the guest cannot know stays unknown');
});

test('?peerhost= points at another broker only on a local test server (X-18)', async () => {
  const before = globalThis.location;
  try {
    globalThis.location = { search: '?peerhost=evil.example&peerport=443', hostname: 'puddlehold.com' };
    opened.length = 0;
    (await openPeer('x18-live')).destroy();
    assert.equal(opened[0].host, undefined);
    globalThis.location = { search: '?peerhost=127.0.0.1&peerport=9002', hostname: '127.0.0.1' };
    opened.length = 0;
    (await openPeer('x18-local')).destroy();
    assert.equal(opened[0].host, '127.0.0.1');
    assert.equal(opened[0].port, 9002);
  } finally {
    globalThis.location = before;
  }
});

test('the page connects only to its own servers; debug hooks only on a local server (X-18, X-20)', () => {
  const html = readFileSync(new URL('../client/index.html', import.meta.url), 'utf8');
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  const connect = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('connect-src')).split(/\s+/).slice(1);
  assert.deepEqual(connect.sort(), [
    "'self'", 'http://127.0.0.1:9000', 'https://0.peerjs.com', 'https://puddlehold-chronik.puddlehold.workers.dev', 'ws://127.0.0.1:9000', 'wss://0.peerjs.com',
  ].sort());
  const chronik = JSON.parse(readFileSync(new URL('../../../chronik.json', import.meta.url), 'utf8'));
  assert.ok(connect.includes(chronik.api), 'the Chronik from /chronik.json is allowed');
  assert.match(html, /og:url" content="https:\/\/puddlehold\.com\/survivor\/"/);
  assert.match(html, /og:image" content="https:\/\/puddlehold\.com\/assets\/phone-survivor\.webp"/);
  assert.match(html, /rel="apple-touch-icon"/);
  const main = readFileSync(new URL('../client/js/main.js', import.meta.url), 'utf8');
  assert.match(main, /if \(testHooks\(\)\) globalThis\.survivor = /);
  assert.equal(main.match(/globalThis\.survivor\s*=/g).length, 1);
});
