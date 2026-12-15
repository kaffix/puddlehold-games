import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, TICK } from '../shared/game.js';
import { ITEMS, ABILITIES } from '../shared/data.js';
import { bossMechanics, BOSS_WARN, BOSS_PATTERNS } from '../shared/bosses.js';
import {
  CAPS, MAX_RELICS, DRAFT_SIZE, RELICS, MUTATORS, MUTATOR_CATS, MOD_KEYS, validateMutators, ablassOf,
  sumMods, modMult, modFlat, relicFlag, mutatorValue, itemPrice, draftRelics,
} from '../shared/relics.js';

const run = (g, sec) => { for (let t = 0; t < sec; t += TICK) g.step(TICK); };
const quiet = (mutators = [], seed = 7) => new Game({ seed, firstWaveDelay: 1e9, mutators });
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const approx = (a, b, msg, eps = 1e-6) => assert.ok(near(a, b, eps), `${msg}: expected ${b}, got ${a}`);

// One hero ('a') with the given relics already applied.
function heroWith(relics = [], { mutators = [], type = 'karl', seed = 7 } = {}) {
  const g = quiet(mutators, seed);
  g.addPlayer('a', 'A', type);
  const h = g.heroOf('a');
  h.relics = relics.slice();
  g.recalc(h, true);
  return { g, h };
}

// Spawns a boss next to the hero (same zone) and kills it with the hero as killer.
function killBossNear(g, h, type = 'barbarossa', dx = 3) {
  const b = g.spawnCreep(type, h.x + dx, h.y, h.zone);
  g.damage(h, b, 1e12, 'magic');
  assert.ok(b.dead, 'boss died');
  return b;
}

// A boss in the garden with one tanky hero right next to it, ready for bossMechanics calls.
function bossArena(type, { relics = [], mutators = [], heroType = 'karl', dx = 1.5 } = {}) {
  const g = quiet(mutators);
  g.addPlayer('a', 'A', heroType);
  const h = g.heroOf('a');
  h.relics = relics.slice();
  g.recalc(h, true);
  const b = g.spawnCreep(type, 60, 60, 'garden1');
  h.zone = 'garden1'; h.x = 60 + dx; h.y = 60; h.maxHp = h.hp = 1e9;
  g.rebuildGrid();
  bossMechanics(g, b, 0); // initialises the pattern timers
  b.target = h.id; b.heavyT = 99; b.aoeT = 99; b.specialT = 99;
  g.drainEvents();
  return { g, h, b };
}

// ---------------------------------------------------------------- formula

test('additive formula: bonuses add up, handicaps add up, then multiply once', () => {
  // wurstbrot hp +20 %, zahnstocher hp -10 %, kerze hp -8 %
  const m = sumMods(['wurstbrot', 'zahnstocher', 'kerze'], []);
  approx(m.bonus.hp, 0.2, 'hp bonus');
  approx(m.handicap.hp, 0.18, 'hp handicap');
  approx(modMult(m, 'hp'), 1.2 * (1 - 0.18), 'hp mult');
  // dmg: zahnstocher +20 %, pantoffel -5 %, weihwasser -8 %
  const d = sumMods(['zahnstocher', 'pantoffel', 'weihwasser'], []);
  approx(modMult(d, 'dmg'), 1.2 * (1 - 0.13), 'dmg mult');
  // Two bonuses on the same value add, not multiply: kochtopf aoe +15 % and klammer -10 %.
  const a = sumMods(['kochtopf', 'klammer'], []);
  approx(modMult(a, 'aoe'), 1.15 * 0.9, 'aoe mult');
  // Untouched keys stay exactly 1.
  for (const k of MOD_KEYS) assert.equal(modMult(sumMods([], []), k), 1, k);
  assert.equal(modMult(null, 'hp'), 1);
  assert.equal(modFlat(null, 'cdr'), 0);
});

test('bonuses stack linearly, never exponentially', () => {
  // Same-key bonuses from relics and mutators land in one pool: xp from kronkorken + verstimmt.
  const m = sumMods(['kronkorken'], ['verstimmt']);
  approx(m.bonus.xp, 0.5, 'xp pool');
  approx(modMult(m, 'xp'), 1.5, 'xp mult is 1 + 0.25 + 0.25, not 1.25^2');
});

test('handicap is capped at CAPS.handicap', () => {
  assert.equal(CAPS.handicap, 0.6);
  const fake = { bonus: { hp: 0.1 }, handicap: { hp: 0.95 } };
  approx(modMult(fake, 'hp'), 1.1 * (1 - 0.6), 'capped handicap');
  const edge = { bonus: { hp: 0 }, handicap: { hp: 0.6 } };
  approx(modMult(edge, 'hp'), 0.4, 'exactly at the cap');
});

test('Ablass multiplier adds to the gold bonus pool', () => {
  assert.equal(ablassOf([]), 1);
  approx(ablassOf(['inflation', 'pestjahr', 'laktose']), 1.7, 'ablass sum');
  // pestjahr has no gold mod of its own: gold bonus is its ablass only.
  approx(sumMods([], ['pestjahr']).bonus.gold, 0.3, 'pestjahr gold');
  // inflation: its +20 % gold is the Ablass bonus itself.
  approx(sumMods([], ['inflation']).bonus.gold, 0.2, 'inflation gold');
  // With ablassbrief (+25 %) and kronkorken (-10 %) on top.
  const m = sumMods(['ablassbrief', 'kronkorken'], ['inflation', 'verstimmt', 'fastenzeit']);
  approx(m.bonus.gold, 0.25 + (0.2 + 0.15 + 0.15), 'gold bonus');
  approx(modMult(m, 'gold'), (1 + 0.75) * 0.9, 'gold mult');
});

