// Item definitions. Saves store only the id, so balance patches never break saves.

import type { Rarity } from "../../save/schema";

/** Item kinds. "armor" is the chest piece; a charm works from the bag and is never worn. */
export type Slot = "melee" | "ranged" | "armor" | "head" | "hands" | "belt" | "feet" | "amulet" | "ring" | "charm";
/** The ten places on the hero (two rings, as in Diablo 2). */
export type EquipSlot = "melee" | "ranged" | "armor" | "head" | "hands" | "belt" | "feet" | "amulet" | "ring1" | "ring2";
export const EQUIP_SLOTS: EquipSlot[] = ["melee", "ranged", "armor", "head", "hands", "belt", "feet", "amulet", "ring1", "ring2"];
/** Which item kind fits a place. */
export function slotKind(s: EquipSlot): Slot {
  return s === "ring1" || s === "ring2" ? "ring" : s;
}

export interface MeleeDef {
  slot: "melee";
  id: string;
  name: { de: string; en: string };
  damage: number;
  speed: number; // attacks per second
  range: number;
  arc: number; // degrees
  knockback: number;
  color: string;
  relic?: string; // relic special effect
  world?: number; // drops only from this world on (1 when missing)
}
export interface RangedDef {
  slot: "ranged";
  id: string;
  name: { de: string; en: string };
  damage: number;
  speed: number;
  pierce: number;
  projectileSpeed: number;
  color: string;
  relic?: string;
  world?: number;
}
export interface ArmorDef {
  slot: "armor";
  id: string;
  name: { de: string; en: string };
  health: number;
  reduction: number; // 0..1
  moveSpeed: number; // factor bonus, e.g. 0.05
  cooldown: number; // cooldown reduction 0..1
  dodgeCooldown: number;
  color: string;
  relic?: string;
  world?: number;
}
/** Head, hands, belt, feet, jewellery and charms: small base values, the rest comes from properties. */
export interface GearDef {
  slot: "head" | "hands" | "belt" | "feet" | "amulet" | "ring" | "charm";
  id: string;
  name: { de: string; en: string };
  health?: number; // scaled by item power like armour health
  reduction?: number;
  moveSpeed?: number;
  dodgeCooldown?: number;
  attackSpeed?: number; // both weapons
  crit?: number; // chance 0..1
  cooldown?: number;
  potion?: number; // potion heals that much more and recharges that much faster
  color: string;
  relic?: string;
  world?: number;
  /** Festival keepsake: never drops, only won while its festival runs (festivals.ts). */
  festival?: boolean;
}
export type ItemDef = MeleeDef | RangedDef | ArmorDef | GearDef;

