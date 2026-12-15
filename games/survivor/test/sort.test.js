// Sortierstall rules, level generator and solver (client/sort/logic.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeLevel, levelSpec, solve, move, canMove, topRun, solved, clone, stars, CAP, deadEnd, legalMoves, cleanSave, cleanRun } from '../client/sort/logic.js';

const st = (pens, hid) => ({ pens, hid: hid || pens.map((p) => p.map(() => false)), cap: CAP });

test('moves the top run onto the same kind or into an empty pen, as many as fit', () => {
  const s = st([[0, 1, 1], [2, 1], []]);
  assert.equal(canMove(s, 0, 1), true);
  assert.deepEqual(move(s, 0, 1), { n: 2, revealed: -1 });
  assert.deepEqual(s.pens, [[0], [2, 1, 1, 1], []]);
  assert.equal(canMove(s, 0, 1), false, 'full pen takes nothing');
  assert.equal(canMove(s, 1, 0), false, 'different kind on top');
  assert.equal(canMove(s, 2, 0), false, 'empty pen has nothing to move');
  assert.equal(canMove(s, 0, 2), true);
});

test('hidden animals stop a run and show once they are on top', () => {
  const s = st([[1, 1, 1], []], [[false, true, false], []]);
  assert.equal(topRun(s, 0).n, 1);
  assert.deepEqual(move(s, 0, 1), { n: 1, revealed: 1 });
  assert.deepEqual(s.hid[0], [false, false]);
  assert.equal(topRun(s, 0).n, 2);
});

test('a sorted pen drops its hay', () => {
  const s = st([[2, 2, 2], [2]], [[true, true, false], []]);
  move(s, 1, 0);
  assert.deepEqual(s.hid[0], [false, false, false, false]);
});

test('every level from 1 to 60 is solvable and the solver path really solves it', () => {
  for (let L = 1; L <= 60; L++) {
    const lv = makeLevel(L);
    const spec = levelSpec(L);
    assert.equal(lv.pens.length, spec.kinds + spec.empty);
    const counts = Array(spec.kinds).fill(0);
    lv.pens.flat().forEach((k) => counts[k]++);
    assert.ok(counts.every((c) => c === CAP), `level ${L}: four of each kind`);
    assert.ok(!solved(lv), `level ${L} starts unsolved`);
    const path = solve(clone(lv));
    assert.ok(path, `level ${L} solvable`);
    const s = clone(lv);
    for (const [a, b] of path) assert.ok(move(s, a, b).n > 0);
    assert.ok(solved(s));
    assert.ok(lv.par > 0 && lv.par <= path.length);
  }
});

test('levels are the same every time and get harder', () => {
  assert.deepEqual(makeLevel(9).pens, makeLevel(9).pens);
  assert.ok(levelSpec(1).kinds < levelSpec(15).kinds);
  assert.equal(levelSpec(5).hidden, 0);
  assert.ok(levelSpec(20).hidden > 0);
});

test('stars against par, extra pen caps at two', () => {
  assert.equal(stars(10, 10), 3);
  assert.equal(stars(13, 10), 2);
  assert.equal(stars(20, 10), 1);
  assert.equal(stars(8, 10, true), 2);
});

// plain breadth-first search over all positions, the reference for the dead-end check
function reachesWin(start) {
  const key = (x) => x.pens.map((p) => p.join('')).sort().join('|');
  const seen = new Set([key(start)]);
  const queue = [start];
  while (queue.length) {
    const cur = queue.pop();
    if (solved(cur)) return true;
    for (const [a, b] of legalMoves(cur)) {
      const nx = clone(cur);
      move(nx, a, b);
      if (!seen.has(key(nx))) { seen.add(key(nx)); queue.push(nx); }
    }
  }
  return false;
}

test('deadEnd agrees with a full search on every small three-pen position', () => {
  const seqs = [];
  for (let n = 0; n <= CAP; n++) for (let m = 0; m < 2 ** n; m++) seqs.push(Array.from({ length: n }, (_, i) => (m >> i) & 1));
  let dead = 0, alive = 0;
  for (const a of seqs) for (const b of seqs) for (const c of seqs) {
    const flat = [...a, ...b, ...c];
    if (flat.length !== 8 || flat.filter((k) => k === 0).length !== CAP) continue;
    const s = st([a, b, c]);
    if (solved(s)) continue;
    const win = reachesWin(s);
    assert.equal(deadEnd(s, 50000), !win, JSON.stringify([a, b, c]));
    if (win) alive++; else dead++;
  }
  assert.ok(dead > 0 && alive > 0, 'both kinds of position were covered');
});

test('a position with no move at all is a dead end, a fresh level is not', () => {
  assert.equal(legalMoves(st([[0, 0, 0, 1], [1, 1, 1, 0]])).length, 0);
  assert.equal(deadEnd(st([[0, 0, 0, 1], [1, 1, 1, 0]])), true);
  for (const L of [1, 8, 20]) assert.equal(deadEnd(makeLevel(L)), false);
});

test('deadEnd gives up quietly when the search is capped', () => {
  assert.equal(deadEnd(makeLevel(30), 3), false);
});

