// Hero stats derived from level and equipment. Classless: everything comes from gear.

import type { ItemInstance, ProfileData, Rarity } from "../save/schema";
import { BASE_ATTR, EQUIP_SLOTS, ITEMS, type ArmorDef, type GearDef, type MeleeDef, type RangedDef } from "./content/items";
import { statMultiplier } from "./progression";
import { bowSkill, type SpellDef } from "./content/spells";
import { activeCharms, attrsOf, itemByUid } from "./profile";

/**
 * Shortest potion recharge. Herbalism on two pieces, a potion belt and the herb pouch stack to
 * about 3.7 s, which made the potion (half the life bar) an almost constant heal.
 */
export const POTION_CD_MIN = 8;

export interface HeroStats {
  maxHp: number;
  reduction: number;
  moveSpeed: number;
  cooldown: number; // reduction 0..0.6
  dodgeCooldown: number;
  potionCooldown: number;
  regen: number;
  thorns: number;
  /** Power of the legendary armour (see RELIC_POWERS). */
  armorRelic?: string;
  melee: { def: string; damage: number; speed: number; range: number; arc: number; knockback: number; relic?: string; color: string };
  ranged: { def: string; damage: number; speed: number; pierce: number; projectileSpeed: number; relic?: string };
  ench: Record<string, number>; // enchant id -> summed level (weapon enchants apply to their weapon only)
  meleeEnch: Record<string, number>;
  rangedEnch: Record<string, number>;
  armorEnch: Record<string, number>;
  power: number; // average item power, scales spells
  rangedPower: number; // power of the bow, scales the bow skills (see spellGearMul)
  lootBonus: number; // merchant supplies: extra taler and loot chance
  startArrows: number; // merchant supplies: extra arrows at a fresh start
  meleeLook: WeaponLook;
  rangedLook: WeaponLook;
  /** Attribute totals: base 10, spent points, properties of worn items and charms. */
  attrs: { str: number; dex: number; vit: number; spi: number };
  /** Extra crit chance from gloves, jewellery and dexterity (0..1). */
  crit: number;
  /** Multiplier on spell damage from spirit. */
  spellMul: number;
  /** Fire, poison and lightning resistance before the nightmare penalty (0..). */
  res: { fire: number; poison: number; lightning: number };
  /** Extra taler and better rarity of drops (0.1 = +10 %). */
  talerFind: number;
  magicFind: number;
  /** Potion heals this much more than half the health. */
  potionHeal: number;
}

/** What one attribute point does, shown on the character sheet. */
export const ATTR_EFFECT = { str: 0.0012, dex: 0.0012, dexCrit: 0.0002, vit: 1, spi: 0.0012, spiCd: 0.0005 } as const;
/** Cap for every resistance; on nightmare each counts 30 % less (as in Diablo 2's hell). */
export const RES_CAP = 0.75;
export const NIGHTMARE_RES = 0.3;
export function effectiveRes(res: number, difficulty: number): number {
  return Math.min(RES_CAP, res - (difficulty >= 3 ? NIGHTMARE_RES : 0));
}

/** What an upgrade looks like in a fight: rarity rim, element glow, reforge stage. */
export interface WeaponLook {
  rarity: Rarity | "none";
  el: "phys" | "fire" | "ice" | "lightning";
  elLevel: number;
  forge: number;
}

const ELEMENT_ENCHANTS: [string, WeaponLook["el"]][] = [["ench.burning", "fire"], ["ench.freezing", "ice"], ["ench.chain", "lightning"]];

export function weaponLook(it: ItemInstance | undefined): WeaponLook {
  let el: WeaponLook["el"] = "phys";
  let elLevel = 0;
  for (const [id, e] of ELEMENT_ENCHANTS) {
    const lvl = it?.enchants.find((x) => x.id === id)?.level ?? 0;
    if (lvl > elLevel) {
      el = e;
      elLevel = lvl;
    }
  }
  return { rarity: it?.rarity ?? "none", el, elLevel, forge: it?.forge ?? 0 };
}

const FIST: MeleeDef = { slot: "melee", id: "fist", name: { de: "Fäuste", en: "Fists" }, damage: 4, speed: 2, range: 1.6, arc: 90, knockback: 0.2, color: "#e0b48a" };
const SLING: RangedDef = { slot: "ranged", id: "sling", name: { de: "Schleuder", en: "Sling" }, damage: 3, speed: 1.2, pierce: 0, projectileSpeed: 18, color: "#8a6a3a" };

function enchOf(it: ItemInstance | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of it?.enchants ?? []) out[e.id] = (out[e.id] ?? 0) + e.level;
  return out;
}

