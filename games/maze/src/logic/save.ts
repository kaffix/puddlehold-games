/* Run snapshot between waves (ZAU-07, ZAU-11): a reload, a pull-to-refresh or the language switch must not cost the game.
 * Only the build phase is saved (no creeps, no shots in flight), so a reload never gives a second try at a wave.
 * Pure logic; the browser side (sessionStorage) lives in src/app/runSave.ts. */
import { H, W, type HeroKind, type TowerKind } from './config';
import { field } from './path';
import type { GameState, Item, SkillKey, Tower } from './state';
import type { Variants } from './variants';
import type { FieldKind, Mods } from './zaun';

export const SAVE_V = 1;
export interface RunOptions {
  seed: number; biome: string; hero: HeroKind; variants: Variants; daily: string | null; zaun: { field: FieldKind } | null;
}
export interface RunSnapshot {
  v: number;
  opts: RunOptions;
  lives: number; gold: number; wave: number; t: number;
  grid: number[];
  towers: Tower[]; items: Item[]; gates: boolean[];
  hero: { x: number; y: number; lvl: number; xp: number; sp: number; sk: Record<SkillKey, number>; cd1: number; cd2: number };
  zaun: { mods: Mods; unlocked: TowerKind[]; cards: string[] | null; picked: string[]; rerolls: number; draws: number } | null;
  /** Chronicle report: seconds played and kills before the reload */
  dur: number; kills: number;
}

/** A run worth keeping: single player, hero chosen, build phase, something built or a wave played */
export function canSave(s: GameState): boolean {
  return !s.mp && !s.over && !s.picking && s.phase === 'build' && (s.wave > 0 || s.towers.length > 0);
}

export function snapshot(s: GameState, play: { dur: number; kills: number }): RunSnapshot {
  const h = s.hero, z = s.zaun;
  return {
    v: SAVE_V,
    opts: { seed: s.seed, biome: s.biomeKey, hero: h.kind, variants: { ...s.variants }, daily: s.daily, zaun: z ? { field: z.field } : null },
    lives: s.lives, gold: s.gold, wave: s.wave, t: s.t,
    grid: Array.from(s.grid),
    towers: s.towers.map((t) => ({ ...t })), items: s.items.map((it) => ({ ...it })), gates: s.gates.map((g) => g.open),
    hero: { x: Math.round(h.x), y: Math.round(h.y), lvl: h.lvl, xp: h.xp, sp: h.sp, sk: { ...h.sk }, cd1: h.cd1, cd2: h.cd2 },
    zaun: z ? { mods: structuredCopy(z.mods), unlocked: [...z.unlocked], cards: z.cards ? [...z.cards] : null, picked: [...z.picked], rerolls: z.rerolls, draws: z.draws } : null,
    dur: Math.max(0, play.dur), kills: Math.max(0, play.kills),
  };
}
const structuredCopy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** Shape check of a stored snapshot (old versions or broken storage are dropped, never half applied) */
export function parseSnapshot(raw: string | null): RunSnapshot | null {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as RunSnapshot;
    if (!j || j.v !== SAVE_V || !j.opts || !num(j.opts.seed) || typeof j.opts.biome !== 'string') return null;
    if (!num(j.lives) || !num(j.gold) || !num(j.wave) || !Array.isArray(j.grid) || j.grid.length !== W * H) return null;
    if (!Array.isArray(j.towers) || !Array.isArray(j.items) || !Array.isArray(j.gates) || !j.hero || !num(j.hero.lvl)) return null;
    return j;
  } catch { return null; }
}

/** Writes the snapshot into a fresh state of the same game (createState with the snapshot options) */
export function applySnapshot(s: GameState, snap: RunSnapshot): boolean {
  if (s.seed !== snap.opts.seed || s.biomeKey !== snap.opts.biome || !!s.zaun !== !!snap.zaun || s.gates.length !== snap.gates.length) return false;
  s.lives = snap.lives; s.gold = snap.gold; s.wave = snap.wave; s.t = snap.t;
  s.phase = 'build'; s.picking = false;
  s.grid = Uint8Array.from(snap.grid);
  s.towers = snap.towers.map((t) => ({ ...t }));
  s.items = snap.items.map((it) => ({ ...it }));
  s.gates.forEach((g, i) => { g.open = !!snap.gates[i]; });
  s.D = field(s.grid);
  const h = s.hero, sh = snap.hero;
  h.x = h.tx = sh.x; h.y = h.ty = sh.y; h.path = []; h.goal = null;
  h.lvl = sh.lvl; h.xp = sh.xp; h.sp = sh.sp; h.sk = { ...sh.sk }; h.cd1 = sh.cd1; h.cd2 = sh.cd2;
  if (s.zaun && snap.zaun) Object.assign(s.zaun, structuredCopy(snap.zaun));
  return true;
}
