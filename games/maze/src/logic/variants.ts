/* Maze variants (switchable per game): fog with torches, traps (spike traps, portcullis + lever), hunter.
 * Pure logic without Phaser and DOM, like the rest of src/logic. */
import { EXIT, H, SPAWN, W } from './config';
import { FLOOR_SPEED, type Rng } from './map';
import { field, heroPathTo } from './path';
import { err, fx, msg, sound, txt, type Enemy, type GameState } from './state';
import { waveHp } from './waves';

export interface Variants { fog: boolean; traps: boolean; hunter: boolean }
export const NO_VARIANTS: Variants = { fog: false, traps: false, hunter: false };
export const VARIANT_KEYS = ['fog', 'traps', 'hunter'] as const;

/** Compact form for presence and URLs: letters f, t, h */
export function encVariants(v: Variants): string { return (v.fog ? 'f' : '') + (v.traps ? 't' : '') + (v.hunter ? 'h' : ''); }
export function decVariants(s: unknown): Variants {
  const x = typeof s === 'string' ? s : '';
  return { fog: x.includes('f'), traps: x.includes('t'), hunter: x.includes('h') };
}

/* ---------- items (torch, spike trap) ---------- */
export const ITEM_COST = { fackel: 6, stachel: 10 } as const;
/** Spikes rise for SPIKE_UP seconds of every SPIKE_CYCLE */
export const SPIKE_CYCLE = 2, SPIKE_UP = 0.8;
export function spikesUp(s: Pick<GameState, 't'>): boolean { return s.t % SPIKE_CYCLE < SPIKE_UP; }
/** Damage per second of a raised spike trap; grows with the wave so traps stay useful */
export function spikeDps(wave: number): number { return 6 + 2.5 * Math.max(1, wave); }

/* ---------- fog ---------- */
export const LIGHT = { castle: 2.6, hero: 2.4, tower: 1.0, torch: 3.2, fence: 2.2, guard: 2.2 } as const;
/** Light needed to see (and shoot) a creep */
export const SEE = 0.35;
/** Light per cell: full up to r - 1, fading to 0 at r (several sources: the brightest counts) */
export function computeLight(s: GameState): void {
  const L = s.lit;
  if (!s.variants.fog) { L.fill(1); return; }
  L.fill(0);
  const src: Array<[number, number, number]> = [[EXIT.x, EXIT.y, LIGHT.castle], [s.hero.x, s.hero.y, LIGHT.hero]];
  // lantern card (Zaunwacht): fences glow like small braziers
  for (const t of s.towers) { const r = towerLight(s, t); if (r > 0) src.push([t.x, t.y, r]); }
  for (const it of s.items) if (it.kind === 'fackel') src.push([it.x, it.y, LIGHT.torch]);
  for (const [sx, sy, r] of src) {
    const x0 = Math.max(0, Math.floor(sx - r)), x1 = Math.min(W - 1, Math.ceil(sx + r));
    const y0 = Math.max(0, Math.floor(sy - r)), y1 = Math.min(H - 1, Math.ceil(sy + r));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const v = Math.max(0, Math.min(1, r - Math.hypot(x - sx, y - sy)));
      const i = y * W + x;
      if (v > L[i]!) L[i] = v;
    }
  }
}
/** Light radius of a tower: guards see further in Zaunwacht, fences only glow with the lantern card */
export function towerLight(s: Pick<GameState, 'zaun'>, t: { type: string }): number {
  if (t.type === 'zaun') return s.zaun?.mods.lantern ? LIGHT.fence : 0;
  return s.zaun ? LIGHT.guard : LIGHT.tower;
}
export function lightAt(s: Pick<GameState, 'lit'>, x: number, y: number): number {
  const cx = Math.max(0, Math.min(W - 1, Math.round(x))), cy = Math.max(0, Math.min(H - 1, Math.round(y)));
  return s.lit[cy * W + cx]!;
}
export function canSee(s: Pick<GameState, 'lit'>, e: Pick<Enemy, 'x' | 'y'>): boolean { return lightAt(s, e.x, e.y) >= SEE; }

/* ---------- floor ---------- */
export function floorSpeed(s: Pick<GameState, 'floor'>, x: number, y: number): number {
  const cx = Math.max(0, Math.min(W - 1, Math.round(x))), cy = Math.max(0, Math.min(H - 1, Math.round(y)));
  return FLOOR_SPEED[s.floor[cy * W + cx]!] ?? 1;
}

