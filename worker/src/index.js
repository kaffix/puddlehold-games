// Puddlehold Chronik: anonymous end-of-match totals for the Puddlehold games, shown as an easter egg on puddlehold.com.
// Stores no identifiers and no IP addresses; the high score list holds only a chosen nickname.
// Raid's optional player accounts (name, hashed password, cloud saves) live in accounts.js.

import { frankfurtWeather } from './weather.js';
import { isOffensive } from './words.js';
import { createAccounts, purgeAccounts } from './accounts.js';

// raid = Lande unter (11.11.2026 revision): live counter and chronicle totals, no high score list.
export const GAMES = ['siege', 'maze', 'lords', 'survivor', 'dotp', 'gaul', 'raid'];
const MODES = ['single', 'multi'];
const RESULTS = ['win', 'loss', 'quit'];
const RETENTION_S = 730 * 86400;
const IP_LIMIT_PER_HOUR = 60;
const MAX_BODY = 2048;
// ledestru.github.io is gone: it only forwards to puddlehold.com or serves stale copies of old repos.
const ALLOWED_ORIGINS = ['https://puddlehold.com', 'https://www.puddlehold.com'];
const ID_RE = /^[a-z0-9_-]{1,24}$/;
// High score list: entries per game shown, rows kept, and how long a qualifying match may wait for its nickname.
export const TOP_N = 10;
const KEEP_N = 100;
const PENDING_S = 900;
const SCORED_GAMES = ['siege', 'survivor', 'maze', 'lords', 'dotp', 'gaul'];
// Zaunwacht's 15-wave mode ranks apart from the classic maze (E-03, 11.11.2026). A game marks a
// variant in extra.var; one it does not rank here (e.g. 'custom') counts in the chronicle only.
const RANKED_VARS = { maze: ['zaun'] };
const VAR_LISTS = { 'maze:zaun': 'maze-zaun' };
const LISTS = [...SCORED_GAMES, ...Object.values(VAR_LISTS)];
const DIFF_MULT = { easy: 0.5, normal: 1, hard: 1.5 };
// Nickname: 3-10 Latin letters, digits, space, _ or -, no edge spaces. Only the nickname is stored.
// Latin only, so look-alikes from other scripts cannot smuggle a blocked word past the filter.
const NICK_RE = /^[A-Za-z0-9À-ÖØ-öø-ÿ_-][A-Za-z0-9À-ÖØ-öø-ÿ _-]{1,8}[A-Za-z0-9À-ÖØ-öø-ÿ_-]$/;
// Stand-ins for nicknames that fail the word filter: stable per row, so a name does not flicker.
const STAND_INS = ['Ritter', 'Recke', 'Knappe', 'Barde', 'Pirat', 'Magier', 'Drache', 'Wanderer', 'Krieger', 'Pilger', 'Gaukler', 'Schmied'];
// The totals query scans the whole table, so repeated GETs could use up the free D1 read quota.
const CHRONICLE_TTL_MS = 60_000;
// Ceiling for stored matches per UTC day across all isolates: a script that fakes the Origin
// cannot flood the table. Far above real traffic; the day count is re-read every few minutes.
export const DAILY_CAP = 3000;
const DAY_RECHECK_S = 300;
// Presence (town sign on puddlehold.com): a tab in a running match sends a heartbeat under a
// random id that lives only in that tab's memory. Ids seen within PRESENCE_TTL_S count as playing.
export const PRESENCE_TTL_S = 150;
const PRESENCE_PRUNE_S = 600;
// Survivor's daily challenge (01.11.2026): same seed, hero and handicap for everyone on a UTC day,
// ranked in a list of its own under the scores key `survivor@YYYYMMDD`.
// The maze has had a daily maze since 06.11.2026; its list works the same way (ZAU-29).
// Gaul-Klau's daily raid (Tagesraubzug) since 15.11.2026.
const DAILY_GAMES = ['survivor', 'maze', 'gaul'];
const DAILY_KEEP_S = 3 * 86400;
export const utcDay = (s) => new Date(s * 1000).toISOString().slice(0, 10).replace(/-/g, '');
// A run may start before midnight and end after it, so the day it began also counts.
export const dailyOk = (day, now, dur = 0) => day === utcDay(now) || day === utcDay(now - dur - 120);
// The list a run counts for: a daily run the list of the UTC day its match ticket was issued on,
// a ranked variant its own list, everything else the game's list.
const listKey = (r, started) => {
  if (r.daily && DAILY_GAMES.includes(r.game) && r.daily === utcDay(started)) return `${r.game}@${r.daily}`;
  return VAR_LISTS[`${r.game}:${r.var}`] || r.game;
};
// Match tickets (06.11.2026): a game asks for a ticket when a match starts and sends it back with
// the report. The worker keeps only a random id, the game and the start time. A report earns a
// high score place only with a ticket at least as old as the match it reports, so a script can no
// longer post a 20-minute win in a second. One ticket, one report. No IP and nothing in the browser.
export const TICKET_SLACK_S = 30;
export const TICKET_TTL_S = 4 * 3600;
const TICKET_IP_LIMIT_PER_HOUR = 120;
const ticketHits = new Map();
const MID_RE = /^[a-f0-9]{32}$/;
// Offline play (20.11.2026): a game saved for offline use keeps a few spare tickets on the device,
// handed out by its service worker when a match starts without a connection. They live longer than
// a ticket, since the report only arrives once the device is online again (`ago` = seconds since
// the match ended, measured on the device). A late report gets its place right away under the
// name it carries, because nobody is there to type one.
export const SPARE_TTL_S = 14 * 86400;
export const LATE_MAX_S = SPARE_TTL_S;
// Replayed requests carry a random `once` id; a second copy of the same request is dropped.
const ONCE_KEEP_S = 15 * 86400;
const ONCE_RE = /^[a-f0-9]{32}$/;
const PRESENCE_PRUNE_EVERY_S = 300;
export const PRESENCE_CAP = 1000;
const PRESENCE_IP_LIMIT_PER_HOUR = 300;
const PRESENCE_TTL_MS = 30_000;
const SID_RE = /^[a-f0-9]{32}$/;
// The landing page itself beats under this name, so the site can show visitors besides players.
export const HOME = 'home';
// A game tab outside a running match (menu, lobby) beats with st: 'menu'; stored as "<game>:menu".
const MENU = ':menu';
// Open rooms: a hosting tab beats every ~20 s (less often when hidden); silent rooms drop off after ROOM_TTL_S.
export const ROOM_GAMES = ['survivor', 'dotp', 'siege', 'lords', 'raid', 'maze', 'gaul'];
export const ROOM_TTL_S = 90;
export const ROOM_CAP = 300;
const ROOM_LIST_MAX = 50;
const ROOM_LIST_TTL_MS = 5_000;
const ROOM_IP_LIMIT_PER_HOUR = 400;
const ROOM_RE = /^[a-z0-9-]{1,24}$/;
const KEY_RE = /^[a-f0-9]{32}$/;
// Game mode of a room (unified lobby, 04.11.2026): a short id the game defines, e.g. 'coop' or 'dailyg'.
const MODE_RE = /^[a-z0-9]{1,12}$/;
// Lobby chat (04.11.2026): one channel per game, 'home' for puddlehold.com and 'all' (the Taverne)
// read by every lobby. Lines keep only the chosen player name and the text, never an IP or key;
// they go after CHAT_KEEP_S and only the newest CHAT_KEEP_N per channel stay.
export const CHAT_CHANNELS = ['all', 'home', 'survivor', 'dotp', 'siege', 'lords', 'raid', 'maze'];
export const CHAT_KEEP_S = 86400;
const CHAT_KEEP_N = 200;
export const CHAT_LIST_N = 40;
const CHAT_LIST_TTL_MS = 2_000;
export const CHAT_MAX_LEN = 120;
export const CHAT_DAY_CAP = 5000;
const CHAT_IP_LIMIT_PER_HOUR = 240;
const CHAT_GAP_S = 2;
const CHAT_NAME_RE = /^[A-Za-z0-9À-ÖØ-öø-ÿ_-][A-Za-z0-9À-ÖØ-öø-ÿ _-]{0,10}[A-Za-z0-9À-ÖØ-öø-ÿ_-]$/;
// Display name of a room (lobby list in the games and on puddlehold.com). Latin only, like
// nicknames, so look-alikes from other scripts cannot smuggle a blocked word past the filter.
const ROOM_NAME_RE = /^[A-Za-z0-9À-ÖØ-öø-ÿ][A-Za-z0-9À-ÖØ-öø-ÿ '!?.,&-]{1,23}$/;

// Play counter (19.11.2026: most played games first on puddlehold.com). A game tab sends
// { v: 1, game } once, after 30 s in the foreground; the worker adds 1 to that game's count for
// the UTC day. No id, no IP, nothing per player or device is stored, only day, game and count.
// Ids are the address folders on puddlehold.com (/hops/ = 'hops', /moba/ = 'moba').
export const PLAY_GAMES = ['gaul', 'zaun', 'brunnen', 'kegeln', 'hof', 'stau', 'sort', 'heu', 'landeunter', 'stall', 'village', 'rumpel', 'angeln', 'haufen', 'gulp', 'stack', 'hops', 'moba', 'survivor', 'lords', 'siege'];
export const PLAY_WINDOW_DAYS = 30;
const PLAY_KEEP_DAYS = 400;
// Per game and UTC day: a script that fakes the Origin can push a game up only so far.
export const PLAY_DAY_CAP = 3000;
const PLAY_IP_LIMIT_PER_HOUR = 60;
const PLAY_LATE_S = 7 * 86400;
const PLAYS_TTL_MS = 300_000;
const playHits = new Map();

const int = (v) => (Number.isInteger(v) ? v : null);
const id = (v) => (typeof v === 'string' && ID_RE.test(v) ? v : null);
// Whole number within [lo, hi], else null: dropped, never a reason to refuse the report.
const range = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);

