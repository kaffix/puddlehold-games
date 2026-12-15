import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { K, PERKS, PERK_LIST, createRun, throwBalls, step, recall, choosePerk, aimDir, hpFor, cleanBoard, cleanName, qualifies, addEntry, renameEntry, BOARD_SIZE } from '../shared/kegeln.js';

const playTurn = (g) => { let n = 0; while (g.phase === 'fly' && n++ < 100000) step(g); };

test('a run is deterministic for its seed', () => {
  const a = createRun(9), b = createRun(9);
  for (const g of [a, b]) for (let i = 0; i < 8; i++) { if (g.phase === 'perk') choosePerk(g, 0); throwBalls(g, 0.4 - i * 0.1, -1); playTurn(g); }
  assert.deepEqual({ ...a, events: [] }, { ...b, events: [] });
});

test('aim is clamped to a minimum upward angle and never downwards', () => {
  assert.equal(aimDir(1, 0.2), null);
  const d = aimDir(1, -0.001);
  assert.ok(Math.abs(-d.y - K.MIN_SIN) < 1e-9 && d.x > 0);
  assert.ok(Math.abs(Math.hypot(d.x, d.y) - 1) < 1e-9);
});

test('every ball comes home and the field moves one row down', () => {
  const g = createRun(3);
  const ids = new Set(g.targets.map((t) => t.id));
  assert.ok(throwBalls(g, 0.3, -1));
  playTurn(g);
  assert.equal(g.flying.length, 0);
  assert.equal(g.wave, 2);
  for (const t of g.targets) assert.equal(t.row, ids.has(t.id) ? 1 : 0);
  assert.ok(g.lx >= K.R && g.lx <= K.W - K.R);
});

test('a straight throw hits the pin above and costs it hit points', () => {
  const g = createRun(1);
  g.targets = [{ id: 99, col: 2, row: 2, hp: 50, max: 50, kind: 'pin' }]; g.pickups = [];
  g.lx = K.W / 2;
  throwBalls(g, 0, -1);
  playTurn(g);
  const t = g.targets.find((x) => x.id === 99);
  assert.equal(t.hp, 50 - K.START_BALLS);
});

test('pins that reach the thrower cost hearts and end the game at zero', () => {
  const g = createRun(1);
  g.targets = [0, 1, 2].map((c) => ({ id: 50 + c, col: c * 2, row: K.ROWS - 2, hp: 999, max: 999, kind: 'block' }));
  g.pickups = [];
  throwBalls(g, 0.2, -1); playTurn(g);
  assert.equal(g.hearts, 0);
  assert.equal(g.phase, 'over');
});

test('recall ends the turn at once', () => {
  const g = createRun(4);
  throwBalls(g, 0.5, -1);
  for (let i = 0; i < 5; i++) step(g);
  recall(g); step(g);
  assert.notEqual(g.phase, 'fly');
});

test('a perk is offered every few rounds and perks apply', () => {
  const g = createRun(11);
  let offered = 0;
  for (let i = 0; i < 12 && g.phase !== 'over'; i++) {
    if (g.phase === 'perk') { offered++; assert.equal(new Set(g.offer).size, g.offer.length); choosePerk(g, 0); }
    if (g.phase === 'aim') { throwBalls(g, Math.sin(i), -1); playTurn(g); }
  }
  assert.ok(offered >= 2);
  const h = createRun(1); h.phase = 'perk'; h.offer = ['more', 'heavy', 'mire']; const balls = h.balls;
  choosePerk(h, 0); assert.equal(h.balls, balls + 2);
  for (const p of PERK_LIST) assert.ok(p in PERKS);
});

test('pins grow stronger every round', () => {
  for (let w = 1; w < 80; w++) assert.ok(hpFor(w + 1) >= hpFor(w));
});

test('every sprite the client loads exists', () => {
  const src = fs.readFileSync('client/kegeln/kegeln.js', 'utf8');
  const own = ['ball', 'block_wood', 'block_iron', 'bucket', 'chest', 'dot', 'warn', 'rail_v', 'rail_h', 'foul', 'lane', 'approach', 'gutter', 'post', 'pit', 'arrow', 'shadow', 'shadow_wide', 'king', 'king_down',
    'pin_birch', 'pin_oak', 'pin_iron', 'pin_birch_down', 'pin_oak_down', 'pin_iron_down', 'splat_0', 'splat_3', 'icon_round', 'icon_points'];
  for (const k of own) assert.ok(fs.existsSync(`client/kegeln/sprites/${k}.png`), k);
  for (const p of PERK_LIST) assert.ok(fs.existsSync(`client/kegeln/sprites/perk_${p}.png`), p);
  for (const m of src.matchAll(/\$\{HD\}([a-z_]+)\$\{i\}\.png/g)) for (const i of [1, 2, 3, 4]) assert.ok(fs.existsSync(`client/assets/herpderp/${m[1]}${i}.png`), m[1] + i);
  for (const p of PERK_LIST) for (const l of ['de', 'en']) assert.ok(src.includes(`${p}: [`), `${p} text`);
});

// ---- revision 11.11.2026 (MK-02, MK-06, MK-08, MK-04) ----

const cells = (g) => [...g.targets, ...g.pickups].map((o) => `${o.col}/${o.row}`);

