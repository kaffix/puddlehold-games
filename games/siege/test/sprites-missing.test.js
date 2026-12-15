import { test } from 'node:test';
import assert from 'node:assert/strict';
import { _publish } from '../client/js/render/assets.js';
import { getSprite, poseLen, spriteTop } from '../client/js/render/sprites.js';
import { icon } from '../client/js/ui/icons.js';

// Nothing is drawn by code any more (revision 11.11.2026): a type or icon without its sprite
// gives null, and the caller draws nothing in its place.
const frame = { width: 10, height: 20, ss: 2, ax: 5, ay: 19, set: 'herpderp', faceLeft: false };

test('a type without its sheet has no sprite', () => {
  assert.equal(getSprite('nosuchtype', '#ffffff'), null);
  assert.equal(getSprite('nosuchtype', '#ffffff', 'walk', 2), null);
  assert.equal(spriteTop('nosuchtype'), 60);
});

test('a type with its sheet is drawn from it', () => {
  _publish({ ghost_idle: frame, ghost_walk1: frame, ghost_walk2: frame, ghost_walk3: frame });
  const img = getSprite('ghost', '#ffffff', 'walk', 1);
  assert.equal(img.width, 10);
  assert.equal(img.faceLeft, false);
  assert.equal(poseLen('ghost', 'walk'), 3);
  // a pose the sheet lacks moves the idle frame instead of drawing one
  assert.equal(getSprite('ghost', '#ffffff', 'attack', 1).width, 10);
});

test('an icon without its sprite is null, with it the sheet image', () => {
  assert.equal(icon('nosuchicon'), null);
  _publish({ icon_testkey: frame });
  assert.equal(icon('testkey'), frame);
});
