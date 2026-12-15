/* Zaunwacht: fences and guards on the Maze board, foes with armor, a card after every wave and four battlefields.
 * Pure logic like the rest of src/logic; state.ts holds the run (GameState.zaun), sim.ts and towers.ts ask the helpers here. */
import { CREEPS, EXIT, H, LIVES_MAX, SPAWN, TMAX, W, ZAUN_WAVES, type TowerKind } from './config';
import { genMap, type Obstacle, type Rng } from './map';
import { field } from './path';
import { rngFrom } from './rng';
import type { GameState } from './state';
import { waveHp, type EnemyDef, type Wave } from './waves';

/* ---------- battlefields ---------- */
export type FieldKind = 'wiese' | 'feldweg' | 'halboffen' | 'nebel';
export const FIELDS: FieldKind[] = ['wiese', 'feldweg', 'halboffen', 'nebel'];

export interface FieldLayout { obst: Obstacle[]; lock: Uint8Array; offroad?: Uint8Array; hero: { x: number; y: number }; fixed: boolean }

const near = (x: number, y: number, c: { x: number; y: number }, r = 1): boolean => Math.abs(x - c.x) <= r && Math.abs(y - c.y) <= r;

/** Fixed field paths (corners, gate to castle). Parallel legs keep free rows or columns between them for the guards. */
export const ROUTES: Array<Array<[number, number]>> = [
  [[1, 0], [1, 2], [9, 2], [9, 6], [1, 6], [1, 10], [9, 10], [9, 14]],
  [[1, 0], [1, 12], [5, 12], [5, 2], [9, 2], [9, 14]],
  [[1, 0], [1, 4], [5, 4], [5, 1], [9, 1], [9, 8], [3, 8], [3, 12], [9, 12], [9, 14]],
];

/** Cells of a route in walking order */
export function routeCells(r: Array<[number, number]>): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [{ x: r[0]![0], y: r[0]![1] }];
  for (let i = 1; i < r.length; i++) {
    const [x0, y0] = r[i - 1]!, [x1, y1] = r[i]!;
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let k = 1; k <= n; k++) out.push({ x: x0 + Math.sign(x1 - x0) * k, y: y0 + Math.sign(y1 - y0) * k });
  }
  return out;
}

/** Field path: the road is fixed, every other cell is open ground where guards may stand (no pads any more);
 *  the creeps keep to the road. A few trees and rocks of the world grow beside it. */
export function genFeldweg(rng: Rng, counts: Counts = DEF_COUNTS): FieldLayout {
  const route = ROUTES[Math.floor(rng() * ROUTES.length)]!, cells = routeCells(route);
  const road = new Uint8Array(W * H);
  for (const c of cells) road[c.y * W + c.x] = 1;
  const offroad = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) offroad[i] = road[i] ? 0 : 1;
  const obst: Obstacle[] = [], used = new Set<number>();
  const scatter = (n: number, t: Obstacle['t']): void => {
    for (let k = 0, tries = 0; k < n && tries < 200; tries++) {
      const x = Math.floor(rng() * W), y = Math.floor(rng() * H), i = y * W + x;
      if (road[i] || used.has(i) || near(x, y, SPAWN) || near(x, y, EXIT)) continue;
      used.add(i); obst.push({ x, y, t }); k++;
    }
  };
  scatter(Math.ceil(counts.counts.tree[0]! / 2), 'tree');
  scatter(Math.ceil(counts.counts.rock[0]! / 2), 'rock');
  const mid = cells[Math.floor(cells.length / 2)]!;
  return { obst, lock: road, offroad, hero: { x: mid.x, y: mid.y }, fixed: true };
}

