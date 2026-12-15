// Stall-Merge rules: radii, spawning, merging and chains, orders, basket, pitchfork, the full barn,
// the troll party, giving up, the saved round and the save check.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, reset, step, drop, aim, swapBasket, useFork, giveUp, takeEvents, snapshot, cleanRun, restore, cleanSaved, largest,
  mulberry, radii, pick, newOrder, TUNE, RADIUS, TOP, LEVELS, PX0, PX1, FLOOR, LINE, WW, STEP, SPAWN_LEVELS, PARTY_TIME, OVER_AFTER, SETTLE_AGE,
} from '../client/stall/rules.js';
import { playRound } from '../scripts/stall-sim.js';

const fresh = (seed = 1, tune = {}) => createGame({ rng: mulberry(seed), tune });
// an animal of level lv resting on the floor at x (already settled)
function put(g, lv, x, y = FLOOR - g.rad[lv], extra = {}) {
  const b = { id: g.nid++, lv, x, y, vx: 0, vy: 0, r: g.rad[lv], age: 2, overT: 0, sq: 0, pop: 1, flip: false, seed: 0, dead: false, ...extra };
  g.bodies.push(b);
  return b;
}
const run = (g, sec) => { for (let t = 0; t < sec; t += 1 / 60) step(g, 1 / 60); };
const kinds = (g) => g.events.map((e) => e.k);

test('every animal is bigger than the one before and the troll leaves room in the pen (SM-03)', () => {
  assert.equal(LEVELS, 10);
  assert.equal(RADIUS.length, LEVELS);
  assert.equal(RADIUS[0], 17.5);
  for (let i = 1; i < LEVELS; i++) assert.ok(RADIUS[i] > RADIUS[i - 1]);
  assert.deepEqual(radii(TUNE.growth), RADIUS);
  assert.deepEqual(fresh().rad, RADIUS);
  // before the fix the troll was 76 % of the pen width; now it has to leave a good third free
  assert.ok(RADIUS[TOP] * 2 / (PX1 - PX0) < 0.6, `troll ${RADIUS[TOP] * 2} of ${PX1 - PX0}`);
});

test('the first two animals are chicks, later only the five smallest come', () => {
  const g = fresh();
  assert.equal(g.cur, 0);
  assert.equal(g.next, 0);
  g.drops = 2;
  const seen = new Set();
  for (let i = 0; i < 2000; i++) seen.add(pick(g));
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3, 4]);
  assert.equal(SPAWN_LEVELS, 5);
});

test('two touching animals of a kind become one of the next level and pay its points', () => {
  const g = fresh();
  put(g, 0, 100); put(g, 0, 125);
  step(g, 0.02);
  assert.equal(g.bodies.length, 1);
  assert.equal(g.bodies[0].lv, 1);
  assert.equal(g.score, TUNE.points[1]);
  assert.equal(g.runTop, 1);
  const ev = takeEvents(g);
  assert.deepEqual(ev.map((e) => e.k), ['merge', 'top']);
  assert.equal(g.events.length, 0, 'taking the events clears them');
});

test('different animals never merge', () => {
  const g = fresh();
  put(g, 0, 100); put(g, 1, 130);
  run(g, 1);
  assert.equal(g.bodies.length, 2);
});

test('a second merge right after the first pays the chain bonus', () => {
  const g = fresh();
  put(g, 0, 60); put(g, 0, 85); put(g, 0, 250); put(g, 0, 275);
  step(g, 0.02);
  const merges = g.events.filter((e) => e.k === 'merge');
  assert.equal(merges.length, 2);
  assert.equal(merges[0].p, TUNE.points[1]);
  assert.equal(merges[1].chain, 2);
  assert.equal(merges[1].p, Math.round(TUNE.points[1] * (1 + TUNE.chainStep)));
});

