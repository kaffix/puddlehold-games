import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../shared/game.js';

function started() {
  const g = new Game({ seed: 3 });
  g.addPlayer('p0', 'A', 'karl', '');
  g.handle('p0', { t: 'start' });
  for (let i = 0; i < 60; i++) { g.advance(1 / 60); g.drainEvents(); }
  return g;
}

test('damage on a player hero arrives as one hurt event per drain, only for that player', () => {
  const g = started();
  const h = g.heroOf('p0');
  const src = [...g.units.values()].find((u) => u.kind === 'hero' && u.team !== h.team);
  g.damage(src, h, 40, 'magic');
  g.damage(src, h, 30, 'magic');
  const hurt = g.drainEvents().filter((e) => e.k === 'hurt');
  assert.equal(hurt.length, 1);
  assert.equal(hurt[0].pid, 'p0');
  assert.equal(hurt[0].m, 1);
  assert.ok(hurt[0].v > 0 && hurt[0].f > 0);
  assert.equal(g.filterEvents(hurt, src.slot === undefined ? 'x' : g.seats[src.slot].pid).length, 0);
  // Bot heroes send none.
  g.damage(h, src, 50, 'phys');
  assert.equal(g.drainEvents().filter((e) => e.k === 'hurt').length, 0);
});

test('a tower aiming at the hero is listed in the hero detail', () => {
  const g = started();
  const h = g.heroOf('p0');
  const tw = [...g.units.values()].find((u) => u.type === 'tower' && u.team !== h.team);
  assert.deepEqual(g.snapshot('p0').me.ag, []);
  h.x = tw.x + 3; h.y = tw.y + 3;
  let seen = false;
  for (let i = 0; i < 120 && !seen; i++) { g.advance(1 / 60); g.drainEvents(); seen = g.snapshot('p0').me.ag.includes(tw.id); }
  assert.ok(seen);
  h.x -= 40; h.y -= 40;
  g.advance(1 / 60);
  assert.ok(!g.snapshot('p0').me.ag.includes(tw.id));
});
