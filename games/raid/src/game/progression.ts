// Levels, XP and skill points. Pure formulas so the load-time plausibility check can
// recompute them exactly.

export const MAX_LEVEL = 60;
export const MAX_SKILL_RANK = 5;

/** Spell slots on the action bar. Slots 4 and 5 open with the level, so the early game keeps
 *  its pace and five spells arrive once there are skill points enough to fill them. */
export const SPELL_SLOTS = 5;
export const SLOT_LEVELS = [1, 1, 1, 6, 12] as const;
export function slotUnlocked(level: number, slot: number): boolean {
  return slot >= 0 && slot < SPELL_SLOTS && level >= SLOT_LEVELS[slot];
}
/** Short lock after any cast, so five spells cannot all go off in the same instant. */
export const CAST_LOCK = 0.35;

/** Total XP needed to reach `level`. */
export function xpForLevel(level: number): number {
  let total = 0;
  for (let i = 1; i < level; i++) total += Math.round(100 * Math.pow(i, 1.5));
  return total;
}

export function levelForXp(xp: number): number {
  let lvl = 1;
  while (lvl < MAX_LEVEL && xp >= xpForLevel(lvl + 1)) lvl++;
  return lvl;
}

/** Skill points earned in total up to `level`. */
export function totalSkillPoints(level: number): number {
  // 1 to start, 1 per level up, 1 bonus at 10, 20, 30 …
  return 1 + (level - 1) + Math.floor(level / 10);
}

export const DIFFICULTIES = ["Knappe", "Ritter", "Held", "Mumpitz-Albtraum"] as const;

/** Enemy and loot power of a mission; tier = position in the campaign (0..59 over three worlds). */
export function missionPower(tier: number, difficulty: number): number {
  return 5 + tier * 3 + difficulty * 25;
}

/** Highest mission tier (last mission of the third world). */
export const MAX_TIER = 59;

export const RARITY_POWER_BONUS = { common: 0, rare: 3, epic: 6, relic: 8 } as const;
export const POWER_VARIANCE = 2;

/** Highest item power obtainable on this difficulty, up to the hardest mission tier reached (see lootTierCap). */
export function maxItemPower(maxDifficulty: number, maxTier = 19): number {
  return missionPower(Math.min(MAX_TIER, maxTier), maxDifficulty) + RARITY_POWER_BONUS.relic + POWER_VARIANCE;
}

export function statMultiplier(power: number): number {
  return 1 + power / 25;
}

/**
 * Rough taler a mission pays out (enemies, chests, boss). Measured on the ten campaign maps
 * and used to price the merchant and the smith, so their costs grow with the income.
 */
export function missionIncome(tier: number, difficulty: number): number {
  return 550 * statMultiplier(missionPower(tier, difficulty)) * (1 + tier * 0.08) * (1 + difficulty * 0.4);
}