const melee: MeleeDef[] = [
  { slot: "melee", id: "weapon.sword.short", name: { de: "Kurzschwert", en: "Short Sword" }, damage: 10, speed: 1.6, range: 2.3, arc: 110, knockback: 0.4, color: "#c9ced6" },
  { slot: "melee", id: "weapon.axe.hand", name: { de: "Handaxt", en: "Hand Axe" }, damage: 14, speed: 1.25, range: 2.3, arc: 120, knockback: 0.6, color: "#a7a39b" },
  { slot: "melee", id: "weapon.hammer.war", name: { de: "Kriegshammer", en: "War Hammer" }, damage: 26, speed: 0.75, range: 2.5, arc: 140, knockback: 1.6, color: "#7c7f86" },
  { slot: "melee", id: "weapon.dagger.twin", name: { de: "Zwillingsdolche", en: "Twin Daggers" }, damage: 6, speed: 2.8, range: 1.8, arc: 80, knockback: 0.1, color: "#d8dde5" },
  { slot: "melee", id: "weapon.spear.long", name: { de: "Langspeer", en: "Long Spear" }, damage: 12, speed: 1.3, range: 3.4, arc: 45, knockback: 0.8, color: "#b48a55" },
  { slot: "melee", id: "weapon.scythe.field", name: { de: "Feldsense", en: "Field Scythe" }, damage: 13, speed: 1.15, range: 2.9, arc: 200, knockback: 0.5, color: "#9aa0a8" },
  { slot: "melee", id: "weapon.sword.vogt", name: { de: "Zehntklinge", en: "Tithe Blade" }, damage: 13, speed: 1.6, range: 2.4, arc: 115, knockback: 0.5, color: "#e3c25a", relic: "leech" },
  { slot: "melee", id: "weapon.hammer.millstone", name: { de: "Mühlstein-Hammer", en: "Millstone Hammer" }, damage: 30, speed: 0.7, range: 2.6, arc: 160, knockback: 2.2, color: "#8c8270", relic: "quake" },
  // the Sultanate
  { slot: "melee", id: "weapon.sword.scimitar", name: { de: "Krummsäbel", en: "Scimitar" }, damage: 12, speed: 1.75, range: 2.4, arc: 130, knockback: 0.4, color: "#e2e6ec", world: 2 },
  { slot: "melee", id: "weapon.dagger.jambiya", name: { de: "Krummdolche", en: "Curved Daggers" }, damage: 7, speed: 3.0, range: 1.8, arc: 90, knockback: 0.1, color: "#e8c36a", world: 2 },
  { slot: "melee", id: "weapon.sword.corsair", name: { de: "Einbeins Entermesser", en: "Peg-Leg's Cutlass" }, damage: 14, speed: 1.7, range: 2.4, arc: 125, knockback: 0.5, color: "#c9b06a", relic: "plunder", world: 2 },
  { slot: "melee", id: "weapon.dagger.lamp", name: { de: "Pfennigfuchs' Brieföffner", en: "Penny-Pincher's Letter Openers" }, damage: 8, speed: 3.0, range: 1.9, arc: 90, knockback: 0.2, color: "#ffd43a", relic: "every3", world: 2 },
  // the Shogunate
  { slot: "melee", id: "weapon.sword.katana", name: { de: "Katana", en: "Katana" }, damage: 15, speed: 1.55, range: 2.6, arc: 120, knockback: 0.5, color: "#eef2f6", world: 3 },
  { slot: "melee", id: "weapon.spear.naginata", name: { de: "Naginata", en: "Naginata" }, damage: 14, speed: 1.25, range: 3.5, arc: 70, knockback: 0.8, color: "#c8352e", world: 3 },
  { slot: "melee", id: "weapon.hammer.kanabo", name: { de: "Hitzkopfs Schmiedehammer", en: "Hothead's Forge Hammer" }, damage: 32, speed: 0.7, range: 2.6, arc: 160, knockback: 2.2, color: "#ff6a1a", relic: "ember", world: 3 },
  { slot: "melee", id: "weapon.spear.benkei", name: { de: "Benkeis Naginata", en: "Benkei's Naginata" }, damage: 16, speed: 1.3, range: 3.6, arc: 75, knockback: 1, color: "#8a2a2a", relic: "sweep", world: 3 },
  { slot: "melee", id: "weapon.sword.moon", name: { de: "Mondklinge", en: "Moon Blade" }, damage: 17, speed: 1.6, range: 2.6, arc: 125, knockback: 0.5, color: "#a8b8ff", relic: "wave", world: 3 },
];

const ranged: RangedDef[] = [
  { slot: "ranged", id: "ranged.bow.hunting", name: { de: "Jagdbogen", en: "Hunting Bow" }, damage: 9, speed: 1.3, pierce: 0, projectileSpeed: 26, color: "#8a5a2b" },
  { slot: "ranged", id: "ranged.bow.short", name: { de: "Kurzbogen", en: "Short Bow" }, damage: 6, speed: 2.2, pierce: 0, projectileSpeed: 24, color: "#9b6b36" },
  { slot: "ranged", id: "ranged.crossbow.heavy", name: { de: "Schwere Armbrust", en: "Heavy Crossbow" }, damage: 20, speed: 0.6, pierce: 2, projectileSpeed: 34, color: "#5e4a35" },
  { slot: "ranged", id: "ranged.bow.puddle", name: { de: "Pfützenbogen", en: "Puddle Bow" }, damage: 11, speed: 1.4, pierce: 1, projectileSpeed: 28, color: "#4f8fb8", relic: "splash" },
  { slot: "ranged", id: "ranged.bow.composite", name: { de: "Reiterbogen", en: "Composite Bow" }, damage: 10, speed: 1.5, pierce: 0, projectileSpeed: 28, color: "#a8642a", world: 2 },
  { slot: "ranged", id: "ranged.bow.lamp", name: { de: "Gauklerbogen", en: "Conjurer's Bow" }, damage: 12, speed: 1.4, pierce: 1, projectileSpeed: 30, color: "#5aa0ff", relic: "ricochet", world: 2 },
  { slot: "ranged", id: "ranged.bow.yumi", name: { de: "Yumi-Langbogen", en: "Yumi Longbow" }, damage: 12, speed: 1.2, pierce: 1, projectileSpeed: 32, color: "#3a2210", world: 3 },
];

