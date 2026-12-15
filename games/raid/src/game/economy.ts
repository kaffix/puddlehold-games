// Merchant and smith. Prices follow what an area pays out, and wares follow the hardest story area
// the hero has reached, so both stay worth a visit through the whole story.

import type { Enchant, ItemInstance, ProfileData, Rarity } from "../save/schema";
import { ENCHANT_SLOTS, ITEMS, RELICS, dropPool, enchantsFor, type Slot } from "./content/items";
import { MISSIONS, MISSION_BY_ID, lootTierCap } from "./content/missions";
import { RARITY_POWER_BONUS, maxItemPower, missionIncome, missionPower } from "./progression";
import { INVENTORY_LIMIT, addCurrency, itemByUid, makeItem, nextShopSeed, rollItem, rollRarity, salvageValue } from "./profile";
import { mulberry32, pick, randInt, type Rng } from "./rng";

export const SLOTS: Slot[] = ["melee", "ranged", "armor"];
/** The mystery chest also gambles jewellery, as in Diablo 2. */
export const GAMBLE_SLOTS: Slot[] = [...SLOTS, "amulet", "ring"];
const RARITY_STEP: Rarity[] = ["common", "rare", "epic"];

export function maxEnchantLevel(r: Rarity): number {
  return r === "common" ? 1 : r === "rare" ? 2 : 3;
}

const round5 = (v: number) => Math.max(5, Math.round(v / 5) * 5);

// ---------- where the player stands ----------

// Secret missions are optional side trips with a lower tier; leaving one open must not pull
// prices, shop stock and loot power back down once the main campaign is won.
const MAIN_MISSIONS = MISSIONS.filter((m) => !m.secret);

/** The hardest story area the hero has set foot in (null before the story). */
export function storyFrontier(p: ProfileData): { area: string; tier: number } | null {
  const s = p.story;
  if (!s) return null;
  let best: { area: string; tier: number } | null = null;
  for (const area of [s.area, ...Object.keys(s.areas)]) {
    const tier = MISSION_BY_ID[`story.${area}`]?.tier;
    if (tier !== undefined && (!best || tier > best.tier)) best = { area, tier };
  }
  return best;
}

/**
 * What wares and prices are made for: the hardest story area reached, or for heroes of the old
 * campaign the next mission to beat on the highest unlocked difficulty, whichever is harder.
 */
export function frontier(p: ProfileData): { tier: number; difficulty: number; area?: string } {
  const d = p.maxDifficulty;
  const next = MAIN_MISSIONS.find((m) => {
    const done = p.missions[m.id];
    return !done?.completed || done.bestDifficulty < d;
  });
  const tier = (next ?? MAIN_MISSIONS[MAIN_MISSIONS.length - 1]).tier;
  const story = storyFrontier(p);
  return story && story.tier >= tier ? { tier: story.tier, difficulty: d, area: story.area } : { tier, difficulty: d };
}

export function frontierPower(p: ProfileData): number {
  const f = frontier(p);
  return missionPower(f.tier, f.difficulty);
}

/** Taler such an area is expected to pay out; the unit for all prices. */
export function income(p: ProfileData): number {
  const f = frontier(p);
  return missionIncome(f.tier, f.difficulty);
}

// ---------- visit counters (reset with each new visit, see newVisit in profile.ts) ----------

function counter(p: ProfileData, name: string): number {
  const f = p.campaignFlags.find((x) => x.startsWith(`${name}:`));
  return f ? Number(f.slice(name.length + 1)) || 0 : 0;
}

function bump(p: ProfileData, name: string) {
  const n = counter(p, name) + 1;
  p.campaignFlags = p.campaignFlags.filter((x) => !x.startsWith(`${name}:`));
  p.campaignFlags.push(`${name}:${n}`);
}

// ---------- merchant ----------

export type OfferKind = "shelf" | "deal" | "item";

export interface Offer {
  key: string;
  kind: OfferKind;
  price: number;
  item: ItemInstance;
}

const RARITY_PRICE: Record<Rarity, number> = { common: 0.15, rare: 0.35, epic: 0.9, relic: 1.5 };

export function itemPrice(p: ProfileData, it: ItemInstance): number {
  return round5(Math.max(salvageValue(it).taler * 3, income(p) * RARITY_PRICE[it.rarity]));
}

