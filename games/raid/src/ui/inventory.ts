// Inventory (I), character sheet (C) and the treasure chest in the camp, after Diablo 2:
// ten places around the hero, a big bag where every item takes one place, attribute points
// and a chest with the hero's own compartment and one all heroes share.

import type { App } from "../app";
import { h, img } from "./dom";
import { t } from "../i18n";
import { spriteUrl, sprite } from "../engine/assets";
import { play } from "../engine/audio";
import { EQUIP_SLOTS, ITEMS, slotKind, type EquipSlot } from "../game/content/items";
import {
  ACTIVE_CHARMS, ATTR_KEYS, INVENTORY_LIMIT, SHARED_LIMIT, STASH_LIMIT, activeCharms, addAttr, attrsOf, equip, freeAttrPoints, fromShared, fromStash,
  isEquipped, itemByUid, missingFor, resetAttrs, salvage, salvageValue, sortItems, stashOf, toShared, toStash, unequip, wornAt, type AttrKey,
} from "../game/profile";
import { ATTR_EFFECT, NIGHTMARE_RES, RES_CAP, effectiveRes, heroStats } from "../game/stats";
import { xpForLevel } from "../game/progression";
import type { ItemInstance, ProfileData, SharedStash } from "../save/schema";
import { L, itemCard, itemTile, rarityLegend, slotName, wornFor } from "./items";
import { ico, type IconName } from "./icons";

let selItem: string | null = null;
// Manual double-click: every click re-renders the tiles, so the browser's dblclick never fires.
let lastClick = { uid: "", at: 0 };
let stashPage: "own" | "shared" = "own";

/** Opens the inventory with this item selected (merchant's mystery chest). */
export function selectItem(uid: string) {
  selItem = uid;
}

function lackText(lack: { str: number; dex: number }) {
  return L(`Dir fehlen ${[lack.str ? `${lack.str} Kraft` : "", lack.dex ? `${lack.dex} Geschick` : ""].filter(Boolean).join(" und ")}. Verteile Punkte im Charakterbogen (C).`,
    `You lack ${[lack.str ? `${lack.str} Strength` : "", lack.dex ? `${lack.dex} Dexterity` : ""].filter(Boolean).join(" and ")}. Spend points on the character sheet (C).`);
}

function isDouble(uid: string) {
  const now = performance.now();
  const d = lastClick.uid === uid && now - lastClick.at < 500;
  lastClick = d ? { uid: "", at: 0 } : { uid, at: now };
  return d;
}

// ---------- hover card ----------

const finePointer = () => typeof matchMedia === "function" && matchMedia("(pointer: fine)").matches;
let tip: HTMLElement | null = null;

function hideTip() {
  tip?.remove();
  tip = null;
}

/** Diablo-style hover card: the item, and beside it what is worn in that place. */
function hover(el: HTMLElement, p: ProfileData, it: ItemInstance) {
  if (!finePointer()) return;
  el.addEventListener("mouseenter", () => {
    hideTip();
    const worn = isEquipped(p, it.uid) ? undefined : wornFor(p, it);
    tip = h("div", { class: "item-tip" },
      itemCard(p, it, isEquipped(p, it.uid) ? L("Ausgerüstet", "Equipped") : worn ? L("Im Gepäck", "In the bag") : undefined, isEquipped(p, it.uid)),
      worn ? itemCard(p, worn, L("Ausgerüstet", "Equipped"), true) : null,
    );
    document.body.append(tip);
    place(el);
  });
  el.addEventListener("mouseleave", hideTip);
}

function place(anchor: HTMLElement) {
  if (!tip) return;
  const r = anchor.getBoundingClientRect();
  const w = tip.offsetWidth;
  const hh = tip.offsetHeight;
  let x = r.right + 10;
  if (x + w > innerWidth - 8) x = r.left - w - 10;
  x = Math.max(8, x);
  const y = Math.max(8, Math.min(innerHeight - hh - 8, r.top - 10));
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}

// ---------- drag and drop ----------

function draggable(el: HTMLElement, uid: string, from: string) {
  el.draggable = true;
  el.addEventListener("dragstart", (e) => {
    hideTip();
    e.dataTransfer?.setData("text/plain", JSON.stringify({ uid, from }));
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
  });
}

