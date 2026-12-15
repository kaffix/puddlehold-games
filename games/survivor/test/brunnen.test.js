import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  createGame, createWorld, startShift, act, tick, endShift, buy, canBuy, upgradeCost, stat, kindAt, findAt,
  serialize, deserialize, T, COLS, ROWS, GOAL, START_X, LAYERS, FINDS, UPGRADE_LIST, MAX_LEVEL, LOOSE_TIME, layerOf,
  nextWell, goalOf, wellReward, settleOpenShift,
} from '../client/brunnen/rules.js';
import { playWell, playCampaign } from '../scripts/brunnen-sim.js';

// clear a straight soft column below the start so tests do not depend on rock placement
function softColumn(g, x = START_X) {
  for (let y = 2; y < GOAL; y++) {
    const i = y * COLS + x;
    g.world.kind[i] = T.SOIL; g.world.find[i] = '';
    g.world.hp[i] = LAYERS[layerOf(y)].hp;
  }
}

test('the world comes from the seed and is walled in', () => {
  const a = createWorld(42), b = createWorld(42), c = createWorld(43);
  assert.deepEqual(a.kind, b.kind);
  assert.deepEqual(a.find, b.find);
  assert.notDeepEqual(a.kind, c.kind);
  assert.equal(a.kind.length, COLS * ROWS);
  for (let y = 1; y < ROWS; y++) {
    assert.equal(a.kind[y * COLS], T.BED);
    assert.equal(a.kind[y * COLS + COLS - 1], T.BED);
  }
  for (let x = 1; x < COLS - 1; x++) assert.equal(a.kind[GOAL * COLS + x], T.WATER);
  assert.equal(a.kind[COLS + START_X], T.AIR, 'the first metre under the well is open');
});

test('every find, upgrade and layer has its sprite', () => {
  const have = new Set(fs.readdirSync('client/brunnen/sprites').map((f) => f.replace('.png', '')));
  for (const l of LAYERS) for (const k of ['0', '1', '2', 'back']) assert.ok(have.has(`${l.key}_${k}`), `${l.key}_${k}`);
  for (const k of UPGRADE_LIST) assert.ok(have.has(`up_${k}`), `up_${k}`);
  for (const k of ['kupfer', 'silber', 'gold', 'glut']) assert.ok(have.has(`ore_${k}`));
  const herp = new Set(fs.readdirSync('client/assets/herpderp').map((f) => f.replace('.png', '')));
  const relics = ['ente', 'hufeisen', 'kerze', 'kochtopf', 'gral'];
  for (const k of Object.keys(FINDS)) {
    if (['kupfer', 'silber', 'gold', 'glutstein'].includes(k)) continue;
    if (relics.includes(k)) { assert.ok(have.has(`find_${k}`), k); continue; }
    const key = k === 'beutel' ? 'coins2' : k === 'hammer' ? 'drop_hammer' : k === 'truhe' ? 'chest' : k;
    assert.ok(herp.has(key), key);
  }
});

test('digging costs Puste, breaks the tile and moves into it', () => {
  const g = createGame(5);
  softColumn(g);
  startShift(g);
  assert.equal(g.y, 1);
  const p0 = g.puste;
  let ev;
  do ev = act(g, 0, 1); while (ev.type === 'hit');
  assert.equal(ev.type, 'break');
  assert.equal(g.y, 2);
  assert.equal(kindAt(g, START_X, 2), T.AIR);
  assert.equal(p0 - g.puste, LAYERS[0].hp, 'one Puste per hit at tool level 0');
  assert.equal(g.deepest, 2);
});

test('climbing costs half a Puste, the bedrock and the sky stop the digger', () => {
  const g = createGame(5);
  softColumn(g);
  startShift(g);
  while (g.y < 3) act(g, 0, 1);
  const p = g.puste;
  assert.equal(act(g, 0, -1).type, 'climb');
  assert.equal(g.puste, p - 0.5);
  act(g, 0, -1);
  assert.equal(g.y, 1);
  assert.equal(act(g, 0, -1).type, 'blocked');
  g.x = 1;
  assert.equal(act(g, -1, 0).type, 'blocked');
});

