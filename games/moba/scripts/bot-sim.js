// Headless balance probe: a full 4v4 bot match without a browser.
// Usage: node scripts/bot-sim.js [minutes=40] [seed=7] [difficulty=normal]
import { Game } from '../shared/game.js';

const minutes = Number(process.argv[2] || 40);
const seed = Number(process.argv[3] || 7);
const difficulty = process.argv[4] || 'normal';
const g = new Game({ seed, autostart: true, difficulty });
const t0 = Date.now();
let last = 0;
while (g.time < minutes * 60 && !g.result) {
  g.step(1 / 30);
  g.drainEvents();
  if (g.time - last >= 120) {
    last = g.time;
    const tw = [0, 1].map((t) => `${g.towers[t].filter((x) => !x.dead).length}/${g.barracks[t].filter((x) => !x.dead).length}`);
    console.log(`t=${(g.time / 60).toFixed(1)} score ${g.score} towers/barracks ${tw.join(' ')} units ${g.units.size}`);
    console.log('  ' + g.heroes().map((h) => `${h.type}${h.team}:L${h.level} ${h.kills}/${h.deaths} lh${h.lastHits} g${Math.floor(h.gold)}`).join(' | '));
  }
}
console.log(`result ${g.result} winner ${g.winner} after ${(g.time / 60).toFixed(1)} min (${Date.now() - t0} ms)`);
