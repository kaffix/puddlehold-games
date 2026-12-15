// Player accounts with cloud saves (Raid, and the Pfützenfehde card game for its decks). A player picks a name and a password; there is no
// e-mail and no "forgot password", only a recovery code shown once at sign-up.
//
// The password never reaches the worker: the game stretches it with PBKDF2 in the browser into a
// 32 byte auth key (salt = game + name), and the worker stores SHA-256(random salt + auth key).
// So a database leak needs a full PBKDF2 run per guessed password, while the worker stays far
// below the CPU limit of the free plan. The recovery code is random (80 bits), a plain hash is
// enough for it.
//
// Saves are the game's own encrypted blobs (base64). The worker checks size and header only.

export const ACCOUNT_GAMES = ['raid', 'cards'];
export const SLOTS = 3;
// One extra slot on every account for the card game's decks, so a Raid account also holds them.
// Raid lists and syncs only slots below SLOTS.
export const DECK_SLOT = 9;
const slotOk = (n) => Number.isInteger(n) && ((n >= 0 && n < SLOTS) || n === DECK_SLOT);
// Name: 3-16 Latin letters, digits, _ . -; case does not matter for uniqueness.
const NAME_RE = /^[A-Za-z0-9À-ÖØ-öø-ÿ_.-]{3,16}$/;
const HEX64 = /^[a-f0-9]{64}$/;
const TOKEN_RE = /^[a-f0-9]{64}$/;
export const SESSION_TTL_S = 180 * 86400;
const SESSION_REFRESH_S = 86400;
// Accounts nobody signed in to for two years are deleted with their saves.
export const ACCOUNT_IDLE_S = 730 * 86400;
// Failed sign-ins lock the account for a while (online guessing).
export const MAX_FAILS = 8;
export const LOCK_S = 15 * 60;
// A save blob is a few KB; the limit leaves room for a full inventory.
export const MAX_SAVE_B64 = 96 * 1024;
const MAX_META = 600;
export const MAX_ACCT_BODY = MAX_SAVE_B64 + 4096;
// New accounts per UTC day across all isolates, so a script cannot fill the database.
export const SIGNUP_DAY_CAP = 2000;
const SIGNUP_IP_PER_HOUR = 10;
const ACCT_IP_PER_HOUR = 600;

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const randomHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
export const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));

/** Lower-case, NFKC form used for uniqueness and the client's PBKDF2 salt. */
export function normName(n) {
  return String(n).normalize('NFKC').toLowerCase();
}

export function nameOk(n) {
  return typeof n === 'string' && NAME_RE.test(n.normalize('NFKC'));
}

function sameHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// Header of the game's save format ("MUMP", see raid src/save/format.ts).
const MAGIC = 'MUMP';
const HEADER = 54;
// Card game decks: "PFD1" + UTF-8 JSON object, base64 (cards repo js/account.js).
const DECK_MAGIC = 'PFD1';
export function saveOk(b64, game = 'raid') {
  if (typeof b64 !== 'string' || b64.length < 8 || b64.length > MAX_SAVE_B64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return false;
  let bin;
  try { bin = atob(b64); } catch { return false; }
  if (game === 'cards') {
    if (bin.slice(0, 4) !== DECK_MAGIC) return false;
    try {
      const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin.slice(4), (c) => c.charCodeAt(0))));
      return !!o && typeof o === 'object' && !Array.isArray(o);
    } catch { return false; }
  }
  if (b64.length < 80) return false;
  if (bin.length < HEADER + 16 || bin.slice(0, 4) !== MAGIC) return false;
  const len = (bin.charCodeAt(50) | (bin.charCodeAt(51) << 8) | (bin.charCodeAt(52) << 16) | (bin.charCodeAt(53) << 24)) >>> 0;
  return len === bin.length - HEADER;
}

function metaOk(m) {
  if (!m || typeof m !== 'object') return null;
  const s = JSON.stringify(m);
  return s.length <= MAX_META ? s : null;
}

