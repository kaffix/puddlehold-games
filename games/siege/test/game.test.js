import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemPrice } from '../shared/relics.js';
import { Game, TICK, FLAG, xpToNext, CAMP_REST } from '../shared/game.js';
import { HEROES, ITEMS, ABILITIES, UNLOCK_KILLS, GARDEN_BOSSES } from '../shared/data.js';
import { CASTLE, CAMPS } from '../shared/map.js';

const run = (g, sec) => { for (let t = 0; t < sec; t += TICK) g.step(TICK); };
const quiet = () => new Game({ seed: 7, firstWaveDelay: 1e9 });

test('first wave spawns on all four lanes after the delay', () => {
  const g = new Game({ seed: 1, firstWaveDelay: 2 });
  g.addPlayer('a', 'A', 'karl');
  run(g, 5);
  assert.equal(g.wave, 1);
  const lanes = new Set([...g.units.values()].filter((u) => u.kind === 'creep' && !u.neutral).map((u) => u.lane));
  assert.deepEqual([...lanes].sort(), [0, 1, 2, 3]);
});

test('creeps walk toward the castle', () => {
  const g = new Game({ seed: 1, firstWaveDelay: 0.1 });
  run(g, 3);
  const c = [...g.units.values()].find((u) => u.kind === 'creep');
  const d0 = Math.hypot(c.x - CASTLE.x, c.y - CASTLE.y);
  run(g, 3);
  assert.ok(Math.hypot(c.x - CASTLE.x, c.y - CASTLE.y) < d0);
});

test('tomes stack without limit and raise stats', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'robin');
  const h = g.heroOf('a');
  h.gold = 1e6;
  const before = h.dmg;
  g.handle('a', { t: 'buy', item: 'tomeAgi', qty: 100 });
  g.handle('a', { t: 'buy', item: 'tomeAgi', qty: 100 });
  assert.equal(h.tomes, 200);
  // Each copy costs a little more than the one before (the price rises per copy bought).
  let paid = 0;
  for (let i = 0; i < 200; i++) paid += itemPrice(ITEMS.tomeAgi, 0, 0, i);
  assert.equal(1e6 - h.gold, paid);
  assert.ok(paid > ITEMS.tomeAgi.cost * 200);
  assert.ok(h.dmg > before + 900);
});

test('tome prices rise per copy and per hero, and the buy stops when gold runs out', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  g.addPlayer('b', 'B', 'karl');
  const a = g.heroOf('a'), b = g.heroOf('b');
  const p0 = g.priceOf('tomeStr', a);
  a.gold = 1e6;
  g.handle('a', { t: 'buy', item: 'tomeStr', qty: 50 });
  assert.ok(g.priceOf('tomeStr', a) > p0);
  assert.equal(g.priceOf('tomeStr', b), p0); // other heroes keep the base price
  assert.equal(g.priceOf('dagger', a), ITEMS.dagger.cost); // gear never rises
  b.gold = p0 + 1;
  g.handle('b', { t: 'buy', item: 'tomeStr', qty: 5 });
  assert.equal(b.tomes, 1);
  assert.equal(b.tomeBuys.tomeStr, 1);
  assert.equal(b.gold, 1);
});

test('shop only works near the castle', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  const h = g.heroOf('a');
  h.gold = 5000;
  h.x = 20; h.y = 20;
  g.handle('a', { t: 'buy', item: 'dagger' });
  assert.equal(h.items[0], null);
  g.placeAtCastle(h);
  g.handle('a', { t: 'buy', item: 'dagger' });
  assert.equal(h.items[0], 'dagger');
  assert.equal(h.lifesteal, ITEMS.dagger.lifesteal);
});

test('artifacts cannot be bought', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  g.heroOf('a').gold = 1e9;
  g.handle('a', { t: 'buy', item: 'slipper' });
  assert.equal(g.heroOf('a').items[0], null);
});

