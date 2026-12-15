/* Türme: ein Stufensystem bis Stufe 10, Bauen/Aufwerten/Verkaufen (aus reference/legacy.html) */
import { AURA_R, EXIT, SPAWN, TMAX, TYPES, W, type TowerKind } from './config';
import { field } from './path';
import { err, sound, txt, type BuildKind, type GameState, type ItemKind, type TextRef, type Tower } from './state';
import { ITEM_COST, reserved } from './variants';
import { repath } from './hero';
import { canBuildKind } from './zaun';

/** Zauberer/Ritter-Passiv: Türme in Heldennähe +10 % Schaden je Stufe */
export function auraMul(s: GameState, t: Pick<Tower, 'x' | 'y'>): number {
  const h = s.hero, near = Math.hypot(t.x - h.x, t.y - h.y) <= AURA_R;
  // banner card (Zaunwacht): every hero lifts the guards around him
  const card = near && s.zaun ? 1 + s.zaun.mods.aura : 1;
  if (h.sk.pas > 0 && (h.kind === 'zauberer' || h.kind === 'ritter') && near) return (1 + 0.1 * h.sk.pas) * card;
  return card;
}
/** Amazonen-Passiv: Türme in Heldennähe +6 % Reichweite je Stufe */
export function rangeMul(s: GameState, t: Pick<Tower, 'x' | 'y'>): number {
  const h = s.hero;
  if (h.sk.pas > 0 && h.kind === 'amazone' && Math.hypot(t.x - h.x, t.y - h.y) <= AURA_R) return 1 + 0.06 * h.sk.pas;
  return 1;
}
export function auraOn(s: GameState, t: Tower): boolean { return auraMul(s, t) > 1 || rangeMul(s, t) > 1; }
export function dmgOf(s: GameState, t: Tower): number { return TYPES[t.type].dmg * Math.pow(1.3, t.lvl - 1) * auraMul(s, t) * (s.zaun?.mods.dmg[t.type] ?? 1); }
export function rangeOf(s: GameState, t: Tower): number { return (TYPES[t.type].range + 0.06 * (t.lvl - 1)) * rangeMul(s, t) * (s.zaun?.mods.range ?? 1); }
/** Seconds between shots; s carries the Zaunwacht tempo card */
export function cdOf(t: Pick<Tower, 'type' | 'lvl'>, s?: Pick<GameState, 'zaun'>): number { return TYPES[t.type].cd * Math.pow(0.96, t.lvl - 1) / (s?.zaun?.mods.rate ?? 1); }
/** Upgrade price. Zaunwacht: cheaper, so an upgrade pays about as well as a new guard (ZAU-15); classic Maze keeps the old price */
export const ZAUN_UP = 0.75;
export function upCost(t: Pick<Tower, 'type' | 'lvl'>, s?: Pick<GameState, 'zaun'>): number { return Math.round(TYPES[t.type].cost * (s?.zaun ? ZAUN_UP : 0.9) * t.lvl * (s?.zaun?.mods.cost ?? 1)); }
/** Price of a new tower (Zaunwacht: thrift card, cheap fences) */
export function towerCost(k: TowerKind, s?: Pick<GameState, 'zaun'>): number {
  const z = s?.zaun;
  if (!z) return TYPES[k].cost;
  return k === 'zaun' ? z.mods.fenceCost : Math.max(1, Math.round(TYPES[k].cost * z.mods.cost));
}
export function sellValue(t: Pick<Tower, 'invested'>): number { return Math.floor(t.invested * 0.7); }
/** Katapult-Flächenradius je Stufe */
export function splashOf(lvl: number): number { return TYPES.katapult.splash! + 0.04 * (lvl - 1); }
/** Netz: Bremsfaktor (Restgeschwindigkeit) je Stufe */
export function netFactor(lvl: number): number { return Math.max(0.3, 1 - (TYPES.netz.slow! + 0.03 * (lvl - 1))); }
/* The same numbers the simulation uses, so the tower info shows what a hit really does (ZAU-12) */
/** Blast radius of the catapult and the monk's bottles, with the Zaunwacht splash card */
export function splashRad(s: Pick<GameState, 'zaun'>, type: string, lvl: number): number {
  const base = type === 'katapult' ? splashOf(lvl) : (TYPES[type as TowerKind]?.splash ?? 0) + 0.03 * (lvl - 1);
  return base * (s.zaun?.mods.splash ?? 1);
}
/** Speed a creep keeps when the bard's net hits (lute card subtracts) */
export function slowLeft(s: Pick<GameState, 'zaun'>, lvl: number): number { return Math.max(0.25, netFactor(lvl) - (s.zaun?.mods.slow ?? 0)); }
export function slowDur(s: Pick<GameState, 'zaun'>): number { return 1.8 + (s.zaun?.mods.slowT ?? 0); }
/** Poison damage per second of the alchemist (venom card) */
export function poisonDps(s: GameState, t: Tower): number { return dmgOf(s, t) * (TYPES[t.type].poison ?? 0) * (s.zaun?.mods.poison ?? 1); }

/** Sockel: 0 = Stein (1–3), 1 = Bronze (4–6), 2 = Silber (7–9), 3 = Gold (10) */
export function plinthTier(lvl: number): 0 | 1 | 2 | 3 { return lvl >= 10 ? 3 : (lvl >= 7 ? 2 : (lvl >= 4 ? 1 : 0)); }
/** Rahmenfarbe des Sockels (tierColor) */
export function tierColor(lvl: number): string { return ['#4a463e', '#b8864a', '#c9d1d9', '#f0c867'][plinthTier(lvl)]!; }