test('hard rock needs the right pickaxe', () => {
  const g = createGame(5);
  startShift(g);
  const y = LAYERS[1].from;
  g.world.kind[y * COLS + 3] = T.ROCK;
  g.x = 3; g.y = y - 1;
  const ev = act(g, 0, 1);
  assert.equal(ev.type, 'hard');
  assert.equal(ev.need, LAYERS[1].rock);
  g.up.tool = LAYERS[1].rock;
  assert.equal(act(g, 0, 1).type, 'hit');
});

test('finds go into the basket until it is full', () => {
  const g = createGame(5);
  softColumn(g);
  startShift(g);
  g.up.tool = MAX_LEVEL;
  for (let y = 2; y < 2 + stat(g, 'kiepe') + 1; y++) g.world.find[y * COLS + START_X] = 'kupfer';
  let lost = 0;
  for (let i = 0; i < stat(g, 'kiepe') + 1; i++) {
    let ev;
    do ev = act(g, 0, 1); while (ev.type === 'hit');
    if (ev.lostFind) lost++;
  }
  assert.equal(g.bag.length, stat(g, 'kiepe'));
  assert.equal(lost, 1);
});

test('the rope keeps the basket, running out of Puste loses half of it', () => {
  const g = createGame(5);
  startShift(g);
  g.bag = [{ k: 'gold', v: 30 }, { k: 'kupfer', v: 7 }, { k: 'kupfer', v: 7 }, { k: 'silber', v: 16 }];
  g.wage = 5; g.wageM = 3;
  const r = endShift(g, false);
  assert.equal(r.earned, 65);
  assert.equal(g.coins, 65);
  startShift(g);
  g.bag = [{ k: 'gold', v: 30 }, { k: 'kupfer', v: 7 }, { k: 'kupfer', v: 7 }];
  const r2 = endShift(g, true);
  assert.equal(r2.lost.length, 1);
  assert.equal(r2.earned, 37, 'the most valuable finds stay');
});

test('the next shift starts where the last one ended', () => {
  const g = createGame(5);
  softColumn(g);
  startShift(g);
  while (g.y < 4) act(g, 0, 1);
  endShift(g, false);
  assert.equal(g.y, 0, 'at the surface between shifts');
  startShift(g);
  assert.deepEqual([g.x, g.y], [START_X, 4]);
});

test('a loose boulder falls after a wobble and bursts on the digger', () => {
  const g = createGame(5);
  softColumn(g);
  startShift(g);
  g.up.tool = MAX_LEVEL;
  g.world.kind[4 * COLS + START_X + 1] = T.BOULDER;
  g.world.kind[5 * COLS + START_X + 1] = T.SOIL;
  while (g.y < 5) act(g, 0, 1);
  // dig sideways under the boulder: it wobbles, then falls onto the digger
  let ev;
  do ev = act(g, 1, 0); while (ev.type === 'hit');
  assert.equal(g.loose.length, 1);
  const p = g.puste;
  assert.deepEqual(tick(g, LOOSE_TIME / 2), []);
  const falls = tick(g, LOOSE_TIME);
  assert.equal(falls.length, 1);
  assert.ok(falls[0].bonk);
  assert.ok(g.puste < p);
  assert.equal(kindAt(g, START_X + 1, 4), T.AIR);
});

test('upgrades get dearer and stop at the top level', () => {
  const g = createGame(5);
  for (const k of UPGRADE_LIST) {
    for (let lv = 1; lv < MAX_LEVEL; lv++) assert.ok(upgradeCost(k, lv) > upgradeCost(k, lv - 1), `${k} ${lv}`);
  }
  g.coins = 1e7;
  for (let i = 0; i < MAX_LEVEL + 2; i++) buy(g, 'tool');
  assert.equal(g.up.tool, MAX_LEVEL);
  assert.equal(canBuy(g, 'tool'), false);
});

test('digging into the water vein finishes the well and pays the basket', () => {
  const g = createGame(5);
  softColumn(g);
  startShift(g);
  g.up.tool = MAX_LEVEL; g.puste = 1e6;
  g.bag = [{ k: 'gold', v: 30 }];
  let ev;
  for (let i = 0; i < 5000 && !g.done; i++) ev = act(g, 0, 1);
  assert.equal(ev.type, 'win');
  assert.ok(g.done);
  assert.equal(g.y, GOAL);
  assert.ok(g.coins >= 30);
});

