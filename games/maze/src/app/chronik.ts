/* Puddlehold Chronik client (contract v1): fully anonymous, fire-and-forget match report.
 * No name, no identifier and nothing in the browser storage. */
import type { Controller } from '../game/controller';
import { isCustom, type GameState } from '../logic/state';

/** Keys of the former opt-in version, removed on startup. */
export const LEGACY_KEYS = ['puddlehold.chronik.consent', 'puddlehold.chronik.key', 'puddlehold.chronik.name'] as const;
export const CHRONIK_ORIGIN = 'https://puddlehold.com';
export const MIN_DUR = 60;

export interface MatchReport {
  mode: 'single' | 'multi';
  dur: number;
  result: 'win' | 'loss' | 'quit';
  kills: number;
  wave: number;
  hero?: string;
  /** Daily maze: UTC day YYYYMMDD, ranked in the list maze@day */
  daily?: string;
  /** 'zaun' = Zaunwacht (own list maze-zaun), 'custom' = classic with variants or a theme map (statistics only) */
  var?: 'zaun' | 'custom';
  /** Lives left at the end (scored by the worker) */
  lives?: number;
}

export interface ChronikEnv {
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  origin?: string;
  /** The Android app has no puddlehold.com origin and never reports. */
  app?: boolean;
  fetch?: typeof fetch;
}

const defEnv = (): Required<ChronikEnv> => ({
  storage: (() => { try { return localStorage; } catch { return null; } })(),
  origin: typeof location === 'undefined' ? '' : location.origin,
  app: import.meta.env.MODE === 'app',
  fetch: (...a) => fetch(...a),
});
const envOf = (e?: ChronikEnv): Required<ChronikEnv> => ({ ...defEnv(), ...e });

export function buildPayload(r: MatchReport): Record<string, unknown> {
  return {
    v: 1, game: 'maze', mode: r.mode, dur: Math.round(r.dur), result: r.result,
    kills: Math.max(0, Math.round(r.kills)), wave: Math.round(r.wave),
    extra: {
      ...(r.hero ? { hero: r.hero } : {}), ...(r.daily ? { daily: r.daily } : {}), ...(r.var ? { var: r.var } : {}),
      ...(typeof r.lives === 'number' ? { lives: Math.max(0, Math.min(40, Math.round(r.lives))) } : {}),
    },
  };
}

/** Removes keys of the former opt-in version once; nothing is stored in the browser any more. */
export function removeLegacyKeys(e?: ChronikEnv): void {
  const { storage } = envOf(e);
  for (const k of LEGACY_KEYS) { try { storage?.removeItem(k); } catch { /* blocked storage */ } }
}

const cfgCache = new Map<unknown, Promise<string | null>>();
function config(env: Required<ChronikEnv>): Promise<string | null> {
  let p = cfgCache.get(env.fetch);
  if (!p) {
    p = env.fetch('/chronik.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { api?: unknown } | null) => (j && typeof j.api === 'string' && /^https:\/\//.test(j.api) ? j.api.replace(/\/+$/, '') : null))
      .catch(() => null);
    cfgCache.set(env.fetch, p);
  }
  return p;
}
/** Chronik base URL on puddlehold.com (lobby chat, room list); null in the app and on other hosts. */
export function chronikApi(e?: ChronikEnv): Promise<string | null> {
  const env = envOf(e);
  return !env.app && env.origin === CHRONIK_ORIGIN ? config(env) : Promise.resolve(null);
}
/** Warms the per-page config cache so a report on pagehide does not wait for it. */
export function prefetch(e?: ChronikEnv): void {
  const env = envOf(e);
  if (!env.app && env.origin === CHRONIK_ORIGIN) void config(env);
}

export interface RecordInfo { score: number; rank: number; token: string }
export type RecordHandler = (d: RecordInfo) => void;
export type ScoreResult = { rank: number; top: unknown } | { error: 'nick' | 'expired' | 'network' };

/** Nickname rule of the worker (3-10 characters); the profanity filter stays server-side. */
export const NICK_RE = /^[A-Za-z0-9À-ÖØ-öø-ÿ_-][A-Za-z0-9À-ÖØ-öø-ÿ _-]{1,8}[A-Za-z0-9À-ÖØ-öø-ÿ_-]$/;

/** Match ticket: asked for when a match starts and sent back with its report. The worker gives a high score place only
 *  to a report whose ticket is at least as old as the match. A random number from the worker, kept only in memory. */
export async function matchTicket(e?: ChronikEnv): Promise<string | null> {
  try {
    const env = envOf(e);
    if (env.app || env.origin !== CHRONIK_ORIGIN) return null;
    const api = await config(env);
    if (!api) return null;
    const res = await env.fetch(`${api}/v1/match/start`, {
      method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ v: 1, game: 'maze' }), keepalive: true,
    });
    if (res.status !== 200) return null;
    const j = (await res.json()) as { mid?: unknown };
    return typeof j.mid === 'string' && /^[a-f0-9]{32}$/.test(j.mid) ? j.mid : null;
  } catch { return null; }
}

