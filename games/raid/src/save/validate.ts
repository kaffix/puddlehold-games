// Load-time plausibility check. Even a forged save that passes the cryptographic check
// (someone extracted the key) usually fails here, because the values must fit the game's
// own formulas: XP to level, skill points to level, item power to difficulty and so on.

import type { ProfileData, ItemInstance } from "./schema";
import { ITEMS, ENCHANTS, ENCHANT_SLOTS, EQUIP_SLOTS, slotKind } from "../game/content/items";
import { MASTER_POINTS, SPELLS, treePoints } from "../game/content/spells";
import { spellMods } from "../game/content/spellmods";
import { FINAL_MISSION, MISSION_BY_ID, lootTierCap } from "../game/content/missions";
import { MAX_LEVEL, MAX_SKILL_RANK, MAX_TIER, SPELL_SLOTS, levelForXp, maxItemPower, totalSkillPoints, xpForLevel } from "../game/progression";
import { ATTR_KEYS, INVENTORY_LIMIT, MAX_CURRENCY, SHARED_LIMIT, STASH_LIMIT, attrPointsTotal } from "../game/profile";
import { SUPPLY_IDS, maxEnchantLevel } from "../game/economy";
import { validStory } from "../story/state";

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

const RARITIES = new Set(["common", "rare", "epic", "relic"]);
const isInt = (v: unknown, lo = 0, hi = Number.MAX_SAFE_INTEGER): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
const isStr = (v: unknown, max = 200): v is string => typeof v === "string" && v.length <= max;

