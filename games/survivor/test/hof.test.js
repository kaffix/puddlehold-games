import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as L from '../client/hof/logic.js';

const empty = (seed = 1) => {
  const s = L.newGame(seed, 0);
  s.board.fill(null);
  return s;
};

test('hof: a new game has two producers, an open middle and orders it can fill', () => {
  const s = L.newGame(5, 0);
  assert.equal(s.board.filter((c) => c?.t === 'gen').length, 2);
  assert.ok(s.board.filter((c) => c === null).length >= 25);
  assert.equal(s.orders.length, L.ORDER_SLOTS);
  for (const o of s.orders) for (const it of o.items) assert.ok(L.unlocked(s).includes(it.c));
  assert.deepEqual(L.unlocked(s), ['egg', 'grain']);
});

test('hof: producing costs strength and lands next to the producer', () => {
  const s = empty();
  const g = L.idx(3, 4);
  s.board[g] = { t: 'gen', c: 'egg' };
  const r = L.produce(s, g, 0);
  assert.equal(s.power, L.POWER_MAX - 1);
  const [x, y] = L.xy(r.to);
  assert.ok(Math.max(Math.abs(x - 3), Math.abs(y - 4)) === 1);
  assert.equal(s.board[r.to].c, 'egg');
  s.power = 0;
  assert.equal(L.produce(s, g, 0).err, 'power');
  s.power = 5;
  for (let i = 0; i < L.CELLS; i++) if (!s.board[i]) s.board[i] = { t: 'bush' };
  assert.equal(L.produce(s, g, 0).err, 'full');
  assert.equal(s.power, 5, 'a full board costs nothing');
});

test('hof: strength refills over time up to the cap, also while away', () => {
  const s = empty();
  s.power = 0; s.powerT = 0;
  L.regen(s, L.REGEN_MS * 2.5);
  assert.equal(s.power, 2);
  assert.equal(L.nextPowerIn(s, L.REGEN_MS * 2.5), L.REGEN_MS / 2);
  L.regen(s, L.REGEN_MS * 1000);
  assert.equal(s.power, L.POWER_MAX);
});

test('hof: two alike merge, the rest moves or swaps, brambles next to a merge go away', () => {
  const s = empty();
  const a = L.idx(1, 1), b = L.idx(2, 1), bush = L.idx(2, 0);
  s.board[a] = { t: 'item', c: 'egg', lv: 2 };
  s.board[b] = { t: 'item', c: 'egg', lv: 2 };
  s.board[bush] = { t: 'bush' };
  const r = L.move(s, a, b);
  assert.equal(r.kind, 'merge');
  assert.deepEqual(s.board[b], { t: 'item', c: 'egg', lv: 3 });
  assert.equal(s.board[a], null);
  assert.deepEqual(r.cleared, [bush]);
  assert.notEqual(s.board[bush]?.t, 'bush');
  // different items swap, an empty cell takes the item, brambles block
  s.board[a] = { t: 'item', c: 'grain', lv: 3 };
  assert.equal(L.move(s, a, b).kind, 'swap');
  assert.equal(s.board[a].c, 'egg');
  assert.equal(L.move(s, a, L.idx(5, 5)).kind, 'move');
  s.board[L.idx(6, 6)] = { t: 'bush' };
  assert.equal(L.move(s, b, L.idx(6, 6)).kind, 'none');
  // the top level does not merge any further
  s.board[0] = { t: 'item', c: 'wood', lv: L.MAXLV };
  s.board[1] = { t: 'item', c: 'wood', lv: L.MAXLV };
  assert.equal(L.move(s, 0, 1).kind, 'swap');
});

test('hof: orders are delivered from the board and pay coins and stars', () => {
  const s = empty();
  s.orders = [{ id: 1, who: 'karl', items: [{ c: 'egg', lv: 3 }, { c: 'grain', lv: 2 }], coins: 8, stars: 1 }];
  s.board[4] = { t: 'item', c: 'egg', lv: 3 };
  assert.deepEqual(L.orderHave(s, s.orders[0]), [true, false]);
  assert.equal(L.deliver(s, 0).err, 'missing');
  s.board[9] = { t: 'item', c: 'grain', lv: 2 };
  const c0 = s.coins;
  const r = L.deliver(s, 0);
  assert.deepEqual(r.cells, [4, 9]);
  assert.equal(s.coins, c0 + 8);
  assert.equal(s.stars, 1);
  assert.equal(s.board[4], null);
  assert.notEqual(s.orders[0].id, 1, 'a new order takes the slot');
});

test('hof: two wanted items of the same kind need two cells', () => {
  const s = empty();
  const o = { id: 1, who: 'karl', items: [{ c: 'egg', lv: 1 }, { c: 'egg', lv: 1 }], coins: 4, stars: 1 };
  s.board[0] = { t: 'item', c: 'egg', lv: 1 };
  assert.equal(L.orderCells(s, o), null);
  s.board[1] = { t: 'item', c: 'egg', lv: 1 };
  assert.deepEqual(L.orderCells(s, o), [0, 1]);
});

