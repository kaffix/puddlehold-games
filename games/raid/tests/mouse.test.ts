import { describe, expect, it } from "vitest";
import { World, idleInput, type InputFrame, type WorldEvents } from "../src/engine/world";
import { MAPS } from "../src/maps";
import { MISSIONS } from "../src/game/content/missions";
import { newProfile } from "../src/game/profile";

const noop = () => undefined;
const events: WorldEvents = {
  loot: noop, currency: noop, xp: noop, kill: noop, checkpoint: noop, complete: noop, failed: noop,
  heroDied: noop, bossKilled: noop, message: noop, sound: noop, secret: noop,
};

function hold(x: number, y: number, click = false): InputFrame {
  return { ...idleInput(x, y), aimX: x, aimY: y, hold: true, click };
}

describe("mouse hold to walk", () => {
  it("keeps steering after the cursor swept over a spot the hero cannot reach", () => {
    const m = MISSIONS[0];
    const w = new World(m && MAPS[m.id], m, 0, newProfile("A"), events, null, 7, 1);
    const h = w.local.actor;
    w.update(1 / 60, hold(h.x + 1, h.y, true));
    // A fast flick puts the cursor far off the map for a few frames.
    for (let i = 0; i < 5; i++) w.update(1 / 60, hold(-500, -500));
    const x0 = h.x;
    const y0 = h.y;
    // Back on open ground: the held button must still walk the hero there.
    for (let i = 0; i < 30; i++) w.update(1 / 60, hold(x0 + 0.6, y0 + 0.6));
    expect(Math.hypot(h.x - x0, h.y - y0)).toBeGreaterThan(0.3);
  });
});