// Returns a clean record or null when the report is implausible. Names and keys are ignored.
export function validate(b) {
  if (!b || typeof b !== 'object' || b.v !== 1) return null;
  if (!GAMES.includes(b.game) || !MODES.includes(b.mode) || !RESULTS.includes(b.result)) return null;
  const dur = int(b.dur), kills = int(b.kills);
  if (dur === null || dur < 60 || dur > 10800) return null;
  if (kills === null || kills < 0 || kills > 200000 || kills > dur * 20) return null;
  let wave = null;
  if (b.wave !== undefined && b.wave !== null) {
    wave = int(b.wave);
    if (wave === null || wave < 0 || wave > (b.game === 'maze' ? 30 : 999)) return null;
  }
  const extra = b.extra && typeof b.extra === 'object' ? b.extra : {};
  return { game: b.game, mode: b.mode, result: b.result, dur, kills, wave, hero: id(extra.hero), fac: id(extra.fac), diff: id(extra.diff),
    daily: typeof extra.daily === 'string' && /^\d{8}$/.test(extra.daily) ? extra.daily : null, bt: bossTimes(extra.bt),
    var: id(extra.var), lives: range(extra.lives, 0, 40), ab: range(extra.ab, 100, 180), w0: range(extra.w0, 0, 999) };
}

// Survivor: fight seconds per boss in arrival order (0 = not beaten); anything else is dropped.
function bossTimes(v) {
  if (!Array.isArray(v) || v.length > 4 || !v.every((x) => Number.isInteger(x) && x >= 0 && x <= 3600)) return null;
  return v;
}

// Survivor's tempo bonus, the same numbers as the game's shared/data.js (SCORE, BOSS_TEMPO):
// up to 3000 per boss, falling to 0 at that many seconds of fight. Bosses arrive at these seconds.
const SURVIVOR_BOSS_AT = [300, 600, 900, 1200];
const SURVIVOR_TEMPO_ZERO = [120, 180, 240, 360];
function survivorTempo(r) {
  const bt = r.bt;
  if (!bt) return 0;
  // the beaten bosses must match the count, and each fight must fit in the night
  if (bt.filter((x) => x > 0).length !== (r.wave || 0)) return 0;
  if (bt.some((x, i) => x > 0 && SURVIVOR_BOSS_AT[i] + x > r.dur + 1)) return 0;
  return bt.reduce((n, x, i) => n + (x > 0 ? Math.round(3000 * Math.max(0, 1 - x / SURVIVOR_TEMPO_ZERO[i])) : 0), 0);
}

