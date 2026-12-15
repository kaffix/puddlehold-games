import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, startSeats, addSeat, removeSeat, action, raise, nearestHorse, TICK } from '../js/sim.js';
import { useSeat, playerOf, eventFor, activeSeats } from '../js/seats.js';

const run = (g, inputs, n) => { for (let i = 0; i < n; i++) step(g, inputs); };

test('thieves in one town keep their own purse, forks and horse', () => {
  const g = createGame(7);
  startSeats(g, 'Host');
  assert.ok(addSeat(g, 1, 'Zwei'));
  assert.ok(addSeat(g, 2, 'Drei'));
  assert.equal(addSeat(g, 1, 'again'), false, 'a seat is taken once');
  assert.deepEqual(activeSeats(g), [0, 1, 2]);
  run(g, [{}, {}, {}], 30);
  assert.equal(g.seatNo, 0, 'the host is back in g after a step');
  // seat 1 steals the nearest horse and gets the forks; the host stays clean
  useSeat(g, 1);
  const h = g.horses.reduce((a, b) => ((b.x - g.player.x) ** 2 + (b.y - g.player.y) ** 2 < (a.x - g.player.x) ** 2 + (a.y - g.player.y) ** 2 ? b : a));
  g.player.x = h.x; g.player.y = h.y + 0.5;
  assert.equal(nearestHorse(g), h);
  action(g);
  raise(g, 2, 'test');
  useSeat(g, 0);
  assert.equal(g.wanted, 0);
  assert.ok(g.seats[1].wanted >= 2);
  assert.equal(playerOf(g, 1).horse, h);
  assert.ok(h.rider);
  run(g, [{}, { x: 1, y: 0, run: true }, {}], 60);
  // the watch comes for seat 1 only
  const chasers = g.guards.filter((q) => q.chasing);
  assert.ok(chasers.length > 0);
  assert.ok(chasers.every((q) => q.seat === 1));
  assert.equal(g.wanted, 0);
  // events are marked with their seat
  useSeat(g, 1);
  raise(g, 1, 'test');
  const e = g.events.at(-1);
  useSeat(g, 0);
  assert.equal(e.seat, 1);
  assert.ok(eventFor(e, 1) && !eventFor(e, 0));
});

test('people live around every thief, and a leaving thief frees his horse and chasers', () => {
  const g = createGame(7);
  startSeats(g, 'Host');
  addSeat(g, 1, 'Fern');
  g.seats[1].player.x = 300; g.seats[1].player.y = 900;
  run(g, [{}, {}], 120);
  const near = (p, list) => list.filter((q) => (q.x - p.x) ** 2 + (q.y - p.y) ** 2 < 40 * 40).length;
  assert.ok(near(g.player, g.peasants) > 5, 'people at the host');
  assert.ok(near(g.seats[1].player, g.peasants) > 5, 'people at the far thief');
  useSeat(g, 1); raise(g, 3, 'test'); useSeat(g, 0);
  run(g, [{}, {}], 90);
  assert.ok(g.guards.some((q) => q.chasing && q.seat === 1));
  removeSeat(g, 1);
  assert.equal(g.seats[1], null);
  assert.ok(!g.guards.some((q) => q.chasing && q.seat === 1));
  run(g, [{}], 30);
});

test('a single thief plays as before', () => {
  const a = createGame(7), b = createGame(7);
  for (let i = 0; i < 300; i++) { step(a, { x: 1, y: 0.3 }); step(b, { x: 1, y: 0.3 }); }
  assert.equal(a.player.x, b.player.x);
  assert.equal(a.peasants.length, b.peasants.length);
  assert.equal(a.seats, undefined);
  assert.ok(Math.abs(TICK - 1 / 30) < 1e-9);
});

test('a guest rebuilds the town around his thief from the snapshot', async () => {
  const { makeSnap, newIds, applySnap, newMirror, glide } = await import('../js/snap.js');
  const { takeMission } = await import('../js/sim.js');
  const g = createGame(7);
  startSeats(g, 'Host');
  addSeat(g, 1, 'Gast');
  run(g, [{}, {}], 60);
  // seat 1 takes a job at a board and steals a horse
  useSeat(g, 1);
  const b = g.world.boards[0];
  g.player.x = b.x + 1; g.player.y = b.y;
  takeMission(g);
  const h = g.horses.find((x) => !x.rider && x.kind !== 'raft');
  g.player.x = h.x + 0.5; g.player.y = h.y;
  action(g);
  useSeat(g, 0);
  run(g, [{}, {}], 3);
  const ids = newIds(), m = newMirror();
  const guest = createGame(7);
  const json = JSON.stringify(makeSnap(g, 1, ids, g.events.filter((e) => eventFor(e, 1)), true));
  assert.ok(json.length < 20000, `snapshot of ${json.length} bytes`);
  applySnap(guest, JSON.parse(json), m);
  const p = g.seats[1].player;
  assert.ok(Math.abs(guest.player.x - p.x) < 0.02 && Math.abs(guest.player.y - p.y) < 0.02);
  assert.ok(guest.player.horse, 'his horse is a horse of the mirror');
  assert.ok(guest.horses.includes(guest.player.horse));
  assert.equal(guest.player.horse.rider, true);
  assert.equal(guest.wanted, g.seats[1].wanted);
  assert.equal(!!guest.mission, !!g.seats[1].mission);
  if (guest.mission?.target) assert.ok(Number.isFinite(guest.mission.target.x));
  assert.deepEqual(guest.turf, g.turf);
  assert.equal(m.others.length, 1);
  assert.equal(m.others[0].name, 'Host');
  // the same thing keeps its object from one snapshot to the next, and glides toward the new place
  const before = new Set([...guest.peasants, ...guest.horses]);
  run(g, [{}, {}], 6);
  applySnap(guest, JSON.parse(JSON.stringify(makeSnap(g, 1, ids))), m);
  assert.ok([...guest.peasants, ...guest.horses].some((q) => before.has(q)));
  glide(guest, m, 1 / 60);
});

test('guest messages are cleaned before the host uses them', async () => {
  const { cleanMsg, normalizeRoom, randomRoom } = await import('../js/net.js');
  assert.deepEqual(cleanMsg({ t: 'in', x: 9, y: -Infinity, run: 'yes' }), { t: 'in', x: 1, y: 0, run: false });
  assert.deepEqual(cleanMsg({ t: 'cmd', c: 'fire', a: 99 }), { t: 'cmd', c: 'fire', a: 7 });
  assert.equal(cleanMsg({ t: 'cmd', c: 'teleport' }), null);
  assert.equal(cleanMsg({ t: 'cmd', c: 'weapon', k: '__proto__' }), null);
  assert.deepEqual(cleanMsg({ t: 'cmd', c: 'weapon', k: 'eggs' }), { t: 'cmd', c: 'weapon', k: 'eggs' });
  assert.equal(cleanMsg({ t: 'join', name: '<b>Robin Hood der Zweite</b>' }).name, 'bRobin Hood ');
  assert.equal(cleanMsg({ t: 'eval' }), null);
  assert.equal(normalizeRoom('1234 5678'), '12345678');
  assert.equal(normalizeRoom('abc'), null);
  assert.match(randomRoom(), /^[1-9]\d{7}$/);
});
