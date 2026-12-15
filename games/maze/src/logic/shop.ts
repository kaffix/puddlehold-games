/* Creep-Shop im Mehrspieler (buySend aus reference/legacy.html) */
import { SENDMAP, sendCost } from './config';
import { err, sound, txt, type GameState, type TextRef } from './state';
import type { ActionResult } from './towers';

/** Preis einer Creep-Art für die nächste Welle */
export function shopPrice(s: GameState, k: string): number { return sendCost(SENDMAP[k]!, s.wave + 1); }
export function shopLimit(k: string): number { return SENDMAP[k]!.limit; }
/** Schon gekauft für die nächste Welle */
export function shopHave(s: GameState, k: string): number {
  return s.order && s.order.w === s.wave + 1 ? (s.order.c[k]! | 0) : 0;
}
/** Einkommensplus pro Kauf: 20 % des Preises, mindestens 1 */
export function incomeGain(cost: number): number { return Math.max(1, Math.round(cost * 0.2)); }

/** Creep kaufen; gilt für die nächste Welle beim Gegner */
export function buySend(s: GameState, k: string): ActionResult {
  const no = (t: TextRef): ActionResult => { err(s, t); return { ok: false, err: t }; };
  if (!s.mp || s.phase !== 'build' || s.picking || s.over) return { ok: false, err: null };
  if (s.ready === s.wave + 1) return no(txt('err.shopReady'));
  const sd = SENDMAP[k];
  if (!sd) return { ok: false, err: null };
  const w = s.wave + 1, cost = sendCost(sd, w);
  if (!s.order || s.order.w !== w) s.order = { w, c: {} };
  const have = s.order.c[k]! | 0;
  if (have >= sd.limit) return no(txt('err.shopLimit', { n: sd.limit }));
  if (s.gold < cost) return no(txt('err.noGold'));
  s.gold -= cost; s.order.c[k] = have + 1;
  s.income = (s.income || 0) + incomeGain(cost);
  sound(s, 'build');
  return { ok: true };
}

/** Summe der bestellten Creeps (sendTotal) */
export function sendTotal(s: GameState): number {
  let n = 0;
  if (!s.order) return 0;
  for (const k in s.order.c) n += s.order.c[k]!;
  return n;
}
