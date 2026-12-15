import { describe, expect, it } from "vitest";
import { newProfile } from "../src/game/profile";
import { MISSION_BY_ID } from "../src/game/content/missions";
import { storyOf } from "../src/story/state";
import { CAMPAIGN, CAMPAIGN_ACTS, actState, currentRealm } from "../src/story/campaign";

describe("Lande unter campaign page", () => {
  it("has three realms of five acts, built acts point at story areas", () => {
    expect(CAMPAIGN.map((r) => r.acts.length)).toEqual([5, 5, 5]);
    CAMPAIGN_ACTS.forEach((a, i) => expect(a.n).toBe(i + 1));
    for (const a of CAMPAIGN_ACTS.filter((x) => x.area)) {
      expect(MISSION_BY_ID[`story.${a.area}`]).toBeTruthy();
      expect(a.done).toBeTruthy();
    }
  });

  it("opens an act when the way into it opens, not before", () => {
    const p = newProfile("Test", "knight");
    expect(actState(p, CAMPAIGN_ACTS[0])).toBe("now");
    expect(actState(p, CAMPAIGN_ACTS[1])).toBe("locked");
    expect(actState(p, CAMPAIGN_ACTS[2])).toBe("soon");
    storyOf(p).flags.ritter = 1;
    expect(actState(p, CAMPAIGN_ACTS[0])).toBe("done");
    // The pass to act II asks for the talk with Karl after the Black Knight.
    expect(actState(p, CAMPAIGN_ACTS[1])).toBe("locked");
    storyOf(p).flags["q.ritter"] = 3;
    expect(actState(p, CAMPAIGN_ACTS[1])).toBe("now");
    expect(currentRealm(p).id).toBe("mumpitz");
  });
});
