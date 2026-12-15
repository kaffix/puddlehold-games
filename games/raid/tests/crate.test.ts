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

/** A mission world and a crate with open ground on both sides along x. */
function* worlds() {
  for (const m of MISSIONS) {
    const w = new World(MAPS[m.id], m, 0, newProfile("A"), events, null, 7, 1);
    w.actors = w.actors.filter((a) => a.team !== 1);
    yield w;
  }
}

function setup() {
  for (const m of MISSIONS) {
    const w = new World(MAPS[m.id], m, 0, newProfile("A"), events, null, 7, 1);
    // Enemies would wander into the test; clear them out.
    w.actors = w.actors.filter((a) => a.team !== 1);
    const free = (x: number, y: number) => !w.tileBlocked(x, y);
    const crate = w.objects.find((o) => o.ch === "K" && free(o.x - 1, o.y) && free(o.x - 2, o.y) && free(o.x + 1, o.y) && free(o.x + 2, o.y));
    if (crate) return { w, crate };
  }
  throw new Error("no crate with room around it");
}

function walk(w: World, mx: number, my: number, frames: number) {
  for (let i = 0; i < frames; i++) w.update(1 / 60, { ...idleInput(w.hero.x, w.hero.y), mx, my });
}

function place(w: World, x: number, y: number) {
  w.hero.x = x;
  w.hero.y = y;
}

const press = (w: World, extra: Partial<InputFrame> = {}) => w.update(1 / 60, { ...idleInput(w.hero.x, w.hero.y), interact: true, ...extra });
const idle = (w: World, frames: number) => {
  for (let i = 0; i < frames; i++) w.update(1 / 60, idleInput(w.hero.x, w.hero.y));
};

describe("crates", () => {
  it("F lifts a crate from any side and frees its tile", () => {
    const { w, crate } = setup();
    const at = { x: crate.x, y: crate.y };
    place(w, crate.x + 1.5, crate.y + 0.5);
    press(w);
    expect(crate.state).toBe(1);
    expect(w.tileBlocked(at.x, at.y)).toBe(false);
    expect(w.interactHint()).toBe("drop");
  });

  it("the crate rides along and is set down in front of the hero", () => {
    const { w, crate } = setup();
    place(w, crate.x - 0.5, crate.y + 0.5);
    press(w);
    walk(w, 0, -1, 1); // face north
    idle(w, 1);
    const hx = Math.floor(w.hero.x);
    const hy = Math.floor(w.hero.y);
    press(w);
    expect(crate.state).toBe(0);
    expect([crate.x, crate.y]).toEqual([hx, hy - 1]);
    expect(w.tileBlocked(crate.x, crate.y)).toBe(true);
  });

  it("a nearby pressure plate catches the crate", () => {
    for (const w of worlds()) {
      const plate = w.objects.find((o) => o.ch === "_" && !w.tileBlocked(o.x - 1, o.y) && !w.tileBlocked(o.x, o.y));
      const crate = w.objects.find((o) => o.ch === "K");
      if (!plate || !crate) continue;
      // Lift it, then carry it over next to the plate.
      place(w, crate.x - 0.5, crate.y + 0.5);
      press(w);
      expect(crate.state).toBe(1);
      place(w, plate.x - 0.5, plate.y + 0.5);
      walk(w, 0, 1, 1); // facing away from the plate on purpose
      press(w);
      idle(w, 2);
      expect([crate.x, crate.y]).toEqual([plate.x, plate.y]);
      expect(plate.state).toBe(1);
      return;
    }
    throw new Error("no plate");
  });

  it("attacking sets the crate down first", () => {
    const { w, crate } = setup();
    place(w, crate.x - 0.5, crate.y + 0.5);
    press(w);
    expect(crate.state).toBe(1);
    w.update(1 / 60, { ...idleInput(w.hero.x, w.hero.y), attack: true });
    expect(crate.state).toBe(0);
  });

  it("a click on a crate walks up and lifts it", () => {
    const { w, crate } = setup();
    place(w, crate.x - 2.5, crate.y + 0.5);
    w.update(1 / 60, { ...idleInput(0, 0), aimX: crate.x + 0.5, aimY: crate.y + 0.5, click: true });
    idle(w, 60);
    expect(crate.state).toBe(1);
  });

  it("dying drops the crate", () => {
    const { w, crate } = setup();
    place(w, crate.x - 0.5, crate.y + 0.5);
    press(w);
    w.hero.invulnT = 0;
    w.damage(w.hero, 1e6, {});
    expect(w.hero.dead).toBe(true);
    expect(crate.state).toBe(0);
    expect(w.tileBlocked(crate.x, crate.y)).toBe(true);
  });
});
