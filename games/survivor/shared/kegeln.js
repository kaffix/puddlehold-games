// Matschkegeln rules: a brick-breaker roguelite. Throw a volley of mud balls, knock over the pins
// before they reach the thrower, pick a perk every few rounds. Pure and deterministic (plain JSON
// state, seed in the state), so the client, the tests and the bot sim (scripts/kegeln-sim.js)
// run the same code.

export const K = {
  TICK: 1 / 30,      // fixed simulation step (HerpDerp v6)
  COLS: 5,
  ROWS: 8,           // a target that moves into the last row reaches the thrower
  CELL: 64,
  R: 9,              // ball radius (the sprite is 24 px with its outline)
  SPEED: 22,         // world units per tick
  SUB: 7,            // collision substeps per tick (about 3 units each, a third of the radius)
  GAP: 3,            // ticks between two balls of a volley
  PIN_R: 22,         // pins are round, blocks fill the cell minus BOX_PAD
  KING_R: 26,
  BOX_PAD: 2,
  PICK_R: 17,        // pickups are collected when a ball comes this close
  MIN_SIN: 0.14,     // flattest throw (about 8 degrees); also the flattest a ball may travel
  MAX_FLY: 20 * 30,  // ticks until a ball is pulled home so a turn always ends
  HEARTS: 3,
  MAX_HEARTS: 5,
  START_BALLS: 3,
  PERK_EVERY: 5,     // perk choice after rounds 5, 10, 15 ...
  BOSS_EVERY: 10,
  BALL_CHANCE: 0.55, // share of rows that bring a +1 ball
  HP_RAMP: 7.6,   // retuned (MK-11): keeps the sim medians where they were before the Mire and boss-chest fixes
};
K.W = K.COLS * K.CELL;
K.H = K.ROWS * K.CELL;

// perk id -> max level (0 = no limit)
export const PERKS = {
  more: 5,     // +2 balls
  heavy: 3,    // +1 damage per hit
  splash: 4,   // 25 % per level: a hit also deals 1 to the four neighbours
  pierce: 1,   // a ball flies on through a pin it knocks over
  bank: 3,     // +1 damage per wall bounce of that ball, up to the perk level
  crit: 3,     // 15 % per level: double damage
  heart: 0,    // +1 heart (up to MAX_HEARTS)
  shovel: 0,   // clears the lowest row of targets now
  mire: 0,     // the field does not advance for the next 2 rounds
};
export const PERK_LIST = Object.keys(PERKS);

