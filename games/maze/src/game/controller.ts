/* Controller: thin facade over the pure simulation for UI (src/ui) and BoardScene (src/render).
 * - ctrl.state            read-only GameState (mutate only via the methods below)
 * - ctrl.selection        null | {kind:'tower',tower} | {kind:'hero'}; ctrl.hover: cell under mouse or null
 * - build/upgrade/sell    return ActionResult {ok} | {ok:false,err: TextRef|null}; upgrade/sell default to the selected tower
 * - ability('a1'|'a2')    hero F1/F2; skillUp(k), chooseHero(k), setBuildKind(k), buySend(k) (multiplayer shop)
 * - startWave(extra?)     next wave (extra = creeps sent by the opponent)
 * - speed / setSpeed(1|2|3) / cycleSpeed(); tick(realDt) runs the fixed-timestep loop (STEP = 1/60 s)
 * - waveCountdown()      whole real-time seconds until the automatic wave start (null: wave running, game over,
 *                         hero pick, multiplayer; there MpSession.waveCountdown() applies). createController({waveIntervalSec})
 *                         default 30, 0 = off. Counts only in the build phase (from game start / wave end), independent of speed;
 *                         startWave() (button) resets it. Only tick() advances it, not fastForward().
 * - fastForward(simSec)   synchronous jump without frame clamp (tests, smoke runs)
 * - tap(x,y) / setHover(cell)  board input: select, move hero, build (build only in build mode)
 * - buildMode / setBuildMode(on): off by default so walking the hero never places a tower by accident;
 *                         setBuildKind(k) switches it on. Off: a tap on a free tile sends the hero there.
 * - onEvents(fn) gets every SimEvent batch; onChange(fn) fires after actions and ticks; both return unsubscribe
 * - newGame({seed,biome,hero,mp}) rebuilds state; the sim rng is derived from the seed (deterministic replays).
 * - run(fn)              outside mutation (multiplayer session, src/game/mpSession.ts) with event flush.
 * Sim texts are TextRef {key, params}; the UI resolves them (ui/i18n tr). */
import { ALLBIOMES, BIOORDER } from '../logic/map';
import { MAXW, type HeroKind } from '../logic/config';
import { rngFrom } from '../logic/rng';
import { createState, drainEvents, sound, type BuildKind, type GameState, type SimEvent, type SkillKey, type Tower } from '../logic/state';
import type { Variants } from '../logic/variants';
import { startWave as simStartWave, step } from '../logic/sim';
import { place, sell as simSell, towerAt, upgrade as simUpgrade, type ActionResult } from '../logic/towers';
import { choose, setGoal, skillUp as simSkillUp, useAbility, type AbilitySlot } from '../logic/hero';
import { buySend as simBuySend } from '../logic/shop';
import type { EnemyDef } from '../logic/waves';
import type { Cell } from '../logic/path';
import { FIELDS, maxWave, pickCard, rerollCards, type FieldKind } from '../logic/zaun';

export const STEP = 1 / 60;
/** Longest real frame that is simulated (as in the original: avoids a catch-up spiral after tab switches) */
export const MAX_FRAME = 0.05;

export type Speed = 1 | 2 | 3;
export type Selection = null | { kind: 'tower'; tower: Tower } | { kind: 'hero' };
/** Seconds of build phase before the next wave starts by itself */
export const WAVE_INTERVAL_SEC = 30;
/** Longest real frame counted by the countdown (a hidden tab must not fire the wave on return) */
const MAX_CD_FRAME = 0.25;

export interface ControllerOptions { waveIntervalSec?: number }
export interface GameOptions {
  seed?: number; biome?: string; hero?: HeroKind | null; mp?: boolean;
  /** Variants (fog, traps, hunter), multiplayer race, daily maze day (YYYYMMDD) */
  variants?: Variants; race?: boolean; daily?: string | null;
  /** Zaunwacht game on this battlefield ('random' picks one from the seed); absent or null = classic Maze */
  zaun?: { field: FieldKind | 'random' } | null;
}
type EventsFn = (ev: SimEvent[]) => void;
type ChangeFn = () => void;

