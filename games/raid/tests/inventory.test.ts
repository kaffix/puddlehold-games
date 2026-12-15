import { describe, expect, it } from "vitest";
import {
  INVENTORY_LIMIT, activeCharms, addAttr, attrPointsTotal, addXp, equip, freeAttrPoints, fromShared, fromStash, makeItem, missingFor, newProfile,
  resetAttrs, rollItem, settleShared, sortItems, toShared, toStash, unequip, wornAt,
} from "../src/game/profile";
import { DROPPABLE, ENCHANTS, ITEMS, enchantsFor, requirement } from "../src/game/content/items";
import { effectiveRes, heroStats } from "../src/game/stats";
import { validateProfile } from "../src/save/validate";
import { MIGRATIONS, ATTR_NOTICE } from "../src/save/migrate";
import { heroCard, profileFromCard } from "../src/net/profile";
import { bytesToShared, sharedToBytes } from "../src/save/saveService";
import { mulberry32 } from "../src/game/rng";
import type { SharedStash } from "../src/save/schema";

/** A level 60 hero with all attribute points still free. */
const hero = () => {
  const p = newProfile("Test", "lancelot", 1);
  addXp(p, 10_000_000);
  return p;
};

describe("ten places", () => {
  it("rolls every new kind with properties that fit it", () => {
    for (const kind of ["head", "hands", "belt", "feet", "amulet", "ring", "charm"] as const) {
      expect(DROPPABLE.some((d) => ITEMS[d].slot === kind), kind).toBe(true);
      for (const e of enchantsFor(kind)) expect(ENCHANTS[e].slots).toContain(kind);
    }
    const p = hero();
    const it = rollItem(p, mulberry32(4), 10, 0, { def: "ring.signet", rarity: "epic" });
    expect(it.enchants).toHaveLength(3);
  });

  it("wears two rings side by side and swaps places", () => {
    const p = hero();
    const a = makeItem(p, "ring.signet", "rare", 20, [{ id: "ench.str", level: 2 }]);
    const b = makeItem(p, "ring.signet", "rare", 20, [{ id: "ench.dex", level: 1 }]);
    p.inventory.push(a, b);
    expect(equip(p, a.uid)).toBe(true);
    expect(equip(p, b.uid)).toBe(true);
    expect(wornAt(p, a.uid)).toBe("ring1");
    expect(wornAt(p, b.uid)).toBe("ring2");
    expect(equip(p, a.uid, "ring2")).toBe(true);
    expect(wornAt(p, a.uid)).toBe("ring2");
    expect(wornAt(p, b.uid)).toBe("ring1");
    const st = heroStats(p);
    expect(st.attrs.str).toBe(16);
    expect(st.attrs.dex).toBe(13);
    unequip(p, "ring2");
    expect(heroStats(p).attrs.str).toBe(10);
    expect(validateProfile(p).ok).toBe(true);
  });

  it("charms work from the bag, only the best three", () => {
    const p = hero();
    for (let i = 0; i < 5; i++) p.inventory.push(makeItem(p, "charm.horseshoe", i < 3 ? "rare" : "common", 20, [{ id: "ench.taler", level: 1 }]));
    expect(activeCharms(p)).toHaveLength(3);
    expect(heroStats(p).talerFind).toBeCloseTo(0.15);
    expect(equip(p, p.inventory[3].uid)).toBe(false);
  });
});

describe("attributes", () => {
  it("gives five points per level and resets for free", () => {
    const p = hero();
    expect(freeAttrPoints(p)).toBe(attrPointsTotal(p.level));
    expect(addAttr(p, "vit", 10)).toBe(true);
    const st = heroStats(p);
    expect(st.attrs.vit).toBe(20);
    expect(st.maxHp).toBe(heroStats({ ...p, attrs: { str: 0, dex: 0, vit: 0, spi: 0 } }).maxHp + 10);
    resetAttrs(p);
    expect(freeAttrPoints(p)).toBe(attrPointsTotal(p.level));
    expect(addAttr(p, "str", 9999)).toBe(true);
    expect(freeAttrPoints(p)).toBe(0);
    expect(validateProfile(p).ok).toBe(true);
    p.attrs!.dex = 1;
    expect(validateProfile(p).errors).toContain("attribute points do not add up");
  });

  it("asks strength for heavy items, as in Diablo 2", () => {
    const p = hero();
    const hammer = makeItem(p, "weapon.hammer.war", "common", 100, []);
    p.inventory.push(hammer);
    expect(requirement(hammer.def, hammer.power).str).toBe(40);
    expect(missingFor(p, hammer)).toEqual({ str: 30, dex: 0 });
    expect(equip(p, hammer.uid)).toBe(false);
    addAttr(p, "str", 30);
    expect(equip(p, hammer.uid)).toBe(true);
    expect(requirement("weapon.sword.short", 5)).toEqual({ str: 1, dex: 0 });
  });

  it("resists fire, poison and lightning, less on nightmare", () => {
    const p = hero();
    const r = makeItem(p, "amulet.pilgrim", "epic", 20, [{ id: "ench.resfire", level: 3 }]);
    p.inventory.push(r);
    equip(p, r.uid);
    const st = heroStats(p);
    expect(st.res.fire).toBeCloseTo(0.15);
    expect(effectiveRes(st.res.fire, 0)).toBeCloseTo(0.15);
    expect(effectiveRes(st.res.fire, 3)).toBeCloseTo(-0.15);
    expect(effectiveRes(2, 0)).toBe(0.75);
  });
});

