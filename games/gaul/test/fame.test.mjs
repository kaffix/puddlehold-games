import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, action, whistle, nearestHorse, raise, paintCost, PAINT_COST, craftLv } from '../js/sim.js';
import { GANGS, ownGang, attacker, hitBoard, ally, addRep, REP } from '../js/gangs.js';
import { newCraft, loadCraft, rankOf, points, learn, toNext, fameStep, FAME_AT, GAIN, RANKS } from '../js/fame.js';
import { BAND, newBand, loadBand, applyBand, foundBand, recruit, bandStep, startRaid, ownQuarters } from '../js/band.js';

test('fame: ranks, points per rank and coup, learning', () => {
  const c = newCraft();
  assert.equal(rankOf(0), 0);
  assert.equal(rankOf(FAME_AT[3]), 3);
  assert.equal(rankOf(1e9), RANKS.length - 1);
  assert.equal(points(c), 0);
  assert.equal(learn(c, 'finger'), false);
  c.fame = FAME_AT[2];
  assert.equal(points(c, 1), 5);
  assert.ok(learn(c, 'finger', 1) && learn(c, 'finger', 1) && learn(c, 'finger', 1));
  assert.equal(learn(c, 'finger', 1), false, 'a branch has three steps');
  assert.ok(learn(c, 'schatten', 1) && learn(c, 'schatten', 1));
  assert.equal(learn(c, 'zuegel', 1), false, 'no point left');
  assert.equal(learn(c, 'nonsense', 9), false);
  assert.deepEqual(toNext(FAME_AT[2] + 10), [10, FAME_AT[3] - FAME_AT[2]]);
  assert.equal(toNext(FAME_AT[4]), null);
  // stored data is cleaned up
  const l = loadCraft({ fame: -5, finger: 9, zuegel: '2', x: 1 });
  assert.deepEqual(l, { fame: 0, finger: 3, zuegel: 2, fluester: 0, schatten: 0 });
  assert.deepEqual(loadCraft('junk'), newCraft());
});

test('fame: deeds raise it, an escape counts by its forks, ranks go up', () => {
  const c = newCraft(), run = {};
  const g = { wanted: 0, events: [{ type: 'sold' }, { type: 'mission', state: 'done', mission: { type: 'order' } }] };
  assert.equal(fameStep(c, run, g), -1);
  assert.equal(c.fame, GAIN.sold + GAIN.job);
  g.wanted = 4; g.events = [];
  fameStep(c, run, g);
  g.wanted = 0; g.events = [{ type: 'wanted', level: 0, why: 'cool' }];
  const before = c.fame;
  fameStep(c, run, g);
  assert.equal(c.fame - before, GAIN.escape * 4);
  // a coup is worth a rank
  g.events = [{ type: 'coup' }, { type: 'turf' }];
  assert.equal(fameStep(c, run, g), 1);
});

test('craft: the steps change the rules', () => {
  const g = createGame(7, 0);
  // no craft: the painter asks the full price
  assert.equal(paintCost(g), PAINT_COST);
  g.craft = { schatten: 2 };
  assert.ok(paintCost(g) < PAINT_COST);
  assert.equal(craftLv(g, 'finger'), 0);
  // finger 3: the folk see a theft but say nothing; only the watch reports it
  const h = nearestHorse(g) || g.horses[0];
  g.player.x = h.x + 0.5; g.player.y = h.y;
  g.guards.length = 0;
  for (const p of g.peasants) { p.x = h.x + 2; p.y = h.y; p.knocked = 0; }
  if (!g.peasants.length) return;
  g.craft = { finger: 3 };
  if (nearestHorse(g) === h) { action(g); assert.equal(g.wanted, 0); }
  // fluester 1: the whistle reaches farther
  const g2 = createGame(7, 0);
  const far = g2.horses[0];
  g2.myHorse = far; far.rider = false;
  g2.player.x = far.x + 100; g2.player.y = far.y;
  if (g2.player.x < g2.world.W - 2) {
    assert.equal(whistle(g2), false);
    g2.craft = { fluester: 1 };
    assert.equal(whistle(g2), true);
  }
  // schatten: forks cool down sooner
  const slow = createGame(7, 0), fast = createGame(7, 0);
  fast.craft = { schatten: 3 };
  for (const x of [slow, fast]) { x.guards.length = 0; raise(x, 2, 'test'); }
  let ts = 0, tf = 0;
  for (let i = 0; i < 30 * 30; i++) {
    if (slow.wanted >= 2) { step(slow, {}); ts++; }
    if (fast.wanted >= 2) { step(fast, {}); tf++; }
    slow.guards.length = 0; fast.guards.length = 0;
  }
  assert.ok(tf < ts, `cooled in ${tf} ticks, without craft ${ts}`);
});

test('own band: founding, men, quarters, protection money and raids', () => {
  const g = createGame(7, 0);
  const band = newBand();
  applyBand(g, band);
  assert.equal(ownGang(), -1);
  g.taler = 1000;
  assert.equal(foundBand(g, BAND.rank - 1), false, 'rank too low');
  assert.ok(g.events.some((e) => e.type === 'band' && e.what === 'rank'));
  assert.ok(foundBand(g, BAND.rank));
  const own = ownGang();
  assert.equal(own, GANGS.length - 1);
  assert.equal(g.taler, 1000 - BAND.found);
  assert.equal(band.men, BAND.start);
  assert.ok(recruit(g));
  assert.equal(band.men, BAND.start + 1);
  // a torn-down board is fought over for the own band, never for the ally
  addRep(g, 0, 100);
  assert.equal(ally(g), 0);
  assert.equal(attacker(g), own);
  const b = g.world.boards.find((q) => q.d === 2);
  g.player.x = b.x + 1; g.player.y = b.y + 1;
  assert.ok(hitBoard(g, b));
  assert.equal(g.mission.gang, own);
  g.mission.left = 0.01;
  g.guards.length = 0; g.wanted = 0;
  step(g, {});
  assert.equal(g.turf[2], own);
  assert.deepEqual(band.turf[0], [2]);
  assert.equal(ownQuarters(band), 1);
  // protection money
  const t0 = g.taler;
  g.tollT = 0; g.events = []; bandStep(g, 0.1);
  assert.equal(g.taler - t0, BAND.toll);
  // a raid: knock over enough raiders and the quarter stays
  assert.ok(startRaid(g, 2));
  const m = g.mission;
  assert.equal(m.type, 'defend');
  for (let i = 0; i < 30 * 60 && g.mission === m; i++) {
    for (const q of g.members) if (q.raider) q.knocked = 2;
    g.player.hp = 10;
    step(g, {});
  }
  assert.equal(g.mission, null);
  assert.equal(g.turf[2], own);
  // a raid left alone (no men to send): the quarter falls
  band.men = 0;
  assert.ok(startRaid(g, 2));
  const m2 = g.mission;
  g.player.x = 20; g.player.y = 20;
  for (let i = 0; i < 30 * (BAND.time + 5) && g.mission === m2; i++) { g.player.hp = 10; step(g, {}); }
  assert.notEqual(g.turf[2], own);
  assert.deepEqual(band.turf[0], []);
  // the band is kept, cleaned up, across games
  const kept = loadBand(JSON.parse(JSON.stringify({ ...band, turf: [[2, 2, 9], [], []], men: 99 })));
  assert.deepEqual(kept.turf[0], [2]);
  assert.equal(kept.men, BAND.maxMen);
  const g2 = createGame(8, 0);
  applyBand(g2, kept);
  assert.equal(g2.turf[2], ownGang());
});
