import { describe, expect, it } from "vitest";
import { corpseAlpha, DIE_FALL, DIE_GONE } from "../src/engine/render";

describe("death pose timing (HerpDerp v6)", () => {
  it("lies fully visible after the fall and is gone at the end", () => {
    expect(DIE_FALL).toBeLessThan(DIE_GONE / 2);
    expect(corpseAlpha(0)).toBe(1);
    expect(corpseAlpha(DIE_FALL)).toBe(1);
    expect(corpseAlpha(0.9)).toBe(1);
    expect(corpseAlpha(1.35)).toBeCloseTo(0.5);
    expect(corpseAlpha(DIE_GONE)).toBe(0);
  });
});
