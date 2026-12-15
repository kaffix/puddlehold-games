import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, TICK, FLAG } from '../shared/game.js';
import { HEROES, ABILITIES } from '../shared/data.js';
import { bossMechanics, BOSS_PATTERNS, updateFarmBoss, inLine } from '../shared/bosses.js';

const run = (g, sec) => { for (let t = 0; t < sec; t += TICK) g.step(TICK); };
const quiet = () => new Game({ seed: 7, firstWaveDelay: 1e9 });
const STATUS = ['slowT', 'poisonT', 'weakT', 'vulnT', 'missT', 'armorDebuffT', 'disarmT', 'fearT', 'stun', 'taunt', 'loveT'];
const SELF = ['absorb', 'hiddenT', 'undyingT', 'moveBuffT', 'atkBuffT', 'greedT', 'rootT', 'shield', 'armorBuffT', 'faithT', 'rageT', 'dmgRedT', 'fluffT'];

test('ten heroes with four abilities each, all defined', () => {
  assert.equal(Object.keys(HEROES).length, 10);
  const keys = new Set();
  for (const [name, d] of Object.entries(HEROES)) {
    assert.equal(d.abilities.length, 4, name);
    for (const k of d.abilities) { assert.ok(ABILITIES[k], `${name}: ${k}`); keys.add(k); }
    assert.ok(ABILITIES[d.abilities[3]].ult, `${name} R is an ultimate`);
  }
  assert.equal(keys.size, 40);
});

for (const [hero, d] of Object.entries(HEROES)) {
  d.abilities.forEach((key, slot) => {
    test(`${hero} ${'QWER'[slot]} ${key} does something`, () => {
      const g = quiet();
      g.addPlayer('a', 'A', hero);
      g.addPlayer('b', 'B', 'karl');
      const h = g.heroOf('a'), ally = g.heroOf('b');
      h.gold = 1000;
      ally.x = h.x + 1; ally.y = h.y;
      const e = g.spawnCreep('raubritter', h.x + 2, h.y, 'main', { hpMult: 1000 });
      run(g, TICK);
      h.hp = h.maxHp / 2; ally.hp = ally.maxHp / 2;
      const hp0 = h.hp, ally0 = ally.hp;
      g.events.length = 0;
      g.castNow(h, slot, e.x, e.y, e.id);
      assert.ok(h.abCd[slot] > 0, 'on cooldown');
      const changed = () => e.hp < e.maxHp || STATUS.some((k) => e[k] > 0) || SELF.some((k) => h[k] > 0 || ally[k] > 0)
        || h.hp > hp0 || ally.hp > ally0;
      let seen = changed();
      for (let t = 0; t < 8 && !seen; t += 0.25) { run(g, 0.25); seen = changed(); }
      assert.ok(seen, 'no visible effect');
    });
  });
}

test('telegraph events carry shape, size, duration, side and kind', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'glyphosat');
  const h = g.heroOf('a');
  g.castNow(h, 2, h.x + 4, h.y, 0);
  const t = g.drainEvents().find((ev) => ev.k === 'tele');
  assert.ok(t);
  assert.equal(t.shape, 'circle');
  assert.equal(t.side, 'ally');
  assert.equal(t.kind, 'poison');
  assert.equal(t.ab, 'corrosiveFog');
  assert.ok(t.r > 0 && t.d > 0);
});

test('every boss telegraphs an area attack 1.5 s before it lands, then hurts', () => {
  for (const type of Object.keys(BOSS_PATTERNS)) {
    const g = quiet();
    g.addPlayer('a', 'A', 'karl');
    const h = g.heroOf('a');
    const b = g.spawnCreep(type, 60, 60, 'garden1');
    h.zone = 'garden1'; h.x = 61.5; h.y = 60; h.maxHp = h.hp = 1e9;
    run(g, TICK);
    b.target = h.id; b.heavyT = 99; b.specialT = 99; b.aoeT = 0;
    g.drainEvents();
    bossMechanics(g, b, TICK);
    const tele = g.drainEvents().find((ev) => ev.k === 'tele');
    assert.ok(tele, `${type} sends a telegraph`);
    assert.equal(tele.side, 'enemy');
    assert.equal(tele.kind, 'danger');
    assert.equal(tele.d, 1.5);
    const before = h.hp;
    b.speed = 0; b.heavyT = 99; b.specialT = 99; b.aoeT = 99; // freeze it; the queued hit still lands
    for (let t = 0; t < 1.6; t += TICK) { g.step(TICK); }
    assert.ok(h.hp < before, `${type} hits after the warning`);
  }
});

