// Rules fixed in the revision of 11.11.2026 (SV-01, 02, 04, 05, 06, 07, 09, 10).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, DT } from '../shared/game.js';
import {
  HEROES, HERO_LIST, WEAPON_LIST, PASSIVE_LIST, EVOLVE, MAX_SLOTS, MAX_LEVEL, OFFER_INVULN, RUN_SECONDS, FINALE_LIMIT, CD_FLOOR,
} from '../shared/data.js';

const quiet = (g) => { g.spawn = () => {}; return g; };
const steps = (g, secs, each = () => {}) => { for (let i = 0; i < Math.round(secs / DT); i++) { each(); g.step(); g.events.length = 0; } };
const levelUp = (g, p) => { p.xp = p.xpNext; g.step(); };

// ---- SV-01: chest and open card pick ----

test('SV-01: a card that no longer fits is refused and the pick is drawn anew', () => {
  const g = quiet(new Game({ seed: 11 }));
  const p = g.addPlayer({ id: 'a', hero: 'karl' });
  for (const k of WEAPON_LIST) if (p.weapons.length < MAX_SLOTS && !p.weapons.some((w) => w.key === k)) g.giveWeapon(p, k);
  assert.equal(p.weapons.length, MAX_SLOTS);
  const fresh = WEAPON_LIST.find((k) => !p.weapons.some((w) => w.key === k));
  p.pending = 1;
  p.offer = [{ kind: 'weapon', key: fresh, lv: 1 }, { kind: 'heal', key: 'brotzeit', lv: 1 }];
  const before = p.offer;
  assert.equal(g.choose('a', 0), false);
  assert.equal(p.weapons.length, MAX_SLOTS, 'no 7th weapon');
  assert.equal(p.pending, 1, 'nothing spent');
  assert.ok(Array.isArray(p.offer) && p.offer !== before && p.offer.length, 'a new offer stands');
  assert.ok(p.offer.every((c) => g.fits(p, c)));
  assert.equal(p.picks.length, 0);
  assert.ok(g.choose('a', 0), 'the new offer can be picked');
  assert.equal(p.offer, null);
});

test('SV-01: apply refuses full slots, top levels and an evolution that is not ready', () => {
  const g = quiet(new Game({ seed: 2 }));
  const p = g.addPlayer({ id: 'a', hero: 'karl' });
  for (const k of PASSIVE_LIST.slice(0, MAX_SLOTS)) assert.ok(g.apply(p, { kind: 'passive', key: k, lv: 1 }));
  assert.equal(g.apply(p, { kind: 'passive', key: PASSIVE_LIST[MAX_SLOTS], lv: 1 }), false);
  assert.equal(Object.keys(p.passives).length, MAX_SLOTS);
  p.weapons[0].lv = MAX_LEVEL;
  assert.equal(g.apply(p, { kind: 'weapon', key: p.weapons[0].key, lv: 11 }), false);
  assert.equal(p.weapons[0].lv, MAX_LEVEL);
  assert.equal(g.apply(p, { kind: 'evolve', key: 'pfeil', lv: MAX_LEVEL }), false, 'not carried');
  p.gift = MAX_LEVEL;
  assert.equal(g.apply(p, { kind: 'gift', key: 'karl', lv: 11 }), false);
});

test('SV-01: a chest opened during an open pick redraws that pick (group)', () => {
  const g = quiet(new Game({ seed: 5 }));
  const a = g.addPlayer({ id: 'a', hero: 'karl' });
  const b = g.addPlayer({ id: 'b', hero: 'robin' });
  b.x = 40; b.y = 40;
  for (const k of WEAPON_LIST) if (a.weapons.length < MAX_SLOTS - 1 && !a.weapons.some((w) => w.key === k)) g.giveWeapon(a, k);
  for (const w of a.weapons) w.lv = MAX_LEVEL;
  // every card of the open pick is a weapon the chest is about to fill the last slot with
  const fresh = WEAPON_LIST.filter((k) => !a.weapons.some((w) => w.key === k)).slice(0, 3);
  a.pending = 1;
  a.offer = fresh.map((key) => ({ kind: 'weapon', key, lv: 1 }));
  const before = a.offer;
  g.pickups.push({ id: 900, kind: 'chest', x: a.x, y: a.y });
  g.step();
  assert.ok(a.weapons.length <= MAX_SLOTS && Object.keys(a.passives).length <= MAX_SLOTS);
  assert.ok(a.offer !== before, 'the open pick was drawn again');
  assert.ok(a.offer.every((c) => g.fits(a, c)), 'and only holds what still fits');
});

// ---- SV-02: cards without effect ----

test('SV-02: the Squeaky Duck is not offered once the cooldown floor is reached', () => {
  const g = quiet(new Game());
  const p = g.addPlayer({ id: 'a', hero: 'karl' });
  const duck = () => g.options(p).some((c) => c.kind === 'passive' && c.key === 'ente');
  assert.ok(duck(), 'offered at first');
  for (let lv = 1; lv <= 4; lv++) g.apply(p, { kind: 'passive', key: 'ente', lv });
  assert.ok(p.s.cd > CD_FLOOR && duck(), 'still useful below the floor');
  g.apply(p, { kind: 'passive', key: 'ente', lv: 5 });
  assert.equal(p.s.cd, CD_FLOOR);
  assert.ok(!duck(), 'level 6 would change nothing');
  for (let i = 0; i < 40; i++) assert.ok(!g.makeOffer(p).some((c) => c.key === 'ente'));
});

