// Five class trees (warrior, hunter, mage, summoner, healer) with 12 fields each, like the skill
// trees in Diablo 2. Every tree follows the same plan, so none of them lacks healing, a shield,
// movement or crowd control:
//   row 0 (level 1):  basic attack, area, shield
//   row 1 (level 6):  control, talent, movement
//   row 2 (level 12): big area, talent, healing
//   row 3 (level 18): heavy hit, special talent
//   row 4 (level 24): masterpiece (needs MASTER_POINTS in the same tree, only one per hero)
// Active fields are an archetype the engine implements plus parameters, so new skills stay data.
// Talents work all the time and take no slot on the bar (see TALENTS and World.talent).

export type Element = "phys" | "fire" | "ice" | "lightning" | "holy" | "arcane" | "poison";
export type Category = "warrior" | "hunter" | "mage" | "summoner" | "healer";

export type Archetype =
  | "strike" // cone in front of the hero
  | "spin" // circle around the hero, optionally over time
  | "leap" // jump to the target point, damage on landing
  | "projectile"
  | "rain" // area at the target point, optionally over time
  | "nova" // burst around the hero
  | "chain" // lightning jumping between enemies
  | "zone" // lasting ground area at the target (fire field, caltrops, barrier)
  | "buff"
  | "heal"
  | "shield"
  | "summon"
  | "totem" // stationary helper that shoots or pulses
  | "debuff" // area status effect without much damage
  | "dash" // fast move in the aim direction
  | "blink" // teleport to the target point
  | "trap" // placed at the feet, triggers on contact
  | "pull" // drags enemies towards the hero
  | "stealth"
  | "talent"; // passive field, never cast

export interface Buff {
  dmg?: number; // +fraction
  speed?: number;
  armor?: number; // damage reduction fraction
  atkspd?: number;
  leech?: number;
  crit?: number;
  thorns?: number;
  loot?: number;
  regen?: number; // fraction of max hp per second
  invuln?: boolean;
  dodge?: number; // dodge cooldown reduction
}

export interface SpellParams {
  dmg?: number;
  el?: Element;
  radius?: number;
  range?: number;
  arc?: number;
  count?: number;
  spread?: number;
  speed?: number;
  pierce?: number;
  dur?: number;
  ticks?: number;
  stun?: number;
  slow?: number;
  knock?: number;
  heal?: number; // fraction of max hp
  shield?: number; // fraction of max hp
  buff?: Buff;
  summon?: { kind: string; n: number; hp: number; dmg: number; ranged?: boolean };
  chain?: number;
  delay?: number;
  explode?: number;
  back?: boolean;
  shoot?: boolean;
  execute?: number; // bonus damage vs targets below 30% hp
  confuse?: boolean;
  frog?: boolean;
  weaken?: number;
  fear?: boolean;
  mark?: number; // targets take +fraction damage
  root?: boolean;
  split?: number;
  /** Heal, shield and buff also reach fellow heroes within `radius` (default 6). */
  party?: boolean;
  /** Blink: trade places with the enemy near the aim point. */
  swap?: boolean;
  /** Totem: a crossbow that shoots on its own. */
  turret?: boolean;
}

export type TalentKey =
  | "meleeDmg" // +melee damage
  | "armor" // less damage taken
  | "wrath" // after taking a hit: more damage for 4 s
  | "crit"
  | "swift" // move speed and dodge recharge
  | "farDmg" // more damage against enemies further than 6 tiles
  | "spellDmg"
  | "spellSkin" // less damage and life regeneration
  | "elemSwap" // a spell of another element than the last one hits harder
  | "helpers" // summons: more life and damage
  | "boneArmor" // less damage per living helper (up to 4)
  | "pack" // more damage per living helper (up to 4)
  | "healPower" // more healing from everything
  | "blessing" // heroes nearby: more damage, less damage taken
  | "grace"; // healing above full life becomes a shield

export type NodeKind = "active" | "talent" | "master";

export interface SpellDef extends SpellParams {
  id: string;
  cat: Category;
  index: number;
  name: { de: string; en: string };
  arch: Archetype;
  cd: number;
  icon: string;
  reqLevel: number;
  kind: NodeKind;
  row: number;
  col: number;
  /** One rank in any of these unlocks the field. */
  parents: string[];
  /** Diablo 2 synergies: +per damage (or healing) for each rank in `from`. */
  syn: { from: string; per: number }[];
  /** Talent effect per rank. */
  talent?: { key: TalentKey; per: number };
}