export function towerAt(s: GameState, x: number, y: number): Tower | null {
  for (const t of s.towers) if (t.x === x && t.y === y) return t;
  return null;
}

/** err = null: refused silently (no message, no error sound) */
export type ActionResult = { ok: true } | { ok: false; err: TextRef | null };
function fail(s: GameState, key: string | null): ActionResult {
  const text = key ? txt(key) : null;
  if (text) err(s, text);
  return { ok: false, err: text };
}

export const isItem = (k: BuildKind): k is ItemKind => k === 'fackel' || k === 'stachel';
export function itemAt(s: GameState, x: number, y: number): GameState['items'][number] | null {
  return s.items.find((it) => it.x === x && it.y === y) ?? null;
}
/** Item of a variant (torch, spike trap) is available in this game */
export function itemOn(s: GameState, k: ItemKind): boolean { return k === 'fackel' ? s.variants.fog : s.variants.traps; }
export function buildCost(k: BuildKind, s?: Pick<GameState, 'zaun'>): number { return isItem(k) ? ITEM_COST[k] : towerCost(k, s); }

/** Torch or spike trap: on any free cell, also on the road; never blocks the path */
export function placeItem(s: GameState, x: number, y: number, kind: ItemKind): ActionResult {
  const i = y * W + x;
  if (!itemOn(s, kind)) return fail(s, null);
  if ((x === SPAWN.x && y === SPAWN.y) || (x === EXIT.x && y === EXIT.y)) return fail(s, 'err.gateFree');
  if (s.obst[i] || s.lock[i] || reserved(s, x, y)) return fail(s, 'err.noBuild');
  if ((s.grid[i] && !offFree(s, x, y)) || itemAt(s, x, y)) return fail(s, null);
  if (s.gold < ITEM_COST[kind]) return fail(s, 'err.noGold');
  s.gold -= ITEM_COST[kind];
  s.items.push({ x, y, kind });
  sound(s, 'build');
  return { ok: true };
}

/** Off-road cell of a fixed field path: creeps never walk there, guards may stand there */
const offFree = (s: GameState, x: number, y: number): boolean => s.offroad[y * W + x] === 1 && !towerAt(s, x, y) && !itemAt(s, x, y);

/** Turm bauen (place); Regel: der Weg darf nie komplett zugebaut werden */
export function place(s: GameState, x: number, y: number, kind: BuildKind = s.build): ActionResult {
  if (isItem(kind)) return placeItem(s, x, y, kind);
  const i = y * W + x, cost = towerCost(kind, s);
  if (!canBuildKind(s, kind)) return fail(s, null);
  if ((x === SPAWN.x && y === SPAWN.y) || (x === EXIT.x && y === EXIT.y)) return fail(s, 'err.gateFree');
  if (s.obst[i] || s.lock[i] || reserved(s, x, y)) return fail(s, 'err.noBuild');
  if (itemAt(s, x, y)) return fail(s, null);
  if (s.offroad[i]) {
    // off the field path: the creeps' way stays as it is, so no path check
    if (!offFree(s, x, y)) return fail(s, null);
    if (s.gold < cost) return fail(s, 'err.noGold');
    if (Math.round(s.hero.x) === x && Math.round(s.hero.y) === y) return fail(s, 'err.heroThere');
    s.gold -= cost;
    s.towers.push({ x, y, type: kind, lvl: 1, cd: 0, invested: cost });
    sound(s, 'build');
    return { ok: true };
  }
  if (s.grid[i]) return fail(s, null);
  if (s.gold < cost) return fail(s, 'err.noGold');
  const hr = s.hero;
  if ((Math.round(hr.x) === x && Math.round(hr.y) === y) || (hr.tx === x && hr.ty === y)) return fail(s, 'err.heroThere');
  for (const e of s.enemies) {
    if (e.dead || e.fly) continue;
    if ((Math.round(e.x) === x && Math.round(e.y) === y) || (e.tx === x && e.ty === y)) return fail(s, 'err.enemyThere');
  }
  s.grid[i] = 1;
  const D = field(s.grid);
  let ok = D[SPAWN.y * W + SPAWN.x]! >= 0;
  for (const e of s.enemies) {
    if (e.dead || e.fly) continue;
    if (D[e.ty * W + e.tx]! < 0) ok = false;
  }
  if (!ok) { s.grid[i] = 0; return fail(s, 'err.blocked'); }
  s.D = D; s.gold -= cost;
  s.towers.push({ x, y, type: kind, lvl: 1, cd: 0, invested: cost });
  sound(s, 'build');
  repath(s);
  return { ok: true };
}

export function upgrade(s: GameState, t: Tower): ActionResult {
  if (t.lvl >= TMAX || TYPES[t.type].wall) return fail(s, null);
  const c = upCost(t, s);
  if (s.gold < c) return fail(s, 'err.noGoldUpgrade');
  s.gold -= c; t.invested += c; t.lvl++;
  sound(s, 'upgrade');
  return { ok: true };
}

export function sell(s: GameState, t: Tower): ActionResult {
  const idx = s.towers.indexOf(t);
  if (idx < 0) return fail(s, null);
  s.gold += sellValue(t);
  s.grid[t.y * W + t.x] = s.offroad[t.y * W + t.x]!;
  s.towers.splice(idx, 1);
  s.D = field(s.grid);
  sound(s, 'sell');
  return { ok: true };
}
