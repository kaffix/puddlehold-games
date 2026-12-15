// Uprisings (Aufstände, 13.11.2026): now and then the farmers of one quarter take up their
// pitchforks against the reeve's watch. Ride over and knock the watch over in the brawl (nobody
// sees who did it): win in time and the quarter is free for a while (no watch on patrol, the
// chase forgets you faster there) and the farmers pay. Left alone, the watch puts it down.
// The brawl is only played out while the thief is near; far off it is just a mark on the map.
import { VILLAGES, districtAt } from './world.js';
import { moveBy, blocked, hurt, makeGuard, makePeasant, deed } from './sim.js';

export const RIOT = {
  first: 240, every: 540, spread: 180, // s until the first one, then between two
  time: 150, need: 7, reward: 120, free: 300,
  rioters: 12, guards: 8, near: 46, radius: 26,
  hitCool: 1.1, rioterHit: 0.4, guardHit: 0.35, down: 4.5, // s knocked out in the brawl
  onThief: 2, thiefReach: 4, // at most two of the watch turn on the thief, and only when he is close
};
const SPEED = { rioter: 3.4, guard: 4 };
const d2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const ang = (dx, dy) => Math.atan2(dx, -dy);

/** True where the quarter has thrown the watch out for now. */
export const isFree = (g, x, y) => !!g.free && (g.free[districtAt(g.world, x, y)] || 0) > g.t;

function spot(g, at, r) {
  for (let i = 0; i < 30; i++) {
    const a = g.rand() * Math.PI * 2, rr = 2 + g.rand() * r;
    const x = at.x + Math.sin(a) * rr, y = at.y - Math.cos(a) * rr;
    if (x > 3 && y > 3 && x < g.world.W - 3 && y < g.world.H - 3 && !blocked(g.world, x, y, 0.45)) return { x, y };
  }
  return null;
}

/** A new uprising in a quarter away from the thief, against the watch. */
export function startRiot(g, d) {
  const p = g.player;
  if (d === undefined) {
    const here = districtAt(g.world, p.x, p.y);
    const options = VILLAGES.map((v, i) => i).filter((i) => i !== here && !isFree(g, VILLAGES[i].x, VILLAGES[i].y));
    d = options[Math.floor(g.rand() * options.length)];
  }
  const v = VILLAGES[d];
  g.riot = { d, x: v.x, y: v.y, until: g.t + RIOT.time, hits: 0, need: RIOT.need, live: false };
  g.events.push({ type: 'riot', state: 'start', d });
  deed(g, 'riot', { d });
  return g.riot;
}

/** The brawl comes to life when the thief is near: farmers with pitchforks against the watch. */
function spawn(g, r) {
  r.live = true;
  for (let i = 0; i < RIOT.rioters; i++) {
    const s = spot(g, r, 7);
    if (s) { const q = makePeasant(g, s.x, s.y, null); q.riot = true; q.home = { x: r.x, y: r.y }; g.peasants.push(q); }
  }
  for (let i = 0; i < RIOT.guards; i++) {
    const s = spot(g, r, 10);
    if (s) { const q = makeGuard(s.x, s.y, false); q.riot = true; q.home = { x: r.x, y: r.y }; g.guards.push(q); }
  }
}
function end(g, r, won) {
  for (const q of g.peasants) if (q.riot) { q.riot = false; q.foe = null; q.home = { x: q.x, y: q.y }; }
  for (const q of g.guards) if (q.riot) { q.riot = false; q.foe = null; q.home = { x: q.x, y: q.y }; }
  if (won) {
    g.free = g.free || {};
    g.free[r.d] = g.t + RIOT.free;
    g.taler += RIOT.reward;
    // the farmers do not give the thief away, and the watch leaves the quarter
    g.guards = g.guards.filter((q) => q.chasing || districtAt(g.world, q.x, q.y) !== r.d);
    deed(g, 'riotWon', { d: r.d });
  }
  g.events.push({ type: 'riot', state: won ? 'won' : 'lost', d: r.d, reward: won ? RIOT.reward : 0 });
  g.riot = null;
  g.riotAt = g.t + (RIOT.every + g.rand() * RIOT.spread) * (g.rules?.riotMul || 1);
}

