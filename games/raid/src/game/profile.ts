// Pure operations on a profile. Every change of value goes through here, so the save
// service can persist it right after (see GameState.commit).

import type { Attrs, Equipped, ItemInstance, ProfileData, Rarity, SharedStash } from "../save/schema";
import { BASE_ATTR, ENCHANT_SLOTS, EQUIP_SLOTS, ITEMS, enchantsFor, dropPool, requirement, slotKind, type EquipSlot, type Slot } from "./content/items";
import { MASTER_POINTS, SPELLS, SPELL_LIST, treePoints } from "./content/spells";
import { spellMods } from "./content/spellmods";
import { FINAL_MISSION, MISSIONS, MISSION_BY_ID, SCRAP_GOAL, SCRAPS_NEEDED, type WorldId } from "./content/missions";
import {
  MAX_LEVEL,
  MAX_SKILL_RANK,
  POWER_VARIANCE,
  RARITY_POWER_BONUS,
  levelForXp,
  missionPower,
  totalSkillPoints,
  xpForLevel,
  SPELL_SLOTS,
  slotUnlocked,
} from "./progression";
import { pick, randInt, uuid, type Rng } from "./rng";

export const MAX_CURRENCY = 9_999_999;
/** Bag places: every item takes one, whatever it is. */
export const INVENTORY_LIMIT = 150;
/** The hero's own chest compartment and the one all heroes share. */
export const STASH_LIMIT = 200;
export const SHARED_LIMIT = 200;
/** Charms only work from the bag, and only the best few at once. */
export const ACTIVE_CHARMS = 3;
/** Attribute points per level gained, as in Diablo 2. */
export const ATTR_PER_LEVEL = 5;
export const ATTR_KEYS = ["str", "dex", "vit", "spi"] as const;
export type AttrKey = (typeof ATTR_KEYS)[number];

export function emptyEquipped(): Equipped {
  return { melee: null, ranged: null, armor: null, head: null, hands: null, belt: null, feet: null, amulet: null, ring1: null, ring2: null };
}

/** Flags that only live for one merchant visit (until the next won mission). */
export const VISIT_FLAG = /^(gambles|restocks|shardbuys):/;

export function nextShopSeed(seed: number): number {
  return (seed * 1664525 + 1013904223) >>> 0;
}

export function newProfile(name: string, look = "lancelot", seed = (Math.random() * 2 ** 32) >>> 0): ProfileData {
  const p: ProfileData = {
    profileId: uuid(),
    name: name.trim().slice(0, 20) || "Held",
    look,
    createdAt: Date.now(),
    playtimeSec: 0,
    level: 1,
    xp: 0,
    skillPoints: totalSkillPoints(1),
    skills: {},
    loadout: Array(SPELL_SLOTS).fill(null),
    currency: { taler: 0, splitter: 0 },
    inventory: [],
    equipped: emptyEquipped(),
    attrs: { str: 0, dex: 0, vit: 0, spi: 0 },
    stash: [],
    missions: {},
    campaignFlags: [],
    maxDifficulty: 0,
    missionState: null,
    stats: { kills: 0, deaths: 0, chests: 0, secrets: 0 },
    shopSeed: seed,
    itemCounter: 0,
  };
  const starter: [string, EquipSlot][] = [
    ["weapon.sword.short", "melee"],
    ["ranged.bow.hunting", "ranged"],
    ["armor.leather", "armor"],
  ];
  for (const [def, slot] of starter) {
    const it = makeItem(p, def, "common", 5, []);
    p.inventory.push(it);
    p.equipped[slot] = it.uid;
  }
  return p;
}

export function makeItem(p: ProfileData, def: string, rarity: Rarity, power: number, enchants: ItemInstance["enchants"]): ItemInstance {
  p.itemCounter++;
  return { uid: `${p.itemCounter.toString(36)}-${uuid().slice(0, 8)}`, def, rarity, power, enchants };
}

// ---------- XP and skills ----------

export interface XpResult {
  levelsGained: number;
}

export function addXp(p: ProfileData, amount: number): XpResult {
  if (amount <= 0 || p.level >= MAX_LEVEL) return { levelsGained: 0 };
  const before = p.level;
  p.xp = Math.min(p.xp + Math.round(amount), xpForLevel(MAX_LEVEL));
  p.level = levelForXp(p.xp);
  p.skillPoints += totalSkillPoints(p.level) - totalSkillPoints(before);
  return { levelsGained: p.level - before };
}

