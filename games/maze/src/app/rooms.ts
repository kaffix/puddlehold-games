/* Open 1v1 rooms on the Puddlehold Chronik: while a host waits for a rival, its tab announces the room
 * (join code, display name, lock) so every Puddlehold lobby lists it. A random key that lives only in this
 * tab's memory lets the worker accept changes from this tab alone. No player names are sent. */
import { chronikApi } from './chronik';

export const BEAT_MS = 20_000;
const CHECK_MS = 2_000;
const MIN_GAP_MS = 4_000;

export interface RoomState { room: string; name?: string; lock: boolean; mode: string }
export interface AnnounceEnv {
  api?: Promise<string | null>;
  fetch?: typeof fetch;
  win?: Pick<Window, 'setInterval' | 'clearInterval' | 'addEventListener' | 'removeEventListener'>;
  now?: () => number;
}

/** Transport room of a join code: a room password is folded in, so a wrong password never meets the host. */
export function roomKey(code: string, pw?: string): string {
  if (!pw) return code;
  let h = 0x811c9dc5;
  for (const ch of pw) { h ^= ch.codePointAt(0)!; h = Math.imul(h, 0x01000193) >>> 0; }
  return `${code}-${h.toString(36)}`;
}

function randomKey(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

/** Starts announcing; getState() returns the room or null (null takes it off the list). Returns stop(). */
export function announceRoom(getState: () => RoomState | null, e: AnnounceEnv = {}): () => void {
  const doFetch = e.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const win = e.win ?? window;
  const now = e.now ?? Date.now;
  const key = randomKey();
  let api: string | null = null, timer = 0, stopped = false, last = '', lastAt = -Infinity, room: string | null = null;
  const post = (body: Record<string, unknown>): void => {
    void doFetch(`${api}/v1/room`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, keepalive: true, body: JSON.stringify({ v: 1, game: 'maze', key, ...body }) })
      .catch(() => undefined);
  };
  const bye = (): void => { if (api && room) post({ room, off: true }); room = null; last = ''; };
  const check = (): void => {
    if (!api) return;
    const s = getState();
    if (!s) { bye(); return; }
    const sig = JSON.stringify(s), t = now();
    if ((sig !== last && t - lastAt >= MIN_GAP_MS) || t - lastAt >= BEAT_MS) {
      if (room && room !== s.room) bye();
      last = sig; lastAt = t; room = s.room;
      post({ room: s.room, ...(s.name ? { name: s.name } : {}), mode: s.mode, n: 1, max: 2, lock: s.lock, run: false });
    }
  };
  void (e.api ?? chronikApi()).then((a) => {
    if (stopped || !a) return;
    api = a;
    check();
    timer = win.setInterval(check, CHECK_MS) as unknown as number;
    win.addEventListener('pagehide', bye);
  });
  return () => {
    if (stopped) return;
    stopped = true;
    if (timer) win.clearInterval(timer);
    win.removeEventListener('pagehide', bye);
    bye();
  };
}
