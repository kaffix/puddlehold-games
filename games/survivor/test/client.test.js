import test from 'node:test';
import assert from 'node:assert/strict';
import { screenToWorld, UP_SCREEN } from '../client/js/input.js';
import { MOVE_MAX } from '../shared/data.js';
import { resolveStatic } from '../server/index.js';

test('screen directions map to the iso plane', () => {
  // up on screen walks towards -x and -y; right walks +x -y
  const up = screenToWorld(0, -1);
  assert.ok(up.mx < 0 && up.my < 0 && Math.abs(up.mx - up.my) < 1e-9);
  const right = screenToWorld(1, 0);
  assert.ok(right.mx > 0 && right.my < 0);
  assert.deepEqual(screenToWorld(0, 0), { mx: 0, my: 0 });
  // Screen speed: left/right fastest, up/down UP_SCREEN of it, and the step keeps the pressed direction.
  const screen = (w) => [w.mx - w.my, (w.mx + w.my) / 2];
  const len = (v) => Math.hypot(v[0], v[1]);
  assert.ok(Math.abs(Math.hypot(right.mx, right.my) - 1) < 1e-9);
  assert.ok(Math.abs(len(screen(up)) / len(screen(right)) - UP_SCREEN) < 1e-9);
  for (const [x, y] of [[1, 1], [3, -4], [-2, 1]]) {
    const v = screen(screenToWorld(x, y));
    assert.ok(Math.abs(v[0] * y - v[1] * x) < 1e-9, 'same direction as pressed');
    const s = len(v) / len(screen(right));
    assert.ok(s > UP_SCREEN - 1e-9 && s < 1 + 1e-9);
  }
  // No direction asks for more than MOVE_MAX, and no component leaves the host's clamp.
  for (let i = 0; i < 360; i++) { const w = screenToWorld(Math.cos(i * Math.PI / 180), Math.sin(i * Math.PI / 180)); assert.ok(Math.hypot(w.mx, w.my) <= MOVE_MAX + 1e-9 && Math.abs(w.mx) <= MOVE_MAX && Math.abs(w.my) <= MOVE_MAX); }
});

test('static server stays inside its folders', () => {
  assert.ok(resolveStatic('/index.html').endsWith('client/index.html'));
  assert.ok(resolveStatic('/shared/game.js').endsWith('shared/game.js'));
  assert.equal(resolveStatic('/../package.json'), null);
  assert.equal(resolveStatic('/%2e%2e/%2e%2e/etc/passwd'), null);
});

test('backing store stays within the pixel budget and on whole-number steps', async () => {
  const { pickDpr, PIXEL_BUDGET } = await import('../client/js/dpr.js');
  assert.equal(pickDpr(1, 1920, 1080), 1);
  assert.equal(pickDpr(2, 1280, 720), 2);
  assert.equal(pickDpr(3, 390, 844), 1.5);
  assert.equal(pickDpr(2, 1920, 1080), 2); // 8.3 MP fits the 8.4 MP budget (HerpDerp v6)
  assert.equal(pickDpr(1.5, 2560, 1440), 1.5);
  assert.equal(pickDpr(2, 2560, 1440), 1); // 14.7 MP would not
  for (const [r, w, h] of [[1, 2560, 1440], [1.25, 1536, 864], [2, 1920, 1080], [3, 430, 932]]) {
    const d = pickDpr(r, w, h);
    assert.ok(w * h * d * d <= PIXEL_BUDGET && Number.isInteger(+(r / d).toFixed(9)));
  }
  // slow devices step down, never below 0.5
  assert.equal(pickDpr(1, 1920, 1080, 1), 0.5);
  assert.equal(pickDpr(1, 1920, 1080, 5), 0.5);
});
