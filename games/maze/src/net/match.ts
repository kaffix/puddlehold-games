/* Multiplayer 1v1 flow, 1:1 from reference/legacy.html (mpJoin, mpFindOpp, mpPeers, mpStart, mpPush,
 * mpReady, mpTick, mpFinish, mpCheckEnd, mpDiag). Transport-agnostic: works on any Room list (transport.ts).
 * The game is reached only through MatchGame; time only through the injected clock. */
import { MAXW } from '../logic/config';
import { BIOMES, BIOORDER } from '../logic/map';
import { decVariants, encVariants, NO_VARIANTS, type Variants } from '../logic/variants';
import { txt, type GameState, type TextRef } from '../logic/state';
import { oppSends, type EnemyDef } from '../logic/waves';
import type { PeerInfo, Room, Transport } from './transport';
import { buildPresence, clearPresence, matchesPresence, type GameSnapshot, type Presence } from './protocol';

export const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LEN = 4;
/** Presence rate limit while playing (about 5 per second) */
export const PUSH_MIN_MS = 200;
/** Forced presence refresh while waiting for the opponent */
export const LOBBY_PUSH_MS = 1000;
/** Opponent gone this long = win (long enough for a backgrounded tab, whose timers run about 1/s) */
export const LEAVE_MS = 30000;
/** Default pause between waves before the automatic start (seconds) */
export const WAVE_INTERVAL_SEC = 30;
/** Opponent's game has not moved for this long (tab asleep): shown as paused, after STALL_MS the match is won (ZAU-21) */
export const PAUSED_MS = 6000;
export const STALL_MS = 90000;
/** Race: how long a finish waits for the opponent's report, so two finishes close together get one winner (ZAU-24) */
export const RACE_GRACE_MS = 2500;

export type Role = 'host' | 'guest';
export type MatchResult = 'win' | 'lose' | 'draw';

/** Neutral link ids; the UI translates them (DE/EN). */
export const LINK_LOBBY = 'lobby';
export const LINK_CODE = 'code';

/** One connection path. label = neutral id (LINK_LOBBY / LINK_CODE), never display text.
 *  shared = page-wide room (lobby): on leave only our presence is cleared. */
export interface MatchLink { label: string; transport: Transport; shared?: boolean }

export interface MatchGame {
  /** Current game state (read after start only) */
  state(): GameState;
  /** New multiplayer game on the common map (race: no shop, own wave pace; variants as the host set them) */
  start(seed: number, biome: string, cfg?: { race: boolean; variants: Variants }): void;
  /** Start the next wave with the opponent's sent creeps */
  startWave(extra: EnemyDef[]): void;
  /** Game over by the match rules (called once) */
  finish(result: MatchResult, text: TextRef): void;
}

export interface MatchOptions {
  role: Role;
  /** Required for guests; hosts get a random code if omitted */
  code?: string;
  links: readonly MatchLink[];
  game: MatchGame;
  now?: () => number;
  random?: () => number;
  /** Host only: fixed seed/biome (tests); default random as in the original */
  seed?: number;
  biome?: string;
  /** Automatic wave start after this many seconds (host decides, guest follows); 0 = off. Default 30 */
  waveIntervalSec?: number;
  /** Host only: 'race' = both start at once and play at their own pace, the first to clear the last wave wins */
  mode?: MatchMode;
  /** Host only: variants for both boards */
  variants?: Variants;
}
export type MatchMode = 'duel' | 'race';

export type LinkState = 'connecting' | 'connected' | 'disconnected' | 'failed';
export interface MatchDiag {
  links: { label: string; state: LinkState }[];
  /** Other players visible in all rooms (as in mpDiag) */
  visible: number;
  /** ...of which with a game code in their presence */
  withGame: number;
  /** Link the opponent was last seen on */
  active: string | null;
  /** Last connection/send error */
  error: { label: string; code: string; send: boolean } | null;
  started: boolean;
}