export const CATEGORIES: { id: Category; de: string; en: string; icon: string; look: string }[] = [
  { id: "warrior", de: "Krieger", en: "Warrior", icon: "icon_indulgenceShield", look: "lancelot" },
  { id: "hunter", de: "Jäger", en: "Hunter", icon: "icon_arrowRain", look: "robin" },
  { id: "mage", de: "Magier", en: "Mage", icon: "icon_holyFlame", look: "nostradamus" },
  { id: "summoner", de: "Beschwörer", en: "Summoner", icon: "icon_offKey", look: "barde" },
  { id: "healer", de: "Heiler", en: "Healer", icon: "icon_herbHeal", look: "hildegard" },
];

/** Hero level that opens each row of a tree. */
export const ROW_LEVELS = [1, 6, 12, 18, 24] as const;
/** Points the tree needs before its masterpiece can be learned. */
export const MASTER_POINTS = 20;

interface Extra {
  syn?: [string, number][];
  talent?: [TalentKey, number];
  master?: boolean;
}

// [key, de, en, archetype, cooldown s, params, icon, row, col, parents, extra]
type Row = [string, string, string, Archetype, number, SpellParams, string, number, number, string[], Extra?];

const TABLE: Record<Category, Row[]> = {
  warrior: [
    ["bash", "Schildstoß", "Shield Bash", "strike", 4, { dmg: 20, range: 2.4, arc: 70, stun: 0.8, knock: 1 }, "indulgenceShield", 0, 0, []],
    ["whirl", "Wirbelschlag", "Whirling Strike", "spin", 5, { dmg: 16, radius: 2.6, knock: 0.6 }, "clearCutting", 0, 1, []],
    ["iron_skin", "Eisenhaut", "Iron Skin", "shield", 14, { shield: 0.3, dur: 6, buff: { armor: 0.2 } }, "lastShirt", 0, 2, []],
    ["warcry", "Kriegsschrei", "War Cry", "buff", 18, { dur: 8, buff: { dmg: 0.2 }, fear: true, radius: 4 }, "roar", 1, 0, ["bash"]],
    ["weapon_master", "Waffenmeister", "Weapon Master", "talent", 0, {}, "bannerCharge", 1, 1, [], { talent: ["meleeDmg", 0.04] }],
    ["charge", "Ansturm", "Charge", "dash", 8, { dmg: 20, range: 7, knock: 1.5, stun: 0.3 }, "rustKick", 1, 2, ["iron_skin"], { syn: [["bash", 0.04]] }],
    ["quake", "Erdbeben", "Earthquake", "nova", 12, { dmg: 36, radius: 4.5, stun: 1 }, "creakClatter", 2, 0, ["whirl"], { syn: [["whirl", 0.05]] }],
    ["stone_skin", "Steinhaut", "Stone Skin", "talent", 0, {}, "fluffyArmor", 2, 1, ["weapon_master"], { talent: ["armor", 0.04] }],
    ["second_wind", "Zweiter Atem", "Second Wind", "heal", 18, { heal: 0.25 }, "herbHeal", 2, 2, ["charge"]],
    ["death_blow", "Todesstoß", "Death Blow", "strike", 12, { dmg: 60, range: 2.6, arc: 60, execute: 1 }, "deadlyLove", 3, 0, ["quake"], { syn: [["bash", 0.04]] }],
    ["wrath", "Zorn", "Wrath", "talent", 0, {}, "teddySlap", 3, 2, ["second_wind"], { talent: ["wrath", 0.04] }],
    ["titan_slam", "Titanenschlag", "Titan Slam", "leap", 30, { dmg: 100, range: 8, radius: 4, stun: 2, knock: 2 }, "teddySlap", 4, 1, ["death_blow", "wrath"], { master: true, syn: [["quake", 0.06]] }],
  ],
  hunter: [
    ["pierce_shot", "Durchschuss", "Piercing Shot", "projectile", 4, { dmg: 22, speed: 30, range: 14, pierce: 99 }, "taxShot", 0, 0, []],
    ["arrow_rain", "Pfeilregen", "Arrow Rain", "rain", 10, { dmg: 6, radius: 3, range: 11, dur: 2, ticks: 6 }, "arrowRain", 0, 1, []],
    ["smoke_bomb", "Rauchbombe", "Smoke Bomb", "stealth", 16, { dur: 3, radius: 3, confuse: true }, "corrosiveFog", 0, 2, []],
    ["bear_trap", "Bärenfalle", "Bear Trap", "trap", 10, { dmg: 30, radius: 1.6, root: true, dur: 3 }, "bearHug", 1, 0, ["pierce_shot"]],
    ["eagle_eye", "Adlerauge", "Eagle Eye", "talent", 0, {}, "revelation", 1, 1, [], { talent: ["crit", 0.03] }],
    ["evade_shot", "Rückwärtssprung", "Evasive Leap", "dash", 8, { dmg: 18, range: 5, back: true, shoot: true }, "escapeBallad", 1, 2, ["smoke_bomb"]],
    ["chain_arrow", "Kettenpfeil", "Chain Arrow", "chain", 8, { dmg: 24, range: 12, chain: 5 }, "snappedString", 2, 0, ["arrow_rain"], { syn: [["pierce_shot", 0.05]] }],
    ["light_foot", "Leichtfuß", "Light Foot", "talent", 0, {}, "bushCamo", 2, 1, ["eagle_eye"], { talent: ["swift", 0.05] }],
    ["rapid_fire", "Schnellfeuer", "Rapid Fire", "buff", 20, { dur: 8, buff: { atkspd: 0.4, leech: 0.02 } }, "rustGrease", 2, 2, ["evade_shot"]],
    ["snipe", "Präzisionsschuss", "Precision Shot", "projectile", 13, { dmg: 96, speed: 40, range: 18, pierce: 99 }, "doomMeteor", 3, 0, ["chain_arrow"], { syn: [["pierce_shot", 0.05]] }],
    ["long_shot", "Weitschuss", "Long Shot", "talent", 0, {}, "civilService", 3, 2, ["rapid_fire"], { talent: ["farDmg", 0.03] }],
    ["arrow_storm", "Pfeilsturm", "Arrow Storm", "rain", 30, { dmg: 10, radius: 5, range: 12, dur: 5, ticks: 20 }, "endOfDays", 4, 1, ["snipe", "long_shot"], { master: true, syn: [["arrow_rain", 0.06]] }],
  ],
  mage: [
    ["fireball", "Feuerball", "Fireball", "projectile", 4, { dmg: 20, speed: 18, range: 12, el: "fire", explode: 2 }, "holyFlame", 0, 0, []],
    ["chain_lightning", "Kettenblitz", "Chain Lightning", "chain", 6, { dmg: 14, range: 11, chain: 5, el: "lightning" }, "endOfDays", 0, 1, []],
    ["frost_shield", "Frostschild", "Frost Shield", "shield", 14, { shield: 0.25, dur: 6, el: "ice", radius: 3, slow: 0.5 }, "astroShield", 0, 2, []],
    ["frost_nova", "Frostnova", "Frost Nova", "nova", 10, { dmg: 12, radius: 4, el: "ice", slow: 0.7, dur: 3 }, "baldGleam", 1, 0, ["fireball"]],
    ["lore", "Elementarkunde", "Elemental Lore", "talent", 0, {}, "revelation", 1, 1, [], { talent: ["spellDmg", 0.04] }],
    ["blink", "Blinzeln", "Blink", "blink", 7, { range: 7 }, "escapeBallad", 1, 2, ["frost_shield"]],
    ["meteor", "Meteor", "Meteor", "rain", 14, { dmg: 60, radius: 3.5, range: 12, el: "fire", delay: 1, stun: 0.5 }, "doomMeteor", 2, 0, ["chain_lightning"], { syn: [["fireball", 0.05]] }],
    ["spell_skin", "Zauberhaut", "Spell Skin", "talent", 0, {}, "greatAbsolution", 2, 1, ["lore"], { talent: ["spellSkin", 0.03] }],
    ["phoenix", "Phönixflamme", "Phoenix Flame", "nova", 16, { dmg: 16, radius: 3.6, el: "fire", heal: 0.15 }, "blazingFaith", 2, 2, ["blink"]],
    ["ice_lance", "Eislanze", "Ice Lance", "projectile", 12, { dmg: 60, speed: 30, range: 14, el: "ice", pierce: 99, slow: 0.4, dur: 2 }, "astroShield", 3, 0, ["meteor"], { syn: [["frost_nova", 0.05]] }],
    ["elem_swap", "Elementwechsel", "Element Swap", "talent", 0, {}, "fertilizerBlast", 3, 2, ["phoenix"], { talent: ["elemSwap", 0.04] }],
    ["elemental_storm", "Elementarsturm", "Elemental Storm", "rain", 32, { dmg: 14, radius: 5.5, range: 12, dur: 5, ticks: 15, el: "lightning", slow: 0.3 }, "endOfDays", 4, 1, ["ice_lance", "elem_swap"], { master: true, syn: [["meteor", 0.06]] }],
  ],
  summoner: [
    ["puddle_spirit", "Pfützengeist", "Puddle Spirit", "summon", 16, { summon: { kind: "spirit", n: 1, hp: 60, dmg: 8, ranged: true }, dur: 20 }, "offKey", 0, 0, []],
    ["toad_rain", "Krötenregen", "Rain of Toads", "rain", 10, { dmg: 6, radius: 3.5, range: 11, dur: 3, ticks: 5 }, "plagueProphecy", 0, 1, []],
    ["decoy", "Doppelgänger", "Doppelganger", "summon", 16, { summon: { kind: "decoy", n: 1, hp: 120, dmg: 0 }, dur: 6 }, "bushCamo", 0, 2, []],
    ["confusion", "Verwirrung", "Confusion", "debuff", 14, { radius: 3, range: 10, confuse: true, dur: 4 }, "smugMockery", 1, 0, ["toad_rain"]],
    ["lord", "Herr der Helfer", "Lord of Helpers", "talent", 0, {}, "concert", 1, 1, [], { talent: ["helpers", 0.08] }],
    ["swap", "Platztausch", "Swap", "blink", 9, { range: 10, stun: 1, dmg: 20, swap: true }, "escapeBallad", 1, 2, ["decoy"]],
    ["skeleton_band", "Skelettschar", "Skeleton Band", "summon", 24, { summon: { kind: "skeleton", n: 3, hp: 50, dmg: 9 }, dur: 20 }, "creakClatter", 2, 0, ["puddle_spirit"], { syn: [["puddle_spirit", 0.05]] }],
    ["bone_armor", "Knochenpanzer", "Bone Armor", "talent", 0, {}, "fluffyArmor", 2, 1, ["lord"], { talent: ["boneArmor", 0.01] }],
    ["soul_harvest", "Seelenernte", "Soul Harvest", "nova", 16, { dmg: 14, radius: 4, el: "arcane", heal: 0.15 }, "deadlyLove", 2, 2, ["swap"]],
    ["armor_golem", "Rüstungsgolem", "Armor Golem", "summon", 30, { summon: { kind: "golem", n: 1, hp: 300, dmg: 18 }, dur: 25 }, "loadingStop", 3, 0, ["skeleton_band"], { syn: [["skeleton_band", 0.05]] }],
    ["pack_leader", "Rudelführer", "Pack Leader", "talent", 0, {}, "bagThrow", 3, 2, ["soul_harvest"], { talent: ["pack", 0.01] }],
    ["wyrm_call", "Lindwurm-Ruf", "Call of the Wyrm", "summon", 30, { summon: { kind: "wyrm", n: 1, hp: 500, dmg: 30, ranged: true }, dur: 20 }, "greedAura", 4, 1, ["armor_golem", "pack_leader"], { master: true, syn: [["armor_golem", 0.06]] }],
  ],
  healer: [
    ["holy_water", "Weihwasser", "Holy Water", "projectile", 4, { dmg: 20, speed: 18, range: 11, el: "holy", explode: 2 }, "weedKiller", 0, 0, []],
    ["light_nova", "Lichtnova", "Light Nova", "nova", 6, { dmg: 14, radius: 4, el: "holy", heal: 0.05, party: true }, "baldGleam", 0, 1, []],
    ["faith_shield", "Glaubensschild", "Shield of Faith", "shield", 12, { shield: 0.25, dur: 6 }, "divineShield", 0, 2, []],
    ["ban_circle", "Bannkreis", "Circle of Banishment", "zone", 12, { dmg: 2, radius: 3, range: 8, dur: 6, el: "holy", slow: 0.5 }, "greatAbsolution", 1, 0, ["holy_water"]],
    ["herbalism", "Kräuterkunde", "Herbalism", "talent", 0, {}, "chamomileAura", 1, 1, [], { talent: ["healPower", 0.05] }],
    ["pilgrim", "Pilgerschritt", "Pilgrim's Pace", "buff", 14, { dur: 5, buff: { speed: 0.4 }, party: true }, "escapeBallad", 1, 2, ["faith_shield"]],
    ["judgement", "Gottesurteil", "Judgement", "rain", 12, { dmg: 50, radius: 2.6, range: 11, el: "holy", delay: 1 }, "revelation", 2, 0, ["light_nova"], { syn: [["holy_water", 0.05]] }],
    ["blessing", "Segen", "Blessing", "talent", 0, {}, "bannerCharge", 2, 1, ["herbalism"], { talent: ["blessing", 0.02] }],
    ["heal_circle", "Heilkreis", "Healing Circle", "heal", 14, { heal: 0.3, party: true, radius: 5 }, "herbHeal", 2, 2, ["pilgrim"], { syn: [["light_nova", 0.05]] }],
    ["righteous", "Hieb der Gerechten", "Righteous Blow", "strike", 11, { dmg: 54, range: 2.8, arc: 110, el: "holy", heal: 0.06 }, "holyFlame", 3, 0, ["judgement"], { syn: [["holy_water", 0.05]] }],
    ["grace", "Gnade", "Grace", "talent", 0, {}, "deadlyLove", 3, 2, ["heal_circle"], { talent: ["grace", 0.04] }],
    ["divine_aegis", "Göttliche Ägide", "Divine Aegis", "shield", 40, { shield: 0.6, dur: 8, party: true, buff: { regen: 0.03 } }, "indulgenceShield", 4, 1, ["righteous", "grace"], { master: true, syn: [["heal_circle", 0.06]] }],
  ],
};