test('arena teleports unlock at the kill thresholds', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  const h = g.heroOf('a');
  g.handle('a', { t: 'tp', dest: 'farm' });
  assert.equal(h.zone, 'main');
  h.kills = UNLOCK_KILLS.farm;
  g.handle('a', { t: 'tp', dest: 'farm' });
  assert.equal(h.zone, 'farm');
  run(g, 2);
  assert.ok([...g.units.values()].some((u) => u.zone === 'farm' && u.kind === 'creep'), 'farm animals spawn');
  h.tpCd = 0;
  g.handle('a', { t: 'tp', dest: 'duel' });
  assert.equal(h.zone, 'farm');
  h.kills = UNLOCK_KILLS.duel;
  g.handle('a', { t: 'tp', dest: 'duel' });
  assert.equal(h.zone, 'duel');
});

test('destroying all barracks triggers the final wave, then the portal opens', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  for (const b of g.barracks) g.kill(b, null);
  assert.equal(g.finalWave, 'active');
  run(g, 30);
  for (const u of g.units.values()) if (u.kind === 'creep') g.kill(u, null);
  run(g, 0.2);
  assert.equal(g.finalWave, 'done');
  assert.ok(g.portalOpen);
});

test('boss gardens run in order and the black knight ends the game', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'nostradamus');
  const h = g.heroOf('a');
  h.shield = 1e9; // keep the probe alive among garden minions
  g.portalOpen = true;
  for (let s = 0; s < GARDEN_BOSSES.length; s++) {
    h.tpCd = 0;
    if (h.zone !== GARDEN_BOSSES[s].zone) g.teleport(h, GARDEN_BOSSES[s].zone);
    run(g, 0.1);
    const boss = g.units.get(g.stageBossId);
    assert.equal(boss.type, GARDEN_BOSSES[s].type);
    g.kill(boss, h);
    run(g, 4.5);
  }
  assert.equal(g.result, 'victory');
});

test('castle destruction means defeat', () => {
  const g = quiet();
  g.kill(g.castle, null);
  assert.equal(g.result, 'defeat');
});

test('divine shield blocks all damage', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'jeanne');
  const h = g.heroOf('a');
  g.handle('a', { t: 'cast', slot: 2 });
  const hp = h.hp;
  assert.equal(g.damage(null, h, 1e9), 0);
  assert.equal(h.hp, hp);
});

test('tax shot kill pays bonus gold', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'robin');
  const h = g.heroOf('a');
  h.x = 30; h.y = 30;
  const c = g.spawnCreep('peasant', 36, 30, 'main', { hpMult: 1e6 });
  run(g, 0.05);
  g.handle('a', { t: 'cast', slot: 0, x: c.x, y: c.y, id: c.id });
  run(g, 0.05);
  c.hp = 1;
  const gold = h.gold;
  run(g, 1);
  assert.ok(c.dead);
  assert.ok(h.gold >= gold + c.gold * 4 + 25);
});

test('smug mockery makes enemies take more and deal less damage', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'robin');
  const h = g.heroOf('a');
  const c = g.spawnCreep('raubritter', h.x + 3, h.y, 'main', { hpMult: 1000 });
  run(g, 0.05);
  const plain = g.damage(null, c, 100, 'magic');
  g.castNow(h, 2, c.x, c.y, 0);
  assert.equal(g.damage(null, c, 100, 'magic'), plain * 1.25);
  assert.ok(c.weakT > 0 && c.weakF < 1);
});

test('levels come from xp', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  const h = g.heroOf('a');
  const str = h.str;
  g.giveXp(h, xpToNext(1) + xpToNext(2));
  assert.equal(h.level, 3);
  assert.ok(h.str > str);
});

test('pvp only inside the duel arena', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  g.addPlayer('b', 'B', 'robin');
  const a = g.heroOf('a'), b = g.heroOf('b');
  assert.equal(g.isEnemy(a, b), false);
  a.zone = 'duel'; b.zone = 'duel';
  assert.equal(g.isEnemy(a, b), true);
});

test('max eight players and malformed commands are ignored', () => {
  const g = quiet();
  for (let i = 0; i < 10; i++) g.addPlayer(`p${i}`, 'X', 'karl');
  assert.equal(g.players.size, 8);
  for (const m of [null, {}, { t: 'move', x: 'a' }, { t: 'buy', item: '__proto__' }, { t: 'cast', slot: 9 }, { t: 'tp', dest: {} }]) g.handle('p0', m);
  run(g, 0.2);
  const h = g.heroOf('p0');
  assert.ok(Number.isFinite(h.x) && Number.isFinite(h.y));
});

