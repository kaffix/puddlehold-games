import { test } from 'node:test';
import assert from 'node:assert/strict';

// HerpDerp is lazy: the menu loads the atlas' `world` group and the player's own hero only.
// The other figure groups come when they are drawn or, once a match starts, by the prefetch;
// every later publish notifies onAssetsUpdate so sprite caches pick the new frames up.
const fetched = [];
const classes = new Set();
globalThis.localStorage = { getItem: (k) => (k === 'fs.style' ? 'ultrahd' : null), removeItem() {} };
globalThis.document = {
  documentElement: { classList: { add: (c) => classes.add(c) } },
  head: { appendChild() {} },
  createElement: () => ({ getContext: () => ({ drawImage() {} }) }),
};
globalThis.performance ??= { now: () => Date.now() };
globalThis.Image = class {
  set src(url) { fetched.push(String(url).split('/').slice(-2).join('/')); this.width = this.height = 8; setTimeout(() => this.onload()); }
};
const sprite = (a) => ({ a, x: 1, y: 2, w: 4, h: 6, set: 'herpderp' });
const atlases = {
  'herpderp/atlas.json': {
    files: ['h-0.webp', 'h-1.webp', 'h-2.webp', 'h-3.webp', 'h-4.webp'],
    groups: { world: [0], rat: [3], cat: [4], wolf: [2], karl: [1] },
    sprites: { tex_grass: sprite(0), karl_idle1: sprite(1), wolf_idle1: sprite(2), rat_idle1: sprite(3), cat_idle1: sprite(4) },
  },
};
globalThis.fetch = async (url) => {
  const key = String(url).split('/').slice(-2).join('/');
  return { ok: key in atlases, json: async () => atlases[key] };
};
const { loadAssets, asset, wantAssets, pendingAssets, onAssetsUpdate, assetsReady, assetBytes, startPrefetch, whenLoaded, PRIORITY } = await import('../client/js/render/assets.js');
const { STYLE, savedStyle } = await import('../client/js/render/style.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('a saved Ultra HD choice falls back to HerpDerp', () => {
  assert.equal(STYLE.id, 'herpderp');
  assert.equal(savedStyle({ getItem: () => 'ultrahd', removeItem() {} }), 'herpderp');
  assert.ok(classes.has('style-herpderp'));
  assert.ok(!classes.has('style-ultrahd'));
});

test('the menu loads the world and the own hero only; the match start prefetches the rest', async () => {
  const updates = [];
  onAssetsUpdate((g) => updates.push(g));
  // the player's hero, chosen before the atlas is in, comes first whatever the atlas order
  wantAssets('karl', PRIORITY.OWN);
  await loadAssets();
  assert.ok(assetsReady());
  assert.deepEqual(fetched.slice(0, 1), ['herpderp/h-0.webp'], 'the world sheet comes first');
  assert.equal(asset('tex_grass').set, 'herpderp');
  await wait(20);
  assert.equal(asset('karl_idle1').set, 'herpderp', 'the own hero follows at once');
  assert.deepEqual(pendingAssets().sort(), ['cat', 'rat', 'wolf'], 'nothing else is fetched in the menu');
  await wait(30);
  assert.deepEqual(fetched, ['herpderp/h-0.webp', 'herpderp/h-1.webp']);
  // a figure drawn now is fetched on its own
  wantAssets('wolf');
  await wait(20);
  assert.equal(asset('wolf_idle1').set, 'herpderp');
  assert.ok(updates.includes('wolf'));
  // the match start brings the rest
  assert.equal(startPrefetch({ connection: {} }), true);
  await wait(50);
  assert.deepEqual(pendingAssets(), []);
  assert.deepEqual(updates.sort(), ['cat', 'karl', 'rat', 'wolf']);
  assert.equal(startPrefetch({ connection: {} }), false, 'only once');
});

test('whenLoaded waits for the own hero and reports progress', async () => {
  const seen = [];
  assert.equal(await whenLoaded(['karl'], { onProgress: (p) => seen.push(p) }), true);
  assert.equal(seen.at(-1), 1);
});

test('sprites are windows of their sheet, counted once', () => {
  const w = asset('wolf_idle1');
  assert.deepEqual([w.sx, w.sy, w.sw, w.sh, w.width, w.height], [1, 2, 4, 6, 4, 6]);
  assert.ok(w.sheet, 'a sprite carries its sheet, no canvas of its own');
  // one 8x8 Image per fetched sheet
  assert.equal(assetBytes(), 8 * 8 * 4 * 5);
});
