/* Daily maze: one map for everybody per UTC day (area, hero, variants and seed come from the date),
 * ranked in its own Chronik list `maze@YYYYMMDD`. */
import { HORDER, type HeroKind } from './config';
import { BIOORDER, THEMES } from './map';
import { rngFrom } from './rng';
import type { Variants } from './variants';

export interface Daily { day: string; seed: number; biome: string; hero: HeroKind; variants: Variants }

/** UTC day as YYYYMMDD */
export function utcDay(ms: number = Date.now()): string { return new Date(ms).toISOString().slice(0, 10).replace(/-/g, ''); }

export function dailyOf(day: string): Daily {
  let h = 2166136261;
  for (const c of 'maze' + day) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const rng = rngFrom(h);
  const seed = Math.floor(rng() * 2 ** 31);
  // fixed list, so a day keeps its map when new worlds are added
  const pool = [...BIOORDER, ...THEMES];
  const biome = pool[Math.floor(rng() * pool.length)]!;
  const hero = HORDER[Math.floor(rng() * HORDER.length)]!;
  const variants: Variants = { fog: rng() < 0.5, traps: rng() < 0.5, hunter: rng() < 0.5 };
  // at least one variant, so the daily maze is never a plain game
  if (!variants.fog && !variants.traps && !variants.hunter) variants[(['fog', 'traps', 'hunter'] as const)[Math.floor(rng() * 3)]!] = true;
  return { day, seed, biome, hero, variants };
}