const armor: ArmorDef[] = [
  { slot: "armor", id: "armor.leather", name: { de: "Lederwams", en: "Leather Jerkin" }, health: 20, reduction: 0.05, moveSpeed: 0.05, cooldown: 0, dodgeCooldown: 0, color: "#7a5333" },
  { slot: "armor", id: "armor.chain", name: { de: "Kettenhemd", en: "Chain Mail" }, health: 40, reduction: 0.12, moveSpeed: 0, cooldown: 0, dodgeCooldown: 0, color: "#8e949c" },
  { slot: "armor", id: "armor.plate", name: { de: "Plattenpanzer", en: "Plate Armour" }, health: 60, reduction: 0.22, moveSpeed: -0.1, cooldown: 0, dodgeCooldown: 0, color: "#b7bcc4" },
  { slot: "armor", id: "armor.robe", name: { de: "Magierrobe", en: "Mage Robe" }, health: 15, reduction: 0.03, moveSpeed: 0.03, cooldown: 0.15, dodgeCooldown: 0, color: "#4b3f7a" },
  { slot: "armor", id: "armor.cloak", name: { de: "Späherumhang", en: "Scout's Cloak" }, health: 25, reduction: 0.06, moveSpeed: 0.08, cooldown: 0, dodgeCooldown: 0.3, color: "#3f5b45" },
  { slot: "armor", id: "armor.usurper", name: { de: "Rüstung des Schwarzen Ritters", en: "The Black Knight's Armour" }, health: 70, reduction: 0.25, moveSpeed: 0, cooldown: 0.1, dodgeCooldown: 0.1, color: "#5a1f2a", relic: "thorns" },
  { slot: "armor", id: "armor.turban", name: { de: "Wüstenrobe", en: "Desert Robe" }, health: 30, reduction: 0.08, moveSpeed: 0.06, cooldown: 0.08, dodgeCooldown: 0, color: "#e8d3a0", world: 2 },
  { slot: "armor", id: "armor.croc", name: { de: "Krokodilpanzer", en: "Crocodile Hide" }, health: 75, reduction: 0.24, moveSpeed: 0, cooldown: 0, dodgeCooldown: 0.1, color: "#3a7a3a", relic: "hide", world: 2 },
  { slot: "armor", id: "armor.vizier", name: { de: "Gewand des Großwesirs", en: "Grand Vizier's Robe" }, health: 60, reduction: 0.18, moveSpeed: 0.05, cooldown: 0.18, dodgeCooldown: 0.1, color: "#7a3ab0", relic: "spellpower", world: 2 },
  { slot: "armor", id: "armor.samurai", name: { de: "Samurai-Rüstung", en: "Samurai Armour" }, health: 55, reduction: 0.2, moveSpeed: 0, cooldown: 0.05, dodgeCooldown: 0.05, color: "#c8352e", world: 3 },
  { slot: "armor", id: "armor.kitsune", name: { de: "Tausendmasken-Kimono", en: "Thousand-Masks Kimono" }, health: 50, reduction: 0.14, moveSpeed: 0.1, cooldown: 0.1, dodgeCooldown: 0.3, color: "#f0a040", relic: "smoke", world: 3 },
  { slot: "armor", id: "armor.shogun", name: { de: "Rüstung des Shogun", en: "Shogun's Armour" }, health: 85, reduction: 0.28, moveSpeed: 0, cooldown: 0.12, dodgeCooldown: 0.12, color: "#5a2a7a", relic: "bushido", world: 3 },
];

