import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  BW, BH, kindFor, makePart, judgeDrop, dropScore, calmAfter, unstableAt, leanRatio, leaning, newSway, stepSway, shiftOf,
  swingSpeed, swingAmp, swayTarget, cleanBoard, cleanName, qualifies, addEntry, renameEntry, BOARD_SIZE,
} from '../client/stack/rules.js';

const tower = (...xs) => [{ x: 0, kind: 'gate' }, ...xs.map((x) => ({ x, kind: 'wall' }))];

test('a drop is perfect close to the centre, a miss from half a block away', () => {
  assert.equal(judgeDrop(0), 'perfect');
  assert.equal(judgeDrop(-5), 'perfect');
  assert.equal(judgeDrop(6), 'ok');
  assert.equal(judgeDrop(BW / 2 - 0.1), 'ok');
  assert.equal(judgeDrop(BW / 2), 'miss');
  assert.equal(judgeDrop(-BW), 'miss');
});

test('perfect drops score more with a streak (capped), others always 10', () => {
  assert.equal(dropScore('ok', 5), 10);
  assert.equal(dropScore('perfect', 1), 15);
  assert.equal(dropScore('perfect', 10), 60);
  assert.equal(dropScore('perfect', 40), 60);
});

test('misses and sloppy drops raise the wobble, perfect ones lower it, within limits', () => {
  assert.ok(calmAfter(1, 'miss', 70) > 1);
  assert.ok(calmAfter(1, 'ok', 30) > 1);
  assert.ok(calmAfter(1, 'perfect', 0) < 1);
  assert.equal(calmAfter(2.55, 'miss', 70), 2.6);
  assert.equal(calmAfter(0.46, 'perfect', 0), 0.45);
});

test('a tower collapses when the mass above overhangs, and only then', () => {
  assert.equal(unstableAt(tower()), -1);
  assert.equal(unstableAt(tower(20, 20)), -1);
  // two parts, each about 40 px further the same way (the case from the review): collapse
  assert.ok(unstableAt(tower(40, 80)) > 0);
  // the same offsets balanced by a part on the other side hold
  assert.equal(unstableAt(tower(40, 0, 0)), -1);
  // the limit is half a block for the average of everything above
  assert.equal(unstableAt(tower(BW / 2)), -1);
  assert.ok(unstableAt(tower(BW / 2 + 1)) > 0);
});

test('the lean ratio grows towards the collapse limit and warns before it', () => {
  assert.equal(leanRatio(tower()), 0);
  assert.ok(Math.abs(leanRatio(tower(BW / 4)) - 0.5) < 1e-9);
  assert.equal(leaning(tower(BW / 4)), false);
  assert.equal(leaning(tower(40)), true);            // 0.71
  assert.equal(leaning(tower(BW / 2 + 1)), false);   // already collapsing, not "leaning"
  assert.ok(leanRatio(tower(40, 80)) > 1);
});

test('part kinds follow the floor number: tower every 10th, merlons every 5th', () => {
  for (let n = 1; n < 60; n++) {
    const k = kindFor(n);
    if (n % 10 === 9) assert.equal(k, 'tower');
    else if (n % 5 === 4) assert.equal(k, 'battlement');
    else assert.ok(['wall', 'window', 'banner', 'arrowslit'].includes(k));
  }
  assert.equal(makePart(1).tint, 0);
  assert.equal(makePart(10).tint, 1);
  assert.equal(makePart(20).tint, 0);
});

test('swing grows with height but stays capped', () => {
  for (let n = 0; n < 100; n++) {
    assert.ok(swingSpeed(n + 1) >= swingSpeed(n) && swingSpeed(n) <= 4.2);
    assert.ok(swingAmp(n + 1) >= swingAmp(n) && swingAmp(n) <= 0.68);
    assert.ok(swayTarget(n, 2.6) <= 66);
  }
});

test('the wobble does not jump when a floor is added (TS-04)', () => {
  const s = newSway();
  let floors = 5;
  for (let i = 0; i < 300; i++) stepSway(s, 1 / 60, floors, 1);
  const before = [shiftOf(s, floors), shiftOf(s, floors - 1)];
  const phase = s.phase;
  floors++;                       // a part lands
  stepSway(s, 1 / 60, floors, 1);
  assert.ok(s.phase > phase && s.phase - phase < 0.05, 'the phase only advances by one small step');
  // the previous top block moves by far less than the old 4 to 8 px jump (up to 61 px)
  const after = [shiftOf(s, floors - 1), shiftOf(s, floors - 2)];
  assert.ok(Math.abs(after[0] - before[0]) < 1.5, `top block moved ${Math.abs(after[0] - before[0])}`);
  assert.ok(Math.abs(after[1] - before[1]) < 1.5);
});

