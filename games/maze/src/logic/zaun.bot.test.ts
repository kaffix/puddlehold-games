// @vitest-environment node
/* Zaunwacht balance bot. The quick check runs always (few seeds); the report with more seeds:
 * BOT=1 BOT_SEEDS=40 npx vitest run src/logic/zaun.bot.test.ts
 * Open fields: fence rows with a gap at alternating ends make a serpentine, guards stand in the corridors.
 * Field path: guards on the free cells that see the most road first. A card is taken by a fixed preference list. */
import { ALLBIOMES } from './map';
import { describe, expect, it } from 'vitest';
import { H, SPAWN, TMAX, W, ZAUN_WAVES, type HeroKind, type TowerKind } from './config';
import { rngFrom } from './rng';
import { createState, type GameState } from './state';
import { startWave, step } from './sim';
import { place, towerCost, upCost, upgrade } from './towers';
import { pickCard, type FieldKind } from './zaun';

const ROWS = [3, 6, 9, 12];
const WALL: Array<{ x: number; y: number }> = ROWS.flatMap((y, i) =>
  Array.from({ length: W }, (_, x) => x).filter((x) => x !== (i % 2 ? 0 : W - 1)).map((x) => ({ x, y })));
const SLOTS: Array<{ x: number; y: number }> = ROWS.flatMap((y) => [2, 5, 8].map((x) => ({ x, y: y + 1 })));
const MIX: TowerKind[] = ['bogen', 'moench', 'bogen', 'netz', 'gift', 'lands', 'katapult', 'bogen', 'moench'];
const PREF = ['lands', 'katapult', 'quick', 'sharp', 'drill', 'bottles', 'eyes', 'rust', 'venom', 'thrift', 'loot', 'savings', 'banner', 'lute'];

function guardKind(s: GameState, n: number): TowerKind {
  for (let i = 0; i < MIX.length; i++) {
    const k = MIX[(n + i) % MIX.length]!;
    if (s.zaun!.unlocked.includes(k)) return k;
  }
  return 'bogen';
}
/** Field path: free cells beside the road, the ones that see the most road first */
function roadSpots(s: GameState): Array<{ x: number; y: number }> {
  const seen = (x: number, y: number): number => {
    let n = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (s.lock[(y + dy) * W + x + dx] && x + dx >= 0 && x + dx < W) n++;
    return n;
  };
  return Array.from({ length: W * H }, (_, i) => ({ x: i % W, y: Math.floor(i / W) }))
    .filter((c) => s.offroad[c.y * W + c.x] && !s.obst[c.y * W + c.x] && !s.towers.some((t) => t.x === c.x && t.y === c.y))
    .sort((a, b) => seen(b.x, b.y) - seen(a.x, a.y));
}
function spend(s: GameState, n: { g: number }): void {
  const fixed = s.zaun!.fixed;
  for (let guard = 0; guard < 300; guard++) {
    const guards = s.towers.filter((t) => t.type !== 'zaun');
    if (guards.length < 3 + s.wave * 2) {
      const k = guardKind(s, n.g);
      const cells = fixed
        ? roadSpots(s)
        : SLOTS.filter((c) => !s.grid[c.y * W + c.x]);
      if (cells.length && s.gold >= towerCost(k, s) && cells.some((c) => place(s, c.x, c.y, k).ok)) { n.g++; continue; }
    }
    if (s.variants.fog && s.items.length < 2 + s.wave / 3 && s.gold >= 6) {
      const c = SLOTS.map((p) => ({ x: p.x + 1, y: p.y })).find((p) => !s.grid[p.y * W + p.x] && !s.items.some((it) => it.x === p.x && it.y === p.y));
      if (c && place(s, c.x, c.y, 'fackel').ok) continue;
    }
    if (!fixed) {
      const w = WALL.find((c) => !s.grid[c.y * W + c.x] && !s.obst[c.y * W + c.x] && !(c.x === SPAWN.x && c.y === SPAWN.y) && !(s.hero.x === c.x && s.hero.y === c.y));
      if (w && s.gold >= towerCost('zaun', s)) { if (!place(s, w.x, w.y, 'zaun').ok) WALL.splice(WALL.indexOf(w), 1); continue; }
    }
    const t = guards.filter((x) => x.lvl < TMAX).sort((a, b) => upCost(a, s) - upCost(b, s))[0];
    if (!t || s.gold < upCost(t, s) || !upgrade(s, t).ok) break;
  }
}

export let lastState: GameState | null = null;
/** Balance reports: called after every wave with the lives lost in it */
export const hooks: { wave: ((n: number, lost: number) => void) | null } = { wave: null };
export function runZaunBot(seed: number, field: FieldKind, hero: HeroKind = 'ritter'): { wave: number; won: boolean; lives: number } {
  WALL.length = 0;
  WALL.push(...ROWS.flatMap((y, i) => Array.from({ length: W }, (_, x) => x).filter((x) => x !== (i % 2 ? 0 : W - 1)).map((x) => ({ x, y }))));
  const s = createState(seed, ALLBIOMES[seed % ALLBIOMES.length]!, hero, false, { zaun: { field } });
  const rng = rngFrom(seed * 7 + 1), n = { g: 0 };
  lastState = s;
  for (let w = 1; w <= ZAUN_WAVES; w++) {
    if (s.zaun!.cards) pickCard(s, PREF.find((id) => s.zaun!.cards!.includes(id)) ?? s.zaun!.cards[0]!);
    spend(s, n);
    if (!startWave(s)) break;
    const l0 = s.lives;
    for (let t = 0; t < 30 * 60 * 6 && s.phase === 'wave' && !s.over; t++) step(s, 1 / 30, rng);
    hooks.wave?.(w, l0 - s.lives);
    if (s.over === 'lose') return { wave: s.wave, won: false, lives: 0 };
  }
  return { wave: s.wave, won: s.over === "win", lives: s.lives };
}

const FIELDS: FieldKind[] = ['wiese', 'feldweg', 'halboffen', 'nebel'];
describe('Zaunwacht balance', () => {
  // Over 16 seeds the simple bot has to win at least one run and lose at least one. That takes
  // about 6 s, so the limit sits well above vitest's 5 s default for a busy runner.
  it('a simple bot wins some runs and loses some', { timeout: 60000 }, () => {
    let won = 0, runs = 0;
    for (let seed = 1; seed <= 16; seed++) { runs++; if (runZaunBot(seed, FIELDS[seed % 4]!).won) won++; }
    expect(won).toBeGreaterThan(0);
    expect(won).toBeLessThan(runs);
  });
  it.skipIf(!process.env.BOT)('report', { timeout: 600000 }, () => {
    const seeds = Number(process.env.BOT_SEEDS ?? 20);
    for (const f of FIELDS) {
      const r = Array.from({ length: seeds }, (_, i) => runZaunBot(i + 1, f));
      const won = r.filter((x) => x.won).length;
      process.stdout.write(`${f}: won ${won}/${seeds}, mean wave ${(r.reduce((a, x) => a + x.wave, 0) / seeds).toFixed(1)}, waves ${r.map((x) => (x.won ? "W" + x.lives : x.wave)).join(" ")}\n`);
    }
  });
});
