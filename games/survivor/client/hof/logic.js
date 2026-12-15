// Hofgeschichte rules: a merge-2 board with producers, villagers' orders and a farm that is rebuilt
// with the stars those orders pay. Pure state functions without DOM, so Node tests and the balance
// sim (scripts/hof-sim.js) run the same rules as the game.

export const COLS = 7, ROWS = 9, CELLS = COLS * ROWS;
export const CHAINS = ['egg', 'grain', 'wood', 'apple'];
export const MAXLV = 6;
// strength (Kraft): one point per tap on a producer, refills over time, also while away
export const POWER_MAX = 40, REGEN_MS = 60_000;
export const BUY_POWER = 15, BUY_PRICE = 40;
export const BUSH_PRICE = 8;
// chance that a producer drops a level-2 item instead of level 1
export const LV2_CHANCE = 0.15;
// chance that a cleared bramble hides an item
export const BUSH_LOOT = 0.3;
export const ORDER_SLOTS = 3;
// portraits of the customers (client/assets/herpderp/portrait_<key>.png)
export const CUSTOMERS = ['karl', 'hildegard', 'barde', 'jeanne', 'harun', 'robin', 'papst', 'kuschelbaer',
  'nostradamus', 'scheherazade', 'sindbad', 'lancelot', 'alibaba', 'ibnsina', 'kaveh', 'rostam'];

// The farm is rebuilt task by task. chain: the producer that arrives with this task.
// at: foot position(s) on the farm scene, in HerpDerp file pixels.
export const TASKS = [
  { key: 'fence', cost: 2, sprite: 'fence', at: [[120, 1215], [190, 1215], [260, 1215], [330, 1215], [400, 1215], [700, 1215], [770, 1215], [840, 1215], [910, 1215], [980, 1215]] },
  { key: 'well', cost: 3, sprite: 'well', at: [[560, 610]] },
  { key: 'hay', cost: 4, sprite: 'hay', at: [[420, 700], [470, 735]] },
  { key: 'field', cost: 5, sprite: 'pad_farm', at: [[200, 820]] },
  { key: 'house', cost: 6, sprite: 'house_a', at: [[250, 420]], chain: 'wood' },
  { key: 'woodpile', cost: 8, sprite: 'woodpile', at: [[440, 450]] },
  { key: 'cart', cost: 9, sprite: 'cart_hay', at: [[720, 700]] },
  { key: 'fire', cost: 10, sprite: 'campfire_0', at: [[560, 900]], anim: ['campfire_0', 'campfire_1', 'campfire_2', 'campfire_3', 'campfire_4'] },
  { key: 'stores', cost: 11, sprite: 'barrels', at: [[90, 520], [150, 560]], alt: ['barrels', 'sacks'] },
  { key: 'garden', cost: 12, sprite: 'house_c', at: [[250, 1080]] },
  // the apple chain arrives with the tree (HG-03); there is no apple tree sprite yet, the oak stands in
  { key: 'tree', cost: 12, sprite: 'oak', at: [[560, 380]], chain: 'apple' },
  { key: 'market', cost: 13, sprite: 'stall', at: [[860, 860]] },
  { key: 'statue', cost: 14, sprite: 'statue', at: [[560, 1090]] },
  { key: 'sheep', cost: 15, sprite: 'sheep_eat1', at: [[820, 1080], [950, 1130]], anim: ['sheep_eat1', 'sheep_eat2', 'sheep_eat3', 'sheep_eat4'] },
  { key: 'shop', cost: 16, sprite: 'shop', at: [[840, 440]] },
];
export const CHAPTER_SIZE = 5;
export const chapterOf = (done) => Math.min(Math.floor(done / CHAPTER_SIZE), TASKS.length / CHAPTER_SIZE - 1);

export const idx = (x, y) => y * COLS + x;
export const xy = (i) => [i % COLS, Math.floor(i / COLS)];

