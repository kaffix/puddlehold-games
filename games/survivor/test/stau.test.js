import test from 'node:test';
import assert from 'node:assert/strict';
import { generate, solve, freePieces, tryMove, removePiece, cellsOf, spec, HEARTS } from '../shared/stau.js';

const inside = (b, [x, y]) => x >= 0 && y >= 0 && x < b.cols && y < b.rows;

test('every level from 1 to 40 can be cleared and pieces do not overlap', () => {
  for (let n = 1; n <= 40; n++) {
    const b = generate(n);
    assert.ok(b.pieces.length > 0, `level ${n} is empty`);
    const seen = new Set();
    for (const p of b.pieces) for (const c of cellsOf(p)) {
      assert.ok(inside(b, c), `level ${n}: piece ${p.id} off the square`);
      const k = c.join(',');
      assert.ok(!seen.has(k), `level ${n}: two pieces on ${k}`);
      seen.add(k);
    }
    assert.equal(solve(b).ok, true, `level ${n} cannot be cleared`);
    assert.ok(freePieces(b).length > 0, `level ${n} has no first move`);
  }
});

test('levels are the same on every device', () => {
  assert.deepEqual(generate(7), generate(7));
  assert.notDeepEqual(generate(7).pieces, generate(8).pieces);
});

test('levels get bigger and deeper', () => {
  assert.ok(spec(1).cols * spec(1).rows < spec(40).cols * spec(40).rows);
  assert.ok(solve(generate(1)).rounds < solve(generate(30)).rounds);
  assert.ok(solve(generate(1)).rounds <= 6, 'first level should stay gentle');
  assert.ok(spec(60).cols <= 7, 'boards must stay narrow enough for a phone');
  assert.equal(HEARTS, 3);
});

test('a blocked piece names its blocker and the cells it gets', () => {
  const b = { cols: 4, rows: 1, pieces: [
    { id: 0, x: 0, y: 0, dir: 'e', len: 1, kind: 'pig' },
    { id: 1, x: 3, y: 0, dir: 'n', len: 1, kind: 'goose' },
  ] };
  assert.deepEqual(tryMove(b, 0), { free: false, blocker: 1, steps: 2 });
  assert.equal(tryMove(b, 1).free, true);
  assert.equal(tryMove(removePiece(b, 1), 0).free, true);
});

test('a wagon covers the cell behind its head', () => {
  assert.deepEqual(cellsOf({ x: 2, y: 3, dir: 'n', len: 2 }), [[2, 3], [2, 4]]);
  assert.deepEqual(cellsOf({ x: 2, y: 3, dir: 'w', len: 2 }), [[2, 3], [3, 3]]);
  const b = { cols: 3, rows: 3, pieces: [
    { id: 0, x: 1, y: 0, dir: 's', len: 1, kind: 'pig' },
    { id: 1, x: 0, y: 1, dir: 'w', len: 2, kind: 'oxram' },
  ] };
  // the pig walks down into the wagon's tail cell
  assert.equal(tryMove(b, 0).blocker, 1);
});

test('the jam keeps getting deeper after the square has its full size', () => {
  assert.ok(spec(55).depth > spec(31).depth);
  assert.ok(spec(55).wagons > spec(31).wagons);
  assert.equal(spec(55).cols, spec(31).cols);
});

test('every kind of piece has its own sheet, so a level loads only the figures it uses', async () => {
  const fs = await import('node:fs');
  const { SMALL, WAGON } = await import('../shared/stau.js');
  const meta = JSON.parse(fs.readFileSync('client/stau/sprites/sheets.json', 'utf8'));
  for (const kind of [...SMALL, WAGON]) {
    const i = meta.sheets.indexOf(`${kind}.webp`);
    assert.ok(i >= 0, `${kind}.webp`);
    const frames = Object.entries(meta.frames).filter(([k]) => k.startsWith(`${kind}_`));
    assert.ok(frames.length > 0 && frames.every(([, f]) => f[0] === i), `${kind} frames sit on its own sheet`);
  }
  for (const n of ['own', 'props', 'tex_grass', 'tex_dirt']) assert.ok(meta.sheets.includes(`${n}.webp`), n);
});

test('the first two levels need no ox wagon', async () => {
  const { WAGON } = await import('../shared/stau.js');
  for (const n of [1, 2]) assert.ok(generate(n).pieces.every((p) => p.kind !== WAGON), `level ${n}`);
});