/** Sends one report; resolves true if a request was fired. Never throws.
 * onRecord gets the answer when the match made the top ten (200 with token and rank); a 204 stays silent. */
export async function sendMatch(r: MatchReport, e?: ChronikEnv, onRecord?: RecordHandler, ticket?: Promise<string | null> | null): Promise<boolean> {
  try {
    const env = envOf(e);
    if (env.app || env.origin !== CHRONIK_ORIGIN || r.dur < MIN_DUR) return false;
    const api = await config(env);
    if (!api) return false;
    const mid = ticket ? await ticket : null;
    void env.fetch(`${api}/v1/match`, {
      method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(mid ? { ...buildPayload(r), mid } : buildPayload(r)), keepalive: true,
    })
      .then((res) => (res.status === 200 && onRecord && r.result !== 'quit' ? res.json() : null))
      .then((d: Partial<RecordInfo> | null) => {
        if (d && typeof d.token === 'string' && Number.isInteger(d.rank)) onRecord!(d as RecordInfo);
      })
      .catch(() => undefined);
    return true;
  } catch { return false; }
}

/** Names a qualifying entry. Never throws; failures map to 'nick' (422), 'expired' (404) or 'network'. */
export async function submitScore(token: string, nick: string, e?: ChronikEnv): Promise<ScoreResult> {
  try {
    const env = envOf(e);
    if (env.app || env.origin !== CHRONIK_ORIGIN) return { error: 'network' };
    const api = await config(env);
    if (!api) return { error: 'network' };
    const res = await env.fetch(`${api}/v1/score`, {
      method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ v: 1, token, nick }),
    });
    if (res.status === 422) return { error: 'nick' };
    if (res.status === 404) return { error: 'expired' };
    if (res.status !== 200) return { error: 'network' };
    const d = (await res.json()) as { rank?: unknown; top?: unknown } | null;
    return d && Number.isInteger(d.rank) ? { rank: d.rank as number, top: d.top } : { error: 'network' };
  } catch { return { error: 'network' }; }
}

/** Presence (live counter on puddlehold.com): from the moment the game opens, the tab beats about once a minute
 * under a random id that lives only in memory, marked "menu" outside a running match. The id is never stored
 * and dies with the tab. */
export const HEARTBEAT_MS = 60_000;
export interface Presence {
  /** Starts beating in the menu state; later calls do nothing. */
  open(): void;
  /** A match runs: the tab counts as playing (opens presence if needed). */
  start(): void;
  /** The match is over: back to the menu state, the tab stays counted. */
  stop(): void;
  /** Ends presence at once and says goodbye. */
  close(): void;
  /** True while a match runs. */
  readonly active: boolean;
}

export function createPresence(e?: ChronikEnv & { doc?: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>; win?: Pick<Window, 'setInterval' | 'clearInterval' | 'addEventListener' | 'removeEventListener'> }): Presence {
  const env = envOf(e);
  const doc = e?.doc ?? (typeof document === 'undefined' ? null : document);
  const win = e?.win ?? (typeof window === 'undefined' ? null : window);
  let cur: { sid: string; api: string | null; timer: number } | null = null;
  let playing = false;
  const sid = (): string => {
    const b = new Uint8Array(16);
    crypto.getRandomValues(b);
    return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  };
  const send = (p: NonNullable<typeof cur>, off: boolean): void => {
    if (!p.api) return;
    const state = off ? { off: true } : playing ? {} : { st: 'menu' };
    void env.fetch(`${p.api}/v1/presence`, {
      method: 'POST', headers: { 'Content-Type': 'text/plain' }, keepalive: true,
      body: JSON.stringify({ v: 1, game: 'maze', sid: p.sid, ...state }),
    }).catch(() => undefined);
  };
  // A hidden tab stops beating; it drops off the counter after the worker's grace period.
  const beat = (): void => { if (cur && !doc?.hidden) send(cur, false); };
  const bye = (): void => { if (cur) send(cur, true); };
  const open = (): void => {
    if (cur || env.app || env.origin !== CHRONIK_ORIGIN) return;
    const p = { sid: sid(), api: null as string | null, timer: 0 };
    cur = p;
    void config(env).then((api) => {
      if (cur !== p || !api) return;
      p.api = api;
      beat();
      p.timer = (win ?? window).setInterval(beat, HEARTBEAT_MS);
      doc?.addEventListener('visibilitychange', beat);
      win?.addEventListener('pagehide', bye);
    });
  };
  return {
    get active() { return playing; },
    open,
    start() {
      if (playing) return;
      open();
      playing = true;
      beat();
    },
    stop() {
      if (!playing) return;
      playing = false;
      beat();
    },
    close() {
      const p = cur;
      playing = false;
      if (!p) return;
      cur = null;
      if (p.timer) (win ?? window).clearInterval(p.timer);
      doc?.removeEventListener('visibilitychange', beat);
      win?.removeEventListener('pagehide', bye);
      send(p, true);
    },
  };
}

