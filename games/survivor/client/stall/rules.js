// Stall-Merge rules without any DOM: circle physics, merging, orders, the basket, the pitchfork,
// scoring, the full-barn check and the saved round. The page (stall.js) draws and plays sounds
// from the events these functions queue; scripts/stall-sim.js and the tests run them in Node.

export const LEVELS = 10;            // chick .. barn troll
export const TOP = LEVELS - 1;
export const WW = 340, WH = 470;     // world units the page fits on screen
export const PX0 = 22, PX1 = 318;    // inner pen walls
export const FLOOR = 450, LINE = 124, RAIL = 16, HOLD_TOP = 44; // pennant rope at LINE
export const G = 1500, E = 0.05, MU = 0.22;
export const STEP = 1 / 240;
export const OVER_AFTER = 1.5;       // seconds a settled animal may stay above the rope
export const WARN_AT = 0.25;         // the rope starts blinking
export const SETTLE_AGE = 1;         // a newborn or dropped animal counts only after this long
export const SPAWN_LEVELS = 5;       // only the five smallest animals are dropped

// Tuning (SM-03, SM-04), from `node scripts/stall-sim.js` bot rounds. With the old step 1.23 not a single troll
// appeared in 75 bot rounds: a troll is 512 chicks' worth and the pen was full after about 70 drops.
// A smaller step packs the pen better, so rounds last longer and the big animals come within reach.
// Orders paid half of all points; now a third, and chains pay more.
export const TUNE = {
  growth: 1.18,
  points: [0, 2, 4, 8, 14, 22, 32, 45, 60, 80], // for creating an animal of that level
  fest: 200,                                    // barn party when the troll appears
  chainStep: 1,                                 // each merge in a chain adds this much to the multiplier
  spawnW: [26, 26, 22, 16, 10],
  orderMul: 3,                                  // order pays points[level] * orderMul + left * orderLeft
  orderLeft: 1,
};
export const PARTY_TIME = 1.2;        // the troll stays this long, then the party carries it off
export const radii = (growth) => Array.from({ length: LEVELS }, (_, i) => Math.round(17.5 * growth ** i * 10) / 10);

export const RADIUS = radii(TUNE.growth);

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createGame({ rng = Math.random, tune = {} } = {}) {
  const cfg = { ...TUNE, ...tune };
  const g = { rng, cfg, rad: radii(cfg.growth), events: [], nid: 1, acc: 0 };
  reset(g);
  return g;
}

// A new round on the same tuning.
export function reset(g) {
  Object.assign(g, {
    bodies: [], score: 0, runTop: 0, drops: 0, over: false, gaveUp: false, chain: 0, chainT: 0, warnT: 0, warnBeep: 0,
    hookX: WW / 2, holdIn: 0, basket: -1, swapped: false, forks: 1, order: null, orders: 0, trolls: 0, fests: 0, orderPts: 0,
    cur: 0, next: 0, acc: 0, events: [],
  });
  g.cur = pick(g); g.next = pick(g);
  newOrder(g);
}

const rnd = (g, a, b) => a + g.rng() * (b - a);
export function pick(g) {
  if (g.drops < 2) return 0;
  const w = g.cfg.spawnW, sum = w.reduce((s, x) => s + x, 0);
  let r = g.rng() * sum;
  for (let i = 0; i < w.length; i++) { r -= w[i]; if (r < 0) return i; }
  return 0;
}

export const holdY = (g, lv) => HOLD_TOP + g.rad[lv];
export const clampHook = (g, x, lv = g.cur) => Math.max(PX0 + g.rad[lv] + 1, Math.min(PX1 - g.rad[lv] - 1, x));
export const aim = (g, x) => { g.hookX = clampHook(g, x); };