test('snapshot is compact and JSON-serialisable', () => {
  const g = new Game({ seed: 3, firstWaveDelay: 0.5 });
  g.addPlayer('a', 'A', 'karl');
  run(g, 3);
  const s = g.snapshot('a');
  const json = JSON.stringify(s);
  assert.ok(s.u.length > 5);
  assert.ok(s.me && s.me.items.length === 9);
  assert.ok(json.length < 20000);
});

test('sound events: purchases, throttled castle hits and melee swings', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  const h = g.heroOf('a');
  h.gold = 10000;
  g.drainEvents();
  g.handle('a', { t: 'buy', item: 'tomeStr', qty: 1 });
  g.handle('a', { t: 'buy', item: 'dagger' });
  const buys = g.drainEvents().filter((e) => e.k === 'buy');
  assert.deepEqual(buys.map((e) => e.item), ['tomeStr', 'dagger']);
  assert.ok(buys.every((e) => e.pid === 'a'));
  for (let i = 0; i < 10; i++) g.damage(null, g.castle, 10, 'magic');
  assert.equal(g.drainEvents().filter((e) => e.k === 'castleHit').length, 1);
  const c = g.spawnCreep('peasant', h.x + 1, h.y, h.zone);
  g.attack(h, c);
  assert.ok(g.drainEvents().some((e) => e.k === 'swing' && e.src === 'karl'));
});

test('every hero has four abilities on separate cooldowns', async () => {
  const { HEROES } = await import('../shared/data.js');
  for (const type of Object.keys(HEROES)) {
    const g = quiet();
    g.addPlayer('a', 'A', type);
    const h = g.heroOf('a');
    assert.equal(HEROES[type].abilities.length, 4, type);
    h.mp = h.maxMp = 1e6;
    for (let slot = 0; slot < 4; slot++) {
      g.handle('a', { t: 'cast', slot, x: h.x + 2, y: h.y + 2, id: 0 });
      run(g, 0.3);
    }
    // Unit-targeted abilities need a target, every other one must be on cooldown now.
    HEROES[type].abilities.forEach((key, i) => {
      if (ABILITIES[key].target !== 'unit' && !ABILITIES[key].passive) assert.ok(h.abCd[i] > 0, `${type} ${key}`);
    });
  }
});

test('health potions stack, heal on use and sell as a stack', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  const h = g.heroOf('a');
  h.gold = 10000;
  g.handle('a', { t: 'buy', item: 'potHealth', qty: 5 });
  g.handle('a', { t: 'buy', item: 'potHealth', qty: 3 });
  assert.equal(h.items.filter((i) => i === 'potHealth').length, 1);
  const slot = h.items.indexOf('potHealth');
  assert.equal(h.charges[slot], 8);
  h.hp = 10;
  g.handle('a', { t: 'use', slot });
  assert.ok(h.hp > h.maxHp * 0.4);
  assert.equal(h.charges[slot], 7);
  const gold = h.gold;
  g.handle('a', { t: 'sell', slot });
  assert.equal(h.items[slot], null);
  assert.equal(h.gold, gold + Math.floor(ITEMS.potHealth.cost / 2) * 7);
});

test('nine inventory slots and cooldown reduction is capped', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'hildegard');
  const h = g.heroOf('a');
  assert.equal(h.items.length, 9);
  h.gold = 1e6;
  for (let i = 0; i < 9; i++) g.handle('a', { t: 'buy', item: 'pilgrimStaff' });
  assert.equal(h.items.filter((i) => i === 'pilgrimStaff').length, 9);
  g.handle('a', { t: 'buy', item: 'pilgrimStaff' });
  assert.equal(h.items.filter((i) => i === 'pilgrimStaff').length, 9);
  // Each extra copy counts half: 0.15 * (1 + 0.5 + 0.25 + ...) stays below the 40 % cap.
  assert.ok(Math.abs(h.cdr - 0.15 * (2 - 0.5 ** 8)) < 1e-9);
});

