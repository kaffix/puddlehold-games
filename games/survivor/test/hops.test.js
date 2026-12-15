import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { HOPS, createRun, press, release, step, chargeFor, chargeOf, nextPuddle, rng } from '../shared/hops.js';

const sprites = JSON.parse(fs.readFileSync('client/hops/sprites/sprites.json', 'utf8'));
const run = (g, s) => { for (let t = 0; t < s; t += HOPS.TICK) step(g); };
const holdFor = (g, x) => chargeFor(x - g.x) * HOPS.SWEEP;

test('every puddle is reachable and has its sprite', () => {
  const r = rng(42);
  let last = { x: 0, w: 44 };
  for (let i = 1; i < 500; i++) {
    const p = nextPuddle(r, last, i);
    assert.ok(p.x - last.x <= HOPS.MAX_HOP, `puddle ${i} out of reach`);
    assert.ok(p.x - p.w > last.x + last.w, `puddle ${i} overlaps`);
    assert.ok(sprites[`puddle_${p.w}`], `no sprite puddle_${p.w}`);
    last = p;
  }
});

test('power bar rises and falls back', () => {
  assert.equal(chargeOf(0), 0);
  assert.equal(chargeOf(HOPS.SWEEP), 1);
  assert.ok(Math.abs(chargeOf(HOPS.SWEEP * 1.5) - 0.5) < 1e-9);
});

test('a centred hop scores a bullseye and adds time', () => {
  const g = createRun(7);
  const next = g.puddles[1];
  assert.ok(press(g));
  release(g, holdFor(g, next.x));
  const before = g.timeLeft;
  run(g, 1);
  assert.equal(g.on, 1);
  assert.equal(g.score, 2);
  assert.equal(g.bulls, 1);
  assert.ok(g.timeLeft > before - 1 + HOPS.BONUS_TIME - 0.1);
});

test('a short hop inside the same puddle scores nothing', () => {
  const g = createRun(7);
  press(g); release(g, 0);
  run(g, 1);
  assert.equal(g.mode, 'stand');
  assert.equal(g.score, 0);
});

test('a miss lands in the mud, then the run continues', () => {
  const g = createRun(7);
  const [a, b] = g.puddles;
  press(g); release(g, holdFor(g, (a.x + a.w + b.x - b.w) / 2));
  run(g, 0.8);
  assert.equal(g.mode, 'stuck');
  assert.equal(press(g), false);
  run(g, HOPS.STUCK);
  assert.equal(g.mode, 'stand');
  assert.ok(press(g));
});

test('the round ends after ROUND seconds without input', () => {
  const g = createRun(1);
  run(g, HOPS.ROUND + 0.1);
  assert.equal(g.over, true);
  assert.ok(g.events.some((e) => e.type === 'over'));
});