export const SPELLS: Record<string, SpellDef> = {};
export const SPELL_LIST: SpellDef[] = [];

for (const cat of CATEGORIES) {
  TABLE[cat.id].forEach(([key, de, en, arch, cd, p, icon, row, col, parents, x], index) => {
    const id = (k: string) => `spell.${cat.id}.${k}`;
    const def: SpellDef = {
      ...p,
      id: id(key),
      cat: cat.id,
      index,
      name: { de, en },
      arch,
      cd,
      icon: `icon_${icon}`,
      reqLevel: ROW_LEVELS[row],
      kind: x?.master ? "master" : arch === "talent" ? "talent" : "active",
      row,
      col,
      parents: parents.map(id),
      syn: (x?.syn ?? []).map(([from, per]) => ({ from: id(from), per })),
      talent: x?.talent ? { key: x.talent[0], per: x.talent[1] } : undefined,
    };
    SPELLS[def.id] = def;
    SPELL_LIST.push(def);
  });
}

/** Rank damage and healing grow by this much per rank above 1 (ranks are flatter than they used to be). */
export const RANK_DMG = 0.2;

/** Spell values at a rank: +20 % damage, +10 % duration and -5 % cooldown per rank above 1. */
export function scaled(def: SpellDef, rank: number) {
  const r = Math.max(1, Math.min(5, rank)) - 1;
  return {
    dmg: (def.dmg ?? 0) * (1 + RANK_DMG * r),
    dur: (def.dur ?? 0) * (1 + 0.1 * r),
    cd: def.cd * (1 - 0.05 * r),
    heal: (def.heal ?? 0) * (1 + 0.1 * r),
    shield: (def.shield ?? 0) * (1 + 0.1 * r),
    summonHp: (def.summon?.hp ?? 0) * (1 + 0.15 * r),
    summonDmg: (def.summon?.dmg ?? 0) * (1 + 0.2 * r),
  };
}