function dropZone(el: HTMLElement, onDrop: (uid: string, from: string) => void) {
  el.addEventListener("dragover", (e) => {
    e.preventDefault();
    el.classList.add("drop-on");
  });
  el.addEventListener("dragleave", () => el.classList.remove("drop-on"));
  el.addEventListener("drop", (e) => {
    e.preventDefault();
    el.classList.remove("drop-on");
    try {
      const d = JSON.parse(e.dataTransfer?.getData("text/plain") ?? "{}") as { uid?: string; from?: string };
      if (d.uid) onDrop(d.uid, d.from ?? "");
    } catch {
      /* not ours */
    }
  });
}

function onRight(el: HTMLElement, fn: () => void) {
  el.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    fn();
  });
}

// ---------- the hero with ten places ----------

/** Place, position (px at full size), big tile, empty-slot icon. */
const DOLL: Record<EquipSlot, [number, number, boolean, IconName]> = {
  head: [32, 0, false, "slot_head"],
  armor: [10, 96, true, "slot_armor"],
  hands: [32, 240, false, "slot_hands"],
  melee: [10, 340, true, "slot_melee"],
  amulet: [352, 0, false, "slot_amulet"],
  ring1: [352, 96, false, "slot_ring"],
  ring2: [352, 196, false, "slot_ring"],
  ranged: [330, 340, true, "slot_ranged"],
  belt: [150, 366, false, "slot_belt"],
  feet: [234, 366, false, "slot_feet"],
};

function heroFigure(p: ProfileData): HTMLElement {
  const key = [`${p.look}_gear_s_idle1`, `${p.look}_s_idle1`, `${p.look}_idle1`].find((k) => sprite(k)) ?? `portrait_${p.look}`;
  return h("div", { class: "doll-hero" }, img(spriteUrl(key, 256)));
}

function dollPanel(p: ProfileData, sel: ItemInstance | undefined, pick: (uid: string) => void, commit: () => void): HTMLElement {
  const d = h("div", { class: "doll" }, heroFigure(p));
  for (const s of EQUIP_SLOTS) {
    const [x, y, big, glyph] = DOLL[s];
    const it = itemByUid(p, p.equipped[s]);
    const inner = it ? itemTile(p, it, it.uid === sel?.uid, () => pick(it.uid), true) : h("div", { class: "item empty" }, ico(glyph));
    if (it) {
      hover(inner, p, it);
      draggable(inner, it.uid, "worn");
      onRight(inner, () => { unequip(p, s); play("click"); commit(); });
    }
    const cell = h("div", { class: `doll-slot ${big ? "wide" : ""}`, style: `--x:${x};--y:${y}` }, inner, h("div", { class: "doll-lab" }, slotName(slotKind(s))));
    dropZone(cell, (uid) => {
      const di = itemByUid(p, uid);
      if (!di || ITEMS[di.def]?.slot !== slotKind(s)) return;
      if (equip(p, uid, s)) play("click");
      else play("thud");
      commit();
    });
    d.append(cell);
  }
  return d;
}

function quickStats(p: ProfileData): HTMLElement {
  const st = heroStats(p);
  const row = (a: string, b: string) => h("div", { class: "statline" }, h("span", null, a), h("span", null, b));
  return h("div", { class: "plain stack stats" },
    h("div", { class: "gold" }, t("stats")),
    row(t("health"), String(st.maxHp)),
    row(`${t("damage")} (${t("melee")})`, st.melee.damage.toFixed(1)),
    row(`${t("damage")} (${t("k_shoot")})`, st.ranged.damage.toFixed(1)),
    row(t("armor"), `${Math.round(st.reduction * 100)} %`),
    row(L("Feuer / Gift / Blitz", "Fire / poison / lightning"), `${Math.round(st.res.fire * 100)} / ${Math.round(st.res.poison * 100)} / ${Math.round(st.res.lightning * 100)} %`),
    h("div", { class: "muted small" }, L("Alle Werte und Attribute: ", "All stats and attributes: "), h("kbd", null, "C")),
  );
}

/** Bag cells: every item takes one place; empty places show how much room is left. */
function grid(cells: number, tiles: HTMLElement[], cls = ""): HTMLElement {
  const g = h("div", { class: `inv-cells ${cls}` }, ...tiles);
  for (let i = tiles.length; i < cells; i++) g.append(h("div", { class: "cell" }));
  return g;
}

