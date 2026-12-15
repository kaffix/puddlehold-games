import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, DT, makeRng } from '../shared/game.js';
import { PLAYER_BASE, PASSIVES, HEROES, WEAPONS, WEAPON_LIST, PASSIVE_LIST, ENEMIES, MAX_SLOTS, MAX_LEVEL, RUN_SECONDS, score, xpNeed } from '../shared/data.js';
import { botInput, botChoice } from '../shared/bot.js';

const run = (g, secs, each = () => {}) => { for (let i = 0; i < Math.round(secs / DT); i++) { each(g); g.step(); g.events.length = 0; } };
const quiet = (g) => { g.spawn = () => {}; return g; }; // no horde, for unit checks

test('same seed and inputs give the same night', () => {
  const play = () => {
    const g = new Game({ seed: 42 });
    const p = g.addPlayer({ id: 'a', hero: 'robin' });
    run(g, 90, () => { g.setInput('a', botInput(g, p)); if (p.offer) g.choose('a', botChoice(p.offer)); });
    return [g.kills, g.enemies.length, p.level, p.x.toFixed(6), p.hp.toFixed(6)];
  };
  assert.deepEqual(play(), play());
});

test('rng helpers stay in range', () => {
  const r = makeRng(7);
  for (let i = 0; i < 1000; i++) {
    const v = r.range(2, 3);
    assert.ok(v >= 2 && v < 3);
    assert.ok(['a', 'b'].includes(r.weighted({ a: 1, b: 3 })));
  }
});

test('every hero starts with their weapon and stats', () => {
  for (const [h, def] of Object.entries(HEROES)) {
    const g = new Game();
    const p = g.addPlayer({ id: 'a', hero: h });
    assert.equal(p.weapons[0].key, def.weapon);
    assert.equal(p.maxHp, def.hp ?? 100);
    assert.equal(p.hp, p.maxHp);
  }
});

test('level-up offers three different cards and applies the choice', () => {
  const g = quiet(new Game({ seed: 3 }));
  const p = g.addPlayer({ id: 'a', hero: 'karl' });
  p.xp = xpNeed(1);
  p.hp = p.maxHp / 2;
  g.step();
  assert.equal(p.level, 2);
  assert.ok(Math.abs(p.hp - p.maxHp * 0.6) < 1e-6, 'a level-up heals 10 %');
  assert.equal(p.offer.length, 3);
  assert.equal(new Set(p.offer.map((c) => c.kind + c.key)).size, 3);
  const card = p.offer[0];
  assert.ok(g.choose('a', 0));
  assert.equal(p.offer, null);
  if (card.kind === 'weapon') assert.equal(p.weapons.find((w) => w.key === card.key).lv, card.lv);
  else if (card.kind === 'gift') assert.equal(p.gift, card.lv);
  else assert.equal(p.passives[card.key], card.lv);
});

test('levels past 5 count half for relics and weapons keep growing to level 10', () => {
  assert.equal(MAX_LEVEL, 10);
  for (const [k, d] of Object.entries(WEAPONS)) {
    for (const [stat, v] of Object.entries(d.lv)) assert.equal(v.length, MAX_LEVEL, `${k}.${stat}`);
    assert.ok(d.lv.dmg[9] > d.lv.dmg[4], k);
  }
  const g = quiet(new Game());
  const p = g.addPlayer({ id: 'a', hero: 'karl' });
  for (let i = 0; i < MAX_LEVEL; i++) g.apply(p, { kind: 'passive', key: 'zahnstocher', lv: i + 1 });
  assert.ok(Math.abs(p.s.dmg / PLAYER_BASE.dmg - (1 + PASSIVES.zahnstocher.per * 7.5)) < 1e-9);
});

test('slots and levels have limits; a full build gets a snack break', () => {
  const g = quiet(new Game({ seed: 4 }));
  const p = g.addPlayer({ id: 'a', hero: 'karl' });
  for (const w of WEAPON_LIST.slice(0, MAX_SLOTS)) if (!p.weapons.some((x) => x.key === w)) g.apply(p, { kind: 'weapon', key: w, lv: 1 });
  for (const k of PASSIVE_LIST.slice(0, MAX_SLOTS)) g.apply(p, { kind: 'passive', key: k, lv: 1 });
  // one card at a time, as a player picks them
  for (let i = 0; i < 200; i++) { const o = g.options(p); if (!o.length) break; g.apply(p, o[0]); }
  assert.equal(p.weapons.length, Math.min(MAX_SLOTS, WEAPON_LIST.length));
  assert.equal(Object.keys(p.passives).length, MAX_SLOTS);
  assert.ok(p.weapons.every((w) => w.lv === MAX_LEVEL));
  assert.equal(p.gift, MAX_LEVEL);
  assert.deepEqual(g.makeOffer(p).map((c) => c.kind), ['heal']);
});

