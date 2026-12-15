// The Puddlehold account is the Raid account: same name, password, recovery code and session
// (Raid's localStorage key, same origin), so signing in once covers both games. Key derivation
// must match raid src/net/account.ts exactly. The worker stores only a salted hash of the key.
// Decks live in the account's extra DECK_SLOT as "PFD1" + JSON (base64); Raid ignores that slot.
const GAME = 'raid';
const ITER = 250000;
const SESSION_KEY = 'raid.account';
const DECK_SLOT = 9;
export const MIN_PASSWORD = 6;
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export const normName = (n) => String(n).normalize('NFKC').toLowerCase();
export const nameOk = (n) => /^[A-Za-z0-9À-ÖØ-öø-ÿ_.-]{3,16}$/.test(String(n).normalize('NFKC'));

export async function authKey(name, pw) {
  const base = await crypto.subtle.importKey('raw', enc.encode(String(pw).normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(`puddlehold-${GAME}|${normName(name)}`), iterations: ITER }, base, 256);
  return hex(bits);
}

// Recovery code: 80 random bits as 16 base32 letters, shown as XXXX-XXXX-XXXX-XXXX.
const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newRecoveryCode() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  const s = [...b].map((x) => B32[x & 31]).join('');
  return s.match(/.{4}/g).join('-');
}
export const cleanCode = (c) => String(c).toUpperCase().replace(/[^A-Z0-9]/g, '');
export async function recKey(code) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(`puddlehold-${GAME}-rec|${cleanCode(code)}`)));
}

// UTF-8 safe base64 for the deck blob.
export function packDecks(obj) {
  const bytes = enc.encode('PFD1' + JSON.stringify(obj));
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function unpackDecks(b64) {
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const text = new TextDecoder().decode(bytes);
  if (!text.startsWith('PFD1')) throw new Error('format');
  return JSON.parse(text.slice(4));
}

let apiPromise = null;
export function apiBase() {
  if (apiPromise) return apiPromise;
  apiPromise = (async () => {
    try {
      const q = new URLSearchParams(location.search);
      if (q.get('api')?.startsWith('http://localhost')) return q.get('api'); // local worker for tests
      if (!/(^|\.)puddlehold\.com$|^ledestru\.github\.io$/.test(location.hostname)) return null;
      const r = await fetch(`${location.origin}/chronik.json`, { cache: 'no-store' });
      const c = await r.json();
      return c && typeof c.api === 'string' && c.api.startsWith('https://') ? c.api.replace(/\/$/, '') : null;
    } catch { return null; }
  })();
  return apiPromise;
}

export class AccountError extends Error {
  constructor(code, wait) { super(code); this.code = code; this.wait = wait; }
}
async function post(path, body) {
  const api = await apiBase();
  if (!api) throw new AccountError('offline');
  let r;
  try {
    r = await fetch(api + path, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body) });
  } catch { throw new AccountError('offline'); }
  const text = await r.text();
  const data = text ? JSON.parse(text) : {};
  if (!r.ok) throw new AccountError(data.error || `http${r.status}`, data.wait);
  return data;
}

export function session() {
  try { const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); return s && s.token ? s : null; } catch { return null; }
}
function setSession(s) {
  try { if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s)); else localStorage.removeItem(SESSION_KEY); } catch { /* private mode */ }
}

export async function register(name, pw) {
  if (!nameOk(name)) throw new AccountError('name');
  const code = newRecoveryCode();
  const r = await post('/v1/acct/register', { v: 1, game: GAME, name, auth: await authKey(name, pw), rec: await recKey(code) });
  setSession({ name: r.name, token: r.token });
  return { name: r.name, code };
}
export async function login(name, pw) {
  const r = await post('/v1/acct/login', { v: 1, game: GAME, name, auth: await authKey(name, pw) });
  setSession({ name: r.name, token: r.token });
  return r.name;
}
// Recovery code + new password; returns the new recovery code (the old one is spent).
export async function recover(name, code, pw) {
  const code2 = newRecoveryCode();
  const r = await post('/v1/acct/recover', { v: 1, game: GAME, name, rec: await recKey(code), auth: await authKey(name, pw), rec2: await recKey(code2) });
  setSession({ name: r.name, token: r.token });
  return { name: r.name, code: code2 };
}
export async function logout() {
  const s = session();
  setSession(null);
  if (s) try { await post('/v1/acct/logout', { token: s.token }); } catch { /* already gone */ }
}
export async function deleteAccount(pw) {
  const s = session();
  if (!s) throw new AccountError('session');
  await post('/v1/acct/delete', { token: s.token, auth: await authKey(s.name, pw) });
  setSession(null);
}

async function withSession(fn) {
  const s = session();
  if (!s) throw new AccountError('session');
  try { return await fn(s.token); } catch (e) {
    if (e.code === 'session') setSession(null);
    throw e;
  }
}
export const cloudGet = () => withSession(async (token) => {
  try {
    const r = await post('/v1/save/get', { token, slot: DECK_SLOT });
    return { ts: r.ts, data: unpackDecks(r.data) };
  } catch (e) {
    if (e.code === 'empty') return { ts: null, data: null };
    throw e;
  }
});
export const cloudPut = (data, prev) => withSession(async (token) => {
  const r = await post('/v1/save/put', { token, slot: DECK_SLOT, prev: prev ?? null, meta: { n: (data.decks || []).filter((d) => !d.del).length }, data: packDecks(data) });
  return r.ts;
});

export const ERROR_TEXT = {
  name: 'Name: 3 bis 16 Zeichen, Buchstaben, Ziffern, _ . -',
  taken: 'Dieser Name ist schon vergeben.',
  auth: 'Name oder Passwort (bzw. Code) stimmt nicht.',
  locked: 'Zu viele Fehlversuche. Bitte in ein paar Minuten noch einmal.',
  busy: 'Gerade zu viele Anfragen. Bitte gleich noch einmal.',
  offline: 'Der Kontodienst ist hier nicht erreichbar (nur auf puddlehold.com).',
  session: 'Bitte neu anmelden.',
  conflict: 'Auf einem anderen Gerät wurde inzwischen gespeichert.',
  data: 'Die Decks konnten nicht gespeichert werden.',
};
export const errorText = (e) => ERROR_TEXT[e?.code] || `Fehler: ${e?.code || e?.message || e}`;
