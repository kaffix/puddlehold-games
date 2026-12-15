import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, takeMission, fire, action, TICK, addHorse, SPEED } from '../js/sim.js';
import { GANGS, WATCH, REP, REP_JOB, REP_FOE, CHAIN, TURF, hitBoard, stage } from '../js/gangs.js';
import { districtAt } from '../js/world.js';

const board = (g, d) => g.world.boards.find((b) => b.d === d);
const standAt = (g, b, dx = 0, dy = 2) => { g.player.x = b.x + dx; g.player.y = b.y + dy; };

test('three gangs hold their quarters, the watch the rest; every quarter has a board', () => {
  const g = createGame(7);
  assert.deepEqual(g.turf, [WATCH, WATCH, WATCH, 2, 0, 2, 1, 0]);
  for (let d = 0; d < 8; d++) {
    const b = board(g, d);
    assert.ok(b, `board in quarter ${d}`);
    assert.equal(districtAt(g.world, b.x, b.y), d, `board ${d} lies in its quarter`);
  }
  assert.deepEqual(g.rep, [0, 0, 0]);
});

test("a gang's board gives its row of jobs; a delivered horse raises its standing and lowers the others'", () => {
  const g = createGame(7);
  const b = board(g, 4); // the mills: Müllerzunft
  standAt(g, b);
  const m = takeMission(g);
  assert.equal(m.type, CHAIN[0]);
  assert.equal(m.gang, 0);
  const h = addHorse(g, g.player.x, g.player.y + 0.5, false, m.coat);
  h.stolen = true;
  g.player.y += 0.5;
  assert.equal(action(g), 'mount');
  step(g, {});
  assert.equal(g.mission, null, 'job done at the board');
  assert.equal(g.rep[0], REP_JOB);
  assert.equal(g.rep[1], REP_FOE);
  assert.equal(g.chain[0], 1);
  assert.ok(!g.horses.includes(h), 'the gang keeps the horse');
});

test('a hostile gang refuses jobs and its people go for you in its quarter', () => {
  const g = createGame(7);
  g.rep[1] = -50;
  const b = board(g, 6); // Matschauen: Schlammbauern
  standAt(g, b);
  assert.equal(takeMission(g), 'refused');
  for (let i = 0; i < 90; i++) step(g, {});
  assert.ok(g.members.some((q) => q.gang === 1), 'Schlammbauern around');
  const hp = g.player.hp;
  for (let i = 0; i < 30 * 12 && g.player.hp === hp; i++) step(g, {});
  assert.ok(g.player.hp < hp || g.caught > 0, 'they hit the thief');
});

test('allied with a gang, tearing down a rival board and holding it wins the quarter', () => {
  const g = createGame(7);
  g.rep[0] = 40; // Müllerzunft respects you
  const b = board(g, 5); // Flusslände: the Flößer's board
  standAt(g, b, 0, 1.8);
  g.player.weapon = null; // no arrows: the shove tears it down
  g.player.ammo.bow = 0;
  fire(g, Math.atan2(b.x - g.player.x, -(b.y - g.player.y)));
  assert.equal(g.mission?.type, 'turf');
  assert.ok(g.members.filter((q) => q.helper && q.gang === 0).length === TURF.helpers, 'three millers help');
  assert.ok(g.rep[2] < 0, 'the Flößer are angry');
  for (let i = 0; i < 30 * (TURF.hold + 2) && g.mission; i++) { g.player.hp = 10; step(g, {}); }
  assert.equal(g.turf[5], 0, 'the landing belongs to the Müllerzunft');
  assert.ok(g.members.some((q) => q.gang === 2), 'the Flößer sent people to defend it');
});

test('leaving the board during the fight loses it, and the board stands again later', () => {
  const g = createGame(7);
  g.rep[0] = 40;
  const b = board(g, 3);
  standAt(g, b, 0, 3);
  assert.ok(hitBoard(g, b));
  g.player.x += TURF.radius + 10;
  for (let i = 0; i < 30 * (TURF.away + 1); i++) step(g, {});
  assert.equal(g.mission, null);
  assert.equal(g.turf[3], 2, 'still the Flößer');
  standAt(g, b);
  assert.equal(takeMission(g), 'down');
});

test('sabotage: shooting the rival board takes it down for a while and finishes the job', () => {
  const g = createGame(7);
  g.chain[0] = 1; // next in the millers' row: sabotage
  standAt(g, board(g, 4));
  const m = takeMission(g);
  assert.equal(m.type, 'sabotage');
  const fb = m.foeBoard;
  standAt(g, fb, 0, 4);
  g.player.weapon = 'bow'; g.player.ammo.bow = 5;
  fire(g, Math.atan2(fb.x - g.player.x, -(fb.y - g.player.y)));
  for (let i = 0; i < 30 && g.mission; i++) step(g, {});
  assert.equal(g.mission, null);
  assert.equal(g.chain[0], 2);
  standAt(g, fb);
  assert.equal(takeMission(g), 'down');
});

test("the boss job ends with the gang's own horse, faster than any other", () => {
  const g = createGame(7);
  g.chain[2] = CHAIN.length; g.rep[2] = REP.blood;
  const b = board(g, 5);
  standAt(g, b);
  const m = takeMission(g);
  assert.equal(m.type, 'boss');
  assert.ok(g.members.filter((q) => q.guardOf === m.horse).length === 3, 'guarded');
  // ride the rival boss's horse home
  g.members = g.members.filter((q) => !q.guardOf);
  g.player.x = m.horse.x + 0.5; g.player.y = m.horse.y;
  action(g);
  m.horse.x = b.x; m.horse.y = b.y + 1; g.player.x = m.horse.x; g.player.y = m.horse.y;
  step(g, {});
  assert.equal(g.mission, null);
  assert.ok(g.bossDone[2]);
  const own = g.myHorse;
  assert.equal(own.boss, 2);
  // gallop it straight east next to an ordinary horse
  const plain = addHorse(g, 0, 0, false);
  plain.stolen = true;
  // a straight stretch with nothing in the way
  const w = g.world;
  let sx = 0, sy = 0;
  for (let y = 300; y < w.H - 300 && !sx; y += 3) for (let x = 300; x < w.W - 400 && !sx; x += 7) {
    let ok = true;
    for (let i = -2; i < 90 && ok; i++) for (let j = -1; j <= 1; j++) if (w.solid[(y + j) * w.W + x + i]) ok = false;
    if (ok) { sx = x + 0.5; sy = y + 0.5; }
  }
  assert.ok(sx, 'found an open stretch');
  const run = (h) => {
    const t = createGame(7); t.horses.push(h); h.x = sx; h.y = sy; h.heading = Math.PI / 2; h.speed = 0; h.rider = false; h.stamina = 100;
    t.player.x = h.x + 0.5; t.player.y = h.y; t.horses.forEach((o) => { if (o !== h) o.x = -99; });
    action(t);
    for (let i = 0; i < 90; i++) step(t, { x: 1, y: 0, run: true });
    return h.x - sx;
  };
  assert.ok(run(own) > run(plain) * 1.05, 'the boss horse is faster');
});

test('standing stages from hated to blood brother', () => {
  assert.deepEqual([-80, -30, 0, 30, 80].map(stage), [0, 1, 2, 3, 4]);
});