/** The deal of the day prefers the weapon type the hero is already using. */
function dealDef(p: ProfileData, rng: Rng, pool: string[]): string {
  const worn = [p.equipped.melee, p.equipped.ranged]
    .map((uid) => itemByUid(p, uid)?.def)
    .filter((d): d is string => !!d && pool.includes(d));
  if (worn.length && rng() < 0.6) return pick(rng, worn);
  return pick(rng, pool);
}

/**
 * Six wares: one melee weapon, one ranged weapon and one armour (all at least rare), the epic
 * deal of the day (20 % off) and two free picks. All of them have the power of the frontier.
 */
export function shopOffers(p: ProfileData): Offer[] {
  const rng = mulberry32(p.shopSeed);
  const { tier, difficulty } = frontier(p);
  // A scratch profile keeps uid generation off the real one until something is bought.
  const scratch = { ...p, itemCounter: 0 };
  const offers: Offer[] = [];
  const pool = dropPool(tier);
  for (const slot of SLOTS) {
    const def = pick(rng, pool.filter((d) => ITEMS[d].slot === slot));
    let rarity = rollRarity(rng, difficulty, 1);
    if (rarity === "common") rarity = "rare";
    const it = rollItem(scratch, rng, tier, difficulty, { def, rarity });
    offers.push({ key: slot, kind: "shelf", price: itemPrice(p, it), item: it });
  }
  const deal = rollItem(scratch, rng, tier, difficulty, { def: dealDef(p, rng, pool), rarity: "epic" });
  offers.push({ key: "deal", kind: "deal", price: round5(itemPrice(p, deal) * 0.8), item: deal });
  for (let i = 0; i < 2; i++) {
    const it = rollItem(scratch, rng, tier, difficulty, { rarityBonus: 1 });
    offers.push({ key: `item${i}`, kind: "item", price: itemPrice(p, it), item: it });
  }
  return offers;
}

export function purchased(p: ProfileData): string[] {
  return p.campaignFlags.filter((f) => f.startsWith(`bought:${p.shopSeed}:`)).map((f) => f.split(":")[2]);
}

export type BuyError = "sold" | "taler" | "splitter" | "bag" | "unknown" | "limit" | "nothing";

function bagFull(p: ProfileData) {
  return p.inventory.length >= INVENTORY_LIMIT;
}

/** Buys an item offer: price and item change together or not at all. */
export function buyItem(p: ProfileData, key: string): boolean {
  const offer = shopOffers(p).find((o) => o.key === key);
  if (!offer || purchased(p).includes(key)) return false;
  if (p.currency.taler < offer.price || bagFull(p)) return false;
  const it = makeItem(p, offer.item.def, offer.item.rarity, offer.item.power, offer.item.enchants);
  p.currency.taler -= offer.price;
  p.inventory.push(it);
  p.campaignFlags = p.campaignFlags.filter((f) => !f.startsWith("bought:") || f.startsWith(`bought:${p.shopSeed}:`));
  p.campaignFlags.push(`bought:${p.shopSeed}:${key}`);
  return true;
}

/** Fresh wares right away; each restock costs double until the next visit. */
export function restockPrice(p: ProfileData): number {
  return round5(income(p) * 0.08 * 2 ** counter(p, "restocks"));
}

export function restock(p: ProfileData): boolean {
  const price = restockPrice(p);
  if (p.currency.taler < price) return false;
  p.currency.taler -= price;
  p.shopSeed = nextShopSeed(p.shopSeed);
  p.campaignFlags = p.campaignFlags.filter((f) => !f.startsWith("bought:"));
  bump(p, "restocks");
  return true;
}

// Mystery chest (gamble): pick a slot, get a random item of at least rare quality.

export const GAMBLE_ODDS = { relic: 0.03, epic: 0.25 } as const;

export function gamblePrice(p: ProfileData): number {
  return round5(income(p) * 0.6 * (1 + 0.5 * counter(p, "gambles")));
}