// mulberry32 on a seed kept in the state
function rand(g) {
  g.seed = (g.seed + 0x6d2b79f5) >>> 0;
  let t = g.seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function createRun(seed = 1) {
  const g = {
    seed: seed >>> 0 || 1, nextId: 1,
    wave: 1, hearts: K.HEARTS, balls: K.START_BALLS, score: 0, kills: 0,
    lx: K.W / 2,                 // launch x
    phase: 'aim',                // aim | fly | perk | over
    perks: {}, offer: null, picks: 0, mire: 0, bossOwed: false,
    targets: [], pickups: [], flying: [], toFire: 0, fireT: 0, dir: null, landX: null, turnT: 0,
    events: [],
  };
  spawnRow(g);
  return g;
}

export const level = (g, p) => g.perks[p] || 0;
const cellX = (c) => c * K.CELL + K.CELL / 2;
const cellY = (r) => r * K.CELL + K.CELL / 2;

// Pin strength per round: grows a little faster than the balls you can collect.
export const hpFor = (w) => Math.round(w * (1 + w / K.HP_RAMP));

function spawnRow(g) {
  const w = g.wave;
  const cols = [...Array(K.COLS).keys()];
  for (let i = cols.length - 1; i > 0; i--) { const j = Math.floor(rand(g) * (i + 1)); [cols[i], cols[j]] = [cols[j], cols[i]]; }
  if (w % K.BOSS_EVERY === 0 || g.bossOwed) {
    // the pin king stands in the middle with two guards; a fixed chest (a perk) and a ball wait beside him
    g.bossOwed = false;
    const hp = hpFor(w) * 8;
    g.targets.push({ id: g.nextId++, col: 2, row: 0, hp, max: hp, kind: 'king' });
    for (const c of [0, 4]) g.targets.push({ id: g.nextId++, col: c, row: 0, hp: hpFor(w) * 2, max: hpFor(w) * 2, kind: 'block' });
    g.pickups.push({ id: g.nextId++, col: 1, row: 0, kind: 'chest' }, { id: g.nextId++, col: 3, row: 0, kind: 'ball' });
    return;
  }
  const n = Math.min(K.COLS - 1, 1 + Math.floor(rand(g) * (2.4 + Math.min(w, 20) / 10)));
  for (let i = 0; i < n; i++) {
    const block = w >= 3 && rand(g) < 0.3;
    let hp = hpFor(w) * (rand(g) < (w < 8 ? 0.25 : 0.4) ? 2 : 1);
    if (block) hp = Math.ceil(hp * 1.5);
    g.targets.push({ id: g.nextId++, col: cols[i], row: 0, hp, max: hp, kind: block ? 'block' : 'pin' });
  }
  if (rand(g) < K.BALL_CHANCE) g.pickups.push({ id: g.nextId++, col: cols[n], row: 0, kind: 'ball' });
  if (w % 4 === 2 && n + 1 < K.COLS) g.pickups.push({ id: g.nextId++, col: cols[n + 1], row: 0, kind: 'chest' });
}

// Clamp an aim direction to at least MIN_SIN upwards. Returns a unit vector or null (aiming down).
export function aimDir(dx, dy) {
  if (!(dy < 0)) return null;
  const l = Math.hypot(dx, dy);
  let x = dx / l, y = dy / l;
  if (-y < K.MIN_SIN) { y = -K.MIN_SIN; x = Math.sign(x || 1) * Math.sqrt(1 - y * y); }
  return { x, y };
}

export function throwBalls(g, dx, dy) {
  if (g.phase !== 'aim') return false;
  const d = aimDir(dx, dy);
  if (!d) return false;
  g.phase = 'fly'; g.dir = d; g.toFire = g.balls; g.fireT = 0; g.landX = null; g.turnT = 0;
  g.events.push({ type: 'throw' });
  return true;
}

// Pull every ball home (the "recall" button and the safety limit).
export function recall(g) {
  if (g.phase !== 'fly') return;
  g.toFire = 0;
  for (const b of g.flying) g.events.push({ type: 'home', x: b.x, y: b.y });
  g.flying = [];
}

export function step(g) {
  if (g.phase !== 'fly') return;
  g.turnT++;
  if (g.toFire > 0 && g.fireT <= 0) {
    g.flying.push({ x: g.lx, y: K.H - K.R - 1, vx: g.dir.x * K.SPEED, vy: g.dir.y * K.SPEED, bank: 0, t: 0, id: g.toFire });
    g.toFire--; g.fireT = K.GAP;
  }
  g.fireT--;
  const sub = 1 / K.SUB;
  for (const b of g.flying) {
    b.t++;
    if (b.t > K.MAX_FLY) { b.vx = 0; b.vy = K.SPEED; }
    for (let s = 0; s < K.SUB && !b.done; s++) {
      b.x += b.vx * sub; b.y += b.vy * sub;
      collide(g, b);
    }
  }
  g.flying = g.flying.filter((b) => !b.done);
  if (!g.flying.length && g.toFire <= 0) endTurn(g);
}

function wallBounce(g, b) {
  b.bank = Math.min(b.bank + 1, level(g, 'bank'));
  g.events.push({ type: 'wall', x: b.x, y: b.y });
}

function collide(g, b) {
  const r = K.R;
  if (b.x < r) { b.x = r; if (b.vx < 0) { b.vx = -b.vx; wallBounce(g, b); } }
  if (b.x > K.W - r) { b.x = K.W - r; if (b.vx > 0) { b.vx = -b.vx; wallBounce(g, b); } }
  if (b.y < r) { b.y = r; if (b.vy < 0) { b.vy = -b.vy; wallBounce(g, b); } }
  if (b.y >= K.H - r && b.vy > 0) {
    b.done = true;
    if (g.landX == null) g.landX = Math.min(K.W - r, Math.max(r, b.x));
    g.events.push({ type: 'land', x: b.x });
    return;
  }
  const c0 = Math.floor(b.x / K.CELL), r0 = Math.floor(b.y / K.CELL);
  for (const p of g.pickups) {
    if (Math.abs(p.col - c0) > 1 || Math.abs(p.row - r0) > 1) continue;
    if (Math.hypot(b.x - cellX(p.col), b.y - cellY(p.row)) < K.PICK_R + r) collect(g, p);
  }
  for (const t of g.targets) {
    if (t.hp <= 0 || Math.abs(t.col - c0) > 1 || Math.abs(t.row - r0) > 1) continue;
    const n = contact(t, b);
    if (!n) continue;
    const dot = b.vx * n.x + b.vy * n.y;
    if (dot >= 0) continue;               // already moving away
    const killed = hit(g, t, b);
    if (killed && level(g, 'pierce')) continue;
    b.x += n.x * n.d; b.y += n.y * n.d;   // push out, then reflect
    b.vx -= 2 * dot * n.x; b.vy -= 2 * dot * n.y;
    keepSteep(b);
  }
}

// Unit normal from the target towards the ball and the overlap depth, or null.
function contact(t, b) {
  const cx = cellX(t.col), cy = cellY(t.row);
  if (t.kind === 'block') {
    const h = K.CELL / 2 - K.BOX_PAD;
    const px = Math.max(cx - h, Math.min(cx + h, b.x)), py = Math.max(cy - h, Math.min(cy + h, b.y));
    let dx = b.x - px, dy = b.y - py, d = Math.hypot(dx, dy);
    if (d >= K.R) return null;
    if (d === 0) {                        // centre inside the box: leave on the shallow side
      const ox = h + K.R - Math.abs(b.x - cx), oy = h + K.R - Math.abs(b.y - cy);
      return ox < oy ? { x: Math.sign(b.x - cx) || 1, y: 0, d: ox } : { x: 0, y: Math.sign(b.y - cy) || 1, d: oy };
    }
    return { x: dx / d, y: dy / d, d: K.R - d };
  }
  const rr = (t.kind === 'king' ? K.KING_R : K.PIN_R) + K.R;
  const dx = b.x - cx, dy = b.y - cy, d = Math.hypot(dx, dy);
  if (d >= rr || d === 0) return null;
  return { x: dx / d, y: dy / d, d: rr - d };
}

function keepSteep(b) {
  const s = Math.hypot(b.vx, b.vy) || 1;
  if (Math.abs(b.vy) / s < K.MIN_SIN) {
    b.vy = Math.sign(b.vy || 1) * K.MIN_SIN * K.SPEED;
    b.vx = Math.sign(b.vx || 1) * Math.sqrt(1 - K.MIN_SIN * K.MIN_SIN) * K.SPEED;
  } else if (Math.abs(s - K.SPEED) > 0.01) { b.vx *= K.SPEED / s; b.vy *= K.SPEED / s; }
}

function damage(g, t, n, crit) {
  if (t.hp <= 0) return false;
  t.hp -= n;
  g.events.push({ type: 'hit', id: t.id, n, crit, col: t.col, row: t.row, kind: t.kind });
  if (t.hp > 0) return false;
  g.kills++; g.score += t.max * (t.kind === 'king' ? 3 : 1);
  g.events.push({ type: 'down', id: t.id, col: t.col, row: t.row, kind: t.kind, max: t.max });
  return true;
}

function hit(g, t, b) {
  let n = 1 + level(g, 'heavy') + b.bank;
  const crit = rand(g) < 0.15 * level(g, 'crit');
  if (crit) n *= 2;
  const killed = damage(g, t, n, crit);
  if (rand(g) < 0.25 * level(g, 'splash')) {
    g.events.push({ type: 'splash', col: t.col, row: t.row });
    for (const o of g.targets) if (o !== t && Math.abs(o.col - t.col) + Math.abs(o.row - t.row) === 1) damage(g, o, 1, false);
  }
  g.targets = g.targets.filter((o) => o.hp > 0);
  return killed;
}

function collect(g, p) {
  g.pickups = g.pickups.filter((o) => o !== p);
  if (p.kind === 'ball') g.balls++;
  else g.picks++;
  g.events.push({ type: 'pickup', kind: p.kind, col: p.col, row: p.row });
}

function endTurn(g) {
  g.targets = g.targets.filter((t) => t.hp > 0);
  if (g.landX != null) g.lx = g.landX;
  g.dir = null;
  const held = g.mire > 0;
  if (held) { g.mire--; g.events.push({ type: 'mire' }); }
  else advance(g);
  if (g.phase === 'over') return;
  g.wave++;
  // While the field stands still a new row would land on row 0, which is still taken: no row then.
  // A boss round that falls in the pause comes with the next row instead of being skipped.
  if (held) { if (g.wave % K.BOSS_EVERY === 0) g.bossOwed = true; }
  else spawnRow(g);
  if ((g.wave - 1) % K.PERK_EVERY === 0) g.picks++;
  g.phase = 'aim';
  nextOffer(g);
}

function advance(g) {
  for (const t of g.targets) t.row++;
  for (const p of g.pickups) p.row++;
  g.pickups = g.pickups.filter((p) => p.row < K.ROWS - 1);
  const reached = g.targets.filter((t) => t.row >= K.ROWS - 1);
  if (reached.length) {
    const loss = reached.reduce((s, t) => s + (t.kind === 'king' ? 2 : 1), 0);
    g.hearts = Math.max(0, g.hearts - loss);
    g.targets = g.targets.filter((t) => t.row < K.ROWS - 1);
    g.events.push({ type: 'reach', n: loss, cols: reached.map((t) => t.col) });
    if (g.hearts <= 0) { g.phase = 'over'; g.events.push({ type: 'over' }); }
  }
}

// The shovel clears the lowest row, but the pin king is too big for it (and would pay only a third).
function shovelTargets(g) {
  if (!g.targets.length) return [];
  const low = Math.max(...g.targets.map((t) => t.row));
  return g.targets.filter((t) => t.row === low && t.kind !== 'king');
}

function nextOffer(g) {
  if (g.picks <= 0 || g.phase !== 'aim') return;
  const pool = PERK_LIST.filter((p) => !PERKS[p] || level(g, p) < PERKS[p])
    .filter((p) => p !== 'heart' || g.hearts < K.MAX_HEARTS)
    .filter((p) => p !== 'shovel' || shovelTargets(g).length);
  const offer = [];
  while (offer.length < 3 && pool.length) offer.push(pool.splice(Math.floor(rand(g) * pool.length), 1)[0]);
  g.offer = offer; g.phase = 'perk';
}

export function choosePerk(g, i) {
  if (g.phase !== 'perk' || !g.offer || !g.offer[i]) return false;
  const p = g.offer[i];
  g.perks[p] = level(g, p) + 1;
  if (p === 'more') g.balls += 2;
  if (p === 'heart') g.hearts = Math.min(K.MAX_HEARTS, g.hearts + 1);
  if (p === 'mire') g.mire += 2;
  if (p === 'shovel') {
    for (const t of shovelTargets(g)) { t.hp = 0; g.kills++; g.score += t.max; g.events.push({ type: 'down', id: t.id, col: t.col, row: t.row, kind: t.kind, max: t.max }); }
    g.targets = g.targets.filter((t) => t.hp > 0);
  }
  g.events.push({ type: 'perk', perk: p });
  g.picks--; g.offer = null; g.phase = 'aim';
  nextOffer(g);
  return true;
}

// Lowest row that holds a target (for the danger warning), -1 if the field is empty.
export const lowestRow = (g) => g.targets.reduce((m, t) => Math.max(m, t.row), -1);
export { cellX, cellY };

// ---------- local list (kept in this browser only; the page reads and writes it) ----------
export const BOARD_SIZE = 10;
export const NAME_MAX = 16;
const num = (v) => typeof v === 'number' && Number.isFinite(v);
// A damaged saved list is cut down to what is valid, never trusted.
export function cleanBoard(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const e of raw) {
    if (!e || typeof e !== 'object' || !num(e.s) || !num(e.w) || !num(e.d) || typeof e.n !== 'string') continue;
    if (e.s < 0 || e.w < 0 || e.s > 1e9 || e.w > 1e5) continue;
    out.push({ n: e.n.slice(0, NAME_MAX), s: Math.floor(e.s), w: Math.floor(e.w), d: e.d });
  }
  out.sort((a, c) => c.s - a.s || a.d - c.d);
  return out.slice(0, BOARD_SIZE);
}
export const cleanName = (v) => (typeof v === 'string' ? v.trim().slice(0, NAME_MAX) : '');
export const qualifies = (board, score) => score > 0 && (board.length < BOARD_SIZE || score > board[board.length - 1].s);
// Returns the new list and the entry (its d identifies it later), or the same list and null.
export function addEntry(board, name, score, wave, now = Date.now()) {
  if (!qualifies(board, score)) return { board, entry: null };
  let d = now;
  while (board.some((e) => e.d === d)) d++;
  const entry = { n: name, s: score, w: wave, d };
  return { board: [...board, entry].sort((a, c) => c.s - a.s || a.d - c.d).slice(0, BOARD_SIZE), entry };
}
export const renameEntry = (board, d, name) => board.map((e) => (e.d === d ? { ...e, n: name } : e));
