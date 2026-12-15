import { afterEach, describe, expect, it } from "vitest";
import { STORY_MAPS } from "../src/maps/story";
import { msg, setLang } from "../src/i18n";

describe("engine messages in English", () => {
  afterEach(() => setLang("de"));

  it("translates messages with names and numbers in them", () => {
    setLang("en");
    expect(msg("Wartet am Tor aufeinander (1/3)")).toBe("Gather at the gate (1/3)");
    expect(msg("Kunz ist zu weit weg vom Trupp")).toBe("Kunz is too far from the party");
    expect(msg("Kunz wurde zum Trupp zurückgeholt")).toBe("Kunz was brought back to the party");
    expect(msg("Die Blide wird noch gespannt (4 s)")).toBe("The trebuchet is still being wound (4 s)");
    expect(msg("Rausch ×10!")).toBe("Rush ×10!");
    expect(msg("Deine Begleitung ist gefallen und kommt am nächsten Banner wieder")).toBe("Your companion has fallen and returns at the next banner");
  });

  it("names every freed camp of the story maps", () => {
    setLang("en");
    for (const m of STORY_MAPS) for (const p of m.posts ?? []) expect(msg(`${p.name.de} befreit!`)).toBe(`${p.name.en} freed!`);
  });

  it("leaves German as it is", () => {
    setLang("de");
    expect(msg("Wartet am Tor aufeinander (1/3)")).toBe("Wartet am Tor aufeinander (1/3)");
  });
});