export function validateProfile(raw: unknown, now = Date.now()): ValidationResult {
  const errors: string[] = [];
  const fail = (m: string) => errors.push(m);
  if (typeof raw !== "object" || raw === null) return { ok: false, errors: ["not an object"] };
  const p = raw as ProfileData;

  if (!isStr(p.profileId, 36) || !/^[0-9a-f-]{36}$/.test(p.profileId)) fail("profileId");
  if (!isStr(p.name, 20)) fail("name");
  if (!isStr(p.look, 20) || !/^[a-zA-Z]+$/.test(p.look)) fail("look");
  if (!isInt(p.createdAt) || p.createdAt > now + 86_400_000) fail("createdAt");
  if (!isInt(p.playtimeSec, 0, 100 * 365 * 86400)) fail("playtime");

  // Level and XP must match the curve exactly.
  if (!isInt(p.level, 1, MAX_LEVEL)) fail("level");
  if (!isInt(p.xp, 0, xpForLevel(MAX_LEVEL))) fail("xp");
  else if (p.level !== levelForXp(p.xp)) fail("level does not match xp");

  // Skill points: spent + unspent = earned.
  if (!isInt(p.skillPoints, 0, 1000)) fail("skillPoints");
  if (typeof p.skills !== "object" || p.skills === null) fail("skills");
  else {
    let spent = 0;
    for (const [id, rank] of Object.entries(p.skills)) {
      const def = SPELLS[id];
      if (!def) fail(`unknown spell ${id}`);
      if (!isInt(rank, 1, MAX_SKILL_RANK)) fail(`rank ${id}`);
      else spent += rank;
      if (def && def.reqLevel > p.level) fail(`spell above level ${id}`);
      if (def && def.parents.length && !def.parents.some((x) => (p.skills[x] ?? 0) > 0)) fail(`spell without parent ${id}`);
      if (def?.kind === "master" && treePoints(p.skills, def.cat) < MASTER_POINTS) fail(`masterpiece without tree ${id}`);
    }
    if (Object.keys(p.skills).filter((id) => SPELLS[id]?.kind === "master").length > 1) fail("more than one masterpiece");
    if (isInt(p.level, 1, MAX_LEVEL) && spent + p.skillPoints !== totalSkillPoints(p.level)) fail("skill points do not add up");
  }
  if (p.spellMods !== undefined) {
    if (typeof p.spellMods !== "object" || p.spellMods === null) fail("spellMods");
    else for (const [id, m] of Object.entries(p.spellMods)) if ((m !== 0 && m !== 1) || p.skills?.[id] !== MAX_SKILL_RANK || !SPELLS[id] || !spellMods(SPELLS[id])) fail(`spellMod ${id}`);
  }
  if (p.bounties !== undefined) {
    const b = p.bounties;
    if (!b || typeof b.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(b.day) || !Array.isArray(b.done) || b.done.length > 3
      || b.done.some((i) => !isInt(i, 0, 2)) || new Set(b.done).size !== b.done.length) fail("bounties");
  }
  if (!Array.isArray(p.loadout) || p.loadout.length !== SPELL_SLOTS) fail("loadout");
  else for (const s of p.loadout) if (s !== null && !(isStr(s) && p.skills?.[s] && SPELLS[s]?.kind !== "talent")) fail(`loadout ${s}`);

  // Currency.
  if (!p.currency || !isInt(p.currency.taler, 0, MAX_CURRENCY) || !isInt(p.currency.splitter, 0, MAX_CURRENCY)) fail("currency");

  // Difficulty and campaign.
  if (!isInt(p.maxDifficulty, 0, 3)) fail("maxDifficulty");
  if (typeof p.missions !== "object" || p.missions === null) fail("missions");
  else {
    for (const [id, m] of Object.entries(p.missions)) {
      const def = MISSION_BY_ID[id];
      if (!def) fail(`unknown mission ${id}`);
      if (!m || typeof m.completed !== "boolean" || !isInt(m.bestDifficulty, 0, 3) || !Array.isArray(m.sideGoals)) fail(`mission ${id}`);
      if (def?.requires && m?.completed && !p.missions[def.requires]?.completed) fail(`mission order ${id}`);
      if (m && m.bestDifficulty > p.maxDifficulty) fail(`mission difficulty ${id}`);
    }
    // Higher difficulties are only unlocked by beating the final mission.
    const throne = p.missions[FINAL_MISSION];
    if (isInt(p.maxDifficulty, 0, 3) && p.maxDifficulty > 0 && (!throne || throne.bestDifficulty < p.maxDifficulty - 1)) {
      fail("difficulty unlocked without beating the throne room");
    }
  }
  if (!Array.isArray(p.campaignFlags) || p.campaignFlags.length > 500 || !p.campaignFlags.every((f) => isStr(f, 80))) fail("flags");

  // Items.
  const cap = isInt(p.maxDifficulty, 0, 3) ? maxItemPower(p.maxDifficulty, lootTierCap(p.missions ?? {}, p.story)) : 0;
  if (!Array.isArray(p.inventory) || p.inventory.length > INVENTORY_LIMIT) fail("inventory");
  else {
    const uids = new Set<string>();
    for (const it of p.inventory) checkItem(it, cap, uids, fail);
    const worn = new Set<string>();
    for (const slot of EQUIP_SLOTS) {
      const uid = p.equipped?.[slot];
      if (uid === null || uid === undefined) continue;
      const it = p.inventory.find((i) => i.uid === uid);
      if (!it) fail(`equipped ${slot} missing`);
      else if (ITEMS[it.def]?.slot !== slotKind(slot)) fail(`equipped ${slot} wrong slot`);
      if (worn.has(uid)) fail(`equipped twice ${slot}`);
      worn.add(uid);
    }
    // The hero's own chest compartment shares the id space with the bag.
    if (p.stash !== undefined) {
      if (!Array.isArray(p.stash) || p.stash.length > STASH_LIMIT) fail("stash");
      else for (const it of p.stash) checkItem(it, cap, uids, fail);
    }
  }
  // The shared compartment comes from any of the player's heroes, so it only has to fit the game's highest level.
  if (p.shared !== undefined) {
    const sh = p.shared;
    if (!sh || !isInt(sh.v, 0) || !Array.isArray(sh.items) || sh.items.length > SHARED_LIMIT) fail("shared");
    else {
      const ids = new Set<string>();
      for (const it of sh.items) checkItem(it, maxItemPower(3, MAX_TIER), ids, fail);
    }
  }
  if (p.attrs !== undefined) {
    const a = p.attrs as unknown as Record<string, unknown>;
    if (!a || typeof a !== "object" || !ATTR_KEYS.every((k) => isInt(a[k], 0, 1000))) fail("attrs");
    else if (isInt(p.level, 1, MAX_LEVEL) && ATTR_KEYS.reduce((n, k) => n + (a[k] as number), 0) > attrPointsTotal(p.level)) fail("attribute points do not add up");
  }

  if (p.missionState !== null) {
    const s = p.missionState;
    if (!s || !MISSION_BY_ID[s.missionId] || !isInt(s.checkpoint, 0, 50) || !isInt(s.difficulty, 0, p.maxDifficulty)) fail("missionState");
    else if (!isInt(s.hp, 0, 100000) || !isInt(s.lives, 0, 10) || !isInt(s.arrows, 0, 999)) fail("missionState values");
    else if (s.fog !== undefined && (typeof s.fog !== "string" || s.fog.length > 20000 || !/^[A-Za-z0-9+/=]*$/.test(s.fog))) fail("missionState fog");
  }

  if (!validStory(p.story)) fail("story");

  if (!p.stats || !["kills", "deaths", "chests", "secrets"].every((k) => isInt((p.stats as Record<string, unknown>)[k]))) fail("stats");
  if (!isInt(p.shopSeed, 0, 2 ** 32) || !isInt(p.itemCounter, 0)) fail("counters");

  // Merchant supplies and a pending smith choice (both optional, added later).
  if (p.supplies !== undefined) {
    if (!Array.isArray(p.supplies) || p.supplies.length > SUPPLY_IDS.size || new Set(p.supplies).size !== p.supplies.length || !p.supplies.every((s) => SUPPLY_IDS.has(s))) fail("supplies");
  }
  if (p.enchantChoice !== undefined && p.enchantChoice !== null) {
    const c = p.enchantChoice;
    const it = Array.isArray(p.inventory) ? p.inventory.find((i) => i.uid === c?.uid) : undefined;
    const def = it && ITEMS[it.def];
    if (!it || !def || !isInt(c.index, 0, it.enchants.length - 1) || !Array.isArray(c.options) || !c.options.length || c.options.length > 3) fail("enchantChoice");
    else for (const o of c.options) if (!ENCHANTS[o?.id]?.slots.includes(def.slot) || !isInt(o.level, 1, maxEnchantLevel(it.rarity))) fail("enchantChoice option");
  }

  return { ok: errors.length === 0, errors };
}

