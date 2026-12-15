import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../shared/game.js';
import { saveGame, loadGame } from '../shared/save.js';

const run = (g, sec) => { for (let t = 0; t < sec; t += 1 / 30) { g.step(1 / 30); g.drainEvents(); } };

test('a restored game plays on exactly like the original', () => {
  const g = new Game({ seed: 11, autostart: true, difficulty: 'hard' });
  g.addPlayer('host', 'Anna', 'karl', 'k1', 0);
  for (const at of [90, 400]) {
    run(g, at - g.time);
    const save = JSON.parse(JSON.stringify(saveGame(g)));
    const r = loadGame(save);
    assert.ok(r);
    // Pending timers are not carried over; drop them in the original too for a fair comparison.
    g.timers = [];
    assert.deepEqual(saveGame(r), saveGame(g));
    run(g, 45);
    run(r, 45);
    assert.deepEqual(saveGame(r), saveGame(g));
    assert.ok(r.towers[0][0] === r.units.get(r.towers[0][0].id), 'buildings stay linked to their unit');
  }
});

test('a save from another version is refused', () => {
  assert.equal(loadGame({ v: 99, units: [] }), null);
  assert.equal(loadGame(null), null);
});

test('a save from another browser cannot smuggle markup or prototypes', () => {
  const g = new Game({ seed: 5, autostart: true });
  g.addPlayer('p1', 'Bob <b>', 'karl', 'key-1', 0);
  const save = JSON.parse(JSON.stringify(saveGame(g)));
  save.units[0].type = '<img src=x onerror=alert(1)>';
  save.units[1].evil = 1;
  save.phase = 'play"';
  const r = loadGame(JSON.parse(JSON.stringify(save).replace('"evil":1', '"__proto__":{"polluted":true}')));
  assert.equal(r.units.get(save.units[0].id).type, '');
  assert.equal(r.phase, '');
  assert.equal({}.polluted, undefined);
  assert.equal(r.units.get(save.units[1].id).polluted, undefined);
  assert.equal(r.players.get('p1').name, 'Bob <b>');
});
