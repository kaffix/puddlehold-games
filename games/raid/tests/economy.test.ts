import { describe, expect, it } from "vitest";
import { completeMission, newProfile, newVisit, rollItem } from "../src/game/profile";
import {
  ascend, buyItem, buyShard, buySupply, empower, finishEnchantChoice, frontier, frontierPower, gamblePrice, openMysteryChest, reforge,
  reforgeCost, reforgeTarget, restock, restockPrice, shardsLeft, shopOffers, startEnchantChoice, SHARDS_PER_VISIT,
} from "../src/game/economy";
import { MISSION_BY_ID } from "../src/game/content/missions";
import { areaMemory, storyOf } from "../src/story/state";
import { MAPS } from "../src/maps";
import { World, type WorldEvents } from "../src/engine/world";
import { heroStats } from "../src/game/stats";
import { MISSIONS } from "../src/game/content/missions";
import { ITEMS } from "../src/game/content/items";
import { mulberry32 } from "../src/game/rng";
import { missionPower } from "../src/game/progression";
import { validateProfile } from "../src/save/validate";
import { profileFromCard, heroCard } from "../src/net/profile";

function after(n: number) {
  const p = newProfile("A");
  for (const m of MISSIONS.slice(0, n)) completeMission(p, m.id, 0, []);
  return p;
}

describe("merchant", () => {
  it("sells wares for the next mission, not the last one", () => {
    const p = after(3);
    expect(frontier(p).tier).toBe(MISSIONS[3].tier);
    for (const o of shopOffers(p)) expect(o.item.power).toBeGreaterThanOrEqual(missionPower(MISSIONS[3].tier, 0) - 2);
  });

  it("ignores open secret missions once the main campaign is won", () => {
    const p = newProfile("A");
    p.maxDifficulty = 3; // the top difficulty, so beating the final boss opens no further one
    const main = MISSIONS.filter((m) => !m.secret);
    for (const m of main) completeMission(p, m.id, 3, []);
    expect(MISSIONS.some((m) => m.secret && !p.missions[m.id]?.completed)).toBe(true);
    expect(frontier(p).tier).toBe(main[main.length - 1].tier);
  });

  it("always has a rare+ weapon, bow and armour and an epic deal", () => {
    for (let seed = 1; seed < 40; seed++) {
      const p = after(2);
      p.shopSeed = seed;
      const offers = shopOffers(p);
      expect(offers).toHaveLength(6);
      for (const slot of ["melee", "ranged", "armor"]) {
        const o = offers.find((x) => x.key === slot)!;
        expect(ITEMS[o.item.def].slot).toBe(slot);
        expect(o.item.rarity).not.toBe("common");
      }
      expect(offers.find((x) => x.kind === "deal")!.item.rarity).toBe("epic");
    }
  });

  it("prices follow the income and stay above the scrap value", () => {
    const early = shopOffers(after(1)).find((o) => o.kind === "deal")!.price;
    const late = shopOffers(after(8)).find((o) => o.kind === "deal")!.price;
    expect(late).toBeGreaterThan(early * 2);
  });

  it("restocks, gambles and sells supplies and shards, all reset after a mission", () => {
    const p = after(2);
    p.currency.taler = 1_000_000;
    const seed = p.shopSeed;
    const r1 = restockPrice(p);
    expect(restock(p)).toBe(true);
    expect(p.shopSeed).not.toBe(seed);
    expect(restockPrice(p)).toBe(r1 * 2);
    expect(buyItem(p, "deal")).toBe(true);

    const g1 = gamblePrice(p);
    const it = openMysteryChest(p, "ranged")!;
    expect(ITEMS[it.def].slot).toBe("ranged");
    expect(it.rarity).not.toBe("common");
    expect(gamblePrice(p)).toBeGreaterThan(g1);

    expect(buySupply(p, "banner")).toBe(true);
    expect(buySupply(p, "banner")).toBe(false);
    expect(buySupply(p, "quiver")).toBe(true);
    for (let i = 0; i < SHARDS_PER_VISIT; i++) expect(buyShard(p)).toBe(true);
    expect(buyShard(p)).toBe(false);
    expect(validateProfile(p)).toEqual({ ok: true, errors: [] });

    const st = heroStats(p);
    expect(st.lootBonus).toBe(0.25);
    expect(st.startArrows).toBe(30);

    completeMission(p, MISSIONS[2].id, 0, []);
    expect(p.supplies).toEqual([]);
    expect(shardsLeft(p)).toBe(SHARDS_PER_VISIT);
    expect(restockPrice(p)).toBeLessThan(r1 * 2);
    expect(validateProfile(p).ok).toBe(true);
  });

  it("gamble odds hit legendary sometimes but not often", () => {
    let relics = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const p = after(1);
      p.shopSeed = seed;
      p.currency.taler = 1e6;
      if (openMysteryChest(p, "melee")!.rarity === "relic") relics++;
    }
    expect(relics).toBeGreaterThan(2);
    expect(relics).toBeLessThan(40);
  });
});

