// Relics (drafted after boss kills) and mutators ("Sünden-Katalog", picked before a run),
// plus the balancing rules they share. Pure data and math, so it runs in tests and on the host.
//
// Every percentage modifier is additive within its group:
//   final = base * (1 + sum of bonuses) * (1 - sum of handicaps)
// A positive mod value counts as a bonus, a negative one as a handicap. Bonuses never multiply
// with each other, so stacking relics grows power linearly, not exponentially.

export const CAPS = {
  cdr: 0.3, // cooldown reduction from items and relics together
  slow: 0.7, // no unit is ever slowed below 30 % of its speed
  lifesteal: 0.5,
  handicap: 0.6, // handicaps never take away more than 60 % of a value
};

export const MAX_RELICS = 6;
export const DRAFT_SIZE = 3;

// mods: percentage changes of hero values (see MOD_KEYS). Flat values are noted per key.
// Special effects that are not a plain number live in their own fields.
export const RELICS = {
  gral: { mods: { healTaken: -0.15 }, dmgToGold: 0.1 },
  ente: { mods: { cdr: 0.15 }, noAmbush: true },
  klammer: { mods: { aoe: -0.1 }, teleDelay: 0.5 },
  wurstbrot: { mods: { hp: 0.2, speed: -0.08 } },
  zahnstocher: { mods: { dmg: 0.2, hp: -0.1 } },
  pantoffel: { mods: { speed: 0.15, dmg: -0.05 } },
  ablassbrief: { mods: { gold: 0.25, xp: -0.1 } },
  kronkorken: { mods: { xp: 0.25, gold: -0.1 } },
  hufeisen: { mods: { atkSpeed: 0.2, manaCost: 0.15 } },
  weihwasser: { mods: { heal: 0.25, dmg: -0.08 } },
  kerze: { mods: { mpRegen: 0.4, hp: -0.08 } },
  kochtopf: { mods: { aoe: 0.15, manaCost: 0.1 } },
  topfdeckel: { mods: { dmgTaken: -0.12, speed: -0.06 } },
  bart: { mods: { cdr: 0.08, healTaken: -0.1 } },
  socke: { mods: { lifesteal: 0.08, armor: -0.1 } },
};

// cdr and lifesteal are flat additions (0.15 = 15 percentage points), everything else is a
// percentage of the base value. manaCost and dmgTaken: a bonus means "more", which is bad.
export const MOD_KEYS = ['dmg', 'atkSpeed', 'hp', 'armor', 'speed', 'mpRegen', 'heal', 'healTaken',
  'aoe', 'gold', 'xp', 'manaCost', 'dmgTaken', 'cdr', 'lifesteal'];

// 1-1-1 rule: at most one mutator per category. ablass raises the Ablass multiplier, which
// counts as a gold bonus.
export const MUTATOR_CATS = ['economy', 'mechanics', 'hero'];
export const MUTATORS = {
  // Its +20 % gold is the Ablass bonus itself, not an extra on top.
  inflation: { cat: 'economy', ablass: 0.2, inflation: 0.05, inflationEvery: 120, inflationMax: 0.5 },
  wucher: { cat: 'economy', ablass: 0.25, consumablePrice: 0.5 },
  // Zehnt, Verstimmt, Fastenzeit and Bußgang barely changed the wave a bot reached, so they pay less.
  zehnt: { cat: 'economy', ablass: 0.1, noRefund: true },
  verstimmt: { cat: 'mechanics', ablass: 0.15, mods: { xp: 0.25 }, teleRadius: 0.25 },
  hetzpredigt: { cat: 'mechanics', ablass: 0.2, creepSpeed: 0.15 },
  pestjahr: { cat: 'mechanics', ablass: 0.3, creepHp: 0.25 },
  laktose: { cat: 'hero', ablass: 0.2, healSlow: 1.5, draftSize: 4 },
  fastenzeit: { cat: 'hero', ablass: 0.15, mods: { hp: -0.15 } },
  bussgang: { cat: 'hero', ablass: 0.1, respawn: 0.5 },
};

// Keeps known mutators only, at most one per category (the first one wins).
export function validateMutators(list) {
  const out = [];
  const used = new Set();
  for (const k of Array.isArray(list) ? list : []) {
    const m = typeof k === 'string' && Object.hasOwn(MUTATORS, k) ? MUTATORS[k] : null;
    if (!m || used.has(m.cat)) continue;
    used.add(m.cat);
    out.push(k);
  }
  return out;
}

export function ablassOf(mutators) {
  return 1 + mutators.reduce((s, k) => s + (MUTATORS[k]?.ablass || 0), 0);
}

// Sums the relic and mutator mods of one hero into bonus and handicap totals.
export function sumMods(relics, mutators) {
  const bonus = {}, handicap = {};
  for (const k of MOD_KEYS) { bonus[k] = 0; handicap[k] = 0; }
  const add = (mods) => {
    for (const [k, v] of Object.entries(mods || {})) {
      if (v >= 0) bonus[k] += v; else handicap[k] -= v;
    }
  };
  for (const r of relics) add(RELICS[r]?.mods);
  for (const m of mutators) add(MUTATORS[m]?.mods);
  // The Ablass multiplier is a gold bonus in the same additive pool.
  bonus.gold += ablassOf(mutators) - 1;
  return { bonus, handicap };
}

// final = base * (1 + bonus) * (1 - handicap), handicap capped. extra: further bonuses of the
// same value from outside relics and mutators (items, auras), added to the same pool.
export function modMult(mods, key, extra = 0) {
  if (!mods) return 1 + extra;
  return (1 + (mods.bonus[key] || 0) + extra) * (1 - Math.min(CAPS.handicap, mods.handicap[key] || 0));
}

// Flat mods (cdr, lifesteal): bonus minus handicap, as percentage points.
export function modFlat(mods, key) {
  if (!mods) return 0;
  return (mods.bonus[key] || 0) - (mods.handicap[key] || 0);
}

export function relicFlag(relics, key) {
  let v = 0;
  for (const r of relics) if (RELICS[r]?.[key]) v = Math.max(v, Number(RELICS[r][key]));
  return v;
}

export function mutatorValue(mutators, key) {
  let v = 0;
  for (const m of mutators) if (MUTATORS[m]?.[key]) v = Math.max(v, Number(MUTATORS[m][key]));
  return v;
}

// Shop price with the economy mutators. infl: current inflation (0..inflationMax).
// bought: copies of this tome the buyer already owns; each one makes the next dearer by `rise`.
export function itemPrice(it, infl = 0, consumable = 0, bought = 0) {
  const c = it.kind === 'tome' || it.kind === 'potion' ? 1 + consumable : 1;
  const r = it.rise ? 1 + it.rise * bought : 1;
  return Math.round(it.cost * (1 + infl) * c * r);
}

// Random draft of relics the hero does not own yet.
export function draftRelics(owned, n, rng) {
  const pool = Object.keys(RELICS).filter((k) => !owned.includes(k));
  const out = [];
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  return out;
}