// Head, hands, belt, feet, jewellery and charms, each fitting its world.
const gear: GearDef[] = [
  { slot: "head", id: "head.coif", name: { de: "Kettenhaube", en: "Mail Coif" }, health: 6, reduction: 0.02, color: "#8e949c" },
  { slot: "head", id: "head.pot", name: { de: "Topfhelm", en: "Pot Helm" }, health: 9, reduction: 0.03, color: "#9aa0a8" },
  { slot: "head", id: "head.turban", name: { de: "Turban", en: "Turban" }, health: 5, reduction: 0.01, cooldown: 0.04, color: "#e8d3a0", world: 2 },
  { slot: "head", id: "head.spike", name: { de: "Spitzhelm", en: "Spiked Helm" }, health: 8, reduction: 0.03, color: "#c9b06a", world: 2 },
  { slot: "head", id: "head.kabuto", name: { de: "Kabuto", en: "Kabuto" }, health: 10, reduction: 0.04, color: "#5a2a2a", world: 3 },
  { slot: "head", id: "head.jingasa", name: { de: "Jingasa", en: "Jingasa" }, health: 6, reduction: 0.02, moveSpeed: 0.03, color: "#3a2210", world: 3 },
  { slot: "hands", id: "hands.leather", name: { de: "Lederhandschuhe", en: "Leather Gloves" }, attackSpeed: 0.04, color: "#7a5333" },
  { slot: "hands", id: "hands.gauntlet", name: { de: "Panzerhandschuhe", en: "Gauntlets" }, reduction: 0.02, crit: 0.02, color: "#b7bcc4" },
  { slot: "hands", id: "hands.rider", name: { de: "Reiterhandschuhe", en: "Rider's Gloves" }, attackSpeed: 0.05, color: "#a8642a", world: 2 },
  { slot: "hands", id: "hands.kote", name: { de: "Kote", en: "Kote" }, attackSpeed: 0.03, crit: 0.02, color: "#c8352e", world: 3 },
  { slot: "belt", id: "belt.leather", name: { de: "Ledergürtel", en: "Leather Belt" }, health: 5, potion: 0.1, color: "#6b4426" },
  { slot: "belt", id: "belt.sash", name: { de: "Schärpe", en: "Sash" }, health: 4, potion: 0.15, color: "#b8352e", world: 2 },
  { slot: "belt", id: "belt.obi", name: { de: "Obi", en: "Obi" }, health: 6, potion: 0.15, color: "#3a4a8a", world: 3 },
  { slot: "feet", id: "feet.bundschuh", name: { de: "Bundschuhe", en: "Laced Shoes" }, moveSpeed: 0.04, color: "#7a5333" },
  { slot: "feet", id: "feet.boots", name: { de: "Reitstiefel", en: "Riding Boots" }, moveSpeed: 0.03, dodgeCooldown: 0.1, color: "#4a2f1a" },
  { slot: "feet", id: "feet.slippers", name: { de: "Pantoffeln", en: "Slippers" }, moveSpeed: 0.07, color: "#e8c36a", world: 2 },
  { slot: "feet", id: "feet.tabi", name: { de: "Tabi", en: "Tabi" }, moveSpeed: 0.06, dodgeCooldown: 0.1, color: "#eef2f6", world: 3 },
  { slot: "amulet", id: "amulet.pilgrim", name: { de: "Pilgerzeichen", en: "Pilgrim's Badge" }, color: "#c9ced6" },
  { slot: "amulet", id: "amulet.sultan", name: { de: "Medaillon", en: "Medallion" }, color: "#ffd43a", world: 2 },
  { slot: "amulet", id: "amulet.magatama", name: { de: "Magatama", en: "Magatama" }, color: "#3a9a5a", world: 3 },
  { slot: "ring", id: "ring.signet", name: { de: "Siegelring", en: "Signet Ring" }, color: "#e3c25a" },
  { slot: "ring", id: "ring.carnelian", name: { de: "Karneolring", en: "Carnelian Ring" }, color: "#c8452e", world: 2 },
  { slot: "ring", id: "ring.netsuke", name: { de: "Netsuke", en: "Netsuke" }, color: "#e8dcc0", world: 3 },
  { slot: "charm", id: "charm.horseshoe", name: { de: "Hufeisen", en: "Horseshoe" }, color: "#8a6a4a" },
  { slot: "charm", id: "charm.nazar", name: { de: "Nazar-Perle", en: "Nazar Bead" }, color: "#2a6ad0", world: 2 },
  { slot: "charm", id: "charm.omamori", name: { de: "Omamori", en: "Omamori" }, color: "#c8352e", world: 3 },
  // Festival keepsakes (festivals.ts): small, but each one only once a year.
  { slot: "charm", id: "charm.fest.fastnacht", name: { de: "Narrenbart", en: "Fool's Beard" }, crit: 0.02, color: "#e8b040", festival: true },
  { slot: "charm", id: "charm.fest.johannis", name: { de: "Johanniskerze", en: "Midsummer Candle" }, cooldown: 0.03, color: "#ffcf5a", festival: true },
  { slot: "charm", id: "charm.fest.martini", name: { de: "Martinsgans", en: "Martinmas Goose" }, health: 6, color: "#f0f0e8", festival: true },
  { slot: "charm", id: "charm.fest.advent", name: { de: "Marktwurst", en: "Market Sausage" }, potion: 0.08, color: "#b8542e", festival: true },
  { slot: "charm", id: "charm.fest.nevruz", name: { de: "Sumalak-Kessel", en: "Sumalak Pot" }, health: 6, color: "#8a6a4a", festival: true },
  { slot: "charm", id: "charm.fest.lale", name: { de: "Tulpenzwiebel", en: "Tulip Bulb" }, moveSpeed: 0.02, color: "#d8344a", festival: true },
  { slot: "charm", id: "charm.fest.hidirellez", name: { de: "Wunschband", en: "Wishing Ribbon" }, dodgeCooldown: 0.05, color: "#e85a8a", festival: true },
  { slot: "charm", id: "charm.fest.hanami", name: { de: "Sakeflasche", en: "Sake Flask" }, attackSpeed: 0.02, color: "#f6b8c8", festival: true },
  { slot: "charm", id: "charm.fest.tanabata", name: { de: "Tanzaku-Wunschzettel", en: "Tanzaku Wish Slip" }, cooldown: 0.03, color: "#5a8ae8", festival: true },
  { slot: "charm", id: "charm.fest.obon", name: { de: "Obon-Kerze", en: "Obon Candle" }, crit: 0.02, color: "#ffb84a", festival: true },
];