export function gearTab(app: App, p: ProfileData, body: HTMLElement, commit: () => void) {
  hideTip();
  const bag = p.inventory.filter((i) => !isEquipped(p, i.uid));
  const sel = itemByUid(p, selItem) ?? itemByUid(p, p.equipped.melee);
  const wornCount = p.inventory.length - bag.length;
  const scrap = (uid: string) => {
    const i = bag.findIndex((it) => it.uid === uid);
    const next = bag[i + 1] ?? bag[i - 1];
    if (salvage(p, uid)) play("coin");
    selItem = next?.uid ?? null;
    commit();
  };
  const toggleWear = (it: ItemInstance) => {
    const at = wornAt(p, it.uid);
    if (at) unequip(p, at);
    else if (!equip(p, it.uid)) {
      // Say why: the detail line with the missing points may be off screen.
      const lack = missingFor(p, it);
      if (lack) app.toast(lackText(lack), "warn");
      return play("thud");
    }
    play("click");
    commit();
  };
  const pick = (uid: string) => {
    selItem = uid;
    const it = itemByUid(p, uid);
    if (isDouble(uid) && it && ITEMS[it.def]?.slot !== "charm") return toggleWear(it);
    commit();
  };
  const bagTiles = bag.map((it) => {
    const el = itemTile(p, it, it.uid === sel?.uid, () => pick(it.uid));
    el.addEventListener("click", (e) => {
      // Shift + click scraps common and rare finds on the spot (epic and legendary need the button).
      if (e.shiftKey && (it.rarity === "common" || it.rarity === "rare")) {
        e.stopImmediatePropagation();
        scrap(it.uid);
      }
    }, { capture: true });
    hover(el, p, it);
    draggable(el, it.uid, "bag");
    onRight(el, () => ITEMS[it.def]?.slot !== "charm" && toggleWear(it));
    return el;
  });
  const bagGrid = grid(INVENTORY_LIMIT - wornCount, bagTiles);
  dropZone(bagGrid, (uid, from) => {
    const at = from === "worn" ? wornAt(p, uid) : null;
    if (at) {
      unequip(p, at);
      play("click");
      commit();
    }
  });

  const worn = sel ? wornFor(p, sel) : undefined;
  const lack = sel && !isEquipped(p, sel.uid) && ITEMS[sel.def]?.slot !== "charm" ? missingFor(p, sel) : null;
  const detail = sel
    ? h("div", { class: "plain stack inv-detail" },
        h("div", { class: "detail-actions" },
          ITEMS[sel.def]?.slot === "charm"
            ? h("span", { class: "muted" }, activeCharms(p).some((c) => c.uid === sel.uid) ? L("✓ wirkt gerade", "✓ working now") : L("wirkt nicht (nur die besten 3)", "not working (best 3 only)"))
            : h("button", { class: "btn small", disabled: !!lack, onclick: () => toggleWear(sel) }, isEquipped(p, sel.uid) ? L("Ablegen", "Take off") : t("equip")),
          h("button", { class: "btn small danger", disabled: isEquipped(p, sel.uid), onclick: () => scrap(sel.uid) }, t("salvage_for", { t: salvageValue(sel).taler })),
        ),
        lack ? h("div", { class: "down" }, lackText(lack)) : null,
        h("div", { class: "cards" }, itemCard(p, sel, isEquipped(p, sel.uid) ? L("Ausgerüstet", "Equipped") : worn ? L("Im Gepäck", "In the bag") : undefined, isEquipped(p, sel.uid)), worn ? itemCard(p, worn, L("Ausgerüstet", "Equipped"), true) : null),
      )
    : null;

  const charms = activeCharms(p);
  body.replaceChildren(
    h("div", { class: "inv2" },
      h("div", { class: "stack inv-left" },
        h("div", { class: "plain doll-wrap" }, h("div", { class: "gold" }, L("Ausrüstung", "Equipment")), dollPanel(p, sel, pick, commit)),
        quickStats(p),
      ),
      h("div", { class: "stack inv-right" },
        h("div", { class: "row" },
          h("div", { class: "gold grow" }, `${t("inventory")} (${bag.length} / ${INVENTORY_LIMIT - wornCount})`),
          h("button", { class: "btn small", onclick: () => { sortItems(p.inventory); play("click"); commit(); } }, L("Sortieren", "Sort")),
        ),
        rarityLegend(bag),
        bagGrid,
        h("div", { class: "muted small key-only" }, L("Doppelklick oder Rechtsklick legt an und ab · Ziehen auf einen Platz geht auch · Shift + Klick verschrottet Gewöhnliches und Seltenes",
          "Double or right click equips and takes off · drag onto a place works too · Shift + click scraps common and rare items")),
        charms.length ? h("div", { class: "plaque charm-line" }, img(spriteUrl("relic_hufeisen", 32), "coin-ico"),
          L(`Glücksbringer wirken: ${charms.length} von ${ACTIVE_CHARMS}`, `Charms working: ${charms.length} of ${ACTIVE_CHARMS}`)) : null,
        detail,
      ),
    ),
  );
}

