// Bauernhaufen level builder (client/haufen/levels.js): trial run, lighter tries, save check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeLevel, trialRun, siegeSim, pass, easeFor, easeLevel, cleanProg, TAP_CAREFUL, TAP_GOOD, MAX_LEVEL } from '../client/haufen/levels.js';

test('haufen: every level up to 400 survives its careful trial run with the reserve', () => {
  for (let L = 1; L <= 400; L++) {
    const lvl = makeLevel(L);
    const run = trialRun(lvl, 'careful');
    assert.equal(run.failAt, -1, `level ${L} falls on the road at row ${run.failAt}`);
    assert.ok(run.low >= 1, `level ${L} low point ${run.low}`);
    assert.ok(run.left >= run.goal, `level ${L} keeps ${run.left}, needs ${run.goal}`);
    assert.ok(lvl.par >= 1 && lvl.par >= run.left * 0.5, `level ${L} par ${lvl.par}`);
    assert.equal(lvl.rows.at(-1).t, 'gates');
  }
});

test('haufen: levels are seeded and the same on every call', () => {
  for (const L of [1, 7, 21, 25, 44, 90, 158]) assert.deepEqual(makeLevel(L), makeLevel(L));
});

test('haufen: chests are luck, the plan never counts on them', () => {
  assert.equal(pass(20, { t: 'chest', good: true, n: 30 }, 'careful'), 20);
  assert.equal(pass(20, { t: 'chest', good: false, n: 5 }, 'best'), 20);
  // a squad on the side can be dodged, one in the middle cannot
  assert.equal(pass(20, { t: 'squad', x: 88, n: 9 }, 'careful'), 20);
  assert.equal(pass(20, { t: 'squad', x: 0, n: 9 }, 'careful'), 11);
});

test('haufen: three defeats make the next tries lighter on the same road', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 40].map(easeFor), [0, 0, 0, 1, 2, 3, 3, 3]);
  for (const L of [5, 21, 25, 31, 90, 158]) {
    const base = makeLevel(L), easy = makeLevel(L, 3);
    assert.equal(easy.ease, 3);
    assert.deepEqual(easy.rows.map((r) => [r.t, r.y, r.gates]), base.rows.map((r) => [r.t, r.y, r.gates]));
    easy.rows.forEach((r, i) => { if (r.n !== undefined && r.t !== 'recruits' && r.t !== 'chest') assert.ok(r.n <= base.rows[i].n, `level ${L} row ${i}`); });
    assert.ok(easy.castle.guards <= base.castle.guards && easy.castle.door <= base.castle.door);
    assert.ok(trialRun(easy).left > trialRun(base).left, `level ${L} is not lighter`);
  }
  // easing a built level in place does the same as building it eased
  assert.deepEqual(easeLevel(makeLevel(33), 2).castle, makeLevel(33, 2).castle);
});

test('haufen: the siege model rewards a bigger mob and faster cheering', () => {
  for (const L of [12, 40, 41]) {
    const lvl = makeLevel(L), c = lvl.castle, after = trialRun(lvl).after;
    assert.equal(siegeSim(0, c, L, TAP_GOOD), 0);
    const few = siegeSim(after, c, L, TAP_CAREFUL), many = siegeSim(Math.round(after * 1.3), c, L, TAP_CAREFUL);
    assert.ok(few > 0 && many > few, `level ${L}: ${few} -> ${many}`);
    assert.ok(siegeSim(after, c, L, TAP_GOOD) > few);
  }
});

test('haufen: a broken save starts fresh instead of locking the game', () => {
  const fresh = { lvl: 1, stars: {}, fails: {} };
  for (const raw of [null, 'x', 7, [], { stars: null }, { lvl: 'abc' }, { lvl: 2.5 }, { lvl: 1e12 }, { lvl: -3 }, { lvl: MAX_LEVEL + 1 }]) {
    assert.deepEqual(cleanProg(raw), fresh, JSON.stringify(raw));
  }
  assert.deepEqual(
    cleanProg({ lvl: 7, stars: { 3: 2, x: 3, 5: 9, 6: 3 }, fails: { 7: 4, 8: -1, 9: 'a', 10: 500 } }),
    { lvl: 7, stars: { 3: 2, 6: 3 }, fails: { 7: 4, 10: 99 } },
  );
});

// --- load weight (BH-04): 1x images built in the browser, level list (BH-09) ---
import { halve, halfSize } from '../client/haufen/lod.js';
import { levelPage } from '../client/haufen/levels.js';

const rgba = (w, h, f) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(f(x, y), (y * w + x) * 4);
  return { data, width: w, height: h };
};

test('haufen lod: doubled pixel art keeps every second pixel exactly', () => {
  const big = rgba(8, 6, (x, y) => [(x >> 1) * 40, (y >> 1) * 70, 9, (x >> 1) % 2 ? 255 : 120]);
  const one = halve(big);
  assert.equal(one.width, 4);
  assert.equal(one.height, 3);
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < 4; x++) assert.deepEqual([...one.data.slice((y * 4 + x) * 4, (y * 4 + x) * 4 + 4)], [x * 40, y * 70, 9, x % 2 ? 255 : 120]);
  }
});