export interface Controller {
  readonly state: GameState;
  readonly selection: Selection;
  readonly hover: Cell | null;
  readonly buildMode: boolean;
  readonly speed: Speed;
  readonly steps: number;
  /** Draw position of a hero, creep or shot between the last two steps: smooth on 90 to 144 Hz screens */
  drawPos(o: { x: number; y: number }): { x: number; y: number };
  newGame(o?: GameOptions): void;
  build(x: number, y: number, kind?: BuildKind): ActionResult;
  upgrade(t?: Tower): ActionResult;
  sell(t?: Tower): ActionResult;
  ability(slot: AbilitySlot): boolean;
  skillUp(k: SkillKey): boolean;
  chooseHero(k: HeroKind): void;
  setBuildKind(k: BuildKind): void;
  setBuildMode(on: boolean): void;
  buySend(k: string): ActionResult;
  startWave(extra?: EnemyDef[]): boolean;
  /** Zaunwacht: take one of the offered cards / draw new ones (once per game) */
  pickCard(id: string): boolean;
  rerollCards(): boolean;
  waveCountdown(): number | null;
  setSpeed(n: Speed): void;
  cycleSpeed(): Speed;
  /** Pause menu: tick() stops advancing the simulation and the wave countdown; speed is kept. */
  readonly paused: boolean;
  setPaused(on: boolean): void;
  select(sel: Selection): void;
  tap(x: number, y: number): void;
  setHover(c: Cell | null): void;
  tick(realDt: number): number;
  fastForward(simSeconds: number): number;
  onEvents(fn: EventsFn): () => void;
  onChange(fn: ChangeFn): () => void;
  /** Quiet mode (menu demo): subscribers only get visual fx events, no sounds or messages */
  setQuiet(on: boolean): void;
  /** Mutates the state from outside (multiplayer) and flushes the buffered events */
  run<T>(fn: (s: GameState) => T): T;
}

const NO: ActionResult = { ok: false, err: null };

