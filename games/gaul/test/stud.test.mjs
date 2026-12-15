import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, action, addHorse, whistle } from '../js/sim.js';
import { STUD, districtAt } from '../js/world.js';
import { buy, breed, breedBlock, release, spawnStud, loadStud, saveStud, foalGene, newGene, hashRand, tempo, BOOK, STUD_COST, SHED_COST, SLOT_COST, MAX_SLOTS, FOAL_TIME, BOOK_REWARD } from '../js/stud.js';
import { newLegend, loadLegend, legendStep, moritaten } from '../js/legend.js';
import { balladStep } from '../js/news.js';

const run = (g, n = 1) => { for (let i = 0; i < n; i++) step(g, {}); };
/** Rides a fresh stolen mount into the paddock and gets off there. */
function bringIn(g, kind = 'horse', coat = '') {
  const P = STUD.paddock;
  const h = addHorse(g, P.x + P.w / 2, P.y + P.h / 2, false, coat, kind);
  h.stolen = true; h.rider = true;
  Object.assign(g.player, { horse: h, x: h.x, y: h.y });
  return [h, action(g)];
}

test('the stud yard lies in the Matschauen with a paddock and a gate on open ground', () => {
  const g = createGame(7), w = g.world;
  assert.ok(STUD.paddock && STUD.gate);
  assert.equal(districtAt(w, STUD.gate.x, STUD.gate.y), 6);
  assert.ok(!w.solid[Math.floor(STUD.gate.y) * w.W + Math.floor(STUD.gate.x)], 'gate walkable');
});

test('every horse carries genes near 1; foals average their parents', () => {
  const g = createGame(7);
  for (const h of g.horses) {
    assert.ok(h.gene.speed >= 0.92 && h.gene.speed <= 1.08, 'speed ' + h.gene.speed);
    assert.ok(h.gene.breath >= 0.85 && h.gene.breath <= 1.15);
  }
  const rand = hashRand(5);
  const kid = foalGene({ speed: 1.08, breath: 0.85, trait: null }, { speed: 1.08, breath: 0.85, trait: null }, rand);
  assert.ok(kid.speed > 1.04 && kid.speed <= 1.2);
  assert.ok(kid.breath < 0.89);
  // traits pass on now and then, not always
  let kept = 0;
  for (let i = 0; i < 400; i++) if (foalGene({ speed: 1, breath: 1, trait: 'blitz' }, { speed: 1, breath: 1, trait: null }, hashRand(i)).trait === 'blitz') kept++;
  assert.ok(kept > 80 && kept < 220, 'kept ' + kept);
  assert.ok(newGene(hashRand(3)).speed);
});

test('genes change the ride: a faster horse gallops further', () => {
  const far = (speed) => {
    const g = createGame(7);
    const h = addHorse(g, 1000, 600, false, '', 'horse');
    h.gene = { speed, breath: 1, trait: null };
    h.stolen = true; h.rider = true;
    Object.assign(g.player, { horse: h, x: h.x, y: h.y });
    const x0 = h.x;
    // ride east along open ground for three seconds
    g.world.solid.fill(0);
    for (let i = 0; i < 90; i++) step(g, { x: 1, y: 0, run: true });
    return h.x - x0;
  };
  assert.ok(far(1.08) > far(0.92) * 1.04);
});

test('buy the yard, stable a stolen horse, it fills the stud book and the fence will not take it', () => {
  const g = createGame(7);
  g.taler = STUD_COST - 1;
  assert.equal(buy(g, 'yard'), false);
  const [, before] = bringIn(g);
  assert.equal(before, 'dismount', 'not your yard yet');
  g.taler = STUD_COST;
  assert.ok(buy(g, 'yard'));
  assert.equal(g.taler, 0);
  const [h, r] = bringIn(g, 'horse', 'black');
  assert.equal(r, 'stable');
  assert.equal(g.stud.horses.length, 1);
  assert.ok(g.stud.book.coat_black);
  assert.ok(h.studId !== undefined);
  // the watch on your heels: no stabling
  g.wanted = 2;
  const [, hot] = bringIn(g);
  assert.equal(hot, 'dismount');
  assert.ok(g.events.some((e) => e.type === 'stud' && e.what === 'studHot'));
  g.wanted = 0;
  bringIn(g);
  // two stalls only
  const [, full] = bringIn(g, 'pony');
  assert.equal(full, 'dismount');
  assert.equal(g.stud.horses.length, 2);
  g.taler = SLOT_COST;
  assert.ok(buy(g, 'slots'));
  assert.equal(g.stud.slots, 4);
});