// Score from the validated match data only, so a client cannot send a score of its own.
// A match outside the game's own limits still counts in the chronicle, but gets no place.
// daily: the run counts for a daily list, where the game's variant marks do not matter.
// Formulas as of 11.11.2026 (E-12): own play counts, and in Siege, the maze and Lords a win beats any
// defeat on the same level; old entries stay on the lists.
export function scoreOf(r, daily = false) {
  if (!SCORED_GAMES.includes(r.game) || r.result === 'quit') return null;
  if (r.var && !daily && !(RANKED_VARS[r.game] || []).includes(r.var)) return null;
  // own keys only: 'constructor' or '__proto__' pass ID_RE and would turn the score into NaN
  const win = r.result === 'win', mult = Object.hasOwn(DIFF_MULT, r.diff) ? DIFF_MULT[r.diff] : 1;
  // Siege: a wave every 30 s after a 20 s start; even a full lobby farming for an hour stays under
  // 8 kills/s. Waves stop once the barracks fall, so waves count up to 60 and kills up to 2000:
  // sitting out the night never beats beating Sir Trotzdem. The sins (Ablass x1.00-1.80) multiply.
  // w0 is the wave a late joiner came in at: dur and waves count from there, the pace bonus is
  // only for those who played the whole night. The win bonus needs 30 own kills, so standing idle
  // in a room that wins earns nothing. No wave floor: the waves stop once the barracks fall.
  if (r.game === 'siege') {
    const wave = r.wave || 0, w0 = Math.min(r.w0 ?? 0, wave);
    if (wave - w0 > Math.floor(r.dur / 30) + 1 || r.kills > r.dur * 8 || (win && r.dur < 600)) return null;
    const waves = Math.min(wave, 60) - Math.min(w0, 60), bonus = win && r.kills >= 30;
    const base = Math.min(r.kills, 2000) * 5 + waves * 200 + (bonus ? 30000 + (w0 ? 0 : Math.max(0, 3600 - r.dur) * 5) : 0);
    return Math.round(base * mult * ((r.ab ?? 100) / 100));
  }
  // Survivor: `wave` carries the bosses beaten. They arrive at minutes 5, 10, 15 and 20, the last
  // one ends the night with a win; same formula as the game's own score (shared/data.js).
  // Time counts up to minute 20 only; fast boss kills earn a tempo bonus (03.11.2026).
  // Bots in groups of 1 to 8 peak at 4.9 kills/s over a whole night (11.11.2026), the kill cap
  // leaves twice that for players who aim better.
  if (r.game === 'survivor') {
    const bosses = r.wave || 0;
    if (r.dur > 3600 || bosses > Math.min(4, Math.floor(r.dur / 300)) || r.kills > r.dur * 10) return null;
    if (win && (bosses < 4 || r.dur < 1200)) return null;
    return r.kills * 5 + Math.min(r.dur, 1200) * 10 + bosses * 2000 + (win ? 10000 : 0) + survivorTempo(r);
  }
  // Maze: 30 waves (Zaunwacht 15); the next one can be called early and runs at up to 3x speed,
  // but still takes a few seconds. A win counts the lives left and the pace (ZAU-30); rooms rank
  // nowhere, a duel or a shared field would distort the lists of single runs.
  if (r.game === 'maze') {
    const wave = r.wave || 0, zaun = r.var === 'zaun', last = zaun ? 15 : 30;
    if (r.mode === 'multi') return null;
    if (wave < 1 || wave > Math.min(last, Math.floor(r.dur / 5) + 1) || r.kills > r.dur * 10) return null;
    if (win && (wave < last || r.dur < (zaun ? 120 : 240))) return null;
    const bonus = win ? 10000 + (r.lives ?? 0) * 500 + Math.max(0, (zaun ? 900 : 2400) - r.dur) * 5 : 0;
    return wave * 1000 + r.kills * 10 + bonus;
  }
  // Lords: skirmish. Own kills count up to 150 (AI matches: median 76 for the winner), the win
  // bonus needs at least 10 of them and grows with pace. Diff is the AI level (solo only).
  if (r.game === 'lords') {
    if (r.kills > r.dur || (win && r.dur < 240)) return null;
    const base = Math.min(r.kills, 150) * 40 + (win && r.kills >= 10 ? 10000 + Math.max(0, 1800 - r.dur) * 3 : 0);
    return Math.round(base * mult);
  }
  // DOTP: 4v4 MOBA. kills are the player's hero kills, `wave` carries the last hits; diff is the
  // bot level. Limits from 160 bot matches (11.11.2026): shortest 532 s, at most 2.1 hero kills and
  // 7.8 last hits a minute per hero. Kills count up to 1.5 a minute, so feeding a friend in a room
  // gains little; the win bonus needs a part in the match (letting the bots win earns nothing).
  if (r.game === 'dotp') {
    const lh = r.wave || 0, min = r.dur / 60;
    if (r.kills > min * 3 || lh > min * 12 || (win && r.dur < 480)) return null;
    const part = r.kills * 10 + lh >= 30;
    const base = Math.min(r.kills, Math.floor(min * 1.5)) * 300 + lh * 30 + (win && part ? 6000 + Math.max(0, 1800 - r.dur) * 3 : 0);
    return Math.round(base * mult);
  }
  // Gaul-Klau, classic mode (13.11.2026): 15 minutes with three lives, alone. kills carries the
  // thaler earned, wave the horses sold. A sale takes a ride of 20 s and more and fetches at most
  // a few hundred thaler with a job bonus, so 12 thaler/s and a horse every 10 s are far above
  // real play. A win is a run that lasted the full 15 minutes.
  if (r.game === 'gaul') {
    const sold = r.wave || 0;
    // The daily raid (15.11.2026): 10 minutes, the day's task pays 300 thaler on top, a full run
    // 1000. It ranks only in the list of its day (the client marks it var 'daily').
    if (daily) {
      if (r.mode === 'multi' || r.dur > 660 || r.kills > r.dur * 12 + 300 || sold > Math.floor(r.dur / 10) + 1 || (win && r.dur < 580)) return null;
      return r.kills + sold * 25 + (win ? 1000 : 0);
    }
    if (r.mode === 'multi' || r.dur > 960 || r.kills > r.dur * 12 || sold > Math.floor(r.dur / 10) + 1 || (win && r.dur < 880)) return null;
    return r.kills + sold * 25 + (win ? 1500 : 0);
  }
  return null;
}

export function nickOk(n) {
  if (typeof n !== 'string') return false;
  n = n.normalize('NFKC');
  if (!NICK_RE.test(n)) return false;
  return !isOffensive(n);
}

export function standInNick(id) {
  return STAND_INS[id % STAND_INS.length] + String(10 + ((id * 37) % 90));
}

// Names stored before a filter update may fail it now; the list shows a stand-in until purge renames them.
const shown = (r) => (nickOk(r.nick) ? r.nick : standInNick(r.id));

const originOk = (o) => ALLOWED_ORIGINS.includes(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);

function cors(req) {
  const o = req.headers.get('Origin') || '';
  const ok = originOk(o);
  return ok ? { 'Access-Control-Allow-Origin': o, Vary: 'Origin' } : { Vary: 'Origin' };
}

const json = (req, data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(req), ...extra } });
const empty = (req, status = 204) => new Response(null, { status, headers: cors(req) });

// Best effort per isolate; the IP is only held in memory for the current hour, never written.
const ipHits = new Map();
const presenceHits = new Map();
const roomHits = new Map();
const chatHits = new Map();
const chatLast = new Map();
export function ipAllowed(ip, now, limit = IP_LIMIT_PER_HOUR, hits = ipHits) {
  if (!ip) return true;
  const hour = Math.floor(now / 3600);
  const e = hits.get(ip);
  if (!e || e.hour !== hour) { hits.set(ip, { hour, n: 1 }); if (hits.size > 5000) hits.clear(); return true; }
  e.n++;
  return e.n <= limit;
}

async function readBody(req) {
  const text = await req.text();
  if (new TextEncoder().encode(text).length > MAX_BODY) return undefined;
  try { return JSON.parse(text); } catch { return undefined; }
}

// Best effort per isolate: today's row count from the ts index, bumped locally between reads.
const dayCount = new WeakMap();
export async function dayFull(env, now, cap = DAILY_CAP) {
  const day = Math.floor(now / 86400);
  let c = dayCount.get(env);
  if (!c || c.day !== day || now - c.at > DAY_RECHECK_S) {
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM matches WHERE ts >= ?').bind(day * 86400).first();
    c = { day, at: now, n: row?.n ?? 0 };
    dayCount.set(env, c);
  }
  if (c.n >= cap) return true;
  c.n++;
  return false;
}

export async function postStart(req, env, now) {
  if (!originOk(req.headers.get('Origin') || '')) return empty(req, 403);
  const body = await readBody(req);
  if (!body || body.v !== 1 || !GAMES.includes(body.game)) return empty(req, 400);
  const ip = req.headers.get('CF-Connecting-IP');
  if (!ipAllowed(ip, now, TICKET_IP_LIMIT_PER_HOUR, ticketHits)) return empty(req, 429);
  const mid = crypto.randomUUID().replace(/-/g, '');
  await env.DB.prepare('INSERT INTO tickets (id, game, ts) VALUES (?, ?, ?)').bind(mid, body.game, now).run();
  return json(req, { mid });
}

