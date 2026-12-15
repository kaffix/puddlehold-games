// Side jobs with the special vehicles (Nebenjobs, 13.11.2026). Sitting in one of them offers
// its work: drive to the pointer and it starts. Every run pays; after a number of runs the job
// leaves a lasting perk. Mail coach: passengers on time and in one piece; raft: ferry folk along
// the river; ox cart: carry the hurt to the Bader; bailiff's coach: run down a horse thief.
import { G, VILLAGES } from './world.js';
import { finishMission, failMission, roadSpots, deed, KINDS } from './sim.js';

export const SIDE = {
  post: { type: 'fare', runs: 6, perk: 'cartSpeed' },
  raft: { type: 'ferry', runs: 5, perk: 'raftSpeed' },
  oxcart: { type: 'medic', runs: 5, perk: 'hearts' },
  vogt: { type: 'bailiff', runs: 4, perk: 'cool' },
  // Land II: the camel cart takes fares, the dhow ferries, the vizier's elephant hunts thieves
  camcart: { type: 'fare', runs: 6, perk: 'cartSpeed' },
  dhow: { type: 'ferry', runs: 5, perk: 'raftSpeed' },
  elephant: { type: 'bailiff', runs: 4, perk: 'cool' },
  // Land III: the rickshaw takes fares, the sampan ferries, the shogun's carriage hunts thieves
  rickshaw: { type: 'fare', runs: 6, perk: 'cartSpeed' },
  sampan: { type: 'ferry', runs: 5, perk: 'raftSpeed' },
  gissha: { type: 'bailiff', runs: 4, perk: 'cool' },
};
export const PERK = { cartSpeed: 1.15, raftSpeed: 1.5, hearts: 2, cool: 0.6 };
const STOP = { reach: 3, speed: 2 }; // close enough and slow enough to let someone on or off
const BADER = 6; // how close to a village centre the Bader takes the hurt
const BUMP_COST = 4; // taler off the fare for every knock the passengers feel

const d2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const pick = (g, list) => list[Math.floor(g.rand() * list.length)];

/** The job of the vehicle the player sits in, or null. */
export function sideOf(g) {
  const h = g.player.horse;
  return h && SIDE[h.kind] ? SIDE[h.kind] : null;
}

/** A road point between `near` and `far` tiles away. */
function roadPoint(g, near, far) {
  const p = g.player;
  const spots = roadSpots(g.world).filter((s) => { const d = d2(s, p); return d > near * near && d < far * far; });
  return spots.length ? pick(g, spots) : null;
}

/** Water tiles next to a bank that a raft can reach from the player, `near` to `far` away. */
function bankPoint(g, near, far) {
  const w = g.world, p = g.player, W = w.W;
  const wet = (k) => w.ground[k] === G.water || w.bridge[k];
  const start = Math.floor(p.y) * W + Math.floor(p.x);
  if (!wet(start)) return null;
  const seen = new Map([[start, 0]]), queue = [start], out = [];
  while (queue.length) {
    const k = queue.shift(), steps = seen.get(k);
    if (steps > far * 1.6) continue;
    const x = k % W, y = (k - x) / W;
    const dd = (x - p.x) ** 2 + (y - p.y) ** 2;
    if (dd > near * near && dd < far * far && w.ground[k] === G.water && !w.bridge[k]) {
      const bank = [1, -1, W, -W].some((o) => !wet(k + o) && !w.solid[k + o]);
      if (bank) out.push({ x: x + 0.5, y: y + 0.5 });
    }
    for (const o of [1, -1, W, -W]) {
      const n = k + o;
      if (!seen.has(n) && wet(n)) { seen.set(n, steps + 1); queue.push(n); }
    }
  }
  return out.length ? pick(g, out) : null;
}

/** Someone lying hurt not too far off; an idle passer-by is laid down if nobody is. */
function hurtOne(g) {
  const p = g.player;
  let q = g.peasants.find((v) => v.injured);
  if (q) return q;
  const near = g.peasants.filter((v) => !v.horse && d2(v, p) > 15 * 15 && d2(v, p) < 60 * 60);
  if (!near.length) return null;
  q = pick(g, near);
  q.injured = true; q.knocked = 1e6;
  return q;
}

function offer(g, side) {
  const p = g.player, h = p.horse;
  const m = { type: side.type, side: true, kind: h.kind, vehicle: h, stage: 'pickup', offer: true, reward: 0 };
  if (side.type === 'fare') m.target = roadPoint(g, 25, 110);
  else if (side.type === 'ferry') m.target = bankPoint(g, 20, 90);
  else if (side.type === 'medic') { m.who = hurtOne(g); m.target = m.who && { x: m.who.x, y: m.who.y }; }
  else if (side.type === 'bailiff') m.target = roadPoint(g, 30, 50);
  if (!m.target) return null;
  g.mission = m;
  g.events.push({ type: 'side', state: 'offer', mission: m });
  return m;
}

/** The thief for the bailiff: a rider on the road ahead, a little faster than the farmers. */
function thief(g, at) {
  const t = { kind: 'rider', x: at.x, y: at.y, route: at.route, i: at.i + 1, dir: 1, heading: 0, speed: 0, phase: 0, coat: pick(g, ['black', 'chestnut', 'white']), r: 0.42, wait: 0, mark: true, thief: true, speedMul: 1.3 };
  g.travellers.push(t);
  return t;
}