export function openMysteryChest(p: ProfileData, slot: Slot): ItemInstance | null {
  const price = gamblePrice(p);
  if (p.currency.taler < price || bagFull(p)) return null;
  const n = counter(p, "gambles");
  // Seeded from the visit, so reloading the save does not give a new roll.
  const rng = mulberry32((p.shopSeed ^ Math.imul(n + 1, 0x9e3779b9) ^ (GAMBLE_SLOTS.indexOf(slot) + 1) * 7919) >>> 0);
  const { tier, difficulty } = frontier(p);
  const relics = RELICS.filter((d) => ITEMS[d].slot === slot);
  const r = rng();
  let it: ItemInstance;
  if (r < GAMBLE_ODDS.relic && relics.length) {
    it = rollItem(p, rng, tier, difficulty, { rarity: "relic", def: pick(rng, relics) });
  } else {
    const def = pick(rng, dropPool(tier).filter((d) => ITEMS[d].slot === slot));
    it = rollItem(p, rng, tier, difficulty, { def, rarity: r < GAMBLE_ODDS.relic + GAMBLE_ODDS.epic ? "epic" : "rare" });
  }
  p.currency.taler -= price;
  p.inventory.push(it);
  bump(p, "gambles");
  return it;
}

// Supplies: bought from the merchant, active until the next visit (a boss beaten or a camp freed).

export interface SupplyDef {
  id: string;
  icon: string;
  name: { de: string; en: string };
  desc: { de: string; en: string };
  price: number; // share of a mission's income
}

export const SUPPLIES: SupplyDef[] = [
  { id: "banner", icon: "icon_bannerCharge", name: { de: "Kriegsbanner", en: "War Banner" }, desc: { de: "+25 % Taler und Beute bis zum nächsten Endgegner oder Lager", en: "+25% thalers and loot until the next boss or camp" }, price: 0.3 },
  { id: "herbs", icon: "icon_herbHeal", name: { de: "Kräuterbeutel", en: "Herb Pouch" }, desc: { de: "Heiltrank lädt 30 % schneller", en: "Potion recharges 30% faster" }, price: 0.2 },
  { id: "quiver", icon: "icon_arrowRain", name: { de: "Voller Köcher", en: "Full Quiver" }, desc: { de: "30 Pfeile mehr im Köcher", en: "30 more arrows in your quiver" }, price: 0.1 },
];
export const SUPPLY_IDS = new Set(SUPPLIES.map((s) => s.id));

export function supplyPrice(p: ProfileData, id: string): number {
  const s = SUPPLIES.find((x) => x.id === id);
  return s ? round5(income(p) * s.price) : 0;
}

export function hasSupply(p: ProfileData, id: string): boolean {
  return !!p.supplies?.includes(id);
}

export function buySupply(p: ProfileData, id: string): boolean {
  if (!SUPPLY_IDS.has(id) || hasSupply(p, id)) return false;
  const price = supplyPrice(p, id);
  if (p.currency.taler < price) return false;
  p.currency.taler -= price;
  p.supplies = [...(p.supplies ?? []), id];
  return true;
}

/** Mumpitz shards for taler, a few per visit, so gold also feeds the smith. */
export const SHARDS_PER_VISIT = 3;

export function shardPrice(p: ProfileData): number {
  return round5(Math.max(150, income(p) * 0.3));
}

export function shardsLeft(p: ProfileData): number {
  return SHARDS_PER_VISIT - counter(p, "shardbuys");
}

export function buyShard(p: ProfileData): boolean {
  const price = shardPrice(p);
  if (shardsLeft(p) <= 0 || p.currency.taler < price) return false;
  p.currency.taler -= price;
  addCurrency(p, 0, 1);
  bump(p, "shardbuys");
  return true;
}

// ---------- smith ----------

export interface Cost {
  taler: number;
  splitter: number;
}

function afford(p: ProfileData, c: Cost) {
  return p.currency.taler >= c.taler && p.currency.splitter >= c.splitter;
}

function pay(p: ProfileData, c: Cost) {
  p.currency.taler -= c.taler;
  p.currency.splitter -= c.splitter;
}

/** Reforging lifts an item to the power the frontier's loot of that rarity would have. */
export function reforgeTarget(p: ProfileData, it: ItemInstance): number {
  return Math.min(maxItemPower(p.maxDifficulty, lootTierCap(p.missions, p.story)), frontierPower(p) + RARITY_POWER_BONUS[it.rarity]);
}

const REFORGE_RARITY: Record<Rarity, { taler: number; splitter: number }> = {
  common: { taler: 0.6, splitter: 0 },
  rare: { taler: 1, splitter: 1 },
  epic: { taler: 1.5, splitter: 2 },
  relic: { taler: 2, splitter: 3 },
};

