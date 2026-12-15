import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, TICK } from '../shared/game.js';
import { questList, questKey } from '../shared/quests.js';

const run = (g, sec) => { for (let t = 0; t < sec; t += TICK) g.step(TICK); };
const byId = (l) => Object.fromEntries([...l.main, ...l.side].map((q) => [q.id, q]));

test('a fresh game points the player at the castle, the barracks once the hero is ready', () => {
  const g = new Game({ seed: 3, firstWaveDelay: 1e9 });
  g.addPlayer('a', 'A', 'karl');
  const q = byId(questList(g.snapshot('a')));
  assert.equal(q.defend.state, 'active');
  assert.ok(q.defend.now);
  assert.equal(q.barracks.state, 'active');
  assert.ok(!q.barracks.now);
  g.heroOf('a').level = 10;
  const later = byId(questList(g.snapshot('a')));
  assert.ok(later.barracks.now);
  assert.ok(!later.defend.now);
  assert.equal(q.final.state, 'todo');
  assert.equal(q.knight.state, 'todo');
  assert.equal(q.shop.state, 'active');
  assert.deepEqual(q.farm.p, { n: 0, of: 150 });
});

test('quests follow the game: barracks down, final wave, purchases, kills', () => {
  const g = new Game({ seed: 3, firstWaveDelay: 1e9 });
  g.addPlayer('a', 'A', 'karl');
  const before = questKey(questList(g.snapshot('a')));
  const h = g.heroOf('a');
  h.kills = 600;
  h.items[0] = 'slipper';
  for (const b of g.barracks) g.kill(b, h);
  run(g, TICK * 2);
  const l = questList(g.snapshot('a'));
  const q = byId(l);
  assert.equal(q.barracks.state, 'done');
  assert.equal(q.final.state, 'active');
  assert.ok(q.final.now);
  assert.equal(q.shop.state, 'done');
  assert.equal(q.farm.state, 'done');
  assert.equal(q.duel.state, 'done');
  assert.equal(q.artifact.state, 'done');
  assert.notEqual(questKey(l), before);
});

test('portal open and stages move the garden quest along', () => {
  const l = questList({ bk: [0, 0, 0, 0], fw: 'done', po: 1, st: 2, me: { kills: 0, items: [] } });
  const q = byId(l);
  assert.equal(q.gardens.state, 'active');
  assert.deepEqual(q.gardens.p, { n: 2, of: 3 });
  const end = byId(questList({ bk: [0, 0, 0, 0], fw: 'done', po: 1, st: 4, res: 'victory', me: {} }));
  assert.equal(end.knight.state, 'done');
  assert.equal(end.defend.state, 'done');
});
