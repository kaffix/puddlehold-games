import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, TICK, FLAG, MAX_PLAYERS, xpToNext, canLearn, AUTO_LEARN_DELAY } from '../shared/game.js';
import { HEROES, ABILITIES, TYPE_INDEX } from '../shared/data.js';
import { BASES, TOWERS, mirror } from '../shared/map.js';

const run = (g, sec) => { for (let t = 0; t < sec; t += TICK) g.step(TICK); };
const solo = (seed = 3, team = 0) => {
  const g = new Game({ seed });
  g.addPlayer('p', 'Pia', 'karl', 'key-p', team);
  return g;
};

test('the map is point-symmetric', () => {
  assert.deepEqual(mirror(BASES[0]).x, BASES[1].x);
  TOWERS[0].forEach((t, i) => {
    assert.equal(TOWERS[1][i].x, 160 - t.x);
    assert.equal(TOWERS[1][i].y, 160 - t.y);
  });
});

test('eight seats: bots fill every seat, a player takes one on the chosen side', () => {
  const g = solo(1, 1);
  assert.equal(g.seats.length, MAX_PLAYERS);
  assert.equal(g.players.size, MAX_PLAYERS);
  const p = g.players.get('p');
  assert.equal(p.team, 1);
  assert.equal(g.heroOf('p').type, 'karl');
  assert.equal(g.humans().length, 1);
  // Every hero appears once.
  const types = g.seats.map((s) => g.units.get(s.heroId).type);
  assert.equal(new Set(types).size, MAX_PLAYERS);
  g.removePlayer('p');
  assert.equal(g.humans().length, 0);
  assert.equal(g.players.size, MAX_PLAYERS);
});

test('lobby: switching sides, picking a hero, only the host starts', () => {
  const g = new Game({ seed: 2 });
  g.addPlayer('a', 'A', 'karl', '', 0);
  g.addPlayer('b', 'B', 'robin', '', 0);
  assert.equal(g.hostPid, 'a');
  g.handle('b', { t: 'team' });
  assert.equal(g.players.get('b').team, 1);
  assert.equal(g.heroOf('b').type, 'robin');
  g.handle('b', { t: 'pick', hero: 'karl' });
  assert.equal(g.heroOf('b').type, 'robin', 'a human keeps their hero');
  g.handle('b', { t: 'start' });
  assert.equal(g.phase, 'lobby');
  g.handle('a', { t: 'start' });
  assert.equal(g.phase, 'play');
});

test('waves march down all three lanes from both sides', () => {
  const g = solo();
  g.start();
  run(g, 17);
  const creeps = [...g.units.values()].filter((u) => u.kind === 'creep' && u.team !== 2);
  for (const team of [0, 1]) for (const lane of [0, 1, 2]) {
    assert.ok(creeps.some((c) => c.team === team && c.lane === lane), `team ${team} lane ${lane}`);
  }
});

test('towers fall in order: inner towers and the Burg are protected', () => {
  const g = solo();
  g.start();
  const inner = g.towers[1].find((t) => t.tier === 2 && t.lane === 1);
  const outer = g.towers[1].find((t) => t.tier === 1 && t.lane === 1);
  const h = g.heroOf('p');
  assert.ok(g.invulnerable(inner));
  assert.ok(g.invulnerable(g.burgs[1]));
  assert.equal(g.damage(h, inner, 500), 0);
  assert.equal(g.unitFlags(inner) & FLAG.INVULN, FLAG.INVULN);
  g.damage(h, outer, 1e6);
  assert.ok(outer.dead);
  assert.ok(!g.invulnerable(inner));
  assert.ok(g.damage(h, inner, 500) > 0);
});

test('last hits pay gold, denies pay nothing and count', () => {
  const g = solo();
  g.start();
  const h = g.heroOf('p');
  const foe = g.spawnCreep('landsknecht', h.x + 1, h.y, 1);
  const gold = h.gold;
  g.damage(h, foe, 1e6);
  assert.equal(h.lastHits, 1);
  assert.ok(h.gold > gold);
  const own = g.spawnCreep('peasant', h.x + 1, h.y, 0);
  own.hp = own.maxHp * 0.4;
  assert.ok(g.deniable(h, own));
  const g2 = h.gold;
  g.damage(h, own, 1e6);
  assert.equal(h.denies, 1);
  assert.equal(h.gold, g2);
});

test('hero kills give bounty, score and first blood', () => {
  const g = solo();
  g.start();
  const h = g.heroOf('p');
  const foe = g.heroes(1)[0];
  foe.x = h.x + 1; foe.y = h.y;
  g.drainEvents();
  g.damage(h, foe, 1e6);
  assert.equal(h.kills, 1);
  assert.equal(foe.deaths, 1);
  assert.equal(g.score[0], 1);
  const ev = g.drainEvents();
  assert.ok(ev.some((e) => e.k === 'msg' && e.key === 'msg.firstBlood'));
  assert.ok(ev.some((e) => e.k === 'kill'));
  run(g, 7 + 2 * foe.level);
  assert.ok(!foe.dead, 'respawned');
});