/** Two gaps of two cells in a row of eleven, at least one cell apart */
function gaps(rng: Rng): number[] {
  const a = Math.floor(rng() * 4), b = 5 + Math.floor(rng() * 5);
  return [a, a + 1, b, b + 1].filter((x) => x < W);
}
/** Half open: a hedge row and a stream cut the meadow into three chambers, each crossed through two gaps */
export function genHalboffen(rng: Rng, counts: Counts = DEF_COUNTS): FieldLayout {
  const obst: Obstacle[] = [], gapA = gaps(rng), gapB = gaps(rng);
  for (let x = 0; x < W; x++) {
    if (!gapA.includes(x)) obst.push({ x, y: 4, t: 'hedge' });
    if (!gapB.includes(x)) obst.push({ x, y: 10, t: 'pond' });
  }
  const used = new Set(obst.map((o) => o.y * W + o.x)), want = Math.ceil(counts.counts.tree[0]! / 2) + Math.ceil(counts.counts.rock[0]! / 2);
  for (let n = 0, tries = 0; n < want && tries < 120; tries++) {
    const x = Math.floor(rng() * W), y = 1 + Math.floor(rng() * (H - 2));
    if (y >= 3 && y <= 5 || y >= 9 && y <= 11 || used.has(y * W + x)) continue;
    if (near(x, y, SPAWN) || near(x, y, EXIT) || near(x, y, { x: 5, y: 7 })) continue;
    used.add(y * W + x); obst.push({ x, y, t: n % 2 ? 'rock' : 'tree' }); n++;
  }
  return { obst, lock: new Uint8Array(W * H), hero: { x: 5, y: 7 }, fixed: false };
}

type Counts = Parameters<typeof genMap>[1];
const DEF_COUNTS: Counts = { counts: { tree: [7, 10], rock: [3, 4], pool: 1 } };
export function genField(kind: FieldKind, seed: number, counts: Counts): FieldLayout {
  const rng = rngFrom((seed ^ 0x7a756e) >>> 0);
  if (kind === 'feldweg') return genFeldweg(rng, counts);
  if (kind === 'halboffen') return genHalboffen(rng, counts);
  return { obst: genMap(rngFrom(seed), counts), lock: new Uint8Array(W * H), hero: { x: 5, y: 7 }, fixed: false };
}

/* ---------- run state ---------- */
export const ZAUN_GOLD = 80;
/** Creep hp on a fixed field path: the long road costs nothing there, so the creeps are tougher */
export const FIXED_HP = 3.8;
/** Creep hp per battlefield (balance bot, see zaun.bot.test.ts) */
export const FIELD_HP: Record<FieldKind, number> = { wiese: 1, feldweg: FIXED_HP, halboffen: 1.9, nebel: 0.8 };
export interface Mods {
  dmg: Record<TowerKind, number>;
  rate: number; range: number; cost: number; gold: number; splash: number;
  slow: number; slowT: number; poison: number; interest: number; pierce: number; mud: number;
  thorns: number; detour: number; heroCd: number; aura: number; fenceCost: number; lantern: boolean; curse: number;
  /** Hero damage bonus (chamomile card) */
  heroDmg: number;
}
export interface ZaunRun {
  field: FieldKind;
  /** The board path cannot be changed (field path): no fences, no maze cards */
  fixed: boolean;
  mods: Mods;
  unlocked: TowerKind[];
  /** Cards on offer after a wave; the next wave waits until one is taken */
  cards: string[] | null;
  picked: string[];
  rerolls: number;
  draws: number;
}
export function newMods(): Mods {
  return {
    dmg: { bogen: 1, katapult: 1, netz: 1, gift: 1, moench: 1, lands: 1, zaun: 1 },
    rate: 1, range: 1, cost: 1, gold: 1, splash: 1, slow: 0, slowT: 0, poison: 1, interest: 0, pierce: 0, mud: 0,
    thorns: 0, detour: 0, heroCd: 0, aura: 0, fenceCost: 2, lantern: false, curse: 0, heroDmg: 0,
  };
}
export function newRun(field: FieldKind, fixed: boolean): ZaunRun {
  return { field, fixed, mods: newMods(), unlocked: ['zaun', 'bogen', 'moench', 'netz', 'gift'], cards: null, picked: [], rerolls: 1, draws: 0 };
}
export const maxWave = (s: Pick<GameState, 'zaun'>, classic: number): number => (s.zaun ? ZAUN_WAVES : classic);
/** Tower kind may be built in this game */
export function canBuildKind(s: Pick<GameState, 'zaun'>, k: TowerKind): boolean {
  if (!s.zaun) return k === 'bogen' || k === 'katapult' || k === 'netz' || k === 'gift';
  if (k === 'zaun' && s.zaun.fixed) return false;
  return s.zaun.unlocked.includes(k);
}