const ALL: ItemDef[] = [...melee, ...ranged, ...armor, ...gear];

export const ITEMS: Record<string, ItemDef> = Object.fromEntries(ALL.map((d) => [d.id, d]));

/** Weapons and chest pieces drop a little more often than the small pieces. */
const weight = (d: ItemDef) => (d.slot === "melee" || d.slot === "ranged" || d.slot === "armor" ? 2 : 1);
const weighted = (list: ItemDef[]) => list.flatMap((d) => Array<string>(weight(d)).fill(d.id));

const festive = (d: ItemDef) => "festival" in d && !!d.festival;
export const DROPPABLE = weighted(ALL.filter((d) => !d.relic && !d.world && !festive(d)));

/** Drop pool of a world: its own items twice as likely as the old ones. */
export function droppableIn(world: number): string[] {
  const own = weighted(ALL.filter((d) => !d.relic && !festive(d) && (d.world ?? 1) > 1 && (d.world ?? 1) <= world));
  return [...DROPPABLE, ...own, ...own];
}

/** Pool for a mission tier: Sultanate items from tier 20 on, Shogunate items from tier 40 on. */
export function dropPool(tier: number): string[] {
  return tier >= 20 ? droppableIn(tier >= 40 ? 3 : 2) : DROPPABLE;
}