function checkItem(it: ItemInstance, cap: number, uids: Set<string>, fail: (m: string) => void) {
  if (!it || !isStr(it.uid, 40) || uids.has(it.uid)) return fail("item uid");
  uids.add(it.uid);
  const def = ITEMS[it.def];
  if (!def) return fail(`unknown item ${it.def}`);
  if (!RARITIES.has(it.rarity)) return fail(`rarity ${it.uid}`);
  if (def.relic && it.rarity !== "relic") fail(`relic rarity ${it.uid}`);
  if (!def.relic && it.rarity === "relic") fail(`fake relic ${it.uid}`);
  if (!isInt(it.power, 1, cap)) fail(`power ${it.uid}`);
  if (it.forge !== undefined && !isInt(it.forge, 0, 999)) fail(`forge ${it.uid}`);
  if (!Array.isArray(it.enchants) || it.enchants.length > ENCHANT_SLOTS[it.rarity]) return fail(`enchants ${it.uid}`);
  const seen = new Set<string>();
  for (const e of it.enchants) {
    const ed = ENCHANTS[e?.id];
    if (!ed || !ed.slots.includes(def.slot) || seen.has(e.id)) fail(`enchant ${it.uid}`);
    if (!isInt(e?.level, 1, maxEnchantLevel(it.rarity))) fail(`enchant level ${it.uid}`);
    seen.add(e?.id);
  }
}
