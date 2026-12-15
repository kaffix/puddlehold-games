import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEMS, ITEM_IDS, TEXT, shapeCells, shapeSize, statsOf } from '../client/rumpel/items.js';
import * as S from '../client/rumpel/sim.js';

test('rumpel: every item has text in both languages and a valid shape', () => {
  for (const id of ITEM_IDS) {
    assert.ok(TEXT.de[id] && TEXT.en[id], id);
    for (let r = 0; r < 4; r++) {
      const cells = shapeCells(id, r);
      assert.equal(cells.length, ITEMS[id].shape.length);
      assert.ok(cells.every(([x, y]) => x >= 0 && y >= 0));
    }
  }
  assert.deepEqual(shapeSize('hammer', 1), { w: 1, h: 2 });
  assert.deepEqual(shapeCells('spiess', 1).sort(), [[0, 0], [1, 1]]);
});

test('rumpel: placement respects bounds and other items', () => {
  const bag = { w: 4, h: 3, items: [{ id: 'deckel', lvl: 1, x: 0, y: 0, rot: 0, uid: 1 }] };
  assert.equal(S.fits(bag, 'stein', 1, 1, 0), false);
  assert.equal(S.fits(bag, 'stein', 2, 0, 0), true);
  assert.equal(S.fits(bag, 'hammer', 3, 0, 0), false);
  assert.equal(S.fits(bag, 'hammer', 3, 0, 1), true);
  assert.equal(S.fits(bag, 'deckel', 0, 1, 0, 1), true, 'moving an item ignores itself');
});

test('rumpel: neighbours buff weapons and speed', () => {
  const lone = { w: 4, h: 3, items: [{ id: 'stein', lvl: 1, x: 0, y: 0, rot: 0, uid: 1 }] };
  const buffed = { w: 4, h: 3, items: [...lone.items, { id: 'hufeisen', lvl: 1, x: 1, y: 0, rot: 0, uid: 2 }, { id: 'kerze', lvl: 1, x: 0, y: 1, rot: 0, uid: 3 }] };
  const a = S.buildFighter(lone).items[0];
  const b = S.buildFighter(buffed).items[0];
  assert.equal(b.dmg, a.dmg + statsOf('hufeisen').adjDmg);
  assert.ok(b.cd < a.cd);
});

test('rumpel: a battle is deterministic and always ends', () => {
  for (let s = 0; s < 30; s++) {
    const A = S.botBag(5, 100 + s), B = S.botBag(5, 900 + s);
    const x = S.createBattle(A, B, s, ['a', 'b'], 5);
    const y = S.createBattle(A, B, s, ['a', 'b'], 5);
    const ex = x.run(), ey = y.run();
    assert.deepEqual(ex, ey);
    assert.ok(x.done && x.t <= 60);
    assert.equal(ex[ex.length - 1].type, 'end');
  }
  const empty = { w: 4, h: 3, items: [] };
  const b = S.createBattle(empty, empty, 1);
  b.run();
  assert.ok(b.done, 'two empty backpacks end by exhaustion');
});

test('rumpel: bots build valid backpacks that grow with the rounds', () => {
  for (const style of S.STYLE_NAMES) {
    let prev = 0;
    for (const r of [1, 4, 8]) {
      const bag = S.botBag(r, 42, style);
      for (const it of bag.items) assert.ok(S.fits(bag, it.id, it.x, it.y, it.rot, it.uid), `${style} r${r} ${it.id}`);
      const worth = bag.items.reduce((sum, it) => sum + ITEMS[it.id].cost * it.lvl, 0);
      assert.ok(worth >= prev);
      prev = worth;
    }
  }
});

test('rumpel: ghost codes round-trip and reject junk', () => {
  const g = { name: 'Gundula', hero: 'monk', round: 6, bag: S.botBag(6, 7) };
  const back = S.decodeGhost(S.encodeGhost(g));
  assert.equal(back.name, 'Gundula');
  assert.equal(back.round, 6);
  assert.deepEqual(back.bag.items.map((i) => [i.id, i.lvl, i.x, i.y, i.rot]), g.bag.items.map((i) => [i.id, i.lvl, i.x, i.y, i.rot]));
  assert.equal(S.decodeGhost('RR1.kaputt'), null);
  assert.equal(S.decodeGhost(''), null);
});

test('rumpel: shop only offers rare items later', () => {
  const r = S.rng(5);
  const early = new Set(Array.from({ length: 60 }, () => S.rollShop(1, r)).flat());
  assert.ok([...early].every((id) => ITEMS[id].tier < 3));
  const late = new Set(Array.from({ length: 60 }, () => S.rollShop(9, r)).flat());
  assert.ok([...late].some((id) => ITEMS[id].tier === 3));
});

