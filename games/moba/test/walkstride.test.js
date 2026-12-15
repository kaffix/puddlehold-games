import test from 'node:test';
import assert from 'node:assert/strict';
import { walkStride } from '../client/js/stride.js';

// HerpDerp v6: walk frames follow the ground covered.
test('a figure at its normal speed walks one cycle per half second', () => {
  let p = 0;
  for (let i = 0; i < 30; i++) p = walkStride(p, 3.2 / 60, 1 / 60, 3.2);
  assert.ok(p < 0.02 || p > 0.98, String(p));
});

test('a slowed figure steps slower, a blocked one still moves its legs', () => {
  const slow = walkStride(0, 1.6 / 60, 1 / 60, 3.2);
  const full = walkStride(0, 3.2 / 60, 1 / 60, 3.2);
  assert.ok(Math.abs(slow * 2 - full) < 1e-9);
  assert.ok(walkStride(0, 0, 1 / 60, 3.2) > 0);
  assert.equal(walkStride(0.5, 5, 1 / 60, 3.2), 0.5 + 0.35 / 0.5 / 60);
});