test('save and load keep the dug well, damage and upgrades', () => {
  const g = createGame(77);
  softColumn(g);
  startShift(g);
  for (let i = 0; i < 20; i++) act(g, 0, 1);
  g.up.lamp = 3; g.coins = 12;
  endShift(g, false);
  const s = JSON.parse(JSON.stringify(serialize(g)));
  const h = deserialize(s);
  assert.deepEqual(h.world.kind, g.world.kind);
  assert.deepEqual(h.world.find, g.world.find);
  for (let i = 0; i < g.world.hp.length; i++) assert.ok(Math.abs(h.world.hp[i] - g.world.hp[i]) < 0.06, `hp ${i}`);
  assert.deepEqual(h.up, g.up);
  assert.deepEqual(h.rest, g.rest);
  assert.equal(h.coins, g.coins);
  assert.equal(deserialize({ v: 2 }), null);
  assert.equal(deserialize({ v: 1, seed: 1, kind: 'xx' }), null);
});

test('the bot finishes a first well in a sensible number of shifts', () => {
  for (const seed of [11, 12]) {
    const r = playWell(seed, 'greedy', 60);
    assert.ok(r.done, `seed ${seed} not done`);
    assert.ok(r.shifts >= 7 && r.shifts <= 25, `seed ${seed}: ${r.shifts} shifts`);
  }
});

test('finds only appear in their layers', () => {
  const w = createWorld(9);
  for (let i = 0; i < w.find.length; i++) {
    const f = w.find[i];
    if (!f) continue;
    const y = Math.floor(i / COLS);
    assert.ok(FINDS[f].layers.includes(layerOf(y)), `${f} at ${y} m`);
    assert.equal(w.kind[i], T.SOIL);
  }
  void findAt;
});

test('the digger has a frame for every tool tier, and the client knows its anchors', () => {
  const have = new Set(fs.readdirSync('client/brunnen/sprites').map((f) => f.replace('.png', '')));
  const meta = JSON.parse(fs.readFileSync('client/brunnen/sprites/digger.json', 'utf8'));
  const src = fs.readFileSync('client/brunnen/brunnen.js', 'utf8');
  const dig = JSON.parse(src.match(/const DIG = (\{.*\});/)[1]);
  for (const [name, m] of Object.entries(meta)) {
    const f = name.replace('peasant_', '');
    for (const t of ['gabel', 'eisen', 'stahl', 'gold']) assert.ok(have.has(`dig_${t}_${f}`), `dig_${t}_${f}`);
    assert.deepEqual(dig[f], [m.ax, m.ay, ...m.back, ...m.hip, m.rear ? 1 : 0], f);
  }
  for (const k of ['kiepe_1', 'kiepe_2', 'kiepe_3', 'laterne_1', 'laterne_2', 'laterne_3']) assert.ok(have.has(k), k);
});

test('the next well keeps tools and coins, lies deeper and has harder ground', () => {
  const g = createGame(5);
  g.up = { tool: 4, puste: 3, kiepe: 2, lamp: 1 }; g.coins = 77; g.done = true;
  const n = nextWell(g, 9);
  assert.equal(n.well, 1);
  assert.deepEqual(n.up, g.up);
  assert.equal(n.coins, 77);
  assert.equal(n.world.goal, goalOf(1));
  assert.ok(goalOf(1) > GOAL && goalOf(3) === goalOf(9), 'deeper up to the glowing layer, then the depth stays');
  assert.equal(kindAt(n, START_X, n.world.goal), T.WATER);
  assert.ok(n.world.hp[3 * COLS + START_X] > LAYERS[0].hp, 'harder ground');
  assert.equal(layerOf(n.world.goal - 1), 5, 'the second well reaches the dripstone cave');
});