export interface Match {
  readonly role: Role;
  readonly code: string;
  readonly seed: number;
  readonly biome: string;
  /** Known for the guest once the host is seen */
  readonly mode: MatchMode;
  readonly variants: Variants;
  readonly started: boolean;
  readonly result: MatchResult | null;
  readonly resultText: TextRef | null;
  /** Wave we are ready for (0 = not ready) */
  readonly ready: number;
  readonly opp: Presence | null;
  /** ms since the opponent was last seen (match running, no result yet); null while visible */
  readonly oppGoneMs: number | null;
  /** ms the opponent's game has stood still (tab in the background); null while it moves */
  readonly oppPausedMs: number | null;
  /** Guest: the room already plays a match with somebody else (a third player, or a reload of a running match) */
  readonly full: boolean;
  diag(): MatchDiag;
  /** Whole seconds until the automatic wave start; null if none is running (same meaning on both sides) */
  waveCountdown(): number | null;
  /** "Bereit" button; false if not possible right now */
  setReady(): boolean;
  /** Send own presence; without force at most every PUSH_MIN_MS */
  push(force?: boolean): void;
  /** Call every frame */
  tick(): void;
  leave(): Promise<void>;
  /** Fires after start, opponent updates and the result */
  onUpdate(fn: () => void): () => void;
}

