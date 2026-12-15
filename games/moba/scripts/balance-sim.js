// Balance probe over many bot matches: win rate, kills/deaths and hero damage per hero.
// Every seed shuffles a fresh line-up of 8 out of 20 heroes. Runs on all CPU cores.
// Usage: node scripts/balance-sim.js [games=150] [firstSeed=1] [difficulty=normal] [mirror]
// mirror: every line-up is played twice, once from each side, so a line-up that happens to
// favour one side does not show up as a side advantage, and per-hero numbers get steadier.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import { Game } from '../shared/game.js';

const MAX_MIN = 45;

function play(seed, difficulty, swap) {
  const g = new Game({ seed, difficulty });
  if (swap) {
    const types = g.seats.map((s) => g.units.get(s.heroId).type);
    g.seats.forEach((s, i) => { g.makeHero(s, types[(i + 4) % 8]); g.setBot(s); });
  }
  g.start();
  while (g.time < MAX_MIN * 60 && !g.result) { g.step(1 / 30); g.drainEvents(); }
  return {
    seed, swap, winner: g.winner, min: g.time / 60,
    heroes: g.heroes().map((h) => ({ type: h.type, team: h.team, k: h.kills, d: h.deaths, dealt: h.dealt, gold: Math.floor(h.gold) })),
  };
}

if (!isMainThread) {
  for (const [seed, swap] of workerData.seeds) parentPort.postMessage(play(seed, workerData.difficulty, swap));
} else {
  const games = Number(process.argv[2] || 150);
  const first = Number(process.argv[3] || 1);
  const difficulty = process.argv[4] || 'normal';
  const n = Math.max(1, Math.min(os.cpus().length, games));
  const mirrored = process.argv[5] === 'mirror';
  // games counts matches: in mirror mode every seed is played twice, from both sides.
  const seeds = Array.from({ length: games }, (_, i) => (mirrored ? [first + (i >> 1), i % 2 === 1] : [first + i, false]));
  const results = [];
  await Promise.all(Array.from({ length: n }, (_, w) => new Promise((resolve, reject) => {
    const wk = new Worker(new URL(import.meta.url), { workerData: { seeds: seeds.filter((_, i) => i % n === w), difficulty } });
    wk.on('message', (r) => { results.push(r); process.stderr.write(`\r${results.length}/${games}`); });
    wk.on('error', reject);
    wk.on('exit', resolve);
  })));
  process.stderr.write('\n');
  const per = {};
  const side = [0, 0];
  let mins = 0, kills = 0, undecided = 0;
  for (const r of results) {
    mins += r.min;
    if (r.winner < 0) undecided++; else side[r.winner]++;
    for (const h of r.heroes) {
      const s = (per[h.type] ||= { n: 0, w: 0, k: 0, d: 0, dpm: 0 });
      s.n++; s.k += h.k; s.d += h.d; s.dpm += h.dealt / Math.max(1, r.min);
      if (h.team === r.winner) s.w++;
      kills += h.k;
    }
  }
  const rows = Object.entries(per).map(([t, s]) => [t, (100 * s.w) / s.n, s.n, s.k / s.n, s.d / s.n, s.dpm / s.n]).sort((a, b) => b[1] - a[1]);
  console.log(`${games} games (${difficulty}${mirrored ? ', mirrored' : ''}), Mumpitz ${side[0]} : Morast ${side[1]}, undecided ${undecided}, avg ${(mins / games).toFixed(1)} min, ${(kills / games).toFixed(1)} kills`);
  console.log('hero           win%   games  kills deaths  dmg/min');
  for (const [t, w, gN, k, d, dpm] of rows) console.log(`${t.padEnd(14)} ${w.toFixed(1).padStart(5)} ${String(gN).padStart(6)} ${k.toFixed(1).padStart(6)} ${d.toFixed(1).padStart(6)} ${dpm.toFixed(0).padStart(8)}`);
}