test('finishing a well pays the village reward', () => {
  const g = nextWell(Object.assign(createGame(5), { well: 1 }), 21);
  for (let y = 2; y < g.world.goal; y++) { const i = y * COLS + START_X; g.world.kind[i] = T.SOIL; g.world.find[i] = ''; }
  startShift(g);
  g.up.tool = MAX_LEVEL; g.puste = 1e7;
  const c0 = g.coins;
  let ev;
  for (let i = 0; i < 20000 && !g.done; i++) ev = act(g, 0, 1);
  assert.equal(ev.type, 'win');
  assert.equal(ev.reward, wellReward(2));
  assert.ok(g.coins - c0 >= wellReward(2));
});

test('saves of the first version load as the first well, later wells keep their number', () => {
  const g = createGame(77);
  const s1 = { ...JSON.parse(JSON.stringify(serialize(g))), v: 1 };
  delete s1.well;
  assert.equal(deserialize(s1).well, 0);
  const n = nextWell(g, 78);
  const h = deserialize(JSON.parse(JSON.stringify(serialize(n))));
  assert.equal(h.well, 1);
  assert.equal(h.world.goal, n.world.goal);
  assert.deepEqual(h.world.kind, n.world.kind);
});

test('the bot keeps finishing wells with the carried gear', () => {
  const c = playCampaign(3, 4);
  assert.equal(c.length, 4);
  for (const w of c) {
    assert.ok(w.done, `well ${w.well}`);
    assert.ok(w.shifts >= 2 && w.shifts <= 25, `well ${w.well}: ${w.shifts} shifts`);
  }
});

test('a page closed during a shift keeps the basket and the metre pay', () => {
  const g = createGame(21);
  softColumn(g);
  startShift(g);
  for (let i = 0; i < 12; i++) act(g, 0, 1);
  g.bag = [{ k: 'gold', v: 36 }, { k: 'kupfer', v: 7 }];
  const wage = g.wage, depth = g.y;
  assert.ok(wage > 0 && depth > 1);
  const h = deserialize(JSON.parse(JSON.stringify(serialize(g))));
  assert.equal(h.inShift, true);
  assert.deepEqual(h.bag, g.bag);
  const r = settleOpenShift(h);
  assert.equal(r.earned, 43 + wage);
  assert.equal(h.coins, 43 + wage);
  assert.equal(h.inShift, false);
  assert.equal(settleOpenShift(h), null, 'settled once');
  // the next shift goes on where the closed one was
  startShift(h);
  assert.deepEqual([h.x, h.y], [START_X, depth]);
});

test('a page closed after running out of Puste loses half the basket as usual', () => {
  const g = createGame(22);
  startShift(g);
  g.bag = [{ k: 'gold', v: 36 }, { k: 'kupfer', v: 7 }, { k: 'kupfer', v: 7 }];
  g.puste = 0;
  const h = deserialize(JSON.parse(JSON.stringify(serialize(g))));
  const r = settleOpenShift(h);
  assert.equal(r.lost.length, 1);
  assert.equal(r.earned, 43);
});

test('a broken basket in a save is cleaned up', () => {
  const g = createGame(23);
  startShift(g);
  const s = JSON.parse(JSON.stringify(serialize(g)));
  s.open.bag = [{ k: 'gold', v: 36 }, { k: 'nope', v: 5 }, null, { k: 'kupfer', v: 'x' }, ...Array(20).fill({ k: 'kupfer', v: 7 })];
  s.open.x = 99; s.open.y = -4;
  const h = deserialize(s);
  assert.equal(h.bag[0].k, 'gold');
  assert.ok(h.bag.every((b) => b.k === 'gold' || b.k === 'kupfer'));
  assert.equal(h.bag.length, stat(h, 'kiepe'));
  assert.ok(h.x >= 1 && h.x <= COLS - 2 && h.y >= 1);
  // a saved finished well never reopens a shift
  const d = JSON.parse(JSON.stringify(serialize(g)));
  d.done = true;
  assert.equal(deserialize(d).inShift, false);
});