export function newCode(random: () => number = Math.random): string {
  let c = '';
  for (let i = 0; i < CODE_LEN; i++) c += CODE_CHARS[Math.floor(random() * CODE_CHARS.length)];
  return c;
}
/** Join input: upper case, only A-Z0-9; null unless exactly 4 characters */
export function normalizeCode(input: string): string | null {
  const v = (input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return v.length === CODE_LEN ? v : null;
}

export function snapshotOf(s: GameState): GameSnapshot {
  return {
    hero: { kind: s.hero.kind, lvl: s.hero.lvl }, picking: s.picking,
    wave: s.wave, phase: s.phase, lives: s.lives, gold: s.gold, income: s.income,
    order: s.order ?? { w: 0, c: {} }, towers: s.towers, enemies: s.enemies, over: s.over, maxWave: MAXW,
  };
}

const ge = (a: unknown, b: number): boolean => typeof a === 'number' && a >= b;
const errCode = (e: unknown): string => String((e as { code?: unknown } | null)?.code || (e as Error | null)?.message || 'error');

interface Attached { room: Room; link: MatchLink }

export function createMatch(o: MatchOptions): Match {
  const now = o.now ?? Date.now, random = o.random ?? Math.random, game = o.game, role = o.role;
  if (role === 'guest' && !o.code) throw new Error('guest needs a code');
  const code = o.code ?? newCode(random);
  let seed = role === 'host' ? (o.seed ?? ((now() ^ Math.floor(random() * 1e9)) >>> 0)) : 0;
  let biome = role === 'host' ? (o.biome ?? BIOORDER[Math.floor(random() * BIOORDER.length)]!) : '';
  let mode: MatchMode = role === 'host' ? (o.mode ?? 'duel') : 'duel';
  let variants: Variants = role === 'host' ? { ...NO_VARIANTS, ...o.variants } : { ...NO_VARIANTS };
  let started = false, left = false, busy = false;
  let result: MatchResult | null = null, resultText: TextRef | null = null;
  let opp: Presence | null = null, active: string | null = null;
  let lastSend = -Infinity, leftT: number | null = null;
  let error: MatchDiag['error'] = null;
  const intervalMs = Math.max(0, o.waveIntervalSec ?? WAVE_INTERVAL_SEC) * 1000;
  /** Host: own deadline. Guest: deadline derived from the host's remaining ms on arrival (clock-skew free) */
  let cdEnd: number | null = null, lastUpd = -1;
  const rooms: Attached[] = [];
  const linkState = new Map<MatchLink, LinkState>();
  const unsubs: Array<() => void> = [];
  const subs = new Set<() => void>();
  const want = role === 'host' ? 'guest' : 'host';
  // tags pin the two sides of a match to each other: a third player or a reloaded tab is not taken as the opponent
  const myId = Math.floor(random() * 2 ** 31).toString(36) + now().toString(36).slice(-4);
  let oppId: string | null = null, full = false;
  let oppSt: number | null = null, oppStAt = 0;
  let startedAt = 0, myFin: number | null = null;

  const update = (): void => { for (const f of subs) f(); };
  /** Game callbacks may fire controller listeners that tick us again; ignore those nested calls */
  function call(fn: () => void): void { const b = busy; busy = true; try { fn(); } finally { busy = b; } }
  const state = (): GameState => game.state();

  function push(force = false): void {
    if (left) return;
    const t = now();
    if (!force && t - lastSend < PUSH_MIN_MS) return;
    lastSend = t;
    const vr = encVariants(variants);
    const p = buildPresence(role, code, role === 'host' ? { seed, biome, ...(mode === 'race' ? { md: 'race' } : {}), ...(vr ? { vr } : {}) } : null, started ? snapshotOf(state()) : null, started ? state().ready : 0, role === 'host' && cdEnd !== null ? Math.max(0, cdEnd - t) : null);
    p.id = myId;
    if (oppId) p.op = oppId;
    if (started) p.st = Math.floor(state().t);
    if (myFin !== null) p.fin = myFin;
    for (const x of rooms) {
      try { x.room.setPresence({ ...p }).catch((e: unknown) => { error = { label: x.link.label, code: errCode(e), send: true }; }); }
      catch (e) { error = { label: x.link.label, code: errCode(e), send: true }; }
    }
  }

  function findOpp(): { p: PeerInfo; pres: Presence; label: string } | null {
    let best: { p: PeerInfo; pres: Presence; label: string } | null = null;
    for (const x of rooms) {
      let ps: readonly PeerInfo[];
      try { ps = x.room.peers(); } catch { continue; }
      for (const p of ps) {
        if (p.isMe && p.sameTab) continue;
        const pres: unknown = p.presence;
        if (!matchesPresence(pres, want, code)) continue;
        // paired with someone else, or not the side we are paired with
        const pid = typeof pres.id === 'string' ? pres.id : '';
        if ((pres.op && pres.op !== myId) || (oppId !== null && pid !== oppId)) {
          if (role === 'guest' && !started && pres.op && pres.op !== myId) full = true;
          continue;
        }
        if (!best || p.updatedAt > best.p.updatedAt) best = { p, pres, label: x.link.label };
      }
    }
    return best;
  }

  function start(sd: number, bk: string): void {
    started = true; seed = sd; biome = bk; startedAt = now(); full = false;
    call(() => game.start(sd, bk, { race: mode === 'race', variants }));
    push(true);
  }

  function finish(r: MatchResult, text: TextRef): void {
    if (result) return;
    result = r; resultText = text;
    call(() => game.finish(r, text));
    push(true);
    update();
  }

  function checkEnd(): void {
    if (!started || result || !opp) return;
    const s = state(), op = opp;
    if (s.lives <= 0) return finish('lose', txt('end.loseMp', { n: s.wave }));
    if (op.lost) return finish('win', txt('end.oppFell'));
    const meDone = s.wave >= MAXW && s.phase === 'build';
    // race: whoever clears the last wave first wins; two finishes close together are told apart by the time from the start
    if (mode === 'race') {
      if (meDone && myFin === null) { myFin = now() - startedAt; push(true); }
      const of = typeof op.fin === 'number' ? op.fin : null;
      if (meDone && op.done && of !== null && myFin !== null) {
        if (myFin !== of) return finish(myFin < of ? 'win' : 'lose', txt(myFin < of ? 'end.raceWin' : 'end.raceLose', { max: MAXW }));
      } else if (meDone && !op.done) {
        if (now() - startedAt - myFin! >= RACE_GRACE_MS) return finish('win', txt('end.raceWin', { max: MAXW }));
        return;
      } else if (!meDone && op.done) return finish('lose', txt('end.raceLose', { max: MAXW }));
      else if (!meDone) return;
    }
    if (meDone && op.done) {
      const ol = op.lives ?? 0;
      if (s.lives > ol) finish('win', txt('end.bothMore', { max: MAXW, a: s.lives, b: ol }));
      else if (s.lives < ol) finish('lose', txt('end.bothLess', { max: MAXW, a: ol, b: s.lives }));
      else finish('draw', txt('end.bothDraw', { max: MAXW, n: s.lives }));
    }
  }

  function peers(): void {
    if (left) return;
    const f = findOpp();
    if (!f) {
      if (started && opp && !result && leftT === null) { leftT = now(); update(); }
      return;
    }
    leftT = null;
    opp = f.pres; active = f.label;
    if (oppId === null && typeof f.pres.id === 'string') { oppId = f.pres.id; push(true); }
    if (typeof opp.st === 'number' && opp.st !== oppSt) { oppSt = opp.st; oppStAt = now(); }
    if (role === 'guest' && f.p.updatedAt !== lastUpd) {
      lastUpd = f.p.updatedAt;
      cdEnd = typeof opp.cd === 'number' ? now() + opp.cd : null;
    }
    if (!started) {
      if (role === 'guest' && opp.seed) {
        mode = opp.md === 'race' ? 'race' : 'duel';
        variants = decVariants(opp.vr);
        start(opp.seed, opp.biome && BIOMES[opp.biome] ? opp.biome : BIOORDER[0]!);
      }
      else if (role === 'host') start(seed, biome);
    }
    checkEnd();
    update();
  }

  function attach(room: Room, link: MatchLink): void {
    rooms.push({ room, link });
    linkState.set(link, 'connected');
    try { unsubs.push(room.onPeers(() => { peers(); })); }
    catch (e) { error = { label: link.label, code: errCode(e), send: false }; }
    push(true);
  }

  for (const link of o.links) {
    linkState.set(link, 'connecting');
    link.transport.connect(code).then((room) => {
      if (left) { void (link.shared ? room.setPresence(clearPresence()) : room.leave()).catch(() => {}); return; }
      attach(room, link);
    }, (e: unknown) => {
      linkState.set(link, 'failed');
      if (!left) error = { label: link.label, code: errCode(e), send: false };
      update();
    });
  }

  function markReady(): void {
    const s = state();
    s.ready = s.wave + 1;
    push(true);
    update();
  }
  /** Both sides in the build phase, heroes chosen, opponent connected, waves left */
  function canAutoStart(): boolean {
    const s = state(), op = opp;
    return !!op && leftT === null && !result && s.phase === 'build' && !s.over && !s.picking && s.wave < MAXW
      && !!op.hero && op.ph === 'build' && op.wave === s.wave;
  }
  /** Host side of the automatic start: runs the shared countdown, then raises its own ready flag.
   *  The existing ready handshake starts the wave on both sides at once (no second start path). */
  function hostCountdown(): void {
    if (intervalMs <= 0) return;
    if (!canAutoStart()) { cdEnd = null; return; }
    const t = now();
    if (cdEnd === null) { cdEnd = t + intervalMs; return; }
    if (t >= cdEnd && state().ready !== state().wave + 1) markReady();
  }
  /** Guest side: the host's countdown reached 0, so raise the ready flag too */
  function guestFollow(): void {
    const s = state(), op = opp;
    if (!op || !canAutoStart() || op.cd !== 0 || op.wave !== s.wave) return;
    if (s.ready !== s.wave + 1) markReady();
  }

  function tick(): void {
    if (left || busy) return;
    busy = true;
    try {
      if (!started) {
        if (now() - lastSend > LOBBY_PUSH_MS) push(true);
        peers();
        return;
      }
      push(false);
      const s = state(), op = opp;
      if (mode === 'race') {
        // own pace: the controller starts waves itself; only the end and a vanished opponent matter here
        if (leftT !== null && !result && now() - leftT > LEAVE_MS) finish('win', txt('end.oppLeft'));
        if (!result && stalledMs() > STALL_MS) finish('win', txt('end.oppStalled'));
        checkEnd();
        return;
      }
      if (role === 'host') hostCountdown(); else guestFollow();
      // the opponent may already have started (its ready flag is back to 0): its wave number counts as ready (ZAU-03)
      if (s.phase === 'build' && !s.over && !s.picking && s.ready === s.wave + 1 && op && (ge(op.ready, s.wave + 1) || ge(op.wave, s.wave + 1)) && ge(op.wave, s.wave) && op.hero) {
        const extra = oppSends(s.wave + 1, op.order);
        call(() => game.startWave(extra));
      }
      if (leftT !== null && !result && now() - leftT > LEAVE_MS) finish('win', txt('end.oppLeft'));
      if (!result && stalledMs() > STALL_MS) finish('win', txt('end.oppStalled'));
      // own castle fell (sim finish) or own last wave done: the original checks this on the next peers update
      checkEnd();
    } finally { busy = false; }
  }

  /** ms the opponent's simulation has not advanced while we see its presence */
  function stalledMs(): number {
    if (!started || result || oppSt === null || leftT !== null || !opp || opp.lost || opp.done) return 0;
    return now() - oppStAt;
  }

  return {
    role, code,
    get oppPausedMs() { const ms = stalledMs(); return ms > PAUSED_MS ? ms : null; },
    get full() { return full && !started; },
    get seed() { return seed; },
    get biome() { return biome; },
    get mode() { return mode; },
    get variants() { return variants; },
    get started() { return started; },
    get result() { return result; },
    get resultText() { return resultText; },
    get ready() { return started ? state().ready : 0; },
    get opp() { return opp; },
    get oppGoneMs() { return leftT === null || result ? null : now() - leftT; },
    diag() {
      let visible = 0, withGame = 0;
      for (const x of rooms) {
        let ps: readonly PeerInfo[] = [];
        try { ps = x.room.peers(); } catch { /* room gone */ }
        for (const p of ps) if (!(p.isMe && p.sameTab)) { visible++; if ((p.presence as { code?: unknown }).code) withGame++; }
      }
      const links = o.links.map((l) => {
        let st = linkState.get(l) ?? 'connecting';
        const x = rooms.find((r) => r.link === l);
        if (x) { try { st = x.room.connected() ? 'connected' : 'disconnected'; } catch { st = 'disconnected'; } }
        return { label: l.label, state: st };
      });
      return { links, visible, withGame, active, error, started };
    },
    waveCountdown() {
      if (mode === 'race') return null;
      if (!started || result || cdEnd === null || leftT !== null) return null;
      const s = state();
      if (s.phase !== 'build' || s.over || s.picking || s.wave >= MAXW) return null;
      return Math.max(0, Math.ceil((cdEnd - now()) / 1000));
    },
    setReady() {
      if (!started || left) return false;
      const s = state();
      if (s.phase !== 'build' || s.over || s.picking) return false;
      s.ready = s.wave + 1;
      push(true);
      update();
      return true;
    },
    push,
    tick,
    leave() {
      if (left) return Promise.resolve();
      left = true;
      unsubs.splice(0).forEach((u) => { try { u(); } catch { /* ignore */ } });
      const ps = rooms.splice(0).map((x) => {
        try { return (x.link.shared ? x.room.setPresence(clearPresence()) : x.room.leave()).catch(() => {}); }
        catch { return Promise.resolve(); }
      });
      return Promise.all(ps).then(() => {});
    },
    onUpdate(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
  };
}
