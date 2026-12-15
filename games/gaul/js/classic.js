// Classic mode (Klassik-Modus, 13.11.2026): one run of 15 minutes with three horseshoes on
// the fixed land. Thaler earned (not what is left in the purse) and horses sold make the score,
// lasting the whole run adds a bonus. The Chronik worker computes the same score from the report
// (worker/src/index.js, game 'gaul'), so the list cannot be fed a score of the client's own.
export const CLASSIC = { time: 900, seed: 7, perHorse: 25, finish: 1500 };

/** A run: classic by default, or the daily raid (daily.js) with its own length and bonus. */
export function newRun(time = CLASSIC.time, finish = CLASSIC.finish) { return { t: 0, earned: 0, sold: 0, last: null, over: null, time, finish }; }

/** Counts one tick of the run; returns 'win' (time is up) or 'loss' (all horseshoes gone) once. */
export function runStep(run, g, dt) {
  if (run.over) return null;
  run.t += dt;
  // income only: a fine at the watch or a purchase does not lower the score
  if (run.last !== null && g.taler > run.last) run.earned += g.taler - run.last;
  run.last = g.taler;
  for (const e of g.events) {
    if (e.type === 'sold') run.sold++;
    else if (e.type === 'gameover') run.over = 'loss';
  }
  if (!run.over && run.t >= (run.time ?? CLASSIC.time)) run.over = 'win';
  return run.over;
}

export const runScore = (run) => run.earned + run.sold * CLASSIC.perHorse + (run.over === 'win' ? run.finish ?? CLASSIC.finish : 0);
export const runLeft = (run) => Math.max(0, (run.time ?? CLASSIC.time) - run.t);