export async function postSpare(req, env, now) {
  if (!originOk(req.headers.get('Origin') || '')) return empty(req, 403);
  const body = await readBody(req);
  if (!body || body.v !== 1 || !SCORED_GAMES.includes(body.game)) return empty(req, 400);
  const ip = req.headers.get('CF-Connecting-IP');
  if (!ipAllowed(ip, now, TICKET_IP_LIMIT_PER_HOUR, ticketHits)) return empty(req, 429);
  const mid = crypto.randomUUID().replace(/-/g, '');
  await env.DB.prepare('INSERT INTO spares (id, game, ts) VALUES (?, ?, ?)').bind(mid, body.game, now).run();
  return json(req, { mid });
}

// true when this `once` id was seen before (the request is a copy); records it otherwise.
export async function seenOnce(env, once, now) {
  if (typeof once !== 'string' || !ONCE_RE.test(once)) return false;
  if (await env.DB.prepare('SELECT 1 AS x FROM once WHERE id = ?').bind(once).first()) return true;
  await env.DB.prepare('INSERT OR IGNORE INTO once (id, ts) VALUES (?, ?)').bind(once, now).run();
  return false;
}

// Seconds since a late report's match ended, or null for a live report.
const lateAgo = (b) => (Number.isInteger(b.ago) && b.ago >= 0 && b.ago <= LATE_MAX_S ? b.ago : null);

// A late report's ticket: a spare one or a regular one (one use, either way). Returns the
// match's start time, or null when the match does not fit after the ticket.
async function lateStart(env, mid, r, end) {
  if (typeof mid !== 'string' || !MID_RE.test(mid)) return null;
  for (const table of ['spares', 'tickets']) {
    const t = await env.DB.prepare(`SELECT game, ts FROM ${table} WHERE id = ?`).bind(mid).first();
    if (!t) continue;
    await env.DB.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(mid).run();
    if (t.game !== r.game || r.dur > end - t.ts + TICKET_SLACK_S) return null;
    return Math.max(t.ts, end - r.dur);
  }
  return null;
}

// Takes the match's ticket (one use) and returns its start time, or null when the report has
// no ticket, a ticket of another game, or one younger than the match it reports.
async function ticketStart(env, mid, r, now) {
  if (typeof mid !== 'string' || !MID_RE.test(mid)) return null;
  const t = await env.DB.prepare('SELECT game, ts FROM tickets WHERE id = ?').bind(mid).first();
  if (!t) return null;
  await env.DB.prepare('DELETE FROM tickets WHERE id = ?').bind(mid).run();
  if (t.game !== r.game || r.dur > now - t.ts + TICKET_SLACK_S) return null;
  return t.ts;
}