/* ---------- portcullis and lever ---------- */
export interface Gate { x: number; y: number; lx: number; ly: number; open: boolean; armed: boolean }
export const GATE_COUNT = 2;
/** Two gates in the middle of the board, each with its lever at least three cells away; all open at the start */
export function genGates(rng: Rng, obst: ArrayLike<number>): Gate[] {
  const out: Gate[] = [], used = new Set<number>();
  const blocked = (x: number, y: number): boolean => {
    const i = y * W + x;
    if (x < 0 || y < 0 || x >= W || y >= H || obst[i] || used.has(i)) return true;
    if (Math.abs(x - SPAWN.x) <= 1 && Math.abs(y - SPAWN.y) <= 1) return true;
    if (Math.abs(x - EXIT.x) <= 1 && Math.abs(y - EXIT.y) <= 1) return true;
    return Math.abs(x - 5) <= 1 && Math.abs(y - 7) <= 1;
  };
  for (let n = 0; n < GATE_COUNT; n++) {
    for (let tries = 0; tries < 80; tries++) {
      const x = 1 + Math.floor(rng() * (W - 2)), y = 3 + Math.floor(rng() * (H - 6));
      const lx = Math.floor(rng() * W), ly = 1 + Math.floor(rng() * (H - 2));
      if (blocked(x, y) || blocked(lx, ly) || (lx === x && ly === y) || Math.hypot(lx - x, ly - y) < 3) continue;
      used.add(y * W + x); used.add(ly * W + lx);
      out.push({ x, y, lx, ly, open: true, armed: true });
      break;
    }
  }
  return out;
}
/** Gate or lever cell: nothing can be built there */
export function reserved(s: Pick<GameState, 'gates'>, x: number, y: number): boolean {
  return s.gates.some((g) => (g.x === x && g.y === y) || (g.lx === x && g.ly === y));
}
export function gateAt(s: Pick<GameState, 'gates'>, x: number, y: number): Gate | null {
  return s.gates.find((g) => g.x === x && g.y === y) ?? null;
}

/** Lever pulled: opens or closes its gate. Closing is refused if it would wall the creeps in or someone stands there. */
export function toggleGate(s: GameState, g: Gate, rerouteHero: (s: GameState) => void): boolean {
  const i = g.y * W + g.x;
  if (!g.open) {
    g.open = true; s.grid[i] = 0; s.D = field(s.grid);
    sound(s, 'sell');
    msg(s, txt('msg.gateOpen'));
    return true;
  }
  const h = s.hero;
  const busy = (Math.round(h.x) === g.x && Math.round(h.y) === g.y) || (h.tx === g.x && h.ty === g.y)
    || s.enemies.some((e) => !e.dead && !e.fly && ((Math.round(e.x) === g.x && Math.round(e.y) === g.y) || (e.tx === g.x && e.ty === g.y)));
  if (busy) { err(s, txt('err.gateBusy')); return false; }
  s.grid[i] = 1;
  const D = field(s.grid);
  let ok = D[SPAWN.y * W + SPAWN.x]! >= 0;
  for (const e of s.enemies) if (!e.dead && !e.fly && !e.hunt && D[e.ty * W + e.tx]! < 0) ok = false;
  if (!ok) { s.grid[i] = 0; err(s, txt('err.gateBlocked')); return false; }
  g.open = false; s.D = D;
  sound(s, 'build');
  msg(s, txt('msg.gateClosed'));
  rerouteHero(s);
  return true;
}

/* ---------- hunter ---------- */
export const HUNTER_FROM = 2;
export function hunterOf(wave: number): { hp: number; speed: number; reward: number } {
  return { hp: waveHp(wave) * 3, speed: 1.6 + 0.02 * wave, reward: 8 + wave };
}
/** Walks the hunter towards the hero around towers and closed gates; on contact the hero is stunned and robbed. */
export function moveHunter(s: GameState, e: Enemy, sp: number, dt: number): void {
  const h = s.hero;
  e.routeT = (e.routeT ?? 0) - dt;
  if (e.routeT <= 0 || !e.route || !e.route.length) {
    e.route = heroPathTo(s.grid, Math.round(e.x), Math.round(e.y), Math.round(h.x), Math.round(h.y)) ?? [];
    e.routeT = 0.5;
  }
  while (sp > 0) {
    const tg = e.route[0] ?? { x: h.x, y: h.y };
    const dx = tg.x - e.x, dy = tg.y - e.y, d = Math.hypot(dx, dy);
    if (d <= sp) { e.x = tg.x; e.y = tg.y; sp -= d; if (!e.route.length) break; e.route.shift(); }
    else { e.x += dx / d * sp; e.y += dy / d * sp; sp = 0; }
  }
  e.tx = Math.round(e.x); e.ty = Math.round(e.y);
  if (h.stunT <= 0 && Math.hypot(e.x - h.x, e.y - h.y) < 0.5) {
    const loot = Math.min(Math.floor(s.gold), 5 + 2 * s.wave);
    s.gold -= loot;
    h.stunT = 3;
    h.goal = null; h.path = []; h.tx = Math.round(h.x); h.ty = Math.round(h.y);
    sound(s, 'leak');
    fx(s, { kind: 'ring', x: h.x, y: h.y, max: 0.5, color: '#9a5ad1', r: 1 });
    msg(s, txt('msg.caught', { gold: loot }));
    // back to the gate, the chase starts over
    e.x = SPAWN.x; e.y = SPAWN.y; e.tx = SPAWN.x; e.ty = SPAWN.y; e.route = []; e.routeT = 0;
  }
}
