import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, fire } from '../js/sim.js';
import { VILLAGES, districtAt } from '../js/world.js';
import { RIOT, startRiot, isFree } from '../js/riot.js';
import { newLegend, legendStep } from '../js/legend.js';
import { newsItems } from '../js/news.js';

const run = (g, n = 1) => { for (let i = 0; i < n; i++) step(g, {}); };
const goTo = (g, at) => { g.player.x = at.x; g.player.y = at.y; };
/** Puts one of the riot's watchmen right in front of the thief and shoves him over. */
function shoveOne(g) {
  const p = g.player, q = g.guards.find((x) => x.riot && !x.knocked);
  if (!q) return false;
  q.x = p.x; q.y = p.y - 0.8;
  p.ammo = { sling: 0, bow: 0, eggs: 0 }; p.weapon = null; p.fireCool = 0;
  fire(g, 0);
  return true;
}

test('an uprising starts on its own in a quarter away from the thief', () => {
  const g = createGame(7);
  g.t = RIOT.first + 1;
  run(g);
  assert.ok(g.riot, 'started');
  assert.notEqual(g.riot.d, districtAt(g.world, g.player.x, g.player.y));
  assert.ok(g.events.some((e) => e.type === 'riot' && e.state === 'start'));
  assert.ok(newsItems(g, null).some(([k]) => k === 'nRiot'), 'the crier calls it');
});

test('near it, farmers and the watch brawl; far off it is only a mark', () => {
  const g = createGame(7);
  const r = startRiot(g, 2);
  run(g, 5);
  assert.equal(g.peasants.filter((q) => q.riot).length, 0, 'nothing spawned far away');
  goTo(g, { x: r.x + 4, y: r.y + 4 });
  run(g);
  assert.ok(g.peasants.filter((q) => q.riot).length >= RIOT.rioters - 2);
  assert.ok(g.guards.filter((q) => q.riot).length >= RIOT.guards - 2);
  let knocked = 0;
  for (let i = 0; i < 30 * 30; i++) { step(g, {}); knocked += g.events.filter((e) => e.type === 'knock' && e.riot).length; }
  assert.ok(knocked > 3, 'they fight: ' + knocked);
});

test('knocking the watch over in the brawl raises no forks, and enough of it frees the quarter', () => {
  const g = createGame(7);
  const r = startRiot(g, 2);
  goTo(g, { x: r.x + 3, y: r.y + 3 });
  run(g);
  const t0 = g.taler;
  for (let i = 0; i < RIOT.need && g.riot; i++) { assert.ok(shoveOne(g)); run(g); }
  assert.equal(g.wanted, 0, 'nobody saw who it was');
  assert.equal(g.riot, null, 'over');
  assert.ok(g.taler >= t0 + RIOT.reward);
  assert.ok(isFree(g, VILLAGES[2].x, VILLAGES[2].y));
  assert.equal(g.guards.filter((q) => q.riot).length, 0);
  // no patrols come back into the free quarter
  for (let i = 0; i < 30 * 20; i++) step(g, {});
  const inside = g.guards.filter((q) => !q.chasing && districtAt(g.world, q.x, q.y) === 2);
  assert.equal(inside.length, 0);
  assert.ok(g.riotAt > g.t, 'the next one comes later');
});

test('left alone, the watch puts it down in time and the farmers go home', () => {
  const g = createGame(7);
  const r = startRiot(g, 5);
  goTo(g, { x: r.x + 3, y: r.y + 3 });
  run(g);
  g.t = r.until + 1;
  run(g);
  assert.equal(g.riot, null);
  assert.equal(g.peasants.filter((q) => q.riot).length, 0);
  assert.ok(!isFree(g, r.x, r.y));
});

test('a won uprising becomes a Moritat', () => {
  const g = createGame(7);
  const L = newLegend();
  g.events = [{ type: 'riot', state: 'won', d: 3, reward: RIOT.reward }];
  const set = legendStep(L, {}, g, 0);
  assert.deepEqual(set, [['riots', 1]]);
});