/** Attribute an item kind asks for: share of the item's level (Diablo 2 style requirements). */
const REQ: Record<string, { str?: number; dex?: number }> = {
  sword: { str: 0.3 }, axe: { str: 0.5 }, hammer: { str: 1 }, dagger: { dex: 0.5 }, spear: { str: 0.4, dex: 0.2 }, scythe: { str: 0.5 },
  bow: { dex: 0.5 }, crossbow: { str: 0.6 },
  "armor.chain": { str: 0.5 }, "armor.plate": { str: 1 }, "armor.usurper": { str: 0.8 }, "armor.croc": { str: 0.8 }, "armor.samurai": { str: 0.8 },
  "armor.shogun": { str: 0.8 }, "armor.cloak": { dex: 0.3 },
  "head.pot": { str: 0.5 }, "head.spike": { str: 0.5 }, "head.kabuto": { str: 0.5 }, "hands.gauntlet": { str: 0.5 }, "hands.rider": { dex: 0.4 },
};
/** Starting value of every attribute. */
export const BASE_ATTR = 10;
export function requirement(def: string, power: number): { str: number; dex: number } {
  const kind = def.split(".")[1] ?? "";
  const r = REQ[def] ?? (def.startsWith("weapon.") || def.startsWith("ranged.") ? REQ[kind] : undefined) ?? {};
  const need = (k?: number) => (k ? Math.round(k * power * 0.4) : 0);
  return { str: need(r.str), dex: need(r.dex) };
}
/** What each legendary does on top of its numbers: one power per legendary, shown on the item card. */
export const RELIC_POWERS: Record<string, { de: string; en: string }> = {
  leech: { de: "Zoll des Vogts: jeder Nahkampftreffer heilt 4 % des Schadens", en: "Reeve's toll: every melee hit heals 4% of the damage" },
  quake: { de: "Der Finisher erschüttert den Boden und betäubt", en: "The finishing blow shakes the ground and stuns" },
  plunder: { de: "Beutegier: Nahkampf-Kills werfen doppelte Taler ab", en: "Plunder: melee kills drop double taler" },
  every3: { de: "Jeder dritte Treffer ist kritisch", en: "Every third hit is critical" },
  ember: { de: "Der Finisher lässt glühende Kohlen liegen, die 2 s brennen", en: "The finishing blow leaves embers that burn for 2 s" },
  sweep: { de: "Der Finisher trifft alles rund um dich", en: "The finishing blow hits everything around you" },
  wave: { de: "Der Finisher wirft eine Mondwelle, die durch alle Gegner fliegt", en: "The finishing blow throws a moon wave through every enemy" },
  splash: { de: "Pfeile platzen wie Pfützen und treffen alles daneben", en: "Arrows burst like puddles and hit everything nearby" },
  ricochet: { de: "Pfeile prallen ab und treffen einen zweiten Gegner", en: "Arrows bounce off and hit a second enemy" },
  thorns: { de: "Dornen aus Mumpitz-Stahl: wirft 30 % Nahkampfschaden zurück", en: "Thorns of Mumpitz steel: reflects 30% melee damage" },
  hide: { de: "Dicke Haut: unter 30 % Leben nimmst du 40 % weniger Schaden", en: "Thick hide: below 30% health you take 40% less damage" },
  spellpower: { de: "Zauber machen 25 % mehr Schaden", en: "Spells deal 25% more damage" },
  smoke: { de: "Die Ausweichrolle hinterlässt Rauch, der Gegner daneben 1 s betäubt", en: "Your dodge roll leaves smoke that stuns nearby enemies for 1 s" },
  bushido: { de: "Bushido: unter 50 % Leben +30 % Schaden", en: "Bushido: +30% damage below 50% health" },
};

export const RELICS = ALL.filter((d) => d.relic).map((d) => d.id);

export const ENCHANT_SLOTS: Record<Rarity, number> = { common: 1, rare: 2, epic: 3, relic: 3 };
export const RARITY_NAMES: Record<Rarity, string> = {
  common: "Gewöhnlich",
  rare: "Selten",
  epic: "Episch",
  relic: "Legendär",
};
export const RARITY_COLORS: Record<Rarity, string> = {
  common: "#cfd3c8",
  rare: "#5fb3ff",
  epic: "#c47bff",
  relic: "#ffb347",
};

export interface EnchantDef {
  id: string;
  name: { de: string; en: string };
  slots: Slot[];
  desc: (lvl: number) => { de: string; en: string };
}

const A = "armor", H = "head", G = "hands", B = "belt", F = "feet", M = "amulet", N = "ring", C = "charm";
const RES: Slot[] = [A, H, G, B, F, M, N, C];

