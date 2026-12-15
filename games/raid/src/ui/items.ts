// Item names, tiles and item cards shared by the inventory, the chest, the merchant and the smith.

import { ITEM_ORIGIN, RELIC_LORE } from "../game/content/lore";
import { h } from "./dom";
import { t, tr, getLang } from "../i18n";
import {
  ENCHANTS, ENCHANT_SUFFIX, ITEMS, RARITY_NAMES, RELIC_POWERS, requirement,
  type ArmorDef, type GearDef, type MeleeDef, type RangedDef, type Slot,
} from "../game/content/items";
import { movesetOf, rangedKind, RANGED_DESC } from "../game/content/movesets";
import { isCarried, itemByUid, missingFor, targetSlot, wearAttrs } from "../game/profile";
import { statMultiplier } from "../game/progression";
import { itemIconImg } from "../engine/icons";
import type { ItemInstance, ProfileData } from "../save/schema";

export const L = (de: string, en: string) => (getLang() === "en" ? en : de);

const RARITY_EN: Record<string, string> = { common: "Common", rare: "Rare", epic: "Epic", relic: "Legendary" };
export const RARITY_ORDER = ["common", "rare", "epic", "relic"] as const;

export const SLOT_NAMES: Record<Slot, [string, string]> = {
  melee: ["Nahkampf", "Melee"],
  ranged: ["Fernkampf", "Ranged"],
  armor: ["Brust", "Chest"],
  head: ["Kopf", "Head"],
  hands: ["Hände", "Hands"],
  belt: ["Gürtel", "Belt"],
  feet: ["Füße", "Feet"],
  amulet: ["Amulett", "Amulet"],
  ring: ["Ring", "Ring"],
  charm: ["Glücksbringer", "Charm"],
};
export const slotName = (s: Slot) => L(...SLOT_NAMES[s]);

/** Base name plus, for rare and epic items, the suffix of the strongest property ("… der Bärenkraft"). */
export function itemName(it: ItemInstance) {
  const d = ITEMS[it.def];
  let name = d ? tr(d.name) : it.def;
  if ((it.rarity === "rare" || it.rarity === "epic") && it.enchants.length) {
    const best = [...it.enchants].sort((a, b) => b.level - a.level)[0];
    const suf = ENCHANT_SUFFIX[best.id];
    if (suf) name += ` ${tr(suf)}`;
  }
  return name + (it.forge ? ` +${it.forge}` : "");
}

export function rarityName(it: ItemInstance) {
  return getLang() === "en" ? RARITY_EN[it.rarity] : RARITY_NAMES[it.rarity];
}

export function rarityLabel(r: string) {
  return getLang() === "en" ? RARITY_EN[r] : RARITY_NAMES[r as keyof typeof RARITY_NAMES];
}

/** Colour key above a list of items: one gem per rarity with how many of each there are. */
export function rarityLegend(items: ItemInstance[]) {
  return h("div", { class: "rarity-legend" },
    RARITY_ORDER.map((r) => h("span", { class: `rl ${r}` }, h("i", { class: "gem" }), rarityLabel(r), h("b", null, String(items.filter((i) => i.rarity === r).length)))),
  );
}

export function itemTile(p: ProfileData, it: ItemInstance, selected: boolean, onclick: () => void, worn = false) {
  const lacks = !worn && ITEMS[it.def]?.slot !== "charm" && !!missingFor(p, it);
  return h("button", { class: `item ${it.rarity} ${selected ? "sel" : ""} ${lacks ? "lacks" : ""}`, onclick, title: `${itemName(it)} · ${rarityName(it)}` },
    itemIconImg(it.def, it.rarity, 96),
    h("i", { class: "gem" }),
    h("span", { class: "pw" }, String(it.power)),
    worn ? h("span", { class: "eq" }, "E") : null,
    it.forge ? h("span", { class: "fg" }, `+${it.forge}`) : null,
  );
}

const pct = (v: number) => `${Math.round(v * 100)} %`;

