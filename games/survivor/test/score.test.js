import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../shared/game.js';
import { score, scoreParts, tempoBonus, BOSS_TEMPO, SCORE } from '../shared/data.js';
import { buildPayload } from '../client/js/chronik.js';

test('time counts only up to the Black Knight, a long duel earns nothing', () => {
  const a = score({ kills: 100, seconds: 1200, bosses: 3 });
  assert.equal(score({ kills: 100, seconds: 1500, bosses: 3 }), a);
});

test('a faster boss kill scores more', () => {
  const base = { kills: 1000, seconds: 1260, bosses: 4, win: true };
  const fast = score({ ...base, bossT: [30, 40, 60, 60] });
  const slow = score({ ...base, bossT: [100, 150, 200, 300] });
  assert.ok(fast > slow);
  assert.equal(tempoBonus(0, BOSS_TEMPO.barbarossa), 0);
  assert.equal(tempoBonus(0, 0), 0, 'not beaten, no bonus');
  assert.ok(tempoBonus(0, 1) <= SCORE.tempo);
});

test('the parts add up to the score', () => {
  const p = scoreParts({ kills: 321, seconds: 1300, bosses: 4, win: true, bossT: [50, 80, 90, 200] });
  assert.equal(p.total, p.kills + p.time + p.bosses + p.tempo + p.win);
  assert.equal(p.time, 1200 * SCORE.second);
});

test('the night records the fight time of each boss it beat', () => {
  const g = new Game({ seed: 5 });
  g.addPlayer({ id: 'a', hero: 'karl' });
  g.t = 300;
  g.spawn(0);
  const boss = g.enemies.find((e) => e.type === 'barbarossa');
  g.t = 342.4;
  g.killEnemy(boss, g.players[0]);
  assert.deepEqual(g.summary().bossT, [43, 0, 0, 0]);
  assert.equal(g.summary().score, g.summary().parts.total);
});

test('damage taken is counted per hero', () => {
  const g = new Game({ seed: 5 });
  g.addPlayer({ id: 'a', hero: 'karl' });
  const p = g.players[0];
  g.hurtPlayer(p, 30);
  assert.ok(g.summary().players[0].taken > 0);
});

test('the report carries the boss fight times', () => {
  const b = buildPayload({ mode: 'single', dur: 1300, result: 'win', kills: 900, wave: 4, bossT: [43, 80, 90, 200] });
  assert.deepEqual(b.extra.bt, [43, 80, 90, 200]);
  assert.equal(buildPayload({ mode: 'single', dur: 200, result: 'loss', kills: 9, bossT: [0, 0, 0, 0] }).extra.bt, undefined);
});
