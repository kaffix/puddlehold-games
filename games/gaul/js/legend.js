// Moritaten (13.11.2026): the thief's records become ballads. The legend notes the longest
// escape, the biggest sale, the fastest horse of the stud, quarters won, gang bosses beaten, perks
// earned, uprisings won and a full stud book; the ballad singer sings them and the crier calls a new one out.
// It outlives a game over and is saved by main.js.
import { tempo } from './stud.js';

export const RECORDS = ['escape', 'coup', 'fastest', 'quarters', 'bosses', 'riots', 'perks', 'foals', 'book'];
// a record only becomes a ballad once it is worth singing about
const WORTH = { escape: 30, coup: 100, fastest: 105, quarters: 1, bosses: 1, riots: 1, perks: 1, foals: 1, book: 1 };

export function newLegend() { return Object.fromEntries(RECORDS.map((k) => [k, 0])); }
export function loadLegend(o) {
  const L = newLegend();
  if (o && typeof o === 'object') for (const k of RECORDS) if (Number.isFinite(o[k]) && o[k] > 0) L[k] = Math.round(o[k]);
  return L;
}

/** The ballads that can be sung: [key, value] for every record worth it. */
export function moritaten(L) {
  return L ? RECORDS.filter((k) => L[k] >= WORTH[k]).map((k) => [k, L[k]]) : [];
}

/** Reads this frame's events into the legend. Returns the records that were set, as [key, value]. */
export function legendStep(L, run, g, dt) {
  const out = [];
  const set = (k, v) => {
    if (v <= L[k]) return;
    const was = L[k] >= WORTH[k];
    L[k] = v;
    if (v >= WORTH[k] || was) out.push([k, v]);
  };
  // the escape runs from the first fork until the watch gives up, unless they catch you
  if (g.wanted > 0) { run.chase = (run.chase || 0) + dt; run.top = Math.max(run.top || 0, g.wanted); }
  for (const e of g.events) {
    if (e.type === 'wanted' && e.level === 0 && run.chase) { set('escape', Math.round(run.chase)); run.chase = 0; run.top = 0; }
    else if (e.type === 'caught' || e.type === 'gameover') { run.chase = 0; run.top = 0; }
    else if (e.type === 'sold') set('coup', e.price);
    else if (e.type === 'turf') set('quarters', L.quarters + 1);
    else if (e.type === 'bossHorse') set('bosses', L.bosses + 1);
    else if (e.type === 'perk') set('perks', L.perks + 1);
    else if (e.type === 'riot' && e.state === 'won') set('riots', L.riots + 1);
    else if (e.type === 'stud' && e.what === 'foal') { set('foals', L.foals + 1); set('fastest', tempo(e.gene)); }
    else if (e.type === 'stud' && e.what === 'stabled') { const h = g.stud.horses.at(-1); if (h) set('fastest', tempo(h.gene)); }
    else if (e.type === 'stud' && e.what === 'bookDone') set('book', 1);
  }
  return out;
}
