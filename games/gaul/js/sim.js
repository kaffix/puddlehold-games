// Game rules of the probe: thief on foot or on a horse, peasants, guards with pitchforks,
// wanted level 0..6, the Hehler buys stolen horses and coaches. Hearts, leather vest and
// lives, jumping, riders and coaches on the roads, weapons found lying around (slingshot, crossbow, rotten
// eggs). Nobody bleeds: a hit knocks people over for a while. No DOM: the tests drive it.
import { land as curLand, landNo, setLand } from './lands.js';
import { buildWorld, isSolid, flowField, inRect, START, HEHLERS, PAINTERS, VILLAGES, W, G } from './world.js';
import { walkStride } from './stride.js';
import { sideStep, PERK } from './jobs.js';
import { coupStep } from './coup.js';
import { newGene, hashRand, TRAIT, stableCheck, stable, studStep, newStud } from './stud.js';
import { riotStep, riotHit, isFree } from './riot.js';
import { enableSeats, useSeat, activeSeats, seatOf, nearestSeat, farFromAll, players } from './seats.js';
import { CRAFT } from './fame.js';
import { bandStep } from './band.js';
import { endStep } from './ending.js';
import { partyStep, dropGoose, hitsCarrier, carrySlow } from './party.js';
import { initGangs, membersAmbient, membersStep, gangJob, gangMissionStep, gangMissionFailed, hitBoard, memberHit, jobDone, fenceBonus, owner, boardUp, WATCH, BOSS_PRICE } from './gangs.js';

export const TICK = 1 / 30;
export const SPEED = { foot: 5, walk: 3.5, trot: 7, gallop: 11, guard: 5.2, peasant: 1.6 };
const TURN = { trot: 4.6, gallop: 3.1 }; // rad/s on horseback
export const MAX_WANTED = 6;
export const CHASERS = [0, 2, 3, 5, 7, 9, 12, 15]; // the seventh fork only on a wanted-poster grade (ending.js)
const SIGHT = 13; // tiles a guard or peasant sees
const COOL = 10; // s unseen before the wanted level drops by one
export const PRICE = 60;
// coat colours: '' is the painted bay; rarer coats fetch more at the Hehler
export const COATS = ['', '', 'chestnut', 'dun', 'grey', 'black', 'white'];
export const COAT_PRICE = { '': 60, chestnut: 70, dun: 70, grey: 85, black: 100, white: 120 };
// A coach (with its horse) fetches the most; it is slower and turns wider than a saddle horse.
export const COACH_PRICE = 160;
// Mounts and carts (Fahrzeuge, draft section 4): speed and turn scale the saddle horse's, breath
// how fast it tires, price at the fence. cart: driven from the bench; strong: knocks people over
// already at a trot; balk: now and then stops dead in a gallop; hide: standing still in the hay
// nobody sees you; disguise: in the reeve's coach the watch does not spot you below three forks;
// loot: thaler in the mail sacks; hot: forks for taking it; water: floats on the river only.
export const KINDS = {
  horse: { speed: 1, turn: 1, breath: 1 },
  pony: { speed: 0.84, turn: 1.3, breath: 0.85, price: 45 },
  donkey: { speed: 0.66, turn: 1.1, breath: 0.7, price: 30, balk: true },
  draft: { speed: 0.9, turn: 0.85, breath: 0.45, price: 80, strong: true },
  coach: { speed: 0.75, turn: 0.7, breath: 1, price: COACH_PRICE, cart: true, road: 3.4, weight: 3 },
  oxcart: { speed: 0.42, turn: 0.55, breath: 0, price: 90, cart: true, strong: true, trot: true, road: 2, weight: 2 },
  hay: { speed: 0.68, turn: 0.68, breath: 1, price: 110, cart: true, hide: true, road: 2.8, weight: 2 },
  post: { speed: 0.9, turn: 0.75, breath: 0.9, price: 140, cart: true, loot: 40, road: 3.9, weight: 2 },
  vogt: { speed: 0.82, turn: 0.72, breath: 0.9, price: 220, cart: true, disguise: true, hot: 3, road: 3.4, weight: 1 },
  raft: { speed: 0.42, turn: 0.8, breath: 0, price: 0, water: true, trot: true },
  // Land II (Sultanat): the camel lasts long and walks the sand; the elephant with the vizier's
  // howdah is the land's reeve's coach; the dhow is the river boat.
  camel: { speed: 0.92, turn: 0.9, breath: 0.4, price: 70, sand: true },
  camcart: { speed: 0.7, turn: 0.66, breath: 0.6, price: 120, cart: true, loot: 30, road: 3, weight: 3 },
  elephant: { speed: 0.6, turn: 0.5, breath: 0.3, price: 260, cart: true, strong: true, disguise: true, hot: 3, trot: true, road: 2.4, weight: 1 },
  dhow: { speed: 0.5, turn: 0.75, breath: 0, price: 0, water: true, trot: true },
  // Land III (Shogunat): the rickshaw takes fares, the shogun's ox carriage carries the tax,
  // the sampan is the river boat
  rickshaw: { speed: 0.8, turn: 0.85, breath: 0.7, price: 100, cart: true, loot: 35, road: 3.4, weight: 3 },
  gissha: { speed: 0.62, turn: 0.6, breath: 0.5, price: 240, cart: true, strong: true, disguise: true, hot: 3, trot: true, road: 2.6, weight: 1 },
  sampan: { speed: 0.5, turn: 0.8, breath: 0, price: 0, water: true, trot: true },
};
const carts = () => curLand().carts;
// off the roads a horse sinks into the desert sand, a camel does not
const SAND_DRAG = 0.78;
const onSand = (w, h) => { const k = Math.floor(h.y) * w.W + Math.floor(h.x); return w.ground[k] === G.sand && !w.road[k]; };
export const isBoat = (h) => !!KINDS[h.kind || 'horse'].water;
const kindOf = (h) => KINDS[h.kind || 'horse'];
// a gang boss's own horse (the reward of a boss job): faster, and it tires more slowly
export const BOSS_HORSE = { speed: 1.12, breath: 0.6 };
export const MAX_HP = 10; // five hearts, two points each
export const MAX_ARMOUR = 10;
export const START_LIVES = 3;
export const START_ARROWS = 10;
const SHOVE = { reach: 1.15, cool: 0.55, knock: 2.2 };
const SIGHT_ROOF = 7; // people rarely look up
const JUMP = 0.45; // s in the air
const FALL_HURT = 2;
const GUARD_HIT = 2, GUARD_HIT_COOL = 1;
const RESPAWN = 45; // s until a pickup lies there again
// range in tiles, speed in tiles/s, s between shots, s knocked out, ammo per find and maximum
export const WEAPONS = {
  sling: { speed: 15, range: 9, cool: 0.45, knock: 2.5, find: 20, max: 60 },
  bow: { speed: 22, range: 14, cool: 1.0, knock: 5, find: 8, max: 24 },
  eggs: { speed: 10, range: 7, cool: 0.6, knock: 3, find: 6, max: 18, splash: 1.6 },
};
export const WEAPON_ORDER = ['sling', 'bow', 'eggs'];
export const PAINT_COST = 25;
export const paintCost = (g) => Math.round(PAINT_COST * (craftLv(g, 'schatten') >= 2 ? CRAFT.paint : 1));
const GOLD_REWARD = 25;
// Life around the player only (the island is far too big to simulate everyone): people,
// guards on patrol and geese appear out of sight and vanish again when far behind.
const AMBIENT = { peasants: 36, guards: 5, geese: 6, near: 22, far: 40, gone: 58 };
// Farmers riding and coaches driving along the main roads (13.11.2026), also only around
// the player; pull them off and the horse or the whole coach is yours.
export const TRAVEL = { riders: 5, coaches: 3, near: 26, far: 50, gone: 66, rider: 4.2, coach: 3.4, reach: 2 };

