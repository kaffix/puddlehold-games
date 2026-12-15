// Join link from the puddlehold.com landing page or an invite: /lords/?room=ID&join=1 joins that
// game right away. A password never goes into the address (history, logs); the landing page
// leaves it in sessionStorage under JOIN_KEY for this tab, and it is read once and removed.
export const JOIN_KEY = 'puddlehold.join';
// The handoff is only honoured shortly after the click on the landing page.
export const JOIN_MAX_AGE_MS = 120_000;

const ROOM_RE = /^[a-z0-9-]{1,24}$/;

// Returns { room, pw } for a join link, or null. Always clears the stored password.
// Older invites without join=1 (?room=CODE) still join.
export function readJoinLink(game, { search = globalThis.location?.search || '', storage = globalThis.sessionStorage, now = Date.now() } = {}) {
  let stored = null;
  try {
    const raw = storage?.getItem(JOIN_KEY);
    if (raw) { storage.removeItem(JOIN_KEY); stored = JSON.parse(raw); }
  } catch { stored = null; }
  const q = new URLSearchParams(search);
  const room = String(q.get('room') || '').toLowerCase().trim();
  if (!ROOM_RE.test(room)) return null;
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

// Invite link for a game: the current page with ?room=ID&join=1.
export function inviteUrl(room, loc = globalThis.location) {
  const u = new URL(loc.origin + loc.pathname);
  u.searchParams.set('room', room);
  u.searchParams.set('join', '1');
  return u.href;
}