/* ---------- foes and waves ---------- */
const POOL: Array<[string, number]> = [['ratte', 1], ['wilderer', 1], ['wolf', 2], ['huhn', 3], ['schwein', 4], ['raubritter', 6], ['zehntgraf', 7], ['troll', 11]];
/** Group sizes relative to a plain group of rats */
const GROUP: Record<string, number> = { huhn: 2, troll: 0.2, raubritter: 0.5, zehntgraf: 0.4 };
/** Wave budget: the middle waves rise faster than before, so wave 15 is no lone jump (ZAU-14, ZAU-19) */
export const ZBUDGET = (n: number): number => 8 + 0.9 * n + (n > 5 ? ZB_LATE * (n - 5) ** 2 : 0);
export const ZB_LATE = 0.9;
/** First waves: the fences still have to be built */
export const EARLY: Record<number, number> = { 1: 0.6, 2: 0.65, 3: 0.75, 4: 0.85 };
/** Hand-made waves weigh this much more than a random wave of the same number */
export const HAND: Record<number, number> = { 5: 1.25, 10: 1.25, 15: 1.0 };
export const RAVEN_WAVES = [4, 9, 13];

/** A Zaunwacht wave: hand-made boss waves 5, 10, 15, otherwise random groups from the unlocked foes (same seed, same waves) */
export function makeZaunWave(n: number, seed: number, hpMul = 1): Wave {
  // the first waves are gentler than in classic Maze: the fences still have to be built
  const R = rngFrom(((seed * 31 + n * 101 + 7) ^ 0x51f15e) >>> 0), hp = waveHp(n) * hpMul * (EARLY[n] ?? 1), list: EnemyDef[] = [];
  const rew = 2 + n / 8;
  let units = 0, lead = '';
  const add = (k: string, count: number): void => {
    const d = CREEPS[k]!;
    for (let i = 0; i < count; i++) {
      list.push({
        kind: k, hp: hp * d.hp, speed: d.sp, fly: !!d.fly, boss: !!d.boss, reward: d.boss ? d.rew : Math.max(1, Math.round(rew * d.rew)),
        gap: i === 0 && list.length ? (d.gap ?? 0.6) + 1.2 : (d.gap ?? 0.6),
        ...(d.armor ? { armor: d.armor } : {}), ...(d.harm ? { harm: d.harm } : {}), ...(d.steal ? { steal: d.steal } : {}),
      });
      units += d.hp;
    }
    if (!lead || CREEPS[k]!.boss || (CREEPS[k]!.hp > CREEPS[lead]!.hp && !CREEPS[lead]!.boss)) lead = k;
  };
  if (n === 5) { add('ratte', 8); add('troll', 1); add('wilderer', 6); }
  else if (n === 10) { add('wolf', 8); add('zehntgraf', 3); add('troll', 2); add('raubritter', 3); }
  else if (n === ZAUN_WAVES) { add('raubritter', 4); add('troll', 2); add('schwarzritter', 1); add('huhn', 14); }
  else {
    const pool = POOL.filter(([, from]) => n >= from).map(([k]) => k), budget = ZBUDGET(n);
    // ravens are part of the budget, not on top of it (wave 4 used to jump x2.6)
    const ravens = RAVEN_WAVES.includes(n) ? 6 + Math.floor(n / 3) : 0;
    units += ravens * CREEPS.rabe!.hp;
    while (units < budget) {
      const k = pool[Math.floor(R() * pool.length)]!;
      add(k, Math.max(1, Math.round((4 + R() * 5) * (GROUP[k] ?? 1))));
    }
    if (ravens) add('rabe', ravens);
  }
  // the hand-made waves keep their mix but follow the same total as the random ones (a bit heavier)
  if (HAND[n]) {
    const f = (ZBUDGET(n) * HAND[n]!) / units;
    for (const e of list) if (!e.boss) e.hp *= f;
  }
  return { kind: lead, title: lead, list };
}