test('every boss has a special pattern', () => {
  for (const type of Object.keys(BOSS_PATTERNS)) {
    const g = quiet();
    g.addPlayer('a', 'A', 'karl');
    const h = g.heroOf('a');
    const b = g.spawnCreep(type, 60, 60, 'garden1');
    h.zone = 'garden1'; h.x = 62; h.y = 60; h.gold = 1000; h.maxHp = h.hp = 1e9;
    run(g, TICK);
    if (type === 'blackKnight') { b.hp = b.maxHp * 0.6; bossMechanics(g, b, TICK); assert.ok(b.bossRageT > 0); continue; }
    b.target = h.id; b.heavyT = 99; b.aoeT = 99; b.specialT = 0;
    const units = g.units.size;
    bossMechanics(g, b, TICK);
    const did = g.units.size > units || h.slowT > 0 || h.stun > 0 || h.gold < 1000 || h.missT > 0 || h.fearT > 0;
    assert.ok(did, `${type} special`);
  }
});

test('farm arena bosses turn up in turn while heroes farm there', () => {
  const g = quiet();
  g.farmBossT = 0;
  const a = updateFarmBoss(g, TICK);
  assert.equal(a.type, 'battleChicken');
  assert.ok(a.boss);
  g.kill(a, null);
  g.farmBossT = 0;
  const b = updateFarmBoss(g, TICK);
  assert.equal(b.type, 'angryGoose');
});

test('robin in the bush cannot be targeted by enemies and his next shot doubles', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'robin');
  const h = g.heroOf('a');
  const e = g.spawnCreep('landsknecht', h.x + 2, h.y, 'main');
  run(g, TICK);
  g.castNow(h, 1, h.x, h.y, 0);
  assert.equal(g.validTarget(e, h.id), null);
  assert.equal(g.nearestEnemy(e, 10, { buildings: false }), null);
  assert.equal(h.ambush, 2);
  const flags = g.unitFlags(h);
  assert.ok(flags & FLAG.HIDDEN);
});

test('absorb shields soak damage first; the last shirt keeps karl alive', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  const h = g.heroOf('a');
  h.absorb = 100; h.absorbT = 5;
  const hp = h.hp;
  g.damage(null, h, 60, 'magic');
  assert.equal(h.hp, hp);
  assert.equal(h.absorb, 40);
  g.castNow(h, 3, h.x, h.y, 0);
  g.damage(null, h, 1e9, 'magic');
  assert.ok(!h.dead && h.hp >= 1);
});

test('deadly love bursts for a share of the damage taken', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'kuschelbaer');
  const h = g.heroOf('a');
  const e = g.spawnCreep('raubritter', h.x + 2, h.y, 'main', { hpMult: 1000 });
  run(g, TICK);
  g.castNow(h, 3, e.x, e.y, e.id);
  const dealt = g.damage(null, e, 1000, 'magic');
  assert.equal(dealt, 1500);
  const before = e.hp;
  run(g, 6.2);
  assert.ok(before - e.hp >= 1500 * 0.25 - 1);
});

test('the papst pays for indulgences and cannot cast them broke', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'papst');
  const h = g.heroOf('a');
  h.gold = 10;
  g.requestCast(h, 1, h.x, h.y, 0);
  assert.equal(h.abCd[1], 0);
  h.gold = 100;
  g.requestCast(h, 1, h.x, h.y, 0);
  assert.equal(h.gold, 40);
  assert.ok(h.absorb > 0);
});

test('line attacks hit only heroes inside the lane', () => {
  assert.ok(inLine({ x: 5, y: 0.5 }, 0, 0, 0, 10, 1));
  assert.ok(!inLine({ x: 5, y: 2 }, 0, 0, 0, 10, 1));
  assert.ok(!inLine({ x: -2, y: 0 }, 0, 0, 0, 10, 1));
});