test('skill points: one per level, ultimate from level 6', () => {
  const g = solo();
  const h = g.heroOf('p');
  assert.equal(h.skillPts, 1);
  assert.ok(!canLearn(h, 3));
  g.handle('p', { t: 'learn', slot: 0 });
  assert.equal(h.ranks[0], 1);
  assert.equal(h.skillPts, 0);
  let need = 0;
  for (let l = 1; l < 6; l++) need += xpToNext(l);
  g.giveXp(h, need);
  assert.equal(h.level, 6);
  assert.equal(h.skillPts, 5);
  assert.ok(canLearn(h, 3));
});

test('unspent skill point: snapshot counts down, then the build spends it', () => {
  const g = solo();
  const h = g.heroOf('p');
  g.start();
  run(g, AUTO_LEARN_DELAY - 5);
  assert.equal(h.skillPts, 1, 'still waiting for the player');
  const d = g.heroDetail(h);
  assert.equal(d.sp, 1);
  assert.ok(d.lt > 0 && d.lt <= 5, `countdown ${d.lt}`);
  run(g, 6);
  assert.equal(h.skillPts, 0);
  assert.equal(g.heroDetail(h).lt, 0);
});

test('fog of war: the snapshot hides enemies nobody on the team can see', () => {
  const g = solo();
  g.start();
  run(g, 0.1);
  const snap = g.snapshot('p');
  const foe = g.heroes(1)[0];
  assert.ok(!snap.u.some((u) => u[0] === foe.id), 'enemy hero at its fountain is hidden');
  // Buildings are always known.
  assert.ok(snap.u.some((u) => u[1] === TYPE_INDEX.burg && u[8] === 1));
  // Relative teams: own units are 0, enemy buildings 1.
  const mine = snap.u.find((u) => u[0] === g.heroOf('p').id);
  assert.equal(mine[2], 0);
  foe.x = g.heroOf('p').x + 2; foe.y = g.heroOf('p').y;
  run(g, 0.1);
  assert.ok(g.snapshot('p').u.some((u) => u[0] === foe.id), 'visible when close');
});

test('events far away in the fog are filtered per player', () => {
  const g = solo();
  g.start();
  run(g, 0.1);
  const far = { k: 'fx', n: 'smash', x: 146, y: 14 };
  const near = { k: 'fx', n: 'smash', x: BASES[0].x, y: BASES[0].y };
  const out = g.filterEvents([far, near, { k: 'msg', key: 'msg.start' }], 'p');
  assert.equal(out.length, 2);
});

test('the Burg falls: the other side wins', () => {
  const g = solo();
  g.start();
  for (const b of [...g.towers[1], ...g.barracks[1]]) { b.dead = true; b.hp = 0; }
  const h = g.heroOf('p');
  g.damage(h, g.burgs[1], 1e7);
  assert.equal(g.winner, 0);
  assert.equal(g.snapshot('p').res, 'victory');
});

test('every ability can be learned and cast without errors', () => {
  for (const type of Object.keys(HEROES)) {
    const g = new Game({ seed: 5 });
    g.addPlayer('p', 'P', type, '', 0);
    g.start();
    const h = g.heroOf('p');
    g.giveXp(h, 1e6);
    for (let s = 0; s < 4; s++) while (canLearn(h, s)) g.learn(h, s);
    h.mp = h.maxMp = 1e4;
    const foe = g.spawnCreep('landsknecht', h.x + 2, h.y, 1);
    HEROES[type].abilities.forEach((key, slot) => {
      if (ABILITIES[key].passive) return;
      h.abCd[slot] = 0;
      g.handle('p', { t: 'cast', slot, x: foe.x, y: foe.y, id: foe.id });
      run(g, 0.5);
    });
    run(g, 3);
    assert.ok(h.ranks.every((r) => r > 0), type);
  }
});

test('a full bot match ends with a winner', { timeout: 120000 }, () => {
  const g = new Game({ seed: 11, difficulty: 'hard' });
  g.start();
  for (let t = 0; t < 60 * 60 && !g.result; t += TICK) g.step(TICK);
  assert.ok(g.winner === 0 || g.winner === 1, `no winner after ${Math.round(g.time / 60)} min`);
});

test('lasting spells reveal their area until they run out, also after the caster died', () => {
  const g = solo();
  g.start();
  run(g, 0.1);
  const me = g.heroOf('p');
  const foe = g.heroes(1)[0];
  // A spot far from every ally.
  const x = 80, y = 80;
  foe.x = x; foe.y = y;
  assert.ok(!g.snapshot('p').u.some((u) => u[0] === foe.id), 'hidden before the spell');
  g.tele(me, { shape: 'circle', x, y, r: 4, d: 3, kind: 'poison', ab: 'corrosiveFog' });
  run(g, 0.1);
  assert.ok(g.snapshot('p').u.some((u) => u[0] === foe.id), 'alive caster: the spell reveals its area');
  g.kill(me, foe);
  run(g, 0.1);
  const snap = g.snapshot('p');
  assert.ok(snap.u.some((u) => u[0] === foe.id), 'dead caster: enemies in the spell stay visible');
  assert.deepEqual(snap.vz, [[80, 80, 4]]);
  assert.equal(g.filterEvents([{ k: 'fx', n: 'smash', x, y }], 'p').length, 1);
  run(g, 3);
  assert.ok(!g.snapshot('p').u.some((u) => u[0] === foe.id), 'fog returns once the spell ends');
  assert.deepEqual(g.snapshot('p').vz, []);
});