test('blazing faith burns around jeanne every second and fires up nearby heroes', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'jeanne');
  g.addPlayer('b', 'B', 'karl');
  const h = g.heroOf('a');
  const k = g.heroOf('b');
  h.mp = h.maxMp = 1000;
  k.x = h.x + 3; k.y = h.y;
  const foe = g.spawnCreep('landsknecht', h.x + 2, h.y + 2, h.zone, { hpMult: 50 });
  foe.speed = 0;
  run(g, TICK);
  g.handle('a', { t: 'cast', slot: 3, x: h.x, y: h.y, id: 0 });
  const hp0 = foe.hp;
  assert.ok(hp0 < foe.maxHp, 'initial burst hits');
  assert.ok(k.hasteT > 7, 'ally is fired up');
  run(g, 3.05);
  assert.ok(foe.hp < hp0, 'pulses keep burning');
  assert.ok(g.unitFlags(h) & FLAG.FAITH, 'flag reaches the snapshot');
  run(g, 8);
  assert.equal(h.faithT, 0);
  assert.equal(g.unitFlags(h) & FLAG.FAITH, 0);
});

test('arena bosses chase heroes, fight back and the boss bar shows the closest one', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'robin');
  const h = g.heroOf('a');
  h.hp = h.maxHp = 1e7;
  h.zone = 'duel';
  const guard = g.spawnCreep('relicGuard', 162, 70, 'duel');
  const count = g.spawnCreep('titheCount', 182, 82, 'duel');
  h.x = 172; h.y = 77;
  run(g, TICK);
  // Out of acquire range: hitting the guard makes it come over.
  h.x = 175; h.y = 70;
  g.damage(h, guard, 10, 'phys');
  const d0 = Math.hypot(guard.x - h.x, guard.y - h.y);
  run(g, 1);
  assert.ok(Math.hypot(guard.x - h.x, guard.y - h.y) < d0 - 1, 'guard walks toward the hero');
  h.x = 181; h.y = 80;
  h.order = { k: 'attack', id: count.id };
  const snap = g.snapshot('a');
  assert.equal(snap.b[0].ty, 'titheCount');
});

test('every shop item really changes the hero, and duplicates give less each time', () => {
  const field = {
    str: 'tStr', agi: 'tAgi', int: 'tInt', dmg: 'dmg', armor: 'armor', hp: 'maxHp', hpRegen: 'hpRegen',
    mpRegen: 'mpRegen', speed: 'speed', lifesteal: 'lifesteal', cdr: 'cdr', range: 'range',
  };
  for (const [key, it] of Object.entries(ITEMS)) {
    if (it.kind !== 'item' || it.artifact) continue;
    const g = quiet();
    g.addPlayer('a', 'A', 'robin');
    const h = g.heroOf('a');
    h.gold = 1e6;
    const before = { ...h, atkCd: h.atkCd, chain: h.chain };
    g.handle('a', { t: 'buy', item: key });
    assert.equal(h.items[0], key, key);
    let changed = 0;
    for (const [stat, f] of Object.entries(field)) {
      if (!it[stat]) continue;
      assert.ok(h[f] > before[f], `${key} raises ${stat}`);
      changed++;
    }
    if (it.atkSpeed) { assert.ok(h.atkCd < before.atkCd, `${key} speeds up attacks`); changed++; }
    if (it.chain) { assert.ok(h.chain && !before.chain, `${key} adds chain lightning`); changed++; }
    assert.ok(changed > 0, `${key} has an effect`);
    // A second copy adds exactly half of the first one.
    const stat = Object.keys(field).find((k) => it[k]);
    if (stat && !['speed', 'hp', 'str', 'agi', 'int'].includes(stat)) {
      const one = h[field[stat]] - before[field[stat]];
      const mid = h[field[stat]];
      g.handle('a', { t: 'buy', item: key });
      assert.ok(Math.abs(h[field[stat]] - mid - one / 2) < 1e-6, `${key} second copy gives half`);
    }
  }
});