test('passives change the stats', () => {
  const g = quiet(new Game());
  const p = g.addPlayer({ id: 'a', hero: 'robin' });
  const hp = p.maxHp, speed = p.s.speed;
  g.apply(p, { kind: 'passive', key: 'wurstbrot', lv: 1 });
  g.apply(p, { kind: 'passive', key: 'pantoffel', lv: 1 });
  assert.equal(p.maxHp, Math.round(hp * (1 + PASSIVES.wurstbrot.per)));
  assert.ok(p.s.speed > speed);
  assert.equal(p.hp, p.maxHp, 'more max health also heals the difference');
});

test('each weapon hurts an enemy in reach', () => {
  for (const w of WEAPON_LIST) {
    const g = quiet(new Game({ seed: 5 }));
    const p = g.addPlayer({ id: 'a', hero: 'karl' });
    p.weapons = [];
    g.giveWeapon(p, w);
    const r = WEAPONS[w].kind === 'orbit' ? WEAPONS[w].lv.radius[0] : 1.2;
    const e = g.addEnemy('landsknecht', r, 0);
    e.speed = 0;
    run(g, 4);
    assert.ok(e.hp < e.maxHp || e.dead, `${w} did no damage`);
  }
});

test('the horde spawns on a ring around the hero and respects the cap', () => {
  const g = new Game({ seed: 6 });
  const p = g.addPlayer({ id: 'a', hero: 'karl' });
  p.invulnT = 1e9;
  run(g, 20);
  assert.ok(g.enemies.length > 10);
  run(g, 60);
  assert.ok(g.enemies.length <= 70 * 1 + 40, 'within the wave cap plus event');
});

test('bosses arrive on their minute; the last one ends the night', () => {
  const g = new Game({ seed: 8 });
  const p = g.addPlayer({ id: 'a', hero: 'karl' });
  p.invulnT = 1e9;
  const seen = [];
  g.t = ENEMIES.barbarossa.at - 0.5;
  for (let i = 0; i < 30; i++) { g.step(); for (const ev of g.events) if (ev.t === 'boss') seen.push(ev.type); g.events.length = 0; }
  assert.deepEqual(seen, ['barbarossa']);
  g.t = RUN_SECONDS;
  g.step();
  const knight = g.enemies.find((e) => e.type === 'blackKnight');
  assert.ok(knight);
  assert.deepEqual(g.enemies.filter((e) => !e.dead).map((e) => e.type), ['blackKnight'], 'he clears the field');
  // three phases: a hit never reaches past the end of the current one, a short shield follows
  for (const phase of [2, 3]) {
    g.hurtEnemy(knight, knight.hp + 1000, p, 0, 0);
    assert.equal(knight.phase, phase);
    assert.ok(!knight.dead && !g.result);
    const hp = knight.hp;
    g.hurtEnemy(knight, 100, p, 0, 0);
    assert.equal(knight.hp, hp, 'shielded right after a phase change');
    for (let i = 0; i < 60; i++) g.step();
  }
  g.hurtEnemy(knight, knight.hp + 1000, p, 0, 0);
  assert.equal(g.result, 'win');
  assert.equal(g.summary().win, true);
});

test('a fallen hero ends a solo night', () => {
  const g = quiet(new Game());
  const p = g.addPlayer({ id: 'a', hero: 'robin' });
  g.hurtPlayer(p, 10000);
  g.step();
  assert.equal(p.alive, false);
  assert.equal(g.result, 'loss');
});

test('heroes are safe for a moment while picking a card', () => {
  const g = quiet(new Game());
  const p = g.addPlayer({ id: 'a', hero: 'karl' });
  p.xp = xpNeed(1);
  g.step();
  const hp = p.hp;
  g.hurtPlayer(p, 50);
  assert.equal(p.hp, hp);
  run(g, 4.8);
  g.hurtPlayer(p, 50);
  assert.equal(p.hp, hp, 'still safe shortly before five seconds');
  run(g, 0.4);
  g.hurtPlayer(p, 50);
  assert.ok(p.hp < hp, 'the offer protects only for five seconds');
});

test('experience is shared by everyone alive, split by the extra crowd of a group', () => {
  const g = quiet(new Game());
  const a = g.addPlayer({ id: 'a', hero: 'karl' });
  const b = g.addPlayer({ id: 'b', hero: 'robin' });
  g.gems.push({ id: 999, x: a.x + 0.2, y: a.y, v: 3, fly: false });
  g.step();
  assert.equal(a.xp, 3 / g.crowd());
  assert.equal(b.xp, a.xp);
});