test('guild arena: ten bosses one after another, each stronger, then a restart', async () => {
  const { GUILD_CHAIN, GUILD_RESTART, GUILD_FIRST_DELAY } = await import('../shared/bosses.js');
  const { ZONES } = await import('../shared/map.js');
  const { questList } = await import('../shared/quests.js');
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  const h = [...g.units.values()].find((u) => u.kind === 'hero');
  h.kills = 600;
  g.teleport(h, 'duel');
  h.undyingT = 1e9; h.dead = false;
  const bossesInArena = () => [...g.units.values()].filter((u) => u.boss && !u.dead && u.zone === 'duel');
  assert.equal(bossesInArena().length, 0);
  let prevHp = 0;
  const seen = [];
  for (let n = 1; n <= GUILD_CHAIN.length; n++) {
    run(g, n === 1 ? GUILD_FIRST_DELAY + 0.2 : 4.2);
    const live = bossesInArena();
    assert.equal(live.length, 1, `exactly one boss in round ${n}`);
    const b = live[0];
    assert.equal(b.type, GUILD_CHAIN[n - 1]);
    assert.equal(b.guildRound, n);
    assert.ok(b.maxHp > prevHp, `round ${n} is stronger`);
    prevHp = b.maxHp;
    seen.push(b.type);
    assert.equal(questList(g.snapshot('a')).side.find((q) => q.id === 'guild').p.n, n - 1);
    g.kill(b, h);
    run(g, 1);
    assert.equal(bossesInArena().filter((u) => u.boss).length <= 1, true);
  }
  assert.deepEqual(seen, GUILD_CHAIN);
  const q = questList(g.snapshot('a')).side.find((x) => x.id === 'guild');
  assert.equal(q.state, 'done');
  // resting: no new boss for a while, then round 1 again
  run(g, 30);
  assert.equal(bossesInArena().length, 0);
  run(g, GUILD_RESTART);
  assert.equal(bossesInArena()[0]?.guildRound, 1);
});

test('guild chain waits while nobody is in the arena', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  run(g, 20);
  assert.equal([...g.units.values()].filter((u) => u.zone === 'duel' && u.boss).length, 0);
});

test('QA fixes: lane bosses, buildings, poison, ambush, grease, boss timers', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  const h = g.heroOf('a');
  // Lane bosses in the main map use no patterns.
  const lane = g.spawnCreep('johann', h.x + 2, h.y, 'main');
  lane.target = h.id; lane.aoeT = 0; lane.heavyT = 0; lane.specialT = 0;
  g.drainEvents();
  bossMechanics(g, lane, TICK);
  assert.ok(!g.drainEvents().some((e) => e.k === 'tele'));
  // Boss timers do not run without a target.
  const gb = g.spawnCreep('barbarossa', 60, 60, 'garden1');
  bossMechanics(g, gb, 5);
  assert.equal(gb.aoeT, 5);
  // A barracks does not move and cannot be loved.
  const bk = g.barracks[0];
  const bx = bk.x;
  h.type = 'lancelot'; h.mp = 9999; h.x = bk.x - 3; h.y = bk.y;
  g.castNow(h, 1, bk.x, bk.y, bk.id);
  assert.equal(bk.x, bx);
  h.type = 'kuschelbaer'; h.abCd = [0, 0, 0, 0];
  g.castNow(h, 3, bk.x, bk.y, bk.id);
  assert.equal(bk.loveT, 0);
  assert.equal(h.abCd[3], 0);
  // Expired poison is replaced by the new, weaker dose.
  const c = g.spawnCreep('peasant', 10, 10, 'main');
  g.poison(c, h, 50, 1); c.poisonT = 0;
  g.poison(c, h, 10, 2);
  assert.equal(c.poisonDps, 10);
  // The ambush crit needs Robin still hidden.
  const r = g.spawnCreep('peasant', 12, 10, 'main');
  h.ambush = 2; h.hiddenT = 0; h.dmg = 10; h.rageT = 0; h.atkBuffT = 0;
  const hp0 = r.hp;
  g.attack(h, r);
  assert.ok(hp0 - r.hp < 20);
  // Grease keeps the jammed armour of Totaler Ladestopp.
  h.type = 'lancelot'; h.abCd = [0, 0, 0, 0]; h.mp = 9999;
  h.rootT = 5; h.dmgRedT = 5; h.dmgRedF = 0.15;
  g.castNow(h, 2, h.x, h.y, 0);
  assert.equal(h.rootT, 5);
  assert.equal(h.dmgRedF, 0.15);
});