test('item effects work in combat: lifesteal heals, chain lightning jumps, spyglass reaches further', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  const h = g.heroOf('a');
  h.gold = 1e6;
  g.handle('a', { t: 'buy', item: 'dagger' });
  g.handle('a', { t: 'buy', item: 'chainSword' });
  const range0 = h.range;
  g.handle('a', { t: 'buy', item: 'spyglass' });
  assert.ok(Math.abs(h.range - range0 * 1.25) < 1e-9);
  const foes = [0, 1, 2].map((i) => g.spawnCreep('landsknecht', h.x + 1.5 + i, h.y, h.zone, { hpMult: 100 }));
  for (const f of foes) f.speed = 0;
  h.hp = h.maxHp / 2;
  const hp0 = h.hp;
  g.handle('a', { t: 'attack', id: foes[0].id });
  run(g, 8);
  assert.ok(h.hp > hp0, 'lifesteal heals');
  assert.ok(foes[1].hp < foes[1].maxHp || foes[2].hp < foes[2].maxHp, 'chain lightning hits others');
});

test('lifesteal from stacked daggers is capped at half the damage', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  const h = g.heroOf('a');
  h.gold = 1e6;
  for (let i = 0; i < 9; i++) g.handle('a', { t: 'buy', item: 'dagger' });
  assert.ok(h.lifesteal <= 0.5);
});

test('a player who leaves gets the hero back when rejoining with the same browser key', () => {
  const g = quiet();
  g.addPlayer('host', 'Host', 'karl', 'host-key-123');
  g.addPlayer('p1', 'Robin', 'robin', 'robin-key-123');
  const h = g.heroOf('p1');
  h.gold = 5000;
  g.handle('p1', { t: 'buy', item: 'dagger' });
  g.handle('p1', { t: 'buy', item: 'potHealth', qty: 7 });
  g.handle('p1', { t: 'buy', item: 'tomeAgi', qty: 10 });
  for (let i = 0; i < 4; i++) g.levelUp(h);
  const snap = { level: h.level, gold: h.gold, agi: h.agi, items: h.items.slice(), charges: h.charges.slice(), dmg: h.dmg };
  g.removePlayer('p1');
  // Rejoin with another pid and even another hero choice: the saved hero wins.
  const p = g.addPlayer('p7', 'Robin', 'karl', 'robin-key-123');
  const back = g.heroOf('p7');
  assert.equal(p.type, 'robin');
  assert.equal(back.level, snap.level);
  assert.equal(back.gold, snap.gold);
  assert.equal(back.agi, snap.agi);
  assert.deepEqual(back.items, snap.items);
  assert.deepEqual(back.charges, snap.charges);
  assert.equal(back.dmg, snap.dmg);
  assert.equal(back.hp, back.maxHp);
  // A different browser does not get it, and a save is used only once.
  g.removePlayer('p7');
  assert.equal(g.addPlayer('p8', 'Dieb', 'karl', 'other-key-999').type, 'karl');
  assert.equal(g.heroOf('p8').level, 1);
});

test('rejoining before the old connection timed out replaces the ghost hero', () => {
  const g = quiet();
  g.addPlayer('p1', 'Robin', 'jeanne', 'robin-key-123');
  g.heroOf('p1').gold = 777;
  g.addPlayer('p2', 'Robin', 'karl', 'robin-key-123');
  assert.equal(g.players.size, 1);
  assert.equal(g.heroOf('p2').type, 'jeanne');
  assert.equal(g.heroOf('p2').gold, 777);
});

const campUnits = (g, key) => [...g.units.values()].filter((u) => u.camp === key && !u.dead);

test('camps fill up to their cap and stay by the fire', () => {
  const g = quiet();
  run(g, 120);
  for (const c of CAMPS) {
    const us = campUnits(g, c.key);
    assert.equal(us.length, c.cap, c.key);
    for (const u of us) {
      assert.ok(u.neutral, 'neutral');
      assert.ok(Math.hypot(u.x - c.x, u.y - c.y) <= c.r + 0.5, `${c.key} creep wandered off`);
    }
  }
  assert.equal(g.wave, 0, 'camps do not start waves');
});

test('a cleared camp rests before it refills, and kills pay gold and xp', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  const h = g.heroOf('a');
  run(g, 120);
  const c = CAMPS[0];
  h.x = c.x + 3; h.y = c.y;
  const gold = h.gold, xp = h.xp + h.level * 1e6;
  for (const u of campUnits(g, c.key)) g.kill(u, h);
  run(g, TICK * 2);
  assert.ok(h.gold > gold, 'gold paid');
  assert.ok(h.xp + h.level * 1e6 > xp, 'xp paid');
  h.x = CASTLE.x; h.y = CASTLE.y;
  run(g, 30);
  assert.equal(campUnits(g, c.key).length, 0, 'still resting');
  run(g, 30);
  assert.ok(campUnits(g, c.key).length > 0, 'refilled after the rest');
});

