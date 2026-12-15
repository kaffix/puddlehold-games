import { test } from 'node:test';
import assert from 'node:assert/strict';
import { G } from '../js/world.js';
import { createGame, step, action, KINDS } from '../js/sim.js';

const tileAt = (w, x, y) => Math.floor(y) * w.W + Math.floor(x);
/** Takes the first road cart and makes it the wanted kind, then robs it. */
function robCart(g, kind) {
  const t = g.travellers.find((x) => x.kind !== 'rider');
  t.kind = kind;
  g.player.x = t.x + 1; g.player.y = t.y;
  assert.equal(action(g), 'rob');
  return g.player.horse;
}
/** A guard who has not seen the thief yet, right next to him. */
function quietGuard(g) {
  g.wanted = 1;
  for (let i = 0; i < 200 && !g.guards.length; i++) step(g, {});
  const q = g.guards[0];
  g.guards.length = 1;
  q.chasing = false; q.knocked = 0; q.x = g.player.x + 3; q.y = g.player.y;
  return q;
}

test('the stables hold ponies, donkeys and draught horses; rafts lie on the water', () => {
  const g = createGame(7);
  for (const k of ['horse', 'pony', 'donkey', 'draft']) assert.ok(g.horses.some((h) => h.kind === k), k);
  const rafts = g.horses.filter((h) => h.kind === 'raft');
  assert.ok(rafts.length >= 2, 'rafts');
  for (const r of rafts) assert.equal(g.world.ground[tileAt(g.world, r.x, r.y)], G.water);
});

test('a raft drifts only on water and under bridges', () => {
  const g = createGame(7);
  const r = g.horses.find((h) => h.kind === 'raft');
  g.player.x = r.x + 0.5; g.player.y = r.y;
  assert.equal(action(g), 'mount');
  for (const dir of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    for (let i = 0; i < 90; i++) {
      step(g, { x: dir[0], y: dir[1] });
      const k = tileAt(g.world, r.x, r.y);
      assert.ok(g.world.ground[k] === G.water || g.world.bridge[k], `on water at ${r.x},${r.y}`);
    }
  }
});

test('a donkey balks now and then and stops dead', () => {
  const g = createGame(7);
  const d = g.horses.find((h) => h.kind === 'donkey');
  g.player.x = d.x + 0.5; g.player.y = d.y;
  action(g);
  g.wanted = 0;
  for (let i = 0; i < 30; i++) step(g, { x: 1, y: 0, run: true });
  d.balkT = 0.01;
  step(g, { x: 1, y: 0, run: true });
  assert.ok(g.events.some((e) => e.type === 'balk') || d.balk > 0, 'balk');
  for (let i = 0; i < 15; i++) step(g, { x: 1, y: 0, run: true });
  assert.ok(d.speed < 1, 'stands');
});

test('the mail coach carries a bag of taler and the theft is a big one', () => {
  const g = createGame(5);
  const t0 = g.taler;
  robCart(g, 'post');
  assert.equal(g.taler - t0, KINDS.post.loot);
  assert.ok(g.wanted >= 1);
});

test('nobody sees you standing still in the hay; the watch takes the bailiff coach for the bailiff', () => {
  for (const [kind, still, wanted, seen] of [['hay', true, 1, false], ['hay', false, 1, true], ['vogt', false, 1, false], ['vogt', false, 3, true], ['coach', true, 1, true]]) {
    const g = createGame(5);
    const h = robCart(g, kind);
    const q = quietGuard(g);
    g.wanted = wanted;
    h.speed = still ? 0 : 3;
    step(g, still ? {} : { x: 0, y: 0.2 });
    q.x = g.player.x + 3; q.y = g.player.y;
    step(g, still ? {} : { x: 0, y: 0.2 });
    assert.equal(!!q.chasing, seen, `${kind} still=${still} wanted=${wanted}`);
  }
});

test('a draught horse bowls people over instead of stopping', () => {
  const g = createGame(5);
  const d = g.horses.find((h) => h.kind === 'draft');
  g.player.x = d.x + 0.5; g.player.y = d.y;
  action(g);
  let knocked = false;
  // ride about; whoever stands in the way of the trotting draught horse lands on his back
  for (let i = 0; i < 200 && !knocked; i++) {
    g.wanted = 0;
    if (d.speed > 2 && g.peasants.length) {
      const v = g.peasants[0];
      v.knocked = 0; v.x = d.x + Math.cos(d.heading) * 0.8; v.y = d.y + Math.sin(d.heading) * 0.8;
    }
    step(g, { x: Math.cos(i / 40), y: Math.sin(i / 40), run: true });
    knocked = g.peasants.some((v) => v.knocked > 0);
  }
  assert.ok(knocked, 'someone knocked over');
});