test('Mire: no new row lands on the field while it stands still (MK-02)', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const g = createRun(seed);
    for (let i = 0; i < 30 && g.phase !== 'over'; i++) {
      if (g.phase === 'perk') { const m = g.offer.indexOf('mire'); choosePerk(g, m >= 0 ? m : 0); continue; }
      throwBalls(g, Math.sin(i + seed), -1); playTurn(g); g.events.length = 0;
      const all = cells(g);
      assert.equal(new Set(all).size, all.length, `seed ${seed} turn ${i}: two things in one cell`);
    }
  }
});

test('Mire: the held rounds bring no row, and a boss round inside the pause is not lost (MK-02)', () => {
  const g = createRun(5);
  g.targets = []; g.pickups = []; g.wave = 9; g.mire = 2;
  throwBalls(g, 0, -1); playTurn(g);          // held, wave 10 is the boss round
  assert.equal(g.wave, 10);
  assert.equal(g.targets.length, 0);
  assert.ok(g.bossOwed);
  g.picks = 0; g.phase = 'aim'; g.offer = null;
  throwBalls(g, 0, -1); playTurn(g);          // held again
  assert.equal(g.targets.length, 0);
  g.picks = 0; g.phase = 'aim'; g.offer = null;
  throwBalls(g, 0, -1); playTurn(g);          // moves on again: the owed boss row appears
  assert.ok(g.targets.some((t) => t.kind === 'king'));
  assert.equal(g.bossOwed, false);
});

test('The shovel clears the lowest row but leaves the pin king (MK-06)', () => {
  const g = createRun(2);
  g.targets = [
    { id: 1, col: 2, row: 5, hp: 90, max: 90, kind: 'king' },
    { id: 2, col: 0, row: 5, hp: 12, max: 12, kind: 'block' },
    { id: 3, col: 4, row: 5, hp: 12, max: 12, kind: 'pin' },
    { id: 4, col: 1, row: 2, hp: 7, max: 7, kind: 'pin' },
  ];
  g.phase = 'perk'; g.offer = ['shovel', 'more', 'heavy']; g.picks = 1;
  const score = g.score;
  assert.ok(choosePerk(g, 0));
  assert.deepEqual(g.targets.map((t) => t.id).sort(), [1, 4]);
  assert.equal(g.score, score + 24);
});

test('The shovel is not offered when only the pin king stands in the lowest row (MK-06)', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const g = createRun(seed);
    g.targets = [{ id: 1, col: 2, row: 4, hp: 90, max: 90, kind: 'king' }];
    g.pickups = []; g.picks = 1; g.phase = 'aim';
    throwBalls(g, 0.9, -1); playTurn(g);
    if (g.phase === 'perk') assert.ok(!g.offer.includes('shovel'), `seed ${seed}`);
  }
});

test('Every boss round brings a fixed chest beside the king (MK-08)', () => {
  for (const wave of [10, 20, 30]) {
    const g = createRun(wave);
    g.targets = []; g.pickups = []; g.wave = wave - 1;
    throwBalls(g, 0, -1); playTurn(g);
    assert.equal(g.wave, wave);
    assert.ok(g.targets.some((t) => t.kind === 'king'));
    assert.equal(g.pickups.filter((p) => p.kind === 'chest').length, 1, `wave ${wave}`);
  }
});

test('The local list is cleaned, ranked and renamed in place (MK-04)', () => {
  assert.deepEqual(cleanBoard(undefined), []);
  assert.deepEqual(cleanBoard([null, 3, { n: 'a', s: 'x', w: 1, d: 1 }, { n: 'ok', s: 50, w: 4, d: 2 }, { n: 'neg', s: -1, w: 1, d: 3 }]).map((e) => e.n), ['ok']);
  assert.equal(cleanBoard([{ n: 'x'.repeat(50), s: 1, w: 1, d: 1 }])[0].n.length, 16);
  assert.equal(cleanName('  Bo  '), 'Bo');
  assert.equal(cleanName(12), '');
  assert.equal(addEntry([], 'x', 0, 1).entry, null);
  let { board, entry } = addEntry([], 'Namenlos', 300, 7, 10);
  const b2 = addEntry(board, 'Ada', 900, 9, 10);
  board = b2.board;
  assert.deepEqual(board.map((e) => e.n), ['Ada', 'Namenlos']);
  assert.notEqual(b2.entry.d, entry.d);
  board = renameEntry(board, entry.d, 'Bob');
  assert.deepEqual(board.map((e) => [e.n, e.s, e.w]), [['Ada', 900, 9], ['Bob', 300, 7]]);
  for (let i = 0; i < 20; i++) board = addEntry(board, 'p', 1000 + i, 1, 100 + i).board;
  assert.equal(board.length, BOARD_SIZE);
  assert.equal(qualifies(board, 5), false);
});

test('The page uses the shared vibration switch and keeps test hooks local (X-12, X-20)', () => {
  const src = fs.readFileSync('client/kegeln/kegeln.js', 'utf8');
  assert.ok(!src.includes('navigator.vibrate'));
  assert.match(src, /if \(testHooks\(\)\) \{\s*window\.__kegeln/);
  assert.ok(fs.existsSync('client/kegeln/sprites/heart.png'));
  assert.ok(!fs.readFileSync('client/kegeln/index.html', 'utf8').includes('../stack/'));
});