test('a dropped animal does not fill an order, only a merged one does (SM-02)', () => {
  const g = fresh();
  g.order = { lv: 2, need: 1, have: 0, left: 30 };
  g.cur = 2;
  assert.ok(drop(g, 170));
  run(g, 1.2);
  assert.equal(g.order.have, 0);
  assert.equal(g.orders, 0);
  // two hens merge into a goose: now the order is filled
  put(g, 1, 60); put(g, 1, 90);
  g.order.left = 10;
  step(g, 0.02);
  assert.equal(g.orders, 1);
  const o = g.events.find((e) => e.k === 'order');
  assert.equal(o.p, TUNE.points[2] * TUNE.orderMul + 10 * TUNE.orderLeft);
  assert.equal(g.forks, 2, 'a pitchfork as reward');
  assert.notEqual(g.order.lv, 2, 'the next order asks for something else');
});

test('an order that needs two animals counts them one by one', () => {
  const g = fresh();
  g.order = { lv: 2, need: 2, have: 0, left: 30 };
  put(g, 1, 60); put(g, 1, 90);
  step(g, 0.02);
  assert.equal(g.order.have, 1);
  assert.ok(g.events.some((e) => e.k === 'orderStep'));
  assert.equal(g.orders, 0);
});

test('an order runs out after its number of drops and the farmer asks for something new', () => {
  const g = fresh();
  g.order = { lv: 3, need: 1, have: 0, left: 2 };
  drop(g, 100); g.holdIn = 0;
  assert.equal(g.order.left, 1);
  drop(g, 200);
  assert.ok(g.events.some((e) => e.k === 'orderLost'));
  assert.ok(g.order.left > 2);
});

test('new orders ask a step or two above the pen and never repeat the level', () => {
  const g = fresh();
  g.runTop = 4;
  for (let i = 0; i < 40; i++) {
    const before = g.order.lv;
    newOrder(g);
    assert.ok(g.order.lv >= 3 && g.order.lv <= 5, `level ${g.order.lv}`);
    assert.notEqual(g.order.lv, before);
    assert.equal(g.order.need, g.order.lv <= 3 ? 2 : 1);
  }
});

test('the hook stays inside the pen and a drop waits for the last one', () => {
  const g = fresh();
  aim(g, -100);
  assert.equal(g.hookX, PX0 + g.rad[g.cur] + 1);
  aim(g, 9999);
  assert.equal(g.hookX, PX1 - g.rad[g.cur] - 1);
  assert.ok(drop(g, 170));
  assert.equal(g.drops, 1);
  assert.equal(drop(g, 170), false, 'the hook is still busy');
  run(g, 0.5);
  assert.ok(drop(g, 170));
  assert.equal(g.drops, 2);
});

test('the basket parks one animal and swaps once per drop', () => {
  const g = fresh(5);
  g.cur = 1; g.next = 3;
  assert.ok(swapBasket(g));
  assert.equal(g.basket, 1);
  assert.equal(g.cur, 3);
  assert.equal(swapBasket(g), false, 'one swap per drop');
  g.holdIn = 0; drop(g, 100); g.holdIn = 0;
  assert.equal(g.swapped, false);
  const parked = g.basket, held = g.cur;
  assert.ok(swapBasket(g));
  assert.equal(g.basket, held);
  assert.equal(g.cur, parked);
});

test('the pitchfork takes the smallest animal under the point and is used up', () => {
  const g = fresh();
  put(g, 3, 150, 300); const small = put(g, 1, 150, 300);
  assert.equal(useFork(g, 500, 100), false, 'nothing there');
  assert.equal(g.forks, 1);
  assert.ok(useFork(g, 150, 300));
  assert.equal(g.forks, 0);
  assert.ok(!g.bodies.includes(small));
  assert.equal(g.bodies.length, 1);
  assert.equal(useFork(g, 150, 300), false, 'no pitchfork left');
});

test('an animal that stays above the rope for 1.5 seconds fills the barn', () => {
  const g = fresh();
  const b = put(g, 0, 170, LINE, { age: SETTLE_AGE + 1 });
  b.overT = OVER_AFTER - 0.05;
  step(g, 0.1);
  assert.equal(g.over, true);
  const e = g.events.find((x) => x.k === 'over');
  assert.deepEqual(e, { k: 'over', gaveUp: false });
  assert.equal(g.gaveUp, false);
});

