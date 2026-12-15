// Join link from the puddlehold.com landing page: /survivor/?room=CODE&join=1 opens that room right away.
// A room password never goes into the address (history, logs); the landing page leaves it in
// sessionStorage under JOIN_KEY for this tab, and it is read once and removed.
export const JOIN_KEY = 'puddlehold.join';
// The handoff is only honoured shortly after the click on the landing page.
export const JOIN_MAX_AGE_MS = 120_000;

const ROOM_RE = /^[a-z0-9-]{1,24}$/;

// Returns { room, pw } for an auto-join link, or null. Always clears the stored password.
export function readJoinLink(game, { search = globalThis.location?.search || '', storage = globalThis.sessionStorage, now = Date.now() } = {}) {
  let stored = null;
  try {
    const raw = storage?.getItem(JOIN_KEY);
    if (raw) { storage.removeItem(JOIN_KEY); stored = JSON.parse(raw); }
  } catch { stored = null; }
  const q = new URLSearchParams(search);
  const room = String(q.get('room') || '').toLowerCase().trim();
  if (q.get('join') !== '1' || !ROOM_RE.test(room)) return null;
  const fresh = stored && stored.game === game && stored.room === room && typeof stored.pw === 'string'
    && Number.isFinite(stored.t) && now - stored.t >= 0 && now - stored.t < JOIN_MAX_AGE_MS;
  return { room, pw: fresh ? stored.pw.slice(0, 24) : '' };
}

// The address without room/join, so a reload does not join again by itself.
export function cleanJoinUrl(href) {
  const u = new URL(href);
  u.searchParams.delete('room');
  u.searchParams.delete('join');
  return u.href;
}
