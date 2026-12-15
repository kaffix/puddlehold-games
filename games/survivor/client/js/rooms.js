// Open rooms on the Puddlehold Chronik: the hosting tab announces its room (code, head count,
// running) so the menu and puddlehold.com can list it. A random key that lives only in this
// tab's memory lets the worker accept changes from this tab alone. No names are sent.
import { loadApi } from './chronik.js';
import { cleanRoomName } from './lobbynames.js';

const GAME = 'survivor';
export const BEAT_MS = 20_000;
const CHECK_MS = 2_000;
const MIN_GAP_MS = 4_000;
const MAX_REFUSALS = 5;

function randomKey(cryptoObj = globalThis.crypto) {
  const b = new Uint8Array(16);
  cryptoObj.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

// Starts announcing; getState() returns { room, name?, n, max, lock, run, mode? } or null (null takes the
// room off the list, e.g. once the game is over). onRefused() runs when the worker refuses the
// entry (422: the game name failed its word filter), so the host can pick another name. Returns stop().
export function announceRoom(getState, { loc = globalThis.location, fetchFn = globalThis.fetch, win = globalThis, cryptoObj = globalThis.crypto, now = () => Date.now(), onRefused = () => {} } = {}) {
  const key = randomKey(cryptoObj);
  let api = null, timer = 0, stopped = false, last = '', lastAt = -Infinity, room = null, refusals = 0;
  const post = (body) => fetchFn(`${api}/v1/room`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ v: 1, game: GAME, key, ...body }), keepalive: true })
    .then((r) => {
      // Only a refused name can be fixed by renaming; give up after a few tries instead of looping.
      if (r?.status !== 422 || body.off || !body.name || refusals >= MAX_REFUSALS) return;
      refusals++;
      last = ''; lastAt = -Infinity;
      onRefused();
    })
    .catch(() => {});
  const bye = () => { if (api && room) post({ room, off: true }); room = null; last = ''; };
  const check = () => {
    if (!api) return;
    const s = getState();
    if (!s) { bye(); return; }
    const sig = JSON.stringify(s), t = now();
    if ((sig !== last && t - lastAt >= MIN_GAP_MS) || t - lastAt >= BEAT_MS) {
      last = sig; lastAt = t; room = s.room;
      const name = s.name ? cleanRoomName(s.name) : null;
      post({ room: s.room, ...(name ? { name } : {}), ...(s.mode ? { mode: s.mode } : {}), n: s.n, max: s.max, lock: !!s.lock, run: !!s.run });
    }
  };
  loadApi(loc, fetchFn).then((a) => {
    if (stopped || !a) return;
    api = a;
    check();
    timer = win.setInterval(check, CHECK_MS);
    win.addEventListener?.('pagehide', bye);
  }).catch(() => {});
  return () => {
    if (stopped) return;
    stopped = true;
    if (timer) win.clearInterval(timer);
    win.removeEventListener?.('pagehide', bye);
    bye();
  };
}

// Resolves the open rooms, or null when the list is not available (other host, offline).
export async function fetchRooms({ loc = globalThis.location, fetchFn = globalThis.fetch } = {}) {
  try {
    const api = await loadApi(loc, fetchFn);
    if (!api) return null;
    const r = await fetchFn(`${api}/v1/rooms?game=${GAME}`);
    if (!r.ok) return null;
    const j = await r.json();
    if (!Array.isArray(j?.rooms)) return null;
    return j.rooms.filter((x) => x && typeof x.room === 'string' && /^[a-z0-9-]{1,24}$/.test(x.room))
      .map((x) => ({ room: x.room, name: (typeof x.name === 'string' && cleanRoomName(x.name) === x.name) ? x.name : '', n: x.n, max: x.max, lock: x.lock === true, run: x.run === true }));
  } catch {
    return null;
  }
}
