import { describe, expect, it } from "vitest";
import { addXp, canLearn, completeMission, learn, missionDone, missionUnlocked, newProfile, nextMission, respec, rollItem, salvage, setLoadout } from "../src/game/profile";
import { buyItem, shopOffers } from "../src/game/economy";
import { coopCredit } from "../src/net/profile";
import { validateProfile } from "../src/save/validate";
import { SPELL_LIST, SPELLS, CATEGORIES, MASTER_POINTS, ROW_LEVELS, favouriteTree, synergyMul, treePoints } from "../src/game/content/spells";
import { FINAL_MISSION, MISSIONS } from "../src/game/content/missions";

const MUMPITZ = MISSIONS.filter((m) => m.world === 1);
import { mulberry32 } from "../src/game/rng";
import { totalSkillPoints, xpForLevel } from "../src/game/progression";

describe("content", () => {
  it("has five class trees of 12 fields (9 skills, 3 talents, 1 masterpiece) with unique ids", () => {
    expect(CATEGORIES.map((c) => c.id)).toEqual(["warrior", "hunter", "mage", "summoner", "healer"]);
    for (const c of CATEGORIES) {
      const tree = SPELL_LIST.filter((s) => s.cat === c.id);
      expect(tree).toHaveLength(12);
      expect(tree.filter((s) => s.kind === "talent")).toHaveLength(3);
      expect(tree.filter((s) => s.kind === "master")).toHaveLength(1);
      for (const s of tree) {
        expect(s.reqLevel).toBe(ROW_LEVELS[s.row]);
        for (const id of s.parents) {
          expect(SPELLS[id]?.cat, `${s.id} <- ${id}`).toBe(c.id);
          expect(SPELLS[id].row, `${s.id} <- ${id}`).toBeLessThan(s.row);
        }
        for (const y of s.syn) expect(SPELLS[y.from]?.cat, `${s.id} syn ${y.from}`).toBe(c.id);
      }
    }
    expect(Object.keys(SPELLS)).toHaveLength(60);
  });
  it("has three worlds of 10 long missions (5 per part) and one secret mission in each new world", () => {
    for (const w of [1, 2, 3] as const) {
      const main = MISSIONS.filter((m) => m.world === w && !m.secret);
      expect(main).toHaveLength(10);
      expect(main.filter((m) => m.act === 1)).toHaveLength(5);
      expect(main.filter((m) => m.act === 2)).toHaveLength(5);
    }
    expect(MISSIONS.filter((m) => m.secret).map((m) => m.world)).toEqual([2, 3]);
  });
});