export async function postMatch(req, env, now) {
  // Browsers always send Origin on these cross-site POSTs; scripts without it are not the games.
  if (!originOk(req.headers.get('Origin') || '')) return empty(req, 403);
  const body = await readBody(req);
  if (body === undefined) return empty(req, 400);
  const r = validate(body);
  if (!r) return empty(req);
  const ip = req.headers.get('CF-Connecting-IP');
  if (!ipAllowed(ip, now)) return empty(req);
  // Cloudflare's rate limiter is shared across isolates of a location (binding in wrangler.toml).
  if (ip && env.LIMITER && !(await env.LIMITER.limit({ key: ip })).success) return empty(req);
  if (await seenOnce(env, body.once, now)) return empty(req);
  if (await dayFull(env, now)) return empty(req);
  const ago = lateAgo(body);
  const end = ago === null ? now : now - ago;
  await env.DB.prepare('INSERT INTO matches (ts, game, mode, dur, result, kills, wave, hero, fac, diff) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(end, r.game, r.mode, r.dur, r.result, r.kills, r.wave, r.hero, r.fac, r.diff).run();
  const started = ago === null ? await ticketStart(env, body.mid, r, now) : await lateStart(env, body.mid, r, end);
  if (started === null) return empty(req);
  const key = listKey(r, started);
  const score = scoreOf(r, key.includes('@'));
  if (!Number.isFinite(score) || score <= 0) return empty(req);
  if (ago !== null) return await lateEntry(req, env, key, score, r, end, body.nick);
  const rank = await rankOf(env, key, score);
  if (rank > TOP_N) return empty(req);
  // Qualifies: keep the row under a one-time token until the player names it (or it expires).
  const token = crypto.randomUUID().replace(/-/g, '');
  await env.DB.prepare('INSERT INTO scores (ts, game, score, wave, kills, dur, result, hero, diff, token, exp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(now, key, score, r.wave, r.kills, r.dur, r.result, r.hero, r.diff, token, now + PENDING_S).run();
  return json(req, { score, rank, token });
}

// A late report that makes the list is filed under the name it carries; without a valid name
// it only counts in the chronicle.
async function lateEntry(req, env, key, score, r, end, rawNick) {
  const nick = typeof rawNick === 'string' ? rawNick.trim() : '';
  if (!nickOk(nick)) return empty(req);
  if (await rankOf(env, key, score, nick) > TOP_N) return empty(req);
  await env.DB.prepare('INSERT INTO scores (ts, game, score, wave, kills, dur, result, hero, diff, nick) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(end, key, score, r.wave, r.kills, r.dur, r.result, r.hero, r.diff, nick).run();
  await onePerName(env, key, nick);
  topCache.delete(key);
  const list = await topScores(env, key);
  const at = list.top.findIndex((x) => nickKey(x.nick) === nickKey(nick));
  return at >= 0 ? json(req, { score, rank: at + 1, late: true }) : empty(req);
}

// A name holds one place, with its best entry (QUE-18); case and width do not make a new name.
const nickKey = (n) => String(n).normalize('NFKC').toLowerCase();

// 1-based place a score would take among the named entries (ties rank below earlier entries).
// nick: the name it is filed under; that name's own entries do not count against it.
async function rankOf(env, game, score, nick = null) {
  const rows = (await env.DB.prepare('SELECT DISTINCT nick FROM scores WHERE game = ? AND nick IS NOT NULL AND score >= ?').bind(game, score).all()).results;
  const ahead = new Set(rows.map((x) => nickKey(x.nick)));
  if (nick !== null) ahead.delete(nickKey(nick));
  return ahead.size + 1;
}

// Keeps one row per name in a list, its best (QUE-18), so one name cannot crowd the others out of
// the rows the purge keeps. nick: only that name's rows. Returns how many rows went.
async function onePerName(env, game, nick = null) {
  const rows = (await env.DB.prepare('SELECT id, nick FROM scores WHERE game = ? AND nick IS NOT NULL ORDER BY score DESC, ts ASC, id ASC').bind(game).all()).results;
  const only = nick === null ? null : nickKey(nick), seen = new Set(), drop = [];
  for (const x of rows) {
    const k = nickKey(x.nick);
    if (only !== null && k !== only) continue;
    if (seen.has(k)) drop.push(x.id);
    else seen.add(k);
  }
  for (let i = 0; i < drop.length; i += 50) {
    const ids = drop.slice(i, i + 50);
    await env.DB.prepare(`DELETE FROM scores WHERE id IN (${ids.map(() => '?').join(', ')})`).bind(...ids).run();
  }
  return drop.length;
}

export async function topScores(env, game) {
  const rows = (await env.DB.prepare('SELECT id, nick, score, wave, kills, dur, result, hero, diff, ts FROM scores WHERE game = ? AND nick IS NOT NULL ORDER BY score DESC, ts ASC, id ASC LIMIT ?').bind(game, KEEP_N).all()).results;
  const seen = new Set(), top = [];
  for (const { id: rowId, ...r } of rows) {
    const k = nickKey(r.nick);
    if (seen.has(k)) continue;
    seen.add(k);
    top.push({ ...r, nick: shown({ id: rowId, nick: r.nick }) });
    if (top.length === TOP_N) break;
  }
  return { game, top };
}

// Best effort per isolate: at most one list query per minute per game.
const topCache = new Map();
export async function cachedTop(env, game, nowMs = Date.now()) {
  const hit = topCache.get(game);
  if (hit && hit.env === env && nowMs - hit.at < CHRONICLE_TTL_MS) return hit.data;
  const data = await topScores(env, game);
  topCache.set(game, { env, at: nowMs, data });
  return data;
}

export async function postScore(req, env, now) {
  if (!originOk(req.headers.get('Origin') || '')) return empty(req, 403);
  const body = await readBody(req);
  if (body === undefined) return empty(req, 400);
  const ip = req.headers.get('CF-Connecting-IP');
  if (!ipAllowed(ip, now)) return empty(req);
  if (ip && env.LIMITER && !(await env.LIMITER.limit({ key: ip })).success) return empty(req);
  if (!body || body.v !== 1 || typeof body.token !== 'string' || !/^[a-f0-9]{32}$/.test(body.token)) return empty(req, 400);
  const nick = typeof body.nick === 'string' ? body.nick.trim() : '';
  if (!nickOk(nick)) return json(req, { error: 'nick' }, 422);
  const row = await env.DB.prepare('SELECT game, score FROM scores WHERE token = ? AND nick IS NULL AND exp > ?').bind(body.token, now).first();
  if (!row) return json(req, { error: 'expired' }, 404);
  const rank = await rankOf(env, row.game, row.score, nick);
  if (rank > TOP_N) { await env.DB.prepare('DELETE FROM scores WHERE token = ?').bind(body.token).run(); return json(req, { error: 'expired' }, 404); }
  await env.DB.prepare('UPDATE scores SET nick = ?, token = NULL, exp = NULL WHERE token = ?').bind(nick, body.token).run();
  // A name already listed with a better entry keeps that one, and this entry goes.
  await onePerName(env, row.game, nick);
  topCache.delete(row.game);
  // say the place the list shows for that name
  const list = await topScores(env, row.game);
  const at = list.top.findIndex((x) => nickKey(x.nick) === nickKey(nick));
  return json(req, { rank: at >= 0 ? at + 1 : rank, ...list });
}

export async function chronicle(env) {
  const db = env.DB;
  const tot = await db.prepare('SELECT COUNT(*) AS matches, COALESCE(SUM(dur),0) AS seconds, COALESCE(SUM(kills),0) AS kills, MIN(ts) AS since FROM matches').first();
  const per = (await db.prepare("SELECT game, COUNT(*) AS matches, SUM(dur) AS seconds, SUM(kills) AS kills, MAX(wave) AS bestWave, SUM(result = 'win') AS wins FROM matches GROUP BY game").all()).results;
  const games = {};
  for (const g of GAMES) games[g] = { matches: 0, seconds: 0, kills: 0, bestWave: null, wins: 0 };
  for (const p of per) games[p.game] = { matches: p.matches, seconds: p.seconds, kills: p.kills, bestWave: p.bestWave, wins: p.wins };
  return { totals: { matches: tot.matches, seconds: tot.seconds, kills: tot.kills, since: tot.since }, games };
}

// Best effort per isolate: at most one totals query per minute.
const chronicleCache = new WeakMap();
export async function cachedChronicle(env, nowMs = Date.now()) {
  const hit = chronicleCache.get(env);
  if (hit && nowMs - hit.at < CHRONICLE_TTL_MS) return hit.data;
  const data = await chronicle(env);
  chronicleCache.set(env, { at: nowMs, data });
  return data;
}

export async function postPlay(req, env, now) {
  if (!originOk(req.headers.get('Origin') || '')) return empty(req, 403);
  const body = await readBody(req);
  if (!body || body.v !== 1 || !PLAY_GAMES.includes(body.game)) return empty(req, 400);
  const ip = req.headers.get('CF-Connecting-IP');
  if (!ipAllowed(ip, now, PLAY_IP_LIMIT_PER_HOUR, playHits)) return empty(req);
  if (await seenOnce(env, body.once, now)) return empty(req);
  // a play counted offline goes to the day it happened, at most a week back
  const ago = Number.isInteger(body.ago) && body.ago >= 0 ? Math.min(body.ago, PLAY_LATE_S) : 0;
  await env.DB.prepare('INSERT INTO plays (day, game, n) VALUES (?, ?, 1) ON CONFLICT(day, game) DO UPDATE SET n = n + 1 WHERE n < ?')
    .bind(Math.floor((now - ago) / 86400), body.game, PLAY_DAY_CAP).run();
  return empty(req);
}

// Plays per game over the last PLAY_WINDOW_DAYS UTC days (today included).
export async function plays(env, now) {
  const from = Math.floor(now / 86400) - PLAY_WINDOW_DAYS + 1;
  const rows = (await env.DB.prepare('SELECT game, SUM(n) AS n FROM plays WHERE day >= ? GROUP BY game').bind(from).all()).results;
  const games = {};
  for (const g of PLAY_GAMES) games[g] = 0;
  let total = 0;
  for (const r of rows) if (PLAY_GAMES.includes(r.game)) { games[r.game] = r.n; total += r.n; }
  return { days: PLAY_WINDOW_DAYS, total, games };
}

// Best effort per isolate: at most one plays query every five minutes.
const playsCache = new WeakMap();
export async function cachedPlays(env, now, nowMs = Date.now()) {
  const hit = playsCache.get(env);
  if (hit && nowMs - hit.at < PLAYS_TTL_MS) return hit.data;
  const data = await plays(env, now);
  playsCache.set(env, { at: nowMs, data });
  return data;
}

// Best effort per isolate: the live count is re-read every minute and caps new ids, so a script
// faking the Origin cannot grow the table without limit. Known ids are always refreshed.
const liveCount = new WeakMap();
let lastPrune = 0;
async function presenceFull(env, now, cap = PRESENCE_CAP) {
  let c = liveCount.get(env);
  if (!c || now - c.at > 60) {
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM presence WHERE ts > ?').bind(now - PRESENCE_TTL_S).first();
    c = { at: now, n: row?.n ?? 0 };
    liveCount.set(env, c);
  }
  return c.n >= cap;
}

export async function postPresence(req, env, now) {
  if (!originOk(req.headers.get('Origin') || '')) return empty(req, 403);
  const body = await readBody(req);
  if (body === undefined) return empty(req, 400);
  if (!body || body.v !== 1 || !(GAMES.includes(body.game) || body.game === HOME) || typeof body.sid !== 'string' || !SID_RE.test(body.sid)) return empty(req, 400);
  const ip = req.headers.get('CF-Connecting-IP');
  if (!ipAllowed(ip, now, PRESENCE_IP_LIMIT_PER_HOUR, presenceHits)) return empty(req);
  if (ip && env.LIMITER && !(await env.LIMITER.limit({ key: ip })).success) return empty(req);
  const game = body.st === 'menu' && GAMES.includes(body.game) ? body.game + MENU : body.game;
  if (body.off === true) {
    await env.DB.prepare('DELETE FROM presence WHERE sid = ?').bind(body.sid).run();
    return empty(req);
  }
  if (await presenceFull(env, now)) {
    await env.DB.prepare('UPDATE presence SET ts = ?, game = ? WHERE sid = ?').bind(now, game, body.sid).run();
  } else {
    await env.DB.prepare('INSERT INTO presence (sid, game, ts) VALUES (?, ?, ?) ON CONFLICT(sid) DO UPDATE SET ts = excluded.ts, game = excluded.game').bind(body.sid, game, now).run();
  }
  if (now - lastPrune > PRESENCE_PRUNE_EVERY_S) {
    lastPrune = now;
    await env.DB.prepare('DELETE FROM presence WHERE ts < ?').bind(now - PRESENCE_PRUNE_S).run();
  }
  return empty(req);
}

export async function presence(env, now) {
  const rows = (await env.DB.prepare('SELECT game, COUNT(*) AS n FROM presence WHERE ts > ? GROUP BY game').bind(now - PRESENCE_TTL_S).all()).results;
  const games = {}, menus = {};
  for (const g of GAMES) { games[g] = 0; menus[g] = 0; }
  let players = 0, visitors = 0, menu = 0;
  for (const r of rows) {
    const g = r.game.endsWith(MENU) ? r.game.slice(0, -MENU.length) : null;
    if (GAMES.includes(r.game)) { games[r.game] = r.n; players += r.n; }
    else if (g && GAMES.includes(g)) { menus[g] = r.n; menu += r.n; }
    else if (r.game === HOME) visitors = r.n;
  }
  // players: in a running match; menu: in a game's menu or lobby; visitors: on the landing page.
  return { players, menu, visitors, online: players + menu + visitors, games, menus, ttl: PRESENCE_TTL_S };
}

// Best effort per isolate: at most one presence query every 30 s.
const presenceCache = new WeakMap();
export async function cachedPresence(env, now, nowMs = Date.now()) {
  const hit = presenceCache.get(env);
  if (hit && nowMs - hit.at < PRESENCE_TTL_MS) return hit.data;
  const data = await presence(env, now);
  presenceCache.set(env, { at: nowMs, data });
  return data;
}

// Room codes are public on the list, so they pass the same word filter as nicknames.
export function roomOk(r) {
  if (typeof r !== 'string' || !ROOM_RE.test(r)) return false;
  return !isOffensive(r);
}

// Optional display name: undefined when absent, null when it fails the pattern or the filter.
export function roomName(v) {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim();
  if (!ROOM_NAME_RE.test(s) || isOffensive(s)) return null;
  return s;
}

export async function postRoom(req, env, now) {
  if (!originOk(req.headers.get('Origin') || '')) return empty(req, 403);
  const b = await readBody(req);
  if (!b || b.v !== 1 || !ROOM_GAMES.includes(b.game) || typeof b.key !== 'string' || !KEY_RE.test(b.key) || typeof b.room !== 'string' || !ROOM_RE.test(b.room)) return empty(req, 400);
  const ip = req.headers.get('CF-Connecting-IP');
  if (!ipAllowed(ip, now, ROOM_IP_LIMIT_PER_HOUR, roomHits)) return empty(req, 429);
  if (ip && env.ROOM_LIMITER && !(await env.ROOM_LIMITER.limit({ key: ip })).success) return empty(req, 429);
  if (b.off === true) {
    await env.DB.prepare('DELETE FROM rooms WHERE game = ? AND room = ? AND key = ?').bind(b.game, b.room, b.key).run();
    return empty(req);
  }
  const max = int(b.max), n = int(b.n);
  if (max === null || max < 2 || max > 8 || n === null || n < 1 || n > max) return empty(req, 400);
  // Games now use random digit ids that carry no meaning; the word filter (which reads digits as
  // letters) would otherwise refuse ids like ...1488... and the game could never be listed.
  if (!/^\d{8}$/.test(b.room) && !roomOk(b.room)) return empty(req, 422);
  const name = roomName(b.name);
  if (name === null) return empty(req, 422);
  const mode = typeof b.mode === 'string' && MODE_RE.test(b.mode) ? b.mode : null;
  const old = await env.DB.prepare('SELECT key, ts FROM rooms WHERE game = ? AND room = ?').bind(b.game, b.room).first();
  // A live entry belongs to the tab that made it; a stale one can be taken over.
  if (old && old.key !== b.key && old.ts > now - ROOM_TTL_S) return empty(req, 409);
  if (!old) {
    const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM rooms WHERE ts > ?').bind(now - ROOM_TTL_S).first();
    if ((c?.n ?? 0) >= ROOM_CAP) return empty(req, 429);
  }
  await env.DB.prepare('INSERT INTO rooms (game, room, key, n, max, lock, run, ts, name, mode) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(game, room) DO UPDATE SET key = excluded.key, n = excluded.n, max = excluded.max, lock = excluded.lock, run = excluded.run, ts = excluded.ts, name = excluded.name, mode = excluded.mode')
    .bind(b.game, b.room, b.key, n, max, b.lock === true ? 1 : 0, b.run === true ? 1 : 0, now, name ?? null, mode).run();
  return empty(req);
}

// game 'all' lists every game's rooms in one answer (puddlehold.com and the unified lobby); each entry then names its game.
export async function rooms(env, game, now) {
  const all = game === 'all';
  const rows = (await env.DB.prepare(`SELECT game, room, n, max, lock, run, name, mode FROM rooms WHERE ${all ? '' : 'game = ? AND '}ts > ? ORDER BY run ASC, n DESC, room ASC LIMIT ?`)
    .bind(...(all ? [] : [game]), now - ROOM_TTL_S, all ? ROOM_LIST_MAX * 2 : ROOM_LIST_MAX).all()).results;
  return { rooms: rows.map((r) => ({ ...(all ? { game: r.game } : {}), room: r.room, n: r.n, max: r.max, lock: !!r.lock, run: !!r.run, ...(r.name ? { name: r.name } : {}), ...(r.mode ? { mode: r.mode } : {}) })) };
}

// Best effort per isolate: one list query per game every few seconds.
const roomCache = new WeakMap();
export async function cachedRooms(env, game, now, nowMs = Date.now()) {
  let m = roomCache.get(env);
  if (!m) { m = new Map(); roomCache.set(env, m); }
  const hit = m.get(game);
  if (hit && nowMs - hit.at < ROOM_LIST_TTL_MS) return hit.data;
  const data = await rooms(env, game, now);
  m.set(game, { at: nowMs, data });
  return data;
}

// Chat text: one line, control characters dropped, every word through the name filter on its own
// (checking the joined sentence would find blocked words across word gaps).
export function chatText(v) {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s || [...s].length > CHAT_MAX_LEN) return null;
  if (s.split(' ').some((w) => isOffensive(w))) return null;
  return s;
}

export function chatName(v) {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim();
  return CHAT_NAME_RE.test(s) && !isOffensive(s) ? s : null;
}

export async function postChat(req, env, now) {
  if (!originOk(req.headers.get('Origin') || '')) return empty(req, 403);
  const b = await readBody(req);
  if (!b || b.v !== 1 || !CHAT_CHANNELS.includes(b.ch)) return empty(req, 400);
  const ip = req.headers.get('CF-Connecting-IP');
  if (!ipAllowed(ip, now, CHAT_IP_LIMIT_PER_HOUR, chatHits)) return empty(req, 429);
  // At most one line every CHAT_GAP_S per IP in this isolate; the IP is held in memory only.
  if (ip) {
    if (now - (chatLast.get(ip) ?? -Infinity) < CHAT_GAP_S) return empty(req, 429);
    chatLast.set(ip, now);
    if (chatLast.size > 5000) chatLast.clear();
  }
  if (ip && env.CHAT_LIMITER && !(await env.CHAT_LIMITER.limit({ key: ip })).success) return empty(req, 429);
  const name = chatName(b.name), text = chatText(b.text);
  if (!name || !text) return empty(req, 422);
  const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM chat WHERE ts > ?').bind(now - 86400).first();
  if ((c?.n ?? 0) >= CHAT_DAY_CAP) return empty(req, 429);
  // In the Taverne a line may name the game it was written from (shown as a tag).
  const src = b.ch === 'all' && CHAT_CHANNELS.includes(b.src) && b.src !== 'all' ? b.src : null;
  await env.DB.prepare('INSERT INTO chat (ch, ts, name, text, src) VALUES (?, ?, ?, ?, ?)').bind(b.ch, now, name, text, src).run();
  chatCache.delete(env);
  return empty(req);
}

// Newest lines of a channel, oldest first.
export async function chatLines(env, ch, now) {
  const rows = (await env.DB.prepare('SELECT id, ts, name, text, src FROM chat WHERE ch = ? AND ts > ? ORDER BY id DESC LIMIT ?').bind(ch, now - CHAT_KEEP_S, CHAT_LIST_N).all()).results;
  return rows.reverse().map((r) => ({ id: r.id, ch, ts: r.ts, name: r.name, text: r.text, ...(r.src ? { src: r.src } : {}) }));
}

// Best effort per isolate: one query per channel every two seconds, however many lobbies poll.
// `gone` lists lines that were reported often enough to be taken down, so open lobbies drop them too.
const chatCache = new WeakMap();
export async function cachedChat(env, chs, after, now, nowMs = Date.now()) {
  let m = chatCache.get(env);
  if (!m) { m = new Map(); chatCache.set(env, m); }
  const out = [], gone = [];
  for (const ch of chs) {
    let hit = m.get(ch);
    if (!hit || nowMs - hit.at >= CHAT_LIST_TTL_MS) { hit = { at: nowMs, data: await chatLines(env, ch, now), gone: await goneLines(env, ch, now) }; m.set(ch, hit); }
    for (const l of hit.data) if (l.id > after) out.push(l);
    gone.push(...hit.gone);
  }
  return { lines: out.sort((a, b) => a.id - b.id), gone: gone.sort((a, b) => a - b) };
}

// Melden (05.11.2026, Digital Services Act): anyone can report a chat line with a reason. Lobby
// lines are looked up here (the client's copy is not trusted); once REPORT_HIDE different
// reporters flagged one, it is deleted for everyone. In-game chats run peer to peer and never
// reach the worker, so their reports carry name and text. The reporter's address only goes into
// a keyed hash (HMAC) that counts each reporter once per line; rows go after REPORT_KEEP_S.
// The owner reads them in the Cloudflare D1 console: SELECT * FROM reports ORDER BY id DESC.
export const REPORT_REASONS = ['insult', 'threat', 'spam', 'other'];
export const REPORT_HIDE = 3;
export const REPORT_KEEP_S = 30 * 86400;
export const REPORT_DAY_CAP = 2000;
const REPORT_IP_LIMIT_PER_HOUR = 30;
const REPORT_NAME_MAX = 24;
const REPORT_TEXT_MAX = 200;
const GAME_CHATS = CHAT_CHANNELS.filter((c) => c !== 'all' && c !== 'home');
const reportHits = new Map();

// The reporter hash is an HMAC: a plain SHA-256 over an IPv4 address could be reversed by trying
// every address. The key is the REPORT_KEY secret if set, else a random key the worker keeps in D1.
const reportKeys = new WeakMap();
async function reportKey(env) {
  if (reportKeys.has(env.DB)) return reportKeys.get(env.DB);
  let raw = env.REPORT_KEY;
  if (!raw) {
    const get = async () => (await env.DB.prepare("SELECT v FROM meta WHERE k = 'report_key'").first())?.v;
    raw = await get();
    if (!raw) {
      const fresh = [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, '0')).join('');
      await env.DB.prepare("INSERT OR IGNORE INTO meta (k, v) VALUES ('report_key', ?)").bind(fresh).run();
      raw = (await get()) ?? fresh;
    }
  }
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(raw), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  reportKeys.set(env.DB, key);
  return key;
}

async function hashHex(env, s) {
  const d = await crypto.subtle.sign('HMAC', await reportKey(env), new TextEncoder().encode(s));
  return [...new Uint8Array(d)].slice(0, 16).map((x) => x.toString(16).padStart(2, '0')).join('');
}

// Reported text is kept as written (that is the point), only cut and stripped of control characters.
function reportStr(v, max) {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  return s ? [...s].slice(0, max).join('') : null;
}

async function goneLines(env, ch, now) {
  const rows = (await env.DB.prepare('SELECT DISTINCT line_id FROM reports WHERE hidden = 1 AND ch = ? AND line_ts > ?').bind(ch, now - CHAT_KEEP_S).all()).results;
  return rows.map((r) => r.line_id);
}

export async function postReport(req, env, now) {
  if (!originOk(req.headers.get('Origin') || '')) return empty(req, 403);
  const b = await readBody(req);
  if (!b || b.v !== 1 || !REPORT_REASONS.includes(b.reason)) return empty(req, 400);
  const ip = req.headers.get('CF-Connecting-IP') || '';
  if (!ipAllowed(ip, now, REPORT_IP_LIMIT_PER_HOUR, reportHits)) return empty(req, 429);
  if (ip && env.CHAT_LIMITER && !(await env.CHAT_LIMITER.limit({ key: ip })).success) return empty(req, 429);
  const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM reports WHERE ts > ?').bind(now - 86400).first();
  if ((c?.n ?? 0) >= REPORT_DAY_CAP) return empty(req, 429);
  const ins = 'INSERT OR IGNORE INTO reports (ts, game, ch, line_id, line_ts, name, text, reason, rk) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)';
  if (b.id !== undefined) {
    if (!Number.isInteger(b.id) || b.id <= 0) return empty(req, 400);
    const l = await env.DB.prepare('SELECT id, ch, ts, name, text, src FROM chat WHERE id = ?').bind(b.id).first();
    if (!l) return empty(req);
    const rk = await hashHex(env, `${ip}|lobby|${l.id}`);
    await env.DB.prepare(ins).bind(now, l.src || l.ch, l.ch, l.id, l.ts, l.name, l.text, b.reason, rk).run();
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM reports WHERE line_id = ?').bind(l.id).first();
    if ((n?.n ?? 0) >= REPORT_HIDE) {
      await env.DB.prepare('DELETE FROM chat WHERE id = ?').bind(l.id).run();
      await env.DB.prepare('UPDATE reports SET hidden = 1 WHERE line_id = ?').bind(l.id).run();
      chatCache.delete(env);
    }
    return empty(req);
  }
  const name = reportStr(b.name, REPORT_NAME_MAX), text = reportStr(b.text, REPORT_TEXT_MAX);
  if (!GAME_CHATS.includes(b.game) || !name || !text) return empty(req, 400);
  const rk = await hashHex(env, `${ip}|game|${b.game}|${name}|${text}`);
  await env.DB.prepare(ins).bind(now, b.game, 'game', null, null, name, text, b.reason, rk).run();
  return empty(req);
}

export async function purge(env, now) {
  await env.DB.prepare('DELETE FROM rooms WHERE ts < ?').bind(now - ROOM_TTL_S).run();
  await env.DB.prepare('DELETE FROM chat WHERE ts < ?').bind(now - CHAT_KEEP_S).run();
  await env.DB.prepare('DELETE FROM reports WHERE ts < ?').bind(now - REPORT_KEEP_S).run();
  for (const ch of CHAT_CHANNELS) await env.DB.prepare('DELETE FROM chat WHERE ch = ? AND id NOT IN (SELECT id FROM chat WHERE ch = ? ORDER BY id DESC LIMIT ?)').bind(ch, ch, CHAT_KEEP_N).run();
  await env.DB.prepare('DELETE FROM matches WHERE ts < ?').bind(now - RETENTION_S).run();
  await env.DB.prepare('DELETE FROM presence WHERE ts < ?').bind(now - PRESENCE_PRUNE_S).run();
  await env.DB.prepare('DELETE FROM tickets WHERE ts < ?').bind(now - TICKET_TTL_S).run();
  await env.DB.prepare('DELETE FROM spares WHERE ts < ?').bind(now - SPARE_TTL_S).run();
  await env.DB.prepare('DELETE FROM once WHERE ts < ?').bind(now - ONCE_KEEP_S).run();
  await env.DB.prepare('DELETE FROM plays WHERE day < ?').bind(Math.floor(now / 86400) - PLAY_KEEP_DAYS).run();
  await env.DB.prepare('DELETE FROM scores WHERE nick IS NULL AND exp < ?').bind(now).run();
  // daily lists are only shown for today and yesterday
  for (const g of DAILY_GAMES) await env.DB.prepare("DELETE FROM scores WHERE game LIKE ? AND ts < ?").bind(`${g}@%`, now - DAILY_KEEP_S).run();
  // One row per name, then only the best rows of each list, the daily lists still kept included;
  // everything pushed out of a list is gone for good.
  const days = [];
  for (let s = 0; s <= DAILY_KEEP_S + 86400; s += 86400) for (const g of DAILY_GAMES) days.push(`${g}@${utcDay(now - s)}`);
  for (const g of [...LISTS, ...days]) {
    await onePerName(env, g);
    await env.DB.prepare('DELETE FROM scores WHERE game = ? AND nick IS NOT NULL AND id NOT IN (SELECT id FROM scores WHERE game = ? AND nick IS NOT NULL ORDER BY score DESC, ts ASC, id ASC LIMIT ?)').bind(g, g, KEEP_N).run();
  }
  await renameOffensive(env);
  await purgeAccounts(env, now);
}

// Gives every stored nickname that fails the current word filter its stand-in for good.
export async function renameOffensive(env) {
  const rows = (await env.DB.prepare('SELECT id, game, nick FROM scores WHERE nick IS NOT NULL').all()).results;
  const bad = rows.filter((r) => !nickOk(r.nick));
  for (const r of bad) await env.DB.prepare('UPDATE scores SET nick = ? WHERE id = ?').bind(standInNick(r.id), r.id).run();
  for (const g of new Set(bad.map((r) => r.game))) topCache.delete(g);
  return bad.map((r) => ({ id: r.id, game: r.game, nick: r.nick, now: standInNick(r.id) }));
}

// Raid player accounts and cloud saves (accounts.js).
const accounts = createAccounts({ originOk, json, empty, ipAllowed });

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const now = Math.floor(Date.now() / 1000);
    try {
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors(req), 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } });
      if (url.pathname.startsWith('/v1/acct/') || url.pathname.startsWith('/v1/save/')) {
        const r = await accounts(req, env, now, url.pathname);
        if (r) return r;
      }
      if (req.method === 'POST' && url.pathname === '/v1/match/start') return await postStart(req, env, now);
      if (req.method === 'POST' && url.pathname === '/v1/match/spare') return await postSpare(req, env, now);
      if (req.method === 'POST' && url.pathname === '/v1/match') return await postMatch(req, env, now);
      if (req.method === 'GET' && url.pathname === '/v1/weather') {
        const wx = await frankfurtWeather();
        return wx ? json(req, wx, 200, { 'Cache-Control': 'public, max-age=300' }) : json(req, { error: 'unavailable' }, 503);
      }
      if (req.method === 'GET' && url.pathname === '/v1/chronicle') return json(req, await cachedChronicle(env), 200, { 'Cache-Control': 'public, max-age=60' });
      if (req.method === 'POST' && url.pathname === '/v1/score') return await postScore(req, env, now);
      if (req.method === 'POST' && url.pathname === '/v1/presence') return await postPresence(req, env, now);
      if (req.method === 'GET' && url.pathname === '/v1/presence') return json(req, await cachedPresence(env, now), 200, { 'Cache-Control': 'public, max-age=30' });
      if (req.method === 'POST' && url.pathname === '/v1/play') return await postPlay(req, env, now);
      if (req.method === 'GET' && url.pathname === '/v1/plays') return json(req, await cachedPlays(env, now), 200, { 'Cache-Control': 'public, max-age=300' });
      if (req.method === 'POST' && url.pathname === '/v1/room') return await postRoom(req, env, now);
      if (req.method === 'GET' && url.pathname === '/v1/rooms') {
        const game = url.searchParams.get('game') || '';
        if (game !== 'all' && !ROOM_GAMES.includes(game)) return json(req, { error: 'not found' }, 404);
        return json(req, await cachedRooms(env, game, now), 200, { 'Cache-Control': 'public, max-age=5' });
      }
      if (req.method === 'POST' && url.pathname === '/v1/chat') return await postChat(req, env, now);
      if (req.method === 'POST' && url.pathname === '/v1/chat/report') return await postReport(req, env, now);
      if (req.method === 'GET' && url.pathname === '/v1/chat') {
        const chs = [...new Set((url.searchParams.get('ch') || '').split(','))];
        if (!chs.length || chs.length > 3 || !chs.every((c) => CHAT_CHANNELS.includes(c))) return json(req, { error: 'not found' }, 404);
        const after = Math.max(0, Math.floor(Number(url.searchParams.get('after')) || 0));
        return json(req, await cachedChat(env, chs, after, now), 200, { 'Cache-Control': 'no-store' });
      }
      if (req.method === 'GET' && url.pathname === '/v1/scores') {
        const game = url.searchParams.get('game') || 'siege';
        if (!LISTS.includes(game)) return json(req, { error: 'not found' }, 404);
        const day = url.searchParams.get('day');
        if (day !== null) {
          if (!DAILY_GAMES.includes(game) || !/^\d{8}$/.test(day) || !dailyOk(day, now, 86400)) return json(req, { error: 'not found' }, 404);
          return json(req, await cachedTop(env, `${game}@${day}`), 200, { 'Cache-Control': 'public, max-age=60' });
        }
        return json(req, await cachedTop(env, game), 200, { 'Cache-Control': 'public, max-age=60' });
      }
      return json(req, { error: 'not found' }, 404);
    } catch {
      return json(req, { error: 'server' }, 500);
    }
  },
  async scheduled(_event, env) {
    await purge(env, Math.floor(Date.now() / 1000));
  },
};
