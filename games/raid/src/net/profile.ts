// What a co-op guest tells the host about its hero, and what the guest keeps from the host.
// The host only needs the fighting part of a profile (level, spells, the three equipped items);
// everything arrives from another browser, so it is checked before it builds a hero.

import { ENCHANTS, ENCHANT_SLOTS, EQUIP_SLOTS, ITEMS, slotKind, type Slot } from "../game/content/items";
import { SPELLS } from "../game/content/spells";
import { MAX_LEVEL, MAX_SKILL_RANK, MAX_TIER, maxItemPower, slotUnlocked, xpForLevel } from "../game/progression";
import { ATTR_KEYS, attrPointsTotal, emptyEquipped, makeItem, missionUnlocked, newProfile } from "../game/profile";
import { lootTierCap } from "../game/content/missions";
import { HERO_LOOKS } from "../engine/world";
import type { ItemInstance, ProfileData } from "../save/schema";
import { SUPPLY_IDS } from "../game/economy";

export interface HeroCard {
  name: string;
  look: string;
  level: number;
  skills: Record<string, number>;
  spellMods?: Record<string, number>;
  loadout: (string | null)[];
  gear: (ItemInstance | null)[]; // in EQUIP_SLOTS order (the first three are melee, ranged, armour)
  attrs?: Record<string, number>;
  charms?: ItemInstance[];
  supplies?: string[]; // merchant supplies for this mission
}


export function heroCard(p: ProfileData): HeroCard {
  const byUid = (uid: string | null) => (uid ? (p.inventory.find((i) => i.uid === uid) ?? null) : null);
  return {
    name: p.name,
    look: p.look,
    level: p.level,
    skills: { ...p.skills },
    spellMods: { ...(p.spellMods ?? {}) },
    loadout: [...p.loadout],
    gear: EQUIP_SLOTS.map((s) => byUid(p.equipped[s])),
    attrs: { ...(p.attrs ?? {}) },
    charms: p.inventory.filter((i) => ITEMS[i.def]?.slot === "charm").slice(0, 10),
    supplies: [...(p.supplies ?? [])],
  };
}

export function cleanName(v: unknown): string {
  const s = typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 20) : "";
  return s || "Held";
}

function cleanItem(raw: unknown, slot: Slot, uid = `g-${slot}`): ItemInstance | null {
  if (!raw || typeof raw !== "object") return null;
  const it = raw as ItemInstance;
  const def = typeof it.def === "string" ? ITEMS[it.def] : undefined;
  if (!def || def.slot !== slot) return null;
  const rarity = ["common", "rare", "epic", "relic"].includes(it.rarity) ? it.rarity : "common";
  if (!!def.relic !== (rarity === "relic")) return null;
  const power = Number.isInteger(it.power) ? Math.max(1, Math.min(maxItemPower(3, MAX_TIER), it.power)) : 1;
  const maxLvl = rarity === "common" ? 1 : rarity === "rare" ? 2 : 3;
  const seen = new Set<string>();
  const enchants = (Array.isArray(it.enchants) ? it.enchants : [])
    .filter((e) => e && ENCHANTS[e.id]?.slots.includes(slot) && !seen.has(e.id) && seen.add(e.id))
    .slice(0, ENCHANT_SLOTS[rarity])
    .map((e) => ({ id: e.id, level: Number.isInteger(e.level) ? Math.max(1, Math.min(maxLvl, e.level)) : 1 }));
  const forge = Number.isInteger(it.forge) ? Math.max(0, Math.min(99, it.forge as number)) : 0;
  return { uid, def: def.id, rarity, power, enchants, ...(forge ? { forge } : {}) };
}

