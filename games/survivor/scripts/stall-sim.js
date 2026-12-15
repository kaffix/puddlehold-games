// Bot rounds of Stall-Merge on the real rules (client/stall/rules.js), to tune the radius step and
// the points and to show how often the big animals appear. Run: node scripts/stall-sim.js [rounds] [seed]
// Bots: "random" drops anywhere, "aimed" drops above a matching animal or into the lowest spot,
// "smart" tries ten places on a copy of the barn and keeps the best (a careful player), "+fork" also
// uses the pitchfork when the pile reaches the rope.
import { createGame, mulberry, step, drop, aim, useFork, swapBasket, takeEvents, PX0, PX1, LINE, FLOOR, TOP, TUNE } from '../client/stall/rules.js';

const DT = 1 / 60;
const MAX_DROPS = 600;

// Height of the pile at x: the top of the highest animal covering it (FLOOR when empty).
function surface(g, x, r) {
  let top = FLOOR;
  for (const b of g.bodies) if (Math.abs(b.x - x) < b.r + r * 0.6) top = Math.min(top, b.y - b.r);
  return top;
}
function chooseX(g, bot) {
  const r = g.rad[g.cur], lo = PX0 + r + 1, hi = PX1 - r - 1;
  if (bot === 'random') return lo + g.rng() * (hi - lo);
  // a matching animal: drop right above it (the lowest one first, it is the safest to merge)
  let best = null;
  for (const b of g.bodies) if (b.lv === g.cur && b.age > 0.3 && (!best || b.y > best.y)) best = b;
  if (best) return Math.max(lo, Math.min(hi, best.x + (g.rng() - 0.5) * 6));
  // an animal one level down at the edge of a bigger one tends to build up: otherwise the lowest spot
  let bx = lo, bs = -Infinity;
  for (let x = lo; x <= hi; x += 8) {
    let s = surface(g, x, r);
    // keep small animals next to bigger ones, not on top of them
    for (const b of g.bodies) if (Math.abs(b.x - x) < b.r + r && b.lv === g.cur + 1) s -= 10;
    s += g.rng() * 4;
    if (s > bs) { bs = s; bx = x; }
  }
  return bx;
}
function settle(g, maxT, each = () => {}) {
  let t = 0;
  while (!g.over && t < maxT) {
    step(g, DT); t += DT; each();
    if (g.holdIn <= 0 && g.bodies.every((b) => Math.hypot(b.vx, b.vy) < 40)) break;
  }
}

// A copy to try a drop on: own animals, own random numbers, nothing shared that the drop could change.
function clone(g) {
  return { ...g, bodies: g.bodies.map((b) => ({ ...b })), order: g.order && { ...g.order }, events: [], rng: mulberry(99) };
}
// How good is the barn after a try: points won, minus a price for a high pile, a lot for losing.
function judge(t, before) {
  if (t.over) return -1e6;
  const top = t.bodies.reduce((m, b) => Math.min(m, b.y - b.r), FLOOR);
  const high = Math.max(0, LINE + 90 - top);
  return (t.score - before) - high * 1.2 - t.bodies.length * 0.5;
}
function smartX(g) {
  const r = g.rad[g.cur], lo = PX0 + r + 1, hi = PX1 - r - 1;
  const cands = [];
  for (let i = 0; i < 12; i++) cands.push(lo + (hi - lo) * i / 11);
  for (const b of g.bodies) if (b.lv === g.cur) cands.push(Math.max(lo, Math.min(hi, b.x)));
  let best = cands[0], bv = -Infinity;
  for (const x of cands) {
    const t = clone(g);
    aim(t, x); drop(t, x);
    for (let i = 0; i < 80 && !t.over; i++) step(t, DT); // ~1.3 s
    const v = judge(t, g.score) + g.rng() * 2;
    if (v > bv) { bv = v; best = x; }
  }
  return best;
}
const FORK_BOTS = new Set(['aimed+fork', 'smart+fork']);
function maybeFork(g, bot) {
  if (!FORK_BOTS.has(bot) || g.forks < 1 || g.over) return;
  const top = g.bodies.reduce((m, b) => Math.min(m, b.y - b.r), FLOOR);
  if (top > LINE + 12 && g.warnT < 0.3) return;
  const high = g.bodies.filter((b) => b.y - b.r < LINE + 40).sort((a, b) => a.lv - b.lv)[0];
  if (high) useFork(g, high.x, high.y);
}