const ang = (dx, dy) => Math.atan2(dx, -dy); // clockwise from north, as the sprites turn
/** The thief's step in one branch of the craft (fame.js), 0 when he has none (guests, classic). */
export const craftLv = (g, b) => (g.craft && g.craft[b]) || 0;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Notes a deed for the crier, the ballad singer and later the Moritaten book. */
export function deed(g, type, data = {}) {
  g.deeds.push({ type, t: g.t, ...data });
  if (g.deeds.length > 60) g.deeds.shift();
}
export function createGame(seed = 7, landNo = 0) {
  const L = setLand(landNo);
  const world = buildWorld(seed, landNo);
  let rnd = seed * 9301 + 49297;
  const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const g = {
    world, rand, t: 0, events: [],
    player: newPlayer(),
    horses: [], peasants: [], guards: [], geese: [], shots: [], splats: [], travellers: [],
    pickups: world.pickups.map((q) => ({ ...q, wait: 0 })),
    wanted: 0, unseen: 0, hitCool: 0, taler: 0, sold: 0, caught: 0, lives: START_LIVES,
    field: null, fieldT: 0, spawnT: 0,
    side: {}, perks: {}, craft: {}, deeds: [], stud: newStud(),
  };
  for (const s of world.horseSpots) addHorse(g, s.x, s.y, s.owner, undefined, L.stable[Math.floor(g.rand() * L.stable.length)]);
  // rafts moored along the banks: the river is the one road the watch cannot follow you on
  for (const s of raftSpots(world)) { const r = addHorse(g, s.x, s.y, false, '', L.boat); r.stolen = true; }
  g.gold = 0; g.mission = null; g.myHorse = null; g.done = 0;
  initGangs(g);
  ambient(g, true);
  travel(g, true);
  membersAmbient(g, true);
  return g;
}

function newPlayer(seat = 0) {
  // in a town of several thieves each starts a step apart at the market
  const ox = seat ? Math.sin(seat * 0.8) * 1.6 : 0, oy = seat ? Math.cos(seat * 0.8) * 1.2 : 0;
  return {
    x: START.x + ox, y: START.y + oy, heading: 0, speed: 0, phase: 0, horse: null, r: 0.3,
    level: 0, air: 0, jx: 0, jy: 0, from: null, hp: MAX_HP, maxHp: MAX_HP, armour: 0,
    // Robin starts with his bow and a few arrows; without ammo he shoves (melee)
    ammo: { sling: 0, bow: START_ARROWS, eggs: 0 }, weapon: 'bow', fireCool: 0, attackT: 0,
  };
}

function freshPlayer(g, seat) {
  const p = newPlayer(seat);
  if (seat && playerBlocked(g, p, p.x, p.y)) unstick(g, p);
  return p;
}

/** Opens the town for more thieves (the host keeps seat 0 and his own stud stays at home). */
export function startSeats(g, name) {
  enableSeats(g, name);
  g.stud = newStud();
  g.horses = g.horses.filter((h) => h.studId === undefined);
}
/** A thief joins: a fresh start at the market, his own purse and three horseshoes. */
export function addSeat(g, i, name) {
  if (!g.seats || g.seats[i]) return false;
  g.seats[i] = {
    name, player: freshPlayer(g, i), wanted: 0, unseen: 0, hitCool: 0, taler: 0, sold: 0, caught: 0, lives: START_LIVES, gold: 0,
    mission: null, myHorse: null, field: null, fieldT: 0, spawnT: 0, refuseT: 0, paintT: 0, perks: {}, craft: {}, side: {}, sideWait: 0, sideOff: null, deeds: [], done: 0,
  };
  g.events.push({ type: 'joined', who: i, name });
  return true;
}
/** A thief leaves: his horse stands where he got off, his chasers give up. */
export function removeSeat(g, i) {
  if (!g.seats || !i || !g.seats[i]) return;
  useSeat(g, 0);
  const s = g.seats[i], h = s.player.horse;
  if (h) { h.rider = false; h.speed = 0; }
  for (const q of g.guards) if (q.chasing && seatOf(q) === i) { q.chasing = false; q.home = { x: q.x, y: q.y }; q.seat = undefined; }
  g.shots = g.shots.filter((x) => seatOf(x) !== i);
  for (const hh of g.horses) if (hh.calledBy === i) hh.called = false;
  g.seats[i] = null;
  g.events.push({ type: 'left', who: i, name: s.name });
}

export function addHorse(g, x, y, owned, coat = COATS[Math.floor(g.rand() * COATS.length)], kind = 'horse') {
  const h = { x, y, heading: g.rand() * 6.28, speed: 0, phase: 0, rider: false, stolen: false, ownerSpot: owned, r: 0.42, stamina: 100, bump: 0, coat, kind, coach: !!KINDS[kind].cart };
  // genes come from their own generator, so the world's random sequence stays as it was
  h.gene = newGene(hashRand((g.geneN = (g.geneN || 0) + 1) * 977 + Math.floor(x) * 31 + Math.floor(y)));
  g.horses.push(h);
  return h;
}
/** Water tiles next to the bank, a good way apart: where the rafts lie. */
function raftSpots(w) {
  const out = [];
  for (let y = 8; y < w.H - 8; y += 5) for (let x = 8; x < w.W - 8; x += 5) {
    const k = y * w.W + x;
    if (w.ground[k] !== G.water || !w.zone[k]) continue;
    const bank = [[2, 0], [-2, 0], [0, 2], [0, -2]].some(([i, j]) => !w.solid[(y + j) * w.W + x + i]);
    if (!bank || out.some((o) => (o.x - x) ** 2 + (o.y - y) ** 2 < 140 * 140)) continue;
    out.push({ x: x + 0.5, y: y + 0.5 });
  }
  return out;
}
/** Everybody a shot, a shove or a galloping horse can knock over. */
const people = (g) => [...g.peasants, ...g.guards, ...g.members];
function peasant(g, x, y, horse) {
  return { x, y, home: { x, y }, heading: g.rand() * 6.28, phase: 0, tx: x, ty: y, wait: g.rand() * 3, horse, knocked: 0, r: 0.28 };
}
function guard(x, y, chasing) {
  return { x, y, heading: 0, phase: 0, chasing, tx: x, ty: y, wait: 0, knocked: 0, r: 0.3, stuck: 0, hitCool: 0 };
}
export const makeGuard = guard, makePeasant = peasant;
function freeSpot(g, x0, y0, x1, y1, tries = 200) {
  for (let i = 0; i < tries; i++) {
    const x = x0 + g.rand() * (x1 - x0), y = y0 + g.rand() * (y1 - y0);
    if (!blocked(g.world, x, y, 0.45)) return { x, y };
  }
  return null;
}

/** Keeps people, patrols and geese around the player; `fill` places them all at once. */
function ambient(g, fill) {
  const p = g.player, A = AMBIENT, w = g.world;
  // with several thieves: gone only when far from all of them, counted around this one
  const far = g.seats ? (q) => farFromAll(g, q, A.gone) : (q) => (q.x - p.x) ** 2 + (q.y - p.y) ** 2 > A.gone * A.gone;
  const count = (list) => (g.seats ? list.filter((q) => (q.x - p.x) ** 2 + (q.y - p.y) ** 2 < A.far * A.far).length : list.length);
  g.peasants = g.peasants.filter((q) => !far(q) || q.injured || q.riot);
  g.guards = g.guards.filter((q) => q.chasing || q.riot || !far(q));
  g.geese = g.geese.filter((q) => !far(q));
  const spot = (town) => {
    for (let i = 0; i < 12; i++) {
      const a = g.rand() * Math.PI * 2, r = (fill ? 3 : A.near) + g.rand() * (A.far - (fill ? 3 : A.near));
      const x = p.x + Math.sin(a) * r, y = p.y - Math.cos(a) * r;
      if (x < 3 || y < 3 || x > w.W - 3 || y > w.H - 3 || blocked(w, x, y, 0.45)) continue;
      if (town && !w.zone[Math.floor(y) * w.W + Math.floor(x)] && g.rand() < 0.85) continue;
      return { x, y };
    }
    return null;
  };
  // owners stand by their horses
  for (const h of g.horses) {
    if (!h.ownerSpot || h.stolen || (h.owner && g.peasants.includes(h.owner))) continue;
    if ((h.x - p.x) ** 2 + (h.y - p.y) ** 2 > A.far * A.far) continue;
    h.owner = peasant(g, h.x + 1.2, h.y + 0.5, h);
    g.peasants.push(h.owner);
  }
  for (let n = 0; count(g.peasants) < A.peasants && n < (fill ? 200 : 2); n++) { const s = spot(true); if (s) g.peasants.push(peasant(g, s.x, s.y, null)); }
  // a quarter that threw the watch out after an uprising gets no patrols for a while
  for (let n = 0; count(g.guards.filter((q) => !q.chasing && !q.riot)) < Math.round(A.guards * (g.rules?.patrol ?? 1)) && n < (fill ? 50 : 1); n++) { const s = spot(true); if (s && !isFree(g, s.x, s.y)) g.guards.push(guard(s.x, s.y, false)); }
  for (let n = 0; count(g.geese) < A.geese && n < (fill ? 50 : 1); n++) {
    const s = spot(false);
    if (s) g.geese.push({ x: s.x, y: s.y, home: { x: s.x, y: s.y }, heading: g.rand() * 6.28, phase: 0, tx: s.x, ty: s.y, r: 0.2, wait: 0, knocked: 0 });
  }
}