// Orders ask for an animal a step or two above what the pen holds now, within a number of drops.
// Only an animal made by merging counts, a dropped one does not (the intro says so).
export function newOrder(g) {
  const lo = Math.min(5, Math.max(2, g.runTop - 1)), hi = Math.min(6, Math.max(3, g.runTop + 1));
  let lv = lo + Math.floor(g.rng() * (hi - lo + 1));
  if (g.order && lv === g.order.lv && hi > lo) lv = lv === hi ? lo : lv + 1;
  const need = lv <= 3 ? 2 : 1;
  g.order = { lv, need, have: 0, left: 8 + lv * 3 + (need - 1) * 6 };
}
function orderTick(g) {
  if (!g.order || g.over) return;
  g.order.left--;
  if (g.order.left <= 0) { g.events.push({ k: 'orderLost' }); newOrder(g); }
}
function orderHit(g, lv, x, y) {
  const o = g.order;
  if (!o || lv !== o.lv) return;
  o.have++;
  if (o.have < o.need) { g.events.push({ k: 'orderStep', have: o.have, need: o.need, x, y }); return; }
  const p = g.cfg.points[lv] * g.cfg.orderMul + o.left * g.cfg.orderLeft;
  g.score += p; g.orderPts += p; g.orders++;
  g.forks = Math.min(3, g.forks + 1);
  g.events.push({ k: 'order', p, x, y });
  newOrder(g);
}

export function swapBasket(g) {
  if (g.over || g.holdIn > 0 || g.swapped) return false;
  if (g.basket < 0) { g.basket = g.cur; g.cur = g.next; g.next = pick(g); } else { [g.basket, g.cur] = [g.cur, g.basket]; }
  g.swapped = true;
  g.events.push({ k: 'swap' });
  return true;
}

// The pitchfork takes the smallest animal under the point (wx, wy) out of the barn.
export function useFork(g, wx, wy) {
  if (g.over || !g.forks) return false;
  let hit = null;
  for (const b of g.bodies) if ((b.x - wx) ** 2 + (b.y - wy) ** 2 <= (b.r + 6) ** 2 && (!hit || b.r < hit.r)) hit = b;
  if (!hit) return false;
  hit.dead = true; g.forks--;
  g.bodies = g.bodies.filter((b) => !b.dead);
  g.events.push({ k: 'fork', x: hit.x, y: hit.y, r: hit.r });
  return true;
}

function addBody(g, lv, x, y, vx = 0, vy = 0, born = 0) {
  const b = { id: g.nid++, lv, x, y, vx, vy, r: g.rad[lv], age: born, overT: 0, sq: 0, pop: born ? 0 : 1, flip: g.rng() < 0.5, seed: g.rng() * 10, dead: false };
  g.bodies.push(b);
  return b;
}

export function drop(g, x = g.hookX) {
  if (g.over || g.holdIn > 0) return false;
  const px = clampHook(g, x);
  addBody(g, g.cur, px, holdY(g, g.cur), 0, 60, 0.001).pop = 1;
  g.drops++;
  g.events.push({ k: 'drop' });
  g.cur = g.next; g.next = pick(g); g.holdIn = 0.45; g.swapped = false;
  orderTick(g);
  return true;
}

// Giving up ends the round like a full barn, only with its own title (SM-05).
export function giveUp(g) {
  if (g.over) return;
  g.over = true; g.gaveUp = true;
  g.events.push({ k: 'over', gaveUp: true });
}

