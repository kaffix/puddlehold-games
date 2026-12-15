import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, TICK, MAX_RANKS } from '../shared/game.js';
import { HEROES, TEAM_CREEPS } from '../shared/data.js';
import { TOWERS, BARRACKS, lanePath } from '../shared/map.js';
import { updateBot } from '../shared/bots.js';

const run = (g, sec) => { for (let t = 0; t < sec; t += TICK) g.step(TICK); };
const solo = (hero = 'karl', team = 0, seed = 3) => {
  const g = new Game({ seed });
  g.addPlayer('p', 'Pia', hero, 'key-p', team);
  return g;
};
const segDist = (p, a, b) => {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
};
const near = (p, path) => Math.min(...path.slice(1).map((q, i) => segDist(p, path[i], q)));

test('every lane tower and barracks stands on its own lane for both sides', () => {
  for (const team of [0, 1]) {
    for (const b of [...TOWERS[team], ...BARRACKS[team]]) {
      if (b.lane < 0) continue;
      const own = near(b, lanePath(team, b.lane));
      for (const other of [0, 1, 2]) if (other !== b.lane) assert.ok(own < near(b, lanePath(team, other)), `team ${team} lane ${b.lane} at ${b.x},${b.y}`);
    }
  }
});

test('a camp cleared by two kills in one tick still blesses the killers', () => {
  const g = solo();
  g.start();
  const h = g.heroOf('p');
  const c = g.camps[0];
  g.updateCamps(1000);
  assert.ok(c.ids.length >= 2);
  h.x = c.x; h.y = c.y;
  for (const id of [...c.ids]) g.kill(g.units.get(id), h);
  assert.ok(h.blessT > 0, 'blessed');
});

test('attacking or casting out of hiding gives the hero away', () => {
  const g = solo('karl');
  g.start();
  const h = g.heroOf('p');
  const foe = g.heroes(1)[0];
  h.hiddenT = 5; h.ambush = 0;
  g.attack(h, foe);
  assert.equal(h.hiddenT, 0, 'attack reveals without an ambush bonus');
  h.hiddenT = 5; h.ambush = 1.3; h.ranks[0] = 1; h.mp = h.maxMp; h.abCd[0] = 0;
  g.castNow(h, 0, foe.x, foe.y, foe.id);
  assert.equal(h.hiddenT, 0);
  assert.equal(h.ambush, 0);
});

test('the Ablassbrief does not carry a love mark or a stun into the second life', () => {
  const g = solo();
  g.start();
  const h = g.heroOf('p');
  h.items[0] = 'ablass';
  h.loveT = 5; h.loveDmg = 300; h.stun = 2; h.slowT = 3;
  g.kill(h, g.heroes(1)[0]);
  assert.equal(h.loveT, 0);
  assert.equal(h.loveDmg, 0);
  assert.equal(h.stun, 0);
  assert.equal(h.slowT, 0);
  assert.equal(h.deaths, 0, 'the forgiven death does not count');
});

test('cooldowns keep running while the hero is dead', () => {
  const g = solo();
  g.start();
  const h = g.heroOf('p');
  h.abCd[0] = 5; h.potCd = 5;
  g.kill(h, null);
  g.updateHero(h, 3);
  assert.ok(h.dead);
  assert.equal(h.abCd[0], 2);
  assert.equal(h.potCd, 2);
});

test('bot difficulty is fixed once the match runs', () => {
  const g = solo();
  g.handle('p', { t: 'botDiff', d: 'hard' });
  assert.equal(g.botDiff, 'hard');
  g.start();
  g.handle('p', { t: 'botDiff', d: 'easy' });
  assert.equal(g.botDiff, 'hard');
});

test('ability ranks plus open points never pass the cap; later levels give attributes', () => {
  const g = solo();
  g.start();
  const h = g.heroOf('p');
  const str0 = h.str;
  for (let i = 0; i < 17; i++) g.levelUp(h);
  assert.equal(h.ranks.reduce((a, b) => a + b, 0) + h.skillPts, MAX_RANKS);
  assert.ok(h.str > str0 + 17 * HEROES.karl.gain.str, 'late levels add attributes');
});

test('a summon kill counts for the hero who called it, with team creeps of its own side', () => {
  const g = solo('kaveh', 1);
  g.start();
  const h = g.heroOf('p');
  h.ranks[3] = 1; h.mp = h.maxMp; h.level = 6;
  g.castNow(h, 3, h.x, h.y, 0);
  const mine = [...g.units.values()].filter((u) => u.summon && u.owner === h.id);
  assert.ok(mine.length > 0);
  assert.ok(mine.every((u) => u.type === TEAM_CREEPS[1].melee));
  const foe = g.heroes(0)[0];
  g.kill(foe, mine[0]);
  assert.equal(h.kills, 1);
});

test('switching sides frees the old seat for a rejoin', () => {
  const g = solo('karl', 0);
  const old = g.seatOf('p');
  g.handle('p', { t: 'team' });
  assert.equal(old.ownerKey, '');
  assert.equal(g.seatOf('p').ownerKey, 'key-p');
});

test('a bot standing in for a player who left keeps their gold for a while', () => {
  const g = solo();
  g.start();
  const h = g.heroOf('p');
  g.removePlayer('p');
  h.gold = 5000;
  const bot = g.players.get(g.seats[h.slot].pid);
  assert.ok(bot.bot && bot.ai.calm > g.time);
  for (let i = 0; i < 30; i++) updateBot(g, bot, h, 1);
  assert.equal(h.gold, 5000);
});

test('two players with the same name are told apart', () => {
  const g = new Game({ seed: 1 });
  g.addPlayer('a', 'Max', 'karl', 'k1', 0);
  g.addPlayer('b', 'Max', 'robin', 'k2', 0);
  g.addPlayer('c', '', 'jeanne', 'k3', 1);
  g.addPlayer('d', ' ', 'lancelot', 'k4', 1);
  assert.equal(g.players.get('a').name, 'Max');
  assert.equal(g.players.get('b').name, 'Max 2');
  assert.equal(g.players.get('c').name, 'Ritter');
  assert.equal(g.players.get('d').name, 'Ritter 2');
});

test('the spring flask heals the team standing in it, not a full refill', () => {
  const g = solo();
  g.start();
  const h = g.heroOf('p');
  h.x = 80; h.y = 80;
  h.hp = h.maxHp * 0.3;
  g.takeRune(h, 'regen');
  assert.ok(h.hp < h.maxHp * 0.31, 'no instant refill');
  for (let t = 0; t < 2; t += TICK) g.updateHero(h, TICK);
  assert.ok(h.hp > h.maxHp * 0.4, 'heals over time');
  g.time += 20;
  g.updateVision();
  assert.equal(g.springs.length, 0, 'the spring runs dry');
});