test('haufen lod: painted art is halved with hard alpha and keeps its colour at the rim', () => {
  // a red disc with a soft rim: no half-transparent pixels afterwards, rim pixels keep the red
  const disc = rgba(24, 24, (x, y) => {
    const d = Math.hypot(x - 11.5, y - 11.5);
    return [200, 30, 20, d < 6 ? 255 : d < 9 ? Math.round(255 * (9 - d) / 3) : 0];
  });
  const one = halve(disc);
  assert.equal(one.width, 12);
  let opaque = 0;
  for (let i = 0; i < 12 * 12; i++) {
    const a = one.data[i * 4 + 3];
    assert.ok(a === 0 || a === 255, `alpha ${a}`);
    if (a) { opaque++; assert.ok(one.data[i * 4] > 170 && one.data[i * 4 + 1] < 60 && one.data[i * 4 + 2] < 50, 'colour bleeds'); }
  }
  assert.ok(opaque > 20 && opaque < 80, `${opaque} opaque pixels`);
});

test('haufen lod: same result as Pillow\'s Lanczos on a golden image (scripts/make-haufen.py lod_hq)', () => {
  // 11 x 9 image with odd size and partial alpha; GOLDEN is what lod_hq (Pillow) made of it
  const IN = [77,202,24,128,48,187,29,0,19,44,222,255,35,123,46,40,30,63,114,40,203,25,113,0,68,148,214,0,60,157,92,255,96,190,49,0,30,105,254,0,160,238,232,40,153,127,92,128,41,153,253,255,229,147,37,128,214,84,175,0,250,215,20,255,160,174,179,0,233,35,47,200,242,33,31,255,228,145,197,255,11,236,181,128,59,252,30,255,147,66,126,255,200,254,41,40,229,205,142,255,220,142,212,255,194,118,77,128,90,77,118,0,6,248,93,255,144,2,74,255,189,163,64,40,233,200,203,0,201,53,246,40,31,97,34,40,225,83,56,255,26,52,0,128,51,186,13,255,106,192,76,0,177,186,242,255,59,249,238,0,247,159,43,200,52,175,135,255,82,11,105,200,75,13,152,128,133,187,85,0,114,168,114,128,122,205,116,255,252,182,14,255,143,241,132,0,176,228,178,255,41,112,52,128,240,100,172,255,247,0,245,255,43,61,198,128,244,91,222,255,44,202,237,128,43,81,87,40,14,77,238,255,242,179,79,255,10,7,52,255,222,99,108,255,128,108,149,0,166,132,214,255,31,181,234,255,66,77,9,40,93,2,76,200,72,242,61,255,166,247,54,0,127,97,141,0,50,231,14,0,226,166,102,0,231,244,126,255,103,229,70,255,62,200,226,40,37,123,219,128,108,155,62,0,187,73,129,255,239,112,48,255,249,83,114,40,220,206,173,255,100,182,163,40,187,9,173,0,225,9,196,200,151,32,57,128,53,43,135,255,20,92,138,255,216,132,207,255,253,167,45,255,29,93,217,255,137,8,45,0,42,113,34,255,62,232,5,255,213,137,66,128,122,56,82,0,25,92,103,255,156,105,148,255,91,138,177,200,128,18,7,0,97,243,125,0];
  const GOLDEN = [95,140,145,255,124,116,186,255,0,0,0,0,142,85,45,255,170,108,107,255,0,0,0,0,0,0,0,0,156,163,72,255,168,185,132,255,141,155,127,255,166,89,123,255,95,61,173,255,0,0,0,0,124,132,139,255,158,119,82,255,180,170,133,255,102,117,231,255,152,61,137,255,140,123,118,255,0,0,0,0,0,0,0,0,115,90,112,255,58,102,155,255,0,0,0,0];
  const one = halve({ data: new Uint8ClampedArray(IN), width: 11, height: 9 });
  assert.deepEqual([one.width, one.height], [6, 4]);
  for (let i = 0; i < GOLDEN.length; i++) assert.ok(Math.abs(one.data[i] - GOLDEN[i]) <= 1, `byte ${i}: ${one.data[i]} vs ${GOLDEN[i]}`);
});

test('haufen lod: sizes round like Python (halves to even), never below 1', () => {
  assert.deepEqual([1, 2, 3, 5, 123, 125, 837, 1043].map(halfSize), [1, 1, 2, 2, 62, 62, 418, 522]);
});

test('haufen: the level list shows the reached level first, newest to oldest, in pages', () => {
  assert.deepEqual(levelPage(1, 24), [1]);
  assert.deepEqual(levelPage(5, 24), [5, 4, 3, 2, 1]);
  const p = levelPage(100, 24);
  assert.equal(p.length, 24);
  assert.deepEqual([p[0], p.at(-1)], [100, 77]);
  assert.deepEqual(levelPage(100, 48).slice(24, 26), [76, 75]);
});