test('Ablass gold bonus is paid out on kills in a real game', () => {
  for (const mu of [[], ['pestjahr'], ['zehnt', 'bussgang']]) {
    const g = quiet(mu);
    g.addPlayer('a', 'A', 'karl');
    const h = g.heroOf('a');
    const c = g.spawnCreep('peasant', h.x + 2, h.y, 'main');
    const g0 = h.gold;
    g.damage(h, c, 1e9, 'magic');
    assert.equal(h.gold - g0, Math.round(c.gold * ablassOf(mu)), mu.join('+') || 'none');
  }
});

test('flat mods (cdr, lifesteal) are percentage points', () => {
  approx(modFlat(sumMods(['ente', 'bart'], []), 'cdr'), 0.23, 'cdr points');
  approx(modFlat(sumMods(['socke'], []), 'lifesteal'), 0.08, 'lifesteal points');
});

test('relicFlag / mutatorValue take the strongest value and ignore unknown keys', () => {
  assert.equal(relicFlag(['gral'], 'dmgToGold'), 0.1);
  assert.equal(relicFlag(['wurstbrot', 'nope'], 'dmgToGold'), 0);
  assert.equal(relicFlag(['ente'], 'noAmbush'), 1);
  assert.equal(mutatorValue(['bussgang'], 'respawn'), 0.5);
  assert.equal(mutatorValue(['nope'], 'respawn'), 0);
});

// ---------------------------------------------------------------- hard caps

test('cooldown reduction is capped at 30 % across items and relics', () => {
  assert.equal(CAPS.cdr, 0.3);
  // Items alone, below the cap.
  let { g, h } = heroWith([]);
  h.items[0] = 'pilgrimStaff';
  g.recalc(h);
  approx(h.cdr, ITEMS.pilgrimStaff.cdr, 'one staff');
  // Relics alone, below the cap: ente 15 + bart 8.
  ({ g, h } = heroWith(['ente', 'bart']));
  approx(h.cdr, 0.23, 'ente + bart');
  // Items + relics together: 15 + 7.5 + 15 + 8 = 45.5 % -> 30 %.
  h.items[0] = 'pilgrimStaff'; h.items[1] = 'pilgrimStaff';
  g.recalc(h);
  approx(h.cdr, 0.3, 'capped');
  // The cap is what castNow uses.
  h.mp = h.maxMp;
  g.castNow(h, 1, h.x, h.y, 0);
  approx(h.abCd[1], ABILITIES.roar.cd * 0.7, 'roar cooldown with 30 % cdr');
  assert.equal(g.snapshot('a').me.cdr, 0.3);
});

test('slows never go below 30 % speed', () => {
  assert.equal(CAPS.slow, 0.7);
  const g = quiet();
  const c = g.spawnCreep('peasant', 20, 20, 'main');
  g.slow(c, 0.05, 2);
  approx(c.slowF, 0.3, 'slowF clamped');
  approx(g.speedMult(c), 0.3, 'speedMult after slow()');
  // Even a slow factor written directly is clamped by speedMult.
  c.slowF = 0.01; c.slowT = 1;
  approx(g.speedMult(c), 0.3, 'speedMult clamps raw slowF');
  // A weaker slow does not override a stronger one; a mild slow is untouched.
  const d = g.spawnCreep('peasant', 25, 20, 'main');
  g.slow(d, 0.6, 1);
  g.slow(d, 0.8, 1);
  assert.equal(d.slowF, 0.6);
  // The movement step really uses the capped factor.
  const e = g.spawnCreep('peasant', 30, 20, 'main');
  g.slow(e, 0, 5);
  const x0 = e.x;
  g.moveToward(e, e.x + 50, e.y, 1);
  approx(e.x - x0, e.speed * 0.3, 'moved at 30 % speed', 1e-9);
});

test('lifesteal is capped at 50 %', () => {
  assert.equal(CAPS.lifesteal, 0.5);
  const { g, h } = heroWith(['socke']);
  h.items[0] = 'candle'; h.items[1] = 'dagger'; h.items[2] = 'dagger'; h.items[3] = 'dagger';
  g.recalc(h);
  // 0.2 + 0.15 + 0.075 + 0.0375 + 0.08 = 0.5425 -> 0.5
  assert.equal(h.lifesteal, 0.5);
  h.hp = 100;
  const c = g.spawnCreep('raubritter', h.x + 1, h.y, 'main', { hpMult: 1000 });
  const hp0 = c.hp;
  g.hit(h, c, 200);
  approx(h.hp - 100, (hp0 - c.hp) * 0.5, 'healed half of the damage');
  // Abilities never steal life, physical or not.
  h.hp = 100;
  g.damage(h, c, 200, 'phys');
  assert.equal(h.hp, 100);
});

// ---------------------------------------------------------------- draft

test('a boss kill offers a draft of 3 distinct unowned relics to a nearby hero', () => {
  const { g, h } = heroWith([]);
  g.drainEvents();
  killBossNear(g, h);
  assert.equal(DRAFT_SIZE, 3);
  assert.ok(Array.isArray(h.draft), 'draft offered');
  assert.equal(h.draft.length, 3);
  assert.equal(new Set(h.draft).size, 3, 'distinct');
  for (const k of h.draft) assert.ok(RELICS[k], k);
  const ev = g.drainEvents().find((e) => e.k === 'draft');
  assert.ok(ev, 'draft event');
  assert.equal(ev.pid, 'a');
  assert.deepEqual(ev.relics, h.draft);
});

