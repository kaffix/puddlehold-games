import { BIOMES } from './map';
import { CREEPS, SENDMAP, TIERS } from './config';

export interface EnemyDef {
  kind: string; hp: number; speed: number; fly: boolean; boss: boolean; reward: number; sent?: boolean;
  /** Zaunwacht: seconds to the next spawn, flat armor, lives lost and gold stolen at the castle */
  gap?: number; armor?: number; harm?: number; steal?: number;
}
export interface Wave { kind: string; title: string; list: EnemyDef[] }

export function tierKind(n: number): string {
  let k = 'bettler';
  for (let i = 0; i < TIERS.length; i++) { if (n >= TIERS[i]!.from) k = TIERS[i]!.k; }
  return k;
}
export function waveKind(n: number): string {
  if (n % 10 === 0) return n === 10 ? 'boss1' : (n === 20 ? 'boss2' : 'boss3');
  if (n % 5 === 0) return 'rabe';
  return tierKind(n);
}
export function nameOf(k: string, biomeKey = 'wald'): string { return BIOMES[biomeKey]!.names[k] || CREEPS[k]!.name; }
export function titleOf(k: string, biomeKey = 'wald'): string { return BIOMES[biomeKey]!.titles[k] || nameOf(k, biomeKey); }

/** Wave hp: 1.21^n as in the original up to wave 12 (legacy parity), a gentler 1.15^n after that, because tower damage
 *  (1.3^level, linear upgrade costs) cannot keep up with the full exponent in the late waves (see balance.bot.test.ts). */
export const HP_GROWTH = 1.21, HP_GROWTH_LATE = 1.12, HP_LATE_FROM = 12;
export function waveHp(n: number): number {
  const early = Math.min(n, HP_LATE_FROM);
  return 18 * Math.pow(HP_GROWTH, early - 1) * Math.pow(HP_GROWTH_LATE, Math.max(0, n - HP_LATE_FROM));
}

/** From wave 13 on the creep kind sets look, speed and count of a wave, but no longer its total hp. Before, every new kind
 *  (Händler, Ritter, Hauptmann) and the growing count multiplied on top of waveHp: wave 26 had 1.9x the hp of wave 24 and
 *  wave 29 128,000 hp against about 3,650 gold for the whole run. Now the wave total is waveHp(n) * packHp(kind), and the late
 *  growth is 1.15 per wave;
 *  raven waves stay light and boss waves a bit heavier (see balance.bot.test.ts). */
export const PACK_FROM = 13, PACK = 19.2, PACK_RABE = 0.45, PACK_BOSS = 1.25;
export function packHp(kind: string): number {
  return PACK * (kind === 'rabe' ? PACK_RABE : CREEPS[kind]!.boss ? PACK_BOSS : 1);
}

/* Wellenaufbau (makeWave) */
export function makeWave(n: number, biomeKey = 'wald'): Wave {
  const kind = waveKind(n), hp = waveHp(n), rewB = 2 + n / 8, list: EnemyDef[] = [];
  function add(k: string, count: number): void {
    const d = CREEPS[k]!;
    for (let i = 0; i < count; i++) {
      list.push({ kind: k, hp: hp * d.hp, speed: d.sp, fly: !!d.fly, boss: !!d.boss, reward: d.boss ? d.rew : Math.max(1, Math.round(rewB * d.rew)) });
    }
  }
  // the first boss brings six escorts instead of ten (ZAU-16); later boss waves are scaled to the curve anyway
  if (CREEPS[kind]!.boss) { add(kind, 1); add(tierKind(n), n < PACK_FROM ? 6 : 10); }
  else if (kind === 'rabe') { add('rabe', 8 + Math.floor(n / 5)); }
  else { add(kind, CREEPS[kind]!.count! + Math.floor(n / 3)); }
  if (n >= PACK_FROM) {
    // keep the ratios inside the wave (a boss stays a boss), scale the total to the curve
    const total = list.reduce((a, e) => a + e.hp, 0), f = (hp * packHp(kind)) / total;
    for (const e of list) e.hp *= f;
  }
  return { kind, title: titleOf(kind, biomeKey), list };
}

/* Geschickte Creeps des Gegners (oppSends); order = { w: Welle, c: {Art: Anzahl} } */
export function oppSends(n: number, order: { w: number; c: Record<string, number> } | null | undefined): EnemyDef[] {
  const list: EnemyDef[] = [], hp = waveHp(n), rewB = 2 + n / 8;
  if (!order || order.w !== n || !order.c) return list;
  for (const k in order.c) {
    const s = SENDMAP[k]; if (!s) continue;
    const c = Math.max(0, Math.min(s.limit, order.c[k]! | 0));
    const d = CREEPS[k]!;
    for (let i = 0; i < c; i++) list.push({ kind: k, hp: hp * s.hp, speed: d.sp, fly: !!d.fly, boss: false, reward: Math.max(1, Math.round(rewB * d.rew)), sent: true });
  }
  return list;
}

/* Gemischte Welle mit geschickten Creeps (aus startWave) */
export function mixWave(own: EnemyDef[], extra: EnemyDef[]): EnemyDef[] {
  const mix: EnemyDef[] = [], a = own.slice(), b2 = extra.slice();
  while (a.length || b2.length) {
    if (a.length) mix.push(a.shift()!);
    if (b2.length && (mix.length % 2 === 0 || !a.length)) mix.push(b2.shift()!);
  }
  return mix;
}

/* Abstand zwischen Spawns (aus startWave) */
export function spawnGap(first: EnemyDef): number { return Math.min(0.9, Math.max(0.35, 1.0 / first.speed)); }
