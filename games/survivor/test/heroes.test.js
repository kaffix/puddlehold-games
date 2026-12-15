import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, DT } from '../shared/game.js';
import { HEROES, HERO_LIST, WEAPONS, MAX_LEVEL, levelEffect } from '../shared/data.js';
import { encodeSnapshot, decodeSnapshot } from '../shared/snapshot.js';

const quiet = (g) => { g.spawn = () => {}; return g; };
const run = (g, secs) => { for (let i = 0; i < Math.round(secs / DT); i++) g.step(); };
const solo = (hero, weapon) => {
  const g = quiet(new Game({ seed: 7 }));
  const p = g.addPlayer({ id: 'a', hero });
  if (weapon) { p.weapons = []; g.giveWeapon(p, weapon); }
  return { g, p };
};

test('all twenty heroes (ten Siege, ten Sultanate) can be picked, each with an own weapon and gift', () => {
  assert.equal(HERO_LIST.length, 20);
  const weapons = new Set(HERO_LIST.map((h) => HEROES[h].weapon));
  assert.equal(weapons.size, 20);
  for (const h of HERO_LIST) {
    assert.ok(WEAPONS[HEROES[h].weapon], h);
    assert.ok(HEROES[h].gift.icon, h);
  }
});

test('the gift is offered until its last level and raises only its own stats', () => {
  const { g, p } = solo('lancelot');
  assert.equal(p.gift, 0);
  const armor = p.s.armor, speed = p.s.speed, hp = p.maxHp;
  assert.ok(g.options(p).some((c) => c.kind === 'gift' && c.key === 'lancelot' && c.lv === 1));
  for (let i = 0; i < MAX_LEVEL; i++) g.apply(p, { kind: 'gift', key: 'lancelot', lv: i + 1 });
  assert.equal(p.gift, MAX_LEVEL);
  assert.equal(p.s.armor, armor + HEROES.lancelot.gift.armor * levelEffect(MAX_LEVEL));
  assert.ok(Math.abs(p.s.speed - speed * (1 + HEROES.lancelot.gift.speedMult * levelEffect(MAX_LEVEL))) < 1e-9);
  assert.equal(p.maxHp, hp);
  assert.ok(!g.options(p).some((c) => c.kind === 'gift'));
  assert.equal(Object.keys(p.passives).length, 0, 'the gift takes no relic slot');
});

test('the squeaking pulse hurts everything around and slows it', () => {
  const { g } = solo('lancelot');
  const near = g.addEnemy('landsknecht', 1.5, 0);
  const far = g.addEnemy('landsknecht', 6, 0);
  near.speed = far.speed = 0;
  run(g, 0.7);
  assert.ok(near.hp < near.maxHp);
  assert.ok(near.slowT > 0);
  assert.equal(far.hp, far.maxHp);
});

test('slowed enemies walk at half speed', () => {
  const step = (slow) => {
    const { g, p } = solo('karl');
    p.weapons = [];
    const e = g.addEnemy('peasant', 8, 0);
    e.slowT = slow;
    const x0 = e.x;
    g.step();
    return x0 - e.x;
  };
  const free = step(0), slowed = step(5);
  assert.ok(Math.abs(slowed - free * 0.5) < 1e-6, `${slowed} vs ${free}`);
});

test('the poison vial leaves a puddle that keeps hurting', () => {
  const { g, p } = solo('glyphosat');
  const e = g.addEnemy('raubritter', 3, 0);
  e.speed = 0;
  e.hp = e.maxHp = 5000;
  run(g, 1.3);
  const pool = g.zones.find((z) => z.kind === 'pool');
  assert.ok(pool, 'a puddle lies on the ground');
  const hp1 = e.hp;
  run(g, 1.5);
  assert.ok(e.hp < hp1, 'it ticks again later');
  p.weapons = []; // no new vials
  run(g, 5);
  assert.ok(!g.zones.some((z) => z.kind === 'pool'), 'and dries up');
});

test('off-key notes slow what they hit', () => {
  const { g } = solo('barde');
  const e = g.addEnemy('landsknecht', 4, 0);
  e.speed = 0;
  run(g, 1.5);
  assert.ok(e.hp < e.maxHp);
  assert.ok(e.slowT > 0);
});

test('the teddy slap hits the closest enemy and the crowd around it', () => {
  const { g } = solo('kuschelbaer');
  const a = g.addEnemy('landsknecht', 2, 0);
  const b = g.addEnemy('landsknecht', 2.6, 0.5);
  const c = g.addEnemy('landsknecht', 8, 0);
  for (const e of [a, b, c]) e.speed = 0;
  run(g, 0.7);
  assert.ok(a.hp < a.maxHp && b.hp < b.maxHp);
  assert.equal(c.hp, c.maxHp);
});

test('snapshots carry puddles and the gift level', () => {
  const { g, p } = solo('glyphosat');
  g.apply(p, { kind: 'gift', key: 'glyphosat', lv: 1 });
  const e = g.addEnemy('raubritter', 3, 0);
  e.speed = 0;
  run(g, 1.3);
  const s = decodeSnapshot(encodeSnapshot(g, 'a'));
  assert.equal(s.players[0].gift, 1);
  const z = s.zones.find((x) => x.kind === 'pool');
  assert.ok(z && !z.hostile);
});

test('every hero weapon hurts an enemy in reach', () => {
  for (const h of HERO_LIST) {
    const { g } = solo(h);
    const e = g.addEnemy('raubritter', 2.2, 0);
    e.speed = 0;
    e.hp = e.maxHp = 5000;
    run(g, 4);
    assert.ok(e.hp < e.maxHp, `${h} (${HEROES[h].weapon}) deals no damage`);
  }
});

test('every gift raises only its own stats and costs no relic slot', () => {
  const stats = { hpMult: 'maxHp', speedMult: 'speed', dmg: 'dmg', cdCut: 'cd', area: 'area', pickupMult: 'pickup', armor: 'armor', regen: 'regen' };
  for (const h of HERO_LIST) {
    const { g, p } = solo(h);
    const before = { ...p.s };
    for (let i = 0; i < MAX_LEVEL; i++) g.apply(p, { kind: 'gift', key: h, lv: i + 1 });
    for (const [k, field] of Object.entries(stats)) {
      const own = HEROES[h].gift[k] > 0;
      assert.equal(p.s[field] !== before[field], own, `${h}: ${field} ${own ? 'should rise' : 'must stay'}`);
    }
    assert.equal(Object.keys(p.passives).length, 0, h);
  }
});

test('the physician heals allies close by, not far away', () => {
  const g = quiet(new Game({ seed: 7 }));
  const doc = g.addPlayer({ id: 'a', hero: 'ibnsina' });
  const near = g.addPlayer({ id: 'b', hero: 'karl' });
  const far = g.addPlayer({ id: 'c', hero: 'karl' });
  for (const p of g.players) { p.weapons = []; }
  g.apply(doc, { kind: 'gift', key: 'ibnsina', lv: 1 });
  near.x = doc.x + 2; far.x = doc.x + 9;
  near.hp = far.hp = 50;
  run(g, 3);
  assert.ok(near.hp > 51, 'ally nearby heals');
  assert.equal(far.hp, 50);
});