// ---------- character sheet ----------

const ATTR_INFO: Record<AttrKey, { icon: string; de: string; en: string; what: [string, string] }> = {
  str: { icon: "item_tomeStr", de: "Kraft", en: "Strength", what: [`+${ATTR_EFFECT.str * 100} % Nahkampfschaden je Punkt · schwere Waffen und Rüstungen`, `+${ATTR_EFFECT.str * 100}% melee damage per point · heavy weapons and armour`] },
  dex: { icon: "item_tomeAgi", de: "Geschick", en: "Dexterity", what: [`+${ATTR_EFFECT.dex * 100} % Fernkampfschaden, +${ATTR_EFFECT.dexCrit * 100} % Krit je Punkt · Bögen und Dolche`, `+${ATTR_EFFECT.dex * 100}% ranged damage, +${ATTR_EFFECT.dexCrit * 100}% crit per point · bows and daggers`] },
  vit: { icon: "item_potHealth", de: "Ausdauer", en: "Stamina", what: [`+${ATTR_EFFECT.vit} Leben je Punkt`, `+${ATTR_EFFECT.vit} health per point`] },
  spi: { icon: "item_tomeInt", de: "Geist", en: "Spirit", what: [`+${ATTR_EFFECT.spi * 100} % Zauberschaden, -${ATTR_EFFECT.spiCd * 100} % Abklingzeit je Punkt`, `+${ATTR_EFFECT.spi * 100}% spell damage, -${ATTR_EFFECT.spiCd * 100}% cooldowns per point`] },
};