// points along the main roads every few tiles, where riders and coaches can turn up
export function roadSpots(w) {
  if (w.roadSpots) return w.roadSpots;
  const out = [];
  for (const route of w.routes || []) {
    for (let i = 0; i + 1 < route.length; i++) {
      const [ax, ay] = route[i], [bx, by] = route[i + 1], n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 4));
      for (let s = 0; s < n; s++) out.push({ route, i, x: ax + ((bx - ax) * s) / n + 0.5, y: ay + ((by - ay) * s) / n + 0.5 });
    }
  }
  return (w.roadSpots = out);
}
function travel(g, fill) {
  const p = g.player, A = TRAVEL;
  g.travellers = g.travellers.filter((t) => t.mark || (g.seats ? !farFromAll(g, t, A.gone) : dist2(t, p) < A.gone * A.gone));
  const spots = roadSpots(g.world).filter((s) => { const d = dist2(s, p); return d < A.far * A.far && d > (fill ? 64 : A.near * A.near); });
  if (!spots.length) return;
  // the carts on the road: coaches most, the reeve's coach seldom
  const bag = carts().flatMap((k) => new Array(KINDS[k].weight).fill(k));
  for (const group of ['rider', 'cart']) {
    const want = group === 'rider' ? A.riders : A.coaches;
    for (let n = 0; g.travellers.filter((t) => (t.kind === 'rider') === (group === 'rider') && !t.mark && (!g.seats || dist2(t, p) < A.far * A.far)).length < want && n < (fill ? 20 : 1); n++) {
      const s = spots[Math.floor(g.rand() * spots.length)];
      if (g.travellers.some((t) => dist2(t, s) < 36)) continue;
      const dir = g.rand() < 0.5 ? 1 : -1;
      const kind = group === 'rider' ? 'rider' : bag[Math.floor(g.rand() * bag.length)];
      const coat = kind === 'coach' ? 'grey' : kind === 'rider' && landNo() === 0 ? COATS[Math.floor(g.rand() * COATS.length)] : '';
      g.travellers.push({ kind, x: s.x, y: s.y, route: s.route, i: dir > 0 ? s.i + 1 : s.i, dir, heading: 0, speed: 0, phase: 0, coat, r: 0.42, wait: 0 });
    }
  }
}
function travelStep(g, t, dt) {
  if (t.wait > 0) { t.wait -= dt; t.speed = 0; return; }
  const [tx, ty] = t.route[t.i];
  const dx = tx + 0.5 - t.x, dy = ty + 0.5 - t.y, d = Math.hypot(dx, dy);
  if (d < 0.6) {
    t.i += t.dir;
    if (t.i < 0 || t.i >= t.route.length) { t.dir = -t.dir; t.i += 2 * t.dir; t.wait = 1 + g.rand() * 2; }
    return;
  }
  t.heading = ang(dx, dy);
  // they stop for whoever stands in the road
  const ax = t.x + Math.sin(t.heading) * 1.6, ay = t.y - Math.cos(t.heading) * 1.6;
  for (const [, q] of g.seats ? players(g) : [[0, g.player]]) if ((ax - q.x) ** 2 + (ay - q.y) ** 2 < 1.4) { t.speed = 0; return; }
  const sp = (t.kind === 'rider' ? TRAVEL.rider : KINDS[t.kind].road) * (t.speedMul || 1);
  const s = Math.min(d, sp * dt);
  t.x += (dx / d) * s; t.y += (dy / d) * s; t.speed = sp;
  t.phase = walkStride(t.phase, s, dt, SPEED.trot);
}
/** A rider or coach within reach of the player on foot, or null. */
export function nearestTraveller(g, max = TRAVEL.reach) {
  let best = null, bd = max * max;
  for (const t of g.travellers) { const d = dist2(t, g.player); if (d < bd) { bd = d; best = t; } }
  return best;
}
// pull the farmer off: he lands on his back, the horse (or the coach) is yours, and he tells
function rob(g, t) {
  const p = g.player;
  g.travellers.splice(g.travellers.indexOf(t), 1);
  const kind = t.kind === 'rider' ? 'horse' : t.kind;
  const h = { x: t.x, y: t.y, heading: t.heading, speed: 0, phase: 0, rider: true, stolen: true, ownerSpot: false, r: 0.42, stamina: 100, bump: 0, coat: t.coat, kind, coach: kind !== 'horse', mark: t.mark };
  g.horses.push(h);
  const side = h.heading - Math.PI / 2;
  const v = peasant(g, t.x, t.y, null);
  moveBy(g.world, v, Math.sin(side) * 1.1, -Math.cos(side) * 1.1);
  v.knocked = 2.5;
  g.peasants.push(v);
  p.horse = h; p.x = h.x; p.y = h.y; p.heading = h.heading;
  raise(g, KINDS[kind].hot || 1, 'robbery');
  if (KINDS[kind].loot) { g.taler += KINDS[kind].loot; g.events.push({ type: 'mail', taler: KINDS[kind].loot }); }
  g.events.push({ type: 'steal', robbed: t.kind });
  deed(g, 'rob', { kind });
  return 'rob';
}

export function blocked(world, x, y, r) {
  return isSolid(world, x - r, y - r) || isSolid(world, x + r, y - r) || isSolid(world, x - r, y + r) || isSolid(world, x + r, y + r);
}
/** Move with tile collision, x and y separately so figures slide along walls. Returns true when hit. */
export function moveBy(world, e, dx, dy) {
  let hit = false;
  if (!blocked(world, e.x + dx, e.y, e.r)) e.x += dx; else hit = true;
  if (!blocked(world, e.x, e.y + dy, e.r)) e.y += dy; else hit = true;
  return hit;
}

// A ridden horse leaps low things (barrels, crates, fences, troughs) in its stride and is
// nudged round the corner of a wall it only clips, so the ride does not snag on small props.
function rideFree(world, x, y, r) {
  for (const [cx, cy] of [[x - r, y - r], [x + r, y - r], [x - r, y + r], [x + r, y + r]]) {
    const tx = Math.floor(cx), ty = Math.floor(cy);
    if (tx < 0 || ty < 0 || tx >= world.W || ty >= world.H) return false;
    const k = ty * world.W + tx;
    if (world.solid[k] && !world.low[k]) return false;
  }
  return true;
}
/** A raft moves on open water and under the bridges, nowhere else. */
function floatBy(world, h, dx, dy) {
  const wet = (x, y) => {
    for (const [cx, cy] of [[x - 0.4, y - 0.4], [x + 0.4, y - 0.4], [x - 0.4, y + 0.4], [x + 0.4, y + 0.4]]) {
      const k = Math.floor(cy) * world.W + Math.floor(cx);
      if (world.ground[k] !== G.water && !world.bridge[k]) return false;
    }
    return true;
  };
  if (wet(h.x + dx, h.y)) h.x += dx;
  if (wet(h.x, h.y + dy)) h.y += dy;
}
export function rideBy(world, h, dx, dy) {
  const free = (x, y) => rideFree(world, x, y, h.r);
  const nudge = (ax, ay, nx, ny) => {
    for (const s of [1, -1]) {
      if (free(h.x + ax + nx * s, h.y + ay + ny * s) && free(h.x + nx * s, h.y + ny * s)) { h.x += ax + nx * s; h.y += ay + ny * s; return true; }
    }
    return false;
  };
  if (dx && !free(h.x + dx, h.y)) nudge(dx, 0, 0, Math.abs(dx) * 0.9 + 0.03); else h.x += dx;
  if (dy && !free(h.x, h.y + dy)) nudge(0, dy, Math.abs(dy) * 0.9 + 0.03, 0); else h.y += dy;
}

