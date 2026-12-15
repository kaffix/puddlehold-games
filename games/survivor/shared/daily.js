// Daily challenge (01.11.2026): on each UTC day everyone gets the same seed, hero and handicap
// and is ranked in a list of that day. Pure functions, used by the client and the tests.
import { HERO_LIST } from './data.js';

// Handicaps: crowd = more enemies, ehp = enemy health, espeed = enemy speed, hp = own health,
// heal = healing drops and regeneration.
export const DAILY_MODS = {
  horde: { crowd: 1.4 },
  tough: { ehp: 1.5 },
  swift: { espeed: 1.2 },
  fragile: { hp: 0.6 },
  famine: { heal: 0 },
};
export const MOD_LIST = Object.keys(DAILY_MODS);
export const NO_MOD = { crowd: 1, ehp: 1, espeed: 1, hp: 1, heal: 1 };

export const dayKey = (d = new Date()) => d.toISOString().slice(0, 10).replace(/-/g, '');

// FNV-1a, so the seed does not follow the date in an obvious pattern.
function hash(s) {
  let h = 0x811c9dc5;
  for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

export function daily(d = new Date()) {
  const day = dayKey(d), seed = hash(`survivor-${day}`);
  return { day, seed, hero: HERO_LIST[seed % HERO_LIST.length], mod: MOD_LIST[(seed >>> 8) % MOD_LIST.length] };
}

// The daily part a group night carries over the network: { day, mod } or null if malformed.
export function cleanDaily(v) {
  return v && typeof v.day === 'string' && /^\d{8}$/.test(v.day) && DAILY_MODS[v.mod] ? { day: v.day, mod: v.mod } : null;
}
