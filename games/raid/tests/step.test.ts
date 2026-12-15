import { describe, expect, it } from "vitest";
import { World, idleInput, type WorldEvents } from "../src/engine/world";
import { MAPS } from "../src/maps";
import { MISSIONS } from "../src/game/content/missions";
import { newProfile } from "../src/game/profile";

const noop = () => undefined;
const ev: WorldEvents = {
  loot: noop, currency: noop, xp: noop, kill: noop, checkpoint: noop, complete: noop, failed: noop,
  heroDied: noop, bossKilled: noop, secret: noop, message: noop, sound: noop,
};

function walk(fps: number, secs: number) {
  const m = MISSIONS[0];
  const w = new World(MAPS[m.id], m, 0, newProfile("Test"), ev, null, 7, 1);
  w.actors = w.actors.filter((a) => a === w.hero);
  const x0 = w.hero.x;
  const y0 = w.hero.y;
  for (let i = 0; i < secs * fps; i++) w.advance(1 / fps, { ...idleInput(w.hero.x, w.hero.y), mx: 1, my: 0 });
  return { w, dist: Math.hypot(w.hero.x - x0, w.hero.y - y0) };
}

describe("fixed sub-steps (HerpDerp v6)", () => {
  it("walks the same distance at 15, 60 and 144 fps", () => {
    const a = walk(60, 1).dist;
    expect(a).toBeGreaterThan(0.5);
    expect(Math.abs(walk(15, 1).dist - a)).toBeLessThan(0.05 * a);
    expect(Math.abs(walk(144, 1).dist - a)).toBeLessThan(0.05 * a);
  });

  it("splits a long frame into steps of at most 1/60 s", () => {
    const { w } = walk(60, 0);
    const seen: number[] = [];
    const orig = w.update.bind(w);
    w.update = (dt, inp) => { seen.push(dt); orig(dt, inp); };
    w.advance(0.1, idleInput(w.hero.x, w.hero.y));
    expect(seen.length).toBe(6);
    for (const d of seen) expect(d).toBeLessThanOrEqual(1 / 60 + 1e-9);
  });
});

import { pickDpr } from "../src/engine/dpr";

describe("backing store (HerpDerp v6)", () => {
  it("keeps whole-number fractions of the device ratio and the pixel budget", () => {
    expect(pickDpr(1, 1920, 1080)).toBe(1);
    expect(pickDpr(2, 1440, 900)).toBe(2);
    expect(pickDpr(3, 400, 800)).toBe(1.5);
    expect(pickDpr(2, 1920, 1080)).toBe(2); // 4K at 200 %: 8.3 M px, just inside the budget
    expect(pickDpr(2, 2560, 1440)).toBe(1); // 5K at 200 %: 14.7 M px, one step down
  });

});
