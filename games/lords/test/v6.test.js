import test from 'node:test';
import assert from 'node:assert/strict';
import { walkStride } from '../client/js/stride.js';
import { pickDpr, PIXEL_BUDGET } from '../client/js/dpr.js';

// HerpDerp v6: walk frames follow the ground covered.
test('a unit at its normal speed walks one cycle per half second, a slowed one half as fast', () => {
  let p = 0;
  for (let i = 0; i < 30; i++) p = walkStride(p, 2.4 / 60, 1 / 60, 2.4);
  assert.ok(p < 0.02 || p > 0.98, String(p));
  assert.ok(Math.abs(walkStride(0, 1.2 / 60, 1 / 60, 2.4) * 2 - walkStride(0, 2.4 / 60, 1 / 60, 2.4)) < 1e-9);
});

test('backing store stays within the pixel budget on whole-number steps', () => {
  assert.equal(pickDpr(2, 1920, 1080), 2);
  assert.equal(pickDpr(2, 2560, 1440), 1);
  assert.equal(pickDpr(1, 1920, 1080, 1), 0.5);
  for (const [r, w, h] of [[1, 2560, 1440], [1.25, 1536, 864], [3, 430, 932]]) {
    const d = pickDpr(r, w, h);
    assert.ok(w * h * d * d <= PIXEL_BUDGET && Number.isInteger(+(r / d).toFixed(9)));
  }
});
