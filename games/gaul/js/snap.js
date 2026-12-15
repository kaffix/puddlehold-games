// What the host sends each guest (Mehrspieler): the people, horses and shots around that guest's
// thief, his own state, the other thieves, and now and then the town's slow state (gangs,
// boards, uprising). Plain JSON with rows of numbers; no DOM, so the tests can run it.
import { activeSeats, playerOf } from './seats.js';
import { partySnap, applyParty } from './party.js';

export const VIEW = { x: 56, y: 36 }; // tiles around the guest's thief that are sent (wider than the farthest zoom)
const TYPES = {
  horses: ['x', 'y', 'heading', 'speed', 'phase', 'kind', 'coat', 'rider', 'stolen', 'boss', 'bossOf', 'stamina', 'mark', 'studId'],
  peasants: ['x', 'y', 'heading', 'phase', 'knocked', 'wait', 'horse', 'riot', 'swing', 'foe', 'injured'],
  guards: ['x', 'y', 'heading', 'phase', 'knocked', 'wait', 'chasing', 'riot', 'swing', 'hitCool', 'foe'],
  members: ['gang', 'x', 'y', 'heading', 'phase', 'knocked', 'wait', 'chasing', 'swing', 'helper'],
  geese: ['x', 'y', 'heading', 'phase', 'knocked', 'wait'],
  travellers: ['kind', 'x', 'y', 'heading', 'speed', 'phase', 'coat', 'mark'],
  shots: ['kind', 'x', 'y', 'vx', 'vy', 'level', 'heading'],
  splats: ['x', 'y', 't'],
};
const LISTS = Object.keys(TYPES);
const SKIP = new Set(['seat', 'hudSeen', 'heard', 'out']); // host bookkeeping on events
const PLAYER = ['x', 'y', 'heading', 'speed', 'phase', 'level', 'air', 'hp', 'maxHp', 'armour', 'weapon', 'fireCool', 'attackT'];
const OWN = ['wanted', 'unseen', 'taler', 'sold', 'caught', 'lives', 'gold', 'done'];

const r2 = (v) => Math.round(v * 100) / 100;
// numbers rounded, flags as 0/1, a person in a field (the owner's horse, a brawl's foe) as where he stands
function val(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? r2(v) : v > 0 ? 1e9 : -1e9;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string') return v;
  if (typeof v === 'object' && 'x' in v) return [r2(v.x), r2(v.y)];
  return 1;
}

/** Host side: keeps a number for each thing in town, so the guest can follow it from snapshot to snapshot. */
export function newIds() { return { map: new WeakMap(), next: 1 }; }
const idOf = (ids, o) => { let i = ids.map.get(o); if (!i) { i = ids.next++; ids.map.set(o, i); } return i; };

/** A value for the guest: things in town by number (with their place), notice boards by index. */
function enc(v, g, ids, depth = 0) {
  if (v === null || typeof v !== 'object') return typeof v === 'number' && !Number.isFinite(v) ? null : v;
  if (ids.map.has(v) || LISTS.some((k) => g[k].includes(v))) return { $r: idOf(ids, v), x: r2(v.x), y: r2(v.y) };
  const b = g.world.boards.indexOf(v);
  if (b >= 0) return { $b: b };
  if (depth > 3) return null;
  if (Array.isArray(v)) return v.map((x) => enc(x, g, ids, depth + 1));
  const out = {};
  for (const k of Object.keys(v)) if (!SKIP.has(k)) out[k] = enc(v[k], g, ids, depth + 1);
  return out;
}

/**
 * The snapshot for seat i. slow: also the gangs, boards, pickups and the uprising (every half second or so).
 * events: the events of the ticks since the last snapshot that belong to this seat.
 */
export function makeSnap(g, i, ids, events = [], slow = false) {
  const p = playerOf(g, i), st = i === g.seatNo ? g : g.seats[i];
  const near = (q) => Math.abs(q.x - p.x) < VIEW.x && Math.abs(q.y - p.y) < VIEW.y;
  const s = { t: r2(g.t), l: {} };
  for (const k of LISTS) {
    const keys = TYPES[k];
    s.l[k] = g[k].filter(near).map((q) => {
      const row = [idOf(ids, q), ...keys.map((f) => val(q[f]))];
      while (row[row.length - 1] === null) row.pop(); // empty fields at the end are left off
      return row;
    });
  }
  const me = { p: {}, ammo: { ...p.ammo }, horse: p.horse ? idOf(ids, p.horse) : null, myHorse: st.myHorse ? idOf(ids, st.myHorse) : null };
  for (const f of PLAYER) me.p[f] = val(p[f]);
  me.p.weapon = p.weapon;
  for (const f of OWN) me[f] = st[f];
  me.perks = st.perks; me.side = st.side;
  me.mission = st.mission ? enc(st.mission, g, ids) : null;
  s.me = me;
  s.o = activeSeats(g).filter((j) => j !== i).map((j) => {
    const q = playerOf(g, j);
    return [j, g.seats[j].name || '', r2(q.x), r2(q.y), r2(q.heading), r2(q.phase), r2(q.speed), r2(q.air), q.level, r2(q.attackT || 0), q.horse ? idOf(ids, q.horse) : null];
  });
  if (events.length) s.e = events.map((e) => enc(e, g, ids));
  if (g.party) s.pt = partySnap(g);
  if (slow) {
    const r = g.riot;
    s.slow = {
      rep: g.rep, turf: g.turf, chain: g.chain, bossDone: g.bossDone, free: g.free || null,
      down: [...g.boardDown].map(([b, t]) => [g.world.boards.indexOf(b), Number.isFinite(t) ? r2(t) : 1e9]),
      riot: r ? { d: r.d, x: r2(r.x), y: r2(r.y), until: r2(r.until), hits: r.hits, need: r.need } : null,
      pick: g.pickups.flatMap((q, n) => (q.wait > 0 ? [n] : [])),
      deeds: st.deeds.slice(-20),
    };
  }
  return s;
}

