// What the end of the story and the wanted-poster grade do to the world (Drei Enden and
// Steckbrief-Grade, draft sections 4 and 10.6, 15.11.2026). main.js hands the progress
// (coup.js) to each new town in free play; sim.js, riot.js and gangs.js read g.rules.
//   free:  the register burnt. The watch moves out (few patrols), the folk cheer and tell nobody,
//          the gangs grow stronger.
//   lord:  the register kept. Every cart pays toll to the new lord of all hooves, but the folk
//          see a new count in him: uprisings come more often.
//   sold:  the register sold to a gang. It rules every land (all quarters but the keep), the
//          other two hate you.
// Each grade: seven forks, a faster and bigger watch, fewer horses, more fame.
import { BURGBERG } from './gangs.js';
import { isBoat } from './sim.js';

export const END_RULE = {
  free: { patrol: 0.35, folkQuiet: true, memBonus: 2 },
  lord: { riotMul: 0.55 },
  sold: {},
};
export const TOLL = { every: 60, pay: 40 }; // the lord's toll
export const SOLD_PAY = 2000; // what the gang pays for the register, once
export const GRADE = { guard: 0.06, patrol: 0.15, horses: 0.1, fame: 0.25 };

export const fameMul = (pr) => 1 + GRADE.fame * (pr?.grade || 0);

/** Sets g.rules from the progress and changes the new town to match. */
export function applyRules(g, pr) {
  const r = { patrol: 1, guardMul: 1, maxWanted: 6, riotMul: 1, horseKeep: 1, memBonus: 0, folkQuiet: false };
  const end = pr && pr.end && pr.endAt >= 0 ? pr.end : null;
  if (end) Object.assign(r, END_RULE[end]);
  const gr = pr?.grade || 0;
  if (gr) {
    r.maxWanted = 7;
    r.guardMul = 1 + GRADE.guard * gr;
    r.patrol *= 1 + GRADE.patrol * gr;
    r.horseKeep = Math.max(0.5, 1 - GRADE.horses * gr);
  }
  r.end = end; r.grade = gr;
  g.rules = r;
  if (r.horseKeep < 1) g.horses = g.horses.filter((h) => h.stolen || h.studId !== undefined || isBoat(h) || g.rand() < r.horseKeep);
  if (end === 'sold') {
    const gi = pr.endGang;
    for (let d = 0; d < g.turf.length; d++) if (d !== BURGBERG) g.turf[d] = gi;
    g.rep = g.rep.map((v, i) => (i === gi ? 80 : -70));
  }
}

/** Per step: the lord's toll. */
export function endStep(g, dt) {
  if (g.rules?.end !== 'lord' || (g.endT = (g.endT ?? TOLL.every) - dt) > 0) return;
  g.endT = TOLL.every;
  g.taler += TOLL.pay;
  g.events.push({ type: 'toll', pay: TOLL.pay });
}