// --- physics: fixed steps, circle impulses plus position correction ---
function physics(g, h) {
  const bodies = g.bodies;
  for (const b of bodies) {
    b.vy += G * h;
    b.vx *= 0.9995; b.vy *= 0.9995;
    b.x += b.vx * h; b.y += b.vy * h;
    b.age += h;
    // newborn animals grow into their full size so neighbours are pushed, not flung
    b.r = g.rad[b.lv] * (b.age < 0.12 ? 0.6 + 0.4 * (b.age / 0.12) : 1);
  }
  for (let it = 0; it < 3; it++) {
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j];
        const dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r;
        if (dx * dx + dy * dy >= rr * rr) continue;
        const d = Math.hypot(dx, dy) || 0.001, nx = dx / d, ny = dy / d, pen = rr - d;
        const ma = a.r * a.r, mb = b.r * b.r, ia = mb / (ma + mb), ib = ma / (ma + mb);
        const corr = Math.max(0, pen - 0.2) * 0.6;
        a.x -= nx * corr * ia; a.y -= ny * corr * ia; b.x += nx * corr * ib; b.y += ny * corr * ib;
        if (it) continue;
        const rvx = b.vx - a.vx, rvy = b.vy - a.vy, vn = rvx * nx + rvy * ny;
        if (vn < 0) {
          const jn = -(1 + E) * vn;
          a.vx -= nx * jn * ia; a.vy -= ny * jn * ia; b.vx += nx * jn * ib; b.vy += ny * jn * ib;
          // a little friction along the contact so piles settle but still slide into gaps
          const tx = -ny, ty = nx, vt = rvx * tx + rvy * ty, jt = -vt * MU;
          a.vx -= tx * jt * ia; a.vy -= ty * jt * ia; b.vx += tx * jt * ib; b.vy += ty * jt * ib;
          if (-vn > 260) { a.sq = Math.max(a.sq, Math.min(1, -vn / 900)); b.sq = Math.max(b.sq, Math.min(1, -vn / 900)); }
        }
      }
    }
    for (const b of bodies) walls(g, b);
  }
  merges(g);
}
function walls(g, b) {
  if (b.x - b.r < PX0) { b.x = PX0 + b.r; if (b.vx < 0) b.vx = -b.vx * E; }
  if (b.x + b.r > PX1) { b.x = PX1 - b.r; if (b.vx > 0) b.vx = -b.vx * E; }
  if (b.y + b.r > FLOOR) {
    b.y = FLOOR - b.r;
    if (b.vy > 0) {
      if (b.vy > 300) { b.sq = Math.min(1, b.vy / 900); g.events.push({ k: 'thud', v: b.vy, x: b.x, r: b.r }); }
      b.vy = -b.vy * E;
    }
    b.vx *= 0.985;
  }
}
function merges(g) {
  const bodies = g.bodies;
  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i];
    if (a.dead) continue;
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j];
      if (b.dead || b.lv !== a.lv) continue;
      const dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r + 1;
      if (dx * dx + dy * dy > rr * rr) continue;
      a.dead = b.dead = true;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      g.chain = g.chainT > 0 ? g.chain + 1 : 1; g.chainT = 0.7;
      const mult = 1 + g.cfg.chainStep * (g.chain - 1);
      // Two trolls in one barn never fit, so the party starts with the first troll (SM-03).
      if (a.lv === TOP) {
        const p = Math.round(g.cfg.fest * mult);
        g.score += p; g.fests++;
        g.events.push({ k: 'fest', p, x: mx, y: my });
        break;
      }
      const lv = a.lv + 1, p = Math.round(g.cfg.points[lv] * mult);
      g.score += p;
      const n = addBody(g, lv, mx, my, (a.vx + b.vx) / 2, Math.min(0, (a.vy + b.vy) / 2), 0.001);
      n.pop = 0; n.x = Math.max(PX0 + 1, Math.min(PX1 - 1, n.x));
      g.events.push({ k: 'merge', lv, p, chain: g.chain, x: mx, y: my });
      if (lv === TOP) {
        const f = Math.round(g.cfg.fest * mult);
        g.score += f; g.fests++; g.trolls++; n.party = true;
        g.events.push({ k: 'fest', p: f, x: mx, y: my });
      }
      orderHit(g, lv, mx, my);
      if (lv > g.runTop) { g.runTop = lv; g.events.push({ k: 'top', lv }); }
      break;
    }
  }
  if (bodies.some((b) => b.dead)) g.bodies = bodies.filter((b) => !b.dead);
}

// Advance the round by dt seconds (physics in fixed steps, the rope check, the end).
export function step(g, dt) {
  if (g.over) return;
  if (g.holdIn > 0) g.holdIn -= dt;
  g.chainT -= dt;
  g.acc += dt;
  while (g.acc >= STEP) { physics(g, STEP); g.acc -= STEP; }
  // the party carries the troll off after a moment, so the pen is free again
  for (const b of g.bodies) if (b.party && b.age > PARTY_TIME) { b.dead = true; g.events.push({ k: 'leave', x: b.x, y: b.y, r: b.r }); }
  if (g.bodies.some((b) => b.dead)) g.bodies = g.bodies.filter((b) => !b.dead);
  // full barn: an animal that has settled stays above the rope for 1.5 seconds
  let worst = 0;
  for (const b of g.bodies) {
    if (b.age > SETTLE_AGE && b.y - b.r < LINE) b.overT += dt; else b.overT = 0;
    worst = Math.max(worst, b.overT);
  }
  g.warnT = worst;
  if (worst > WARN_AT) { g.warnBeep -= dt; if (g.warnBeep <= 0) { g.events.push({ k: 'warn' }); g.warnBeep = 0.5; } }
  if (worst > OVER_AFTER) { g.over = true; g.events.push({ k: 'over', gaveUp: false }); }
}