export function createController(o: GameOptions & ControllerOptions = {}): Controller {
  const intervalSec = Math.max(0, o.waveIntervalSec ?? WAVE_INTERVAL_SEC);
  let cd = intervalSec;
  let s!: GameState;
  let rng: () => number = Math.random;
  let sel: Selection = null;
  let hover: Cell | null = null;
  let buildMode = false;
  let speed: Speed = 1;
  let paused = false;
  let acc = 0;
  let steps = 0;
  const evSubs = new Set<EventsFn>();
  const chSubs = new Set<ChangeFn>();
  let quiet = false;

  function dispatch(ev: SimEvent[]): void {
    if (quiet) ev = ev.filter((e) => e.type === 'fx');
    if (ev.length) for (const f of evSubs) f(ev);
  }
  /** Delivers events buffered by an action right away (sounds must not wait for the next frame) */
  function flush(): void {
    dispatch(drainEvents(s));
    for (const f of chSubs) f();
  }
  function selTower(): Tower | null { return sel && sel.kind === 'tower' ? sel.tower : null; }
  /* positions before the last step; drawPos blends towards the current one by the time left in the accumulator */
  let prev = new WeakMap<object, { x: number; y: number }>();
  function keepPrev(): void {
    prev = new WeakMap();
    prev.set(s.hero, { x: s.hero.x, y: s.hero.y });
    for (const e of s.enemies) prev.set(e, { x: e.x, y: e.y });
    for (const sh of s.shots) prev.set(sh, { x: sh.x, y: sh.y });
  }
  function drawPos(o: { x: number; y: number }): { x: number; y: number } {
    const p = prev.get(o);
    if (!p || paused) return o;
    const a = Math.min(1, acc / STEP);
    // a jump (respawn, new game, teleport) is drawn at once
    if (Math.abs(o.x - p.x) > 1 || Math.abs(o.y - p.y) > 1) return o;
    return { x: p.x + (o.x - p.x) * a, y: p.y + (o.y - p.y) * a };
  }
  function runSteps(n: number): void {
    const out: SimEvent[] = [];
    // the board stands still while a Zaunwacht card is on offer (ZAU-06: no feast farming during the pick)
    for (let i = 0; i < n && !s.over && !s.zaun?.cards; i++) {
      if (i === n - 1) keepPrev();
      const ev = step(s, STEP, rng);
      steps++;
      for (const e of ev) out.push(e);
    }
    // a sold/dead selection must not linger
    const t = selTower();
    if (t && !s.towers.includes(t)) sel = null;
    dispatch(out);
    for (const f of chSubs) f();
  }

  /** Single player only; the multiplayer start is host-controlled (MpSession) */
  function autoActive(): boolean {
    // Zaunwacht: the first wave waits for the player, the fences have to be built first (ZAU-10)
    return intervalSec > 0 && (!s.mp || s.race) && s.phase === 'build' && !s.over && !s.picking && !s.zaun?.cards && s.wave < maxWave(s, MAXW) && !(s.zaun && s.wave === 0);
  }

  function newGame(g: GameOptions = {}): void {
    const seed = (g.seed ?? Math.floor(Math.random() * 2 ** 31)) >>> 0;
    // Zaunwacht picks from every world, classic games keep their old seed to area mapping
    const biome = g.biome ?? (g.zaun ? ALLBIOMES[(seed >>> 5) % ALLBIOMES.length]! : BIOORDER[seed % BIOORDER.length]!);
    const zf = g.zaun ? (g.zaun.field === 'random' ? FIELDS[(seed >>> 3) % FIELDS.length]! : g.zaun.field) : null;
    s = createState(seed, biome, g.hero === undefined ? 'zauberer' : g.hero, !!g.mp, { variants: g.variants, race: g.race, daily: g.daily, zaun: zf ? { field: zf } : null });
    // separate stream from the map generator, but fully determined by the seed
    rng = rngFrom((seed ^ 0x9e3779b9) >>> 0);
    sel = null; hover = null; buildMode = false; acc = 0; steps = 0; cd = intervalSec;
    flush();
  }

  const api: Controller = {
    get state() { return s; },
    get selection() { return sel; },
    get hover() { return hover; },
    get buildMode() { return buildMode; },
    get speed() { return speed; },
    get paused() { return paused; },
    setPaused(on) { paused = on; },
    get steps() { return steps; },
    drawPos,
    newGame,
    build(x, y, kind) {
      if (s.over || s.picking) return NO;
      const r = place(s, x, y, kind ?? s.build);
      flush();
      return r;
    },
    upgrade(t) {
      const tw = t ?? selTower();
      if (!tw || s.over) return NO;
      const r = simUpgrade(s, tw); flush(); return r;
    },
    sell(t) {
      const tw = t ?? selTower();
      if (!tw || s.over) return NO;
      const r = simSell(s, tw);
      if (r.ok && selTower() === tw) sel = null;
      flush(); return r;
    },
    ability(slot) { const r = useAbility(s, slot); flush(); return r; },
    skillUp(k) { const r = simSkillUp(s, k); flush(); return r; },
    chooseHero(k) { if (!s.picking) return; choose(s, k); flush(); },
    setBuildKind(k) { s.build = k; sel = null; buildMode = true; sound(s, 'click'); flush(); },
    setBuildMode(on) { if (buildMode === on) return; buildMode = on; if (on) sel = null; sound(s, 'click'); flush(); },
    buySend(k) { const r = simBuySend(s, k); flush(); return r; },
    startWave(extra) {
      const r = simStartWave(s, extra);
      if (r) cd = intervalSec;
      flush(); return r;
    },
    pickCard(id) {
      const r = pickCard(s, id);
      if (r) { sound(s, 'upgrade'); cd = intervalSec; }
      flush(); return r;
    },
    rerollCards() { const r = rerollCards(s); if (r) sound(s, 'click'); flush(); return r; },
    waveCountdown() { return autoActive() ? Math.max(0, Math.ceil(cd - 1e-9)) : null; },
    setSpeed(n) { speed = n; flush(); },
    cycleSpeed() { speed = ((speed % 3) + 1) as Speed; sound(s, 'click'); flush(); return speed; },
    select(v) { sel = v; flush(); },
    /* Click rules of the original: tower > hero > hero goal > deselect > build.
       Outside build mode the last step sends the hero instead of building. */
    tap(x, y) {
      if (s.over || s.picking) return;
      const h = s.hero, t = towerAt(s, x, y);
      if (t) { sel = { kind: 'tower', tower: t }; sound(s, 'click'); }
      else if (Math.round(h.x) === x && Math.round(h.y) === y) { sel = sel && sel.kind === 'hero' ? null : { kind: 'hero' }; sound(s, 'click'); }
      else if (sel && sel.kind === 'hero') setGoal(s, x, y);
      else if (sel) sel = null;
      else if (buildMode) place(s, x, y, s.build);
      else setGoal(s, x, y);
      flush();
    },
    setHover(c) { hover = c; },
    tick(realDt) {
      if (paused) return 0;
      if (autoActive()) {
        cd -= Math.min(MAX_CD_FRAME, Math.max(0, realDt));
        if (cd <= 1e-9) api.startWave();
      } else cd = intervalSec;
      acc += Math.min(MAX_FRAME, Math.max(0, realDt)) * speed;
      let n = 0;
      // epsilon: frame times like 1/30 must yield exactly 2 steps despite float error
      while (acc >= STEP - 1e-9) { acc -= STEP; n++; }
      if (acc < 0) acc = 0;
      runSteps(n);
      return n;
    },
    fastForward(sec) {
      const n = Math.round(sec / STEP);
      runSteps(n);
      return n;
    },
    onEvents(fn) { evSubs.add(fn); return () => { evSubs.delete(fn); }; },
    setQuiet(on) { quiet = on; },
    onChange(fn) { chSubs.add(fn); return () => { chSubs.delete(fn); }; },
    run(fn) { const r = fn(s); flush(); return r; },
  };
  newGame(o);
  return api;
}