/** Bonus of a spell from its synergies (+per for each rank in the source), as a factor. */
export function synergyMul(def: Pick<SpellDef, "syn">, skills: Record<string, number>): number {
  let s = 0;
  for (const y of def.syn) s += y.per * (skills[y.from] ?? 0);
  return 1 + s;
}

/** Points a hero has spent in one tree. */
export function treePoints(skills: Record<string, number>, cat: Category): number {
  let s = 0;
  for (const [id, r] of Object.entries(skills)) if (SPELLS[id]?.cat === cat) s += r;
  return s;
}

/** Rank of a talent across all trees (a hero has each talent at most once, in its own tree). */
export function talentRank(skills: Record<string, number>, key: TalentKey): { rank: number; per: number } {
  const def = TALENT_BY_KEY[key];
  return { rank: skills[def.id] ?? 0, per: def.talent!.per };
}

const TALENT_BY_KEY = {} as Record<TalentKey, SpellDef>;
for (const d of SPELL_LIST) if (d.talent) TALENT_BY_KEY[d.talent.key] = d;

/** The hero's favourite tree, shown as a tip (heroes can still learn every tree). */
export function favouriteTree(look: string): Category | null {
  return CATEGORIES.find((c) => c.look === look)?.id ?? null;
}

/**
 * Hunter skills the hero shoots with the bow: they scale with the bow instead of the average
 * gear, carry its enchantments and legendary power, and show the bow on the cast.
 * Traps, buffs and the turret are hunter skills without the bow.
 */
export function bowSkill(def: Pick<SpellDef, "cat" | "arch" | "shoot" | "id">): boolean {
  if (def.cat !== "hunter") return false;
  return def.arch === "projectile" || def.arch === "chain" || def.arch === "rain" || (def.arch === "dash" && !!def.shoot);
}
