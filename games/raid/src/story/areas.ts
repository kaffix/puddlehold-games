// What each story area needs beyond its map: who is there when, what a gate asks for, which
// wires a water level fires, and which flag a beaten boss or a freed post sets.

import type { Cond, Effect, T } from "./types";

export interface AreaRules {
  /** People of the map and when they stand there (default: always). */
  npcs?: Record<string, Cond>;
  /** Gate rules by target area. */
  gates?: Record<string, { if: Cond; closed: T }>;
  /** Water level -> wire indexes that are on at that level (story pegel.<area> flag). */
  pegel?: Record<number, number[]>;
  /** Effects when the area's boss falls. */
  boss?: Effect[];
  /** Effects when a post (MapDef.posts index) is freed. */
  posts?: Record<number, Effect[]>;
}

const t = (de: string, en: string): T => ({ de, en });

export const AREA_RULES: Record<string, AreaRules> = {
  // Act I is one open land around the village; the mill cellar, the wolves' den and the castle are maps of their own.
  akt1: {
    gates: {
      rattenkeller: { if: { flag: "q.main", min: 2 }, closed: t("Die Falltür ist verriegelt. Erst mit dem Müller reden.", "The trapdoor is bolted. Talk to the miller first.") },
      burg: { if: { flag: "q.main", min: 4 }, closed: t("Das Burgtor ist zu. Die Wache lässt erst Gesellen mit einem Stempel im Wanderbuch ein.",
        "The castle gate is shut. The guard only lets in journeymen with a stamp in their book.") },
      akt2: { if: { flag: "q.ritter", min: 3 }, closed: t("Der Pass ins Klostertal ist gesperrt, solange der Schwarze Ritter die Straße hält. Erst zu Karl.",
        "The pass to the cloister valley stays closed while the Black Knight holds the road. See Karl first.") },
    },
    pegel: { 0: [], 1: [0] },
    npcs: { hildegard: { not: { companion: "hildegard" } } },
    posts: { 0: [{ set: "wolfslager" }], 1: [{ set: "zehnt" }], 2: [{ set: "raub" }] },
  },
  rattenkeller: {
    boss: [{ set: "rats" }, { xp: 300 }],
  },
  wolfsbau: {
    boss: [{ set: "wolves" }, { xp: 300 }],
  },
  burg: {
    boss: [{ set: "ritter" }, { xp: 600 }],
  },
  // Act II: the cloister valley and the troll cave.
  akt2: {
    gates: {
      trollhoehle: { if: { flag: "q.kloster", min: 2 }, closed: t("Erst mit Abt Wanst reden, dann in die Höhle.", "Talk to Abbot Paunch first, then into the cave.") },
    },
    posts: { 0: [{ set: "soeldner" }], 1: [{ set: "wilderer" }] },
  },
  trollhoehle: {
    boss: [{ set: "troll" }, { xp: 900 }],
  },
};

export function areaId(missionId: string): string | null {
  return missionId.startsWith("story.") ? missionId.slice(6) : null;
}
