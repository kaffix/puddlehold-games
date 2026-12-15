// Open co-op rooms, listed through the Puddlehold Chronik worker (/v1/room, /v1/rooms) like the
// other Puddlehold games. The PeerJS broker cannot list peers, so the hosting tab announces its
// room. Sent: room code, head count, seats, whether a mission runs, whether it has a password, its
// mode (see ROOM_MODE), a public room name and a random key
// that lives only in this tab. No player data. Off the puddlehold.com origin it does nothing.

import { loadApi } from "./api";

const GAME = "raid";
/** Mode id of a co-op room in the shared Puddlehold lobby (GAMES.raid in lobby.js). */
export const ROOM_MODE = "coop";
const BEAT_MS = 20_000;
const CHANGE_MS = 3_000;
const ROOM_NAME_RE = /^[A-Za-z0-9À-ÖØ-öø-ÿ][A-Za-z0-9À-ÖØ-öø-ÿ '!?.,&-]{1,23}$/;

export interface OpenRoom {
  room: string;
  n: number;
  max: number;
  run: boolean;
  lock: boolean;
  name?: string;
}

const ROOM_WORDS = { de: ["Sturm", "Vorhut", "Rotte", "Bande", "Schar"], en: ["Storm", "Vanguard", "Band", "Crew", "Host"] };

/** A random public room name ("Vorhut 42"). Never the hero's name: the list is public. */
export function randomRoomName(lang: "de" | "en"): string {
  const words = ROOM_WORDS[lang];
  return `${words[Math.floor(Math.random() * words.length)]} ${10 + Math.floor(Math.random() * 90)}`;
}

export function cleanRoomName(v: unknown): string | null {
  const s = String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 24).trim();
  return ROOM_NAME_RE.test(s) ? s : null;
}

export async function fetchRooms(): Promise<OpenRoom[] | null> {
  try {
    const a = await loadApi();
    if (!a) return null;
    const r = await fetch(`${a}/v1/rooms?game=${GAME}`);
    if (!r.ok) return null;
    const d = await r.json();
    if (!Array.isArray(d?.rooms)) return null;
    return (d.rooms as Record<string, unknown>[])
      .filter((x) => x && typeof x.room === "string" && /^[a-z0-9-]{1,24}$/.test(x.room) && Number.isInteger(x.n) && Number.isInteger(x.max))
      .map((x) => {
        const name = cleanRoomName(x.name);
        return { room: x.room as string, n: x.n as number, max: x.max as number, run: x.run === true, lock: x.lock === true, ...(name ? { name } : {}) };
      });
  } catch {
    return null;
  }
}

export class RoomAnnouncer {
  private key: string;
  private last = -Infinity;
  private sent = "";
  private closed = false;
  private base: string | null = null;

  constructor(readonly room: string, private name: string | null, readonly max: number, readonly lock = false) {
    const b = new Uint8Array(16);
    crypto.getRandomValues(b);
    this.key = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
    void loadApi().then((a) => (this.base = a));
  }

  private post(body: Record<string, unknown>) {
    if (!this.base) return;
    fetch(`${this.base}/v1/room`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ v: 1, game: GAME, room: this.room, key: this.key, ...body }),
      keepalive: true,
    })
      .then((r) => {
        // A refused name (word filter): list the room without one.
        if (r.status === 422 && this.name) {
          this.name = null;
          this.sent = "";
          this.last = -Infinity;
        }
      })
      .catch(() => {});
  }

  /** Called often; sends at most one beat per BEAT_MS, or soon after a change. */
  tick(now: number, n: number, run: boolean) {
    if (this.closed || !this.base) return;
    const state = `${n}|${run}`;
    if (now - this.last < (state === this.sent ? BEAT_MS : CHANGE_MS)) return;
    this.last = now;
    this.sent = state;
    this.post({ n: Math.max(1, Math.min(this.max, n)), max: this.max, lock: this.lock, run, mode: ROOM_MODE, ...(this.name ? { name: this.name } : {}) });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    if (this.sent) this.post({ off: true });
  }
}