test('the rope blinks before the end and a young animal never counts', () => {
  const g = fresh();
  const b = put(g, 0, 170, LINE, { age: SETTLE_AGE + 1 });
  b.overT = 0.2;
  step(g, 0.1);
  assert.ok(g.warnT > 0.25);
  assert.ok(kinds(g).includes('warn'));
  const h = fresh();
  put(h, 0, 170, LINE, { age: 0.3 });
  step(h, 0.1);
  assert.equal(h.warnT, 0);
});

test('giving up ends the round with its own mark and the barn stands still (SM-05)', () => {
  const g = fresh();
  put(g, 2, 100);
  giveUp(g);
  assert.equal(g.over, true);
  assert.equal(g.gaveUp, true);
  assert.deepEqual(g.events.at(-1), { k: 'over', gaveUp: true });
  assert.equal(drop(g, 100), false);
  assert.equal(snapshot(g), null, 'nothing to save after the end');
  const y = g.bodies[0].y;
  step(g, 1);
  assert.equal(g.bodies[0].y, y);
  giveUp(g);
  assert.equal(g.events.filter((e) => e.k === 'over').length, 1);
});

test('two furious geese make a troll: a barn party starts, the troll is carried off (SM-03)', () => {
  const g = fresh();
  put(g, 8, 90); put(g, 8, 90 + g.rad[8] * 1.9);
  step(g, 0.02);
  assert.equal(g.bodies.length, 1);
  assert.equal(g.bodies[0].lv, TOP);
  assert.equal(g.trolls, 1);
  assert.equal(g.fests, 1);
  assert.equal(g.runTop, TOP);
  const fest = g.events.find((e) => e.k === 'fest');
  assert.equal(fest.p, TUNE.fest);
  assert.equal(g.score, TUNE.points[TOP] + TUNE.fest);
  run(g, PARTY_TIME + 0.3);
  assert.equal(g.bodies.length, 0, 'the pen is free again');
  assert.ok(g.events.some((e) => e.k === 'leave'));
  assert.equal(g.over, false);
});

test('two trolls that meet start another party', () => {
  const g = fresh();
  put(g, TOP, 100); put(g, TOP, 100 + g.rad[TOP] * 1.9);
  step(g, 0.02);
  assert.equal(g.bodies.length, 0);
  assert.equal(g.fests, 1);
  assert.equal(g.score, TUNE.fest);
});

test('the biggest animal counts one that was only dropped', () => {
  const g = fresh();
  assert.equal(largest(g), 0);
  put(g, 4, 100);
  assert.equal(largest(g), 4);
  g.runTop = 6;
  assert.equal(largest(g), 6);
});

test('a new round clears the barn and keeps the tuning', () => {
  const g = fresh(3, { growth: 1.2 });
  put(g, 2, 100); g.score = 99; g.over = true;
  reset(g);
  assert.equal(g.bodies.length, 0);
  assert.equal(g.score, 0);
  assert.equal(g.over, false);
  assert.equal(g.forks, 1);
  assert.equal(g.rad[1], radii(1.2)[1]);
});

test('the pile stays inside the pen: bots play whole rounds without losing an animal', () => {
  for (const [seed, bot] of [[1, 'random'], [2, 'random'], [3, 'aimed']]) {
    const g = createGame({ rng: mulberry(seed) });
    for (let i = 0; i < 70 && !g.over; i++) {
      aim(g, PX0 + 20 + ((i * 53) % 250));
      drop(g);
      run(g, 0.5);
      for (const b of g.bodies) {
        assert.ok(b.x >= PX0 && b.x <= PX1 && b.y <= FLOOR && Number.isFinite(b.x + b.y), `${bot} ${seed}: animal at ${b.x},${b.y}`);
      }
    }
  }
});

test('a bot round is repeatable and ends', () => {
  const a = playRound(7, 'random'), b = playRound(7, 'random');
  assert.deepEqual(a, b);
  assert.ok(a.score > 0 && a.drops > 10 && a.drops < 600);
  const c = playRound(8, 'aimed');
  assert.ok(c.drops > 10 && c.top >= 3);
});