test('every hero in the run gets a draft, whatever zone or distance', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  g.addPlayer('b', 'B', 'robin');
  g.addPlayer('c', 'C', 'hildegard');
  const a = g.heroOf('a'), bb = g.heroOf('b'), c = g.heroOf('c');
  const boss = g.spawnCreep('barbarossa', 60, 60, 'garden1');
  a.zone = 'garden1'; a.x = 60 + 3; a.y = 60;
  bb.zone = 'garden1'; bb.x = 60 + 80; bb.y = 60; // far away
  // c stays in the main zone
  g.damage(a, boss, 1e12, 'magic');
  for (const h of [a, bb, c]) assert.ok(h.draft && h.draft.length === 3, `${h.type} drafts`);
});

test('a creep that is not a boss offers no draft', () => {
  const { g, h } = heroWith([]);
  const c = g.spawnCreep('raubritter', h.x + 2, h.y, 'main');
  g.damage(h, c, 1e9, 'magic');
  assert.equal(h.draft, null);
});

test('a second boss kill queues a draft instead of dropping it', () => {
  const { g, h } = heroWith([]);
  killBossNear(g, h);
  const first = h.draft.slice();
  killBossNear(g, h);
  assert.deepEqual(h.draft, first, 'open draft stays');
  assert.equal(h.draftsQueued, 1, 'second draft queued');
  g.drainEvents();
  g.handle('a', { t: 'relic', i: 0 });
  assert.deepEqual(h.relics, [first[0]]);
  assert.ok(h.draft && h.draft.length === 3, 'queued draft opens after the pick');
  assert.ok(!h.draft.includes(first[0]), 'queued draft skips the owned relic');
  assert.equal(h.draftsQueued, 0);
  assert.ok(g.drainEvents().some((e) => e.k === 'draft' && e.pid === 'a'), 'draft event for the queued one');
  g.handle('a', { t: 'relic', i: 0 });
  assert.equal(h.draft, null, 'queue empty');
});

test('queued drafts never exceed the relic limit', () => {
  const { g, h } = heroWith(Object.keys(RELICS).slice(0, MAX_RELICS - 2));
  for (let i = 0; i < 5; i++) killBossNear(g, h);
  assert.ok(h.draft);
  assert.equal(h.draftsQueued, 1, 'only 2 slots left: 1 open + 1 queued');
});

test('an open draft and the queue survive a rejoin', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl', 'key1');
  const h = g.heroOf('a');
  killBossNear(g, h);
  killBossNear(g, h);
  const open = h.draft.slice();
  g.removePlayer('a');
  g.addPlayer('a', 'A', 'karl', 'key1');
  const h2 = g.heroOf('a');
  assert.deepEqual(h2.draft, open);
  assert.equal(h2.draftsQueued, 1);
});

test('picking via handle adds the relic, recalculates and clears the draft', () => {
  const { g, h } = heroWith([]);
  h.draft = ['wurstbrot', 'zahnstocher', 'gral'];
  const hp0 = h.maxHp, dmg0 = h.dmg;
  g.drainEvents();
  g.handle('a', { t: 'relic', i: 1 });
  assert.deepEqual(h.relics, ['zahnstocher']);
  assert.equal(h.draft, null);
  approx(h.maxHp, hp0 * 0.9, 'hp handicap applied');
  approx(h.dmg, dmg0 * 1.2, 'dmg bonus applied');
  assert.ok(g.drainEvents().some((e) => e.k === 'msg' && e.key === 'msg.relic' && e.p.relic === 'zahnstocher'));
});

test('invalid picks are ignored and keep the draft', () => {
  const { g, h } = heroWith([]);
  g.handle('a', { t: 'relic', i: 0 }); // no draft: no-op
  assert.deepEqual(h.relics, []);
  h.draft = ['wurstbrot', 'zahnstocher', 'gral'];
  for (const i of [3, 99, -1]) {
    g.handle('a', { t: 'relic', i });
    assert.deepEqual(h.relics, [], `i=${i}`);
    assert.deepEqual(h.draft, ['wurstbrot', 'zahnstocher', 'gral']);
  }
});

test(`no draft once a hero holds MAX_RELICS (${MAX_RELICS}) relics`, () => {
  const keys = Object.keys(RELICS);
  const { g, h } = heroWith(keys.slice(0, MAX_RELICS));
  killBossNear(g, h);
  assert.equal(h.draft, null);
  // One below the limit still drafts.
  const o = heroWith(keys.slice(0, MAX_RELICS - 1));
  killBossNear(o.g, o.h);
  assert.equal(o.h.draft.length, 3);
});

test('drafts never offer a relic the hero already owns, nor duplicates', () => {
  const owned = ['gral', 'ente', 'klammer', 'wurstbrot', 'socke'];
  for (let seed = 1; seed <= 40; seed++) {
    const { g, h } = heroWith(owned, { seed });
    killBossNear(g, h);
    assert.equal(new Set(h.draft).size, h.draft.length, `seed ${seed} duplicates`);
    for (const k of h.draft) assert.ok(!owned.includes(k), `seed ${seed}: offered owned ${k}`);
  }
  // draftRelics itself: a pool smaller than n returns what is left.
  const all = Object.keys(RELICS);
  assert.deepEqual(draftRelics(all.slice(1), 3, Math.random), [all[0]]);
  assert.deepEqual(draftRelics(all, 3, Math.random), []);
});

