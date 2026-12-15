// Open rooms list (Puddlehold Chronik worker, /v1/room and /v1/rooms). The public PeerJS broker
// cannot list peers, so the hosting tab announces its room there. Sent: room code, head count,
// whether the match runs, the public game name, the lobby mode, and a random key that lives only in this tab so
// nobody else can change the entry. No player names, no password (only `lock`). Entries vanish on
// leave, or after ~90 s without a beat.
import { loadApi } from './chronik.js';
import { cleanRoomName } from './lobbynames.js';

const GAME = 'dotp';
export const ROOM_BEAT_MS = 20_000;
// A change (join, leave, start) is sent early, but not faster than this (worker allows 20/min per IP).
export const ROOM_CHANGE_MS = 3_000;

const post = (fetchFn, url, body) => fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body), keepalive: true });

function randomKey(cryptoObj = globalThis.crypto) {
  const b = new Uint8Array(16);
  cryptoObj.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

// A rename after a 422 is tried a few times at most, so a worker that rejects everything cannot loop.
const MAX_RENAMES = 3;
// Lobby mode id as the worker accepts it (GAMES in ledestru.github.io/lobby/lobby.js).
const MODE_RE = /^[a-z0-9]{1,12}$/;

// Resolves the clean list [{ room, n, max, run, lock, name? }], or null when the list is unavailable.
export async function fetchRooms({ loc = globalThis.location, fetchFn = globalThis.fetch } = {}) {
  try {
    const api = await loadApi(loc, fetchFn);
    if (!api) return null;
    const r = await fetchFn(`${api}/v1/rooms?game=${GAME}`);
    if (!r.ok) return null;
    const d = await r.json();
    if (!Array.isArray(d?.rooms)) return null;
    return d.rooms
      .filter((x) => x && typeof x.room === 'string' && /^[a-z0-9-]{1,24}$/.test(x.room) && Number.isInteger(x.n) && Number.isInteger(x.max))
      .map((x) => {
        const row = { room: x.room, n: x.n, max: x.max, run: x.run === true, lock: x.lock === true };
        // The name is free text from other players: validated again here, shown as text only.
        const name = typeof x.name === 'string' ? cleanRoomName(x.name) : null;
        return name ? { ...row, name } : row;
      });
  } catch {
    return null;
  }
}

// The host calls tick() often (from its game loop, which keeps running in a hidden tab);
// it sends at most one beat per ROOM_BEAT_MS, or right away when the state changed.
// key: the entry's key from a previous host of this room, so a new host can keep the entry.
// mode: the room's lobby mode id, shown in every room list.
// name: public game name. When the worker refuses it (422), randomName() supplies a new one,
// the entry is announced again at once and onRename(newName) tells the game.
export function createRoomAnnouncer(room, { loc = globalThis.location, fetchFn = globalThis.fetch, cryptoObj = globalThis.crypto, max = 8, mode = '', key: oldKey, name: initialName, randomName, onRename } = {}) {
  const key = typeof oldKey === 'string' && /^[a-f0-9]{32}$/.test(oldKey) ? oldKey : randomKey(cryptoObj);
  let api = null;
  let closed = false;
  let last = -Infinity;
  let sent = '';
  loadApi(loc, fetchFn).then((a) => { api = a; }).catch(() => {});
  let name = cleanRoomName(initialName);
  let renames = 0;
  const send = (body) => post(fetchFn, `${api}/v1/room`, { v: 1, game: GAME, room, key, ...body })
    .then((r) => {
      if (r?.status !== 422 || closed || body.off || !randomName || renames >= MAX_RENAMES) return;
      renames++;
      name = randomName();
      sent = '';
      last = -Infinity;
      onRename?.(name);
    })
    .catch(() => {});
  return {
    key,
    get name() { return name; },
    tick(nowMs, { n, run, lock = false, open = true }) {
      if (closed || !api) return false;
      if (!open) { this.close(); return true; }
      const state = `${n}|${run}|${lock}`;
      const gap = nowMs - last;
      if (gap < (state === sent ? ROOM_BEAT_MS : ROOM_CHANGE_MS)) return false;
      last = nowMs;
      sent = state;
      send({ n: Math.max(1, Math.min(max, n)), max, lock: !!lock, run: !!run, ...(name ? { name } : {}), ...(MODE_RE.test(mode) ? { mode } : {}) });
      return true;
    },
    close() {
      if (closed) return false;
      closed = true;
      if (api && sent) send({ off: true });
      return true;
    },
  };
}