export const ENCHANTS: Record<string, EnchantDef> = Object.fromEntries(
  (
    [
      { id: "ench.sharp", name: { de: "Scharf", en: "Sharp" }, slots: ["melee"], desc: (l) => ({ de: `+${l * 10} % Schaden`, en: `+${l * 10}% damage` }) },
      { id: "ench.burning", name: { de: "Brennend", en: "Burning" }, slots: ["melee", "ranged"], desc: (l) => ({ de: `Treffer setzen in Brand (${l * 4} Schaden/s)`, en: `Hits set on fire (${l * 4} damage/s)` }) },
      { id: "ench.freezing", name: { de: "Frostig", en: "Freezing" }, slots: ["melee", "ranged"], desc: (l) => ({ de: `Treffer verlangsamen um ${l * 12} %`, en: `Hits slow by ${l * 12}%` }) },
      { id: "ench.leech", name: { de: "Blutdurst", en: "Bloodthirst" }, slots: ["melee", N], desc: (l) => ({ de: `Heilt ${l * 2} % des Schadens`, en: `Heals ${l * 2}% of damage dealt` }) },
      { id: "ench.swift", name: { de: "Flink", en: "Swift" }, slots: ["melee", "ranged", G], desc: (l) => ({ de: `+${l * 8} % Angriffstempo`, en: `+${l * 8}% attack speed` }) },
      { id: "ench.critical", name: { de: "Kritisch", en: "Critical" }, slots: ["melee", "ranged", G], desc: (l) => ({ de: `${l * 6} % Chance auf dreifachen Schaden`, en: `${l * 6}% chance of triple damage` }) },
      { id: "ench.chain", name: { de: "Blitzend", en: "Shocking" }, slots: ["melee"], desc: (l) => ({ de: `${l * 10} % Chance auf Kettenblitz`, en: `${l * 10}% chance of chain lightning` }) },
      { id: "ench.multishot", name: { de: "Mehrfachschuss", en: "Multishot" }, slots: ["ranged"], desc: (l) => ({ de: `${l * 15} % Chance auf 3 Pfeile`, en: `${l * 15}% chance to fire 3 arrows` }) },
      { id: "ench.power", name: { de: "Wucht", en: "Power" }, slots: ["ranged"], desc: (l) => ({ de: `+${l * 12} % Fernkampfschaden`, en: `+${l * 12}% ranged damage` }) },
      { id: "ench.protection", name: { de: "Schutz", en: "Protection" }, slots: [A, H], desc: (l) => ({ de: `-${l * 4} % erlittener Schaden`, en: `-${l * 4}% damage taken` }) },
      { id: "ench.health", name: { de: "Lebenskraft", en: "Vitality" }, slots: [A, H], desc: (l) => ({ de: `+${l * 15} Leben`, en: `+${l * 15} health` }) },
      { id: "ench.regen", name: { de: "Erholung", en: "Recovery" }, slots: [A, B], desc: (l) => ({ de: `Heilt ${l} Leben pro Sekunde`, en: `Heals ${l} health per second` }) },
      { id: "ench.thorns", name: { de: "Dornen", en: "Thorns" }, slots: [A, G], desc: (l) => ({ de: `Wirft ${l * 15} % Nahkampfschaden zurück`, en: `Reflects ${l * 15}% melee damage` }) },
      { id: "ench.cooldown", name: { de: "Zauberfluss", en: "Spellflow" }, slots: [A, M], desc: (l) => ({ de: `-${l * 6} % Abklingzeit`, en: `-${l * 6}% cooldowns` }) },
      { id: "ench.speed", name: { de: "Leichtfuß", en: "Fleetfoot" }, slots: [A, F], desc: (l) => ({ de: `+${l * 5} % Lauftempo`, en: `+${l * 5}% move speed` }) },
      { id: "ench.potion", name: { de: "Kräuterkunde", en: "Herbalism" }, slots: [A, B], desc: (l) => ({ de: `Trank lädt ${l * 10} % schneller`, en: `Potion recharges ${l * 10}% faster` }) },
      { id: "ench.str", name: { de: "Bärenkraft", en: "Bear's Might" }, slots: [H, G, B, M, N, C], desc: (l) => ({ de: `+${l * 3} Kraft`, en: `+${l * 3} Strength` }) },
      { id: "ench.dex", name: { de: "Luchsauge", en: "Lynx Eye" }, slots: [G, F, M, N, C], desc: (l) => ({ de: `+${l * 3} Geschick`, en: `+${l * 3} Dexterity` }) },
      { id: "ench.vit", name: { de: "Ochsenzäh", en: "Ox Hide" }, slots: [A, H, B, M, N, C], desc: (l) => ({ de: `+${l * 3} Ausdauer`, en: `+${l * 3} Stamina` }) },
      { id: "ench.spi", name: { de: "Gelehrt", en: "Learned" }, slots: [H, M, N, C], desc: (l) => ({ de: `+${l * 3} Geist`, en: `+${l * 3} Spirit` }) },
      { id: "ench.resfire", name: { de: "Feuerfest", en: "Fireproof" }, slots: RES, desc: (l) => ({ de: `+${l * 5} % Feuerwiderstand`, en: `+${l * 5}% fire resistance` }) },
      { id: "ench.respoison", name: { de: "Gegengift", en: "Antidote" }, slots: RES, desc: (l) => ({ de: `+${l * 5} % Giftwiderstand`, en: `+${l * 5}% poison resistance` }) },
      { id: "ench.reslight", name: { de: "Geerdet", en: "Grounded" }, slots: RES, desc: (l) => ({ de: `+${l * 5} % Blitzwiderstand`, en: `+${l * 5}% lightning resistance` }) },
      { id: "ench.taler", name: { de: "Pfennigfuchs", en: "Penny-Pincher" }, slots: [F, M, N, C], desc: (l) => ({ de: `+${l * 5} % Talerfund`, en: `+${l * 5}% taler found` }) },
      { id: "ench.magic", name: { de: "Glückspilz", en: "Lucky" }, slots: [H, M, N, C], desc: (l) => ({ de: `+${l * 6} % Beutefund (bessere Seltenheit)`, en: `+${l * 6}% magic find (better rarity)` }) },
    ] as EnchantDef[]
  ).map((e) => [e.id, e]),
);

