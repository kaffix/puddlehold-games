import type { MapDef } from "../engine/map";
import { CAMPAIGN_MAPS } from "./campaign";
import { STORY_MAPS } from "./story";

/** Playable maps by mission id. */
export const MAPS: Record<string, MapDef> = Object.fromEntries([...CAMPAIGN_MAPS, ...STORY_MAPS].map((m) => [m.id, m]));

import { LAND_MUMPITZ } from "./lands";

/**
 * Test switch for the open land prototype: with ?land=1 in the address the first mission
 * (Pfuetzenfelder) is played in the large Mumpitz land instead. Not linked anywhere yet.
 */
export const LAND_TEST = typeof location !== "undefined" && new URLSearchParams(location.search).has("land");
if (LAND_TEST) MAPS["mission.puddle_fields"] = LAND_MUMPITZ;
