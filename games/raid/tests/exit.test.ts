import { describe, expect, it } from "vitest";
import { MAPS } from "../src/maps";
import { coversExit } from "../src/engine/render";

// The exit portal must never hide behind trees, rocks or forest (tools/genmaps.py clear_exit).
describe("exit portal", () => {
  for (const def of Object.values(MAPS)) {
    it(`${def.id}: nothing natural stands right in front of the exit`, () => {
      const rows = def.rows;
      const ey = rows.findIndex((r) => r.includes("E"));
      const ex = rows[ey].indexOf("E");
      const blocking: string[] = [];
      for (let y = ey - 3; y <= ey + 3; y++) {
        for (let x = ex - 3; x <= ex + 3; x++) {
          const c = rows[y]?.[x];
          if (!c || !"OTtoy".includes(c)) continue;
          const d = x + y - (ex + ey);
          const s = x - y - (ex - ey);
          if (d >= 1 && d <= 3 && Math.abs(s) <= 1) blocking.push(`${c}@${x},${y}`);
        }
      }
      expect(blocking).toEqual([]);
    });
  }

  it("fades only what sorts in front of the portal", () => {
    const e = [{ x: 10, y: 10 }];
    expect(coversExit(e, 11, 11, 3)).toBe(true); // straight in front
    expect(coversExit(e, 11, 10, 3)).toBe(true);
    expect(coversExit(e, 10, 10, 3)).toBe(false); // the portal itself
    expect(coversExit(e, 9, 9, 3)).toBe(false); // behind
    expect(coversExit(e, 14, 10, 3)).toBe(false); // too far to the side
  });
});

// Levers, plates and cages must not stand right behind a wall that is drawn over them.
describe("switches", () => {
  for (const def of Object.values(MAPS)) {
    it(`${def.id}: no lever, plate or cage hides behind a wall`, () => {
      const rows = def.rows;
      const hidden: string[] = [];
      rows.forEach((r, y) =>
        [...r].forEach((c, x) => {
          if (!"L_X".includes(c)) return;
          for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [2, 0], [0, 2]]) {
            if ("#%OWH".includes(rows[y + dy]?.[x + dx] ?? " ")) hidden.push(`${c}@${x},${y}`);
          }
        }),
      );
      expect(hidden).toEqual([]);
    });
  }
});
