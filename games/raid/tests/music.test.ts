import { describe, expect, it } from "vitest";
import { MUSIC_BY_MAP } from "../src/engine/music";
import { MAPS } from "../src/maps";
import { MISSIONS } from "../src/game/content/missions";

describe("music per world", () => {
  it("gives every world and every underground level its own theme", () => {
    const roam = new Map<string, Set<string>>();
    for (const m of MISSIONS) {
      const map = MAPS[m.id];
      if (!map) continue;
      const [theme] = MUSIC_BY_MAP[map.theme];
      (roam.get(theme) ?? roam.set(theme, new Set()).get(theme)!).add(String(m.world));
    }
    // Each roaming theme belongs to exactly one world.
    for (const worlds of roam.values()) expect(worlds.size).toBe(1);
    expect([...roam.keys()].sort()).toEqual(["cellar", "crypt", "explore", "mine", "shogun", "sultan"]);
  });
});

describe("Lande unter place tunes", () => {
  it("the monastery valley and the troll cave sound unlike act I and the rat cellar", async () => {
    const { MUSIC_BY_AREA } = await import("../src/engine/music");
    const { MOODS } = await import("../src/vendor/puddlehold-music/tunes.js");
    const act1 = MUSIC_BY_MAP[MAPS["story.akt1"].theme][0];
    const cellar = MUSIC_BY_MAP[MAPS["story.rattenkeller"].theme][0];
    expect(MUSIC_BY_AREA["story.akt2"][0]).not.toBe(act1);
    expect(MUSIC_BY_AREA["story.trollhoehle"][0]).not.toBe(cellar);
    for (const id of Object.keys(MUSIC_BY_AREA)) expect(MAPS[id]).toBeTruthy();
    expect(MOODS).toEqual(expect.arrayContaining(["abbey", "cave"]));
  });
});
