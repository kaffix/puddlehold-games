// Balance probe without a browser: bots play whole nights and report how long they last.
// Usage: node scripts/bot-sim.js [players=1] [runs=3] [hero]
import { Game } from '../shared/game.js';
import { HERO_LIST } from '../shared/data.js';
import { botInput, botChoice, isMelee } from '../shared/bot.js';

const players = Number(process.argv[2] || 1);
const runs = Number(process.argv[3] || 3);
const only = process.argv[4];

for (const hero of only ? [only] : HERO_LIST) {
  const rows = [];
  for (let r = 0; r < runs; r++) {
    const g = new Game({ seed: 1000 + r });
    for (let i = 0; i < players; i++) g.addPlayer({ id: `b${i}`, name: `Bot ${i + 1}`, hero: i ? HERO_LIST[i % HERO_LIST.length] : hero });
    const t0 = performance.now();
    let maxEnemies = 0;
    while (!g.result && g.t < 30 * 60) {
      for (const p of g.players) {
        if (!p.alive) continue;
        g.setInput(p.id, botInput(g, p, { melee: isMelee(g, p) }));
        if (p.offer) g.choose(p.id, botChoice(p.offer, p));
      }
      g.step();
      g.events.length = 0;
      maxEnemies = Math.max(maxEnemies, g.enemies.length);
    }
    const ms = performance.now() - t0;
    const s = g.summary();
    rows.push(`${g.result} ${Math.floor(s.seconds / 60)}:${String(s.seconds % 60).padStart(2, '0')} kills ${s.kills} bosses ${s.bosses} lvl ${g.players[0].level} max enemies ${maxEnemies} score ${s.score} (${(ms / g.tick).toFixed(2)} ms/tick)`);
  }
  console.log(`${hero} x${players}:\n  ${rows.join('\n  ')}`);
}
