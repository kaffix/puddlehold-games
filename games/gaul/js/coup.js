// Drei Lande (13.11.2026 "Land II/III"): every land ends with its coup. Once the thief has
// earned the land's goal (lands.js), the Fuhrhof by the market offers it: the tax convoy (Land I
// the reeve's coach, Land II the vizier's elephant) drives out with its escort. Rob it, shake off
// the watch and bring it to a Hehler: the next land opens, and the Fuhrhof carts you there and back.
// Progress (open lands, thaler earned per land, coups done) is kept by main.js per browser.
import { LANDS, land, landNo } from './lands.js';
import { HEHLERS, FUHRHOF, inRect } from './world.js';
import { KINDS, raise, finishMission, failMission, roadSpots, makeGuard, blocked, deed } from './sim.js';

export const COUP = { reward: 600, escort: 4, lead: 12, until: 480, near: 60, far: 170, reach: 2.6 };

export const newProgress = () => ({ open: 0, at: 0, earned: LANDS.map(() => 0), coup: LANDS.map(() => false), end: null, endGang: 0, endAt: 0, grade: 0 });
// The three ends of the Great Coup (draft section 4, 15.11.2026): what becomes of the register
// of all horses. The choice can be made again with a new coup once the goal is earned once more.
export const ENDS = ['free', 'lord', 'sold'];
export const MAX_GRADE = 5;
const LAST = LANDS.length - 1;
/** Reads stored progress; anything broken or unknown falls back to a fresh start. */
export function loadProgress(raw) {
  const p = newProgress();
  try {
    const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!o || typeof o !== 'object') return p;
    const n = LANDS.length;
    p.open = Math.max(0, Math.min(n - 1, o.open | 0));
    p.at = Math.max(0, Math.min(p.open, o.at | 0));
    p.earned = LANDS.map((_, i) => Math.max(0, Math.floor(+(o.earned || [])[i] || 0)));
    p.coup = LANDS.map((_, i) => !!(o.coup || [])[i]);
    p.end = ENDS.includes(o.end) ? o.end : null;
    p.endGang = Math.max(0, Math.min(2, o.endGang | 0));
    p.endAt = Math.max(-1, Math.floor(+o.endAt || 0)); // -1: a new Great Coup, the end not chosen yet
    p.grade = Math.max(0, Math.min(MAX_GRADE, o.grade | 0));
  } catch { /* a fresh start */ }
  return p;
}
/** The coup of land i can be started: goal reached, not done yet. */
export const coupReady = (pr, i) => (pr.earned[i] >= LANDS[i].goal && !pr.coup[i])
  // the Great Coup once more, to choose another end
  || (i === LAST && pr.coup[i] && !!pr.end && pr.endAt >= 0 && pr.earned[i] - pr.endAt >= LANDS[i].goal);
/** The Great Coup is done and its end not chosen yet. */
export const endOpen = (pr) => pr.coup[LAST] && (!pr.end || pr.endAt < 0);
/** Counts thaler earned in the land now played; returns true when its goal was just reached. */
export function earn(pr, i, taler) {
  if (!(taler > 0)) return false;
  const before = pr.earned[i];
  pr.earned[i] = before + taler;
  return before < LANDS[i].goal && pr.earned[i] >= LANDS[i].goal;
}
/** The coup done: the next land opens. */
export function coupDone(pr, i) {
  // a new Great Coup: the end is chosen again
  if (i === LAST && pr.coup[i] && pr.end) pr.endAt = -1;
  pr.coup[i] = true;
  if (i + 1 < LANDS.length) pr.open = Math.max(pr.open, i + 1);
}

/** The end is chosen (gang: the gang slot that bought the register). */
export function chooseEnd(pr, end, gang = 0) {
  if (!ENDS.includes(end) || !pr.coup[LAST]) return false;
  pr.end = end; pr.endGang = Math.max(0, Math.min(2, gang | 0)); pr.endAt = pr.earned[LAST];
  return true;
}
/** Wanted-poster grade (Steckbrief-Grade, new game plus): same world, harder, the lands from the
 *  start again; stud, stud book, craft and band stay. Only after an end. */