export function spentPoints(p: ProfileData): number {
  return Object.values(p.skills).reduce((a, b) => a + b, 0);
}

export type LearnError = "unknown" | "level" | "parent" | "tree" | "master" | "points" | "max";

/**
 * Tree rules: the row opens with the hero level, one rank in a parent field unlocks a field,
 * and a masterpiece needs MASTER_POINTS in its tree and is the hero's only one.
 */
export function canLearn(p: ProfileData, spellId: string): LearnError | null {
  const def = SPELLS[spellId];
  if (!def) return "unknown";
  const rank = p.skills[spellId] ?? 0;
  if (rank >= MAX_SKILL_RANK) return "max";
  if (!rank) {
    if (p.level < def.reqLevel) return "level";
    if (def.parents.length && !def.parents.some((id) => (p.skills[id] ?? 0) > 0)) return "parent";
    if (def.kind === "master") {
      if (treePoints(p.skills, def.cat) < MASTER_POINTS) return "tree";
      if (SPELL_LIST.some((d) => d.kind === "master" && d.id !== spellId && (p.skills[d.id] ?? 0) > 0)) return "master";
    }
  }
  if (p.skillPoints < 1) return "points";
  return null;
}

export function learn(p: ProfileData, spellId: string): boolean {
  if (canLearn(p, spellId)) return false;
  p.skills[spellId] = (p.skills[spellId] ?? 0) + 1;
  p.skillPoints--;
  // A freshly learned skill goes into the first empty slot (talents need no slot).
  if (p.skills[spellId] === 1 && SPELLS[spellId].kind !== "talent") {
    const free = p.loadout.findIndex((x, i) => x === null && slotUnlocked(p.level, i));
    if (free >= 0 && !p.loadout.includes(spellId)) p.loadout[free] = spellId;
  }
  return true;
}

/** Free respec: all points back, loadout cleared. Classless play should invite experiments. */
export function respec(p: ProfileData) {
  p.skillPoints += spentPoints(p);
  p.skills = {};
  p.spellMods = {};
  p.loadout = Array(SPELL_SLOTS).fill(null);
}

/** Picks the rank-5 variant of a spell (0 or 1); only once the spell is at the top rank. */
export function setSpellMod(p: ProfileData, spellId: string, mod: 0 | 1): boolean {
  if ((p.skills[spellId] ?? 0) < MAX_SKILL_RANK || !SPELLS[spellId] || !spellMods(SPELLS[spellId])) return false;
  (p.spellMods ??= {})[spellId] = mod;
  return true;
}

export function setLoadout(p: ProfileData, slot: number, spellId: string | null) {
  if (!slotUnlocked(p.level, slot)) return;
  if (spellId !== null && (!p.skills[spellId] || SPELLS[spellId]?.kind === "talent")) return;
  const other = spellId ? p.loadout.indexOf(spellId) : -1;
  if (other >= 0) p.loadout[other] = p.loadout[slot];
  p.loadout[slot] = spellId;
}

// ---------- items ----------

export function itemByUid(p: ProfileData, uid: string | null): ItemInstance | undefined {
  return uid ? p.inventory.find((i) => i.uid === uid) : undefined;
}

/** Where an item is worn, or null. */
export function wornAt(p: ProfileData, uid: string): EquipSlot | null {
  for (const s of EQUIP_SLOTS) if (p.equipped[s] === uid) return s;
  return null;
}

export function isEquipped(p: ProfileData, uid: string) {
  return wornAt(p, uid) !== null;
}

/** Whether the hired retainer carries this item (the hero cannot wear, share or scrap it). */
export function isCarried(p: ProfileData, uid: string) {
  return !!p.follower && (p.follower.weapon === uid || p.follower.armor === uid);
}

// ---------- attributes ----------

export function attrsOf(p: ProfileData): Attrs {
  return (p.attrs ??= { str: 0, dex: 0, vit: 0, spi: 0 });
}

export function attrPointsTotal(level: number): number {
  return ATTR_PER_LEVEL * (level - 1);
}

export function freeAttrPoints(p: ProfileData): number {
  const a = attrsOf(p);
  return attrPointsTotal(p.level) - (a.str + a.dex + a.vit + a.spi);
}

export function addAttr(p: ProfileData, k: AttrKey, n = 1): boolean {
  const add = Math.min(n, freeAttrPoints(p));
  if (add <= 0) return false;
  attrsOf(p)[k] += add;
  return true;
}

