import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asset, setPixelScale, pixelScaleOf, variantKey, _publish } from '../client/js/render/assets.js';
import { STYLE } from '../client/js/render/style.js';

const sprite = (ss) => ({ width: 10, height: 10, ss });

test('zoom-step variants are keyed by their pixel scale', () => {
  assert.equal(variantKey('karl_idle1', 2), 'karl_idle1');
  assert.equal(variantKey('karl_idle1', 1), 'karl_idle1@1');
  assert.equal(variantKey('karl_idle1', 0.5), 'karl_idle1@0.5');
  assert.equal(variantKey('karl_idle1', 0), 'karl_idle1');
});

test('asset() hands out the variant of the current pixel scale and falls back to the base', () => {
  _publish({ karl_idle1: sprite(2), 'karl_idle1@1': sprite(1), 'karl_idle1@0.5': sprite(0.5), robin_idle1: sprite(2) });
  assert.equal(asset('karl_idle1').ss, 2);
  setPixelScale(1);
  assert.equal(asset('karl_idle1').ss, 1);
  assert.equal(asset('robin_idle1').ss, 2, 'a key without variants keeps its base image');
  setPixelScale(0.5);
  assert.equal(asset('karl_idle1').ss, 0.5);
  // a 150 % desktop: zoom 1/3 * dpr 1.5 is 0.5 up to float noise
  setPixelScale((0.25 * 2 / 1.5) * 1.5);
  assert.equal(pixelScaleOf(), 0.5);
  setPixelScale(2);
  assert.equal(asset('karl_idle1').ss, 2);
  setPixelScale(0);
  assert.equal(asset('karl_idle1').ss, 2, 'outside a frame the base image is used');
  assert.equal(asset('nobody'), null);
});

test('HerpDerp is the only sprite set', () => {
  assert.equal(STYLE.sheets, 'herpderp');
  assert.equal(STYLE.fallback, null);
});
