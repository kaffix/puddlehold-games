// Puddlehold Chronik for Lande unter (revision 11.11.2026): the live counter on puddlehold.com
// ("x playing now") and anonymous totals in the chronicle, under the game id "raid" the worker
// already uses for rooms and chat. Same contract as the other games: a random session id kept
// only in memory, no name, nothing in browser storage. An RPG has no matches, so every trip from
// the camp into the world counts as one: it ends in the camp, on the title screen or when the
// tab closes. No high score list.

import { loadApi } from "./api";

export const GAME = "raid";
export const HEARTBEAT_MS = 60_000;
/** The worker ignores shorter matches and refuses longer ones. */
export const MIN_DUR = 60;
export const MAX_DUR = 10_800;

type Fetch = typeof fetch;
const post = (f: Fetch, url: string, body: unknown) =>
  f(url, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(body), keepalive: true });

export interface OutingReport {
  mode: "single" | "multi";
  /** Seconds the world actually ran (pauses and hidden tabs do not count). */
  dur: number;
  result: "win" | "loss" | "quit";
  kills: number;
}

export function buildPayload(r: OutingReport): Record<string, unknown> {
  return {
    v: 1, game: GAME, mode: r.mode, dur: Math.min(MAX_DUR, Math.round(r.dur)), result: r.result,
    kills: Math.max(0, Math.min(Math.round(r.kills), Math.round(r.dur) * 20)),
  };
}

export interface Presence {
  /** Counts the tab as "in the menu" from now on; later calls do nothing. */
  open(): void;
  /** In the world: counts as playing. */
  start(): void;
  /** Back in camp or title: in the menu again. */
  stop(): void;
}

interface Env { api?: () => Promise<string | null>; fetch?: Fetch; doc?: Document | null; win?: Window | null }

export function createPresence(e: Env = {}): Presence {
  const api = e.api ?? loadApi;
  const f: Fetch = e.fetch ?? ((...a) => fetch(...a));
  const doc = e.doc === undefined ? (typeof document === "undefined" ? null : document) : e.doc;
  const win = e.win === undefined ? (typeof window === "undefined" ? null : window) : e.win;
  const sid = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, "0")).join("");
  let base: string | null = null;
  let opened = false;
  let playing = false;
  const send = (off: boolean) => {
    if (!base) return;
    const state = off ? { off: true } : playing ? {} : { st: "menu" };
    post(f, `${base}/v1/presence`, { v: 1, game: GAME, sid, ...state }).catch(() => undefined);
  };
  // A hidden tab stops beating and drops off the counter after the worker's grace period.
  const beat = () => { if (!doc?.hidden) send(false); };
  return {
    open() {
      if (opened) return;
      opened = true;
      void api().then((a) => {
        if (!a) return;
        base = a;
        beat();
        win?.setInterval(beat, HEARTBEAT_MS);
        doc?.addEventListener("visibilitychange", beat);
        win?.addEventListener("pagehide", () => send(true));
      });
    },
    start() {
      this.open();
      if (playing) return;
      playing = true;
      beat();
    },
    stop() {
      if (!playing) return;
      playing = false;
      beat();
    },
  };
}

/** Sends one trip; fire and forget, never throws. Returns true when a request went out. */
export async function sendOuting(r: OutingReport, e: Env = {}): Promise<boolean> {
  try {
    if (r.dur < MIN_DUR) return false;
    const a = await (e.api ?? loadApi)();
    if (!a) return false;
    await post(e.fetch ?? ((...x) => fetch(...x)), `${a}/v1/match`, buildPayload(r)).catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

/**
 * Follows the app frame by frame: a trip starts when a world is entered and ends when there is
 * none any more (camp, title) or the page closes. A beaten boss makes it a win, else a fall makes
 * it a loss, else it is a quit.
 */
export class OutingTracker {
  private cur: { dur: number; kills0: number; boss: boolean; died: boolean; multi: boolean } | null = null;
  constructor(
    private presence: Presence,
    private send: (r: OutingReport) => unknown = (r) => void sendOuting(r),
  ) {
    presence.open();
  }

  /** inWorld: a world is loaded; running: it is not paused; kills: the hero's lifetime kills. */
  frame(dt: number, inWorld: boolean, running: boolean, kills: number, multi: boolean) {
    if (inWorld && !this.cur) {
      this.cur = { dur: 0, kills0: kills, boss: false, died: false, multi };
      this.presence.start();
    } else if (!inWorld && this.cur) {
      this.end(kills);
      return;
    }
    if (!this.cur) return;
    if (running) this.cur.dur += dt;
    if (multi) this.cur.multi = true;
  }

  bossBeaten() { if (this.cur) this.cur.boss = true; }
  heroFell() { if (this.cur) this.cur.died = true; }

  /** Ends the running trip (also on pagehide). */
  end(kills: number) {
    const c = this.cur;
    if (!c) return;
    this.cur = null;
    this.presence.stop();
    this.send({ mode: c.multi ? "multi" : "single", dur: c.dur, result: c.boss ? "win" : c.died ? "loss" : "quit", kills: kills - c.kills0 });
  }
}