export function heroStats(p: ProfileData): HeroStats {
  const mi = itemByUid(p, p.equipped.melee);
  const ri = itemByUid(p, p.equipped.ranged);
  const ai = itemByUid(p, p.equipped.armor);
  const md = (mi && (ITEMS[mi.def] as MeleeDef)) || FIST;
  const rd = (ri && (ITEMS[ri.def] as RangedDef)) || SLING;
  const ad = ai ? (ITEMS[ai.def] as ArmorDef) : undefined;
  const me = enchOf(mi);
  const re = enchOf(ri);
  // Everything that is not a weapon: chest, head, hands, belt, feet, jewellery, and the best charms.
  const worn = EQUIP_SLOTS.filter((s) => s !== "melee" && s !== "ranged").map((s) => itemByUid(p, p.equipped[s])).filter((i): i is ItemInstance => !!i);
  const pieces = [...worn, ...activeCharms(p)];
  const ae: Record<string, number> = {};
  for (const it of pieces) for (const e of it.enchants) ae[e.id] = (ae[e.id] ?? 0) + e.level;
  const ench: Record<string, number> = {};
  for (const src of [me, re, ae]) for (const [k, v] of Object.entries(src)) ench[k] = (ench[k] ?? 0) + v;

  const mMul = statMultiplier(mi?.power ?? 1);
  const rMul = statMultiplier(ri?.power ?? 1);

  // Base values of the small pieces; health and the vitality property follow each piece's level.
  let health = 0, reduction = ad?.reduction ?? 0, moveSpeed = ad?.moveSpeed ?? 0, cooldown = ad?.cooldown ?? 0, dodge = ad?.dodgeCooldown ?? 0;
  let attackSpeed = 0, crit = 0, potion = 0;
  for (const it of pieces) {
    const d = ITEMS[it.def] as ArmorDef | GearDef;
    const mul = statMultiplier(it.power);
    health += (d.health ?? 0) * mul + it.enchants.filter((e) => e.id === "ench.health").reduce((a, e) => a + e.level * 15 * mul, 0);
    if (d.slot === "armor") continue;
    const g = d as GearDef;
    reduction += g.reduction ?? 0;
    moveSpeed += g.moveSpeed ?? 0;
    cooldown += g.cooldown ?? 0;
    dodge += g.dodgeCooldown ?? 0;
    attackSpeed += g.attackSpeed ?? 0;
    crit += g.crit ?? 0;
    potion += g.potion ?? 0;
  }
  attackSpeed += (ae["ench.swift"] ?? 0) * 0.08;

  const pts = attrsOf(p);
  const attrs = {
    str: BASE_ATTR + pts.str + (ench["ench.str"] ?? 0) * 3,
    dex: BASE_ATTR + pts.dex + (ench["ench.dex"] ?? 0) * 3,
    vit: BASE_ATTR + pts.vit + (ench["ench.vit"] ?? 0) * 3,
    spi: BASE_ATTR + pts.spi + (ench["ench.spi"] ?? 0) * 3,
  };
  const over = (v: number) => Math.max(0, v - BASE_ATTR);

  const maxHp = Math.round(100 + (p.level - 1) * 8 + health + over(attrs.vit) * ATTR_EFFECT.vit);
  reduction = Math.min(0.75, reduction + (ae["ench.protection"] ?? 0) * 0.04);
  const relicThorns = ad?.relic === "thorns" ? 0.3 : 0;
  const powers = [mi?.power, ri?.power, ai?.power].filter((v): v is number => typeof v === "number");
  const res = (k: string) => (ench[k] ?? 0) * 0.05;

  return {
    maxHp,
    reduction,
    moveSpeed: 5.2 * (1 + moveSpeed + (ae["ench.speed"] ?? 0) * 0.05),
    cooldown: Math.min(0.6, cooldown + (ae["ench.cooldown"] ?? 0) * 0.06 + over(attrs.spi) * ATTR_EFFECT.spiCd),
    dodgeCooldown: 1.1 * (1 - Math.min(0.6, dodge)),
    potionCooldown: Math.max(POTION_CD_MIN, 22 * (1 - (ae["ench.potion"] ?? 0) * 0.1) * (1 - Math.min(0.4, potion)) * (p.supplies?.includes("herbs") ? 0.7 : 1)),
    regen: ae["ench.regen"] ?? 0,
    thorns: (ae["ench.thorns"] ?? 0) * 0.15 + relicThorns,
    armorRelic: ad?.relic,
    melee: {
      def: md.id,
      damage: md.damage * mMul * (1 + (me["ench.sharp"] ?? 0) * 0.1) * (1 + over(attrs.str) * ATTR_EFFECT.str),
      speed: md.speed * (1 + (me["ench.swift"] ?? 0) * 0.08 + attackSpeed),
      range: md.range,
      arc: md.arc,
      knockback: md.knockback,
      relic: md.relic,
      color: md.color,
    },
    ranged: {
      def: rd.id,
      damage: rd.damage * rMul * (1 + (re["ench.power"] ?? 0) * 0.12) * (1 + over(attrs.dex) * ATTR_EFFECT.dex),
      speed: rd.speed * (1 + (re["ench.swift"] ?? 0) * 0.08 + attackSpeed),
      pierce: rd.pierce,
      projectileSpeed: rd.projectileSpeed,
      relic: rd.relic,
    },
    ench,
    meleeEnch: me,
    rangedEnch: re,
    armorEnch: ae,
    power: powers.length ? powers.reduce((a, b) => a + b, 0) / powers.length : 1,
    rangedPower: ri?.power ?? 1,
    lootBonus: p.supplies?.includes("banner") ? 0.25 : 0,
    startArrows: p.supplies?.includes("quiver") ? 30 : 0,
    meleeLook: weaponLook(mi),
    rangedLook: weaponLook(ri),
    attrs,
    crit: crit + over(attrs.dex) * ATTR_EFFECT.dexCrit,
    spellMul: 1 + over(attrs.spi) * ATTR_EFFECT.spi,
    res: { fire: res("ench.resfire"), poison: res("ench.respoison"), lightning: res("ench.reslight") },
    talerFind: (ench["ench.taler"] ?? 0) * 0.05,
    magicFind: (ench["ench.magic"] ?? 0) * 0.06,
    potionHeal: potion,
  };
}