test('hof: building costs stars and brings new producers', () => {
  const s = L.newGame(9, 0);
  assert.equal(L.build(s).err, 'stars');
  let gens = 0;
  for (const t of L.TASKS) {
    s.stars += t.cost;
    const r = L.build(s);
    assert.ok(!r.err, t.key);
    if (t.chain) { gens++; assert.equal(s.board[r.gen]?.t, 'gen'); assert.ok(L.unlocked(s).includes(t.chain)); }
  }
  assert.equal(gens, 2);
  assert.equal(s.done, L.TASKS.length);
  assert.equal(L.build(s).err, 'done');
  assert.deepEqual(L.unlocked(s), L.CHAINS);
  assert.equal(L.TASKS.length % L.CHAPTER_SIZE, 0);
});

test('hof: order levels grow with the farm and stay in range', () => {
  assert.deepEqual(L.orderRange(0), [1, 3]);
  assert.equal(L.orderRange(L.TASKS.length)[1], L.MAXLV);
  const s = L.newGame(3, 0);
  for (let d = 0; d <= L.TASKS.length; d++) {
    s.done = d;
    for (let k = 0; k < 40; k++) {
      const o = L.makeOrder(s);
      assert.ok(o.items.length >= 1 && o.items.length <= 2);
      for (const it of o.items) {
        assert.ok(it.lv >= 1 && it.lv <= L.MAXLV);
        assert.ok(L.unlocked(s).includes(it.c));
      }
      assert.ok(o.stars >= 1 && o.stars <= 3);
    }
  }
});

test('hof: saves restore and broken saves start fresh', () => {
  const s = L.newGame(4, 0);
  const back = L.restore(JSON.stringify(s));
  assert.deepEqual(back, s);
  assert.equal(L.restore('{"v":2}'), null);
  assert.equal(L.restore('nope'), null);
});

test('hof: every sprite the game names exists', () => {
  const own = JSON.parse(fs.readFileSync('client/hof/sprites/sprites.json', 'utf8'));
  for (const c of L.CHAINS) {
    assert.ok(own[`gen_${c}`], c);
    for (let l = 1; l <= L.MAXLV; l++) assert.ok(own[`${c}_${l}`], `${c}_${l}`);
  }
  const hd = JSON.parse(fs.readFileSync('client/assets/herpderp/manifest.json', 'utf8'));
  for (const t of L.TASKS) for (const k of [t.sprite, ...(t.anim || []), ...(t.alt || [])]) assert.ok(hd[k], k);
  for (const who of L.CUSTOMERS) assert.ok(hd[`portrait_${who}`], who);
});

test('hof: a new chain is not built without room for its producer', () => {
  const s = L.newGame(12, 0);
  // up to the house, which brings the wood chain
  while (!L.TASKS[s.done].chain) { s.stars += L.TASKS[s.done].cost; assert.ok(!L.build(s).err); }
  // a field full of items, no bramble left
  for (let i = 0; i < L.CELLS; i++) if (s.board[i]?.t !== 'gen') s.board[i] = { t: 'item', c: 'egg', lv: 1 + (i % 5) };
  s.stars = 99;
  const done = s.done;
  assert.equal(L.build(s).err, 'full');
  assert.equal(s.stars, 99, 'nothing spent');
  assert.equal(s.done, done);
  assert.ok(!L.unlocked(s).includes('wood'));
  // one cell freed: the build goes through and the producer stands on it
  s.board[L.idx(3, 4)] = null;
  const r = L.build(s);
  assert.ok(!r.err);
  assert.deepEqual(s.board[r.gen], { t: 'gen', c: 'wood' });
});

test('hof: saves with a chain but no producer get the producer back', () => {
  const s = L.newGame(13, 0);
  for (let i = 0; i < L.CELLS; i++) if (s.board[i]?.t !== 'gen') s.board[i] = { t: 'item', c: 'grain', lv: 1 + (i % 5) };
  // the old bug: the house was built on a full field
  s.done = L.TASKS.findIndex((t) => t.key === 'house') + 1;
  const full = L.restore(JSON.stringify(s));
  assert.ok(!full.board.some((b) => b?.t === 'gen' && b.c === 'wood'), 'no room yet');
  // a sale frees a cell: the client calls placeMissingGens after every action
  L.sell(full, 0);
  assert.deepEqual(L.placeMissingGens(full), [0]);
  assert.deepEqual(full.board[0], { t: 'gen', c: 'wood' });
  assert.deepEqual(L.placeMissingGens(full), [], 'placed once');
  // with room on load it is put down at once
  s.board[L.idx(3, 4)] = null;
  const back = L.restore(JSON.stringify(s));
  assert.deepEqual(back.board[L.idx(3, 4)], { t: 'gen', c: 'wood' });
});