test('laktose mutator offers 4 relics per draft', () => {
  const { g, h } = heroWith([], { mutators: ['laktose'] });
  killBossNear(g, h);
  assert.equal(h.draft.length, 4);
  assert.equal(new Set(h.draft).size, 4);
  const last = h.draft[3];
  g.handle('a', { t: 'relic', i: 3 });
  assert.deepEqual(h.relics, [last], 'fourth choice can be picked');
});

test('a full draft-and-pick loop up to MAX_RELICS', () => {
  const { g, h } = heroWith([]);
  for (let i = 0; i < MAX_RELICS + 2; i++) {
    killBossNear(g, h);
    if (h.draft) g.handle('a', { t: 'relic', i: i % 3 });
  }
  assert.equal(h.relics.length, MAX_RELICS);
  assert.equal(new Set(h.relics).size, MAX_RELICS);
  assert.deepEqual(h.mods, sumMods(h.relics, []));
});

// ---------------------------------------------------------------- relic effects

// How a hero's value under one mod key is measured through the game's public behaviour.
const MEASURE = {
  dmg: (g, h) => h.dmg,
  atkSpeed: (g, h) => 1 / h.atkCd,
  hp: (g, h) => h.maxHp,
  armor: (g, h) => h.armor,
  speed: (g, h) => h.speed,
  mpRegen: (g, h) => h.mpRegen,
  cdr: (g, h) => h.cdr,
  lifesteal: (g, h) => h.lifesteal,
  aoe: (g, h) => g.heroAbility(h, 'civilService').radius,
  manaCost: (g, h) => g.heroAbility(h, 'civilService').mana,
  heal: (g, h) => {
    const t = g.spawnCreep('peasant', 0, 0, 'main');
    t.team = 0; t.maxHp = 1e6; t.hp = 1;
    return g.healUnit(h, t, 100);
  },
  healTaken: (g, h) => { h.hp = 1; return g.healUnit(null, h, 100); },
  dmgTaken: (g, h) => { h.maxHp = h.hp = 1e9; return g.damage(null, h, 1000, 'magic'); },
  gold: (g, h) => {
    const c = g.spawnCreep('raubritter', h.x + 2, h.y, 'main', { goldMult: 100 });
    const g0 = h.gold;
    g.damage(h, c, 1e12, 'magic');
    return (h.gold - g0) / c.gold;
  },
  xp: (g, h) => { const x0 = h.xp; g.giveXp(h, 10); return h.xp - x0; },
};
const FLAT = new Set(['cdr', 'lifesteal']);

for (const [key, r] of Object.entries(RELICS)) {
  test(`relic ${key}: every mod shows on the hero`, () => {
    const keys = Object.keys(r.mods || {});
    assert.ok(keys.length > 0, 'relic has mods');
    for (const k of keys) {
      assert.ok(MOD_KEYS.includes(k), `${k} is a known key`);
      const base = heroWith([]), withR = heroWith([key]);
      const v0 = MEASURE[k](base.g, base.h), v1 = MEASURE[k](withR.g, withR.h);
      if (FLAT.has(k)) approx(v1 - v0, r.mods[k], `${key}.${k} flat`);
      else if (k === 'manaCost') assert.equal(v1, Math.round(v0 * (1 + r.mods[k])), `${key}.${k}`);
      else if (k === 'atkSpeed' && r.mods[k] > 0) {
        // additive with agility: (1 + agi + relic) / (1 + agi)
        const f0 = 1 + base.h.tAgi * 0.012;
        approx(v1 / v0, (f0 + r.mods[k]) / f0, `${key}.${k} additive`, 1e-3);
      }
      else approx(v1 / v0, 1 + r.mods[k], `${key}.${k} ratio`, 1e-3);
    }
  });
}

test('gral: 10 % of damage taken becomes gold, at most 40 per second', () => {
  const { g, h } = heroWith(['gral']);
  h.maxHp = h.hp = 1e9;
  const g0 = h.gold;
  const took = g.damage(null, h, 300, 'magic');
  approx(h.gold - g0, took * 0.1, 'gold from damage');
  g.damage(null, h, 1e6, 'magic');
  approx(h.gold - g0, 40, 'capped at 40 in this second');
  g.time += 1;
  const g1 = h.gold;
  g.damage(null, h, 1e6, 'magic');
  approx(h.gold - g1, 40, 'the next second pays again');
  // Without the grail no gold.
  const o = heroWith([]);
  o.h.maxHp = o.h.hp = 1e9;
  const o0 = o.h.gold;
  o.g.damage(null, o.h, 300, 'magic');
  assert.equal(o.h.gold, o0);
});

test('gral: healing received -15 %, lifesteal and potions included', () => {
  const { g, h } = heroWith(['gral']);
  h.hp = 1;
  approx(g.healUnit(null, h, 100, false), 85, 'non-spell heal');
  h.hp = 1;
  h.items[0] = 'potHealth'; h.charges[0] = 1;
  g.usePotion(h, 0);
  approx(h.hp - 1, h.maxHp * ITEMS.potHealth.heal * 0.85, 'potion');
});