test('a damaged progress save falls back to a fresh start', () => {
  assert.deepEqual(cleanSave(null), { level: 1, stars: {}, intro: false, run: null });
  assert.deepEqual(cleanSave('x'), { level: 1, stars: {}, intro: false, run: null });
  const c = cleanSave({ level: -4, stars: { 3: 9, a: 2, 5: 2, 7: 'x' }, intro: 'yes' });
  assert.deepEqual(c, { level: 1, stars: { 5: 2 }, intro: false, run: null });
  assert.equal(cleanSave({ level: 12.5 }).level, 1);
  assert.deepEqual(cleanSave({ level: 7, stars: { 6: 3 }, intro: true }), { level: 7, stars: { 6: 3 }, intro: true, run: null });
});

test('a saved run is taken over only when it fits the level', () => {
  const lv = makeLevel(4);
  const [a, b] = legalMoves(lv)[0];
  const before = clone(lv), cur = clone(lv);
  move(cur, a, b);
  const raw = () => JSON.parse(JSON.stringify({
    level: 4, pens: cur.pens, hid: cur.hid, moves: 1, undos: 5, extra: 1, usedExtra: false, history: [{ pens: before.pens, hid: before.hid }],
  }));
  const ok = cleanRun(raw(), lv);
  assert.deepEqual(ok.pens, cur.pens);
  assert.equal(ok.history.length, 1);
  assert.equal(ok.history[0].cap, CAP);
  // wrong level, odd numbers, a lost animal, a wrong pen count, a pen over capacity
  assert.equal(cleanRun({ ...raw(), level: 5 }, lv), null);
  assert.equal(cleanRun({ ...raw(), moves: -1 }, lv), null);
  assert.equal(cleanRun({ ...raw(), undos: 6 }, lv), null);
  assert.equal(cleanRun({ ...raw(), extra: 0 }, lv), null, 'extra pen not built but none left');
  assert.equal(cleanRun({ ...raw(), history: 'x' }, lv), null);
  assert.equal(cleanRun(null, lv), null);
  const lost = raw(); lost.pens[lost.pens.findIndex((p) => p.length)].pop(); lost.hid = lost.pens.map((p) => p.map(() => false));
  assert.equal(cleanRun(lost, lv), null);
  const short = raw(); short.pens.pop(); short.hid.pop();
  assert.equal(cleanRun(short, lv), null);
  const big = raw(); big.pens[0] = [0, 0, 0, 0, 0]; big.hid[0] = [false, false, false, false, false];
  assert.equal(cleanRun(big, lv), null);
  // with the extra pen the run carries one more empty pen
  const withPen = raw(); withPen.pens.push([]); withPen.hid.push([]); withPen.history[0].pens.push([]); withPen.history[0].hid.push([]);
  assert.equal(cleanRun({ ...withPen, extra: 0, usedExtra: true }, lv).pens.length, lv.pens.length + 1);
});

test('deadEnd counts the free extra pen: a position it can save is no dead end', () => {
  const stuck = st([[0, 0, 0, 1], [1, 1, 1, 0]]);
  assert.equal(deadEnd(stuck), true);
  assert.equal(deadEnd(stuck, 4000, true), false, 'an empty third pen solves it');
  const before = JSON.stringify(stuck);
  deadEnd(stuck, 4000, true);
  assert.equal(JSON.stringify(stuck), before, 'the position itself is left alone');
});

test('deadEnd with the extra pen on a full four-pen position without moves', () => {
  const lost = st([[0, 1, 2, 3], [1, 2, 3, 0], [2, 3, 0, 1], [3, 0, 1, 2]]);
  assert.equal(legalMoves(lost).length, 0);
  assert.equal(deadEnd(lost, 50000), true);
  const withPen = deadEnd(lost, 50000, true);
  assert.equal(withPen, !reachesWin({ ...clone(lost), pens: [...clone(lost).pens, []], hid: [...clone(lost).hid, []] }));
});

test('deadEnd with the extra pen agrees with a full search on small positions', () => {
  const seqs = [];
  for (let n = 0; n <= CAP; n++) for (let m = 0; m < 2 ** n; m++) seqs.push(Array.from({ length: n }, (_, i) => (m >> i) & 1));
  for (const a of seqs) for (const b of seqs) for (const c of seqs) {
    const flat = [...a, ...b, ...c];
    if (flat.length !== 8 || flat.filter((k) => k === 0).length !== CAP) continue;
    const s = st([a, b, c]);
    if (solved(s)) continue;
    const plus = st([a, b, c, []]);
    assert.equal(deadEnd(s, 50000, true), !reachesWin(plus), JSON.stringify([a, b, c]));
  }
});

test('deadEnd with the extra pen: saved by the pen versus lost even with it', () => {
  const saved = st([[0, 1, 1], [0, 0, 1], [0, 1]]);
  assert.equal(deadEnd(saved, 50000), true);
  assert.equal(deadEnd(saved, 50000, true), false);
  const lost = st([[1, 1, 2, 0], [0, 1, 0, 0], [2, 1, 2, 2]]);
  assert.equal(deadEnd(lost, 50000), true);
  assert.equal(deadEnd(lost, 50000, true), true, 'one more empty pen does not help');
});