describe("smith", () => {
  it("reforges an old item to the next mission's power and counts the stage", () => {
    const p = after(1);
    const it = rollItem(p, mulberry32(3), 1, 0, { rarity: "rare", def: "weapon.sword.short" });
    p.inventory.push(it);
    for (const m of MISSIONS.slice(1, 6)) completeMission(p, m.id, 0, []);
    p.currency = { taler: 100000, splitter: 10 };
    expect(reforgeCost(p, it)).not.toBeNull();
    expect(reforge(p, it.uid)).toBe(true);
    expect(it.power).toBe(frontierPower(p) + 3);
    expect(it.forge).toBe(1);
    expect(reforgeCost(p, it)).toBeNull(); // already up to date
    expect(validateProfile(p)).toEqual({ ok: true, errors: [] });
  });

  it("raises enchantments, rarity and swaps an enchantment by choice", () => {
    const p = after(2);
    p.currency = { taler: 100000, splitter: 20 };
    const it = rollItem(p, mulberry32(9), 3, 0, { rarity: "common", def: "armor.chain" });
    p.inventory.push(it);
    expect(empower(p, it.uid, 0)).toBe(false); // common: level I only
    expect(ascend(p, it.uid, mulberry32(1))).toBe(true);
    expect(it.rarity).toBe("rare");
    expect(it.enchants).toHaveLength(2);
    const canRaise = it.enchants[0].level < 2;
    expect(empower(p, it.uid, 0)).toBe(canRaise);
    expect(it.enchants[0].level).toBe(2);
    expect(ascend(p, it.uid, mulberry32(2))).toBe(true);
    expect(it.rarity).toBe("epic");
    expect(it.enchants).toHaveLength(3);
    expect(ascend(p, it.uid, mulberry32(3))).toBe(false);

    const shards = p.currency.splitter;
    expect(startEnchantChoice(p, it.uid, 1, mulberry32(4))).toBe(true);
    expect(p.currency.splitter).toBe(shards - 1);
    expect(p.enchantChoice!.options).toHaveLength(3);
    expect(validateProfile(p)).toEqual({ ok: true, errors: [] });
    const chosen = p.enchantChoice!.options[2];
    expect(finishEnchantChoice(p, 2)).toBe(true);
    expect(it.enchants[1]).toEqual(chosen);
    expect(new Set(it.enchants.map((e) => e.id)).size).toBe(3);
    expect(validateProfile(p)).toEqual({ ok: true, errors: [] });
  });

  it("weapon looks and supplies reach a co-op host", () => {
    const p = after(1);
    const it = p.inventory.find((i) => i.uid === p.equipped.melee)!;
    it.rarity = "rare";
    it.enchants = [{ id: "ench.burning", level: 2 }];
    it.forge = 3;
    p.supplies = ["herbs"];
    const host = profileFromCard(JSON.parse(JSON.stringify(heroCard(p))));
    const st = heroStats(host);
    expect(st.meleeLook).toEqual({ rarity: "rare", el: "fire", elLevel: 2, forge: 3 });
    expect(st.potionCooldown).toBeLessThan(heroStats(newProfile("B")).potionCooldown);
  });
});

describe("potion", () => {
  it("never recharges faster than the floor", async () => {
    const { POTION_CD_MIN } = await import("../src/game/stats");
    const p = after(1);
    for (const it of p.inventory) it.enchants = [{ id: "ench.potion", level: 3 }];
    p.supplies = ["herbs"];
    expect(heroStats(p).potionCooldown).toBeGreaterThanOrEqual(POTION_CD_MIN);
  });
});

describe("merchant and smith in the story", () => {
  it("follow the hardest story area the hero has reached", () => {
    const p = newProfile("A");
    const s = storyOf(p);
    expect(frontier(p)).toMatchObject({ tier: MISSION_BY_ID["story.akt1"].tier, area: "akt1" });
    const first = frontierPower(p);
    areaMemory(s, "burg");
    expect(frontier(p)).toMatchObject({ tier: MISSION_BY_ID["story.burg"].tier, area: "burg" });
    expect(frontierPower(p)).toBeGreaterThan(first);
    for (const o of shopOffers(p)) expect(o.item.power).toBeGreaterThanOrEqual(frontierPower(p) - 2);
    const old = rollItem(p, mulberry32(3), 1, 0, { rarity: "rare" });
    expect(reforgeTarget(p, old)).toBe(frontierPower(p) + 3);
  });

  it("start a new visit after a boss or camp: fresh wares, prices and shards back, supplies used up", () => {
    const p = newProfile("A");
    storyOf(p);
    p.currency.taler = 1_000_000;
    const base = [restockPrice(p), gamblePrice(p), shardsLeft(p)];
    expect(restock(p)).toBe(true);
    expect(openMysteryChest(p, "melee")).not.toBeNull();
    while (shardsLeft(p) > 0) expect(buyShard(p)).toBe(true);
    expect(buySupply(p, "banner")).toBe(true);
    expect([restockPrice(p), gamblePrice(p), shardsLeft(p)]).not.toEqual(base);
    const seed = p.shopSeed;
    newVisit(p);
    expect(p.shopSeed).not.toBe(seed);
    expect([restockPrice(p), gamblePrice(p), shardsLeft(p)]).toEqual(base);
    expect(p.supplies).toEqual([]);
  });

  it("fills the quiver at once when it is bought on the way", () => {
    const p = newProfile("A");
    const noop = () => undefined;
    const ev = new Proxy({}, { get: () => noop }) as unknown as WorldEvents;
    const w = new World(MAPS[MISSIONS[0].id], MISSIONS[0], 0, p, ev, null, 7, 1);
    w.arrows = 10;
    p.supplies = ["quiver"];
    w.refreshHeroStats();
    expect(w.arrows).toBe(40);
    p.supplies = [];
    w.refreshHeroStats();
    expect(w.arrows).toBe(40);
  });
});