export function reforgeCost(p: ProfileData, it: ItemInstance): Cost | null {
  const gap = reforgeTarget(p, it) - it.power;
  if (gap <= 0) return null;
  const r = REFORGE_RARITY[it.rarity];
  return { taler: round5(income(p) * 0.2 * r.taler * Math.min(2, Math.max(0.5, gap / 6))), splitter: r.splitter };
}

export function reforge(p: ProfileData, uid: string): boolean {
  const it = itemByUid(p, uid);
  const cost = it && reforgeCost(p, it);
  if (!it || !cost || !afford(p, cost)) return false;
  pay(p, cost);
  it.power = reforgeTarget(p, it);
  it.forge = (it.forge ?? 0) + 1;
  return true;
}

/** Raises one enchantment a level, up to what the rarity allows. */
export function empowerCost(p: ProfileData, it: ItemInstance, index: number): Cost | null {
  const e = it.enchants[index];
  if (!e || e.level >= maxEnchantLevel(it.rarity)) return null;
  return { taler: round5(income(p) * 0.1 * e.level), splitter: e.level };
}

export function empower(p: ProfileData, uid: string, index: number): boolean {
  const it = itemByUid(p, uid);
  const cost = it && empowerCost(p, it, index);
  if (!it || !cost || !afford(p, cost)) return false;
  pay(p, cost);
  it.enchants[index] = { ...it.enchants[index], level: it.enchants[index].level + 1 };
  return true;
}

/** Common → rare → epic: one more enchantment slot and the rarity's power bonus. */
export function ascendCost(p: ProfileData, it: ItemInstance): Cost | null {
  const step = RARITY_STEP.indexOf(it.rarity);
  if (step < 0 || step >= RARITY_STEP.length - 1) return null;
  return step === 0 ? { taler: round5(income(p) * 0.3), splitter: 2 } : { taler: round5(income(p) * 0.6), splitter: 4 };
}

export function ascend(p: ProfileData, uid: string, rng: Rng): boolean {
  const it = itemByUid(p, uid);
  const cost = it && ascendCost(p, it);
  if (!it || !cost || !afford(p, cost)) return false;
  pay(p, cost);
  const next = RARITY_STEP[RARITY_STEP.indexOf(it.rarity) + 1];
  it.power = Math.min(maxItemPower(p.maxDifficulty, lootTierCap(p.missions, p.story)), it.power + RARITY_POWER_BONUS[next] - RARITY_POWER_BONUS[it.rarity]);
  it.rarity = next;
  const taken = new Set(it.enchants.map((e) => e.id));
  const pool = enchantsFor(ITEMS[it.def].slot).filter((e) => !taken.has(e));
  while (it.enchants.length < ENCHANT_SLOTS[next] && pool.length) {
    it.enchants.push({ id: pool.splice(Math.floor(rng() * pool.length), 1)[0], level: 1 });
  }
  return true;
}

/**
 * Reforging an enchantment: one shard shows three offers, the player keeps one of them or the
 * old enchantment. The offers are saved, so closing the game does not lose the shard.
 */
export function startEnchantChoice(p: ProfileData, uid: string, index: number, rng: Rng): boolean {
  const it = itemByUid(p, uid);
  if (!it || !it.enchants[index] || p.currency.splitter < 1) return false;
  const others = new Set(it.enchants.filter((_, i) => i !== index).map((e) => e.id));
  const pool = enchantsFor(ITEMS[it.def].slot).filter((e) => !others.has(e) && e !== it.enchants[index].id);
  const options: Enchant[] = [];
  while (options.length < 3 && pool.length) {
    const id = pool.splice(Math.floor(rng() * pool.length), 1)[0];
    options.push({ id, level: randInt(rng, 1, maxEnchantLevel(it.rarity)) });
  }
  if (!options.length) return false;
  p.currency.splitter--;
  p.enchantChoice = { uid, index, options };
  return true;
}

/** Takes offer `pick` (0..2), or keeps the old enchantment with -1. */
export function finishEnchantChoice(p: ProfileData, pickIdx: number): boolean {
  const c = p.enchantChoice;
  if (!c) return false;
  p.enchantChoice = null;
  const it = itemByUid(p, c.uid);
  const opt = c.options[pickIdx];
  if (!it || !opt || !it.enchants[c.index]) return pickIdx < 0;
  it.enchants[c.index] = { ...opt };
  return true;
}
