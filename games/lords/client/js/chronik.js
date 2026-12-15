// Puddlehold Chronik: anonymous match totals shared by all Puddlehold games (contract v1).
// The match report sends no name and no identifier; a top-ten entry is named afterwards with
// submitScore. Only a rejoin keeps the match ticket in the tab for up to two minutes (main.js).
// Built from a prefix so the i18n gate does not mistake the storage keys for translation keys.
const NS = 'puddlehold.chronik';
const LEGACY_KEYS = [`${NS}.consent`, `${NS}.key`, `${NS}.name`];
const ORIGIN = 'https://puddlehold.com';
export const MIN_DUR = 60;

// Earlier builds kept an opt-in flag, device key and name; drop them.
export function clearLegacy(store = (() => { try { return globalThis.localStorage; } catch { return null; } })()) {
  for (const k of LEGACY_KEYS) { try { store?.removeItem(k); } catch { /* storage may be blocked */ } }
}

// Returns the request body, or null when the match must not be reported.
export function buildPayload(m) {
  const dur = Math.floor(Number(m.dur));
  if (!Number.isFinite(dur) || dur < MIN_DUR) return null;
  const extra = {};
  if (m.fac) extra.fac = String(m.fac);
  if (m.diff) extra.diff = String(m.diff);
  if (m.variant) extra.var = String(m.variant);
  return {
    v: 1, game: 'lords', mode: m.mode === 'multi' ? 'multi' : 'single', dur,
    result: m.result, kills: Math.max(0, Math.floor(Number(m.kills) || 0)),
    wave: Number.isFinite(m.wave) ? Math.max(0, Math.floor(m.wave)) : null, extra,
  };
}

let apiPromise = null;

// Resolves the API base from /chronik.json; null = disabled, wrong host or failure.
export function loadApi(loc = globalThis.location, fetchFn = globalThis.fetch) {
  if (!loc || loc.origin !== ORIGIN) return Promise.resolve(null);
  apiPromise ||= Promise.resolve()
    .then(() => fetchFn('/chronik.json'))
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => (typeof j?.api === 'string' && j.api.startsWith('https://') ? j.api.replace(/\/+$/, '') : null))
    .catch(() => null);
  return apiPromise;
}

export function resetApiCache() { apiPromise = null; }

const post = (fetchFn, url, body) => fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body), keepalive: true });

// Match ticket: asked for when a match starts and sent back with its report. The worker gives a
// high score place only to a report whose ticket is at least as old as the match. The ticket is a
// random number from the worker and lives in this module (and briefly in the rejoin ticket).
let ticket = null;

export function startMatch({ loc = globalThis.location, fetchFn = globalThis.fetch } = {}) {
  ticket = loadApi(loc, fetchFn)
    .then((api) => (api ? post(fetchFn, `${api}/v1/match/start`, { v: 1, game: GAME }) : null))
    .then((r) => (r && r.status === 200 ? r.json() : null))
    .then((j) => (typeof j?.mid === 'string' && /^[a-f0-9]{32}$/.test(j.mid) ? j.mid : null))
    .catch(() => null);
  return ticket;
}

// A rejoin after a dropped connection carries the ticket over (main.js keeps it with the rejoin
// ticket in the tab's sessionStorage for at most two minutes), so the final report still counts.
export async function pendingMatch() { return ticket ? await ticket : null; }
export function resumeMatch(mid) {
  ticket = Promise.resolve(typeof mid === 'string' && /^[a-f0-9]{32}$/.test(mid) ? mid : null);
  return ticket;
}

// Fire-and-forget: never throws, never awaited by the game. When the match makes the top ten
// the worker answers 200 { score, rank, token } and onRecord gets it; 204 means no entry.
export async function reportMatch(m, { loc = globalThis.location, fetchFn = globalThis.fetch, onRecord } = {}) {
  try {
    const body = buildPayload(m);
    if (!body) return false;
    const api = await loadApi(loc, fetchFn);
    if (!api) return false;
    const mid = ticket ? await ticket : null;
    ticket = null;
    if (mid) body.mid = mid;
    post(fetchFn, `${api}/v1/match`, body)
      .then((r) => (r.status === 200 && onRecord ? r.json() : null))
      .then((d) => { if (d && typeof d.token === 'string' && Number.isInteger(d.rank)) onRecord(d); })
      .catch(() => {});
    return true;
  } catch {
    return false;
  }
}

// Names a qualifying entry. Resolves { rank, top } or { error: 'nick' | 'expired' | 'network' }.
export async function submitScore(token, nick, { loc = globalThis.location, fetchFn = globalThis.fetch } = {}) {
  try {
    const api = await loadApi(loc, fetchFn);
    if (!api) return { error: 'network' };
    const r = await post(fetchFn, `${api}/v1/score`, { v: 1, token, nick });
    if (r.status === 200) {
      const d = await r.json();
      return Number.isInteger(d?.rank) ? d : { error: 'network' };
    }
    if (r.status === 422) return { error: 'nick' };
    if (r.status === 404) return { error: 'expired' };
    return { error: 'network' };
  } catch {
    return { error: 'network' };
  }
}

// Presence (live counter on puddlehold.com): from the moment the game opens, this tab sends a
// heartbeat about once a minute under a random id that exists only in this module, marked "menu"
// outside a match. The id is never stored and dies with the tab.
export const HEARTBEAT_MS = 60_000;
const GAME = 'lords';
let presence = null;

function randomSid(cryptoObj = globalThis.crypto) {
  const b = new Uint8Array(16);
  cryptoObj.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

// Starts beating in the menu state; call once when the game opens. Later calls do nothing.
export function initPresence({ loc = globalThis.location, fetchFn = globalThis.fetch, doc = globalThis.document, cryptoObj = globalThis.crypto, win = globalThis } = {}) {
  if (presence) return false;
  const p = { sid: randomSid(cryptoObj), api: null, timer: 0, playing: false, doc, win };
  presence = p;
  p.send = (off) => {
    if (!p.api) return;
    const state = off ? { off: true } : p.playing ? {} : { st: 'menu' };
    fetchFn(`${p.api}/v1/presence`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ v: 1, game: GAME, sid: p.sid, ...state }), keepalive: true }).catch(() => {});
  };
  // A hidden tab stops beating; it drops off the counter after the worker's grace period.
  p.beat = () => { if (!doc?.hidden) p.send(false); };
  p.bye = () => p.send(true);
  loadApi(loc, fetchFn).then((api) => {
    if (presence !== p || !api) return;
    p.api = api;
    p.beat();
    p.timer = win.setInterval(p.beat, HEARTBEAT_MS);
    doc?.addEventListener?.('visibilitychange', p.beat);
    win.addEventListener?.('pagehide', p.bye);
  }).catch(() => {});
  return true;
}

// A match starts: the tab counts as playing from now on (opens presence if needed).
export function startPresence(opts = {}) {
  initPresence(opts);
  if (presence.playing) return false;
  presence.playing = true;
  presence.beat();
  return true;
}

// The match is over: back to the menu state; the tab stays counted until it closes.
export function stopPresence() {
  const p = presence;
  if (!p || !p.playing) return false;
  p.playing = false;
  p.beat();
  return true;
}

// Ends presence at once and says goodbye (teardown and tests).
export function closePresence() {
  const p = presence;
  if (!p) return false;
  presence = null;
  if (p.timer) p.win.clearInterval(p.timer);
  p.doc?.removeEventListener?.('visibilitychange', p.beat);
  p.win.removeEventListener?.('pagehide', p.bye);
  p.bye();
  return true;
}