export interface Tracker { flush(): void; destroy(): void }

/** Follows the controller and reports each real match once: win/loss at the end, quit when the state is replaced
 * (new game) or the page closes. Demo boards (attract mode) are never tracked. */
export function createTracker(
  ctrl: Pick<Controller, 'state' | 'onEvents' | 'onChange'>,
  o: {
    isDemo: () => boolean; now?: () => number; presence?: Presence;
    /** Receives the record callback and the match ticket; the default sender is sendMatch. */
    send?: (r: MatchReport, onRecord?: RecordHandler, ticket?: Promise<string | null> | null) => unknown;
    /** Asks for the match ticket when a match starts; the default is matchTicket. */
    ticket?: () => Promise<string | null>;
    /** Top-ten answer for a win/loss of the match that is still the current one (never for quit). */
    onRecord?: RecordHandler;
  },
): Tracker {
  const now = o.now ?? (() => performance.now());
  const send = o.send ?? ((r: MatchReport, cb?: RecordHandler, t?: Promise<string | null> | null) => { void sendMatch(r, undefined, cb, t); });
  const askTicket = o.ticket ?? (() => matchTicket());
  let ticket: Promise<string | null> | null = null;
  const presence = o.presence ?? createPresence();
  // Counted on puddlehold.com from the menu on, not only during a match.
  presence.open();
  let cur: GameState | null = null;
  let eligible = false, done = false;
  let kills = 0, wave = 0, durMs = 0, last = now();

  function finish(result: MatchReport['result']): void {
    presence.stop();
    if (!cur || !eligible || done) return;
    done = true;
    if (wave < 1) return;
    // every mode is reported; the worker ranks Zaunwacht in its own list and gives variants no place (ZAU-28)
    const mine = cur;
    const kind = cur.zaun ? 'zaun' : isCustom(cur) ? 'custom' : null;
    const cb: RecordHandler | undefined = result === 'quit' || !o.onRecord ? undefined : (d) => { if (ctrl.state === mine) o.onRecord!(d); };
    send({
      mode: cur.mp ? 'multi' : 'single', dur: durMs / 1000, result, kills, wave, hero: cur.hero.kind, lives: cur.lives,
      ...(cur.daily ? { daily: cur.daily } : {}), ...(kind ? { var: kind } : {}),
    }, cb, ticket);
    ticket = null;
  }
  function adopt(s: GameState): void {
    cur = s; eligible = !o.isDemo(); done = false; kills = 0; wave = 0; durMs = 0; last = now();
    ticket = eligible ? askTicket() : null;
  }
  adopt(ctrl.state);
  const offEv = ctrl.onEvents((ev) => { if (eligible && !done) for (const e of ev) if (e.type === 'kill') kills++; });
  const offCh = ctrl.onChange(() => {
    const s = ctrl.state, t = now();
    if (s !== cur) { finish('quit'); adopt(s); prefetch(); return; }
    if (s.resume && eligible && !done && durMs === 0 && kills === 0) { durMs = s.resume.dur * 1000; kills = s.resume.kills; }
    const dt = Math.min(t - last, 1000); // a hidden tab must not inflate the duration
    last = t;
    if (!eligible || done) return;
    if (s.wave >= 1 && !s.over) { durMs += dt; presence.start(); }
    wave = Math.max(wave, s.wave);
    if (s.over) finish(s.over === 'win' ? 'win' : 'loss');
  });
  return { flush: () => finish('quit'), destroy: () => { offEv(); offCh(); } };
}
