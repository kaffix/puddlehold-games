// @vitest-environment node
/* Balance bot (not part of the normal run): BOT=1 npx vitest run src/logic/balance.bot.test.ts
 * Builds a maze by always placing the tower that lengthens the enemy path the most (a serpentine emerges),
 * mixes tower types, upgrades once the maze is dense and reports the wave at which the run ends.
 * Optional: BOT_SEEDS=12 BOT_HERO=zauberer */
import { describe, expect, it } from 'vitest';
import { EXIT, H, MAXW, ORDER, SPAWN, TMAX, W, type HeroKind, type TowerKind } from './config';
import { rngFrom } from './rng';
import { createState, type GameState } from './state';
import { startWave, step } from './sim';
import { place, upCost, upgrade } from './towers';
import { TYPES } from './config';

const MIX: TowerKind[] = ['bogen', 'bogen', 'netz', 'katapult', 'gift', 'bogen', 'katapult', 'gift'];


/** Serpentine wall plan: four full-width rows (y = 8, 5, 11, 2) with a gap at alternating ends, so the path zig-zags through
 *  two-row corridors. Cells are listed in build order (the rows nearest the middle first, filled away from the gap). */
const GAP_X: Record<number, number> = { 2: W - 1, 5: 0, 8: W - 1, 11: 0 };
const PLAN: Array<{ x: number; y: number }> = [8, 5, 11, 2].flatMap((y) => {
  const xs = Array.from({ length: W }, (_, x) => x).filter((x) => x !== GAP_X[y]);
  if (GAP_X[y] === 0) xs.reverse(); // fill from the side opposite the gap
  return xs.map((x) => ({ x, y }));
});
function nextCell(s: GameState): { x: number; y: number } | null {
  for (const c of PLAN) if (!s.grid[c.y * W + c.x] && !(c.x === SPAWN.x && c.y === SPAWN.y)) return c;
  return null;
}

/** Spend gold: build while the maze is thin, otherwise upgrade the cheapest tower; returns after nothing affordable is left */
function spend(s: GameState, built: { n: number }): void {
  const skip = new Set<number>();
  for (let guard = 0; guard < 200; guard++) {
    const kind = built.n < 8 ? 'bogen' : MIX[built.n % MIX.length]!; // cheap, fast single-target towers first
    const wantTowers = Math.min(PLAN.length, 8 + s.wave * 2);
    if (s.towers.length < wantTowers) {
      const c = nextCell(s);
      if (c && s.gold >= TYPES[kind].cost) {
        if (place(s, c.x, c.y, kind).ok) { built.n++; continue; }
        skip.add(c.y * W + c.x); // blocked (hero, creep or it would close the path): try the next cell
        const alt = PLAN.find((p) => !s.grid[p.y * W + p.x] && !skip.has(p.y * W + p.x));
        if (alt && place(s, alt.x, alt.y, kind).ok) { built.n++; continue; }
      }
      if (c) break; // cannot afford the tower: save up
    }
    const t = s.towers.filter((x) => x.lvl < TMAX).sort((a, b) => upCost(a) - upCost(b))[0];
    if (!t || s.gold < upCost(t) || !upgrade(s, t).ok) break;
  }
}

export function runBot(seed: number, hero: HeroKind, biome = 'wald', trace: number[] = []): { wave: number; won: boolean; lives: number } {
  const s = createState(seed, biome, hero), rng = rngFrom(seed * 7 + 1), built = { n: 0 };
  for (let w = 1; w <= MAXW; w++) {
    spend(s, built);
    if (!startWave(s)) break;
    for (let t = 0; t < 60 * 60 * 6 && s.phase === 'wave' && !s.over; t++) step(s, 1 / 30, rng);
    trace.push(s.lives);
    if (s.over === 'lose') return { wave: s.wave, won: false, lives: 0 };
  }
  return { wave: s.wave, won: s.over === 'win' || s.wave >= MAXW, lives: s.lives };
}

describe.skipIf(!process.env.BOT)('balance bot', () => {
  it('reports the wave reached per seed', () => {
    const seeds = Number(process.env.BOT_SEEDS ?? 8), hero = (process.env.BOT_HERO ?? 'zauberer') as HeroKind;
    const rows: string[] = [];
    let sum = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      const tr: number[] = [];
      const r = runBot(seed, hero, ['wald', 'winter', 'sand', 'wasser', 'herbst'][seed % 5], tr);
      sum += r.wave; rows.push(`seed ${seed}: wave ${r.wave}${r.won ? ' (won, lives ' + r.lives + ')' : ' (lost)'}  lives per wave: ${tr.join(' ')}`);
    }
    process.stdout.write(rows.join('\n') + `\nmean wave ${(sum / seeds).toFixed(1)}\n`);
    expect(sum).toBeGreaterThan(0);
  });
});