describe("bag and chest", () => {
  it("moves items between bag, own compartment and the shared one", () => {
    const p = hero();
    const it = makeItem(p, "feet.boots", "rare", 20, []);
    p.inventory.push(it);
    expect(toStash(p, p.equipped.melee!)).toBe(false); // worn items stay on the hero
    expect(toStash(p, it.uid)).toBe(true);
    expect(p.stash).toHaveLength(1);
    expect(validateProfile(p).ok).toBe(true);
    expect(fromStash(p, it.uid)).toBe(true);
    const sh: SharedStash = { v: 0, items: [] };
    expect(toShared(p, sh, it.uid)).toBe(true);
    expect(sh.v).toBe(1);
    const other = hero();
    other.shared = sh;
    expect(fromShared(other, sh, it.uid)).toBe(true);
    expect(other.inventory.some((i) => i.uid === it.uid)).toBe(true);
    expect(sh.v).toBe(2);
  });

  it("takes the newest shared copy and never doubles an item from an old backup", () => {
    const p = hero();
    const it = makeItem(p, "ring.signet", "rare", 20, []);
    p.inventory.push(it);
    const old = { v: 1, items: [] };
    const newer = { v: 5, items: [structuredClone(it)] };
    const sh = settleShared(p, [old, newer, undefined]);
    expect(sh.v).toBe(5);
    expect(p.inventory.some((i) => i.uid === it.uid)).toBe(false);
    expect(p.shared?.items).toHaveLength(1);
    expect(validateProfile(p).ok).toBe(true);
  });

  it("keeps the shared copy signed and checked", async () => {
    const p = hero();
    const sh = { v: 3, items: [makeItem(p, "charm.horseshoe", "rare", 30, [{ id: "ench.magic", level: 2 }])] };
    const bytes = await sharedToBytes(sh);
    expect(await bytesToShared(bytes)).toEqual(sh);
    bytes[bytes.length - 3] ^= 1;
    expect(await bytesToShared(bytes)).toBeNull();
  });

  it("sorts by kind, rarity and level and holds 150 items", () => {
    expect(INVENTORY_LIMIT).toBe(150);
    const p = hero();
    const list = [makeItem(p, "ring.signet", "common", 3, []), makeItem(p, "weapon.axe.hand", "rare", 9, []), makeItem(p, "weapon.axe.hand", "epic", 2, [])];
    sortItems(list);
    expect(list.map((i) => i.rarity)).toEqual(["epic", "rare", "common"]);
  });
});

describe("old saves and co-op", () => {
  it("moves a schema 4 hero to ten places and gives the notice", () => {
    const p = hero();
    const d = structuredClone(p) as unknown as Record<string, unknown>;
    d.equipped = { melee: p.equipped.melee, ranged: p.equipped.ranged, armor: p.equipped.armor };
    delete d.attrs;
    delete d.stash;
    const m = MIGRATIONS[4](d) as unknown as typeof p;
    expect(m.equipped.ring2).toBeNull();
    expect(m.equipped.armor).toBe(p.equipped.armor);
    expect(m.attrs).toEqual({ str: 0, dex: 0, vit: 0, spi: 0 });
    expect(m.campaignFlags).toContain(ATTR_NOTICE);
    expect(validateProfile(m).ok).toBe(true);
  });

  it("tells the host about every place, the charms and the attributes", () => {
    const p = hero();
    const a = makeItem(p, "amulet.pilgrim", "rare", 20, [{ id: "ench.vit", level: 2 }]);
    const c = makeItem(p, "charm.horseshoe", "rare", 20, [{ id: "ench.vit", level: 1 }]);
    p.inventory.push(a, c);
    equip(p, a.uid);
    addAttr(p, "str", 12);
    const q = profileFromCard(JSON.parse(JSON.stringify(heroCard(p))));
    expect(heroStats(q).maxHp).toBe(heroStats(p).maxHp);
    expect(heroStats(q).attrs).toEqual(heroStats(p).attrs);
  });
});

describe("every new item can be found", () => {
  it("drops each kind in its world and the merchant follows the world", async () => {
    const { dropPool } = await import("../src/game/content/items");
    for (const [tier, world] of [[1, 1], [25, 2], [45, 3]] as const) {
      const pool = new Set(dropPool(tier));
      for (const d of Object.values(ITEMS)) {
        if (("relic" in d && d.relic) || ("festival" in d && d.festival)) continue;
        expect(pool.has(d.id), `${d.id} at tier ${tier}`).toBe((d.world ?? 1) <= world);
      }
    }
  });

  it("gambles rings and amulets in the mystery chest", async () => {
    const { openMysteryChest, gamblePrice } = await import("../src/game/economy");
    const p = hero();
    p.currency.taler = 1e9;
    expect(gamblePrice(p)).toBeGreaterThan(0);
    expect(ITEMS[openMysteryChest(p, "ring")!.def].slot).toBe("ring");
    expect(ITEMS[openMysteryChest(p, "amulet")!.def].slot).toBe("amulet");
  });
});