const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const tileAt = (w, x, y) => Math.floor(y) * w.W + Math.floor(x);

/** May the thief stand on tile (tx, ty)? Roof level: roofs and stairs; in the air anything
 *  inside the map. Ground: free tiles, low props while in the air, a roof from a stair. */
function tileOk(g, p, tx, ty) {
  const w = g.world;
  if (tx < 1 || ty < 1 || tx >= w.W - 1 || ty >= w.H - 1) return false;
  const k = ty * w.W + tx;
  if (p.level === 1) return p.air > 0 || w.roof[k] === 1 || w.stair[k] === 1;
  if (!w.solid[k]) return true;
  if (p.air > 0 && w.low[k]) return true;
  return w.roof[k] === 1 && w.stair[tileAt(w, p.x, p.y)] === 1;
}
function playerBlocked(g, p, x, y) {
  const r = p.r;
  return !tileOk(g, p, Math.floor(x - r), Math.floor(y - r)) || !tileOk(g, p, Math.floor(x + r), Math.floor(y - r))
    || !tileOk(g, p, Math.floor(x - r), Math.floor(y + r)) || !tileOk(g, p, Math.floor(x + r), Math.floor(y + r));
}
function movePlayer(g, p, dx, dy) {
  if (!playerBlocked(g, p, p.x + dx, p.y)) p.x += dx;
  if (!playerBlocked(g, p, p.x, p.y + dy)) p.y += dy;
}

export function nearestHorse(g, max = 1.4) {
  let best = null, bd = max * max;
  for (const h of g.horses) {
    if (h.rider) continue;
    // a raft lies off the bank: it can be boarded from a little further away
    const d = dist2(h, g.player) * (isBoat(h) ? 0.4 : 1);
    if (d < bd) { bd = d; best = h; }
  }
  return best;
}

export function raise(g, by, why) {
  const before = g.wanted;
  g.wanted = Math.min(g.rules?.maxWanted || MAX_WANTED, Math.max(g.wanted, 1) + (g.wanted ? by : by - 1));
  g.unseen = 0;
  if (g.wanted !== before) g.events.push({ type: 'wanted', level: g.wanted, why });
}

/** Standing still in the hay wagon nobody sees you; in the reeve's coach the watch takes you
 *  for the reeve's man while it is not yet out in force. */
const hidden = (g) => { const h = g.player.horse; return !!h && kindOf(h).hide && h.speed < 0.3; };
const disguised = (g) => { const h = g.player.horse; return !!h && kindOf(h).disguise && g.wanted < 3; };
function witnesses(g, at, theft) {
  if (hidden(g)) return false;
  // night, fog and rain shorten the sight (weather.js sets sightMul); light fingers steal unseen
  const r2 = (SIGHT * (g.sightMul || 1) * (theft && craftLv(g, 'finger') >= 1 ? CRAFT.quiet : 1)) ** 2;
  const folk = !(theft && craftLv(g, 'finger') >= 3) && !g.rules?.folkQuiet;
  return (folk && g.peasants.some((p) => !p.knocked && dist2(p, at) < r2)) || g.guards.some((q) => !q.knocked && dist2(q, at) < r2);
}

/** E / action button: mount the nearest free horse or get off the one you ride. */
export function action(g) {
  const p = g.player;
  if (p.horse) {
    const h = p.horse;
    const stud = stableCheck(g, h);
    h.rider = false; h.speed = 0;
    p.horse = null;
    // step off to the left of the horse, or wherever there is room (off a raft: onto the bank)
    out: for (const r of isBoat(h) ? [1, 1.6, 2.2, 2.8] : [0.9]) {
      for (const side of [-Math.PI / 2, Math.PI / 2, Math.PI, 0, -Math.PI / 4, Math.PI / 4, -3 * Math.PI / 4, 3 * Math.PI / 4]) {
        const a = h.heading + side;
        const x = h.x + Math.sin(a) * r, y = h.y - Math.cos(a) * r;
        if (!blocked(g.world, x, y, p.r)) { p.x = x; p.y = y; break out; }
      }
    }
    if (isBoat(h) && blocked(g.world, p.x, p.y, p.r)) { h.rider = true; p.horse = h; return null; } // no bank in reach
    g.events.push({ type: 'dismount' });
    if (stud === 'ok') { stable(g, h); return 'stable'; }
    if (stud) g.events.push({ type: 'stud', what: stud });
    return 'dismount';
  }
  if (p.level === 1 || p.air > 0) return null;
  const h = nearestHorse(g);
  if (!h) { const t = nearestTraveller(g); return t ? rob(g, t) : null; }
  h.rider = true;
  p.horse = h; p.x = h.x; p.y = h.y; p.heading = h.heading;
  if (!h.stolen) {
    h.stolen = true;
    if (witnesses(g, h, true)) raise(g, 1, 'theft');
    g.events.push({ type: 'steal' });
    return 'steal';
  }
  g.events.push({ type: 'mount' });
  return 'mount';
}

/** Space on foot: a short hop over troughs, fences and crates, or from roof to roof. */
export function jump(g) {
  const p = g.player;
  if (p.horse || p.air > 0) return false;
  const s = p.speed > 0.5 ? SPEED.foot * 1.2 : 0;
  p.air = JUMP; p.jx = Math.sin(p.heading) * s; p.jy = -Math.cos(p.heading) * s;
  p.from = { x: p.x, y: p.y, level: p.level };
  g.events.push({ type: 'jump' });
  return true;
}

/** Shoot or throw the current weapon, at `aim` (radians clockwise from north) or ahead. */
export function fire(g, aim) {
  const p = g.player;
  const kind = p.weapon;
  if (p.fireCool > 0) return false;
  const a = aim ?? p.heading;
  if (!kind || p.ammo[kind] <= 0) return shove(g, a);
  const wp = WEAPONS[kind];
  if (!p.horse) p.heading = a;
  p.ammo[kind]--; p.fireCool = wp.cool; p.attackT = 0.35;
  g.shots.push({ kind, x: p.x + Math.sin(a) * 0.5, y: p.y - Math.cos(a) * 0.5, vx: Math.sin(a) * wp.speed, vy: -Math.cos(a) * wp.speed, left: wp.range, level: p.level, heading: a, seat: g.seatNo });
  if (p.ammo[kind] === 0) p.weapon = WEAPON_ORDER.find((k) => p.ammo[k] > 0) || null;
  g.events.push({ type: 'fire', kind });
  return true;
}

/** Aim help for touch play: the angle to the nearest standing guard roughly ahead (chasers
 *  first), within the armed weapon's range, else null so the shot goes straight ahead. */