/* ---------- cards ---------- */
export interface CardDef {
  icon: string; rare: 1 | 2;
  ok?: (s: GameState) => boolean;
  apply: (s: GameState) => void;
  /** Number shown in the card text (gold, lives) */
  val?: (s: GameState) => number;
}
const M = (s: GameState): Mods => s.zaun!.mods;
const open = (s: GameState): boolean => !s.zaun!.fixed;
export const CARDS: Record<string, CardDef> = {
  sharp: { icon: 'icon_arrowRain', rare: 1, apply: (s) => { M(s).dmg.bogen += 0.3; } },
  bottles: { icon: 'icon_bagThrow', rare: 1, apply: (s) => { M(s).dmg.moench += 0.25; M(s).splash += 0.2; } },
  lute: { icon: 'icon_offKey', rare: 1, apply: (s) => { M(s).slow += 0.1; M(s).slowT += 0.6; M(s).dmg.netz += 0.3; } },
  venom: { icon: 'icon_plagueProphecy', rare: 1, apply: (s) => { M(s).poison += 0.4; M(s).dmg.gift += 0.2; } },
  quick: { icon: 'icon_bannerCharge', rare: 1, apply: (s) => { M(s).rate += 0.12; } },
  eyes: { icon: 'icon_revelation', rare: 1, apply: (s) => { M(s).range += 0.1; } },
  thrift: { icon: 'icon_civilService', rare: 1, ok: (s) => M(s).cost > 0.6, apply: (s) => { M(s).cost = Math.max(0.55, M(s).cost - 0.12); } },
  loot: { icon: 'icon_greedAura', rare: 1, apply: (s) => { M(s).gold += 0.25; } },
  purse: { icon: 'icon_taxShot', rare: 1, val: (s) => 30 + 8 * s.wave, apply: (s) => { s.gold += 30 + 8 * s.wave; } },
  repair: { icon: 'icon_herbHeal', rare: 1, ok: (s) => s.lives < LIVES_MAX, val: (s) => Math.min(5, LIVES_MAX - s.lives), apply: (s) => { s.lives = Math.min(LIVES_MAX, s.lives + 5); } },
  // second effect: shorter cooldowns alone were the weakest card in the bot runs (ZAU-18)
  focus: { icon: 'icon_chamomileAura', rare: 1, ok: (s) => M(s).heroCd < 0.4, apply: (s) => { M(s).heroCd += 0.2; M(s).heroDmg += 0.25; } },
  fencecheap: { icon: 'icon_clearCutting', rare: 1, ok: (s) => open(s) && M(s).fenceCost > 1, apply: (s) => { M(s).fenceCost = 1; } },
  lantern: { icon: 'icon_holyFlame', rare: 1, ok: (s) => s.variants.fog && open(s) && !M(s).lantern, apply: (s) => { M(s).lantern = true; } },
  savings: { icon: 'icon_lastShirt', rare: 2, apply: (s) => { M(s).interest += 0.03; } },
  rust: { icon: 'icon_rustGrease', rare: 2, apply: (s) => { M(s).pierce += 2; } },
  mud: { icon: 'icon_nettleField', rare: 2, ok: (s) => M(s).mud < 0.24, apply: (s) => { M(s).mud += 0.08; } },
  lands: { icon: 'icon_rustKick', rare: 2, ok: (s) => !s.zaun!.unlocked.includes('lands'), apply: (s) => { s.zaun!.unlocked.push('lands'); } },
  katapult: { icon: 'icon_doomMeteor', rare: 2, ok: (s) => !s.zaun!.unlocked.includes('katapult'), apply: (s) => { s.zaun!.unlocked.push('katapult'); } },
  drill: {
    icon: 'icon_fluffyArmor', rare: 2, ok: (s) => s.towers.some((t) => t.type !== 'zaun' && t.lvl < TMAX),
    apply: (s) => { for (const t of s.towers) if (t.type !== 'zaun' && t.lvl < TMAX) t.lvl++; },
  },
  thorns: { icon: 'icon_weedKiller', rare: 2, ok: (s) => open(s) && M(s).thorns < 3, apply: (s) => { M(s).thorns += 1; } },
  detour: { icon: 'icon_escapeBallad', rare: 2, ok: (s) => open(s) && M(s).detour < 2, apply: (s) => { M(s).detour += 1; } },
  banner: { icon: 'icon_roar', rare: 2, ok: (s) => M(s).aura < 0.3, apply: (s) => { M(s).aura += 0.1; } },
  curse: { icon: 'icon_endOfDays', rare: 2, ok: (s) => M(s).curse < 2, apply: (s) => { M(s).curse += 1; } },
};
export const CARD_IDS = Object.keys(CARDS);
export const CARD_COUNT = 3;

