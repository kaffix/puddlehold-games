// Player account (name + password, no e-mail) for cloud saves, served by the Chronik worker
// (/v1/acct/*, /v1/save/*). The password never leaves the browser: it is stretched with PBKDF2
// into an auth key, and the worker stores only a hash of that key. There is no "forgot password",
// only a recovery code shown once at sign-up.

import { loadApi } from "./api";

export const GAME = "raid";
export const NAME_RE = /^[A-Za-z0-9À-ÖØ-öø-ÿ_.-]{3,16}$/;
export const MIN_PASSWORD = 6;
const PBKDF2_ROUNDS = 250_000;
const STORE_KEY = "raid.account";
// Recovery code: 16 characters from an alphabet without look-alikes (80 bits).
const REC_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export interface Session {
  name: string;
  token: string;
}

export type ApiError = "offline" | "name" | "taken" | "auth" | "locked" | "busy" | "session" | "conflict" | "data" | "server";

export class AccountError extends Error {
  constructor(readonly code: ApiError, readonly info: Record<string, unknown> = {}) {
    super(code);
  }
}

export const normName = (n: string) => n.normalize("NFKC").toLowerCase();

const hex = (b: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");

/** The 32 byte key the worker checks instead of the password (salted with game and name). */
export async function authKey(name: string, password: string): Promise<string> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFKC")) as BufferSource, "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(`puddlehold-${GAME}|${normName(name)}`) as BufferSource, iterations: PBKDF2_ROUNDS },
    base,
    256,
  );
  return hex(bits);
}

export function newRecoveryCode(): string {
  const r = crypto.getRandomValues(new Uint8Array(16));
  const s = Array.from(r, (x) => REC_ALPHABET[x & 31]).join("");
  return s.match(/.{4}/g)!.join("-");
}

export function cleanRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export async function recoveryKey(code: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`puddlehold-${GAME}-rec|${cleanRecoveryCode(code)}`)));
}

// ---------- session in this browser ----------

export function storedSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null");
    return s && typeof s.name === "string" && typeof s.token === "string" ? { name: s.name, token: s.token } : null;
  } catch {
    return null;
  }
}

export function storeSession(s: Session | null) {
  try {
    if (s) localStorage.setItem(STORE_KEY, JSON.stringify(s));
    else localStorage.removeItem(STORE_KEY);
  } catch {
    /* storage may be unavailable */
  }
}

// ---------- requests ----------

export async function accountsAvailable(): Promise<boolean> {
  return (await loadApi()) !== null;
}

/** POST as text/plain (no CORS preflight), JSON back. Throws AccountError. */
export async function call<T = Record<string, unknown>>(path: string, body: Record<string, unknown>, opts: { keepalive?: boolean } = {}): Promise<T> {
  const base = await loadApi();
  if (!base) throw new AccountError("offline");
  let r: Response;
  try {
    r = await fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ v: 1, ...body }), keepalive: opts.keepalive });
  } catch {
    throw new AccountError("offline");
  }
  const text = await r.text().catch(() => "");
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    /* empty or not JSON */
  }
  if (r.ok) return data as T;
  const e = typeof data.error === "string" ? data.error : "";
  const known: ApiError[] = ["name", "taken", "auth", "locked", "busy", "session", "conflict", "data"];
  throw new AccountError(known.includes(e as ApiError) ? (e as ApiError) : r.status === 429 ? "busy" : "server", data);
}

export async function register(name: string, password: string): Promise<{ session: Session; recovery: string }> {
  const recovery = newRecoveryCode();
  const r = await call<{ token: string; name: string }>("/v1/acct/register", { game: GAME, name, auth: await authKey(name, password), rec: await recoveryKey(recovery) });
  return { session: { name: r.name, token: r.token }, recovery };
}

export async function login(name: string, password: string): Promise<Session> {
  const r = await call<{ token: string; name: string }>("/v1/acct/login", { game: GAME, name, auth: await authKey(name, password) });
  return { name: r.name, token: r.token };
}

/** New password with the recovery code; returns the session and the next recovery code. */
export async function recover(name: string, code: string, password: string): Promise<{ session: Session; recovery: string }> {
  const recovery = newRecoveryCode();
  const r = await call<{ token: string; name: string }>("/v1/acct/recover", {
    game: GAME,
    name,
    rec: await recoveryKey(code),
    auth: await authKey(name, password),
    rec2: await recoveryKey(recovery),
  });
  return { session: { name: r.name, token: r.token }, recovery };
}

export async function logout(s: Session) {
  await call("/v1/acct/logout", { token: s.token }).catch(() => undefined);
}

export async function deleteAccount(s: Session, password: string) {
  await call("/v1/acct/delete", { token: s.token, auth: await authKey(s.name, password) });
}