export function autoAim(g, cone = 1.25) {
  const p = g.player;
  const range = p.weapon && p.ammo[p.weapon] > 0 ? WEAPONS[p.weapon].range : SHOVE.reach + 1;
  let best = null, bs = Infinity;
  for (const q of g.guards) {
    if (q.knocked) continue;
    const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
    if (d > range || d < 1e-3) continue;
    const a = Math.atan2(dx, -dy);
    const off = Math.abs(((a - p.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    if (off > cone) continue;
    const score = d * (q.chasing ? 0.5 : 1) + off * 2;
    if (score < bs) { bs = score; best = a; }
  }
  return best;
}

/** No ammo: a shove (or on horseback a kick) knocks over whoever stands right in front. */
function shove(g, a) {
  const p = g.player;
  if (!p.horse) p.heading = a;
  p.fireCool = SHOVE.cool; p.attackT = 0.35;
  const reach = SHOVE.reach + (p.horse ? 0.4 : 0);
  let best = null, bd = reach * reach;
  for (const q of people(g)) {
    if (q.knocked) continue;
    const d = dist2(q, p);
    if (d > bd || Math.abs(wrap(ang(q.x - p.x, q.y - p.y) - a)) > 1.1) continue;
    best = q; bd = d;
  }
  // party mode: a shove at the thief who carries the golden goose makes him drop it
  if (hitsCarrier(g, p.x + Math.sin(a) * reach * 0.6, p.y - Math.cos(a) * reach * 0.6, reach * 0.75)) {
    g.events.push({ type: 'shove', hit: true });
    dropGoose(g, g.seatNo ?? 0);
    return true;
  }
  g.events.push({ type: 'shove', hit: !!best });
  if (!best) {
    // a kick at a notice board tears it down
    const b = g.world.boards.find((q) => dist2(q, p) < 2 * 2 && Math.abs(wrap(ang(q.x - p.x, q.y - p.y) - a)) < 1.3);
    if (b) hitBoard(g, b);
    return true;
  }
  knock(g, best, SHOVE.knock, best);
  moveBy(g.world, best, Math.sin(a) * 0.6, -Math.cos(a) * 0.6);
  // light fingers: a shoved passer-by loses his purse on the way down (once)
  if (craftLv(g, 'finger') >= 2 && !p.horse && g.peasants.includes(best) && !best.picked && !best.riot) {
    best.picked = true;
    const [lo, hi] = CRAFT.pick, pay = lo + Math.floor(g.rand() * (hi - lo + 1));
    g.taler += pay;
    g.events.push({ type: 'pick', pay });
  }
  return true;
}

/** Q / Tab: next weapon that has ammo. */
export function cycleWeapon(g) {
  const p = g.player;
  const have = WEAPON_ORDER.filter((k) => p.ammo[k] > 0);
  if (!have.length) { p.weapon = null; return null; }
  p.weapon = have[(have.indexOf(p.weapon) + 1) % have.length];
  return p.weapon;
}

/** Damage to the thief: the vest takes it first; no hearts left = caught. */
export function hurt(g, n, why) {
  const p = g.player;
  const a = Math.min(p.armour, n);
  p.armour -= a; p.hp -= n - a;
  g.events.push({ type: 'hurt', why });
  if (p.hp <= 0) caught(g);
}

/** One fixed step. input: { x, y } direction (-1..1), run: bool. */
export function step(g, input, dt = TICK) {
  g.t += dt;
  g.events.length = 0;
  if (g.seats) { multiStep(g, input, dt); return; }
  playerStep(g, input, dt);
  worldStep(g, dt);
}

/** One thief's part of a step: moving, the Hehler, the painter, the called horse, the jobs. */
function playerStep(g, input, dt) {
  const p = g.player, w = g.world;
  p.fireCool = Math.max(0, p.fireCool - dt);
  p.attackT = Math.max(0, (p.attackT || 0) - dt);
  g.hitCool = Math.max(0, g.hitCool - dt);
  const ix = input.x || 0, iy = input.y || 0, il = Math.hypot(ix, iy);
  if (p.horse) rideStep(g, p.horse, ix, iy, il, input.run, dt);
  else footStep(g, p, ix, iy, il, dt);

  // Hehler: a stolen horse brought in without guards on your heels is sold
  const h = p.horse;
  const hehler = h && HEHLERS.find((r) => inRect(r, p.x, p.y));
  if (h && hehler && h.speed < 3 && !isBoat(h) && h.studId === undefined && !(h.mark && g.mission?.type === 'coup')) {
    if (g.wanted === 0) {
      let price = Math.round((h.boss !== undefined || h.bossOf !== undefined ? BOSS_PRICE : kindOf(h).price || COAT_PRICE[h.coat || '']) * fenceBonus(g, hehler)), bonus = 0;
      const m = g.mission;
      const here = m && m.at === HEHLERS.indexOf(hehler);
      if (here && ((m.type === 'order' && m.coat === (h.coat || '')) || (m.type === 'fetch' && m.horse === h))) { bonus = m.reward; price += bonus; finishMission(g); }
      g.taler += price; g.sold++;
      if (g.myHorse === h) g.myHorse = null;
      g.horses.splice(g.horses.indexOf(h), 1);
      p.horse = null; p.speed = 0;
      g.events.push({ type: 'sold', price, bonus, coat: h.coat || '', kind: h.kind || 'horse' });
      deed(g, 'sold', { coat: h.coat || '', kind: h.kind, price });
      respawnHorse(g);
    } else if (!g.refuseT || g.t - g.refuseT > 4) {
      g.refuseT = g.t;
      g.events.push({ type: 'refuse' });
    }
  }

  // flow field toward the player for the guards (every 0.4 s)
  g.fieldT -= dt;
  if (g.fieldT <= 0) { g.field = flowField(w, p.x, p.y, 70, g.field); g.fieldT = 0.4; }

  // paint shop: a new coat, and the watch loses the scent
  const painter = h && PAINTERS.find((r) => inRect(r, p.x, p.y));
  if (painter && h.speed < 4 && h.stolen && (!g.paintT || g.t - g.paintT > 6)) {
    g.paintT = g.t;
    if (g.taler >= paintCost(g)) {
      g.taler -= paintCost(g);
      const old = h.coat || '';
      const others = COATS.filter((c) => c !== old);
      // with an order on the board the painter knows which coat the buyer wants
      const want = g.mission && g.mission.type === 'order' && g.mission.coat !== old ? g.mission.coat : null;
      // a coach only gets a new coat of paint on the box, the grey stays
      if ((h.kind || 'horse') === 'horse') h.coat = want || others[Math.floor(g.rand() * others.length)];
      if (g.wanted) { g.wanted = 0; g.unseen = 0; g.events.push({ type: 'wanted', level: 0, why: 'paint' }); }
      const rec = h.studId !== undefined && g.stud.horses.find((r) => r.id === h.studId);
      if (rec) rec.coat = h.coat;
      g.events.push({ type: 'painted', coat: h.coat });
    } else g.events.push({ type: 'poor', cost: paintCost(g) });
  }
  if (p.horse) g.myHorse = p.horse;
  for (const hh of g.horses) if (hh.called && !hh.rider && (hh.calledBy ?? 0) === (g.seatNo ?? 0)) callStep(g, hh, dt);
  if (!coupStep(g) && !sideStep(g, dt) && !gangMissionStep(g, dt)) missionStep(g, dt);
}

/** The town's part of a step, around the one thief. */
function worldStep(g, dt) {
  studStep(g, dt, addHorse);
  bandStep(g, dt);
  endStep(g, dt);
  g.ambT = (g.ambT || 0) - dt;
  if (g.ambT <= 0) { ambient(g, false); travel(g, false); membersAmbient(g, false); g.ambT = 0.5; }
  for (const t of g.travellers) travelStep(g, t, dt);
  shotsStep(g, dt);
  pickupStep(g, dt, true);
  for (const s of g.splats) s.t -= dt;
  if (g.splats.length && g.splats[0].t <= 0) g.splats.shift();
  for (const q of g.peasants) if (!q.riot) peasantStep(g, q, dt);
  for (const q of g.guards) if (!q.riot) guardStep(g, q, dt);
  riotStep(g, dt);
  for (const q of g.geese) gooseStep(g, q, dt);
  membersStep(g, dt);
  wantedStep(g, dt);
}

// ---------- several thieves in one town (Mehrspieler, seats.js) ----------
// Each thief's own state (purse, forks, job, flow field ...) is swapped into g before his part
// runs, so the rules above stay written for one thief. Chasing guards and shots belong to the
// thief they are after or came from; everything else runs in the context of the nearest thief.
function multiStep(g, inputs, dt) {
  const seats = activeSeats(g);
  for (const i of seats) { useSeat(g, i); playerStep(g, inputs[i] || {}, dt); }
  useSeat(g, 0);
  studStep(g, dt, addHorse);
  g.ambT = (g.ambT || 0) - dt;
  if (g.ambT <= 0) {
    for (const i of seats) { useSeat(g, i); ambient(g, false); travel(g, false); membersAmbient(g, false); }
    g.ambT = 0.5;
  }
  for (const t of g.travellers) travelStep(g, t, dt);
  for (const i of seats) { useSeat(g, i); shotsStep(g, dt); pickupStep(g, dt, i === seats[0]); }
  for (const s of g.splats) s.t -= dt;
  if (g.splats.length && g.splats[0].t <= 0) g.splats.shift();
  for (const q of g.peasants) if (!q.riot) peasantStep(g, q, dt);
  for (const q of g.guards) {
    if (q.riot) continue;
    if (q.chasing) useSeat(g, seatOf(q));
    guardStep(g, q, dt);
  }
  if (g.riot) useSeat(g, nearestSeat(g, g.riot));
  riotStep(g, dt);
  for (const q of g.geese) gooseStep(g, q, dt);
  membersStep(g, dt);
  for (const i of seats) { useSeat(g, i); wantedStep(g, dt); }
  useSeat(g, 0);
  partyStep(g, dt);
}

function footStep(g, p, ix, iy, il, dt) {
  const x0 = p.x, y0 = p.y;
  if (p.air > 0) {
    // in the air: keep the take-off speed, steer a little
    movePlayer(g, p, p.jx * dt + (il > 0.05 ? ix / il : 0) * 1.2 * dt, p.jy * dt + (il > 0.05 ? iy / il : 0) * 1.2 * dt);
    p.air -= dt;
    if (p.air <= 0) land(g, p);
  } else if (il > 0.05) {
    const s = SPEED.foot * Math.min(1, il) * carrySlow(g);
    movePlayer(g, p, (ix / il) * s * dt, (iy / il) * s * dt);
    p.heading = ang(ix, iy);
  }
  const moved = Math.hypot(p.x - x0, p.y - y0);
  p.speed = moved / dt;
  if (p.air <= 0 && moved > 0) p.phase = walkStride(p.phase, moved, dt, SPEED.foot);
  // up or down the outside stairs
  const w = g.world, k = tileAt(w, p.x, p.y);
  if (p.level === 0 && p.air <= 0 && w.roof[k]) { p.level = 1; g.events.push({ type: 'climb' }); }
  else if (p.level === 1 && p.air <= 0 && w.stair[k] && !w.roof[k]) p.level = 0;
}

function land(g, p) {
  p.air = 0;
  const w = g.world;
  const k = tileAt(w, p.x, p.y);
  if (p.level === 1 && !w.roof[k] && !w.stair[k]) {
    // jumped off the roof: down on the street, a heart lost
    p.level = 0;
    if (playerBlocked(g, p, p.x, p.y)) unstick(g, p);
    g.events.push({ type: 'fall' });
    hurt(g, FALL_HURT, 'fall');
    return;
  }
  // landed on a barrel or a fence: back to where the jump started
  if (playerBlocked(g, p, p.x, p.y) && p.from) { p.x = p.from.x; p.y = p.from.y; p.level = p.from.level; }
}

function unstick(g, p) {
  for (let r = 1; r <= 4; r++) {
    for (let a = 0; a < 8; a++) {
      const x = p.x + Math.sin(a * Math.PI / 4) * r * 0.7, y = p.y - Math.cos(a * Math.PI / 4) * r * 0.7;
      if (!playerBlocked(g, p, x, y)) { p.x = x; p.y = y; return; }
    }
  }
}

function rideStep(g, h, ix, iy, il, run, dt) {
  const p = g.player, K = kindOf(h);
  // the donkey: now and then it stops dead in the middle of a gallop
  const gene = h.gene || {}, trait = gene.trait;
  if ((K.balk || trait === 'dickkopf') && craftLv(g, 'fluester') < 2) {
    h.balkT = (h.balkT ?? 6 + g.rand() * 6) - dt * (run ? 1 : 0.2);
    if (h.balkT <= 0) { h.balk = 1.3; h.balkT = 6 + g.rand() * 8; g.events.push({ type: 'balk' }); }
  }
  if (h.balk > 0) { h.balk -= dt; il = 0; h.speed = Math.max(0, h.speed - 30 * dt); }
  const gallop = run && h.stamina > 0 && !K.trot;
  const gait = gallop ? 'gallop' : 'trot';
  let target = 0;
  if (il > 0.05) {
    const want = ang(ix, iy);
    const d = wrap(want - h.heading);
    const zl = craftLv(g, 'zuegel');
    const turn = TURN[gait] * dt * K.turn * (K.cart ? (zl >= 2 ? CRAFT.cart : 1) : K.water || zl < 1 ? 1 : CRAFT.turn);
    h.heading = wrap(h.heading + Math.max(-turn, Math.min(turn, d)));
    // a sharp turn slows the horse down before it comes round
    target = SPEED[gait] * Math.min(1, il) * (Math.abs(d) > 2 ? 0.45 : 1) * K.speed * (h.boss !== undefined ? BOSS_HORSE.speed : 1)
      * (K.cart && g.perks.cartSpeed ? PERK.cartSpeed : 1) * (K.water && g.perks.raftSpeed ? PERK.raftSpeed : 1)
      * (K.cart && zl >= 2 ? CRAFT.cart : 1)
      * (K.cart || K.water ? 1 : (gene.speed || 1) * (gallop && trait === 'blitz' ? TRAIT.blitz : 1))
      * (K.sand || !onSand(g.world, h) ? 1 : SAND_DRAG) * carrySlow(g);
  }
  const acc = target > h.speed ? 9 : 14;
  h.speed += Math.max(-acc * dt, Math.min(acc * dt, target - h.speed));
  h.stamina = gallop && h.speed > SPEED.trot * K.speed ? Math.max(0, h.stamina - 16 * dt * K.breath * (h.boss !== undefined ? BOSS_HORSE.breath : 1) * (K.cart ? 1 : gene.breath || 1) * (trait === 'dickkopf' ? TRAIT.dickkopf : 1) * (craftLv(g, 'zuegel') >= 3 ? CRAFT.breath : 1)) : Math.min(100, h.stamina + 11 * dt);
  const dx = Math.sin(h.heading) * h.speed * dt, dy = -Math.cos(h.heading) * h.speed * dt;
  const x0 = h.x, y0 = h.y;
  if (K.water) floatBy(g.world, h, dx, dy); else rideBy(g.world, h, dx, dy);
  // only a head-on hit stops the horse; grazing a wall or a corner just slides along it
  const made = Math.hypot(h.x - x0, h.y - y0), want = Math.hypot(dx, dy);
  if (h.speed > 5 && made < want * 0.35 && !K.strong) {
    if (trait !== 'furchtlos') h.speed *= 0.5;
    h.bump = 0.3;
    g.events.push({ type: 'bump' });
  }
  const moved = Math.hypot(h.x - x0, h.y - y0);
  h.phase = walkStride(h.phase, moved, dt, h.speed > SPEED.trot ? SPEED.gallop : SPEED.trot);
  h.bump = Math.max(0, h.bump - dt);
  p.x = h.x; p.y = h.y; p.heading = h.heading; p.speed = h.speed;
  // riding into people knocks them over and angers the town (an ox cart or a plough horse at any pace)
  if (h.speed > (K.strong ? 1.5 : 5) && !K.water) {
    for (const q of people(g)) {
      if (q.knocked || dist2(q, h) > 0.75 * 0.75) continue;
      q.knocked = 2.5;
      const a = ang(q.x - h.x, q.y - h.y);
      moveBy(g.world, q, Math.sin(a) * 0.8, -Math.cos(a) * 0.8);
      g.events.push({ type: 'knock', who: g.guards.includes(q) ? 'guard' : 'peasant' });
      if (q.riot) { if (g.guards.includes(q)) riotHit(g); continue; }
      if (q.gang !== undefined) { memberHit(g, q); continue; }
      if (g.hitCool <= 0 && (g.guards.includes(q) || witnesses(g, q))) { raise(g, 1, 'knock'); g.hitCool = 4; }
    }
  }
}

function knock(g, q, secs, from) {
  if (q.knocked) return;
  q.knocked = secs;
  const isGuard = g.guards.includes(q);
  g.events.push({ type: 'knock', who: isGuard ? 'guard' : 'peasant' });
  // in the brawl of an uprising nobody sees who it was
  if (q.riot) { if (isGuard) riotHit(g); return; }
  // the gangs settle their own scores and do not call the watch
  if (q.gang !== undefined) { memberHit(g, q); return; }
  if (isGuard && g.mission && g.mission.type === 'rampage') g.mission.count++;
  if (g.hitCool <= 0 && (isGuard || witnesses(g, from))) { raise(g, 1, 'shoot'); g.hitCool = 3; }
}

function shotsStep(g, dt) {
  const w = g.world;
  for (let i = g.shots.length - 1; i >= 0; i--) {
    const s = g.shots[i];
    if (g.seats && seatOf(s) !== g.seatNo) continue;
    const wp = WEAPONS[s.kind];
    let end = false;
    // two half steps, so a fast bolt does not skip a figure
    for (let n = 0; n < 2 && !end; n++) {
      s.x += s.vx * dt / 2; s.y += s.vy * dt / 2;
      s.left -= Math.hypot(s.vx, s.vy) * dt / 2;
      const k = tileAt(w, s.x, s.y);
      if (s.left <= 0 || s.x < 1 || s.y < 1 || s.x > w.W - 1 || s.y > w.H - 1) end = true;
      // from the street, walls and trees stop it; from a roof it flies over everything
      else if (s.level === 0 && w.solid[k] && !w.low[k] && !w.bridge[k]) {
        end = true;
        const b = g.world.boards.find((q) => dist2(q, s) < 2.2 * 2.2);
        if (b) hitBoard(g, b);
      } else {
        const hit = people(g).find((q) => !q.knocked && dist2(q, s) < 0.45 * 0.45);
        if (hit) { if (!wp.splash) knock(g, hit, wp.knock, hit); end = true; }
        else if (s.level === 0 && hitsCarrier(g, s.x, s.y, 0.55)) { dropGoose(g, g.seatNo ?? 0); end = true; }
      }
    }
    if (!end) continue;
    if (wp.splash) {
      for (const q of people(g)) if (dist2(q, s) < wp.splash * wp.splash) knock(g, q, wp.knock, q);
      g.splats.push({ x: s.x, y: s.y, t: 20 });
      if (g.splats.length > 30) g.splats.shift();
    }
    g.shots.splice(i, 1);
  }
}

function pickupStep(g, dt, tick) {
  const p = g.player;
  for (const q of g.pickups) {
    if (q.wait > 0) { if (tick) q.wait -= dt; continue; }
    if (q.level !== p.level || p.air > 0 || dist2(q, p) > 0.8 * 0.8) continue;
    const k = q.kind;
    if (WEAPONS[k]) {
      if (p.ammo[k] >= WEAPONS[k].max) continue;
      p.ammo[k] = Math.min(WEAPONS[k].max, p.ammo[k] + WEAPONS[k].find);
      p.weapon = k; // a fresh find is in hand at once
    } else if (k === 'bread') { if (p.hp >= p.maxHp) continue; p.hp = p.maxHp; }
    else if (k === 'vest') { if (p.armour >= MAX_ARMOUR) continue; p.armour = MAX_ARMOUR; }
    else if (k === 'shoe') g.lives = Math.min(9, g.lives + 1);
    else if (k === 'gold') {
      g.gold++; g.taler += GOLD_REWARD;
      if (g.gold % 5 === 0) g.lives = Math.min(9, g.lives + 1);
      q.wait = Infinity;
      g.events.push({ type: 'gold', count: g.gold });
      continue;
    }
    q.wait = RESPAWN;
    g.events.push({ type: 'pickup', kind: k });
  }
}

function wander(g, q, speed, dt, radius) {
  if (q.knocked > 0) { q.knocked = Math.max(0, q.knocked - dt); return; }
  if (q.wait > 0) { q.wait -= dt; return; }
  const dx = q.tx - q.x, dy = q.ty - q.y, d = Math.hypot(dx, dy);
  if (d < 0.2 || q.stuck > 1) {
    q.stuck = 0;
    const home = q.home || q;
    const t = freeSpot(g, home.x - radius, home.y - radius, home.x + radius, home.y + radius, 20);
    if (t) { q.tx = t.x; q.ty = t.y; }
    q.wait = 0.5 + g.rand() * 3;
    return;
  }
  const s = Math.min(d, speed * dt);
  const x0 = q.x, y0 = q.y;
  if (moveBy(g.world, q, (dx / d) * s, (dy / d) * s)) q.stuck = (q.stuck || 0) + dt;
  const moved = Math.hypot(q.x - x0, q.y - y0);
  q.heading = ang(dx, dy);
  q.phase = walkStride(q.phase, moved, dt, speed);
}

function peasantStep(g, q, dt) {
  wander(g, q, SPEED.peasant, dt, q.horse ? 3 : 9);
}
function gooseStep(g, q, dt) {
  wander(g, q, 1.2, dt, 4);
}

function guardStep(g, q, dt) {
  const p = g.player;
  if (!q.chasing) { wander(g, q, SPEED.peasant * 1.2, dt, 14); return; }
  if (q.knocked > 0) { q.knocked = Math.max(0, q.knocked - dt); return; }
  // follow the flow field: step to the neighbour tile closest to the player
  const f = g.field, w = g.world;
  let tx = p.x, ty = p.y;
  const cx = Math.floor(q.x), cy = Math.floor(q.y);
  const here = f ? f[cy * w.W + cx] : 65535;
  if (f && here !== 65535 && here > 1) {
    let best = here;
    for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const k = (cy + oy) * w.W + cx + ox;
      if (f[k] < best && !(ox && oy && (w.solid[cy * w.W + cx + ox] || w.solid[(cy + oy) * w.W + cx]))) { best = f[k]; tx = cx + ox + 0.5; ty = cy + oy + 0.5; }
    }
  }
  const dx = tx - q.x, dy = ty - q.y, d = Math.hypot(dx, dy) || 1;
  const s = (SPEED.guard + 0.25 * g.wanted) * (g.rules?.guardMul || 1) * dt;
  const x0 = q.x, y0 = q.y;
  moveBy(w, q, (dx / d) * s, (dy / d) * s);
  q.heading = ang(dx, dy);
  q.phase = walkStride(q.phase, Math.hypot(q.x - x0, q.y - y0), dt, SPEED.guard);
  // close by: from a slow horse you are pulled down, on foot the pitchfork costs a heart.
  // On a roof or in the air they cannot reach you.
  q.hitCool = Math.max(0, (q.hitCool || 0) - dt);
  if (dist2(q, p) < 0.7 * 0.7 && p.level === 0 && p.air <= 0) {
    if (p.horse && p.speed >= 4) return;
    if (p.horse && craftLv(g, 'fluester') < 3) {
      const h = p.horse;
      action(g); // off the horse
      h.speed = 0;
      q.knocked = 0.8;
      g.events.push({ type: 'pulled' });
    } else if (q.hitCool <= 0) {
      q.hitCool = GUARD_HIT_COOL;
      hurt(g, GUARD_HIT, 'guard');
    }
  }
}

function caught(g) {
  if (g.party?.goose?.c === (g.seatNo ?? 0)) dropGoose(g, -1);
  const lost = Math.floor(g.taler / 2);
  g.taler -= lost; g.caught++; g.lives--;
  g.wanted = 0; g.unseen = 0;
  g.guards = g.guards.filter((q) => !q.chasing || seatOf(q) !== (g.seatNo ?? 0));
  g.shots = g.shots.filter((s) => seatOf(s) !== (g.seatNo ?? 0));
  const oh = g.player.horse;
  if (oh) { oh.rider = false; oh.speed = 0; }
  // the watch takes your weapons and you start again at the market
  g.player = freshPlayer(g, g.seatNo);
  if (g.perks.hearts) g.player.hp = g.player.maxHp = MAX_HP + PERK.hearts;
  g.field = null; g.fieldT = 0;
  if (g.lives <= 0) {
    g.events.push({ type: 'gameover', taler: g.taler + lost, sold: g.sold });
    g.lives = START_LIVES; g.taler = 0; g.sold = 0;
    return;
  }
  if (g.mission) failMission(g);
  g.events.push({ type: 'caught', lost, lives: g.lives });
}

function wantedStep(g, dt) {
  const p = g.player;
  const sight = (p.level === 1 ? SIGHT_ROOF : SIGHT) * (g.sightMul || 1);
  const seen = g.wanted > 0 && !hidden(g) && g.guards.some((q) => q.chasing && seatOf(q) === (g.seatNo ?? 0) && !q.knocked && dist2(q, p) < sight * sight);
  if (g.wanted > 0) {
    g.unseen = seen ? 0 : g.unseen + dt * (isFree(g, p.x, p.y) ? 2 : 1);
    if (g.unseen > COOL * (g.perks.cool ? PERK.cool : 1) * CRAFT.cool[craftLv(g, 'schatten')]) {
      g.wanted--; g.unseen = 0;
      g.events.push({ type: 'wanted', level: g.wanted, why: 'cool' });
    }
  }
  const me = g.seatNo ?? 0;
  const chasing = g.guards.filter((q) => q.chasing && seatOf(q) === me);
  if (g.wanted === 0) {
    // chasers give up and walk off; gone once far away
    for (const q of chasing) if (dist2(q, p) > 30 * 30) g.guards.splice(g.guards.indexOf(q), 1);
    for (const q of chasing) { q.chasing = false; q.home = { x: q.x, y: q.y }; }
    return;
  }
  if (!hidden(g) && !disguised(g)) for (const q of g.guards) if (!q.chasing && !q.riot && !q.knocked && dist2(q, p) < (SIGHT * (g.sightMul || 1)) ** 2) { q.chasing = true; q.seat = g.seatNo; }
  g.spawnT -= dt;
  if (chasing.length < CHASERS[g.wanted] && g.spawnT <= 0) {
    g.spawnT = 1.2;
    // new guards come from off screen: 18 to 26 tiles away, on a tile they can walk from
    for (let i = 0; i < 40; i++) {
      const a = g.rand() * Math.PI * 2, r = 18 + g.rand() * 8;
      const x = p.x + Math.sin(a) * r, y = p.y - Math.cos(a) * r;
      if (x < 2 || y < 2 || x > g.world.W - 2 || y > g.world.H - 2 || blocked(g.world, x, y, 0.35)) continue;
      const q = guard(x, y, true);
      q.seat = g.seatNo;
      g.guards.push(q);
      break;
    }
  }
}

function respawnHorse(g) {
  const p = g.player;
  if (g.rules && g.rules.horseKeep < 1 && g.rand() > g.rules.horseKeep) return; // a higher grade: fewer horses
  const spots = g.world.horseSpots.filter((s) => dist2(s, p) > 30 * 30 && !g.horses.some((h) => dist2(h, s) < 4));
  const s = spots[Math.floor(g.rand() * spots.length)];
  if (s) addHorse(g, s.x, s.y, s.owner);
}

export function gaitOf(g) {
  const h = g.player.horse;
  if (!h) return null;
  return h.speed > SPEED.trot + 0.5 ? 'gallop' : h.speed > 0.5 ? 'trot' : 'stand';
}

/** H: the last horse you rode trots back to you (within 80 tiles). */
export function whistle(g) {
  const h = g.myHorse, p = g.player;
  const range = (h && h.gene?.trait === 'heimfinder' ? TRAIT.heimfinder : 80) * (craftLv(g, 'fluester') >= 1 ? CRAFT.whistle : 1);
  if (!h || h.rider || p.horse || dist2(h, p) > range * range) return false;
  h.called = true; h.calledBy = g.seatNo;
  g.events.push({ type: 'whistle' });
  return true;
}
function callStep(g, h, dt) {
  const p = g.player, w = g.world, f = g.field;
  const d = Math.sqrt(dist2(h, p));
  if (d < 1.6 || d > (h.gene?.trait === 'heimfinder' ? TRAIT.heimfinder + 10 : 90) * (craftLv(g, 'fluester') >= 1 ? CRAFT.whistle : 1)) { h.called = false; h.speed = 0; return; }
  let tx = p.x, ty = p.y;
  const cx = Math.floor(h.x), cy = Math.floor(h.y);
  const here = f ? f[cy * w.W + cx] : 65535;
  if (f && here !== 65535) {
    let best = here;
    for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = (cy + oy) * w.W + cx + ox;
      if (f[k] < best) { best = f[k]; tx = cx + ox + 0.5; ty = cy + oy + 0.5; }
    }
  }
  const dx = tx - h.x, dy = ty - h.y, dd = Math.hypot(dx, dy) || 1;
  h.heading = ang(dx, dy); h.speed = SPEED.trot;
  const x0 = h.x, y0 = h.y;
  rideBy(w, h, (dx / dd) * h.speed * dt, (dy / dd) * h.speed * dt);
  h.phase = walkStride(h.phase, Math.hypot(h.x - x0, h.y - y0), dt, SPEED.trot);
}

// ---------- jobs from the notice boards ----------
// order: a horse of one coat for one Hehler; race: a village against the clock; rampage: knock
// over the watch; fetch: one marked horse from far out to a given Hehler; escape: the town is
// set on you and you have to shake off the watch in time.
export const MISSION_TYPES = ['order', 'race', 'fetch', 'rampage', 'escape'];
/** E next to a notice board: take a job (one at a time). */
export function takeMission(g) {
  const p = g.player;
  if (g.mission || p.horse) return null;
  const b = g.world.boards.find((q) => dist2(q, p) < 2.2 * 2.2);
  if (!b) return null;
  if (!boardUp(g, b)) { g.events.push({ type: 'boardGone' }); return 'down'; }
  // a gang's board: the gang's own row of jobs first
  const gi = owner(g, b);
  if (gi !== WATCH) {
    const gm = gangJob(g, gi, b);
    if (gm === 'refused') return gm;
    if (gm) { g.mission = gm; g.events.push({ type: 'mission', state: 'start', mission: gm }); return gm; }
  }
  const n = MISSION_TYPES.length;
  let type = MISSION_TYPES[(g.done + Math.floor(g.rand() * n)) % n];
  const far = g.horses.filter((h) => !h.rider && !h.stolen && Math.hypot(h.x - p.x, h.y - p.y) > 60 && Math.hypot(h.x - p.x, h.y - p.y) < 260);
  if (type === 'fetch' && !far.length) type = 'order';
  let m;
  if (type === 'order') {
    const coats = COATS.filter((c) => c);
    m = { type, coat: coats[Math.floor(g.rand() * coats.length)], at: Math.floor(g.rand() * HEHLERS.length), reward: 80, until: g.t + 600 };
    const r = HEHLERS[m.at]; m.target = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  } else if (type === 'race') {
    // the farthest village within reach of a fast ride
    const vs = VILLAGES.map((v) => ({ v, d: Math.hypot(v.x - p.x, v.y - p.y) })).filter((o) => o.d > 120).sort((a, b) => a.d - b.d);
    const v = (vs[0] || { v: VILLAGES[0] }).v;
    const d = Math.hypot(v.x - p.x, v.y - p.y);
    m = { type, village: v.name, target: { x: v.x, y: v.y }, reward: 40 + Math.round(d / 10), until: g.t + Math.round(d / 5.5) + 25 };
  } else if (type === 'fetch') {
    const horse = far[Math.floor(g.rand() * far.length)];
    const at = Math.floor(g.rand() * HEHLERS.length), r = HEHLERS[at];
    m = { type, horse, at, hehler: { x: r.x + r.w / 2, y: r.y + r.h / 2 }, target: { x: horse.x, y: horse.y }, reward: 120, until: g.t + 480 };
  } else if (type === 'escape') {
    m = { type, reward: 70, until: g.t + 90, armed: false };
    raise(g, 3, 'escape');
  } else {
    m = { type, need: 6, count: 0, reward: 60, until: g.t + 75 };
    p.ammo.eggs = Math.min(WEAPONS.eggs.max, p.ammo.eggs + 12); p.weapon = 'eggs';
    raise(g, 2, 'rampage');
  }
  if (gi !== WATCH) m.gang = gi;
  g.mission = m;
  g.events.push({ type: 'mission', state: 'start', mission: m });
  return m;
}
export function finishMission(g) {
  const m = g.mission;
  g.mission = null; g.done++;
  if (m.gang !== undefined) {
    jobDone(g, m.gang);
    if (m.chain !== undefined) g.chain[m.gang] = Math.max(g.chain[m.gang], m.chain + 1);
  }
  g.events.push({ type: 'mission', state: 'done', mission: m });
}
export function failMission(g) {
  const m = g.mission;
  if (!m) return;
  g.mission = null;
  gangMissionFailed(g, m);
  g.events.push({ type: 'mission', state: 'failed', mission: m });
}
function missionStep(g) {
  const m = g.mission;
  if (!m) return;
  const p = g.player;
  if (m.type === 'race' && Math.hypot(m.target.x - p.x, m.target.y - p.y) < 8) { g.taler += m.reward; finishMission(g); return; }
  if (m.type === 'rampage' && m.count >= m.need) { g.taler += m.reward; finishMission(g); return; }
  if (m.type === 'fetch') {
    if (!g.horses.includes(m.horse)) { failMission(g); return; }
    // first to the marked horse, then with it to the Hehler
    m.target = p.horse === m.horse ? m.hehler : { x: m.horse.x, y: m.horse.y };
  }
  if (m.type === 'escape' && g.wanted === 0) { g.taler += m.reward; finishMission(g); return; }
  if (g.t > m.until) failMission(g);
}