export function charTab(app: App, p: ProfileData, body: HTMLElement, commit: () => void) {
  hideTip();
  const st = heroStats(p);
  const free = freeAttrPoints(p);
  const spent = attrsOf(p);
  const diff = app.world?.difficulty ?? p.maxDifficulty;
  const attrRow = (k: AttrKey) => {
    const i = ATTR_INFO[k];
    const total = st.attrs[k];
    const own = 10 + spent[k];
    return h("div", { class: "plaque attr-row" },
      img(spriteUrl(i.icon, 64), "attr-ico"),
      h("div", { class: "grow" }, h("div", { class: "attr-name" }, L(i.de, i.en)), h("div", { class: "attr-what" }, L(...i.what))),
      h("div", { class: "attr-val" }, String(total), total !== own ? h("div", { class: "attr-gear" }, `${own} + ${total - own}`) : null),
      h("button", {
        class: "btn small green attr-plus", disabled: free <= 0, title: L("Shift + Klick: 5 Punkte", "Shift + click: 5 points"),
        onclick: (e: MouseEvent) => { if (addAttr(p, k, e.shiftKey ? 5 : 1)) { play("click"); commit(); } },
      }, "+"),
    );
  };
  const pc = (v: number) => `${Math.round(v * 1000) / 10} %`;
  const grp = (title: string, rows: [string, string][]) =>
    h("div", { class: "plain stack char-grp" }, h("div", { class: "gold" }, title),
      ...rows.map(([a, b]) => h("div", { class: "statline" }, h("span", null, a), h("span", null, b))));
  const res = (k: "fire" | "poison" | "lightning", name: string, cls: string) => {
    const eff = effectiveRes(st.res[k], diff);
    return h("div", { class: "plaque res-box" }, name, h("b", { class: cls }, `${Math.round(eff * 100)} %`));
  };
  const xpNow = p.xp - xpForLevel(p.level);
  const xpNeed = Math.max(1, xpForLevel(p.level + 1) - xpForLevel(p.level));
  const critBase = (st.ench["ench.critical"] ?? 0) * 0.06 + st.crit;
  body.replaceChildren(
    h("div", { class: "char2" },
      h("div", { class: "plain stack char-left" },
        h("div", { class: "row" }, img(spriteUrl(`portrait_${p.look}`, 96), "char-portrait"),
          h("div", { class: "grow stack", style: "gap:4px" },
            h("div", { class: "gold char-title" }, p.name),
            h("div", null, `${t("level")} ${p.level}`),
            h("div", { class: "xpbar" }, h("i", { style: `width:${Math.min(100, (xpNow / xpNeed) * 100)}%` })),
            h("div", { class: "muted small" }, `${xpNow} / ${xpNeed} EP`))),
        h("div", { class: "row" }, h("div", { class: "gold grow" }, L("Attribute", "Attributes")),
          h("span", { class: `chip plaque ${free ? "attr-free" : ""}` }, L(`${free} Punkte frei`, `${free} points free`))),
        ...ATTR_KEYS.map(attrRow),
        h("div", { class: "row" },
          h("button", { class: "btn small", onclick: () => { resetAttrs(p); play("click"); commit(); } }, L("Punkte zurücksetzen (kostenlos)", "Reset points (free)")),
          h("span", { class: "muted small" }, L("5 Punkte pro Stufe", "5 points per level"))),
      ),
      h("div", { class: "stack char-right" },
        h("div", { class: "char-grid" },
          grp(L("Angriff", "Attack"), [
            [L("Nahkampfschaden", "Melee damage"), st.melee.damage.toFixed(1)],
            [L("Nahkampf pro Sekunde", "Melee per second"), st.melee.speed.toFixed(2)],
            [L("Fernkampfschaden", "Ranged damage"), st.ranged.damage.toFixed(1)],
            [L("Schüsse pro Sekunde", "Shots per second"), st.ranged.speed.toFixed(2)],
            [L("Kritische Treffer", "Critical hits"), pc(critBase)],
            [L("Zauberschaden", "Spell damage"), `+${pc(st.spellMul - 1)}`],
          ]),
          grp(L("Verteidigung", "Defence"), [
            [t("health"), String(st.maxHp)],
            [t("armor"), pc(st.reduction)],
            [L("Dornen", "Thorns"), pc(st.thorns)],
            [L("Leben pro Sekunde", "Health per second"), String(st.regen)],
            [L("Heiltrank", "Potion"), L(`heilt ${Math.round(50 * (1 + st.potionHeal))} %, alle ${st.potionCooldown.toFixed(0)} s`, `heals ${Math.round(50 * (1 + st.potionHeal))}%, every ${st.potionCooldown.toFixed(0)} s`)],
          ]),
          h("div", { class: "plain stack char-grp" },
            h("div", { class: "gold" }, L("Widerstände", "Resistances")),
            h("div", { class: "res-row" },
              res("fire", L("Feuer", "Fire"), "res-fire"),
              res("poison", L("Gift", "Poison"), "res-poison"),
              res("lightning", L("Blitz", "Lightning"), "res-light")),
            h("div", { class: "muted small" }, diff >= 3
              ? L(`Auf Albtraum zählt jeder Widerstand ${NIGHTMARE_RES * 100} % weniger. Höchstens ${RES_CAP * 100} %.`, `On nightmare every resistance counts ${NIGHTMARE_RES * 100}% less. At most ${RES_CAP * 100}%.`)
              : L(`Höchstens ${RES_CAP * 100} %. Auf Albtraum zählt jeder Widerstand ${NIGHTMARE_RES * 100} % weniger.`, `At most ${RES_CAP * 100}%. On nightmare every resistance counts ${NIGHTMARE_RES * 100}% less.`)),
          ),
          grp(L("Beute und Tempo", "Loot and speed"), [
            [L("Talerfund", "Taler found"), `+${pc(st.talerFind + st.lootBonus)}`],
            [L("Beutefund", "Magic find"), `+${pc(st.magicFind)}`],
            [L("Lauftempo", "Move speed"), `${pc(st.moveSpeed / 5.2 - 1)}`],
            [t("cooldown"), `-${pc(st.cooldown)}`],
            [L("Ausweichrolle", "Dodge roll"), `${st.dodgeCooldown.toFixed(2)} s`],
          ]),
        ),
      ),
    ),
  );
}

// ---------- treasure chest ----------

function sharedOf(p: ProfileData): SharedStash {
  return (p.shared ??= { v: 0, items: [] });
}

