import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spriteHit } from '../client/js/render/spritepick.js';

// 40 x 80 sprite, anchor (20, 60): opaque only in the column x 12..27, like a slim tower.
function fakeSprite(withPixels = true) {
  const w = 40, h = 80;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 12; x < 28; x++) data[(y * w + x) * 4 + 3] = 255;
  return {
    width: w, height: h, ss: 2, ax: 20, ay: 60,
    getContext: () => (withPixels ? { getImageData: () => ({ data }) } : null),
  };
}

test('the hit area follows the drawn sprite, including the part below the anchor', () => {
  const img = fakeSprite();
  // zoom 1, scale 1, ss 2: one screen px = two sprite px; anchor at screen (100, 100).
  assert.equal(spriteHit(img, 100, 100, 1, 1, 100, 100), true, 'anchor');
  assert.equal(spriteHit(img, 100, 100, 1, 1, 100, 108), true, 'base below the anchor');
  assert.equal(spriteHit(img, 100, 100, 1, 1, 100, 71), true, 'top of the sprite');
  assert.equal(spriteHit(img, 100, 100, 1, 1, 100, 69), false, 'above the sprite');
  assert.equal(spriteHit(img, 100, 100, 1, 1, 100, 111), false, 'below the sprite');
});

test('transparent margins do not count, apart from a small outline tolerance', () => {
  const img = fakeSprite();
  assert.equal(spriteHit(img, 100, 100, 1, 1, 92, 90), false, 'left margin');
  assert.equal(spriteHit(img, 100, 100, 1, 1, 95, 90), true, 'just outside the column');
  assert.equal(spriteHit(img, 100, 100, 1, 1, 108, 90), false, 'right margin');
});

test('zoom and draw scale shrink the hit area like the sprite', () => {
  const img = fakeSprite();
  // zoom 2, scale 0.5: back to one screen px per two sprite px.
  assert.equal(spriteHit(img, 100, 100, 2, 0.5, 100, 108), true);
  // zoom 0.5: the sprite is 10 px wide and 20 px tall on screen.
  assert.equal(spriteHit(img, 100, 100, 0.5, 1, 100, 104), true);
  assert.equal(spriteHit(img, 100, 100, 0.5, 1, 100, 106), false);
});

test('without pixel access the drawn rectangle counts', () => {
  const img = fakeSprite(false);
  assert.equal(spriteHit(img, 100, 100, 1, 1, 91, 90), true);
  assert.equal(spriteHit(img, 100, 100, 1, 1, 89, 90), false);
});
