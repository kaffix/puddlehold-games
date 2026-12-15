// Several thieves in one town (Mehrspieler bis 8, 13.11.2026). The host's browser runs the
// one town; every thief keeps his own purse, forks, horseshoes, job and flow field. The rules in
// sim.js stay written for one thief: before a thief's part runs, his state is swapped into g.
export const MAX_SEATS = 8;
export const SEAT_KEYS = [
  'player', 'wanted', 'unseen', 'hitCool', 'taler', 'sold', 'caught', 'lives', 'gold', 'mission', 'myHorse',
  'field', 'fieldT', 'spawnT', 'refuseT', 'paintT', 'perks', 'craft', 'side', 'sideWait', 'sideOff', 'deeds', 'done',
];
// what the whole crew hears about, whoever set it off
const BROADCAST = new Set(['riot', 'turf', 'rep', 'bossHorse', 'joined', 'left']);

/** Events carry the seat they belong to (-1: everybody), so each thief's HUD shows his own. */
class SeatEvents extends Array {
  static get [Symbol.species]() { return Array; }
  push(...es) {
    for (const e of es) if (e && e.seat === undefined) e.seat = BROADCAST.has(e.type) ? -1 : this.g.seatNo;
    return super.push(...es);
  }
}

/** Turns a one-thief game into a town for up to eight; seat 0 is the host. */
export function enableSeats(g, name = '') {
  if (g.seats) return;
  g.seats = Array.from({ length: MAX_SEATS }, () => null);
  g.seats[0] = { name };
  g.seatNo = 0;
  const ev = new SeatEvents();
  ev.g = g;
  ev.push(...g.events);
  g.events = ev;
  // gangs.js asks for the thief nearest to one of its people before judging him
  g.near = (q) => useSeat(g, nearestSeat(g, q));
}

/** Puts seat i's thief into g (and the one there back into his seat). */
export function useSeat(g, i) {
  if (!g.seats || i === g.seatNo || !g.seats[i]) return;
  const out = g.seats[g.seatNo], inn = g.seats[i];
  for (const k of SEAT_KEYS) { out[k] = g[k]; g[k] = inn[k]; }
  g.seatNo = i;
}

export const activeSeats = (g) => (g.seats ? g.seats.flatMap((s, i) => (s ? [i] : [])) : [0]);
export const seatOf = (q) => q.seat ?? 0;
/** The thief of seat i wherever his state is right now. */
export const playerOf = (g, i) => (!g.seats || i === g.seatNo ? g.player : g.seats[i]?.player);
/** All thieves in town, as [seat, player]. */
export const players = (g) => activeSeats(g).map((i) => [i, playerOf(g, i)]);

export function nearestSeat(g, at) {
  let best = g.seatNo ?? 0, bd = Infinity;
  for (const [i, p] of players(g)) {
    const d = (p.x - at.x) ** 2 + (p.y - at.y) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
/** Is the point farther than r from every thief? */
export function farFromAll(g, at, r) {
  for (const [, p] of players(g)) if ((p.x - at.x) ** 2 + (p.y - at.y) ** 2 <= r * r) return false;
  return true;
}
/** Does this event belong on seat i's screen? */
export const eventFor = (e, i) => e.seat === undefined || e.seat === -1 || e.seat === i;