// One round; returns what happened. tune overrides the rules' TUNE.
export function playRound(seed, bot = 'aimed', tune = {}) {
  const g = createGame({ rng: mulberry(seed), tune });
  let wasted = 0;
  const smart = bot.startsWith('smart');
  while (!g.over && g.drops < MAX_DROPS) {
    maybeFork(g, bot);
    // the basket: swap when the held animal has no partner but the next one has
    if (bot !== 'random' && !g.swapped && g.holdIn <= 0 && !g.bodies.some((b) => b.lv === g.cur) && g.bodies.some((b) => b.lv === g.next)) swapBasket(g);
    const x = smart ? smartX(g) : chooseX(g, bot);
    aim(g, x);
    if (!drop(g)) { step(g, DT); wasted++; if (wasted > 2000) break; continue; }
    if (bot === 'random') for (let i = 0; i < 24 && !g.over; i++) step(g, DT); // ~0.4 s between drops
    else { settle(g, 2.5, () => maybeFork(g, bot)); }
    takeEvents(g);
  }
  return { score: g.score, drops: g.drops, top: g.runTop, trolls: g.trolls, fests: g.fests, orders: g.orders, orderPts: g.orderPts, gaveUp: g.gaveUp };
}

export function summarize(rows) {
  const n = rows.length, mean = (f) => rows.reduce((s, r) => s + f(r), 0) / n;
  const sorted = rows.map((r) => r.score).sort((a, b) => a - b);
  const share = (lv) => rows.filter((r) => r.top >= lv).length / n;
  return {
    n, drops: mean((r) => r.drops), score: mean((r) => r.score), median: sorted[Math.floor(n / 2)],
    orderShare: mean((r) => r.orderPts) / Math.max(1, mean((r) => r.score)),
    cow: share(6), ox: share(7), furious: share(8), troll: share(9), fest: rows.filter((r) => r.fests > 0).length / n,
  };
}

export function run(rounds, seed0, bots, tune = {}) {
  const out = {};
  for (const bot of bots) {
    const rows = [];
    for (let i = 0; i < rounds; i++) rows.push(playRound(seed0 + i * 7919, bot, tune));
    out[bot] = summarize(rows);
  }
  return out;
}

const pct = (x) => `${Math.round(x * 100)}%`;
function print(label, res) {
  console.log(`\n${label}`);
  for (const [bot, s] of Object.entries(res)) {
    console.log(`  ${bot.padEnd(11)} drops ${s.drops.toFixed(0).padStart(3)}  score ${s.score.toFixed(0).padStart(5)} (median ${s.median})  orders ${pct(s.orderShare)} of score  `
      + `cow ${pct(s.cow)}  ox ${pct(s.ox)}  furious goose ${pct(s.furious)}  troll ${pct(s.troll)}  barn party ${pct(s.fest)}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rounds = Number(process.argv[2]) || 40, seed = Number(process.argv[3]) || 1;
  const bots = (process.env.BOTS || 'random,aimed,smart,smart+fork').split(',');
  // TUNE='{"growth":1.18}' tries one change on top of the current tuning
  const extra = process.env.TUNE ? JSON.parse(process.env.TUNE) : {};
  const label = Object.keys(extra).length ? `tuning ${JSON.stringify(extra)}` : 'current tuning';
  print(`${label}, ${rounds} rounds, seed ${seed}`, run(rounds, seed, bots, extra));
}
export { TOP };
