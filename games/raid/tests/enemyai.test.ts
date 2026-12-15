import { describe, expect, it } from "vitest";
import { World, idleInput, type WorldEvents } from "../src/engine/world";
import { MAPS } from "../src/maps";
import { MISSIONS } from "../src/game/content/missions";
import { newProfile } from "../src/game/profile";
import type { Actor } from "../src/engine/entities";

// Enemies that noticed a hero must never just stand there: not behind a crate the eye sees
// past, not in a gap one tile wide, and not after being pulled too far from home.

const noop = () => undefined;

function setup() {
  const ev: WorldEvents = {
    loot: noop, currency: noop, xp: noop, kill: noop, checkpoint: noop, complete: noop, failed: noop,
    heroDied: noop, bossKilled: noop, message: noop, secret: noop, sound: noop,
  };
  const m = MISSIONS[0];
  const w = new World(MAPS[m.id], m, 0, newProfile("Test", "lancelot", 1), ev, null, 7, 1);
  w.actors = w.actors.filter((a) => a.kind === "player");
  w.objects = [];
  // A plain open field to build each case on.
  w.map.wall.fill(null);
  w.map.ground.fill("grass" as never);
  w.solid.fill(0);
  const h = w.hero;
  h.x = 30.5;
  h.y = 30.5;
  h.invulnT = 999;
  return { w, h };
}

function block(w: World, x: number, y: number) {
  w.solid[y * w.map.w + x] = 1;
}

function run(w: World, h: Actor, secs: number) {
  for (let i = 0; i < secs * 60; i++) {
    h.hp = h.maxHp;
    w.update(1 / 60, idleInput(h.x, h.y));
  }
}

function enemy(w: World, id: string, x: number, y: number): Actor {
  const e = w.spawnEnemy(id, x, y)!;
  e.hp = e.maxHp = 10000;
  e.aggro = true;
  return e;
}

describe("enemy chase", () => {
  it("walks around crates that do not block its sight", () => {
    const { w, h } = setup();
    // A row of crates across the way, the eye sees past them but the body can't.
    for (let y = 26; y <= 34; y++) block(w, 33, y);
    const e = enemy(w, "landsknecht", 36.5, 30.5);
    expect(w.lineOfSight(e.x, e.y, h.x, h.y)).toBe(true);
    run(w, h, 6);
    expect(Math.hypot(e.x - h.x, e.y - h.y)).toBeLessThan(e.def!.range + 1.5);
  });

  it("fits a big enemy through a gap one tile wide", () => {
    const { w, h } = setup();
    for (let y = 20; y <= 40; y++) if (y !== 30) block(w, 33, y);
    const e = enemy(w, "landsknecht", 36.5, 30.5);
    e.r = 0.65;
    run(w, h, 6);
    expect(e.x).toBeLessThan(33);
  });

  it("walks back home after the leash instead of freezing", () => {
    const { w, h } = setup();
    const e = enemy(w, "landsknecht", 33.5, 30.5);
    e.homeX = 60.5;
    e.homeY = 30.5;
    run(w, h, 2);
    // Gave up the chase and is on its way home.
    expect(e.x).toBeGreaterThan(36);
    run(w, h, 10);
    expect(Math.hypot(e.x - e.homeX, e.y - e.homeY)).toBeLessThan(2);
    // Out of reach of the hero's sight now, so it waits there for the next one.
    expect(e.aggro).toBe(false);
  });
});