describe("profile", () => {
  it("starts valid", () => {
    const p = newProfile("Hans");
    expect(validateProfile(p)).toEqual({ ok: true, errors: [] });
    expect(p.inventory).toHaveLength(3);
  });

  it("levels up and grants skill points", () => {
    const p = newProfile("A");
    addXp(p, xpForLevel(10));
    expect(p.level).toBe(10);
    expect(p.skillPoints).toBe(totalSkillPoints(10));
    expect(validateProfile(p).ok).toBe(true);
  });

  it("learns, slots and respecs spells along the tree", () => {
    const p = newProfile("A");
    expect(learn(p, "spell.mage.fireball")).toBe(true);
    expect(p.loadout[0]).toBe("spell.mage.fireball");
    expect(canLearn(p, "spell.mage.meteor")).toBe("level");
    addXp(p, xpForLevel(12) - p.xp);
    expect(p.level).toBe(12);
    expect(canLearn(p, "spell.mage.meteor")).toBe("parent");
    learn(p, "spell.mage.chain_lightning");
    expect(learn(p, "spell.mage.meteor")).toBe(true);
    expect(p.loadout).toEqual(["spell.mage.fireball", "spell.mage.chain_lightning", "spell.mage.meteor", null, null]);
    // Talents work on their own and never take a slot.
    expect(learn(p, "spell.mage.lore")).toBe(true);
    setLoadout(p, 3, "spell.mage.lore");
    expect(p.loadout[3]).toBeNull();
    setLoadout(p, 3, "spell.mage.fireball");
    expect(p.loadout[3]).toBe("spell.mage.fireball");
    expect(validateProfile(p).ok).toBe(true);
    respec(p);
    expect(p.skills).toEqual({});
    expect(p.skillPoints).toBe(totalSkillPoints(p.level));
    expect(validateProfile(p).ok).toBe(true);
  });

  it("opens a masterpiece only with 20 points in its tree, and only one per hero", () => {
    const p = newProfile("A");
    addXp(p, xpForLevel(60) - p.xp);
    const storm = "spell.mage.elemental_storm";
    for (const k of ["fireball", "chain_lightning", "meteor", "ice_lance"]) learn(p, `spell.mage.${k}`);
    expect(canLearn(p, storm)).toBe("tree");
    for (const k of ["fireball", "chain_lightning", "meteor", "ice_lance", "frost_shield"]) while (canLearn(p, `spell.mage.${k}`) === null) learn(p, `spell.mage.${k}`);
    expect(treePoints(p.skills, "mage")).toBeGreaterThanOrEqual(MASTER_POINTS);
    expect(learn(p, storm)).toBe(true);
    for (const k of ["bash", "whirl", "iron_skin", "charge", "quake", "second_wind", "death_blow"]) {
      learn(p, `spell.warrior.${k}`);
      while (canLearn(p, `spell.warrior.${k}`) === null) learn(p, `spell.warrior.${k}`);
    }
    expect(treePoints(p.skills, "warrior")).toBeGreaterThanOrEqual(MASTER_POINTS);
    expect(canLearn(p, "spell.warrior.titan_slam")).toBe("master");
    expect(validateProfile(p).ok).toBe(true);
    p.skills["spell.warrior.titan_slam"] = 1;
    p.skillPoints--;
    expect(validateProfile(p).ok).toBe(false);
  });

  it("synergies add damage per rank of the feeding skill", () => {
    const meteor = SPELLS["spell.mage.meteor"];
    expect(synergyMul(meteor, {})).toBe(1);
    expect(synergyMul(meteor, { "spell.mage.fireball": 5 })).toBeCloseTo(1.25, 5);
  });

  it("each hero has a favourite tree", () => {
    expect(favouriteTree("lancelot")).toBe("warrior");
    expect(new Set(CATEGORIES.map((c) => c.look)).size).toBe(5);
  });

  it("salvages and buys without losing or duplicating value", () => {
    const p = newProfile("A");
    const it = rollItem(p, mulberry32(1), 0, 0);
    p.inventory.push(it);
    salvage(p, it.uid);
    expect(p.inventory.find((i) => i.uid === it.uid)).toBeUndefined();
    expect(p.currency.taler).toBeGreaterThan(0);
    p.currency.taler = 5000;
    const offer = shopOffers(p)[0];
    expect(buyItem(p, offer.key)).toBe(true);
    expect(p.currency.taler).toBe(5000 - offer.price);
    expect(buyItem(p, offer.key)).toBe(false); // sold out
    expect(validateProfile(p).ok).toBe(true);
  });

  it("rolled loot is always plausible", () => {
    const p = newProfile("A");
    const rng = mulberry32(7);
    for (let i = 0; i < 300; i++) p.inventory.push(rollItem(p, rng, i % 20, 0));
    p.inventory = p.inventory.slice(0, 120);
    expect(validateProfile(p)).toEqual({ ok: true, errors: [] });
  });

  it("completes missions in order", () => {
    const p = newProfile("A");
    for (const m of MISSIONS) completeMission(p, m.id, 0, []);
    expect(p.maxDifficulty).toBe(1);
    expect(validateProfile(p).ok).toBe(true);
  });

  it("beating Knappe starts a new Ritter run at mission 1, hero and gear kept", () => {
    const p = newProfile("A");
    const last = FINAL_MISSION;
    MUMPITZ.slice(0, -1).forEach((m) => expect(completeMission(p, m.id, 0, [])).toBe(false));
    p.inventory.push(rollItem(p, mulberry32(3), 19, 0));
    const gear = p.inventory.map((i) => i.uid);
    expect(completeMission(p, last, 0, [])).toBe(true);
    expect(p.maxDifficulty).toBe(1);
    expect(p.inventory.map((i) => i.uid)).toEqual(gear);
    // Knappe stays fully open; on Ritter only the first mission is.
    expect(MUMPITZ.every((m) => missionUnlocked(p, m.id, 0))).toBe(true);
    // The Sultanate opens on every difficulty once the Usurper fell on any of them.
    expect(MISSIONS.filter((m) => missionUnlocked(p, m.id, 1)).map((m) => m.id)).toEqual([MISSIONS[0].id, "mission.oasis"]);
    expect(nextMission(p, 1)).toBe(MISSIONS[0].id);
    expect(missionUnlocked(p, MISSIONS[0].id, 2)).toBe(false);
    completeMission(p, MISSIONS[0].id, 1, []);
    expect(nextMission(p, 1)).toBe(MISSIONS[1].id);
    expect(missionDone(p, MISSIONS[0].id, 1)).toBe(true);
    expect(missionDone(p, MISSIONS[1].id, 1)).toBe(false);
    expect(validateProfile(p).ok).toBe(true);
  });

  it("replaying the final boss on an easier run unlocks nothing", () => {
    const p = newProfile("A");
    for (const m of MUMPITZ) completeMission(p, m.id, 0, []);
    expect(completeMission(p, FINAL_MISSION, 0, [])).toBe(false);
    expect(p.maxDifficulty).toBe(1);
  });

  it("co-op credit lands on the hardest difficulty the guest has open", () => {
    const p = newProfile("A");
    for (const m of MISSIONS) completeMission(p, m.id, 0, []);
    expect(coopCredit(p, MISSIONS[0].id, 1)).toEqual({ ok: true, difficulty: 1 });
    expect(coopCredit(p, MISSIONS[5].id, 1)).toEqual({ ok: true, difficulty: 0 });
    expect(coopCredit(p, MISSIONS[5].id, 3)).toEqual({ ok: true, difficulty: 0 });
  });
});

