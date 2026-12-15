/* Spielzustand der reinen Simulation (entspricht dem globalen S aus reference/legacy.html, ohne DOM/Audio) */
import { H, W, type HeroKind, type TowerKind } from './config';
import { BIOMES, genFloor, setBiome, type Biome, type Obstacle, type ObstType } from './map';
import { genField, newRun, ZAUN_GOLD, type FieldKind, type ZaunRun } from './zaun';
import { genGates, NO_VARIANTS, type Gate, type Variants } from './variants';
import { field, type Cell } from './path';
import { rngFrom } from './rng';
import type { EnemyDef } from './waves';

export interface Enemy {
  x: number; y: number; tx: number; ty: number;
  hp: number; maxhp: number; speed: number; fly: boolean; boss: boolean; kind: string; reward: number;
  /** Laufanimation (nur Optik) */
  ph: number;
  slowT: number; slowF: number; poisonT: number; poisonDps: number; stunT: number;
  dead: boolean;
  sent?: boolean;
  /** Hunter variant: chases the hero instead of walking to the castle */
  hunt?: boolean;
  /** Hunter: cells still to walk and seconds until the route is recomputed */
  route?: Cell[]; routeT?: number;
  /** Zaunwacht foes: flat armor, lives lost and gold stolen at the castle */
  armor?: number; harm?: number; steal?: number;
}

export interface Tower { x: number; y: number; type: TowerKind; lvl: number; cd: number; invested: number }

/** Cheap board items of the variants: torches light up the fog, spikes hurt creeps in a steady beat */
export type ItemKind = 'fackel' | 'stachel';
export type BuildKind = TowerKind | ItemKind;
export interface Item { x: number; y: number; kind: ItemKind }

export type ShotType = TowerKind | 'bolt' | 'spear' | 'feuer';
export interface Shot {
  x: number; y: number; tx: number; ty: number; target: Enemy | null; type: ShotType;
  dmg: number; spd: number; d0: number;
  lvl?: number; rad?: number; hero?: boolean; done?: boolean;
}

export type SkillKey = 'str' | 'spd' | 'a1' | 'a2' | 'pas';
export interface Hero {
  kind: HeroKind;
  x: number; y: number; tx: number; ty: number;
  path: Cell[]; goal: Cell | null;
  lvl: number; xp: number; sp: number;
  sk: Record<SkillKey, number>;
  atkCd: number; cd1: number; cd2: number; rageT: number;
  /** Seconds the hero is stunned (caught by the hunter) */
  stunT: number;
}

/** Bestellung im Creep-Shop: w = Welle, für die gekauft wurde; c = Anzahl je Art */
export interface SendOrder { w: number; c: Record<string, number> }

/** Optischer Effekt (früher S.fx); der Renderer altert ihn selbst über t/max */
export interface Fx {
  kind: 'ring' | 'slash' | 'pop' | 'cloud';
  x: number; y: number; max: number; color: string;
  r?: number; tx?: number; ty?: number;
}

/** Language-neutral text: i18n key plus parameters (nested refs are resolved by the UI) */
export type TextParam = string | number | TextRef;
export interface TextRef { key: string; params?: Record<string, TextParam> }
export function txt(key: string, params?: Record<string, TextParam>): TextRef { return params ? { key, params } : { key }; }
/** Area-specific wave title of a creep kind (resolved by the UI per language) */
export function creepTitle(kind: string, biome: string): TextRef { return { key: 'creep.title', params: { kind, biome } }; }

/** Ereignisse für Rendering/Audio/UI; die Simulation erzeugt sie nur */
export type SimEvent =
  | { type: 'sound'; name: string }
  | { type: 'fx'; fx: Fx }
  | { type: 'msg'; text: TextRef; error?: boolean }
  | { type: 'banner'; title: TextRef; sub: TextRef }
  | { type: 'waveStart'; wave: number; kind: string; extra: number; fly?: boolean }
  | { type: 'waveEnd'; wave: number; bonus: number; interest: number; income: number }
  | { type: 'spawn'; kind: string; boss: boolean }
  | { type: 'kill'; kind: string; x: number; y: number; gold: number; byHero: boolean }
  | { type: 'leak'; kind: string; lives: number }
  | { type: 'levelUp'; lvl: number }
  | { type: 'allWavesDone' }
  | { type: 'over'; result: 'win' | 'lose' | 'draw'; text: TextRef };