test('a change of the wobble strength is followed softly', () => {
  const s = newSway();
  for (let i = 0; i < 600; i++) stepSway(s, 1 / 60, 20, 1);
  const a0 = s.amp;
  stepSway(s, 1 / 60, 20, 2.6);   // a bad drop raises calm at once
  assert.ok(s.amp > a0 && s.amp - a0 < 0.15 * swayTarget(20, 2.6));
  for (let i = 0; i < 600; i++) stepSway(s, 1 / 60, 20, 2.6);
  assert.ok(Math.abs(s.amp - swayTarget(20, 2.6)) < 0.01);
});

test('a damaged saved list is cut down to valid entries, sorted and limited', () => {
  assert.deepEqual(cleanBoard(null), []);
  assert.deepEqual(cleanBoard('x'), []);
  assert.deepEqual(cleanBoard({}), []);
  const raw = [
    { n: 'A', s: 100, f: 5, d: 1 }, null, 7, { n: 3, s: 1, f: 1, d: 1 }, { n: 'B', s: NaN, f: 1, d: 2 },
    { n: 'C', s: -5, f: 1, d: 3 }, { n: 'D', s: 300, f: 9, d: 4 }, { n: 'E'.repeat(40), s: 200.7, f: 7.2, d: 5 },
  ];
  const b = cleanBoard(raw);
  assert.deepEqual(b.map((e) => e.n), ['D', 'E'.repeat(16), 'A']);
  assert.equal(b[1].s, 200);
  assert.equal(b[1].f, 7);
  const many = Array.from({ length: 30 }, (_, i) => ({ n: 'x', s: i + 1, f: 1, d: i }));
  assert.equal(cleanBoard(many).length, BOARD_SIZE);
});

test('names are trimmed and cut', () => {
  assert.equal(cleanName('  Ada  '), 'Ada');
  assert.equal(cleanName('x'.repeat(40)).length, 16);
  assert.equal(cleanName(null), '');
  assert.equal(cleanName({}), '');
});

test('an entry is made at once, ranks by points and can be renamed (TS-07)', () => {
  let board = [];
  assert.equal(qualifies(board, 0), false);
  assert.equal(addEntry(board, 'x', 0, 3).entry, null);
  const first = addEntry(board, 'Namenlos', 120, 8, 1000);
  assert.equal(first.board.length, 1);
  board = first.board;
  const second = addEntry(board, 'Ada', 200, 12, 1000);   // same millisecond: still a distinct entry
  assert.notEqual(second.entry.d, first.entry.d);
  board = second.board;
  assert.deepEqual(board.map((e) => e.n), ['Ada', 'Namenlos']);
  board = renameEntry(board, first.entry.d, 'Bob');
  assert.deepEqual(board.map((e) => e.n), ['Ada', 'Bob']);
  assert.equal(board[1].s, 120);
});

test('a full list only takes better scores and drops the last', () => {
  let board = [];
  for (let i = 1; i <= BOARD_SIZE; i++) board = addEntry(board, 'p' + i, i * 10, i, i).board;
  assert.equal(board.length, BOARD_SIZE);
  assert.equal(qualifies(board, 10), false);
  assert.equal(addEntry(board, 'late', 10, 1).entry, null);
  const r = addEntry(board, 'new', 15, 2);
  assert.ok(r.entry);
  assert.equal(r.board.length, BOARD_SIZE);
  assert.ok(!r.board.some((e) => e.s === 10));
});

test('every sprite the client loads exists', () => {
  const src = fs.readFileSync('client/stack/stack.js', 'utf8');
  assert.ok(src.includes("'wall', 'window'"));
  for (const k of ['wall', 'window', 'arrowslit', 'banner', 'gate', 'battlement', 'tower']) for (const c of ['grey', 'sand']) assert.ok(fs.existsSync(`client/stack/sprites/${k}_${c}.png`), `${k}_${c}`);
  for (const k of ['flag1', 'flag2', 'beam', 'pulley', 'hook', 'rope', 'heart', 'heart_empty', 'cloud1', 'sky_day', 'sky_dusk', 'icon_floors', 'icon_points']) assert.ok(fs.existsSync(`client/stack/sprites/${k}.png`), k);
});

test('the page keeps the rules out of the DOM and the test hooks off the live site', () => {
  const rules = fs.readFileSync('client/stack/rules.js', 'utf8');
  assert.ok(!/\b(document|window)\.|localStorage|navigator|requestAnimationFrame/.test(rules.replace(/\/\/.*$/gm, '')));
  const src = fs.readFileSync('client/stack/stack.js', 'utf8');
  assert.match(src, /if \(testHooks\(\)\) \{\s*window\.__stack/);
  assert.ok(!src.includes('navigator.vibrate'));
});
