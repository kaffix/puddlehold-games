import { describe, expect, it } from "vitest";
import { layoutProps, GAP, type LayoutItem } from "../src/engine/layout";

const box = (it: LayoutItem, p: { dx: number; dy: number; scale: number }) => {
  const x = it.sx + p.dx, y = it.sy + p.dy, w = it.w * p.scale, h = it.h * p.scale;
  return { l: x - w / 2, r: x + w / 2, t: y - 0.93 * h, b: y + 0.07 * h };
};

describe("prop layout (HerpDerp v6)", () => {
  it("pushes two crates on neighbouring tiles apart", () => {
    const items: LayoutItem[] = [
      { id: 0, sx: 0, sy: 16, w: 50, h: 50, soft: false },
      { id: 1, sx: 32, sy: 32, w: 50, h: 50, soft: false },
    ];
    const { place, left } = layoutProps(items);
    expect(left).toEqual([]);
    const a = box(items[0], place.get(0)!), b = box(items[1], place.get(1)!);
    const apart = a.r + GAP <= b.l || b.r + GAP <= a.l || a.b + GAP <= b.t || b.b + GAP <= a.t;
    expect(apart).toBe(true);
  });

  it("turns a tree over a building into something smaller", () => {
    const items: LayoutItem[] = [
      { id: 0, sx: 0, sy: 16, w: 60, h: 60, soft: false },
      { id: 1, sx: 0, sy: 48, w: 90, h: 120, soft: true, alts: [["bush", 40, 30]] },
    ];
    const p = layoutProps(items).place.get(1)!;
    expect(p.key === "bush" || p.scale < 1).toBe(true);
  });
});