test('a bigger group faces more and tougher enemies', () => {
  const solo = quiet(new Game({ seed: 4 }));
  solo.addPlayer({ id: 'a', hero: 'karl' });
  const four = quiet(new Game({ seed: 4 }));
  for (const id of ['a', 'b', 'c', 'd']) four.addPlayer({ id, hero: 'karl' });
  assert.ok(four.crowd() > solo.crowd());
  assert.ok(four.toughness() > solo.toughness());
  assert.equal(solo.crowd(), 1);
  assert.equal(solo.toughness(), 1);
});

test('boss chest gives three upgrades', () => {
  const g = quiet(new Game({ seed: 9 }));
  const p = g.addPlayer({ id: 'a', hero: 'karl' });
  const before = p.weapons.reduce((s, w) => s + w.lv, 0) + Object.values(p.passives).reduce((s, v) => s + v, 0);
  g.pickups.push({ id: 1, kind: 'chest', x: p.x, y: p.y });
  g.step();
  const after = p.weapons.reduce((s, w) => s + w.lv, 0) + Object.values(p.passives).reduce((s, v) => s + v, 0);
  assert.equal(after - before, 3);
  assert.equal(g.pickups.length, 0);
});

test('score counts kills, time, bosses and the win', () => {
  assert.equal(score({ kills: 100, seconds: 60, bosses: 1, win: false }), 500 + 600 + 2000);
  assert.equal(score({ kills: 0, seconds: 0, bosses: 0, win: true }), 10000);
});

test('room for eight, not more', () => {
  const g = new Game();
  for (let i = 0; i < 8; i++) g.addPlayer({ id: `p${i}`, hero: 'karl' });
  assert.throws(() => g.addPlayer({ id: 'x', hero: 'karl' }));
});

test('on level 10 the offer holds a card to choose every upgrade anew', () => {
  const g = quiet(new Game());
  const p = g.addPlayer({ id: 'a', hero: 'karl' });
  p.level = 9;
  p.xp = p.xpNext;
  g.step();
  assert.equal(p.level, 10);
  const i = p.offer.findIndex((c) => c.kind === 'respec');
  assert.ok(i >= 0, 'respec card offered');
  // three upgrades already taken
  g.apply(p, { kind: 'gift', key: 'karl', lv: 1 });
  g.apply(p, { kind: 'passive', key: 'wurstbrot', lv: 1 });
  g.apply(p, { kind: 'weapon', key: HEROES.karl.weapon, lv: 2 });
  g.choose('a', i);
  assert.equal(p.gift, 0);
  assert.deepEqual(p.passives, {});
  assert.deepEqual(p.weapons.map((w) => [w.key, w.lv]), [[HEROES.karl.weapon, 1]]);
  assert.equal(p.pending, 4, 'three refunds plus the level pick');
  g.step();
  assert.ok(p.offer && !p.offer.some((c) => c.kind === 'respec'), 'refunded picks without a second respec');
  g.choose('a', 0);
  assert.equal(p.pending, 3);
  assert.equal(p.redo, 3);
});

test('a stampede runs straight on and leaves without a kill', () => {
  const g = quiet(new Game({ seed: 5 }));
  const p = g.addPlayer({ id: 'a', hero: 'karl' });
  p.x = 1000; // out of every weapon's reach
  const e = g.addEnemy('pig', 0, 0);
  e.cx = 6.5; e.cy = 0;
  for (let i = 0; i < 30; i++) g.step();
  assert.ok(e.x > 5 && Math.abs(e.y) < 0.5, `straight on: ${e.x}, ${e.y}`);
  const kills = g.kills;
  for (let i = 0; i < 30 * 9; i++) g.step();
  assert.ok(!g.enemies.includes(e), 'gone after its run');
  assert.equal(g.kills, kills);
});

test('stray sheep do no harm and run from heroes', () => {
  const g = quiet(new Game({ seed: 5 }));
  const p = g.addPlayer({ id: 'a', hero: 'karl' });
  p.weapons = [];
  const s = g.addEnemy('sheep', p.x + 2, p.y);
  const hp = p.hp;
  for (let i = 0; i < 30; i++) g.step();
  assert.ok(s.x > p.x + 2.5, 'ran away');
  assert.equal(p.hp, hp);
});

test('a catapult barrage drops stones near the heroes', () => {
  const g = new Game({ seed: 5 }); // the barrage is part of spawning
  g.addPlayer({ id: 'a', hero: 'karl' });
  g.barrage = { until: 5, acc: 0 };
  for (let i = 0; i < 30; i++) g.step();
  const rocks = g.zones.filter((z) => z.fx === 'catapult_rock');
  assert.ok(rocks.length >= 1 && rocks.every((z) => z.hostile));
});

test('mini bosses bring a chest but do not count as bosses', () => {
  const g = quiet(new Game({ seed: 5 }));
  g.addPlayer({ id: 'a', hero: 'karl' });
  const e = g.addEnemy('cavetroll', 3, 0);
  g.killEnemy(e, null);
  assert.equal(g.bosses, 0);
  assert.ok(g.pickups.some((k) => k.kind === 'chest'));
});

