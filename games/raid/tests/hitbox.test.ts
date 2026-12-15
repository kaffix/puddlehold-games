import { describe, expect, it } from "vitest";
import { enemyUnder, spriteBox } from "../src/engine/hitbox";
import type { Actor } from "../src/engine/entities";

const foe = (id: number) => ({ id, dead: false, x: id, y: id }) as unknown as Actor;

describe("mouse picks enemies by their drawn figure", () => {
  // A figure 40 px wide and 64 px tall, feet at (100, 200).
  const a = foe(1);
  const box = spriteBox(a, 100, 200, 40, 64, 20, 60, false);

  it("hits the head and body, not only the feet", () => {
    expect(enemyUnder([box], 100, 150)).toBe(a);
    expect(enemyUnder([box], 100, 185)).toBe(a);
    expect(enemyUnder([box], 100, 199)).toBe(a);
  });

  it("misses next to the figure", () => {
    expect(enemyUnder([box], 160, 170)).toBeNull();
    expect(enemyUnder([box], 100, 120)).toBeNull();
  });

  it("picks the figure whose body is closer when two overlap", () => {
    const b = foe(2);
    const box2 = spriteBox(b, 115, 205, 40, 64, 20, 60, false);
    expect(enemyUnder([box, box2], 104, 165)).toBe(a);
    expect(enemyUnder([box, box2], 122, 180)).toBe(b);
  });

  it("skips dead enemies", () => {
    const d = { ...foe(3), dead: true } as Actor;
    expect(enemyUnder([spriteBox(d, 100, 200, 40, 64, 20, 60, true)], 100, 170)).toBeNull();
  });
});