/** Suffix a property gives a rare or epic item's name, as in Diablo 2 ("… of the Bear"). */
export const ENCHANT_SUFFIX: Record<string, { de: string; en: string }> = {
  "ench.sharp": { de: "der Schärfe", en: "of Sharpness" },
  "ench.burning": { de: "des Feuers", en: "of Fire" },
  "ench.freezing": { de: "des Frostes", en: "of Frost" },
  "ench.leech": { de: "des Blutegels", en: "of the Leech" },
  "ench.swift": { de: "der Eile", en: "of Haste" },
  "ench.critical": { de: "der Präzision", en: "of Precision" },
  "ench.chain": { de: "des Gewitters", en: "of the Storm" },
  "ench.multishot": { de: "der Salven", en: "of Volleys" },
  "ench.power": { de: "der Wucht", en: "of Power" },
  "ench.protection": { de: "des Schutzes", en: "of Protection" },
  "ench.health": { de: "des Lebens", en: "of Life" },
  "ench.regen": { de: "der Erholung", en: "of Recovery" },
  "ench.thorns": { de: "der Dornen", en: "of Thorns" },
  "ench.cooldown": { de: "des Zauberflusses", en: "of Spellflow" },
  "ench.speed": { de: "des Windes", en: "of the Wind" },
  "ench.potion": { de: "der Kräuter", en: "of Herbs" },
  "ench.str": { de: "der Bärenkraft", en: "of the Bear" },
  "ench.dex": { de: "des Luchses", en: "of the Lynx" },
  "ench.vit": { de: "des Ochsen", en: "of the Ox" },
  "ench.spi": { de: "des Gelehrten", en: "of the Scholar" },
  "ench.resfire": { de: "der Glut", en: "of Embers" },
  "ench.respoison": { de: "des Gegengifts", en: "of the Antidote" },
  "ench.reslight": { de: "der Erdung", en: "of Grounding" },
  "ench.taler": { de: "des Pfennigfuchses", en: "of the Miser" },
  "ench.magic": { de: "des Glücks", en: "of Fortune" },
};

export function enchantsFor(slot: Slot): string[] {
  return Object.values(ENCHANTS)
    .filter((e) => e.slots.includes(slot))
    .map((e) => e.id);
}