test('hitting one camp creep wakes the pack, and they walk home when kited away', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  const h = g.heroOf('a');
  run(g, 120);
  const c = CAMPS[1];
  h.x = c.x + c.r + 5; h.y = c.y;
  run(g, 1);
  const pack = campUnits(g, c.key);
  assert.ok(pack.every((u) => !u.target), 'idle while the hero keeps distance');
  h.hp = h.maxHp = 1e9;
  g.damage(h, pack[0], 1);
  run(g, TICK * 2);
  assert.ok(campUnits(g, c.key).every((u) => u.target === h.id), 'whole pack aggroed');
  h.x = CASTLE.x; h.y = CASTLE.y;
  run(g, 25);
  for (const u of campUnits(g, c.key)) {
    assert.ok(Math.hypot(u.x - c.x, u.y - c.y) <= c.r + 1, 'walked home');
    assert.equal(u.target, 0);
  }
});

test('camp creeps do not block the end of a wave or count as wave creeps', () => {
  const g = quiet();
  run(g, 120);
  const n = [...g.units.values()].filter((u) => u.kind === 'creep' && !u.dead && !u.neutral).length;
  assert.equal(n, 0);
  assert.ok(campUnits(g, 'stones').length > 0);
});

test('clearing a full camp blesses the heroes nearby, a half-filled one does not', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  g.addPlayer('b', 'B', 'karl');
  const h = g.heroOf('a'), far = g.heroOf('b');
  const c = CAMPS.find((k) => k.bless === 'hunt' && !k.small);
  run(g, 120);
  h.x = c.x + 3; h.y = c.y;
  for (const u of campUnits(g, c.key)) g.kill(u, h);
  run(g, TICK * 2);
  assert.equal(h.blessK, 'hunt');
  assert.ok(h.blessT > 85 && h.blessT <= 90);
  assert.ok(!(far.blessT > 0), 'only heroes at the camp');
  assert.deepEqual(g.snapshot('a').me.bl.slice(0, 1).concat(g.snapshot('a').me.bl[2]), ['hunt', 14]);
  h.rageT = 0; h.hasteT = 0;
  g.attack(h, campUnits(g, CAMPS[0].key)[0]);
  assert.ok(Math.abs(h.atkT - h.atkCd / (1 + 0.2 / Math.SQRT2)) < 1e-6, 'faster attacks, weaker with two players');
  // After the rest, kill the first creep that shows up: no new blessing.
  h.blessT = 0;
  run(g, CAMP_REST + 2);
  const one = campUnits(g, c.key);
  assert.ok(one.length > 0 && one.length < c.cap);
  for (const u of one) g.kill(u, h);
  run(g, TICK * 2);
  assert.ok(!(h.blessT > 0), 'half camp gives nothing');
});

test('the cave troll wakes on its timer and drops a relic draft for its killer', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  const h = g.heroOf('a');
  const cave = CAMPS.find((k) => k.leader);
  run(g, 170);
  assert.equal(campUnits(g, cave.key).filter((u) => u.type === cave.leader).length, 0);
  run(g, 15);
  const troll = campUnits(g, cave.key).find((u) => u.type === cave.leader);
  assert.ok(troll, 'troll awake after 3 minutes');
  run(g, 200);
  assert.equal(campUnits(g, cave.key).filter((u) => u.type === cave.leader).length, 1, 'only one at a time');
  g.kill(troll, h);
  assert.ok(h.draft && h.draft.length > 0, 'relic draft');
  run(g, 170);
  assert.equal(campUnits(g, cave.key).filter((u) => u.type === cave.leader).length, 0, 'rests after falling');
  run(g, 15);
  assert.equal(campUnits(g, cave.key).filter((u) => u.type === cave.leader).length, 1);
});

