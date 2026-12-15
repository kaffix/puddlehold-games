// Legend ranks and the thief's craft (Legende-Stufen und Diebeshandwerk, draft 10.1, 15.11.2026).
// Fame grows from everything the thief does: jobs, sales, quarters, uprisings, coups, perks, boss
// horses and escapes. Five ranks from Strauchdieb to Legende; every rank brings two craft points,
// every coup one more. The craft has four branches of three steps each. Fame and craft outlive a
// game over and are saved by main.js; classic and daily runs play without them (skill counts there).

export const RANKS = ['strauch', 'ross', 'plage', 'schreck', 'legende'];
export const FAME_AT = [0, 300, 900, 2000, 4000];
export const BRANCHES = ['finger', 'zuegel', 'fluester', 'schatten'];
export const MAX_LV = 3;
// fame for each kind of deed; an escape counts per fork it started from
export const GAIN = { job: 15, sold: 3, turf: 60, riot: 40, coup: 250, perk: 30, boss: 80, escape: 4, defend: 40 };
// what the craft does, read by sim.js and gangs.js (steps 1..3 of each branch)
export const CRAFT = {
  quiet: 0.75, // finger 1: witnesses see a theft from three quarters as far
  pick: [3, 8], // finger 2: a shoved passer-by loses a few thaler, once
  // finger 3: the folk no longer call the watch about a stolen horse, only the watch itself sees it
  turn: 1.2, // zuegel 1: saddle horses turn faster
  cart: 1.12, // zuegel 2: carts and coaches run and turn better
  breath: 0.75, // zuegel 3: a gallop tires the horse less
  whistle: 1.6, // fluester 1: the whistle carries farther
  // fluester 2: no horse stops dead (donkey, Dickkopf); fluester 3: nobody pulls you off a horse
  cool: [1, 0.8, 0.8, 0.6], // schatten 1 and 3: the watch forgets you sooner
  paint: 0.6, // schatten 2: the painter asks less
};

export function newCraft() { return { fame: 0, finger: 0, zuegel: 0, fluester: 0, schatten: 0 }; }
export function loadCraft(o) {
  const c = newCraft();
  if (!o || typeof o !== 'object') return c;
  c.fame = Number.isFinite(o.fame) && o.fame > 0 ? Math.floor(o.fame) : 0;
  for (const b of BRANCHES) c[b] = Math.max(0, Math.min(MAX_LV, o[b] | 0));
  return c;
}
export function rankOf(fame) {
  let r = 0;
  for (let i = 0; i < FAME_AT.length; i++) if (fame >= FAME_AT[i]) r = i;
  return r;
}
export const spent = (c) => BRANCHES.reduce((n, b) => n + c[b], 0);
/** Craft points left: two per rank above the first, one per coup done. */
export const points = (c, coups = 0) => Math.max(0, rankOf(c.fame) * 2 + coups - spent(c));
/** Learns the next step of a branch; false when no point is left or the branch is full. */
export function learn(c, branch, coups = 0) {
  if (!BRANCHES.includes(branch) || c[branch] >= MAX_LV || points(c, coups) <= 0) return false;
  c[branch]++;
  return true;
}
/** Fame to the next rank, or null at the top: [have since this rank, needed for the next]. */
export function toNext(fame) {
  const r = rankOf(fame);
  if (r >= RANKS.length - 1) return null;
  return [fame - FAME_AT[r], FAME_AT[r + 1] - FAME_AT[r]];
}

/** Reads this frame's events into fame. run keeps the escape under way. mul: wanted-poster grade.
 *  Returns the rank reached when it went up, else -1. */
export function fameStep(c, run, g, mul = 1) {
  const before = rankOf(c.fame);
  let add = 0;
  if (g.wanted > 0) run.top = Math.max(run.top || 0, g.wanted);
  for (const e of g.events) {
    if (e.type === 'mission' && e.state === 'done') add += e.mission.type === 'defend' ? GAIN.defend : GAIN.job;
    else if (e.type === 'sold') add += GAIN.sold;
    else if (e.type === 'turf') add += GAIN.turf;
    else if (e.type === 'riot' && e.state === 'won') add += GAIN.riot;
    else if (e.type === 'coup') add += GAIN.coup;
    else if (e.type === 'perk') add += GAIN.perk;
    else if (e.type === 'bossHorse') add += GAIN.boss;
    else if (e.type === 'wanted' && e.level === 0) { if (e.why === 'cool' && run.top >= 2) add += GAIN.escape * run.top; run.top = 0; }
    else if (e.type === 'caught' || e.type === 'gameover') run.top = 0;
  }
  if (add > 0) c.fame += Math.round(add * mul);
  const now = rankOf(c.fame);
  return now > before ? now : -1;
}