// mulberry32, state kept in the save so a game replays the same after reload
export function rand(s) {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (s, arr) => arr[Math.floor(rand(s) * arr.length)];

export const itemValue = (lv) => 2 ** (lv - 1);
const hasGen = (s, c) => s.board.some((b) => b?.t === 'gen' && b.c === c);
// A chain is open once its task is built, or when its producer already stands on the field (saves from
// before the apple tree moved to its own task).
export const unlocked = (s) => CHAINS.filter((c) => c === 'egg' || c === 'grain' || TASKS.slice(0, s.done).some((t) => t.chain === c) || hasGen(s, c));

export function newGame(seed = Date.now(), now = Date.now()) {
  const s = {
    v: 1, rng: seed | 0, board: new Array(CELLS).fill(null),
    power: POWER_MAX, powerT: now, coins: 20, stars: 0, done: 0, orders: [], nextId: 1,
    stats: { merges: 0, orders: 0, taps: 0, best: 0 },
  };
  // brambles on the two top and bottom rows and in the corners of the open middle
  for (let i = 0; i < CELLS; i++) {
    const [x, y] = xy(i);
    if (y < 2 || y > 6 || ((y === 2 || y === 6) && (x === 0 || x === COLS - 1))) s.board[i] = { t: 'bush' };
  }
  s.board[idx(2, 4)] = { t: 'gen', c: 'egg' };
  s.board[idx(4, 4)] = { t: 'gen', c: 'grain' };
  s.board[idx(1, 3)] = { t: 'item', c: 'egg', lv: 1 };
  s.board[idx(5, 5)] = { t: 'item', c: 'grain', lv: 1 };
  // the first order is always something the player can make in a few taps
  s.orders.push(makeOrder(s, [{ c: 'egg', lv: 2 }]));
  s.orders.push(makeOrder(s, [{ c: 'grain', lv: 2 }]));
  s.orders.push(makeOrder(s));
  return s;
}

// Refill strength for the time passed. Full strength does not bank time.
export function regen(s, now = Date.now()) {
  if (s.power >= POWER_MAX) { s.powerT = now; return 0; }
  // a clock set back must not freeze the refill until it catches up
  if (now < s.powerT) s.powerT = now;
  const n = Math.floor((now - s.powerT) / REGEN_MS);
  if (n <= 0) return 0;
  const add = Math.min(n, POWER_MAX - s.power);
  s.power += add;
  s.powerT = s.power >= POWER_MAX ? now : s.powerT + n * REGEN_MS;
  return add;
}
export const nextPowerIn = (s, now = Date.now()) => (s.power >= POWER_MAX ? 0 : Math.max(0, s.powerT + REGEN_MS - now));

// Free cell nearest to i (ring by ring, then left to right, top to bottom), or -1.
export function nearestFree(s, i) {
  const [x0, y0] = xy(i);
  let best = -1, bd = Infinity;
  for (let j = 0; j < CELLS; j++) {
    if (s.board[j]) continue;
    const [x, y] = xy(j);
    const d = Math.max(Math.abs(x - x0), Math.abs(y - y0)) * 100 + Math.abs(x - x0) + Math.abs(y - y0);
    if (d < bd) { bd = d; best = j; }
  }
  return best;
}

// Tap on a producer: spend one strength, drop an item next to it.
export function produce(s, i, now = Date.now()) {
  const g = s.board[i];
  if (!g || g.t !== 'gen') return { err: 'none' };
  regen(s, now);
  if (s.power < 1) return { err: 'power' };
  const to = nearestFree(s, i);
  if (to < 0) return { err: 'full' };
  if (s.power >= POWER_MAX) s.powerT = now;
  s.power--;
  const lv = rand(s) < LV2_CHANCE ? 2 : 1;
  s.board[to] = { t: 'item', c: g.c, lv };
  s.stats.taps++;
  return { to, lv, c: g.c };
}

export const sameItem = (a, b) => a && b && a.t === 'item' && b.t === 'item' && a.c === b.c && a.lv === b.lv;
export const canMerge = (a, b) => sameItem(a, b) && a.lv < MAXLV;

// Drag from one cell to another: merge two alike, move into a free cell, otherwise swap.
export function move(s, from, to) {
  if (from === to) return { kind: 'none' };
  const a = s.board[from], b = s.board[to];
  if (!a || a.t === 'bush' || (b && b.t === 'bush')) return { kind: 'none' };
  if (canMerge(a, b)) {
    const lv = a.lv + 1;
    s.board[to] = { t: 'item', c: a.c, lv };
    s.board[from] = null;
    s.stats.merges++;
    s.stats.best = Math.max(s.stats.best, lv);
    const cleared = [], loot = [];
    const [x, y] = xy(to);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
      const j = idx(nx, ny);
      if (s.board[j]?.t !== 'bush') continue;
      cleared.push(j);
      s.board[j] = null;
      if (rand(s) < BUSH_LOOT) { s.board[j] = { t: 'item', c: pick(s, unlocked(s)), lv: 1 }; loot.push(j); }
    }
    return { kind: 'merge', lv, c: a.c, cleared, loot };
  }
  s.board[to] = a;
  s.board[from] = b || null;
  return { kind: b ? 'swap' : 'move' };
}

// Pay coins to clear one bramble.
export function clearBush(s, i) {
  if (s.board[i]?.t !== 'bush') return { err: 'none' };
  if (s.coins < BUSH_PRICE) return { err: 'coins' };
  s.coins -= BUSH_PRICE;
  s.board[i] = null;
  return { ok: true };
}