/** Numbers of an item, its properties and its legendary power. */
export function itemLines(it: ItemInstance, p?: ProfileData): HTMLElement[] {
  const d = ITEMS[it.def];
  const mul = statMultiplier(it.power);
  const lines: HTMLElement[] = [];
  const line = (k: string, v: string) => h("div", { class: "statline" }, h("span", null, k), h("span", null, v));
  if (d?.slot === "melee") {
    const m = d as MeleeDef;
    lines.push(line(t("damage"), (m.damage * mul).toFixed(1)), line(t("speed"), `${m.speed.toFixed(2)}/s`));
    const ms = movesetOf(m.id);
    lines.push(h("div", { class: "r-common" }, `${tr(ms.name)}: ${tr(ms.desc)}`));
  } else if (d?.slot === "ranged") {
    const r = d as RangedDef;
    lines.push(line(t("damage"), (r.damage * mul).toFixed(1)), line(t("speed"), `${r.speed.toFixed(2)}/s`));
    lines.push(h("div", { class: "r-common" }, tr(RANGED_DESC[rangedKind(r.id)])));
  } else if (d) {
    const a = d as Partial<Omit<ArmorDef, "slot">> & Partial<Omit<GearDef, "slot">> & { slot: Slot };
    if (a.health) lines.push(line(t("health"), `+${Math.round(a.health * mul)}`));
    if (a.reduction) lines.push(line(t("armor"), pct(a.reduction)));
    if (a.moveSpeed) lines.push(line(t("move_speed"), `${a.moveSpeed > 0 ? "+" : ""}${pct(a.moveSpeed)}`));
    if (a.cooldown) lines.push(line(t("cooldown"), `-${pct(a.cooldown)}`));
    if (a.dodgeCooldown) lines.push(line(L("Ausweichrolle", "Dodge roll"), `-${pct(a.dodgeCooldown)}`));
    if (a.attackSpeed) lines.push(line(L("Angriffstempo", "Attack speed"), `+${pct(a.attackSpeed)}`));
    if (a.crit) lines.push(line(L("Kritische Treffer", "Critical hits"), `+${pct(a.crit)}`));
    if (a.potion) lines.push(line(L("Heiltrank", "Potion"), L(`heilt und lädt ${pct(a.potion)} besser`, `heals and recharges ${pct(a.potion)} better`)));
    if (a.slot === "charm") lines.push(h("div", { class: "r-common" }, L("Wirkt im Gepäck (die besten 3 zählen).", "Works from the bag (the best 3 count).")));
  }
  const req = requirement(it.def, it.power);
  if (req.str || req.dex) {
    const have = p ? wearAttrs(p, it.uid) : null;
    const parts: HTMLElement[] = [];
    if (req.str) parts.push(h("span", { class: have && have.str < req.str ? "down" : "" }, `${req.str} ${L("Kraft", "Strength")}`));
    if (req.dex) parts.push(h("span", { class: have && have.dex < req.dex ? "down" : "" }, `${req.dex} ${L("Geschick", "Dexterity")}`));
    lines.push(h("div", { class: "req" }, L("Braucht ", "Needs "), ...parts.flatMap((x, i) => (i ? [" · ", x] : [x]))));
  }
  for (const e of it.enchants) {
    const ed = ENCHANTS[e.id];
    if (ed) lines.push(h("div", { class: "r-rare" }, `${tr(ed.name)} ${"I".repeat(e.level)}: ${tr(ed.desc(e.level))}`));
  }
  if (d && "relic" in d && d.relic) {
    lines.push(h("div", { class: "r-relic" }, tr(RELIC_POWERS[d.relic] ?? { de: "", en: "" })));
  }
  // Where the piece comes from: a line of history, and the legend for legendaries.
  const lore = RELIC_LORE[it.def];
  if (lore) lines.push(h("div", { class: "lore legend" }, `„${tr(lore)}“`));
  else if (ITEM_ORIGIN[it.def]) lines.push(h("div", { class: "lore" }, tr(ITEM_ORIGIN[it.def])));
  if (p && isCarried(p, it.uid)) lines.push(h("div", { class: "lore carried" }, t("fol_carried")));
  return lines;
}

/** What the hero wears where this item would go. */
export function wornFor(p: ProfileData, it: ItemInstance): ItemInstance | undefined {
  const s = targetSlot(p, it);
  const w = s ? itemByUid(p, p.equipped[s]) : undefined;
  return w && w.uid !== it.uid ? w : undefined;
}

/** "▲ +12" against what the hero wears in that slot. */
export function versusWorn(p: ProfileData, it: ItemInstance): HTMLElement | null {
  if (ITEMS[it.def]?.slot === "charm") return null;
  const worn = wornFor(p, it);
  if (!worn) return h("span", { class: "up" }, L("▲ neu", "▲ new"));
  const d = it.power - worn.power;
  return h("span", { class: d > 0 ? "up" : d < 0 ? "down" : "muted" }, d > 0 ? `▲ +${d} ${t("power")}` : d < 0 ? `▼ ${d} ${t("power")}` : `= ${t("power")}`);
}

/** The card of one item: name, rarity, level, kind and lines. */
export function itemCard(p: ProfileData, it: ItemInstance, head?: string, worn = false): HTMLElement {
  const kind = ITEMS[it.def]?.slot;
  return h("div", { class: `plaque item-card stack ${worn ? "worn" : ""}` },
    head ? h("div", { class: `card-head ${worn ? "worn" : "bag"}` }, worn ? `✓ ${head}` : head) : null,
    h("div", { class: `name r-${it.rarity}` }, itemName(it)),
    h("div", { class: "muted-ink" }, `${rarityName(it)} · ${kind ? slotName(kind) : ""} · ${t("power")} ${it.power}`),
    ...itemLines(it, p),
  );
}