const ipHits = new Map();
const signupHits = new Map();

export function createAccounts({ originOk, json, empty, ipAllowed }) {
  async function readBig(req) {
    const text = await req.text();
    if (enc.encode(text).length > MAX_ACCT_BODY) return undefined;
    try { return JSON.parse(text); } catch { return undefined; }
  }

  async function gate(req, env, now) {
    if (!originOk(req.headers.get('Origin') || '')) return empty(req, 403);
    const ip = req.headers.get('CF-Connecting-IP');
    if (!ipAllowed(ip, now, ACCT_IP_PER_HOUR, ipHits)) return json(req, { error: 'busy' }, 429);
    if (ip && env.ACCT_LIMITER && !(await env.ACCT_LIMITER.limit({ key: ip })).success) return json(req, { error: 'busy' }, 429);
    return null;
  }

  async function newSession(env, acct, now) {
    const token = randomHex(32);
    await env.DB.prepare('INSERT INTO sessions (token_h, acct, exp) VALUES (?, ?, ?)').bind(await sha256(token), acct, now + SESSION_TTL_S).run();
    return token;
  }

  async function session(env, token, now) {
    if (typeof token !== 'string' || !TOKEN_RE.test(token)) return null;
    const th = await sha256(token);
    const row = await env.DB.prepare('SELECT s.acct AS acct, s.exp AS exp, a.name AS name, a.seen AS seen, a.game AS game FROM sessions s JOIN accounts a ON a.id = s.acct WHERE s.token_h = ?').bind(th).first();
    if (!row || row.exp < now) return null;
    // Sliding expiry, written at most once a day to spare the D1 write quota.
    if (now - row.seen > SESSION_REFRESH_S) {
      await env.DB.prepare('UPDATE sessions SET exp = ? WHERE token_h = ?').bind(now + SESSION_TTL_S, th).run();
      await env.DB.prepare('UPDATE accounts SET seen = ? WHERE id = ?').bind(now, row.acct).run();
    }
    return { acct: row.acct, name: row.name, game: row.game, th };
  }

  // Checks the auth key and counts failures; returns the account row or an error response.
  async function checkAuth(req, env, now, acct, auth) {
    if (!acct) return json(req, { error: 'auth' }, 401);
    if (acct.lock_until > now) return json(req, { error: 'locked', wait: acct.lock_until - now }, 423);
    if (typeof auth === 'string' && HEX64.test(auth) && sameHex(await sha256(acct.salt + auth), acct.auth)) {
      if (acct.fails) await env.DB.prepare('UPDATE accounts SET fails = 0 WHERE id = ?').bind(acct.id).run();
      return null;
    }
    const fails = (acct.fails || 0) + 1;
    const lock = fails >= MAX_FAILS ? now + LOCK_S : 0;
    await env.DB.prepare('UPDATE accounts SET fails = ?, lock_until = ? WHERE id = ?').bind(lock ? 0 : fails, lock, acct.id).run();
    return json(req, { error: 'auth' }, 401);
  }

  const byName = (env, game, name) => env.DB.prepare('SELECT * FROM accounts WHERE game = ? AND norm = ?').bind(game, normName(name)).first();

  async function register(req, env, now) {
    const b = await readBig(req);
    if (!b || b.v !== 1 || !ACCOUNT_GAMES.includes(b.game)) return empty(req, 400);
    if (!nameOk(b.name)) return json(req, { error: 'name' }, 422);
    if (typeof b.auth !== 'string' || !HEX64.test(b.auth) || typeof b.rec !== 'string' || !HEX64.test(b.rec)) return empty(req, 400);
    const ip = req.headers.get('CF-Connecting-IP');
    if (!ipAllowed(ip, now, SIGNUP_IP_PER_HOUR, signupHits)) return json(req, { error: 'busy' }, 429);
    const day = Math.floor(now / 86400) * 86400;
    const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM accounts WHERE created >= ?').bind(day).first();
    if ((c?.n ?? 0) >= SIGNUP_DAY_CAP) return json(req, { error: 'busy' }, 429);
    const name = b.name.normalize('NFKC');
    if (await byName(env, b.game, name)) return json(req, { error: 'taken' }, 409);
    const salt = randomHex(16);
    try {
      await env.DB.prepare('INSERT INTO accounts (game, norm, name, salt, auth, rec, created, seen, fails, lock_until) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)')
        .bind(b.game, normName(name), name, salt, await sha256(salt + b.auth), await sha256(b.rec), now, now).run();
    } catch {
      return json(req, { error: 'taken' }, 409); // lost a race on the unique index
    }
    const acct = await byName(env, b.game, name);
    return json(req, { token: await newSession(env, acct.id, now), name }, 201);
  }

  async function login(req, env, now) {
    const b = await readBig(req);
    if (!b || b.v !== 1 || !ACCOUNT_GAMES.includes(b.game) || !nameOk(b.name)) return json(req, { error: 'auth' }, 401);
    const acct = await byName(env, b.game, b.name);
    const bad = await checkAuth(req, env, now, acct, b.auth);
    if (bad) return bad;
    await env.DB.prepare('UPDATE accounts SET seen = ? WHERE id = ?').bind(now, acct.id).run();
    return json(req, { token: await newSession(env, acct.id, now), name: acct.name });
  }

  // Recovery code + new password: sets both, ends every other session.
  async function recover(req, env, now) {
    const b = await readBig(req);
    if (!b || b.v !== 1 || !ACCOUNT_GAMES.includes(b.game) || !nameOk(b.name)) return json(req, { error: 'auth' }, 401);
    if (typeof b.auth !== 'string' || !HEX64.test(b.auth) || typeof b.rec2 !== 'string' || !HEX64.test(b.rec2)) return empty(req, 400);
    const acct = await byName(env, b.game, b.name);
    if (!acct) return json(req, { error: 'auth' }, 401);
    if (acct.lock_until > now) return json(req, { error: 'locked', wait: acct.lock_until - now }, 423);
    if (typeof b.rec !== 'string' || !HEX64.test(b.rec) || !sameHex(await sha256(b.rec), acct.rec)) {
      const fails = (acct.fails || 0) + 1;
      const lock = fails >= MAX_FAILS ? now + LOCK_S : 0;
      await env.DB.prepare('UPDATE accounts SET fails = ?, lock_until = ? WHERE id = ?').bind(lock ? 0 : fails, lock, acct.id).run();
      return json(req, { error: 'auth' }, 401);
    }
    const salt = randomHex(16);
    await env.DB.prepare('UPDATE accounts SET salt = ?, auth = ?, rec = ?, fails = 0, lock_until = 0, seen = ? WHERE id = ?')
      .bind(salt, await sha256(salt + b.auth), await sha256(b.rec2), now, acct.id).run();
    await env.DB.prepare('DELETE FROM sessions WHERE acct = ?').bind(acct.id).run();
    return json(req, { token: await newSession(env, acct.id, now), name: acct.name });
  }

  async function logout(req, env, now) {
    const b = await readBig(req);
    const s = b && (await session(env, b.token, now));
    if (s) await env.DB.prepare('DELETE FROM sessions WHERE token_h = ?').bind(s.th).run();
    return empty(req);
  }

  // Deleting needs the password again, not just a session.
  async function remove(req, env, now) {
    const b = await readBig(req);
    const s = b && (await session(env, b.token, now));
    if (!s) return json(req, { error: 'session' }, 401);
    const acct = await env.DB.prepare('SELECT * FROM accounts WHERE id = ?').bind(s.acct).first();
    const bad = await checkAuth(req, env, now, acct, b.auth);
    if (bad) return bad;
    await deleteAccount(env, s.acct);
    return empty(req);
  }

  async function list(req, env, now) {
    const b = await readBig(req);
    const s = b && (await session(env, b.token, now));
    if (!s) return json(req, { error: 'session' }, 401);
    const rows = (await env.DB.prepare('SELECT slot, ts, meta FROM cloud_saves WHERE acct = ? AND slot < ? ORDER BY slot').bind(s.acct, SLOTS).all()).results;
    return json(req, { name: s.name, slots: rows.map((r) => ({ slot: r.slot, ts: r.ts, meta: safeParse(r.meta) })) });
  }

  async function get(req, env, now) {
    const b = await readBig(req);
    const s = b && (await session(env, b.token, now));
    if (!s) return json(req, { error: 'session' }, 401);
    if (!slotOk(b.slot)) return empty(req, 400);
    const r = await env.DB.prepare('SELECT slot, ts, meta, data FROM cloud_saves WHERE acct = ? AND slot = ?').bind(s.acct, b.slot).first();
    if (!r) return json(req, { error: 'empty' }, 404);
    return json(req, { slot: r.slot, ts: r.ts, meta: safeParse(r.meta), data: r.data });
  }

  // Writes a slot (data: null clears it). `prev` is the cloud version this device last saw;
  // when another device saved in between, the write is refused with the newer version's time.
  async function put(req, env, now) {
    const b = await readBig(req);
    const s = b && (await session(env, b.token, now));
    if (!s) return json(req, { error: 'session' }, 401);
    if (!slotOk(b.slot)) return empty(req, 400);
    if (b.prev !== null && b.prev !== undefined && !Number.isInteger(b.prev)) return empty(req, 400);
    const cur = await env.DB.prepare('SELECT ts FROM cloud_saves WHERE acct = ? AND slot = ?').bind(s.acct, b.slot).first();
    if (cur && b.force !== true && cur.ts !== b.prev) return json(req, { error: 'conflict', ts: cur.ts }, 409);
    if (b.data === null) {
      await env.DB.prepare('DELETE FROM cloud_saves WHERE acct = ? AND slot = ?').bind(s.acct, b.slot).run();
      return json(req, { ts: null });
    }
    if (!saveOk(b.data, b.slot === DECK_SLOT ? 'cards' : s.game)) return json(req, { error: 'data' }, 422);
    const meta = metaOk(b.meta);
    if (!meta) return json(req, { error: 'data' }, 422);
    // Strictly increasing per slot, so two quick saves never share a version.
    const ts = Math.max(now * 1000, (cur?.ts ?? 0) + 1);
    await env.DB.prepare('INSERT INTO cloud_saves (acct, slot, ts, meta, data) VALUES (?, ?, ?, ?, ?) ON CONFLICT(acct, slot) DO UPDATE SET ts = excluded.ts, meta = excluded.meta, data = excluded.data')
      .bind(s.acct, b.slot, ts, meta, b.data).run();
    return json(req, { ts });
  }

  const ROUTES = {
    '/v1/acct/register': register,
    '/v1/acct/login': login,
    '/v1/acct/recover': recover,
    '/v1/acct/logout': logout,
    '/v1/acct/delete': remove,
    '/v1/save/list': list,
    '/v1/save/get': get,
    '/v1/save/put': put,
  };

  return async function handle(req, env, now, path) {
    const fn = ROUTES[path];
    if (!fn || req.method !== 'POST') return null;
    const g = await gate(req, env, now);
    if (g) return g;
    return fn(req, env, now);
  };
}

function safeParse(s) {
  try { return JSON.parse(s); } catch { return null; }
}

export async function deleteAccount(env, acct) {
  await env.DB.prepare('DELETE FROM cloud_saves WHERE acct = ?').bind(acct).run();
  await env.DB.prepare('DELETE FROM sessions WHERE acct = ?').bind(acct).run();
  await env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(acct).run();
}

export async function purgeAccounts(env, now) {
  await env.DB.prepare('DELETE FROM sessions WHERE exp < ?').bind(now).run();
  const idle = (await env.DB.prepare('SELECT id FROM accounts WHERE seen < ?').bind(now - ACCOUNT_IDLE_S).all()).results;
  for (const r of idle) await deleteAccount(env, r.id);
}
