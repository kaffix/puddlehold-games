// The thief's own band (Eigene Bande, draft 10.4, 15.11.2026). From the fourth legend rank
// (Schrecken der Landstraße) Robin can found a band of his own and hire men for it. From then on a
// torn-down board is fought over for the own band; its quarters stay its own across games and lands,
// pay protection money (Schutzgeld) every little while and are attacked by the other gangs now and
// then: knock over the raiders at the board before the bell, or the quarter falls to them.
// Offline only, like the stud: in a town of several thieves the gangs stay as they are.
import { GANGS, WATCH, BURGBERG, spawnMember, ownGang } from './gangs.js';
import { landNo } from './lands.js';
import { blocked, finishMission, deed } from './sim.js';

export const BAND = {
  rank: 3, // legend rank needed (fame.js RANKS: Schrecken der Landstraße)
  found: 400, man: 60, start: 2, maxMen: 8,
  toll: 15, tollEvery: 90, // thaler per own quarter (all lands), s between two
  first: 300, every: 360, spread: 180, // s until the first raid, then between two
  time: 120, need: 6, reward: 90, raiders: 10, wave: 7, helpers: 4,
};
const LANDS_N = 3;

export const newBand = () => ({ on: false, men: 0, turf: Array.from({ length: LANDS_N }, () => []) });
export function loadBand(o) {
  const b = newBand();
  if (!o || typeof o !== 'object' || !o.on) return b;
  b.on = true;
  b.men = Math.max(0, Math.min(BAND.maxMen, o.men | 0));
  b.turf = b.turf.map((_, i) => [...new Set((Array.isArray(o.turf?.[i]) ? o.turf[i] : []).filter((d) => Number.isInteger(d) && d >= 0 && d < 8))]);
  return b;
}
/** Own quarters in all lands. */
export const ownQuarters = (band) => (band?.on ? band.turf.reduce((n, t) => n + t.length, 0) : 0);

/** Hands the band to a new town: the own gang joins the gang list and holds its quarters here. */
export function applyBand(g, band) {
  g.band = band || null;
  if (!band?.on) return;
  if (ownGang() < 0) GANGS.push({ id: 'own', own: true, turf: [], horse: 'grey' });
  const i = ownGang();
  g.rep[i] = 100; g.chain[i] = 99; g.bossDone[i] = true; g.repT[i] = -9;
  for (const d of band.turf[landNo()] || []) if (d !== BURGBERG) g.turf[d] = i;
  g.tollT = BAND.tollEvery;
  g.raidT = BAND.first + g.rand() * BAND.spread;
}

/** Founds the band (panel button). rank: the thief's legend rank. */
export function foundBand(g, rank) {
  const b = g.band;
  if (!b || b.on) return false;
  if (rank < BAND.rank) { g.events.push({ type: 'band', what: 'rank' }); return false; }
  if (g.taler < BAND.found) { g.events.push({ type: 'poor', cost: BAND.found }); return false; }
  g.taler -= BAND.found;
  b.on = true; b.men = BAND.start;
  applyBand(g, b);
  g.events.push({ type: 'band', what: 'found' });
  deed(g, 'band', {});
  return true;
}
/** Hires one more man (panel button). */
export function recruit(g) {
  const b = g.band;
  if (!b?.on || b.men >= BAND.maxMen) return false;
  if (g.taler < BAND.man) { g.events.push({ type: 'poor', cost: BAND.man }); return false; }
  g.taler -= BAND.man; b.men++;
  g.events.push({ type: 'band', what: 'man', n: b.men });
  return true;
}

/** Per step: quarters won are written down, protection money comes in, raids start. */
export function bandStep(g, dt) {
  const b = g.band;
  if (!b?.on) return;
  const own = ownGang(), here = b.turf[landNo()];
  for (const e of g.events) if (e.type === 'turf' && e.gang === own && !here.includes(e.district)) here.push(e.district);
  if ((g.tollT -= dt) <= 0) {
    g.tollT = BAND.tollEvery;
    const n = ownQuarters(b);
    if (n) { g.taler += n * BAND.toll; g.events.push({ type: 'band', what: 'toll', pay: n * BAND.toll }); }
  }
  if ((g.raidT -= dt) > 0) return;
  // only when the thief is free to answer and the band holds something here
  if (g.mission || g.riot || !here.length) { g.raidT = 20; return; }
  g.raidT = BAND.every + g.rand() * BAND.spread;
  startRaid(g, here[Math.floor(g.rand() * here.length)]);
}

export function startRaid(g, d) {
  const board = g.world.boards.find((q) => q.d === d);
  const foes = GANGS.map((_, i) => i).filter((i) => !GANGS[i].own);
  if (!board || !foes.length) return false;
  const foe = foes[Math.floor(g.rand() * foes.length)];
  const m = { type: 'defend', foe, district: d, board, need: BAND.need, hits: 0, sent: 0, waveT: 0, reward: BAND.reward, until: g.t + BAND.time, at: { x: board.x, y: board.y }, target: { x: board.x, y: board.y } };
  g.mission = m;
  // the band's men come running to the thief
  const p = g.player, own = ownGang();
  for (let i = 0; i < Math.min(BAND.helpers, g.band.men); i++) {
    const a = (i / BAND.helpers) * Math.PI * 2;
    spawnMember(g, own, p.x + Math.sin(a) * 2.5, p.y - Math.cos(a) * 2.5, { helper: true });
  }
  g.events.push({ type: 'raid', state: 'start', d, gang: foe });
  return true;
}

/** Per step while a raid runs (gangs.js gangMissionStep). */
export function defendStep(g, m, dt) {
  if (m.sent < BAND.raiders && (m.waveT -= dt) <= 0) {
    m.waveT = BAND.wave;
    for (let n = 0; n < 2 && m.sent < BAND.raiders; n++) {
      for (let i = 0; i < 30; i++) {
        const a = g.rand() * Math.PI * 2, r = 8 + g.rand() * 8;
        const x = m.board.x + Math.sin(a) * r, y = m.board.y - Math.cos(a) * r;
        if (blocked(g.world, x, y, 0.4)) continue;
        spawnMember(g, m.foe, x, y, { raider: true, guardOf: m.board }); m.sent++; break;
      }
    }
  }
  // every raider knocked over (by the thief or his men) counts once, then he runs off
  for (const q of g.members) {
    if (!q.raider || !q.knocked || q.counted) continue;
    q.counted = true; q.guardOf = null; q.home = { x: q.x + (q.x - m.board.x), y: q.y + (q.y - m.board.y) };
    m.hits++;
    g.events.push({ type: 'raid', state: 'hit', hits: m.hits, need: m.need });
  }
  if (m.hits >= m.need) {
    endRaid(g);
    g.taler += m.reward;
    g.events.push({ type: 'raid', state: 'won', d: m.district, gang: m.foe, reward: m.reward });
    finishMission(g);
  }
}
function endRaid(g) { for (const q of g.members) { if (q.raider) { q.raider = false; q.guardOf = null; } q.helper = false; } }
/** The raid was not beaten off in time (or the thief was caught): the quarter falls. */
export function raidLost(g, m) {
  endRaid(g);
  const b = g.band;
  if (b?.on) b.turf[landNo()] = b.turf[landNo()].filter((d) => d !== m.district);
  if (g.turf[m.district] === ownGang()) g.turf[m.district] = m.foe ?? WATCH;
  g.events.push({ type: 'raid', state: 'lost', d: m.district, gang: m.foe });
}