function begin(g, m) {
  const p = g.player;
  m.offer = false;
  if (m.type === 'fare') {
    const to = roadPoint(g, 90, 260);
    if (!to) return;
    const d = Math.hypot(to.x - p.x, to.y - p.y);
    m.stage = 'drop'; m.target = { x: to.x, y: to.y }; m.reward = 25 + Math.round(d / 6); m.until = g.t + Math.round(d / (KINDS.post.road * 1.6)) + 25; m.bumps = 0;
  } else if (m.type === 'ferry') {
    const to = bankPoint(g, 50, 160);
    if (!to) return;
    const d = Math.hypot(to.x - p.x, to.y - p.y);
    m.stage = 'drop'; m.target = to; m.reward = 20 + Math.round(d / 5); m.until = g.t + Math.round(d / 2.2) + 20;
  } else if (m.type === 'medic') {
    g.peasants.splice(g.peasants.indexOf(m.who), 1);
    m.who = null;
    const v = VILLAGES.map((c) => ({ c, d: Math.hypot(c.x - p.x, c.y - p.y) })).filter((o) => o.d > 30).sort((a, b) => a.d - b.d)[0].c;
    const d = Math.hypot(v.x - p.x, v.y - p.y);
    m.stage = 'drop'; m.target = { x: v.x, y: v.y }; m.village = v.name; m.reward = 30 + Math.round(d / 8); m.until = g.t + Math.round(d / 3) + 30;
  } else if (m.type === 'bailiff') {
    const at = roadSpots(g.world).filter((s) => { const dd = d2(s, p); return dd > 18 * 18 && dd < 30 * 30; });
    if (!at.length) return;
    m.thief = thief(g, pick(g, at));
    m.stage = 'chase'; m.target = m.thief; m.reward = 90; m.until = g.t + 100;
  }
  g.events.push({ type: 'side', state: 'start', mission: m });
}

function done(g, m) {
  const side = SIDE[m.kind];
  const pay = Math.max(5, m.reward - (m.bumps || 0) * BUMP_COST);
  g.taler += pay;
  g.side[side.type] = (g.side[side.type] || 0) + 1;
  m.reward = pay;
  finishMission(g);
  if (g.side[side.type] === side.runs) {
    g.perks[side.perk] = true;
    if (side.perk === 'hearts') { g.player.maxHp += PERK.hearts; g.player.hp = g.player.maxHp; }
    g.events.push({ type: 'perk', perk: side.perk });
    deed(g, 'perk', { perk: side.perk });
  }
}

function cancel(g, m) {
  if (m.who) { m.who.injured = false; m.who.knocked = 1; }
  if (m.thief) { m.thief.mark = false; m.thief.thief = false; m.thief.speedMul = 1; }
  if (m.offer) { g.mission = null; return; }
  failMission(g);
}

/** Runs the side jobs: offers one in a job vehicle and drives a running one. True while one is on. */
export function sideStep(g, dt) {
  const p = g.player, h = p.horse, m = g.mission;
  if (m && !m.side) return false;
  if (!m) {
    const side = sideOf(g);
    g.sideWait = Math.max(0, (g.sideWait || 0) - dt);
    if (!side || g.wanted > 0 || g.sideWait > 0 || g.sideOff === h) return false;
    if (!offer(g, side)) g.sideWait = 3;
    return !!g.mission;
  }
  // off the vehicle, or the watch is on you while you only offer: the job is off
  if (h !== m.vehicle || (m.offer && g.wanted > 0)) { cancel(g, m); return true; }
  for (const e of g.events) if (e.type === 'bump' && m.stage === 'drop') m.bumps++;
  if (m.until !== undefined && g.t > m.until) { cancel(g, m); return true; }
  const near = (r) => d2(p, m.target) < r * r && h.speed < STOP.speed;
  if (m.type === 'medic' && m.stage === 'pickup') {
    if (!m.who || !g.peasants.includes(m.who)) { g.mission = null; return true; }
    m.target = { x: m.who.x, y: m.who.y };
  }
  if (m.stage === 'pickup' && near(STOP.reach)) { begin(g, m); return true; }
  if (m.stage === 'drop' && near(m.type === 'medic' ? BADER : STOP.reach)) { done(g, m); g.sideWait = 2; return true; }
  if (m.stage === 'chase') {
    const t = m.thief;
    if (!g.travellers.includes(t) || d2(t, p) > 90 * 90) { cancel(g, m); return true; }
    if (d2(t, p) < 2.4 * 2.4) {
      g.travellers.splice(g.travellers.indexOf(t), 1);
      g.events.push({ type: 'side', state: 'caught', mission: m, at: { x: t.x, y: t.y } });
      done(g, m);
      g.sideWait = 4;
    }
  }
  return true;
}

/** J: decline the offer of this vehicle (until you take another). */
export function declineSide(g) {
  const m = g.mission;
  if (!m || !m.side || !m.offer) return false;
  g.sideOff = m.vehicle;
  g.mission = null;
  return true;
}