test('SV-02: no hero is offered a duck card that does nothing', () => {
  for (const h of HERO_LIST) {
    const g = quiet(new Game());
    const p = g.addPlayer({ id: 'a', hero: h });
    for (let lv = 1; lv <= MAX_LEVEL; lv++) g.apply(p, { kind: 'gift', key: h, lv });
    const capped = p.s.cd <= CD_FLOOR;
    const ducks = g.options(p).filter((c) => c.key === 'ente');
    const needed = EVOLVE[HEROES[h].weapon].passive === 'ente'; // the hero's first weapon evolves with it
    if (!capped) { assert.equal(ducks.length, 1, h); continue; }
    // at the floor only the first duck of a build that needs it for an evolution may stay
    assert.equal(ducks.length, needed ? 1 : 0, `${h}: ${ducks.map((c) => c.lv)}`);
    if (needed) { assert.equal(ducks[0].lv, 1); g.apply(p, ducks[0]); assert.equal(g.options(p).filter((c) => c.key === 'ente').length, 0, h); }
  }
});

// ---- SV-04: time limit of the finale ----

test('SV-04: the night lost on the time limit says so; a fall does not', () => {
  const g = quiet(new Game());
  g.addPlayer({ id: 'a', hero: 'karl' });
  g.t = RUN_SECONDS + FINALE_LIMIT - 1;
  g.step();
  assert.equal(g.result, null);
  g.t = RUN_SECONDS + FINALE_LIMIT + 1;
  g.step();
  assert.equal(g.result, 'loss');
  assert.equal(g.summary().timeUp, true);
  assert.ok(g.players[0].alive, 'the hero still stood');
  const h = quiet(new Game());
  const p = h.addPlayer({ id: 'a', hero: 'karl' });
  h.hurtPlayer(p, 99999);
  h.step();
  assert.equal(h.result, 'loss');
  assert.equal(h.summary().timeUp, false);
});

// ---- SV-05: take-back card only on the milestone ----

test('SV-05: the take-back card comes with the milestone level-up only', () => {
  const g = quiet(new Game({ seed: 3 }));
  const p = g.addPlayer({ id: 'a', hero: 'karl' });
  p.level = 9;
  levelUp(g, p);
  assert.equal(p.level, 10);
  assert.equal(p.offer.length, 4);
  assert.ok(p.offer.some((c) => c.kind === 'respec'));
  const first = p.offer;
  // a chest redraws the pick: the card stays
  g.rerollOffer(p);
  assert.ok(p.offer !== first && p.offer.some((c) => c.kind === 'respec'));
  const i = p.offer.findIndex((c) => c.kind !== 'respec');
  assert.ok(g.choose('a', i));
  for (let lv = 11; lv <= 17; lv++) {
    levelUp(g, p);
    assert.equal(p.level, lv);
    assert.equal(p.offer.length, 3, `level ${lv}`);
    assert.ok(!p.offer.some((c) => c.kind === 'respec'), `level ${lv}`);
    assert.ok(g.choose('a', 0));
  }
  p.level = 19;
  levelUp(g, p);
  assert.ok(p.offer.some((c) => c.kind === 'respec'), 'level 20 again');
});

test('SV-05: after taking it back the refunded picks come without a second take-back card', () => {
  const g = quiet(new Game({ seed: 3 }));
  const p = g.addPlayer({ id: 'a', hero: 'karl' });
  p.level = 9;
  levelUp(g, p);
  g.apply(p, { kind: 'passive', key: 'wurstbrot', lv: 1 });
  assert.ok(g.choose('a', p.offer.findIndex((c) => c.kind === 'respec')));
  steps(g, 0.1);
  assert.ok(p.offer && !p.offer.some((c) => c.kind === 'respec'));
});

// ---- SV-06: experience gem of a fallen hero ----

test('SV-06: a gem flying to a hero who falls can be taken by another', () => {
  const g = quiet(new Game({ seed: 3 }));
  const a = g.addPlayer({ id: 'a', hero: 'karl' });
  const b = g.addPlayer({ id: 'b', hero: 'karl' });
  a.x = 0; a.y = 0; b.x = 3; b.y = 0;
  g.gems.push({ id: 700, x: 3, y: 0.2, v: 10, fly: 'a' }); // already on its way to a
  g.hurtPlayer(a, 99999);
  assert.ok(!a.alive);
  const xp = b.xp;
  steps(g, 1);
  assert.ok(b.xp > xp, `b got ${b.xp - xp}`);
  assert.equal(g.gems.length, 0);
});

