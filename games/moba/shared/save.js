// Whole-game save and restore, so another browser can take over a running P2P match when its
// host leaves. The state is plain data except for a few things handled here:
// - Maps and Sets are tagged, units referenced from elsewhere (towers, burgs) become their id.
// - Pending timers (projectiles in flight, delayed blasts, damage ticks) hold closures and are
//   dropped: none of them undoes a buff, so a restore only loses a few seconds of such effects.
// - The random generator keeps its state in rngState and is rebuilt around it.
import { Game, mulberry32 } from './game.js';

export const SAVE_VERSION = 1;
// Rebuilt by the game on its own (or dropped on purpose, see above).
const SKIP = new Set(['rng', 'timers', 'events', 'hurtBuf', 'grid']);

function encode(v, units, top) {
  if (v === null || typeof v === 'boolean' || typeof v === 'string') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : { $n: String(v) };
  if (typeof v !== 'object') return undefined;
  if (Array.isArray(v)) return v.map((x) => { const e = encode(x, units, false); return e === undefined ? null : e; });
  if (v instanceof Map) return { $m: [...v].map(([k, x]) => [encode(k, units, false), encode(x, units, false)]) };
  if (v instanceof Set) return { $s: [...v].map((x) => encode(x, units, false)) };
  if (!top && units.has(v)) return { $u: units.get(v) };
  const o = {};
  for (const [k, x] of Object.entries(v)) {
    const e = encode(x, units, false);
    if (e !== undefined) o[k] = e;
  }
  return o;
}

export function saveGame(g) {
  const units = new Map([...g.units.values()].map((u) => [u, u.id]));
  const out = { v: SAVE_VERSION, units: [...g.units.values()].map((u) => encode(u, units, true)) };
  for (const [k, x] of Object.entries(g)) {
    if (SKIP.has(k) || k === 'units') continue;
    const e = encode(x, units, false);
    if (e !== undefined) out[k] = e;
  }
  return out;
}

// A save comes from another browser, so it is checked like a host snapshot: player names are
// the only free text (escaped where shown), every other string must look like a key or id.
const PLAIN = /^[\w.\-]{0,64}$/;
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
function decode(v, byId, key = '', depth = 0) {
  if (typeof v === 'string') return key === 'name' ? v.slice(0, 16) : PLAIN.test(v) ? v : '';
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (v === null || typeof v !== 'object') return typeof v === 'boolean' ? v : null;
  if (depth > 12) return null;
  const d = depth + 1;
  if (Array.isArray(v)) return v.map((x) => decode(x, byId, key, d));
  if (typeof v.$n === 'string') return ['Infinity', '-Infinity'].includes(v.$n) ? Number(v.$n) : 0;
  if (Array.isArray(v.$m)) return new Map(v.$m.filter(Array.isArray).map(([k, x]) => [decode(k, byId, '', d), decode(x, byId, '', d)]));
  if (Array.isArray(v.$s)) return new Set(v.$s.map((x) => decode(x, byId, '', d)));
  if ('$u' in v) return byId.get(v.$u) ?? null;
  const o = {};
  for (const [k, x] of Object.entries(v)) if (!BAD_KEYS.has(k)) o[k] = decode(x, byId, k, d);
  return o;
}

// Returns a Game in the saved state, or null when the save does not fit this build.
export function loadGame(save) {
  if (!save || save.v !== SAVE_VERSION || !Array.isArray(save.units)) return null;
  const g = new Game({ difficulty: save.botDiff });
  const byId = new Map();
  // Units first, so references to them elsewhere resolve; units refer to each other by id only.
  for (const u of save.units) {
    const d = decode(u, byId);
    if (!Number.isInteger(d?.id) || byId.has(d.id)) return null;
    byId.set(d.id, d);
  }
  g.units = byId;
  for (const [k, x] of Object.entries(save)) {
    if (k === 'v' || k === 'units' || SKIP.has(k) || BAD_KEYS.has(k) || typeof g[k] === 'function') continue;
    g[k] = decode(x, byId);
  }
  if (!(g.rngState && Number.isInteger(g.rngState.a))) return null;
  g.rng = mulberry32(g.rngState);
  g.timers = [];
  g.events = [];
  g.hurtBuf = new Map();
  g.grid = new Map();
  return g;
}