/** Free reset, like the spell tree: trying things out should cost nothing. */
export function resetAttrs(p: ProfileData) {
  p.attrs = { str: 0, dex: 0, vit: 0, spi: 0 };
}

/** Strength and dexterity from points and from what is worn (without the item itself). */
export function wearAttrs(p: ProfileData, except?: string): { str: number; dex: number } {
  const a = attrsOf(p);
  let str = BASE_ATTR + a.str;
  let dex = BASE_ATTR + a.dex;
  for (const s of EQUIP_SLOTS) {
    const it = itemByUid(p, p.equipped[s]);
    if (!it || it.uid === except) continue;
    for (const e of it.enchants) {
      if (e.id === "ench.str") str += e.level * 3;
      if (e.id === "ench.dex") dex += e.level * 3;
    }
  }
  for (const it of activeCharms(p)) for (const e of it.enchants) {
    if (e.id === "ench.str") str += e.level * 3;
    if (e.id === "ench.dex") dex += e.level * 3;
  }
  return { str, dex };
}

/** What the hero lacks to wear an item: null when it fits. */
export function missingFor(p: ProfileData, it: ItemInstance): { str: number; dex: number } | null {
  const req = requirement(it.def, it.power);
  const have = wearAttrs(p, it.uid);
  const str = Math.max(0, req.str - have.str);
  const dex = Math.max(0, req.dex - have.dex);
  return str || dex ? { str, dex } : null;
}

/** The place an item goes to: its own, for rings the free one (else the first). */
export function targetSlot(p: ProfileData, it: ItemInstance, want?: EquipSlot): EquipSlot | null {
  const kind = ITEMS[it.def]?.slot;
  if (!kind || kind === "charm") return null;
  if (want && slotKind(want) === kind) return want;
  if (kind === "ring") return !p.equipped.ring1 ? "ring1" : !p.equipped.ring2 ? "ring2" : "ring1";
  return kind as EquipSlot;
}

export function equip(p: ProfileData, uid: string, want?: EquipSlot): boolean {
  const it = itemByUid(p, uid);
  if (!it || !ITEMS[it.def] || isCarried(p, uid)) return false;
  const slot = targetSlot(p, it, want);
  if (!slot || missingFor(p, it)) return false;
  const was = wornAt(p, uid);
  if (was) p.equipped[was] = was !== slot ? p.equipped[slot] : null;
  p.equipped[slot] = uid;
  return true;
}

export function unequip(p: ProfileData, slot: EquipSlot) {
  p.equipped[slot] = null;
}

/** The best few charms in the bag work (rarity first, then level). */
export function activeCharms(p: ProfileData): ItemInstance[] {
  const order: Record<Rarity, number> = { relic: 3, epic: 2, rare: 1, common: 0 };
  return p.inventory
    .filter((i) => ITEMS[i.def]?.slot === "charm")
    .sort((a, b) => order[b.rarity] - order[a.rarity] || b.power - a.power || b.enchants.length - a.enchants.length)
    .slice(0, ACTIVE_CHARMS);
}

const KIND_ORDER: Slot[] = ["melee", "ranged", "armor", "head", "hands", "belt", "feet", "amulet", "ring", "charm"];
const RARITY_ORDER: Record<Rarity, number> = { relic: 0, epic: 1, rare: 2, common: 3 };

/** Packs a list by kind, then rarity, then level (the bag's and the chest's sort button). */
export function sortItems(items: ItemInstance[]) {
  const k = (it: ItemInstance) => KIND_ORDER.indexOf(ITEMS[it.def]?.slot ?? "charm");
  items.sort((a, b) => k(a) - k(b) || RARITY_ORDER[a.rarity] - RARITY_ORDER[b.rarity] || b.power - a.power);
}

// ---------- treasure chest ----------

export function stashOf(p: ProfileData): ItemInstance[] {
  return (p.stash ??= []);
}

/** Bag to the hero's own compartment. Worn items stay on the hero. */
export function toStash(p: ProfileData, uid: string): boolean {
  if (isEquipped(p, uid) || stashOf(p).length >= STASH_LIMIT) return false;
  const i = p.inventory.findIndex((x) => x.uid === uid);
  if (i < 0) return false;
  stashOf(p).push(...p.inventory.splice(i, 1));
  return true;
}

export function fromStash(p: ProfileData, uid: string): boolean {
  const st = stashOf(p);
  const i = st.findIndex((x) => x.uid === uid);
  if (i < 0 || p.inventory.length >= INVENTORY_LIMIT) return false;
  p.inventory.push(...st.splice(i, 1));
  return true;
}

