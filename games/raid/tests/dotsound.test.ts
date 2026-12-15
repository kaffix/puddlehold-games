import { describe, expect, it } from "vitest";
import { World, idleInput, type WorldEvents } from "../src/engine/world";
import { MAPS } from "../src/maps";
import { MISSIONS } from "../src/game/content/missions";
import { newProfile } from "../src/game/profile";

const noop = () => undefined;

describe("poison sound", () => {
  it("a poisoned hero hears a soft tick about once a second, not a cry every frame", () => {
    const sounds: string[] = [];
    const ev: WorldEvents = {
      loot: noop, currency: noop, xp: noop, kill: noop, checkpoint: noop, complete: noop, failed: noop,
      heroDied: noop, bossKilled: noop, message: noop, secret: noop, sound: (n: string) => void sounds.push(n),
    };
    const m = MISSIONS[0];
    const w = new World(MAPS[m.id], m, 0, newProfile("Test", "lancelot", 1), ev, null, 7, 1);
    w.actors = w.actors.filter((a) => a.kind === "player");
    w.hero.st.poisonDps = 1;
    w.hero.st.poisonT = 3;
    for (let i = 0; i < 180; i++) w.update(1 / 60, idleInput(w.hero.x, w.hero.y));
    expect(sounds.filter((s) => s === "hurt")).toHaveLength(0);
    const ticks = sounds.filter((s) => s === "poison_tick").length;
    expect(ticks).toBeGreaterThanOrEqual(3);
    expect(ticks).toBeLessThanOrEqual(4);
  });
});