export function stashTab(app: App, p: ProfileData, body: HTMLElement, commit: () => void) {
  hideTip();
  const sh = sharedOf(p);
  const chest = stashPage === "own" ? stashOf(p) : sh.items;
  const limit = stashPage === "own" ? STASH_LIMIT : SHARED_LIMIT;
  const bag = p.inventory.filter((i) => !isEquipped(p, i.uid));
  const wornCount = p.inventory.length - bag.length;
  const all = [...bag, ...chest];
  const sel = all.find((i) => i.uid === selItem);
  const done = (ok: boolean) => {
    play(ok ? "click" : "error");
    if (ok && stashPage === "shared") app.sharedChanged();
    commit();
  };
  const put = (uid: string) => done(stashPage === "own" ? toStash(p, uid) : toShared(p, sh, uid));
  const take = (uid: string) => done(stashPage === "own" ? fromStash(p, uid) : fromShared(p, sh, uid));
  const tile = (it: ItemInstance, inChest: boolean) => {
    const move = () => (inChest ? take(it.uid) : put(it.uid));
    const el = itemTile(p, it, it.uid === sel?.uid, () => {
      selItem = it.uid;
      if (isDouble(it.uid)) return move();
      commit();
    });
    el.addEventListener("click", (e) => {
      if (e.shiftKey) {
        e.stopImmediatePropagation();
        move();
      }
    }, { capture: true });
    onRight(el, move);
    hover(el, p, it);
    draggable(el, it.uid, inChest ? "chest" : "bag");
    return el;
  };
  const chestGrid = grid(limit, chest.map((it) => tile(it, true)), "chest-cells");
  dropZone(chestGrid, (uid, from) => from === "bag" && put(uid));
  const bagGrid = grid(INVENTORY_LIMIT - wornCount, bag.map((it) => tile(it, false)));
  dropZone(bagGrid, (uid, from) => from === "chest" && take(uid));
  const page = (id: "own" | "shared", label: string) =>
    h("button", { class: `btn small ${stashPage === id ? "active" : ""}`, onclick: () => { stashPage = id; play("click"); commit(); } }, label);
  const inChest = !!sel && chest.some((i) => i.uid === sel.uid);
  body.replaceChildren(
    h("div", { class: "stash2" },
      h("div", { class: "plain stack" },
        h("div", { class: "row" }, img(spriteUrl("chest", 64), "coin-ico"), h("div", { class: "gold grow stash-title" }, L("Schatztruhe", "Treasure chest")),
          h("button", { class: "btn small", onclick: () => { sortItems(chest); if (stashPage === "shared") app.sharedChanged(); play("click"); commit(); } }, L("Sortieren", "Sort"))),
        h("div", { class: "tabs" },
          page("own", L(`${p.name}s Fach (${stashOf(p).length}/${STASH_LIMIT})`, `${p.name}'s compartment (${stashOf(p).length}/${STASH_LIMIT})`)),
          page("shared", L(`Geteilt (${sh.items.length}/${SHARED_LIMIT})`, `Shared (${sh.items.length}/${SHARED_LIMIT})`))),
        h("div", { class: "muted small" }, stashPage === "own"
          ? L("Nur für diesen Helden.", "Only for this hero.")
          : L("Alle deine Helden sehen dieses Fach, so gibst du Beute an einen anderen Helden weiter.", "All your heroes see this compartment: pass loot on to another hero.")),
        chestGrid,
      ),
      h("div", { class: "stack" },
        h("div", { class: "plain stack" },
          h("div", { class: "row" }, h("div", { class: "gold grow" }, `${t("inventory")} (${bag.length} / ${INVENTORY_LIMIT - wornCount})`),
            h("button", { class: "btn small", onclick: () => { sortItems(p.inventory); play("click"); commit(); } }, L("Sortieren", "Sort"))),
          bagGrid,
          h("div", { class: "muted small" }, L("Doppelklick, Rechtsklick oder Shift + Klick legt hinüber · Ziehen geht auch · Angelegtes bleibt am Helden",
            "Double click, right click or Shift + click moves it across · dragging works too · worn items stay on the hero")),
        ),
        sel
          ? h("div", { class: "plain stack inv-detail" },
              h("div", { class: "detail-actions" },
                h("button", { class: "btn small green", onclick: () => (inChest ? take(sel.uid) : put(sel.uid)) }, inChest ? L("Ins Gepäck", "To the bag") : L("In die Truhe", "Into the chest"))),
              h("div", { class: "cards" }, itemCard(p, sel)),
            )
          : null,
      ),
    ),
  );
}