/** Bag to the compartment all heroes share; the shared copy gets a new version. */
export function toShared(p: ProfileData, sh: SharedStash, uid: string): boolean {
  if (isEquipped(p, uid) || isCarried(p, uid) || sh.items.length >= SHARED_LIMIT) return false;
  const i = p.inventory.findIndex((x) => x.uid === uid);
  if (i < 0) return false;
  sh.items.push(...p.inventory.splice(i, 1));
  sh.v++;
  return true;
}

export function fromShared(p: ProfileData, sh: SharedStash, uid: string): boolean {
  const i = sh.items.findIndex((x) => x.uid === uid);
  if (i < 0 || p.inventory.length >= INVENTORY_LIMIT) return false;
  if (p.inventory.some((x) => x.uid === uid) || stashOf(p).some((x) => x.uid === uid)) return false;
  p.inventory.push(...sh.items.splice(i, 1));
  sh.v++;
  return true;
}

/**
 * The shared compartment after loading a hero: the newest copy wins, and an item lying in it is
 * taken out of this hero's bag and compartment (an older backup must not double it).
 */
export function settleShared(p: ProfileData, copies: (SharedStash | undefined)[]): SharedStash {
  let best: SharedStash = { v: 0, items: [] };
  for (const c of copies) if (c && c.v > best.v) best = c;
  const sh = structuredClone(best);
  const inShared = new Set(sh.items.map((i) => i.uid));
  if (inShared.size) {
    p.inventory = p.inventory.filter((i) => !inShared.has(i.uid) || isEquipped(p, i.uid));
    p.stash = stashOf(p).filter((i) => !inShared.has(i.uid));
    // Worn items stay on the hero; the shared copy gives them up instead.
    const worn = new Set(EQUIP_SLOTS.map((s) => p.equipped[s]).filter(Boolean));
    if (sh.items.some((i) => worn.has(i.uid))) {
      sh.items = sh.items.filter((i) => !worn.has(i.uid));
      sh.v++;
    }
  }
  p.shared = sh;
  return sh;
}

export function salvageValue(it: ItemInstance): { taler: number; splitter: number } {
  const base = { common: 6, rare: 18, epic: 45, relic: 90 }[it.rarity];
  // About every third rare item yields a shard too. Fixed per item, so the button can show it.
  let hash = 0;
  for (const ch of it.uid) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const rareShard = it.rarity === "rare" && hash % 10 < 3 ? 1 : 0;
  return {
    taler: Math.round(base + it.power * (it.rarity === "common" ? 0.6 : 1.2)),
    splitter: it.rarity === "epic" ? 1 : it.rarity === "relic" ? 2 : rareShard,
  };
}

/** Scraps an item for currency. Removing the item and paying out happen together. */
export function salvage(p: ProfileData, uid: string): boolean {
  if (isEquipped(p, uid) || isCarried(p, uid)) return false;
  const idx = p.inventory.findIndex((i) => i.uid === uid);
  if (idx < 0) return false;
  const v = salvageValue(p.inventory[idx]);
  p.inventory.splice(idx, 1);
  addCurrency(p, v.taler, v.splitter);
  return true;
}

export function addCurrency(p: ProfileData, taler: number, splitter = 0) {
  p.currency.taler = Math.max(0, Math.min(MAX_CURRENCY, p.currency.taler + Math.round(taler)));
  p.currency.splitter = Math.max(0, Math.min(MAX_CURRENCY, p.currency.splitter + Math.round(splitter)));
}

export function addItem(p: ProfileData, it: ItemInstance): boolean {
  if (p.inventory.length >= INVENTORY_LIMIT) {
    // Full bag: the item is scrapped on the spot instead of being lost.
    const v = salvageValue(it);
    addCurrency(p, v.taler, v.splitter);
    return false;
  }
  p.inventory.push(it);
  return true;
}

// ---------- loot ----------

export function rollRarity(rng: Rng, difficulty: number, bonus = 0): Rarity {
  const r = rng();
  const epic = 0.03 + difficulty * 0.03 + bonus * 0.03;
  const rare = 0.2 + difficulty * 0.05 + bonus * 0.08;
  if (r < epic) return "epic";
  if (r < epic + rare) return "rare";
  return "common";
}