export function sell(s, i) {
  const it = s.board[i];
  if (!it || it.t !== 'item') return { err: 'none' };
  const v = itemValue(it.lv);
  s.coins += v;
  s.board[i] = null;
  return { coins: v };
}

export function buyPower(s, now = Date.now()) {
  if (s.coins < BUY_PRICE) return { err: 'coins' };
  regen(s, now);
  s.coins -= BUY_PRICE;
  s.power += BUY_POWER;
  return { ok: true };
}

// --- orders ---
// Level-1 orders are not asked for: one tap for a star is no order (HG-11).
export const MIN_ORDER_LV = 2;
// Order levels grow with the farm: level 2-3 at the start, up to the top level in chapter 3.
export function orderRange(done) {
  const hi = Math.min(MAXLV, 3 + Math.floor(done / 3));
  return [Math.max(1, hi - 3), hi];
}
export function makeOrder(s, items = null) {
  if (!items) {
    const chains = unlocked(s);
    const [lo0, hi] = orderRange(s.done);
    const lo = Math.max(MIN_ORDER_LV, lo0);
    const n = s.done >= 2 && rand(s) < 0.45 ? 2 : 1;
    items = [];
    for (let k = 0; k < n; k++) {
      // the newest chain is asked for more often, so it gets used
      const c = rand(s) < 0.35 ? chains[chains.length - 1] : pick(s, chains);
      // two-item orders ask a little less of each
      const top = n === 2 ? Math.max(lo, hi - 1) : hi;
      const lv = lo + Math.floor(rand(s) ** 1.4 * (top - lo + 1));
      items.push({ c, lv: Math.min(lv, top) });
    }
    // no order of two identical items: hard to tell apart on the card
    if (items.length === 2 && items[0].c === items[1].c && items[0].lv === items[1].lv) items.pop();
  }
  const worth = items.reduce((a, it) => a + itemValue(it.lv), 0);
  const used = new Set(s.orders.map((o) => o.who));
  const free = CUSTOMERS.filter((c) => !used.has(c));
  return {
    id: s.nextId++, who: pick(s, free.length ? free : CUSTOMERS), items,
    ...orderPay(worth),
  };
}
// Pay grows faster than the work: big orders also get a coin bonus, and 3 stars come a step earlier,
// so the late farm tasks (up to 16 stars) do not take ever more taps per star (HG-11).
export const orderPay = (worth) => ({
  coins: worth + 2 + Math.floor(worth / 8),
  stars: worth >= 12 ? 3 : worth >= 6 ? 2 : 1,
});
// Cells that fill an order (one distinct board cell per wanted item), or null.
export function orderCells(s, o) {
  const taken = new Set(), cells = [];
  for (const w of o.items) {
    let found = -1;
    for (let i = 0; i < CELLS; i++) {
      const it = s.board[i];
      if (!taken.has(i) && it?.t === 'item' && it.c === w.c && it.lv === w.lv) { found = i; break; }
    }
    if (found < 0) return null;
    taken.add(found); cells.push(found);
  }
  return cells;
}
// Per wanted item: is it on the board (for the tick on the order card)?
export function orderHave(s, o) {
  const taken = new Set();
  return o.items.map((w) => {
    for (let i = 0; i < CELLS; i++) {
      const it = s.board[i];
      if (!taken.has(i) && it?.t === 'item' && it.c === w.c && it.lv === w.lv) { taken.add(i); return true; }
    }
    return false;
  });
}
export function deliver(s, k) {
  const o = s.orders[k];
  const cells = o && orderCells(s, o);
  if (!cells) return { err: 'missing' };
  for (const i of cells) s.board[i] = null;
  s.coins += o.coins;
  s.stars += o.stars;
  s.stats.orders++;
  s.orders[k] = makeOrder(s);
  return { cells, coins: o.coins, stars: o.stars, order: o };
}

// --- the farm ---
// Where a new producer goes: the free cell nearest the middle, or the nearest bramble (cleared
// for it). -1 when the field is full of items and producers.
function genSpot(s) {
  let at = nearestFree(s, idx(3, 4));
  if (at >= 0) return at;
  let bd = Infinity;
  for (let j = 0; j < CELLS; j++) {
    if (s.board[j]?.t !== 'bush') continue;
    const [x, y] = xy(j);
    const d = Math.abs(x - 3) + Math.abs(y - 4);
    if (d < bd) { bd = d; at = j; }
  }
  return at;
}
export function build(s) {
  const t = TASKS[s.done];
  if (!t) return { err: 'done' };
  if (s.stars < t.cost) return { err: 'stars' };
  // a producer that already stands (old saves had the apple tree one task earlier) is not set down twice
  const need = !!t.chain && !hasGen(s, t.chain);
  // a new chain without room for its producer would ask for goods nobody can make
  if (need && genSpot(s) < 0) return { err: 'full' };
  s.stars -= t.cost;
  s.done++;
  let gen = -1;
  if (t.chain) {
    if (need) {
      gen = genSpot(s);
      s.board[gen] = { t: 'gen', c: t.chain };
    }
    // a fresh order for the new chain right away
    const k = s.orders.reduce((m, o, j) => (o.stars <= s.orders[m].stars ? j : m), 0);
    s.orders[k] = makeOrder(s, [{ c: t.chain, lv: 2 }]);
  }
  return { task: t, gen, end: s.done === TASKS.length };
}

