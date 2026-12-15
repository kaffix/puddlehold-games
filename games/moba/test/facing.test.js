import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headingDir, viewFor } from '../client/js/render/facing.js';

test('world steps map to the eight screen directions', () => {
  assert.equal(headingDir(1, 1), 's');   // towards the viewer
  assert.equal(headingDir(-1, -1), 'n'); // away
  assert.equal(headingDir(1, -1), 'e');  // screen right
  assert.equal(headingDir(-1, 1), 'w');  // screen left
  assert.equal(headingDir(1, 0), 'se');
  assert.equal(headingDir(0, 1), 'sw');
  assert.equal(headingDir(0, -1), 'ne');
  assert.equal(headingDir(-1, 0), 'nw');
  assert.equal(headingDir(0, 0), null);
});

test('mirrored directions reuse the SE, E and NE views', () => {
  assert.deepEqual(viewFor('sw'), { view: 'se', mirror: true });
  assert.deepEqual(viewFor('w'), { view: 'e', mirror: true });
  assert.deepEqual(viewFor('nw'), { view: 'ne', mirror: true });
  assert.deepEqual(viewFor('s'), { view: 's', mirror: false });
  assert.deepEqual(viewFor('e'), { view: 'e', mirror: false });
});