export function rollItem(
  p: ProfileData,
  rng: Rng,
  tier: number,
  difficulty: number,
  opts: { rarity?: Rarity; def?: string; rarityBonus?: number } = {},
): ItemInstance {
  const rarity = opts.rarity ?? rollRarity(rng, difficulty, opts.rarityBonus ?? 0);
  // Items of the new worlds drop from their tiers on (tiers 20..39 Sultanate, 40..59 Shogunate).
  const def = opts.def ?? pick(rng, dropPool(tier));
  const slot = ITEMS[def].slot;
  const power = Math.max(
    1,
    missionPower(tier, difficulty) + RARITY_POWER_BONUS[rarity] + randInt(rng, -POWER_VARIANCE, POWER_VARIANCE),
  );
  const pool = enchantsFor(slot);
  const enchants: ItemInstance["enchants"] = [];
  const n = ENCHANT_SLOTS[rarity];
  while (enchants.length < n && pool.length) {
    const id = pool.splice(Math.floor(rng() * pool.length), 1)[0];
    const level = rarity === "common" ? 1 : randInt(rng, 1, rarity === "rare" ? 2 : 3);
    enchants.push({ id, level });
  }
  return makeItem(p, def, rarity, power, enchants);
}

// ---------- missions ----------

export function highestTier(p: ProfileData): number {
  let t = 0;
  for (const [id, m] of Object.entries(p.missions)) {
    if (m.completed && MISSION_BY_ID[id]) t = Math.max(t, MISSION_BY_ID[id].tier);
  }
  return t;
}

/** Whether a mission has been won on this difficulty or a harder one. */
export function missionDone(p: ProfileData, missionId: string, difficulty = 0): boolean {
  const prog = p.missions[missionId];
  return !!prog?.completed && prog.bestDifficulty >= difficulty;
}

/**
 * Each difficulty is its own campaign run: on Ritter the missions open one by one again,
 * starting at the first. A mission already won on this difficulty stays open.
 */
export function missionUnlocked(p: ProfileData, missionId: string, difficulty = 0): boolean {
  const m = MISSION_BY_ID[missionId];
  if (!m || difficulty > p.maxDifficulty) return false;
  if (missionDone(p, missionId, difficulty)) return true;
  if (m.secret) return scrapsFound(p, m.world) >= SCRAPS_NEEDED;
  if (!m.requires) return true;
  // A new world opens once the world before was won on any difficulty.
  const entry = MISSION_BY_ID[m.requires]?.world !== m.world;
  return missionDone(p, m.requires, entry ? 0 : difficulty);
}

/** Map scraps found in a world's missions (one per mission at most). */
export function scrapsFound(p: ProfileData, world: WorldId): number {
  return MISSIONS.filter((m) => m.world === world && p.missions[m.id]?.sideGoals.includes(SCRAP_GOAL)).length;
}

/** The next mission to play on a difficulty: the first open one not yet won there. */
export function nextMission(p: ProfileData, difficulty: number): string {
  return (MISSIONS.find((m) => missionUnlocked(p, m.id, difficulty) && !missionDone(p, m.id, difficulty)) ?? MISSIONS[MISSIONS.length - 1]).id;
}

/** Books a won mission. Returns true when it unlocked the next difficulty. */
export function completeMission(p: ProfileData, missionId: string, difficulty: number, sideGoals: string[]): boolean {
  const m = MISSION_BY_ID[missionId];
  if (!m) return false;
  const prev = p.missions[missionId];
  p.missions[missionId] = {
    completed: true,
    bestDifficulty: Math.max(prev?.bestDifficulty ?? 0, difficulty),
    sideGoals: [...new Set([...(prev?.sideGoals ?? []), ...sideGoals])],
  };
  if (!p.campaignFlags.includes(m.flag)) p.campaignFlags.push(m.flag);
  // Beating the final boss on a difficulty unlocks the next one.
  // Hero, gear and level carry over; the campaign starts again at mission 1 on it.
  const unlocked = m.id === FINAL_MISSION && difficulty === p.maxDifficulty && p.maxDifficulty < 3;
  if (unlocked) p.maxDifficulty++;
  p.missionState = null;
  newVisit(p);
  p.enchantChoice = null;
  return unlocked;
}

/**
 * A new merchant visit: fresh wares, the counters for restocks, mystery chests and shards start
 * over, and packed supplies are used up. After a won mission; in the story after a boss or a camp.
 */
export function newVisit(p: ProfileData) {
  p.shopSeed = nextShopSeed(p.shopSeed);
  p.campaignFlags = p.campaignFlags.filter((f) => !VISIT_FLAG.test(f));
  p.supplies = [];
}
