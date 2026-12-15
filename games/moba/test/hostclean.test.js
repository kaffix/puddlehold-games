import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../shared/game.js';
import { cleanFromHost } from '../client/js/hostclean.js';

test('real snapshots pass through unchanged', () => {
  const g = new Game({ seed: 3, difficulty: 'normal', mutators: [] });
  g.addPlayer('p0', 'A<b>"x', 'karl', 'k.1');
  g.addPlayer('p1', 'Bob Ross', 'jeanne', '');
  g.addPlayer('p2', 'Jürgen Ä', 'robin', '');
  for (let i = 0; i < 60 * 120; i++) {
    if (i % 300 === 0) g.handle('p1', { t: 'chat', text: 'hi <there>' });
    g.advance(1 / 60);
    const ev = g.drainEvents();
    if (i % 30 === 0) {
      const s = JSON.parse(JSON.stringify({ ...g.snapshot('p1'), ev }));
      assert.deepEqual(cleanFromHost(s), s);
    }
  }
});

test('markup from a modified host is dropped outside free-text fields', () => {
  const evil = JSON.parse('{"t":"s","w":"<i>","h":[{"n":"<b>x</b>","ty":"<img src=x onerror=alert(1)>","l":"1<script>","k":1e999}],"__proto__":{"x":1}}');
  const c = cleanFromHost(evil);
  assert.equal(c.w, '');
  assert.equal(c.h[0].n, '<b>x</b>');
  assert.equal(c.h[0].ty, '');
  assert.equal(c.h[0].l, '');
  assert.equal(Object.getPrototypeOf(c), Object.prototype);
  assert.equal(c.x, undefined);
});

test('player-typed text survives in names, duel messages and the room code', () => {
  const ev = { k: 'msg', key: 'msg.duelWin', p: { a: 'Bob Ross', b: 'Jürgen Ä' } };
  assert.deepEqual(cleanFromHost({ t: 's', ev: [ev] }).ev[0], ev);
  assert.equal(cleanFromHost({ t: 'welcome', pid: 'p1', room: 'burg 1' }).room, 'burg 1');
});

test('free-text keys only count under their own parent', () => {
  const c = cleanFromHost({ t: 's', q: [{ n: '<b>' }], x: { room: '<i>' }, h: [{ text: '<s>' }] });
  assert.equal(c.q[0].n, '');
  assert.equal(c.x.room, '');
  assert.equal(c.h[0].text, '');
});

test('the game name from the host is kept as text in welcome and rename messages', () => {
  assert.equal(cleanFromHost({ t: 'welcome', room: '12345678', name: 'Matschige Mühle' }).name, 'Matschige Mühle');
  assert.equal(cleanFromHost({ t: 'name', name: '<b>x</b>' }).name, '<b>x</b>');
  assert.equal(cleanFromHost({ t: 's', w: 'Matschige Mühle' }).w, '');
});