test('breeding needs the shed and two of a kind; the foal grows and stands in the paddock', () => {
  const g = createGame(7);
  g.taler = 10000;
  buy(g, 'yard'); buy(g, 'slots');
  const [a] = bringIn(g, 'horse', 'white');
  const [b] = bringIn(g, 'horse', 'grey');
  bringIn(g, 'pony');
  const [ra, rb, rp] = g.stud.horses;
  assert.equal(breedBlock(g, ra, rb), 'noShed');
  assert.ok(buy(g, 'shed'));
  assert.equal(g.taler, 10000 - STUD_COST - SLOT_COST - SHED_COST);
  assert.equal(breedBlock(g, ra, rp), 'kind');
  assert.ok(breed(g, ra.id, rb.id));
  assert.equal(breedBlock(g, ra, rb), 'busy');
  assert.ok(['white', 'grey'].includes(g.stud.foal.coat));
  const n = g.horses.length;
  g.stud.foal.left = 0.01;
  run(g, 2);
  assert.equal(g.stud.foal, null);
  assert.equal(g.stud.horses.length, 4);
  assert.equal(g.horses.length, n + 1);
  const foal = g.horses.at(-1);
  assert.ok(foal.studId !== undefined && foal.x > STUD.paddock.x && foal.y > STUD.paddock.y);
  void a; void b; void FOAL_TIME;
});

test('the stud survives storage and a new game; selling pays by speed', () => {
  const g = createGame(7);
  g.taler = 1000;
  buy(g, 'yard');
  bringIn(g, 'draft');
  const saved = saveStud(g.stud);
  const back = loadStud(JSON.parse(saved));
  assert.deepEqual(back.horses, g.stud.horses);
  assert.equal(back.owned, true);
  // junk in storage gives an empty stud, never a crash
  assert.equal(loadStud({ horses: [{ kind: 'dragon' }], slots: 99 }).horses.length, 0);
  assert.equal(loadStud({ slots: 99 }).slots, MAX_SLOTS);
  const g2 = createGame(9);
  g2.stud = back;
  spawnStud(g2, addHorse);
  assert.equal(g2.horses.filter((h) => h.studId !== undefined).length, 1);
  const r = back.horses[0];
  const t0 = g2.taler;
  assert.equal(release(g2, r.id, 80), Math.round(80 * r.gene.speed));
  assert.equal(g2.taler - t0, Math.round(80 * r.gene.speed));
  assert.equal(g2.horses.filter((h) => h.studId !== undefined).length, 0);
});

test('a full stud book pays a bonus once', () => {
  const g = createGame(7);
  g.taler = 100000;
  buy(g, 'yard');
  for (let i = 0; i < 3; i++) buy(g, 'slots');
  const entries = [['horse', ''], ['horse', 'chestnut'], ['horse', 'dun'], ['horse', 'grey'], ['horse', 'black'], ['horse', 'white'], ['pony', ''], ['donkey', ''], ['draft', ''], ['horse', 'white', 0], ['horse', 'black', 1], ['horse', 'dun', 2]];
  for (const [kind, coat, boss] of entries) {
    if (g.stud.horses.length >= g.stud.slots) release(g, g.stud.horses[0].id, 0);
    const P = STUD.paddock;
    const h = addHorse(g, P.x + 5, P.y + 5, false, coat, kind);
    h.stolen = true; h.rider = true;
    if (boss !== undefined) h.boss = boss;
    Object.assign(g.player, { horse: h, x: h.x, y: h.y });
    const t0 = g.taler;
    action(g);
    if (g.stud.bookDone) assert.equal(g.taler - t0, BOOK_REWARD);
  }
  assert.equal(BOOK.filter((k) => g.stud.book[k]).length, 12);
  assert.ok(g.stud.bookDone);
});

test('the heimfinder hears the whistle from far away', () => {
  const g = createGame(7);
  const h = addHorse(g, g.player.x + 150, g.player.y, false, '', 'horse');
  g.myHorse = h;
  assert.equal(whistle(g), false);
  h.gene.trait = 'heimfinder';
  assert.equal(whistle(g), true);
});

test('Moritaten: records worth a ballad are noted, sung and kept', () => {
  const g = createGame(7);
  const L = newLegend(), runState = {};
  g.wanted = 3;
  for (let i = 0; i < 40 * 30; i++) legendStep(L, runState, { ...g, events: [] }, 1 / 30);
  g.events = [{ type: 'wanted', level: 0, why: 'cool' }, { type: 'sold', price: 160 }, { type: 'bossHorse', gang: 1 }];
  g.wanted = 0;
  const set = legendStep(L, runState, g, 0);
  assert.deepEqual(set.map(([k]) => k).sort(), ['bosses', 'coup', 'escape']);
  assert.ok(L.escape >= 40);
  // a small sale is no ballad
  const L2 = newLegend();
  assert.equal(legendStep(L2, {}, { ...g, events: [{ type: 'sold', price: 60 }] }, 0).length, 0);
  assert.deepEqual(loadLegend(JSON.parse(JSON.stringify(L))), L);
  assert.equal(loadLegend({ coup: 'x', escape: -4 }).coup, 0);
  // the ballad singer sings one every fourth line
  g.legend = L;
  const h = addHorse(g, g.player.x, g.player.y, false, '', 'horse');
  g.player.horse = h;
  const st = { ballad: 0, verse: 3 };
  const line = balladStep(st, g, 0.1);
  assert.ok(line.mor && moritaten(L).some(([k]) => k === line.mor[0]));
  assert.equal(tempo({ speed: 1.05 }), 105);
});