/** Three different cards, common ones more likely; same seed, wave and draw count give the same cards */
export function drawCards(s: GameState, n = CARD_COUNT): string[] {
  const z = s.zaun!;
  const R = rngFrom(((s.seed * 7919) ^ (s.wave * 104729) ^ (z.draws * 1299709) ^ 0xca4d) >>> 0);
  z.draws++;
  const pool = CARD_IDS.filter((id) => !CARDS[id]!.ok || CARDS[id]!.ok!(s));
  const out: string[] = [];
  while (out.length < n && out.length < pool.length) {
    const w = pool.filter((id) => !out.includes(id)).map((id) => [id, CARDS[id]!.rare === 2 ? 1 : 2.4] as const);
    let r = R() * w.reduce((a, [, x]) => a + x, 0);
    for (const [id, x] of w) { r -= x; if (r <= 0) { out.push(id); break; } }
    if (r > 0) out.push(w[w.length - 1]![0]);
  }
  return out;
}
export function offerCards(s: GameState): void { s.zaun!.cards = drawCards(s); }
export function pickCard(s: GameState, id: string): boolean {
  const z = s.zaun;
  if (!z?.cards || !z.cards.includes(id)) return false;
  CARDS[id]!.apply(s);
  z.picked.push(id);
  z.cards = null;
  return true;
}
export function rerollCards(s: GameState): boolean {
  const z = s.zaun;
  if (!z?.cards || z.rerolls < 1) return false;
  z.rerolls--;
  z.cards = drawCards(s);
  return true;
}

/* ---------- modifiers used by the simulation ---------- */
/** Damage after armor: armor minus the rust card, a hit keeps at least 30 % */
export function armorCut(s: Pick<GameState, 'zaun'>, armor: number | undefined, a: number): number {
  if (!armor) return a;
  const ar = Math.max(0, armor - (s.zaun?.mods.pierce ?? 0));
  return Math.max(a * 0.3, a - ar);
}
/** Length of the creep path from the gate (detour card) */
export function pathLen(s: Pick<GameState, 'D'>): number { return Math.max(0, s.D[SPAWN.y * W + SPAWN.x]!); }
/** Creep speed factor of the cards: mud slows, the curse speeds up */
export function foeSpeedMul(s: Pick<GameState, 'zaun'>): number {
  const m = s.zaun?.mods;
  return m ? (1 - m.mud) * (1 + 0.12 * m.curse) : 1;
}
export function goldMul(s: Pick<GameState, 'zaun'>): number {
  const m = s.zaun?.mods;
  return m ? m.gold + 0.35 * m.curse : 1;
}
/** Thorn fences: fences hurt creeps on the next cell, damage per second grows with the wave */
export function thornDps(s: Pick<GameState, 'zaun' | 'wave'>): number {
  const t = s.zaun?.mods.thorns ?? 0;
  return t ? t * (3 + 1.5 * Math.max(1, s.wave)) : 0;
}
/** Board check for a fixed field: a free road cell next to the castle stays reachable */
export function roadOk(s: Pick<GameState, 'grid'>): boolean { return field(s.grid)[SPAWN.y * W + SPAWN.x]! >= 0; }