/** A stand-in profile for another player's hero on the host. Never saved. */
export function profileFromCard(raw: unknown): ProfileData {
  const c = (raw && typeof raw === "object" ? raw : {}) as Partial<HeroCard>;
  const look = typeof c.look === "string" && HERO_LOOKS.includes(c.look) ? c.look : "lancelot";
  const p = newProfile(cleanName(c.name), look, 1);
  p.level = Number.isInteger(c.level) ? Math.max(1, Math.min(MAX_LEVEL, c.level as number)) : 1;
  p.xp = xpForLevel(p.level);
  p.skillPoints = 0;
  p.skills = {};
  if (c.skills && typeof c.skills === "object") {
    for (const [id, rank] of Object.entries(c.skills)) {
      if (!SPELLS[id] || !Number.isInteger(rank)) continue;
      p.skills[id] = Math.max(1, Math.min(MAX_SKILL_RANK, rank));
    }
  }
  p.spellMods = {};
  if (c.spellMods && typeof c.spellMods === "object") {
    for (const [id, m] of Object.entries(c.spellMods)) if ((m === 0 || m === 1) && p.skills[id] === MAX_SKILL_RANK) p.spellMods[id] = m;
  }
  const lo = Array.isArray(c.loadout) ? c.loadout : [];
  p.loadout = p.loadout.map((_, i) => (typeof lo[i] === "string" && p.skills[lo[i] as string] && SPELLS[lo[i] as string]?.kind !== "talent" && slotUnlocked(p.level, i) ? (lo[i] as string) : null));
  // Only the guest's own equipped items, not the starter kit of a fresh profile.
  p.inventory = [];
  p.equipped = emptyEquipped();
  const gear = Array.isArray(c.gear) ? c.gear : [];
  EQUIP_SLOTS.forEach((slot, i) => {
    const it = cleanItem(gear[i], slotKind(slot), `g-${slot}`);
    if (!it) return;
    p.inventory.push(it);
    p.equipped[slot] = it.uid;
  });
  const charms = Array.isArray(c.charms) ? c.charms.slice(0, 10) : [];
  charms.forEach((raw, i) => {
    const it = cleanItem(raw, "charm", `g-charm${i}`);
    if (it) p.inventory.push(it);
  });
  // Spent attribute points, within what the level allows.
  let left = attrPointsTotal(p.level);
  const a = { str: 0, dex: 0, vit: 0, spi: 0 };
  const ra: Record<string, unknown> = c.attrs && typeof c.attrs === "object" ? c.attrs : {};
  for (const k of ATTR_KEYS) {
    const v = Number.isInteger(ra[k]) ? Math.max(0, Math.min(left, ra[k] as number)) : 0;
    a[k] = v;
    left -= v;
  }
  p.attrs = a;
  p.supplies = Array.isArray(c.supplies) ? [...new Set(c.supplies.filter((x): x is string => typeof x === "string" && SUPPLY_IDS.has(x)))] : [];
  return p;
}

/**
 * An item the host rolled for this guest. It gets a fresh id from the guest's own profile and
 * stays within the power the guest's save may hold, so the save still passes its checks.
 */
export function receivedItem(p: ProfileData, raw: unknown): ItemInstance | null {
  if (!raw || typeof raw !== "object") return null;
  const def = typeof (raw as ItemInstance).def === "string" ? ITEMS[(raw as ItemInstance).def] : undefined;
  if (!def) return null;
  const it = cleanItem(raw, def.slot);
  if (!it) return null;
  return makeItem(p, it.def, it.rarity, Math.min(it.power, maxItemPower(p.maxDifficulty, lootTierCap(p.missions, p.story))), it.enchants);
}

/** Whether a guest may book a co-op win as its own completed mission, and on which difficulty. */
export function coopCredit(p: ProfileData, missionId: string, difficulty: number): { ok: boolean; difficulty: number } {
  // Credit goes to the hardest difficulty on which the guest has this mission open.
  for (let d = Math.max(0, Math.min(difficulty, p.maxDifficulty)); d >= 0; d--) {
    if (missionUnlocked(p, missionId, d)) return { ok: true, difficulty: d };
  }
  return { ok: false, difficulty: 0 };
}
