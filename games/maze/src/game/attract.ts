/* Menu demo: while the start menu is open the board plays a small scripted defence on a fixed map.
 * It runs on the real controller (so the real renderer shows it) in quiet mode and hands back a pristine
 * state with the original seed when stopped. It never runs once a session or a real game owns the state. */
import { EXIT, H, ORDER, SPAWN, TYPES, W } from '../logic/config';
import { nextCell } from '../logic/path';
import { rngFrom } from '../logic/rng';
import type { GameState } from '../logic/state';
import type { Controller } from './controller';

const DEMO_SEED = 4242;
const MAX_TOWERS = 18;
/** Sim steps (1/60 s) of build phase before the next demo wave */
const WAVE_DELAY = 150;
const MAX_WAVE = 5;

export interface Attract {
  /** True while the demo state is on the board */
  readonly active: boolean;
  /** Starts or stops the demo; starting only happens on an untouched board */
  sync(want: boolean): void;
  /** Called with true before the demo starts and false right after it stopped (layout switch) */
  onToggle?: (on: boolean) => void;
}

/** Panel width bounds in demo layout (style.css, :root.demo .menu): it shrinks to the free space, never below the minimum */
export const DEMO_PANEL_MAX = 360;
export const DEMO_PANEL_MIN = 300;
/** Free space left of the centred 11:15 board (full viewport height) after a 16 px screen margin and a 14 px gap */
export function demoFits(w: number, h: number): boolean {
  return h >= 500 && w / 2 - (h * 11) / 30 - 14 - 16 >= DEMO_PANEL_MIN;
}

export function createAttract(ctrl: Controller, fits: () => boolean = () => demoFits(innerWidth, innerHeight)): Attract {
  let active = false;
  let mine: GameState | null = null;
  let busy = false;
  let off: (() => void) | null = null;
  let lastWave = 0;
  let rng = rngFrom(DEMO_SEED);
  // the state the player would see without a demo
  let orig: { seed: number; biome: string } | null = null;

  const pristine = (s: GameState): boolean => !s.mp && s.wave === 0 && s.towers.length === 0 && s.phase === 'build' && !s.over;

  /** Free cells next to the current creep route, so the towers actually shape and guard the maze */
  function candidates(s: GameState): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    const seen = new Set<number>();
    let c: { x: number; y: number } | null = SPAWN;
    for (let n = 0; c && n < W * H; n++, c = nextCell(s.D, c.x, c.y)) {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = c.x + dx, y = c.y + dy, i = y * W + x;
        if (x < 0 || y < 0 || x >= W || y >= H || s.grid[i] || seen.has(i)) continue;
        if ((x === SPAWN.x && y === SPAWN.y) || (x === EXIT.x && y === EXIT.y)) continue;
        seen.add(i); out.push([x, y]);
      }
    }
    return out;
  }

  function buildMore(s: GameState): boolean {
    if (s.towers.length >= MAX_TOWERS) return false;
    const kind = ORDER[s.towers.length % ORDER.length]!;
    if (s.gold < TYPES[kind].cost) return false;
    const cs = candidates(s);
    for (let tries = 0; tries < 6 && cs.length; tries++) {
      const [x, y] = cs.splice(Math.floor(rng() * cs.length), 1)[0]!;
      if (ctrl.build(x, y, kind).ok) return true;
    }
    return false;
  }

  function begin(): void {
    ctrl.newGame({ seed: DEMO_SEED, biome: orig!.biome, hero: 'zauberer' });
    ctrl.run((s) => { s.gold = 90; });
    mine = ctrl.state;
    lastWave = ctrl.steps;
    rng = rngFrom(DEMO_SEED);
  }

  function onChange(): void {
    if (busy || !active || (typeof document !== 'undefined' && document.hidden)) return; // no demo work in a hidden tab
    const s = ctrl.state;
    if (s !== mine) { halt(); return; } // someone else took over the board
    busy = true;
    try {
      if (s.over || s.lives <= 10 || (s.phase === 'build' && s.wave >= MAX_WAVE)) { begin(); return; }
      if (s.phase !== 'build') return;
      if (buildMore(s)) return;
      if (ctrl.steps - lastWave >= WAVE_DELAY && s.towers.length >= 3) { ctrl.startWave(); lastWave = ctrl.steps; }
    } finally { busy = false; }
  }

  function halt(): void {
    active = false; mine = null;
    off?.(); off = null;
    ctrl.setQuiet(false);
    api.onToggle?.(false);
  }

  const api: Attract = {
    get active() { return active; },
    sync(want) {
      if (busy) return;
      want = want && fits(); // small windows and phones keep the plain menu
      if (want && !active) {
        const s = ctrl.state;
        // a running game (menu opened from inside it) is left alone; a leftover match board is replaced
        if (!pristine(s) && !s.mp) return;
        orig = { seed: s.seed, biome: s.biomeKey };
        active = true;
        ctrl.setQuiet(true);
        api.onToggle?.(true);
        busy = true;
        try { begin(); } finally { busy = false; }
        off = ctrl.onChange(onChange);
      } else if (!want && active) {
        const owned = ctrl.state === mine;
        const o = orig!;
        halt();
        if (owned) ctrl.newGame({ seed: o.seed, biome: o.biome, hero: null });
      }
    },
  };
  return api;
}