test('ente: +15 % cdr but Robin loses the ambush crit from bush camo', () => {
  const hitOnce = (relics, camo) => {
    const { g, h } = heroWith(relics, { type: 'robin' });
    const c = g.spawnCreep('raubritter', h.x + 3, h.y, 'main', { hpMult: 1000 });
    c.stun = 99; h.stun = 99; // nobody acts on their own
    g.rebuildGrid();
    if (camo) { h.mp = h.maxMp; g.castNow(h, 1, h.x, h.y, 0); assert.equal(h.ambush, 2); }
    // Only Robin's own hits count (the castle shoots at the creep too).
    let dealt = 0;
    const dmg = g.damage.bind(g);
    g.damage = (s, t, a, ty) => { const r = dmg(s, t, a, ty); if (s === h && t === c) dealt += r; return r; };
    g.attack(h, c);
    run(g, 1);
    assert.equal(h.ambush, 0, 'ambush consumed');
    return dealt;
  };
  const plain = hitOnce([], false), crit = hitOnce([], true);
  approx(crit / plain, 2, 'bush camo doubles the first shot', 1e-6);
  const duck = hitOnce(['ente'], true), duckPlain = hitOnce(['ente'], false);
  approx(duck, duckPlain, 'duck: no ambush crit', 1e-6);
  approx(heroWith(['ente']).h.cdr, 0.15, 'ente cdr');
});

test('klammer: friendly ability radius -10 % (also in the telegraph)', () => {
  const { g, h } = heroWith(['klammer']);
  approx(g.heroAbility(h, 'civilService').radius, ABILITIES.civilService.radius * 0.9, 'radius');
  approx(g.heroAbility(h, 'roar').radius, ABILITIES.roar.radius * 0.9, 'self radius');
  h.mp = h.maxMp;
  g.drainEvents();
  g.castNow(h, 2, h.x + 3, h.y, 0);
  const t = g.drainEvents().find((e) => e.k === 'tele' && e.ab === 'civilService');
  assert.equal(t.r, Math.round(ABILITIES.civilService.radius * 0.9 * 10) / 10);
  // Unmodified heroes get the original data object back.
  const o = heroWith([]);
  assert.equal(o.g.heroAbility(o.h, 'civilService'), ABILITIES.civilService);
});

test('klammer: boss telegraphs warn 0.5 s longer and hit later', () => {
  const { g, h, b } = bossArena('barbarossa', { relics: ['klammer'] });
  b.aoeT = 0;
  bossMechanics(g, b, TICK);
  const tele = g.drainEvents().find((e) => e.k === 'tele' && e.kind === 'danger');
  assert.ok(tele);
  assert.equal(tele.d, BOSS_WARN + 0.5);
  assert.equal(tele.d, 2);
  b.stun = 99;
  const hp0 = h.hp;
  run(g, 1.7);
  assert.equal(h.hp, hp0, 'no hit before 2.0 s');
  const hpMid = h.hp;
  run(g, 0.5);
  assert.ok(h.hp < hpMid, 'hit lands after 2.0 s');
});

test('klammer delay does not stack across heroes and needs the hero in the boss zone', () => {
  const { g, b } = bossArena('barbarossa', { relics: ['klammer'] });
  g.addPlayer('b', 'B', 'robin');
  const o = g.heroOf('b');
  o.relics = ['klammer']; g.recalc(o, true);
  o.zone = 'garden1'; o.x = 62; o.y = 61;
  g.rebuildGrid();
  b.aoeT = 0;
  bossMechanics(g, b, TICK);
  assert.equal(g.drainEvents().find((e) => e.k === 'tele').d, 2);
  // Klammer holder elsewhere: normal warning.
  const x = bossArena('barbarossa');
  x.g.addPlayer('b', 'B', 'robin');
  const far = x.g.heroOf('b');
  far.relics = ['klammer']; x.g.recalc(far, true); // stays in main
  x.b.aoeT = 0;
  bossMechanics(x.g, x.b, TICK);
  assert.equal(x.g.drainEvents().find((e) => e.k === 'tele').d, BOSS_WARN);
});

test('every boss area attack honours klammer (warning) and verstimmt (size)', () => {
  const aoeTele = (type, opts) => {
    const { g, b } = bossArena(type, opts);
    b.aoeT = 0;
    bossMechanics(g, b, TICK);
    const t = g.drainEvents().find((e) => e.k === 'tele' && e.kind === 'danger');
    assert.ok(t, `${type} telegraphs`);
    return t;
  };
  for (const type of Object.keys(BOSS_PATTERNS)) {
    const base = aoeTele(type, {});
    assert.equal(base.d, BOSS_WARN, `${type} normal warning`);
    assert.equal(aoeTele(type, { relics: ['klammer'] }).d, BOSS_WARN + 0.5, `${type} klammer warning`);
    const big = aoeTele(type, { mutators: ['verstimmt'] });
    const size = (t) => (t.shape === 'line' ? t.w : t.r);
    approx(size(big) / size(base), 1.25, `${type} ${base.shape} size`, 0.03);
  }
});

// ---------------------------------------------------------------- mutators

test('validateMutators: 1-1-1 rule, first per category wins', () => {
  assert.deepEqual(MUTATOR_CATS, ['economy', 'mechanics', 'hero']);
  assert.deepEqual(validateMutators(['inflation', 'wucher', 'verstimmt', 'pestjahr', 'laktose', 'fastenzeit']),
    ['inflation', 'verstimmt', 'laktose']);
  assert.deepEqual(validateMutators(['bussgang', 'zehnt']), ['bussgang', 'zehnt']);
  assert.deepEqual(validateMutators(['zehnt', 'zehnt']), ['zehnt']);
  for (const k of Object.keys(MUTATORS)) assert.ok(MUTATOR_CATS.includes(MUTATORS[k].cat), k);
});

