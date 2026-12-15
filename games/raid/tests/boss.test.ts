import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { World, idleInput, type WorldEvents } from "../src/engine/world";
import { MAPS } from "../src/maps";
import { MISSION_BY_ID } from "../src/game/content/missions";
import { ENEMIES } from "../src/game/content/enemies";
import { newProfile } from "../src/game/profile";
import { mulberry32 } from "../src/game/rng";

const noop = () => undefined;

/** Runs a mission with an unkillable hero standing near its boss and records what happens. */
function fight(bossId: string, dist: number, secs: number) {
  const m = Object.values(MISSION_BY_ID).find((x) => MAPS[x.id]?.boss === bossId)!;
  const sounds: string[] = [];
  const messages: string[] = [];
  const ev: WorldEvents = {
    loot: noop, currency: noop, xp: noop, kill: noop, checkpoint: noop, complete: noop, failed: noop,
    heroDied: noop, bossKilled: noop, secret: noop,
    message: (t) => messages.push(t),
    sound: (n) => sounds.push(n),
  };
  const w = new World(MAPS[m.id], m, 0, newProfile("Test"), ev, null, 7, 1);
  const boss = w.actors.find((a) => a.def?.id === bossId)!;
  const hero = w.hero;
  // Put the hero on a walkable spot at the given distance from the boss.
  for (let i = 0; i < 64; i++) {
    const ang = (i / 64) * Math.PI * 2;
    const x = boss.x + Math.cos(ang) * dist;
    const y = boss.y + Math.sin(ang) * dist;
    if (w.walkable(x, y, hero.r) && w.lineOfSight(x, y, boss.x, boss.y)) {
      hero.x = x;
      hero.y = y;
      break;
    }
  }
  let flips = 0;
  let stuckWalk = 0;
  let lastDir = boss.dir;
  const dt = 1 / 60;
  for (let i = 0; i < secs * 60; i++) {
    hero.hp = hero.maxHp;
    hero.invulnT = 1; // later worlds hit hard enough to fell a level-1 hero in one blow
    const bx = boss.x;
    const by = boss.y;
    w.update(dt, idleInput(hero.x, hero.y));
    if (boss.dead) break;
    if (boss.dir !== lastDir) flips++;
    lastDir = boss.dir;
    if (boss.anim === "walk" && Math.hypot(boss.x - bx, boss.y - by) < 1e-4 && boss.st.stunT <= 0) stuckWalk++;
  }
  return { w, boss, hero, sounds, messages, flips, stuckWalk };
}

describe("bosses", () => {
  // The AI rolls Math.random (wander, cooldown jitter, summons): seed it so a run is the same
  // every time instead of failing now and then.
  beforeEach(() => {
    const rnd = mulberry32(12345);
    vi.spyOn(Math, "random").mockImplementation(rnd);
  });
  afterEach(() => vi.restoreAllMocks());

  it("the Reeve holds its distance without twitching and can be heard", () => {
    const r = fight("boss_reeve", 4.5, 12);
    expect(r.messages).toContain(ENEMIES.boss_reeve.boss!.taunts!.aggro);
    for (const s of ["boss_roar", "coins_throw"]) expect(r.sounds).toContain(s);
    // Before the fix it flipped direction every few frames at the edge of its range.
    expect(r.flips).toBeLessThan(60);
    expect(r.stuckWalk).toBeLessThan(10);
  });

  it("every boss roars, winds up audibly and does not walk on the spot", () => {
    for (const id of Object.keys(ENEMIES).filter((k) => ENEMIES[k].behavior === "boss")) {
      const r = fight(id, 6, 15);
      // A boss with its own voice (the Crocodile King hisses) roars with that instead.
      expect(r.sounds, id).toContain(ENEMIES[id].boss?.sounds?.roar ?? ENEMIES[id].voice ?? "boss_roar");
      expect(r.sounds.length, id).toBeGreaterThan(8);
      expect(r.stuckWalk, id).toBeLessThan(20);
    }
  });
});