// The biggest animal of the round, also one that was dropped and never merged (SM-09).
export const largest = (g) => g.bodies.reduce((m, b) => Math.max(m, b.lv), g.runTop);

// Hand the queued events to the page (it plays sounds and draws effects) and clear them.
export function takeEvents(g) {
  const ev = g.events;
  g.events = [];
  return ev;
}

// --- the saved round (SM-09): kept when the page is hidden, checked when it is loaded ---
export function snapshot(g) {
  if (g.over) return null;
  return {
    bodies: g.bodies.map((b) => ({ lv: b.lv, x: b.x, y: b.y, vx: b.vx, vy: b.vy, age: b.age, party: !!b.party })),
    score: g.score, runTop: g.runTop, drops: g.drops, cur: g.cur, next: g.next, basket: g.basket, swapped: g.swapped,
    forks: g.forks, order: g.order && { ...g.order }, orders: g.orders, hookX: g.hookX, trolls: g.trolls, fests: g.fests, orderPts: g.orderPts,
  };
}
const int = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
const fin = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
// A clean copy of a saved round, or null when anything in it is off (the page then starts a new round).
export function cleanRun(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.bodies) || raw.bodies.length > 80) return null;
  const bodies = [];
  for (const b of raw.bodies) {
    if (!b || !int(b.lv, 0, TOP) || !fin(b.x, PX0, PX1) || !fin(b.y, -100, FLOOR) || !fin(b.vx, -5000, 5000) || !fin(b.vy, -5000, 5000) || !fin(b.age, 0, 1e5)) return null;
    bodies.push({ lv: b.lv, x: b.x, y: b.y, vx: b.vx, vy: b.vy, age: b.age, party: b.party === true });
  }
  if (!int(raw.score, 0, 1e8) || !int(raw.runTop, 0, TOP) || !int(raw.drops, 0, 1e5) || !int(raw.cur, 0, SPAWN_LEVELS - 1) || !int(raw.next, 0, SPAWN_LEVELS - 1)) return null;
  if (!int(raw.basket, -1, SPAWN_LEVELS - 1) || !int(raw.forks, 0, 3) || !int(raw.orders, 0, 1e5) || typeof raw.swapped !== 'boolean') return null;
  const o = raw.order;
  if (!o || !int(o.lv, 0, TOP) || !int(o.need, 1, 3) || !int(o.have, 0, o.need - 1) || !int(o.left, 1, 200)) return null;
  const n = (v) => (int(v, 0, 1e5) ? v : 0);
  return {
    bodies, score: raw.score, runTop: raw.runTop, drops: raw.drops, cur: raw.cur, next: raw.next, basket: raw.basket, swapped: raw.swapped,
    forks: raw.forks, order: { lv: o.lv, need: o.need, have: o.have, left: o.left }, orders: raw.orders,
    hookX: fin(raw.hookX, PX0, PX1) ? raw.hookX : WW / 2, trolls: n(raw.trolls), fests: n(raw.fests), orderPts: n(raw.orderPts),
  };
}
// Put a clean saved round (from cleanRun) back into a game.
export function restore(g, run) {
  reset(g);
  g.events = [];
  for (const b of run.bodies) {
    const n = addBody(g, b.lv, b.x, b.y, b.vx, b.vy, b.age);
    n.pop = 1; n.party = b.party; n.r = g.rad[b.lv] * (b.age < 0.12 ? 0.6 + 0.4 * (b.age / 0.12) : 1);
  }
  Object.assign(g, {
    score: run.score, runTop: run.runTop, drops: run.drops, cur: run.cur, next: run.next, basket: run.basket, swapped: run.swapped,
    forks: run.forks, order: { ...run.order }, orders: run.orders, hookX: run.hookX, trolls: run.trolls, fests: run.fests, orderPts: run.orderPts,
  });
}

// The record and the largest animal ever bred, kept on the device (ph.stall.v1).
export function cleanSaved(raw) {
  const out = { best: 0, top: 0, intro: false, run: null };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  if (int(raw.best, 0, 1e8)) out.best = raw.best;
  if (int(raw.top, 0, TOP)) out.top = raw.top;
  out.intro = raw.intro === true;
  out.run = cleanRun(raw.run);
  return out;
}
