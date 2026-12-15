// Heuballen: placing bales, carting off full rows and columns, the streak and the end of a game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Heu, SHAPES, N, LINE_PTS, EMPTY_BONUS, STREAK_KEEP, mulberry, botMove } from '../client/heu/sim.js';

const ONE = SHAPES.findIndex((s) => s.cells.length === 1);
const SQ2 = SHAPES.findIndex((s) => s.rows === 2 && s.cols === 2 && s.cells.length === 4);
const SQ3 = SHAPES.findIndex((s) => s.cells.length === 9);
const fresh = (seed = 1) => { const h = new Heu({ rng: mulberry(seed) }); h.grid.fill(-1); return h; };
const hand = (h, ...s) => { h.tray = [0, 1, 2].map((i) => (s[i] == null ? null : { s: s[i], k: i })); h.over = false; };

test('every shape is distinct, fits on the loft and has a weight', () => {
  const keys = new Set(SHAPES.map((s) => JSON.stringify(s.cells)));
  assert.equal(keys.size, SHAPES.length);
  for (const s of SHAPES) {
    assert.ok(s.w > 0 && s.rows <= 5 && s.cols <= 5);
    assert.ok(s.cells.some(([r]) => r === 0) && s.cells.some(([, c]) => c === 0), 'normalised to the top-left');
  }
});

test('a bale cannot leave the loft or land on another bale', () => {
  const h = fresh(); hand(h, SQ2, ONE, ONE);
  assert.equal(h.place(0, 7, 0), null);
  assert.equal(h.place(0, 0, -1), null);
  assert.ok(h.place(0, 0, 0));
  assert.equal(h.place(1, 1, 1), null);
  assert.ok(h.place(1, 2, 2));
});

test('a full row is carted off and pays the line points', () => {
  const h = fresh(); hand(h, ONE, ONE, ONE);
  for (let c = 0; c < N - 1; c++) h.grid[3 * N + c] = 0;
  h.grid[0] = 1; // keeps the loft from being empty after the clear
  const res = h.place(0, 3, N - 1);
  assert.deepEqual(res.rows, [3]);
  assert.equal(res.cleared.length, N);
  assert.equal(res.points, 1 + LINE_PTS[1]);
  assert.equal(h.filled(), 1);
});

test('a row and a column at once share their crossing bale and count as two lines', () => {
  const h = fresh(); hand(h, ONE, ONE, ONE);
  for (let i = 0; i < N; i++) { if (i !== 4) h.grid[5 * N + i] = 0; if (i !== 5) h.grid[i * N + 4] = 0; }
  h.grid[0] = 2;
  const res = h.place(0, 5, 4);
  assert.deepEqual([res.rows, res.cols], [[5], [4]]);
  assert.equal(res.cleared.length, 2 * N - 1);
  assert.equal(res.points, 1 + LINE_PTS[2]);
});

test('an empty loft after a clear pays the bonus', () => {
  const h = fresh(); hand(h, ONE, ONE, ONE);
  for (let c = 0; c < N - 1; c++) h.grid[c] = 0;
  const res = h.place(0, 0, N - 1);
  assert.equal(res.empty, true);
  assert.equal(res.points, 1 + LINE_PTS[1] + EMPTY_BONUS);
});

test('the streak multiplies clears and breaks after three drops without one', () => {
  const h = fresh(); h.grid[63] = 0;
  const clearRow = (r) => { hand(h, ONE, ONE, ONE); for (let c = 0; c < N - 1; c++) h.grid[r * N + c] = 0; return h.place(0, r, N - 1); };
  assert.equal(clearRow(0).points, 1 + LINE_PTS[1]);
  assert.equal(clearRow(1).points, 1 + LINE_PTS[1] * 2);
  for (let k = 0; k < STREAK_KEEP - 1; k++) { hand(h, ONE, ONE, ONE); h.place(0, 4, k); }
  assert.equal(h.streak, 2, 'still alive after two quiet drops');
  assert.equal(clearRow(2).points, 1 + LINE_PTS[1] * 3);
  for (let k = 0; k < STREAK_KEEP; k++) { hand(h, ONE, ONE, ONE); h.place(0, 5, k); }
  assert.equal(h.streak, 0);
});

test('the tray refills after all three bales are placed', () => {
  const h = fresh(); hand(h, ONE, ONE, ONE);
  h.place(0, 0, 0); h.place(1, 0, 2);
  assert.deepEqual(h.tray.map(Boolean), [false, false, true]);
  h.place(2, 0, 4);
  assert.ok(h.tray.every(Boolean));
});

test('the game ends when no offered bale fits anywhere', () => {
  const h = fresh();
  for (let i = 0; i < N * N; i++) h.grid[i] = (i + Math.floor(i / N)) % 2 ? 0 : -1; // checkerboard
  hand(h, SQ2, SQ3, ONE);
  const res = h.place(2, 0, 0);
  assert.equal(res.over, true, 'neither square fits a checkerboard');
  assert.equal(h.place(0, 2, 2), null);
});

test('a new hand always holds a bale that fits while one can', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const h = new Heu({ rng: mulberry(seed) });
    const rnd = mulberry(seed * 7);
    for (let i = 0; i < N * N; i++) h.grid[i] = rnd() < 0.62 ? 0 : -1;
    h.refill();
    const any = SHAPES.some((_, s) => h.anyFit(s));
    assert.equal(h.tray.some((t) => h.anyFit(t.s)), any, `seed ${seed}`);
  }
});

test('a saved game comes back as it was', () => {
  const h = new Heu({ rng: mulberry(5) });
  for (let k = 0; k < 10; k++) { const m = botMove(h); h.place(m.i, m.r, m.c); }
  const back = new Heu({ state: JSON.parse(JSON.stringify(h.toJSON())) });
  assert.deepEqual(back.toJSON(), h.toJSON());
  assert.throws(() => new Heu({ state: { grid: [1, 2], tray: [] } }));
});

test('balance: a simple greedy player lasts a while but not forever', () => {
  const moves = [];
  for (let seed = 1; seed <= 60; seed++) {
    const h = new Heu({ rng: mulberry(seed) });
    while (!h.over && h.moves < 2000) { const m = botMove(h); h.place(m.i, m.r, m.c); }
    moves.push(h.moves);
  }
  moves.sort((a, b) => a - b);
  const median = moves[moves.length >> 1];
  assert.ok(median >= 40 && median <= 400, `median ${median} drops`);
  assert.ok(moves[0] >= 12, `shortest game ${moves[0]} drops`);
});

test('a damaged save cannot give negative or odd counters', () => {
  const g = new Heu({ rng: mulberry(5) });
  const s = g.toJSON();
  const h = new Heu({ state: { ...s, score: -50, streak: 'x', miss: 2.7, moves: null, lines: -1 } });
  assert.deepEqual([h.score, h.streak, h.miss, h.moves, h.lines], [0, 0, 2, 0, 0]);
  assert.throws(() => new Heu({ state: { grid: [], tray: [] } }));
});
