import { describe, expect, it } from "vitest";
import { MIGRATIONS, SPELLBOOK_NOTICE } from "../src/save/migrate";
import { totalSkillPoints, xpForLevel } from "../src/game/progression";
import { validateProfile } from "../src/save/validate";
import { newProfile } from "../src/game/profile";

const prog = (completed = true) => ({ completed, bestDifficulty: 0, sideGoals: [] });

describe("schema 1 -> 2: twenty missions become ten", () => {
  it("keeps finished parts and the unlock chain", () => {
    const p = newProfile("Alt") as unknown as Record<string, unknown>;
    p.missions = {
      "mission.puddle_fields": prog(),
      "mission.mill": prog(),
      "mission.lumber_camp": prog(),
      "mission.toll_tower": prog(),
      "mission.bridge": prog(false),
    };
    p.campaignFlags = ["done.puddle_fields", "done.mill", "bought:1:x"];
    p.missionState = { missionId: "mission.toll_tower", difficulty: 0, checkpoint: 2, solved: [], looted: [], defeated: [], hp: 50, lives: 3, arrows: 30 };
    const out = MIGRATIONS[1](p);
    expect(Object.keys(out.missions as object).sort()).toEqual(["mission.crookbrook", "mission.puddle_fields", "mission.toll_road"]);
    expect(out.missionState).toBeNull();
    expect(out.campaignFlags).toContain("bought:1:x");
    expect(out.campaignFlags).toContain("done.toll_road");
    expect(validateProfile(out).ok).toBe(true);
  });

  it("drops a merged mission when only its first half was played", () => {
    const p = newProfile("Halb") as unknown as Record<string, unknown>;
    p.missions = { "mission.puddle_fields": prog(), "mission.mill": prog() };
    const out = MIGRATIONS[1](p);
    expect(Object.keys(out.missions as object)).toEqual(["mission.puddle_fields"]);
    expect(validateProfile(out).ok).toBe(true);
  });

  it("never breaks the chain when a later part was finished out of order", () => {
    const p = newProfile("Lücke") as unknown as Record<string, unknown>;
    const all = ["puddle_fields", "mill", "lumber_camp", "toll_tower", "bridge", "moat", "sappers", "ram", "curtain_wall",
      "gatehouse", "stables", "barracks", "dungeon", "chapel"];
    p.missions = Object.fromEntries(all.map((k) => [`mission.${k}`, prog()]));
    const out = MIGRATIONS[1](p);
    // dungeon needs the jailer part, so chapel must go too
    expect(Object.keys(out.missions as object)).not.toContain("mission.chapel");
    expect(validateProfile(out).ok).toBe(true);
  });
});

describe("schema 2 -> 3: five spell slots", () => {
  it("keeps the three equipped spells and adds two empty slots", () => {
    const p = newProfile("Drei") as unknown as Record<string, unknown>;
    p.loadout = ["spell.blade.whirl", null, null];
    const out = MIGRATIONS[2](p);
    expect(out.loadout).toEqual(["spell.blade.whirl", null, null, null, null]);
  });
});

describe("schema 3 -> 4: class trees", () => {
  it("gives every point back once, clears the old spells and leaves a note for the camp", () => {
    const p = newProfile("Vier") as unknown as Record<string, unknown>;
    p.level = 15;
    p.xp = xpForLevel(15);
    p.skills = { "spell.blade.whirl": 3, "spell.elemental.fireball": 2 };
    p.spellMods = { "spell.blade.whirl": 1 };
    p.skillPoints = 1;
    p.loadout = ["spell.blade.whirl", "spell.elemental.fireball", null, null, null];
    const out = MIGRATIONS[3](p);
    expect(out.skills).toEqual({});
    expect(out.skillPoints).toBe(totalSkillPoints(15));
    expect(out.loadout).toEqual([null, null, null, null, null]);
    expect(out.campaignFlags).toContain(SPELLBOOK_NOTICE);
    expect(validateProfile(out).errors).toEqual([]);
    expect(MIGRATIONS[3](out).campaignFlags).toEqual(out.campaignFlags);
  });
});
