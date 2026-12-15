// Puddlehold Chronik: anonymous match totals shared by all Puddlehold games (contract v1, as in
// Siege). Survivor reports totals and presence. A night that beats the high score list is
// named with the player name typed in before the night; the match report itself carries no name.
const ORIGIN = 'https://puddlehold.com';
export const MIN_DUR = 60;
const GAME = 'survivor';

// Returns the request body, or null when the match must not be reported.
export function buildPayload(m) {
  const dur = Math.floor(Number(m.dur));
  if (!Number.isFinite(dur) || dur < MIN_DUR) return null;
  const extra = {};
  if (m.hero) extra.hero = String(m.hero);
  if (m.daily) extra.daily = String(m.daily);
  // fight seconds per boss in arrival order (0 = not beaten), for the tempo bonus
  if (Array.isArray(m.bossT) && m.bossT.some((v) => v > 0)) extra.bt = m.bossT.slice(0, 4).map((v) => Math.max(0, Math.min(3600, Math.floor(Number(v) || 0))));
  return {
    v: 1, game: GAME, mode: m.mode === 'multi' ? 'multi' : 'single', dur,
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
// random number from the worker and lives only in this module.
let ticket = null;

export function startMatch({ loc = globalThis.location, fetchFn = globalThis.fetch } = {}) {
  ticket = loadApi(loc, fetchFn)
    .then((api) => (api ? post(fetchFn, `${api}/v1/match/start`, { v: 1, game: GAME }) : null))
    .then((r) => (r && r.status === 200 ? r.json() : null))
    .then((j) => (typeof j?.mid === 'string' && /^[a-f0-9]{32}$/.test(j.mid) ? j.mid : null))
    .catch(() => null);
  return ticket;
}

// Pause before the single second attempt of a report that did not get through.
export const RETRY_MS = 4000;
const accepted = (r) => r.ok === true || (r.status >= 200 && r.status < 300);
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

// Fire-and-forget: never throws, never awaited by the game. When the night beats the high
// score list the worker answers { score, rank, token } and onRecord gets it. A report that fails
// is sent once more after retryMs; when that fails too, onFail is called (once), so the end
// screen can say the result is missing. On other hosts than puddlehold.com nothing happens.
export async function reportMatch(m, { loc = globalThis.location, fetchFn = globalThis.fetch, onRecord, onFail, retryMs = RETRY_MS, wait = sleep, nick = null, sw = globalThis.navigator?.serviceWorker } = {}) {
  try {
    const body = buildPayload(m);
    if (!body || loc?.origin !== ORIGIN) return false;
    // Offline play (20.11.2026): the site's service worker keeps a report that cannot be sent and
    // sends it with the next connection, when nobody is there to name a record. It takes the
    // player name along for that case and strips it from every report it sends live, so the name
    // goes only to the worker of this site. Without that worker the report carries no name.
    if (nick && sw?.controller) body.nick = String(nick);
    const mid = ticket ? await ticket : null;
    ticket = null;
    if (mid) body.mid = mid;
    // One try; false = it did not get through. The Chronik address is looked up again on the
    // second try because a failed lookup is remembered for the whole session.
    const attempt = async (again) => {
      try {
        if (again) resetApiCache();
        const api = await loadApi(loc, fetchFn);
        if (!api) return false;
        const r = await post(fetchFn, `${api}/v1/match`, body);
        if (!accepted(r)) return false;
        if (r.status === 200 && onRecord) {
          const d = await r.json().catch(() => null);
          if (d && typeof d.token === 'string' && Number.isInteger(d.rank)) onRecord(d);
        }
        return true;
      } catch {
        return false;
      }
    };
    (async () => {
      if (await attempt(false)) return;
      await wait(retryMs);
      if (!(await attempt(true))) onFail?.();
    })().catch(() => {});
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
    if (r.status === 200) return r.json();
    if (r.status === 422) return { error: 'nick' };
    if (r.status === 404) return { error: 'expired' };
    return { error: 'network' };
  } catch {
    return { error: 'network' };
  }
}

// The daily challenge's top list ([{ nick, score }]), or null when the Chronik is out of reach.
export async function dailyTop(day, { loc = globalThis.location, fetchFn = globalThis.fetch } = {}) {
  try {
    const api = await loadApi(loc, fetchFn);
    if (!api) return null;
    const r = await fetchFn(`${api}/v1/scores?game=${GAME}&day=${encodeURIComponent(day)}`);
    if (!r.ok) return null;
    const j = await r.json();
    return Array.isArray(j?.top) ? j.top : null;
  } catch {
    return null;
  }
}

// Presence (live counter on puddlehold.com): from the moment the game opens, this tab sends a
// heartbeat about once a minute under a random id that exists only in this module, marked "menu"
// outside a match. The id is never stored and dies with the tab.
export const HEARTBEAT_MS = 60_000;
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
