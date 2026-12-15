// Open games on the Puddlehold Chronik: the hosting tab announces its game (hidden room id, game
// name, head count, password yes/no, running yes/no) so the menu and puddlehold.com can list it.
// A random key that lives only in this tab's memory lets the worker accept changes from this tab
// alone. The password itself never leaves the host.
import { loadApi } from './chronik.js';

const GAME = 'lords';
export const BEAT_MS = 20_000;
const CHECK_MS = 2_000;
const MIN_GAP_MS = 4_000;
const ROOM_RE = /^[a-z0-9-]{1,24}$/;

function randomKey(cryptoObj = globalThis.crypto) {
  const b = new Uint8Array(16);
  cryptoObj.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

// Starts announcing; getState() returns { room, name, n, max, lock, run, mode? } or null (null takes the
// room off the list, e.g. once the battle is over). The worker answers 422 to a name it does not
// allow; onNameRejected() then picks another name (getState() must return it) and the room is
// announced again at once. Returns stop().
export function announceRoom(getState, { onNameRejected, loc = globalThis.location, fetchFn = globalThis.fetch, win = globalThis, cryptoObj = globalThis.crypto, now = () => Date.now() } = {}) {
  const key = randomKey(cryptoObj);
  let api = null, timer = 0, stopped = false, last = '', lastAt = -Infinity, room = null, retries = 0;
  const post = (body) => fetchFn(`${api}/v1/room`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ v: 1, game: GAME, key, ...body }), keepalive: true });
  const bye = () => { if (api && room) post({ room, off: true }).catch(() => {}); room = null; last = ''; };
  const check = () => {
    if (!api || stopped) return;
    const s = getState();
    if (!s) { bye(); return; }
    const sig = JSON.stringify(s), t = now();
    if ((sig !== last && t - lastAt >= MIN_GAP_MS) || t - lastAt >= BEAT_MS) {
      last = sig; lastAt = t; room = s.room;
      const body = { room: s.room, n: s.n, max: s.max, lock: !!s.lock, run: !!s.run };
      if (s.name) body.name = String(s.name);
      if (s.mode) body.mode = String(s.mode);
      post(body).then((r) => {
        if (r?.status !== 422 || stopped || !onNameRejected || retries >= 5) return;
        retries++;
        onNameRejected();
        last = ''; lastAt = -Infinity;
        check();
      }).catch(() => {});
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

// Resolves the open games, or null when the list is not available (other host, offline).
export async function fetchRooms({ loc = globalThis.location, fetchFn = globalThis.fetch } = {}) {
  try {
    const api = await loadApi(loc, fetchFn);
    if (!api) return null;
    const r = await fetchFn(`${api}/v1/rooms?game=${GAME}`);
    if (!r.ok) return null;
    const j = await r.json();
    return Array.isArray(j?.rooms) ? j.rooms.filter((x) => x && typeof x.room === 'string' && ROOM_RE.test(x.room)) : null;
  } catch {
    return null;
  }
}