describe("plausibility check catches forged values", () => {
  const forge = (fn: (p: ReturnType<typeof newProfile>) => void) => {
    const p = newProfile("A");
    fn(p);
    return validateProfile(p);
  };
  it.each([
    ["level without xp", (p: any) => (p.level = 30)],
    ["xp without level", (p: any) => (p.xp = 999999)],
    ["extra skill points", (p: any) => (p.skillPoints = 50)],
    ["spell above level", (p: any) => { p.skills["spell.blade.titan_slam"] = 1; p.skillPoints = 0; }],
    ["unknown spell", (p: any) => { p.skills["spell.fake"] = 1; p.skillPoints = 0; }],
    ["negative gold", (p: any) => (p.currency.taler = -1)],
    ["absurd gold", (p: any) => (p.currency.taler = 1e12)],
    ["overpowered item", (p: any) => (p.inventory[0].power = 9999)],
    ["fake relic", (p: any) => (p.inventory[0].rarity = "relic")],
    ["too many enchants", (p: any) => (p.inventory[0].enchants = [{ id: "ench.sharp", level: 1 }, { id: "ench.leech", level: 1 }])],
    ["wrong slot enchant", (p: any) => (p.inventory[0].enchants = [{ id: "ench.health", level: 1 }])],
    ["unknown item", (p: any) => (p.inventory[0].def = "weapon.laser")],
    ["duplicated item", (p: any) => p.inventory.push({ ...p.inventory[0] })],
    ["skipped mission", (p: any) => (p.missions["mission.throne"] = { completed: true, bestDifficulty: 0, sideGoals: [] })],
    ["difficulty unlocked", (p: any) => (p.maxDifficulty = 3)],
  ])("%s", (_name, fn) => {
    expect(forge(fn as any).ok).toBe(false);
  });
});

describe("new worlds", () => {
  it("open in order: Sultanate after the Usurper, Shogunate after the Grand Vizier", () => {
    const p = newProfile("A");
    expect(missionUnlocked(p, "mission.oasis", 0)).toBe(false);
    for (const m of MUMPITZ) completeMission(p, m.id, 0, []);
    expect(missionUnlocked(p, "mission.oasis", 0)).toBe(true);
    expect(missionUnlocked(p, "mission.caravan", 0)).toBe(false);
    for (const m of MISSIONS.filter((x) => x.world === 2 && !x.secret)) {
      expect(missionUnlocked(p, m.id, 0)).toBe(true);
      completeMission(p, m.id, 0, []);
    }
    expect(missionUnlocked(p, "mission.rice", 0)).toBe(true);
    expect(validateProfile(p).ok).toBe(true);
  });

  it("opens the secret mission of a world after three map scraps", () => {
    const p = newProfile("A");
    for (const m of MUMPITZ) completeMission(p, m.id, 0, []);
    const w2 = MISSIONS.filter((x) => x.world === 2 && !x.secret);
    completeMission(p, w2[0].id, 0, ["scrap"]);
    completeMission(p, w2[1].id, 0, ["scrap"]);
    expect(missionUnlocked(p, "mission.lamp", 0)).toBe(false);
    completeMission(p, w2[2].id, 0, ["scrap"]);
    expect(missionUnlocked(p, "mission.lamp", 0)).toBe(true);
    expect(missionUnlocked(p, "mission.moon", 0)).toBe(false);
  });

  it("keeps loot power within the furthest world reached", () => {
    const p = newProfile("A");
    p.inventory.push(rollItem(p, mulberry32(1), 39, 0, { rarity: "epic" }));
    expect(validateProfile(p).ok).toBe(false);
    p.inventory.pop();
    for (const m of MUMPITZ) completeMission(p, m.id, 0, []);
    p.inventory.push(rollItem(p, mulberry32(1), 39, 0, { rarity: "epic" }));
    expect(validateProfile(p).errors).toEqual([]);
  });
});