test('a running round is saved, checked and put back as it was (SM-09)', () => {
  const g = fresh(4);
  for (let i = 0; i < 12; i++) { aim(g, 40 + i * 20); drop(g); run(g, 0.6); }
  g.swapped = true;
  const snap = snapshot(g);
  const raw = JSON.parse(JSON.stringify(snap));
  const clean = cleanRun(raw);
  assert.ok(clean, 'a good snapshot passes the check');
  const h = fresh(99);
  restore(h, clean);
  assert.equal(h.score, g.score);
  assert.equal(h.drops, g.drops);
  assert.equal(h.runTop, g.runTop);
  assert.equal(h.bodies.length, g.bodies.length);
  assert.deepEqual(h.bodies.map((b) => [b.lv, Math.round(b.x), Math.round(b.y)]), g.bodies.map((b) => [b.lv, Math.round(b.x), Math.round(b.y)]));
  assert.deepEqual(h.order, g.order);
  assert.equal(h.cur, g.cur); assert.equal(h.next, g.next); assert.equal(h.basket, g.basket); assert.equal(h.forks, g.forks);
  assert.equal(h.over, false);
  run(h, 1); // and it plays on
  assert.equal(h.bodies.every((b) => b.y <= FLOOR), true);
});

test('a damaged saved round is refused (rule 11)', () => {
  const g = fresh(4);
  put(g, 2, 100);
  const ok = () => JSON.parse(JSON.stringify(snapshot(g)));
  assert.ok(cleanRun(ok()));
  const bad = [
    null, 5, 'x', [], {}, { ...ok(), bodies: 'many' }, { ...ok(), bodies: new Array(200).fill({}) },
    { ...ok(), score: -1 }, { ...ok(), score: 1.5 }, { ...ok(), score: NaN }, { ...ok(), score: '10' },
    { ...ok(), cur: 7 }, { ...ok(), next: -2 }, { ...ok(), basket: 9 }, { ...ok(), forks: 4 }, { ...ok(), runTop: 10 },
    { ...ok(), swapped: 'yes' }, { ...ok(), order: null }, { ...ok(), order: { lv: 3, need: 1, have: 1, left: 5 } }, { ...ok(), order: { lv: 3, need: 1, have: 0, left: 0 } },
  ];
  for (const b of bad) assert.equal(cleanRun(b), null, JSON.stringify(b)?.slice(0, 80));
  const body = (x) => ({ ...ok(), bodies: [{ lv: 1, x: 100, y: 300, vx: 0, vy: 0, age: 1, ...x }] });
  for (const x of [{ lv: 10 }, { lv: -1 }, { lv: 0.5 }, { x: 5 }, { x: 999 }, { y: 9999 }, { y: NaN }, { vx: 1e9 }, { age: -1 }, { x: 'a' }]) assert.equal(cleanRun(body(x)), null, JSON.stringify(x));
});

test('the saved record is checked too', () => {
  assert.deepEqual(cleanSaved(null), { best: 0, top: 0, intro: false, run: null });
  assert.deepEqual(cleanSaved('x'), { best: 0, top: 0, intro: false, run: null });
  assert.deepEqual(cleanSaved([1]), { best: 0, top: 0, intro: false, run: null });
  const s = cleanSaved({ best: 1234, top: 7, intro: true, run: 'broken' });
  assert.deepEqual(s, { best: 1234, top: 7, intro: true, run: null });
  assert.equal(cleanSaved({ best: -5, top: 99, intro: 1 }).best, 0);
  assert.equal(cleanSaved({ best: -5, top: 99, intro: 1 }).top, 0);
  assert.equal(cleanSaved({ best: 'x' }).best, 0);
  assert.equal(cleanSaved({ best: 1.5 }).best, 0);
  const g = fresh(2); put(g, 1, 80);
  assert.ok(cleanSaved({ best: 5, top: 1, intro: true, run: JSON.parse(JSON.stringify(snapshot(g))) }).run);
});

test('fixed steps: the physics step is a 240th of a second', () => {
  assert.equal(STEP, 1 / 240);
  assert.equal(WW, 340);
});
