import { describe, expect, it } from "vitest";
import type { Actor, Dir } from "../src/engine/entities";
import { WALK_FPS, newMotion, showsWalk, stepMotion } from "../src/engine/motion";

function fig(kind: Actor["kind"], speed: number, id = 1): Actor {
  return { id, kind, x: 0, y: 0, speed, dir: "e" as Dir, anim: "walk", animT: 0, dead: false } as unknown as Actor;
}

/** Walks a figure along x at `speed` for `secs` and returns how many walk cycles its legs made. */
function cycles(a: Actor, speed: number, secs: number) {
  const m = newMotion(a);
  let total = 0;
  let last = m.phase;
  const dt = 1 / 60;
  for (let t = 0; t < secs; t += dt) {
    a.x += speed * dt;
    stepMotion(m, a, dt, 8);
    total += (m.phase - last + 1) % 1;
    last = m.phase;
  }
  return total;
}

describe("figure motion timing", () => {
  it("runs the legs at WALK_FPS at the figure's normal speed", () => {
    const a = fig("player", 5.2);
    expect(cycles(a, 5.2, 2)).toBeCloseTo((WALK_FPS * 2) / 8, 1);
  });

  it("takes slower steps when slowed instead of sliding", () => {
    const fast = cycles(fig("player", 5.2), 5.2, 2);
    const slow = cycles(fig("player", 5.2), 5.2 * 0.55, 2);
    expect(slow / fast).toBeCloseTo(0.55, 1);
  });

  it("does not spin the legs on a dodge or a knockback", () => {
    const a = fig("player", 5.2);
    expect(cycles(a, 30, 1)).toBeLessThanOrEqual((WALK_FPS * 2) / 8 + 0.01);
  });

  it("keeps a jostled enemy in its walk pose for a moment", () => {
    const a = fig("enemy", 3);
    const m = newMotion(a);
    stepMotion(m, a, 1 / 60, 8);
    a.anim = "idle";
    stepMotion(m, a, 1 / 60, 8);
    expect(showsWalk(m, a)).toBe(true);
    for (let i = 0; i < 20; i++) stepMotion(m, a, 1 / 60, 8);
    expect(showsWalk(m, a)).toBe(false);
  });

  it("does not flip an enemy between two views when its heading wobbles", () => {
    const a = fig("enemy", 3);
    const m = newMotion(a);
    let flips = 0;
    let last = m.dir;
    for (let i = 0; i < 120; i++) {
      a.dir = i % 2 ? "e" : "se";
      a.x += 0.05;
      stepMotion(m, a, 1 / 60, 8);
      if (m.dir !== last) flips++;
      last = m.dir;
    }
    expect(flips).toBeLessThanOrEqual(1);
  });

  it("turns heroes and attacks at once", () => {
    const h = fig("player", 5.2);
    const m = newMotion(h);
    h.dir = "w";
    stepMotion(m, h, 1 / 60, 8);
    expect(m.dir).toBe("w");
    const e = fig("enemy", 3);
    const me = newMotion(e);
    e.anim = "attack";
    e.dir = "n";
    stepMotion(me, e, 1 / 60, 8);
    expect(me.dir).toBe("n");
  });

  it("starts figures at different points of their loop", () => {
    const phases = [1, 2, 3, 4, 5].map((id) => newMotion(fig("enemy", 3, id)).phase.toFixed(2));
    expect(new Set(phases).size).toBe(5);
  });
});