test('a find that does not fit stays lying where it was dug out and is picked up when there is room', () => {
  const g = createGame(31);
  softColumn(g);
  startShift(g);
  g.up.tool = MAX_LEVEL;
  const cap = stat(g, 'kiepe');
  g.bag = Array(cap).fill({ k: 'kupfer', v: 7 });
  g.world.find[2 * COLS + START_X] = 'gold';
  let ev;
  do ev = act(g, 0, 1); while (ev.type === 'hit');
  assert.equal(ev.lostFind, 'gold', 'the message still names the find');
  assert.equal(g.bag.length, cap);
  assert.equal(findAt(g, START_X, 2), 'gold', 'the find is not destroyed');
  // a full basket does not take it on a walk over the tile either
  assert.equal(act(g, 0, -1).find, undefined);
  assert.equal(findAt(g, START_X, 2), 'gold');
  // room in the basket: stepping back onto the tile picks it up
  g.bag.pop();
  assert.equal(act(g, 0, 1).type, 'move');
  assert.equal(findAt(g, START_X, 2), '');
  assert.equal(g.bag.length, cap);
  assert.equal(g.bag[cap - 1].k, 'gold');
});

test('a lying find survives the save, and a boulder landing on it crushes it', () => {
  const g = createGame(32);
  softColumn(g);
  startShift(g);
  g.world.find[2 * COLS + START_X] = 'silber';
  g.world.kind[2 * COLS + START_X] = T.AIR;
  const h = deserialize(JSON.parse(JSON.stringify(serialize(g))));
  assert.equal(findAt(h, START_X, 2), 'silber');
  // a boulder two tiles above it falls onto the tile
  const w = createGame(33);
  softColumn(w);
  w.world.kind[2 * COLS + START_X] = T.AIR;
  w.world.find[2 * COLS + START_X] = 'silber';
  w.world.kind[1 * COLS + START_X] = T.AIR;
  w.world.kind[3 * COLS + START_X] = T.SOIL;
  w.world.kind[0 * COLS + START_X] = T.AIR;
  w.world.kind[1 * COLS + START_X] = T.BOULDER;
  w.loose.push({ x: START_X, y: 1, t: 0 });
  tick(w, 0.1);
  assert.equal(kindAt(w, START_X, 2), T.BOULDER);
  assert.equal(findAt(w, START_X, 2), '', 'crushed');
});

test('the sprite sheets hold every image the game slices out of them', () => {
  const dir = 'client/brunnen/sheets';
  const meta = JSON.parse(fs.readFileSync(`${dir}/sheets.json`, 'utf8'));
  const own = fs.readdirSync('client/brunnen/sprites').filter((f) => f.endsWith('.png')).map((f) => f.replace('.png', ''))
    .filter((k) => !k.startsWith('up_') && !k.startsWith('icon_'));
  const packed = new Set(Object.values(meta).flatMap((m) => Object.keys(m)));
  for (const k of own) assert.ok(packed.has(k), `${k} is not in a sheet: run python3 scripts/pack-brunnen.py`);
  // the first screen needs the shaft, the surface and the tool's digger frames, nothing else
  for (const t of ['gabel', 'eisen', 'stahl', 'gold']) assert.ok(meta[`dig_${t}`], `dig_${t}`);
  for (const k of ['sky_day', 'hills_far', 'house_a', 'well', 'oak']) assert.ok(meta.surface[k], k);
  for (const k of ['stall', 'house_b', 'house_c', 'shop', 'statue', 'cart_hay', 'hen_idle1', 'hildegard_idle4']) assert.ok(meta.village[k], k);
  for (const k of ['chest', 'coins2', 'drop_hammer', 'gem_1', 'fx_levelup_0', 'drop_dust_0']) assert.ok(meta.extras[k], k);
  // every rectangle lies inside its (lossless WebP) sheet
  for (const [name, rects] of Object.entries(meta)) {
    const b = fs.readFileSync(`${dir}/${name}.webp`);
    assert.equal(b.toString('latin1', 12, 16), 'VP8L', `${name} is lossless`);
    const bits = b.readUInt32LE(21);
    const w = (bits & 0x3fff) + 1, h = ((bits >> 14) & 0x3fff) + 1;
    for (const [k, [x, y, rw, rh]] of Object.entries(rects)) assert.ok(x >= 0 && y >= 0 && x + rw <= w && y + rh <= h, `${name}/${k} outside ${w}x${h}`);
  }
});