/**
 * Gear bonus on a spell's damage. Bow skills follow the bow (its power and the power
 * enchantment), so a better bow makes them hit harder; every other spell follows the average gear.
 */
export function spellGearMul(s: HeroStats, def: Pick<SpellDef, "cat" | "arch" | "shoot" | "id">): number {
  const spirit = s.spellMul ?? 1;
  if (!bowSkill(def)) return statMultiplier(s.power) * spirit;
  return statMultiplier(s.rangedPower) * (1 + (s.rangedEnch["ench.power"] ?? 0) * 0.12) * spirit;
}

/** Item icon sprite per definition (HerpDerp interface icons). */
export const ITEM_ICONS: Record<string, string> = {
  "weapon.sword.short": "item_chainSword",
  "weapon.axe.hand": "item_greatsword",
  "weapon.hammer.war": "item_reliquary",
  "weapon.dagger.twin": "item_dagger",
  "weapon.spear.long": "item_pilgrimStaff",
  "weapon.scythe.field": "item_castleArchers",
  "weapon.sword.vogt": "item_tyrantCrown",
  "weapon.hammer.millstone": "item_castleWalls",
  "ranged.bow.hunting": "item_spyglass",
  "ranged.bow.short": "item_candle",
  "ranged.crossbow.heavy": "item_castleRepair",
  "ranged.bow.puddle": "relic_ente",
  "armor.leather": "item_cowl",
  "armor.chain": "item_mail",
  "armor.plate": "item_guardShield",
  "armor.robe": "item_tomeInt",
  "armor.cloak": "item_boots",
  "armor.usurper": "relic_gral",
  "weapon.sword.scimitar": "item_greatsword",
  "weapon.dagger.jambiya": "item_dagger",
  "weapon.sword.corsair": "relic_kronkorken",
  "weapon.dagger.lamp": "relic_kerze",
  "weapon.sword.katana": "item_chainSword",
  "weapon.spear.naginata": "item_pilgrimStaff",
  "weapon.hammer.kanabo": "relic_kochtopf",
  "weapon.spear.benkei": "relic_zahnstocher",
  "weapon.sword.moon": "relic_weihwasser",
  "ranged.bow.composite": "item_spyglass",
  "ranged.bow.lamp": "relic_ablassbrief",
  "ranged.bow.yumi": "item_candle",
  "armor.turban": "item_tomeInt",
  "armor.croc": "relic_pantoffel",
  "armor.vizier": "relic_socke",
  "armor.samurai": "item_guardShield",
  "armor.kitsune": "relic_klammer",
  "armor.shogun": "relic_topfdeckel",
  // Stand-ins from the HerpDerp interface sheet until the painted icons arrive.
  "head.coif": "item_cowl",
  "head.pot": "relic_topfdeckel",
  "head.turban": "item_cowl",
  "head.spike": "item_tyrantCrown",
  "head.kabuto": "relic_topfdeckel",
  "head.jingasa": "relic_topfdeckel",
  "hands.leather": "relic_socke",
  "hands.gauntlet": "relic_socke",
  "hands.rider": "relic_socke",
  "hands.kote": "relic_socke",
  "belt.leather": "relic_bart",
  "belt.sash": "relic_bart",
  "belt.obi": "relic_bart",
  "feet.bundschuh": "item_boots",
  "feet.boots": "item_boots",
  "feet.slippers": "item_slipper",
  "feet.tabi": "relic_pantoffel",
  "amulet.pilgrim": "item_amulet",
  "amulet.sultan": "item_amulet",
  "amulet.magatama": "item_amulet",
  "ring.signet": "relic_klammer",
  "ring.carnelian": "relic_klammer",
  "ring.netsuke": "relic_klammer",
  "charm.horseshoe": "relic_hufeisen",
  "charm.nazar": "item_potMana",
  "charm.omamori": "item_indulgence",
  "charm.fest.fastnacht": "relic_bart",
  "charm.fest.johannis": "item_candle",
  "charm.fest.martini": "relic_ente",
  "charm.fest.advent": "relic_wurstbrot",
  "charm.fest.nevruz": "relic_kochtopf",
  "charm.fest.lale": "relic_klammer",
  "charm.fest.hidirellez": "relic_socke",
  "charm.fest.hanami": "relic_weihwasser",
  "charm.fest.tanabata": "relic_ablassbrief",
  "charm.fest.obon": "relic_kerze",
};