test('SV-06: a gem keeps flying to its living hero', () => {
  const g = quiet(new Game({ seed: 3 }));
  const a = g.addPlayer({ id: 'a', hero: 'karl' });
  const b = g.addPlayer({ id: 'b', hero: 'karl' });
  a.x = 0; a.y = 0; b.x = 1.5; b.y = 0;
  g.gems.push({ id: 701, x: 1.4, y: 0, v: 10, fly: 'a' });
  steps(g, 0.3);
  assert.equal(g.gems[0]?.fly ?? 'a', 'a');
});

// ---- SV-07: phase change of the Black Knight ----

test('SV-07: the hit that ends a phase is deducted once', () => {
  const g = quiet(new Game());
  g.addPlayer({ id: 'a', hero: 'karl' });
  const k = g.addEnemy('blackKnight', 8, 0);
  g.startFinale(k);
  const floor = (k.maxHp * 2) / 3;
  k.hp = floor + 100;
  g.hurtEnemy(k, 300 + k.armor, null, 0, 0, 0);
  assert.equal(k.phase, 2);
  assert.ok(Math.abs(k.hp - floor) < 1e-6, `hp ${k.hp} instead of ${floor}`);
  assert.ok(k.shieldT > 0);
});

// ---- SV-09: shield during card picks ----

// Seconds in which a hit would be refused, while the hero keeps taking the offered cards.
function shieldedSeconds(g, p, secs, pickEvery = 0.5) {
  let shielded = 0, since = 0;
  for (let i = 0; i < Math.round(secs / DT); i++) {
    const hp = p.hp;
    g.hurtPlayer(p, 1);
    if (p.hp === hp) shielded += DT; else p.hp = hp;
    p.hitT = 0;
    since += DT;
    if (p.offer && since >= pickEvery) { since = 0; g.choose(p.id, 0); }
    g.step();
    g.events.length = 0;
  }
  return shielded;
}

test('SV-09: queued picks share one shield of five seconds', () => {
  const g = quiet(new Game({ seed: 8 }));
  const p = g.addPlayer({ id: 'a', hero: 'karl' });
  p.invulnT = 0;
  p.level = 4; p.pending = 3; // three picks waiting, as after a refund
  p.hp = p.maxHp = 100000;
  const s = shieldedSeconds(g, p, 20, 2); // dawdling over three picks: 6 s open
  assert.ok(s <= OFFER_INVULN + 0.2, `${s} s shielded`);
  assert.ok(s >= OFFER_INVULN - 0.5, `${s} s shielded, shield still works`);
});

test('SV-09: a late joiner with many start cards is not safe for long', () => {
  const g = quiet(new Game({ seed: 8 }));
  const a = g.addPlayer({ id: 'a', hero: 'karl' });
  a.level = 12;
  g.t = 100;
  const b = g.addPlayer({ id: 'b', hero: 'robin' });
  assert.equal(b.pending, 11);
  b.hp = b.maxHp = 100000;
  a.x = b.x + 50; // out of the way
  const s = shieldedSeconds(g, b, 25);
  assert.ok(s <= OFFER_INVULN + 3 + 0.3, `${s} s shielded`);
});

test('SV-09: each level-up on an empty queue brings a fresh shield', () => {
  const g = quiet(new Game({ seed: 8 }));
  const p = g.addPlayer({ id: 'a', hero: 'karl' });
  p.invulnT = 0;
  p.hp = p.maxHp = 100000;
  levelUp(g, p);
  steps(g, 6);
  assert.ok(p.offerT >= OFFER_INVULN, 'first shield used up');
  g.choose('a', 0);
  steps(g, 1);
  levelUp(g, p);
  assert.ok(p.offer && p.offerT < 0.5, `fresh shield: ${p.offerT}`);
});

// ---- SV-10: Wurstbrot after taking everything back ----

test('SV-10: re-picking Wurstbrot after "all new" does not heal', () => {
  const g = quiet(new Game({ seed: 3 }));
  const p = g.addPlayer({ id: 'a', hero: 'karl' });
  for (let lv = 1; lv <= 5; lv++) g.apply(p, { kind: 'passive', key: 'wurstbrot', lv });
  p.hp = 50;
  p.from = 0;
  g.respec(p);
  assert.ok(p.redo > 0);
  for (let lv = 1; lv <= 5; lv++) g.apply(p, { kind: 'passive', key: 'wurstbrot', lv });
  assert.ok(p.maxHp > 140);
  assert.equal(p.hp, 50, 'the same health as before, not the gain on top');
});

test('SV-10: the health before "all new" is kept, not lost', () => {
  const g = quiet(new Game({ seed: 3 }));
  const p = g.addPlayer({ id: 'a', hero: 'karl' });
  for (let lv = 1; lv <= 5; lv++) g.apply(p, { kind: 'passive', key: 'wurstbrot', lv });
  p.hp = p.maxHp - 20;
  const before = p.hp;
  p.from = 0;
  g.respec(p);
  // the picks come back through the offer, as in play
  for (let i = 0; i < 20 && p.redo > 0; i++) {
    g.step();
    const j = p.offer.findIndex((c) => c.key === 'wurstbrot');
    g.choose('a', j >= 0 ? j : 0);
  }
  assert.ok(p.hp <= before + 1e-6, `${p.hp} vs ${before}`);
});