test('validateMutators: junk input', () => {
  for (const junk of [undefined, null, 42, 'inflation', {}, { 0: 'inflation', length: 1 }, true]) {
    assert.deepEqual(validateMutators(junk), [], String(junk));
  }
  assert.deepEqual(validateMutators([null, undefined, 7, {}, [], 'toString', '__proto__', 'constructor',
    'hasOwnProperty', 'INFLATION', '', 'verstimmt']), ['verstimmt']);
  const g = new Game({ firstWaveDelay: 1e9, mutators: ['toString', 'wucher', 'inflation', 'fastenzeit', 'laktose'] });
  assert.deepEqual(g.mutators, ['wucher', 'fastenzeit']);
  approx(g.ablass, 1.4, 'ablass of the kept ones');
  assert.deepEqual(new Game({ firstWaveDelay: 1e9 }).mutators, []);
});

test('inflation: prices climb 5 % per 120 s, capped at 50 %, kills give +20 % gold', () => {
  const g = quiet(['inflation']);
  g.addPlayer('a', 'A', 'karl');
  const h = g.heroOf('a');
  g.step(TICK);
  assert.equal(g.inflation, 0);
  assert.equal(g.priceOf('dagger'), ITEMS.dagger.cost);
  g.time = 600; g.step(TICK); // 5 steps
  approx(g.inflation, 0.25, 'inflation after 10 min');
  assert.equal(g.priceOf('dagger'), Math.round(ITEMS.dagger.cost * 1.25));
  assert.equal(g.snapshot('a').inf, 0.25);
  h.gold = 10000;
  g.handle('a', { t: 'buy', item: 'dagger' });
  assert.equal(h.gold, 10000 - Math.round(ITEMS.dagger.cost * 1.25));
  g.time = 1e5; g.step(TICK);
  assert.equal(g.inflation, 0.5);
  assert.equal(g.priceOf('potHealth'), Math.round(ITEMS.potHealth.cost * 1.5));
  // Gold: +20 % mod and +20 % Ablass.
  approx(modMult(h.mods, 'gold'), 1.2, 'gold mult');
  // Without the mutator there is no inflation.
  const o = quiet();
  o.time = 1e5; o.step(TICK);
  assert.equal(o.inflation, 0);
  assert.equal(o.priceOf('dagger'), ITEMS.dagger.cost);
});

test('wucher: tomes and potions 50 % dearer, items unchanged', () => {
  const g = quiet(['wucher']);
  g.addPlayer('a', 'A', 'karl');
  const h = g.heroOf('a');
  assert.equal(g.priceOf('tomeStr'), 150);
  assert.equal(g.priceOf('potHealth'), 90);
  assert.equal(g.priceOf('dagger'), ITEMS.dagger.cost);
  h.gold = 1000;
  g.handle('a', { t: 'buy', item: 'tomeStr', qty: 2 });
  // The second copy is a touch dearer (tome price rise), on top of the 50 % mutator.
  assert.equal(h.gold, 1000 - 150 - itemPrice(ITEMS.tomeStr, 0, 0.5, 1));
  assert.equal(h.tomes, 2);
  // itemPrice directly
  assert.equal(itemPrice(ITEMS.potMana, 0.1, 0.5), Math.round(60 * 1.1 * 1.5));
});

test('zehnt: selling refunds nothing', () => {
  for (const [mu, refund] of [[[], Math.floor(ITEMS.dagger.cost * 0.5)], [['zehnt'], 0]]) {
    const g = quiet(mu);
    g.addPlayer('a', 'A', 'karl');
    const h = g.heroOf('a');
    h.gold = ITEMS.dagger.cost;
    g.handle('a', { t: 'buy', item: 'dagger' });
    assert.equal(h.items[0], 'dagger');
    g.handle('a', { t: 'sell', slot: 0 });
    assert.equal(h.items[0], null);
    assert.equal(h.gold, refund, mu.join() || 'none');
  }
});

test('verstimmt: boss danger zones 25 % larger, hit the bigger area, +25 % xp', () => {
  const r = (mu) => {
    const { g, b } = bossArena('barbarossa', { mutators: mu });
    b.aoeT = 0;
    bossMechanics(g, b, TICK);
    return g.drainEvents().find((e) => e.k === 'tele' && e.kind === 'danger').r;
  };
  assert.equal(r([]), 4.5);
  assert.equal(r(['verstimmt']), Math.round(4.5 * 1.25 * 10) / 10);
  // Line attacks get wider too.
  const w = (mu) => {
    const { g, b } = bossArena('relicGuard', { mutators: mu, dx: 4 });
    b.aoeT = 0;
    bossMechanics(g, b, TICK);
    return g.drainEvents().find((e) => e.k === 'tele' && e.shape === 'line').w;
  };
  approx(w(['verstimmt']) / w([]), 1.25, 'line width');
  // Karl (r 0.6) at 5.6 from the boss: outside 4.5, inside 5.625.
  for (const [mu, hit] of [[[], false], [['verstimmt'], true]]) {
    const { g, h, b } = bossArena('barbarossa', { mutators: mu, dx: 5.6 });
    b.aoeT = 0;
    bossMechanics(g, b, TICK);
    b.stun = 99; h.stun = 99;
    const hp0 = h.hp;
    run(g, 1.7);
    assert.equal(h.hp < hp0, hit, `hit with ${mu.join() || 'none'}`);
  }
  const { g, h } = heroWith([], { mutators: ['verstimmt'] });
  const x0 = h.xp;
  g.giveXp(h, 10);
  approx(h.xp - x0, 12.5, 'xp');
});

test('verstimmt: featherStorm danger zone is also 25 % larger', () => {
  const { g, b } = bossArena('battleChicken', { mutators: ['verstimmt'] });
  b.specialT = 0;
  bossMechanics(g, b, TICK);
  const t = g.drainEvents().find((e) => e.k === 'tele' && e.ab === 'bossFeathers');
  assert.equal(t.r, 7.5, 'feather storm radius should be 6 * 1.25');
});