/** The thief knocked one of the watch over in the brawl. */
export function riotHit(g) {
  const r = g.riot;
  if (!r) return;
  r.hits++;
  g.events.push({ type: 'riot', state: 'hit', hits: r.hits, need: r.need });
  if (r.hits >= r.need) end(g, r, true);
}

/** Walks a brawler to its foe and hits now and then. */
function brawl(g, q, foes, speed, hitChance, dt, onHit) {
  if (q.knocked > 0) { q.knocked = Math.max(0, q.knocked - dt); return; }
  q.hitCool = Math.max(0, (q.hitCool || 0) - dt);
  q.swing = Math.max(0, (q.swing || 0) - dt);
  let foe = q.foe && !q.foe.knocked && foes.includes(q.foe) ? q.foe : null;
  if (!foe) {
    let bd = 18 * 18;
    for (const f of foes) { if (f.knocked) continue; const d = d2(f, q); if (d < bd) { bd = d; foe = f; } }
    q.foe = foe;
  }
  const to = foe || q.home;
  const dx = to.x - q.x, dy = to.y - q.y, d = Math.hypot(dx, dy) || 1;
  q.heading = ang(dx, dy);
  if (d > (foe ? 0.8 : 3)) {
    const s = Math.min(d, speed * dt);
    moveBy(g.world, q, (dx / d) * s, (dy / d) * s);
    q.phase = (q.phase || 0) + s * 0.6;
    q.wait = 0;
    return;
  }
  q.wait = 0.5;
  if (!foe || q.hitCool > 0) return;
  q.hitCool = RIOT.hitCool; q.swing = 0.4;
  if (g.rand() < hitChance) onHit(foe);
}

export function riotStep(g, dt) {
  if (g.riotAt === undefined) g.riotAt = RIOT.first;
  let r = g.riot;
  if (!r) { if (g.t > g.riotAt && g.wanted < 4) startRiot(g); return; }
  const p = g.player;
  if (g.t > r.until) { end(g, r, false); return; }
  const near = d2(p, r) < RIOT.near * RIOT.near;
  if (near && !r.live) spawn(g, r);
  if (!r.live) return;
  r = g.riot;
  const rioters = g.peasants.filter((q) => q.riot), watch = g.guards.filter((q) => q.riot);
  for (const q of rioters) brawl(g, q, watch, SPEED.rioter, RIOT.rioterHit, dt, (f) => { f.knocked = RIOT.down; g.events.push({ type: 'knock', who: 'guard', riot: true }); });
  // the watch goes for the farmers, and a couple of them for the thief when he is in the thick of it
  const open = p.level === 0 && p.air <= 0 && !p.horse;
  let onThief = watch.filter((q) => q.foe === p).length;
  const withThief = [...rioters, p];
  for (const q of watch) {
    const mine = open && d2(q, p) < RIOT.thiefReach ** 2 && (q.foe === p || onThief < RIOT.onThief);
    if (!mine && q.foe === p) { q.foe = null; onThief--; }
    brawl(g, q, mine ? withThief : rioters, SPEED.guard, RIOT.guardHit, dt, (f) => {
      if (f === p) hurt(g, 1, 'guard');
      else { f.knocked = RIOT.down; g.events.push({ type: 'knock', who: 'peasant', riot: true }); }
    });
    if (q.foe === p && mine) onThief = watch.filter((w) => w.foe === p).length;
  }
}

/** The thief's distance to the uprising and what is left of it, for the HUD. */
export function riotInfo(g) {
  const r = g.riot;
  if (!r) return null;
  return { d: r.d, x: r.x, y: r.y, left: Math.max(0, r.until - g.t), hits: r.hits, need: r.need, near: d2(g.player, r) < RIOT.radius * RIOT.radius };
}