export interface GameState {
  seed: number;
  biomeKey: string;
  biome: Biome;
  obstList: Obstacle[];
  obstMap: Record<number, ObstType>;
  lives: number; gold: number; wave: number;
  phase: 'build' | 'wave';
  towers: Tower[]; enemies: Enemy[]; shots: Shot[];
  queue: EnemyDef[]; spawnT: number; spawnGap: number;
  build: BuildKind;
  over: null | 'win' | 'lose';
  grid: Uint8Array; obst: Uint8Array; D: Int16Array;
  picking: boolean;
  hero: Hero;
  /** Mehrspieler: gestartet? (MP && MP.started) */
  mp: boolean;
  /** Mehrspieler: MP.ready (Welle, für die man bereit ist) */
  ready: number;
  income: number;
  order: SendOrder | null;
  /** Ereignispuffer; step() bzw. drainEvents() leeren ihn */
  events: SimEvent[];
  /** Variants switched on for this game (fog, traps, hunter) */
  variants: Variants;
  /** Per cell: 0 = normal ground or a FLOOR id (theme maps) */
  floor: Uint8Array;
  /** Torches and spike traps (variants; they never block the path) */
  items: Item[];
  /** Traps variant: portcullises, each worked by a lever the hero walks onto */
  gates: Gate[];
  /** Fog variant: light per cell 0..1, refreshed every step */
  lit: Float32Array;
  /** Simulation time in seconds (spike beat) */
  t: number;
  /** Multiplayer race: no creep shop, everybody starts waves at their own pace */
  race: boolean;
  /** Daily maze: UTC day YYYYMMDD, null otherwise */
  daily: string | null;
  /** Zaunwacht run (fences, guards, cards, 15 waves); null in a classic Maze game */
  zaun: ZaunRun | null;
  /** Per cell: 1 = road of a fixed field path, nothing can be built there */
  lock: Uint8Array;
  /** Zaunwacht field path: cells beside the road, closed to creeps but open for guards */
  offroad: Uint8Array;
  /** Restored after a reload: chronicle time and kills played before it */
  resume?: { dur: number; kills: number };
}

export interface GameExtras { variants?: Variants; race?: boolean; daily?: string | null; zaun?: { field: FieldKind } | null }
/** Board scores count for the normal high score list only without variants and on the classic maps */
export function isCustom(s: Pick<GameState, 'variants' | 'biome'>): boolean {
  const v = s.variants;
  return v.fog || v.traps || v.hunter || !!s.biome.floor || !!(s as { zaun?: unknown }).zaun;
}

export function emit(s: GameState, ev: SimEvent): void { s.events.push(ev); }
export function sound(s: GameState, name: string): void { s.events.push({ type: 'sound', name }); }
export function fx(s: GameState, f: Fx): void { s.events.push({ type: 'fx', fx: f }); }
export function msg(s: GameState, text: TextRef): void { s.events.push({ type: 'msg', text }); }
/** err() aus dem Original: Meldung plus Fehlerton */
export function err(s: GameState, text: TextRef): void { s.events.push({ type: 'msg', text, error: true }); sound(s, 'error'); }
export function drainEvents(s: GameState): SimEvent[] { const e = s.events; s.events = []; return e; }

/**
 * newGame(seed, biome) ohne DOM. hero = null entspricht dem Zustand "Held wird gewählt" (picking);
 * mit Held ist die Wahl bereits getroffen (wie nach choose(), aber ohne Banner/Ton).
 * mp = true entspricht mpStart (income 0, order {w:1,c:{}}).
 */
export function createState(seed: number, biome: string, hero: HeroKind | null, mp = false, ex: GameExtras = {}): GameState {
  const zf = !mp && ex.zaun ? ex.zaun.field : null;
  const lay = zf ? genField(zf, seed, BIOMES[biome]!) : null;
  const b = setBiome(biome, seed, rngFrom);
  if (lay) { b.obst = lay.obst; b.obstMap = {}; for (const o of lay.obst) b.obstMap[o.y * W + o.x] = o.t; }
  const grid = new Uint8Array(W * H), obst = new Uint8Array(W * H);
  b.obst.forEach((o) => { grid[o.y * W + o.x] = 1; obst[o.y * W + o.x] = 1; });
  const offroad = lay?.offroad ?? new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (offroad[i]) grid[i] = 1;
  const variants = { ...NO_VARIANTS, ...ex.variants, ...(zf === 'nebel' ? { fog: true } : {}) };
  const hx = lay?.hero.x ?? 5, hy = lay?.hero.y ?? 7;
  // own rng streams: the classic obstacle layout of a seed stays the same
  const floor = genFloor(rngFrom((seed ^ 0x51ed27) >>> 0), b.biome, obst);
  const gates = variants.traps ? genGates(rngFrom((seed ^ 0x2c1b3c6d) >>> 0), obst) : [];
  return {
    seed, biomeKey: biome, biome: b.biome, obstList: b.obst, obstMap: b.obstMap,
    lives: 20, gold: zf ? ZAUN_GOLD : 50, wave: 0, phase: 'build', towers: [], enemies: [], shots: [],
    queue: [], spawnT: 0, spawnGap: 0.6, build: 'bogen', over: null,
    grid, obst, D: field(grid),
    picking: hero === null,
    hero: {
      kind: hero ?? 'zauberer', x: hx, y: hy, tx: hx, ty: hy, path: [], goal: null, lvl: 1, xp: 0, sp: 1,
      sk: { str: 0, spd: 0, a1: 1, a2: 0, pas: 0 }, atkCd: 0, cd1: 0, cd2: 0, rageT: 0, stunT: 0,
    },
    mp, ready: 0, income: 0, order: mp ? { w: 1, c: {} } : null,
    events: [],
    variants, floor, items: [], gates, lit: new Float32Array(W * H).fill(1), t: 0,
    race: !!ex.race && mp, daily: ex.daily ?? null,
    zaun: zf ? newRun(zf, !!lay?.fixed) : null,
    lock: lay?.lock ?? new Uint8Array(W * H),
    offroad,
  };
}