// Producers of unlocked chains missing from the board (saves from when a build on a full field
// unlocked the chain without its producer) are put down as soon as there is room. Returns the cells.
export function placeMissingGens(s) {
  const have = new Set(s.board.filter((b) => b?.t === 'gen').map((b) => b.c));
  const placed = [];
  for (const c of unlocked(s)) {
    if (have.has(c)) continue;
    const at = genSpot(s);
    if (at < 0) break;
    s.board[at] = { t: 'gen', c };
    placed.push(at);
  }
  return placed;
}

// Two alike items that can merge, for the idle hint.
export function findPair(s) {
  const seen = new Map();
  for (let i = 0; i < CELLS; i++) {
    const it = s.board[i];
    if (!it || it.t !== 'item' || it.lv >= MAXLV) continue;
    const k = `${it.c}${it.lv}`;
    if (seen.has(k)) return [seen.get(k), i];
    seen.set(k, i);
  }
  return null;
}

// --- saves ---
const isInt = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
const goodItem = (b) => b && typeof b === 'object' && CHAINS.includes(b.c) && isInt(b.lv, 1, MAXLV);
function cleanCell(b) {
  if (b === null) return null;
  if (!b || typeof b !== 'object') return undefined;
  if (b.t === 'bush') return { t: 'bush' };
  if (b.t === 'gen' && CHAINS.includes(b.c)) return { t: 'gen', c: b.c };
  if (b.t === 'item' && goodItem(b)) return { t: 'item', c: b.c, lv: b.lv };
  return undefined;
}
function cleanOrder(o) {
  if (!o || typeof o !== 'object' || !CUSTOMERS.includes(o.who) || !isInt(o.id, 0, 1e9)) return null;
  if (!Array.isArray(o.items) || o.items.length < 1 || o.items.length > 2 || !o.items.every(goodItem)) return null;
  if (!isInt(o.coins, 0, 1e6) || !isInt(o.stars, 0, 99)) return null;
  return { id: o.id, who: o.who, items: o.items.map((it) => ({ c: it.c, lv: it.lv })), coins: o.coins, stars: o.stars };
}
// Check a parsed save field by field (numbers, ranges, types) and return a clean copy, or null (HG-12).
export function cleanSave(raw) {
  if (!raw || typeof raw !== 'object' || raw.v !== 1) return null;
  if (!Number.isInteger(raw.rng) || !Number.isFinite(raw.powerT)) return null;
  if (!isInt(raw.power, 0, 9999) || !isInt(raw.coins, 0, 1e9) || !isInt(raw.stars, 0, 1e6)) return null;
  if (!isInt(raw.done, 0, TASKS.length) || !isInt(raw.nextId, 1, 1e9)) return null;
  if (!Array.isArray(raw.board) || raw.board.length !== CELLS || !Array.isArray(raw.orders) || raw.orders.length !== ORDER_SLOTS) return null;
  const board = raw.board.map(cleanCell);
  if (board.includes(undefined)) return null;
  const orders = raw.orders.map(cleanOrder);
  if (orders.includes(null)) return null;
  const st = raw.stats;
  if (!st || typeof st !== 'object' || !['merges', 'orders', 'taps'].every((k) => isInt(st[k], 0, 1e9)) || !isInt(st.best, 0, MAXLV)) return null;
  return {
    v: 1, rng: raw.rng, board, power: raw.power, powerT: raw.powerT, coins: raw.coins, stars: raw.stars, done: raw.done,
    orders, nextId: raw.nextId, stats: { merges: st.merges, orders: st.orders, taps: st.taps, best: st.best },
  };
}

// Load a save, or null when it is broken or does not fit this version.
export function restore(json) {
  try {
    const s = cleanSave(JSON.parse(json));
    if (!s) return null;
    placeMissingGens(s);
    // an order for a chain that is not open (old saves) is asked again
    const open = unlocked(s);
    s.orders = s.orders.map((o) => (o.items.every((it) => open.includes(it.c)) ? o : makeOrder(s)));
    return s;
  } catch { return null; }
}