test('hetzpredigt: creeps 15 % faster', () => {
  const a = quiet().spawnCreep('peasant', 20, 20, 'main');
  const b = quiet(['hetzpredigt']).spawnCreep('peasant', 20, 20, 'main');
  approx(b.speed / a.speed, 1.15, 'speed');
});

test('pestjahr: creep HP +25 %', () => {
  const a = quiet().spawnCreep('raubritter', 20, 20, 'main');
  const b = quiet(['pestjahr']).spawnCreep('raubritter', 20, 20, 'main');
  assert.equal(b.maxHp, Math.round(a.maxHp * 1.25));
  assert.equal(b.hp, b.maxHp);
});

test('laktose: spell heals slow the healed hero for 1.5 s, potions and lifesteal do not', () => {
  const g = quiet(['laktose']);
  g.addPlayer('a', 'A', 'hildegard');
  g.addPlayer('b', 'B', 'karl');
  const h = g.heroOf('a'), ally = g.heroOf('b');
  ally.x = h.x + 1; ally.y = h.y; ally.hp = ally.maxHp / 2;
  g.rebuildGrid();
  h.mp = h.maxMp;
  g.castNow(h, 0, h.x, h.y, 0); // herbHeal
  assert.ok(ally.hp > ally.maxHp / 2, 'healed');
  approx(ally.slowT, 1.5, 'slow time');
  assert.equal(ally.slowF, 0.7);
  // Potion: no slow.
  const o = g.heroOf('b');
  o.slowT = 0; o.slowF = 1; o.hp = 10;
  o.items[0] = 'potHealth'; o.charges[0] = 1;
  g.usePotion(o, 0);
  assert.equal(o.slowT, 0);
  // Lifesteal: no slow.
  o.items[1] = 'dagger'; g.recalc(o);
  const c = g.spawnCreep('raubritter', o.x + 1, o.y, 'main', { hpMult: 100 });
  g.damage(o, c, 100, 'phys');
  assert.equal(o.slowT, 0);
  // Without the mutator: no slow.
  const n = quiet();
  n.addPlayer('a', 'A', 'karl');
  const k = n.heroOf('a'); k.hp = 1;
  n.healUnit(k, k, 100);
  assert.equal(k.slowT, 0);
});

test('fastenzeit: hero max HP -15 %', () => {
  approx(heroWith([], { mutators: ['fastenzeit'] }).h.maxHp / heroWith([]).h.maxHp, 0.85, 'max hp');
});

test('bussgang: respawn takes 50 % longer', () => {
  for (const [mu, f] of [[[], 1], [['bussgang'], 1.5]]) {
    const { g, h } = heroWith([], { mutators: mu });
    g.damage(null, h, 1e9, 'magic');
    assert.ok(h.dead);
    approx(h.respawnT, (4 + h.level * 0.4) * f, mu.join() || 'none');
  }
});

// ---------------------------------------------------------------- snapshot & saves

test('snapshot carries relics, draft, mutators, ablass and inflation', () => {
  const g = quiet(['inflation', 'pestjahr']);
  g.addPlayer('a', 'A', 'karl');
  const h = g.heroOf('a');
  let s = g.snapshot('a');
  assert.deepEqual(s.mu, ['inflation', 'pestjahr']);
  assert.equal(s.ab, 1.5);
  assert.equal(s.inf, 0);
  assert.deepEqual(s.me.rl, []);
  assert.equal(s.me.dr, null);
  killBossNear(g, h);
  s = g.snapshot('a');
  assert.deepEqual(s.me.dr, h.draft);
  const pick = h.draft[2];
  g.handle('a', { t: 'relic', i: 2 });
  s = g.snapshot('a');
  assert.deepEqual(s.me.rl, [pick]);
  assert.equal(s.me.dr, null);
  // JSON round trip (what the server sends).
  const j = JSON.parse(JSON.stringify(s));
  assert.deepEqual(j.me.rl, [pick]);
  assert.deepEqual(j.mu, ['inflation', 'pestjahr']);
});

test('leaving and rejoining with the same key keeps relics and their stats', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl', 'browser1.tab1');
  const h = g.heroOf('a');
  h.draft = ['wurstbrot', 'ente', 'gral'];
  g.handle('a', { t: 'relic', i: 0 });
  h.draft = ['ente', 'gral', 'socke'];
  g.handle('a', { t: 'relic', i: 0 });
  const hp = h.maxHp, cdr = h.cdr;
  g.removePlayer('a');
  g.addPlayer('a2', 'A', 'robin', 'browser1.tab2');
  const r = g.heroOf('a2');
  assert.equal(r.type, 'karl');
  assert.deepEqual(r.relics, ['wurstbrot', 'ente']);
  approx(r.maxHp, hp, 'max hp');
  approx(r.cdr, cdr, 'cdr');
  assert.notEqual(r.relics, h.relics, 'a copy, not the departed hero array');
  // A different browser key starts fresh.
  g.addPlayer('b', 'B', 'karl', 'browser2.tab1');
  assert.deepEqual(g.heroOf('b').relics, []);
});

// ---------------------------------------------------------------- boss phase 2

