import { describe, expect, it } from "vitest";
import { touchesPickup } from "../src/engine/world";

describe("touchesPickup", () => {
  it("picks up loot right under the hero", () => {
    expect(touchesPickup(5, 5, 5, 5)).toBe(true);
    expect(touchesPickup(5, 5, 5.3, 4.7)).toBe(true);
  });

  it("picks up loot the hero covers from above or below on screen", () => {
    // 1.4 tiles straight "up" the screen (behind the hero): about 45 px, inside the body.
    expect(touchesPickup(5, 5, 4.3, 4.3)).toBe(true);
    // 0.8 tiles straight "down" the screen (in front of the feet): about 26 px.
    expect(touchesPickup(5, 5, 5.4, 5.4)).toBe(true);
  });

  it("ignores loot clearly out of reach", () => {
    expect(touchesPickup(5, 5, 6.2, 3.8)).toBe(false); // ~77 px to the side
    expect(touchesPickup(5, 5, 3.2, 3.2)).toBe(false); // ~58 px up
    expect(touchesPickup(5, 5, 6, 6)).toBe(false); // ~32 px down
  });
});
