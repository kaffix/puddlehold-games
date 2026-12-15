// Balancing sim for Matschkegeln: bots aim by trying angles on a copy of the run.
// node scripts/kegeln-sim.js [runs] [angles]
import { K, createRun, throwBalls, step, choosePerk, level } from '../shared/kegeln.js';

const runs = Number(process.argv[2]) || 20;
const ANGLES = Number(process.argv[3]) || 16;
// noise: aim error in radians (a person never hits the exact angle)
// neu: aims straight at one of the lowest pins; normal/gut: try angles on a copy (like a player
// who knows the field), then throw with an aim error, so a lucky exact bounce is not counted on.
const SKILL = { neu: { angles: 0, noise: 0.05 }, normal: { angles: ANGLES, noise: 0.04 }, gut: { angles: ANGLES * 2, noise: 0.015 } };
const PRIO = ['heavy', 'more', 'splash', 'bank', 'crit', 'pierce', 'heart', 'mire', 'shovel'];

function playTurn(g) { let n = 0; while (g.phase === 'fly' && n++ < 20000) { step(g); g.events.length = 0; } }
function value(g0, a) {
  const g = structuredClone(g0);
  throwBalls(g, Math.cos(a), -Math.sin(a));
  let dmg = 0, picks = 0;
  while (g.phase === 'fly') {
    step(g);
    for (const e of g.events) { if (e.type === 'hit') dmg += e.n; if (e.type === 'pickup') picks += e.kind === 'ball' ? 3 : 6; if (e.type === 'down') dmg += 2 * (1 + e.row); }
    g.events.length = 0;
  }
  return dmg + picks - (g.phase === 'over' ? 1000 : 0) - (g.hearts < g0.hearts ? 50 : 0);
}
const mk = (seed) => { let s = seed; return () => { s = (s * 1103515245 + 12345) >>> 0; return s / 4294967296; }; };

function play(seed, sk) {
  const g = createRun(seed), r = mk(seed * 31 + 7);
  let turns = 0;
  while (g.phase !== 'over' && turns < 100) {
    if (g.phase === 'perk') {
      const i = g.offer.map((p) => PRIO.indexOf(p) + (p === 'heart' && g.hearts < 2 ? -10 : 0)).reduce((b, v, i, a) => (v < a[b] ? i : b), 0);
      choosePerk(g, i); continue;
    }
    let best = -1e9, ba = Math.PI / 2;
    if (!sk.angles) {
      const low = Math.max(...g.targets.map((t) => t.row));
      const c = g.targets.filter((t) => t.row >= low - 1);
      const t = c[Math.floor(r() * c.length)] || { col: 3, row: 0 };
      ba = Math.atan2(K.H - (t.row + 0.5) * K.CELL, (t.col + 0.5) * K.CELL - g.lx);
    }
    for (let i = 0; i < sk.angles; i++) {
      const a = 0.15 + (Math.PI - 0.3) * (sk.angles === 1 ? 0.5 : i / (sk.angles - 1)) + (r() - 0.5) * 0.05;
      const v = value(g, a);
      if (v > best) { best = v; ba = a; }
    }
    ba += (r() - 0.5) * 2 * sk.noise;
    throwBalls(g, Math.cos(ba), -Math.sin(ba));
    playTurn(g); turns++;
  }
  return { wave: g.wave, score: g.score, balls: g.balls, perks: g.perks };
}

for (const [name, sk] of Object.entries(SKILL)) {
  const res = [];
  const t0 = Date.now();
  for (let i = 0; i < runs; i++) res.push(play(1000 + i, sk));
  const w = res.map((x) => x.wave).sort((a, b) => a - b);
  const avg = (a) => (a.reduce((s, x) => s + x, 0) / a.length).toFixed(1);
  console.log(`${name.padEnd(7)} rounds median ${w[w.length >> 1]} (min ${w[0]}, max ${w[w.length - 1]}), score avg ${avg(res.map((x) => x.score))}, balls avg ${avg(res.map((x) => x.balls))}, ${((Date.now() - t0) / runs / 1000).toFixed(1)} s/run`);
}