test('below 50 % HP a boss enters phase 2 once, with an event', () => {
  const { g, b } = bossArena('barbarossa');
  b.hp = b.maxHp * 0.51;
  bossMechanics(g, b, TICK);
  assert.ok(!b.phase2);
  b.hp = b.maxHp * 0.49;
  bossMechanics(g, b, TICK);
  assert.equal(b.phase2, true);
  assert.ok(b.specialT <= 1);
  const ev = g.drainEvents();
  assert.ok(ev.some((e) => e.k === 'msg' && e.key === 'msg.bossPhase' && e.p.boss === 'barbarossa'));
  assert.ok(ev.some((e) => e.k === 'fx' && e.ab === 'bossPhase'));
  bossMechanics(g, b, TICK);
  assert.ok(!g.drainEvents().some((e) => e.key === 'msg.bossPhase'), 'only once');
});

test('phase 2 special cooldown is x0.7', () => {
  const cdAfter = (phase2) => {
    const { g, b } = bossArena('barbarossa');
    if (phase2) { b.hp = b.maxHp * 0.4; b.phase2 = true; }
    b.specialT = 0;
    bossMechanics(g, b, TICK);
    return b.specialT;
  };
  approx(cdAfter(true) / cdAfter(false), 0.7, 'cooldown ratio');
});

const specialCase = (type, phase2) => {
  const arena = bossArena(type);
  const { g, b } = arena;
  if (phase2) { b.hp = b.maxHp * 0.4; b.phase2 = true; }
  b.specialT = 0;
  bossMechanics(g, b, TICK);
  return arena;
};
const summons = (g, b, type) => [...g.units.values()].filter((u) => u.type === type && !u.dead && u.zone === b.zone).length;

test('phase 2 summons more adds (guards, monks)', () => {
  for (const [boss, add] of [['barbarossa', 'landsknecht'], ['ablass', 'monk']]) {
    const p1 = specialCase(boss, false), p2 = specialCase(boss, true);
    assert.equal(summons(p1.g, p1.b, add), 4, `${boss} phase 1`);
    assert.equal(summons(p2.g, p2.b, add), 6, `${boss} phase 2`);
  }
});

test('titheCount roots robbed heroes (longer in phase 2) and takes 10 % gold', () => {
  for (const [p2, t] of [[false, 1.5], [true, 2.25]]) {
    const { g, h, b } = bossArena('titheCount');
    h.gold = 1000;
    if (p2) { b.hp = b.maxHp * 0.4; b.phase2 = true; }
    b.specialT = 0;
    bossMechanics(g, b, TICK);
    approx(h.rootT, t, `root phase${p2 ? 2 : 1}`);
    assert.equal(h.gold, 900);
    const x0 = h.x;
    assert.equal(g.moveToward(h, h.x - 5, h.y, 0.5), false);
    assert.equal(h.x, x0, 'rooted hero cannot move');
  }
  // Even a broke hero is rooted.
  const { g, h, b } = bossArena('titheCount');
  h.gold = 0;
  b.specialT = 0;
  bossMechanics(g, b, TICK);
  approx(h.rootT, 1.5, 'broke hero rooted');
});

test('battleChicken featherStorm blinds and slows (longer in phase 2)', () => {
  for (const [p2, t] of [[false, 3], [true, 4.5]]) {
    const { h } = specialCase('battleChicken', p2);
    approx(h.slowT, t, 'slow time');
    assert.equal(h.slowF, 0.7);
    approx(h.missT, t, 'miss time');
    assert.equal(h.missP, 0.5);
  }
});

test('other CC specials last longer in phase 2', () => {
  const cases = [
    ['johann', 'slowT', 2],
    ['relicGuard', 'stun', 1.2],
    ['angryGoose', 'fearT', 1.5],
  ];
  for (const [boss, key, base] of cases) {
    approx(specialCase(boss, false).h[key], base, `${boss} phase 1 ${key}`);
    approx(specialCase(boss, true).h[key], base * 1.5, `${boss} phase 2 ${key}`);
  }
});

test('phase 2 is reached in real play when heroes beat a boss down', () => {
  const { g, h, b } = bossArena('barbarossa');
  g.drainEvents();
  g.damage(h, b, b.hp * 0.6, 'magic');
  run(g, 0.2);
  assert.equal(b.phase2, true);
  assert.ok(g.drainEvents().some((e) => e.key === 'msg.bossPhase'));
});

test('dead heroes still get their relic draft', () => {
  const g = new Game({ seed: 3, firstWaveDelay: 1e9 });
  g.addPlayer('a', 'A', 'karl');
  g.addPlayer('b', 'B', 'robin');
  const h = g.heroOf('a'), killer = g.heroOf('b');
  const b = g.spawnCreep('battleChicken', killer.x + 2, killer.y, killer.zone);
  g.kill(h, null);
  g.damage(killer, b, 1e12, 'magic');
  assert.ok(h.draft && h.draft.length === 3, 'dead hero drafts');
});

test('slow cap: speed never drops below 30 % of base, relic handicaps included', () => {
  const { g, h } = heroWith(['wurstbrot', 'topfdeckel']);
  g.slow(h, 0.05, 10);
  const base = h.baseSpeed;
  assert.ok(base > 0);
  const sp = g.moveSpeed(h);
  approx(sp, base * 0.3, 'floored at 30 % of base');
});

test('snapshot carries effective mana per slot and the aoe factor', () => {
  const { g, h } = heroWith(['hufeisen', 'kochtopf']);
  const snap = g.snapshot('a');
  const me = snap.me;
  assert.ok(Array.isArray(me.mc));
  assert.equal(me.mc.length, 4);
  assert.ok(me.mc.every((x) => typeof x === 'number'));
  approx(me.aoe, 1.15, 'aoe from kochtopf', 1e-2);
});