test('with all relics, the troll gives five potions where they fit, else gold', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  const h = g.heroOf('a');
  h.relics = new Array(6).fill('ente');
  h.items = new Array(h.items.length).fill('dagger');
  h.items[0] = 'potHealth'; h.charges[0] = 18;
  h.gold = 0;
  g.onTrollKilled(h);
  assert.equal(h.charges[0], 18, 'a stack without room for five stays as it is');
  assert.equal(h.gold, 300, 'no room: gold');
  h.charges[0] = 10;
  g.onTrollKilled(h);
  assert.equal(h.charges[0], 15, 'stack with room');
});

test('snapshot reports each camp fire as lit or out', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  run(g, 120);
  assert.deepEqual(g.snapshot('a').cp, CAMPS.map(() => 1));
  for (const u of campUnits(g, CAMPS[2].key)) g.kill(u, g.heroOf('a'));
  run(g, 1);
  assert.deepEqual(g.snapshot('a').cp, CAMPS.map((_, i) => (i === 2 ? 0 : 1)));
  run(g, 45);
  assert.equal(g.snapshot('a').cp[2], 1);
});

test('a second tab of the same browser joins as its own player; a reloaded tab gets its hero back', () => {
  const g = quiet();
  g.addPlayer('host', 'Host', 'karl', 'browserkey1.tabaaa');
  const hostHero = g.heroOf('host');
  g.addPlayer('p1', 'Guest', 'robin', 'browserkey1.tabbbb');
  assert.ok(g.players.has('host'), 'host keeps playing');
  assert.equal(g.heroOf('host'), hostHero);
  assert.equal(g.heroOf('p1').type, 'robin');
  // Same tab reloads before its old connection timed out: the ghost is replaced, hero kept.
  g.heroOf('p1').gold = 777;
  g.addPlayer('p2', 'Guest', 'karl', 'browserkey1.tabbbb');
  assert.ok(!g.players.has('p1'));
  assert.equal(g.heroOf('p2').type, 'robin');
  assert.equal(g.heroOf('p2').gold, 777);
  assert.ok(g.players.has('host'));
});

test('selling refunds half at the castle and reports when too far away', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  const h = [...g.units.values()].find((u) => u.kind === 'hero');
  h.x = CASTLE.x; h.y = CASTLE.y; h.gold = 1000;
  g.handle('a', { t: 'buy', item: 'boots', qty: 1 });
  const slot = h.items.indexOf('boots');
  const gold = h.gold;
  h.x = CASTLE.x + 40;
  g.drainEvents();
  g.handle('a', { t: 'sell', slot });
  assert.equal(h.items[slot], 'boots');
  assert.ok(g.drainEvents().some((e) => e.k === 'err' && e.key === 'err.tooFar'));
  h.x = CASTLE.x;
  g.handle('a', { t: 'sell', slot });
  assert.equal(h.items[slot], null);
  assert.equal(h.gold, gold + Math.floor(ITEMS.boots.cost * 0.5));
});

test('late joiners start at the average level and gold (rounded down) of the party', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  g.addPlayer('b', 'B', 'robin');
  const [a, b] = ['a', 'b'].map((p) => g.heroOf(p));
  a.level = 7; a.gold = 1001;
  b.level = 10; b.gold = 2000;
  g.addPlayer('c', 'C', 'karl');
  const c = g.heroOf('c');
  assert.equal(c.level, 8); // floor((7 + 10) / 2)
  assert.equal(c.gold, 1500); // floor((1001 + 2000) / 2)
  assert.ok(c.str >= 26 + 3.2 * 7 - 1e-6); // level gains are applied
});

test('the first player keeps the standard start and an empty name gets a neutral default', () => {
  const g = quiet();
  const p = g.addPlayer('a', '', 'karl');
  const h = g.heroOf('a');
  assert.equal(h.level, 1);
  assert.equal(h.gold, 300);
  assert.equal(p.name, 'Knight');
});

test('a hero dmgMult scales total damage', () => {
  const g = quiet();
  g.addPlayer('a', 'A', 'karl');
  const h = g.heroOf('a');
  assert.ok(HEROES.karl.dmgMult > 1);
  const raw = HEROES.karl.baseDmg + h.tStr; // strength is karl's primary
  assert.ok(Math.abs(h.dmg - raw * HEROES.karl.dmgMult) < 1e-9);
});