test('rumpel: a ghost code with an unknown figure or broken numbers is refused (RR-02)', () => {
  const good = { name: 'Gundula', hero: 'monk', round: 3, bag: S.botBag(3, 9) };
  assert.ok(S.decodeGhost(S.encodeGhost(good)));
  assert.equal(S.decodeGhost(S.encodeGhost({ ...good, hero: 'drache' })), null);
  assert.equal(S.decodeGhost(S.encodeGhost({ ...good, round: 0 })), null);
  assert.equal(S.decodeGhost(S.encodeGhost({ ...good, round: 999 })), null);
  const overlap = { ...good, bag: { w: 4, h: 3, items: [{ id: 'stein', lvl: 1, x: 0, y: 0, rot: 0 }, { id: 'stein', lvl: 1, x: 0, y: 0, rot: 0 }] } };
  assert.equal(S.decodeGhost(S.encodeGhost(overlap)), null);
  // markup in a name is stripped
  assert.equal(S.decodeGhost(S.encodeGhost({ ...good, name: '<b>Hinz</b>' })).name, 'bHinz/b');
});

test('rumpel: saved ghosts keep only valid entries and cap friends and own builds apart', () => {
  const bag = S.botBag(2, 5);
  const mk = (runId, hero = 'monk', round = 2) => ({ name: 'x', hero, round, runId, bag });
  const list = [mk('import-1'), mk('r1'), mk('r2', 'drache'), mk('r3', 'monk', 0), { junk: true }, null];
  const out = S.cleanGhosts(list);
  assert.deepEqual(out.map((g) => g.runId).sort(), ['import-1', 'r1']);
  assert.deepEqual(S.cleanGhosts('nope'), []);
  const many = Array.from({ length: 120 }, (_, i) => mk('r' + i));
  assert.equal(S.cleanGhosts(many).length, 80);
});

function freshRun() {
  const bag = { ...S.bagSize(2), items: [{ id: 'stein', lvl: 1, x: 0, y: 0, rot: 0, uid: 1 }] };
  const foe = { name: 'Hinz', hero: 'monk', bag: S.botBag(2, 3), ghost: false };
  return { id: 'abc', seed: 123, round: 2, lives: 3, wins: 1, gold: 5, rerolls: 0, uid: 2, bag, bench: [], shop: ['stein', null, 'bart', 'socke', 'deckel'], foe, phase: 'shop' };
}

test('rumpel: a stored run is checked field by field (RR-13)', () => {
  const run = freshRun();
  const ok = S.cleanRun(JSON.parse(JSON.stringify(run)));
  assert.ok(ok);
  assert.equal(ok.round, 2);
  assert.equal(ok.bag.items[0].uid, 1);
  for (const [k, v] of [['round', undefined], ['lives', 9], ['wins', -1], ['gold', 'x'], ['phase', 'nope'], ['shop', []], ['bench', null], ['foe', null], ['seed', NaN], ['uid', 0]]) {
    const broken = JSON.parse(JSON.stringify(run));
    broken[k] = v;
    assert.equal(S.cleanRun(broken), null, k);
  }
  const wrongSize = JSON.parse(JSON.stringify(run));
  wrongSize.bag.w = 6;
  assert.equal(S.cleanRun(wrongSize), null, 'bag size must match the round');
  const dupUid = JSON.parse(JSON.stringify(run));
  dupUid.bench = [{ id: 'bart', lvl: 1, rot: 0, uid: 1 }];
  assert.equal(S.cleanRun(dupUid), null, 'uids are unique');
  const badFoe = JSON.parse(JSON.stringify(run));
  badFoe.foe.hero = 'drache';
  assert.equal(S.cleanRun(badFoe), null);
  assert.equal(S.cleanRun(null), null);
  assert.equal(S.cleanRun('{}'), null);
});

test('rumpel: both sides strike in the same tick, so a mirrored fight has no first-strike winner (RR-05)', () => {
  // no dodge and no stun in these builds: the two sides are equal in every way
  for (let r = 1; r <= 8; r++) {
    const bag = S.botBag(r, 40 + r, 'hau');
    const b = S.createBattle(bag, JSON.parse(JSON.stringify(bag)), r, ['a', 'b'], r);
    b.run();
    assert.equal(b.winner, -1, `round ${r}`);
  }
});

test('rumpel: every level of an item is stronger than the one before (poison 1 stayed 2 at level 3)', () => {
  for (const id of ITEM_IDS) {
    for (const k of ['dmg', 'block', 'heal', 'poison', 'maxHp']) {
      if (!ITEMS[id][k]) continue;
      assert.ok(statsOf(id, 2)[k] > statsOf(id, 1)[k], `${id} ${k} 1 to 2`);
      assert.ok(statsOf(id, 3)[k] > statsOf(id, 2)[k], `${id} ${k} 2 to 3`);
    }
  }
});