export function raiseGrade(pr) {
  if (!pr.end || pr.endAt < 0 || pr.grade >= MAX_GRADE) return false;
  const grade = pr.grade + 1;
  Object.assign(pr, newProgress(), { grade });
  return true;
}

export const atFuhrhof = (p) => FUHRHOF.x > 0 && (p.x - FUHRHOF.x) ** 2 + (p.y - FUHRHOF.y) ** 2 < COUP.reach * COUP.reach;
/** The land's convoy cart: the one the watch takes for its own (vogt, elephant). */
export const convoyKind = () => land().carts.find((k) => KINDS[k].disguise) || land().carts[0];

/** Sends the convoy out on a road a good way off; false when no road is in reach. */
export function startCoup(g) {
  if (g.mission) return false;
  const p = g.player;
  const spots = roadSpots(g.world).filter((s) => { const d = (s.x - p.x) ** 2 + (s.y - p.y) ** 2; return d > COUP.near ** 2 && d < COUP.far ** 2; });
  if (!spots.length) return false;
  const s = spots[Math.floor(g.rand() * spots.length)];
  const kind = convoyKind();
  const coach = { kind, x: s.x, y: s.y, route: s.route, i: s.i + 1, dir: 1, heading: 0, speed: 0, phase: 0, coat: kind === 'coach' ? 'grey' : '', r: 0.42, wait: 0, mark: true };
  g.travellers.push(coach);
  const m = { type: 'coup', land: landNo(), coach, reward: COUP.reward, until: g.t + COUP.until, target: { x: s.x, y: s.y } };
  g.mission = m;
  g.events.push({ type: 'mission', state: 'start', mission: m });
  return true;
}

const centre = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
/** Per step while the coup runs; true while it is the running job. */
export function coupStep(g) {
  const m = g.mission, p = g.player;
  if (!m || m.type !== 'coup') return false;
  const h = p.horse, robbed = !!(h && h.mark && h.kind === m.coach.kind);
  if (!robbed && !m.robbed && !g.travellers.includes(m.coach)) { failMission(g); return true; }
  if (m.robbed && !g.horses.some((x) => x.mark && x.kind === m.coach.kind)) { failMission(g); return true; }
  if (robbed && !m.robbed) {
    // the escort comes after you at once, and the whole watch hears of it
    m.robbed = true;
    raise(g, 5, 'coup');
    // the escort rides a little behind the convoy: a short head start, no more
    for (let n = 0, t = 0; n < COUP.escort && t < 60; t++) {
      const a = g.rand() * Math.PI * 2, r = COUP.lead + g.rand() * 4;
      const x = p.x + Math.sin(a) * r, y = p.y - Math.cos(a) * r;
      if (blocked(g.world, x, y, 0.35)) continue;
      const q = makeGuard(x, y, true);
      q.seat = g.seatNo;
      g.guards.push(q); n++;
    }
    deed(g, 'coup', { kind: m.coach.kind });
  }
  if (robbed) {
    let best = null, bd = Infinity;
    for (const r of HEHLERS) { const c = centre(r), d = (c.x - p.x) ** 2 + (c.y - p.y) ** 2; if (d < bd) { bd = d; best = c; } }
    m.target = best || m.target;
    const at = HEHLERS.find((r) => inRect(r, p.x, p.y));
    if (at && h.speed < 3) {
      if (g.wanted > 0) { if (!g.refuseT || g.t - g.refuseT > 4) { g.refuseT = g.t; g.events.push({ type: 'refuse' }); } }
      else {
        p.horse = null; h.rider = false;
        if (g.myHorse === h) g.myHorse = null;
        g.horses.splice(g.horses.indexOf(h), 1);
        p.x = h.x + 1.2; p.y = h.y;
        g.taler += m.reward;
        finishMission(g);
        g.events.push({ type: 'coup', land: m.land }); // after the job's own banner, so this one stays
        return true;
      }
    }
  } else if (!m.robbed) m.target = { x: m.coach.x, y: m.coach.y };
  else { const c = g.horses.find((x) => x.mark && x.kind === m.coach.kind); if (c) m.target = { x: c.x, y: c.y }; }
  if (g.mission === m && g.t > m.until) failMission(g);
  return true;
}
