import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { _publish } from '../client/js/render/assets.js';

// sprites.js reaches shared/data.js at client/shared (the server mounts it there): a symlink
// for the test's lifetime, removed afterwards.
const link = new URL('../client/shared', import.meta.url);
const made = !fs.existsSync(link);
if (made) fs.symlinkSync('../shared', link);
const { poseKeys, hasDirSet } = await import('../client/js/render/sprites.js');
if (made) fs.unlinkSync(link);

// A figure's poses come from the set that draws its idle: an overlay set (Ultra HD over
// HerpDerp) that lacks a pose must not flash the other style's frames mid-animation.
const frame = (set) => ({ width: 10, height: 10, ss: 2, ax: 5, ay: 9, set });

test('poses of another set than the figure\'s idle are ignored', () => {
  _publish({
    wolf_idle: frame('ultrahd'), wolf_idle1: frame('ultrahd'), wolf_walk1: frame('ultrahd'), wolf_walk2: frame('ultrahd'), wolf_walk3: frame('ultrahd'),
    wolf_attack1: frame('herpderp'), wolf_attack2: frame('herpderp'), wolf_hit1: frame('herpderp'), wolf_dead1: frame('herpderp'),
    wolf_cast2: frame('herpderp'), wolf_s_idle1: frame('herpderp'), wolf_s_walk1: frame('herpderp'),
    rat_idle: frame('herpderp'), rat_idle1: frame('herpderp'), rat_attack1: frame('herpderp'), rat_attack2: frame('herpderp'),
  });
  assert.deepEqual(poseKeys('wolf', 'walk'), ['wolf_walk1', 'wolf_walk2', 'wolf_walk3']);
  assert.deepEqual(poseKeys('wolf', 'attack'), [], 'attack frames of the other set are not used');
  assert.deepEqual(poseKeys('wolf', 'hit'), []);
  assert.deepEqual(poseKeys('wolf', 'dead'), []);
  assert.deepEqual(poseKeys('wolf', 'cast'), [], 'cast falls back to attack, which the own set lacks too');
  assert.deepEqual(poseKeys('wolf', 'ultimate'), [], 'the other set\'s cast2 is no ultimate frame either');
  assert.equal(hasDirSet('wolf'), false, 'directional frames of the other set do not count');
  // a figure whose idle is in the fallback set keeps using it
  assert.deepEqual(poseKeys('rat', 'attack'), ['rat_attack1', 'rat_attack2']);
});