test('on level 20 the respec only takes back what was picked after level 10', () => {
  const g = quiet(new Game());
  const p = g.addPlayer({ id: 'a', hero: 'karl' });
  const up = () => { p.xp = p.xpNext; g.step(); };
  g.apply(p, { kind: 'passive', key: 'wurstbrot', lv: 1 }); // before level 10
  p.level = 9; up(); // level 10: the milestone marks the build so far
  p.offer = null; p.pending = 0; p.respec = false;
  g.apply(p, { kind: 'passive', key: 'ente', lv: 1 }); // between 10 and 20
  p.level = 19; up(); // level 20
  g.apply(p, { kind: 'gift', key: 'karl', lv: 1 });
  const i = p.offer.findIndex((c) => c.kind === 'respec');
  assert.equal(p.offer[i].lv, 10);
  g.choose('a', i);
  assert.deepEqual(p.passives, { wurstbrot: 1 }, 'picks from before level 10 stay');
  assert.equal(p.gift, 0);
  assert.equal(p.pending, 3, 'two refunds plus the level pick');
});

test('a weapon on level 10 with its partner relic evolves once and hits harder', async () => {
  const { EVOLVE, EVOLVED } = await import('../shared/data.js');
  for (const k of WEAPON_LIST) {
    assert.ok(EVOLVE[k] && PASSIVES[EVOLVE[k].passive], `evolution for ${k}`);
    assert.ok(EVOLVED[k].lv.dmg[MAX_LEVEL - 1] > WEAPONS[k].lv.dmg[MAX_LEVEL - 1]);
  }
  const g = quiet(new Game({ seed: 3 }));
  const p = g.addPlayer({ id: 'a', hero: 'kuschelbaer' });
  const w = p.weapons[0];
  w.lv = MAX_LEVEL;
  assert.ok(!g.options(p).some((c) => c.kind === 'evolve'), 'no evolution without the relic');
  g.apply(p, { kind: 'passive', key: EVOLVE.klaps.passive });
  const card = g.options(p).find((c) => c.kind === 'evolve');
  assert.equal(card?.key, 'klaps');
  g.apply(p, card);
  assert.ok(w.evo);
  assert.ok(g.events.some((e) => e.t === 'evolve' && e.key === 'klaps'));
  assert.ok(!g.options(p).some((c) => c.kind === 'evolve'), 'evolves only once');
  // a full respec takes the evolution back with the picks
  p.from = 0; g.respec(p);
  assert.ok(!p.weapons[0].evo);
});

test('a ready evolution is always among the offered cards', async () => {
  const { EVOLVE } = await import('../shared/data.js');
  const g = quiet(new Game({ seed: 9 }));
  const p = g.addPlayer({ id: 'a', hero: 'robin' });
  p.weapons[0].lv = MAX_LEVEL;
  g.apply(p, { kind: 'passive', key: EVOLVE.pfeil.passive });
  for (let i = 0; i < 20; i++) assert.ok(g.makeOffer(p).some((c) => c.kind === 'evolve' && c.key === 'pfeil'));
});

test('the daily challenge is the same all day and its handicap applies', async () => {
  const { daily, DAILY_MODS, MOD_LIST } = await import('../shared/daily.js');
  const a = daily(new Date('2026-11-01T00:05:00Z')), b = daily(new Date('2026-11-01T23:55:00Z'));
  assert.deepEqual(a, b);
  assert.equal(a.day, '20261101');
  assert.ok(HEROES[a.hero] && DAILY_MODS[a.mod]);
  assert.notDeepEqual(daily(new Date('2026-11-02T12:00:00Z')).seed, a.seed);
  const days = new Set(Array.from({ length: 30 }, (_, i) => daily(new Date(Date.UTC(2026, 10, 1 + i))).mod));
  assert.ok(days.size >= MOD_LIST.length - 1, 'handicaps vary over a month');
  const plain = new Game({ seed: 1 }), frail = new Game({ seed: 1, mod: 'fragile' }), tough = new Game({ seed: 1, mod: 'tough' });
  assert.ok(frail.addPlayer({ id: 'a', hero: 'karl' }).maxHp < plain.addPlayer({ id: 'a', hero: 'karl' }).maxHp);
  tough.addPlayer({ id: 'a' });
  assert.equal(tough.addEnemy('peasant', 5, 0).hp, plain.addEnemy('peasant', 5, 0).hp * 1.5);
  const hungry = new Game({ seed: 1, mod: 'famine' });
  assert.equal(hungry.addPlayer({ id: 'a', hero: 'hildegard' }).s.regen, 0);
});
