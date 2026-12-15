// Balancing sim for Pfützenhüpfer: bots with human-like timing error play full rounds.
// node scripts/hops-sim.js [rounds]
import { HOPS, createRun, press, release, step, chargeFor } from '../shared/hops.js';

const rounds = Number(process.argv[2]) || 300;
const gauss = (r) => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
const mk = (seed) => { let s = seed; return () => { s = (s * 1103515245 + 12345) >>> 0; return s / 4294967296; }; };

// sigma: spread of the release moment in seconds; think: pause before pressing again
const SKILL = { neu: { sigma: 0.11, think: 0.5 }, normal: { sigma: 0.07, think: 0.35 }, gut: { sigma: 0.04, think: 0.25 } };

function play(seed, { sigma, think }) {
  const g = createRun(seed), r = mk(seed * 7 + 1);
  let wait = think, hold = 0, held = 0;
  while (!g.over) {
    if (g.mode === 'stand' && !g.charging) {
      wait -= HOPS.TICK;
      if (wait <= 0) {
        const next = g.puddles[g.on + 1] && g.puddles.find((p, i) => i > g.on && p.x > g.x + 5);
        hold = chargeFor(next.x - g.x) * HOPS.SWEEP + gauss(r) * sigma;
        held = 0; press(g);
      }
    }
    if (g.charging) {
      held += HOPS.TICK;
      if (held >= hold) { release(g, Math.max(0, hold)); wait = think * (0.7 + 0.6 * r()); }
    }
    step(g);
    g.events.length = 0;
  }
  return g;
}

for (const [name, skill] of Object.entries(SKILL)) {
  const res = Array.from({ length: rounds }, (_, i) => play(i + 1, skill));
  const avg = (f) => (res.reduce((a, g) => a + f(g), 0) / res.length);
  const scores = res.map((g) => g.score).sort((a, b) => a - b);
  console.log(`${name.padEnd(7)} Punkte Ø ${avg((g) => g.score).toFixed(1)} (Median ${scores[res.length >> 1]}, max ${scores.at(-1)}), `
    + `Sprünge Ø ${avg((g) => g.hops).toFixed(1)}, Schlamm ${(100 * avg((g) => g.misses / g.hops)).toFixed(0)} %, `
    + `Volltreffer ${(100 * avg((g) => g.bulls / g.hops)).toFixed(0)} %, Rundenlänge Ø ${avg((g) => HOPS.ROUND + g.bulls * HOPS.BONUS_TIME).toFixed(0)} s`);
}