/** Guest side: what it keeps between snapshots. */
export function newMirror() { return { byId: new Map(), stubs: new Map(), others: [] }; }

function dec(v, g, m) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => dec(x, g, m));
  if (v.$b !== undefined) return g.world.boards[v.$b] || null;
  if (v.$r !== undefined) {
    const o = m.byId.get(v.$r);
    if (o) return o;
    // not near enough to be sent: a stand-in at its place, the same one each time
    let s = m.stubs.get(v.$r);
    if (!s) { s = { id: v.$r }; m.stubs.set(v.$r, s); }
    s.x = v.x; s.y = v.y;
    return s;
  }
  const out = {};
  for (const k of Object.keys(v)) out[k] = dec(v[k], g, m);
  return out;
}

/** Puts a snapshot into the guest's game g (built from the same seed, so the land is the same). */
export function applySnap(g, s, m) {
  g.t = s.t;
  const seen = new Set();
  for (const k of LISTS) {
    const keys = TYPES[k];
    g[k] = (s.l[k] || []).map((row) => {
      const id = row[0];
      seen.add(id);
      let o = m.byId.get(id);
      const fresh = !o || o._k !== k;
      if (fresh) { o = { _k: k, id, r: 0.3 }; m.byId.set(id, o); }
      keys.forEach((f, n) => {
        let v = row[n + 1];
        if (f === 'foe' || f === 'horse') v = v ? { x: v[0], y: v[1] } : null;
        else if (v === null) v = undefined;
        if (f === 'x' || f === 'y') { o['_' + f] = v; if (fresh || Math.abs(v - o[f]) > 4 || k === 'shots' || k === 'splats') o[f] = v; } else o[f] = v;
      });
      // flags back to booleans where the game asks for them as such
      if (k === 'horses') { o.rider = !!o.rider; o.stolen = !!o.stolen; }
      return o;
    });
  }
  for (const id of m.byId.keys()) if (!seen.has(id)) m.byId.delete(id);
  const me = s.me, p = g.player;
  for (const [f, v] of Object.entries(me.p)) {
    if (f === 'x' || f === 'y') { p['_' + f] = v; if (Math.abs(v - p[f]) > 4) p[f] = v; } else p[f] = v;
  }
  p.ammo = me.ammo;
  p.horse = me.horse ? m.byId.get(me.horse) || null : null;
  g.myHorse = me.myHorse ? m.byId.get(me.myHorse) || null : null;
  for (const f of OWN) g[f] = me[f];
  g.perks = me.perks || {}; g.side = me.side || {};
  g.mission = me.mission ? dec(me.mission, g, m) : null;
  m.others = (s.o || []).map(([seat, name, x, y, heading, phase, speed, air, level, attackT, horse]) => {
    const prev = m.others.find((o) => o.seat === seat);
    const o = prev || { seat, x, y };
    Object.assign(o, { name, _x: x, _y: y, heading, phase, speed, air, level, attackT, horse: horse ? m.byId.get(horse) || null : null });
    if (Math.abs(x - o.x) > 4 || Math.abs(y - o.y) > 4) { o.x = x; o.y = y; }
    return o;
  });
  applyParty(g, s.pt);
  const sl = s.slow;
  if (sl) {
    g.rep = sl.rep; g.turf = sl.turf; g.chain = sl.chain; g.bossDone = sl.bossDone; g.free = sl.free || undefined;
    g.boardDown = new Map(sl.down.filter(([b]) => b >= 0).map(([b, t]) => [g.world.boards[b], t]));
    g.riot = sl.riot;
    const waiting = new Set(sl.pick);
    g.pickups.forEach((q, n) => { q.wait = waiting.has(n) ? 1 : 0; });
    g.deeds = sl.deeds || [];
  }
  return (s.e || []).map((e) => dec(e, g, m));
}

/** Guest, every frame: glide everyone toward the last snapshot, shots fly on. */
export function glide(g, m, dt) {
  const a = Math.min(1, dt * 14);
  const move = (o) => { if (o._x !== undefined) { o.x += (o._x - o.x) * a; o.y += (o._y - o.y) * a; } };
  for (const k of LISTS) {
    if (k === 'shots') { for (const s of g.shots) { s.x += s.vx * dt; s.y += s.vy * dt; } continue; }
    if (k !== 'splats') for (const o of g[k]) move(o);
  }
  move(g.player);
  for (const o of m.others) move(o);
}
