// Party modes for a town of several thieves (draft section 11, 15.11.2026). The host picks the
// mode when he opens the town; the host's tab keeps the round, guests get it with every snapshot.
//   duel  (Klau-Duell): ten minutes, whoever earns the most thaler wins.
//   goose (Goldene Gans): a golden goose waits at the market. Whoever carries it scores a point a
//         second and is hunted by everybody: a shove or a hit makes him drop it. Eight minutes.
// After a round the board stays up a little, then the next round starts by itself.
import { START } from './world.js';
import { activeSeats, playerOf } from './seats.js';
import { blocked } from './sim.js';

export const MODES = ['free', 'duel', 'goose'];
export const PARTY = {
  duel: { time: 600 }, goose: { time: 480 },
  pause: 20, // s the board shows the result before the next round
  reach: 1.1, // tiles to pick up the goose
  hitReach: 1.35, // shove reach on the carrier
  regrab: 2.5, // s the carrier who dropped it must wait
  carrySlow: 0.88, // the goose is heavy: the carrier's horse runs a little slower
};

const seatState = (g, i) => (i === (g.seatNo ?? 0) ? g : g.seats?.[i]);
const d2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

/** Starts the mode in a town that has seats (host). */
export function startParty(g, mode) {
  if (!MODES.includes(mode) || mode === 'free') { g.party = null; return null; }
  g.party = { mode, round: 0, over: false, until: 0, next: 0, score: {}, last: {}, goose: null, best: null };
  newRound(g);
  return g.party;
}
function newRound(g) {
  const P = g.party;
  P.round++; P.over = false; P.best = null;
  P.until = g.t + PARTY[P.mode].time;
  P.score = {}; P.last = {};
  for (const i of activeSeats(g)) { P.score[i] = 0; P.last[i] = seatState(g, i).taler; }
  P.goose = P.mode === 'goose' ? { x: START.x + 2.5, y: START.y + 1.5, c: -1, wait: {} } : null;
  if (P.goose) placeGoose(g, P.goose);
  g.events.push({ type: 'party', state: 'start', mode: P.mode, round: P.round, seat: -1 });
}
function placeGoose(g, q) {
  for (let r = 0; r < 12; r += 0.5) for (let a = 0; a < 12; a++) {
    const x = q.x + Math.sin(a * 0.52) * r, y = q.y - Math.cos(a * 0.52) * r;
    if (!blocked(g.world, x, y, 0.3)) { q.x = x; q.y = y; return; }
  }
}

/** Host, once per tick after the thieves moved. */
export function partyStep(g, dt) {
  const P = g.party;
  if (!P) return;
  if (P.over) { if (g.t >= P.next) newRound(g); return; }
  for (const i of activeSeats(g)) {
    if (P.score[i] === undefined) { P.score[i] = 0; P.last[i] = seatState(g, i).taler; }
    if (P.mode === 'duel') {
      // only what comes in counts: a fine at the watch or a purchase does not lower the score
      const t = seatState(g, i).taler, gain = t - P.last[i];
      if (gain > 0) P.score[i] += gain;
      P.last[i] = t;
    }
  }
  for (const k of Object.keys(P.score)) if (!g.seats?.[k]) delete P.score[k];
  if (P.mode === 'goose') gooseStep(g, P, dt);
  if (g.t >= P.until) {
    P.over = true; P.next = g.t + PARTY.pause;
    P.best = leader(P);
    g.events.push({ type: 'party', state: 'over', mode: P.mode, best: P.best, name: P.best !== null ? g.seats?.[P.best]?.name || '' : '', seat: -1 });
  }
}
function gooseStep(g, P, dt) {
  const q = P.goose;
  for (const k of Object.keys(q.wait)) if ((q.wait[k] -= dt) <= 0) delete q.wait[k];
  if (q.c >= 0 && !g.seats?.[q.c]) q.c = -1; // the carrier left the town
  if (q.c >= 0) {
    const p = playerOf(g, q.c);
    q.x = p.x; q.y = p.y;
    P.score[q.c] = (P.score[q.c] || 0) + dt;
    return;
  }
  for (const i of activeSeats(g)) {
    if (q.wait[i]) continue;
    const p = playerOf(g, i);
    if (p.level === 0 && d2(p, q) < PARTY.reach * PARTY.reach) {
      q.c = i;
      g.events.push({ type: 'party', state: 'grab', who: i, name: g.seats[i]?.name || '', seat: -1 });
      break;
    }
  }
}
/** The carrier drops the goose where he stands (shoved, shot, caught). by: who did it, or -1. */
export function dropGoose(g, by = -1) {
  const q = g.party?.goose;
  if (!q || q.c < 0) return false;
  const was = q.c;
  q.wait[was] = PARTY.regrab;
  q.c = -1;
  const p = playerOf(g, was);
  q.x = p.x + 0.8; q.y = p.y + 0.4;
  placeGoose(g, q);
  g.events.push({ type: 'party', state: 'drop', who: was, by, name: g.seats?.[was]?.name || '', seat: -1 });
  return true;
}
/** The thief of the current seat shoves or shoots at (x, y): does it hit the goose's carrier? */
export function hitsCarrier(g, x, y, reach = PARTY.hitReach) {
  const q = g.party?.goose;
  if (!q || q.c < 0 || q.c === (g.seatNo ?? 0) || g.party.over) return false;
  const p = playerOf(g, q.c);
  return p && p.level === 0 && (p.x - x) ** 2 + (p.y - y) ** 2 < reach * reach;
}
/** The carrier's horse is a little slower. */
export const carrySlow = (g) => (g.party?.goose && g.party.goose.c === (g.seatNo ?? 0) ? PARTY.carrySlow : 1);

export function leader(P) {
  let best = null, bs = -1;
  for (const [k, v] of Object.entries(P.score)) if (v > bs) { bs = v; best = +k; }
  return best;
}
/** The ranking: [[seat, score]] best first. */
export const ranking = (P) => Object.entries(P?.score || {}).map(([k, v]) => [+k, Math.floor(v)]).sort((a, b) => b[1] - a[1]);

/** What a guest needs of the round (host side, in every snapshot). */
export function partySnap(g) {
  const P = g.party;
  if (!P) return null;
  return {
    m: P.mode, r: P.round, o: P.over ? 1 : 0, left: Math.max(0, Math.round((P.over ? P.next : P.until) - g.t)), b: P.best,
    s: ranking(P).map(([i, v]) => [i, v, g.seats?.[i]?.name || '']),
    q: P.goose ? [Math.round(P.goose.x * 10) / 10, Math.round(P.goose.y * 10) / 10, P.goose.c] : null,
  };
}
/** Guest side: the round as the host sent it. */
export function applyParty(g, s) {
  if (!s) { g.party = null; return; }
  g.party = {
    mode: s.m, round: s.r, over: !!s.o, left: s.left, best: s.b,
    rank: s.s || [], score: Object.fromEntries((s.s || []).map(([i, v]) => [i, v])),
    goose: s.q ? { x: s.q[0], y: s.q[1], c: s.q[2], wait: {} } : null,
  };
}
export const partyLeft = (g) => (!g.party ? 0 : g.party.left !== undefined && !g.seats ? g.party.left : Math.max(0, (g.party.over ? g.party.next : g.party.until) - g.t));
export const nameOf = (g, i) => g.seats?.[i]?.name ?? (g.party?.rank || []).find((r) => r[0] === i)?.[2] ?? '';