test('hof: the apple chain arrives with the apple tree task, not with the garden house', () => {
  const garden = L.TASKS.findIndex((t) => t.key === 'garden'), tree = L.TASKS.findIndex((t) => t.key === 'tree');
  assert.equal(L.TASKS[garden].chain, undefined);
  assert.equal(L.TASKS[tree].chain, 'apple');
  const s = L.newGame(21, 0);
  while (s.done <= garden) { s.stars += L.TASKS[s.done].cost; assert.ok(!L.build(s).err); }
  assert.ok(!L.unlocked(s).includes('apple'));
  s.stars += 99;
  const r = L.build(s);
  assert.deepEqual(s.board[r.gen], { t: 'gen', c: 'apple' });
  assert.ok(L.unlocked(s).includes('apple'));
});

test('hof: an old save with the apple tree already standing keeps one tree and its chain', () => {
  const s = L.newGame(22, 0);
  s.done = L.TASKS.findIndex((t) => t.key === 'tree'); // garden built, tree not yet
  s.board[L.idx(3, 4)] = { t: 'gen', c: 'apple' };
  s.orders[0] = { id: 90, who: 'karl', items: [{ c: 'apple', lv: 2 }], coins: 4, stars: 1 };
  const back = L.restore(JSON.stringify(s));
  assert.ok(L.unlocked(back).includes('apple'));
  assert.equal(back.orders[0].id, 90, 'the apple order stays while the tree stands');
  back.stars = 99;
  assert.equal(L.build(back).gen, -1, 'no second tree');
  assert.equal(back.board.filter((b) => b?.t === 'gen' && b.c === 'apple').length, 1);
  // an apple order without a tree is asked again
  const s2 = L.newGame(23, 0);
  s2.orders[1] = { id: 91, who: 'barde', items: [{ c: 'apple', lv: 2 }], coins: 4, stars: 1 };
  const b2 = L.restore(JSON.stringify(s2));
  assert.ok(b2.orders.every((o) => o.items.every((it) => L.unlocked(b2).includes(it.c))));
});

test('hof: a clock set back does not freeze the strength refill', () => {
  const s = L.newGame(3, 1000);
  s.power = 5; s.powerT = 1000 + 3_600_000;
  assert.equal(L.regen(s, 1000), 0);
  assert.equal(s.powerT, 1000);
  assert.equal(L.regen(s, 1000 + 3 * L.REGEN_MS), 3);
  assert.equal(L.nextPowerIn(s, 1000 + 3 * L.REGEN_MS) <= L.REGEN_MS, true);
});

test('hof: no level-1 orders, and late orders pay better than before', () => {
  const s = L.newGame(8, 0);
  const perTap = (done) => {
    s.done = done;
    let stars = 0, taps = 0;
    for (let k = 0; k < 1500; k++) {
      s.orders = [];
      const o = L.makeOrder(s);
      for (const it of o.items) assert.ok(it.lv >= L.MIN_ORDER_LV, 'no one-tap orders');
      stars += o.stars;
      taps += o.items.reduce((a, it) => a + L.itemValue(it.lv), 0);
    }
    return stars / taps;
  };
  // strength is spent per tap; the pay per tap may fall with the level, but by less than 2.6x (was 3.1x)
  assert.ok(perTap(0) / perTap(L.TASKS.length) < 2.6);
  // a big order also pays a coin bonus
  assert.ok(L.orderPay(32).coins > 32 + 2);
  assert.ok(L.orderPay(2).stars === 1 && L.orderPay(32).stars === 3);
});

test('hof: saves are checked field by field, broken ones are dropped', () => {
  const ok = L.newGame(4, 0);
  const broken = (f) => { const c = JSON.parse(JSON.stringify(ok)); f(c); return L.restore(JSON.stringify(c)); };
  assert.ok(L.restore(JSON.stringify(ok)));
  assert.equal(broken((c) => { c.coins = null; }), null);
  assert.equal(broken((c) => { c.coins = -5; }), null);
  assert.equal(broken((c) => { c.done = L.TASKS.length + 1; }), null);
  assert.equal(broken((c) => { c.power = '40'; }), null);
  assert.equal(broken((c) => { c.powerT = 'x'; }), null);
  assert.equal(broken((c) => { c.board[3] = { t: 'item', c: 'bogus', lv: 1 }; }), null);
  assert.equal(broken((c) => { c.board[3] = { t: 'item', c: 'egg', lv: L.MAXLV + 1 }; }), null);
  assert.equal(broken((c) => { c.board[3] = 'x'; }), null);
  assert.equal(broken((c) => { c.orders = []; }), null);
  assert.equal(broken((c) => { c.orders[0].items = 'x'; }), null);
  assert.equal(broken((c) => { c.orders[0].who = 'nobody'; }), null);
  assert.equal(broken((c) => { delete c.stats; }), null);
  assert.equal(L.restore('[1,2]'), null);
  assert.equal(L.restore('null'), null);
  // unknown extra fields are not carried over
  assert.equal(broken((c) => { c.evil = 1; }).evil, undefined);
});
