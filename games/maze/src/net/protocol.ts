/* Mehrspieler-Protokoll (Presence v:1), 1:1 aus reference/legacy.html. Reine Funktionen. */

export const TOWER_ORDER = ['bogen', 'katapult', 'netz', 'gift'] as const;
export const MAX_TOWERS = 120;
export const MAX_ENEMIES = 90;
export const PRESENCE_KEYS = ['v', 'role', 'code', 'seed', 'biome', 'hero', 'hl', 'ready', 'wave', 'ph', 'lives', 'gold', 'inc', 'order', 'tw', 'en', 'lost', 'done', 'cd', 'md', 'vr', 'id', 'op', 'st', 'fin'] as const;

export interface TowerIn { x: number; y: number; type: string; lvl: number }
export interface EnemyIn { x: number; y: number; boss?: boolean; fly?: boolean }
export interface TowerOut { x: number; y: number; type: number; lvl: number }
export interface EnemyOut { x: number; y: number; kind: 'n' | 'b' | 'f' }

export interface Presence {
  v: 1;
  role: 'host' | 'guest' | string;
  code: string;
  seed?: number;
  biome?: string;
  hero?: string;
  hl?: number;
  ready?: number;
  wave?: number;
  ph?: string;
  lives?: number;
  gold?: number;
  inc?: number;
  order?: { w: number; c: Record<string, number> };
  tw?: string;
  en?: string;
  lost?: boolean;
  done?: boolean;
  /** Host only: ms left until the automatic wave start (0 = go), null/absent = no countdown running */
  cd?: number | null;
  /** Host only: match mode ('race' = everybody at their own pace, no shop; absent = duel) and variants (f, t, h) */
  md?: string;
  vr?: string;
  /** Random tag of this match side, and the tag of the side it plays against once paired (ZAU-20, ZAU-22) */
  id?: string;
  op?: string;
  /** Whole seconds of simulated time: stands still while the tab sleeps (ZAU-21) */
  st?: number;
  /** Race: ms from the start until the last wave was cleared (ZAU-24) */
  fin?: number;
}

/** Ein Zeichen Base36 (0..35), wie toString(36). */
export const b36 = (n: number): string => n.toString(36);
const clamp35 = (n: number): number => Math.max(0, Math.min(35, n));

export function encTowers(towers: readonly TowerIn[]): string {
  let s = '';
  for (let i = 0; i < towers.length && i < MAX_TOWERS; i++) {
    const t = towers[i];
    const ti = (TOWER_ORDER as readonly string[]).indexOf(t.type);
    s += b36(t.x) + b36(t.y) + ti + (t.lvl >= 10 ? 'a' : t.lvl);
  }
  return s;
}

export function encEnemies(enemies: readonly EnemyIn[]): string {
  let s = '';
  for (let i = 0; i < enemies.length && i < MAX_ENEMIES; i++) {
    const e = enemies[i];
    s += b36(clamp35(Math.round(e.x * 3))) + b36(clamp35(Math.round(e.y * 2.3))) + (e.boss ? 'b' : (e.fly ? 'f' : 'n'));
  }
  return s;
}

export function decTowers(tw: string | undefined | null): TowerOut[] {
  const s = tw || '', out: TowerOut[] = [];
  for (let i = 0; i + 3 < s.length; i += 4) {
    const l = s[i + 3];
    out.push({
      x: parseInt(s[i], 36), y: parseInt(s[i + 1], 36),
      type: parseInt(s[i + 2], 10) || 0,
      lvl: l === 'a' ? 10 : (parseInt(l, 10) || 0),
    });
  }
  return out;
}

export function decEnemies(en: string | undefined | null): EnemyOut[] {
  const s = en || '', out: EnemyOut[] = [];
  for (let i = 0; i + 2 < s.length; i += 3) {
    const k = s[i + 2];
    out.push({ x: parseInt(s[i], 36) / 3, y: parseInt(s[i + 1], 36) / 2.3, kind: k === 'b' ? 'b' : (k === 'f' ? 'f' : 'n') });
  }
  return out;
}

export interface GameSnapshot {
  hero: { kind: string; lvl: number }; picking: boolean;
  wave: number; phase: string; lives: number; gold: number; income?: number;
  order: { w: number; c: Record<string, number> };
  towers: readonly TowerIn[]; enemies: readonly EnemyIn[];
  over?: string | false | null; maxWave: number;
}

/** Presence-Objekt bauen (wie mpPush). game=null solange das Spiel nicht gestartet ist. */
export function buildPresence(role: string, code: string, host: { seed: number; biome: string; md?: string; vr?: string } | null, game: GameSnapshot | null, ready = 0, cd: number | null = null): Presence {
  const p: Presence = { v: 1, role, code };
  if (role === 'host' && host) {
    p.seed = host.seed; p.biome = host.biome;
    if (host.md) p.md = host.md;
    if (host.vr) p.vr = host.vr;
  }
  if (game) {
    p.hero = game.picking ? '' : game.hero.kind;
    p.hl = game.hero.lvl;
    p.ready = ready;
    p.wave = game.wave;
    p.ph = game.phase;
    p.lives = game.lives;
    p.gold = game.gold;
    p.inc = game.income || 0;
    p.order = game.order;
    p.tw = encTowers(game.towers);
    p.en = encEnemies(game.enemies);
    p.lost = game.over === 'lose' || game.lives <= 0;
    p.cd = cd; // explicit null: presence merges, so a stale countdown must be deleted
    p.done = game.wave >= game.maxWave && game.phase === 'build' && game.lives > 0;
  }
  return p;
}

/** Alle Schluessel auf null: loescht die eigene Presence (wie MPKEYS-Clear). */
export function clearPresence(): Record<string, null> {
  const c: Record<string, null> = {};
  PRESENCE_KEYS.forEach((k) => { c[k] = null; });
  return c;
}

/** Gueltige Gegner-Presence fuer Rolle/Code (wie mpPeers). */
export function matchesPresence(p: unknown, wantRole: string, code: string): p is Presence {
  const x = p as Partial<Presence> | null | undefined;
  return !!x && x.v === 1 && x.role === wantRole && x.code === code;
}
