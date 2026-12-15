import { describe, expect, it } from "vitest";
import { FOG_R, GATE_R, LEASH_R, LEASH_WAIT, SLEEP_R, World, idleInput, type WorldEvents } from "../src/engine/world";
import { STREAM_PIXELS } from "../src/engine/render";
import { LAND_MUMPITZ } from "../src/maps/lands";
import { MISSIONS } from "../src/game/content/missions";
import { newProfile } from "../src/game/profile";

const noop = () => undefined;
function events(msgs: string[] = []): WorldEvents {
  return {
    loot: noop, currency: noop, xp: noop, kill: noop, checkpoint: noop, complete: noop, failed: noop,
    heroDied: noop, bossKilled: noop, message: (t) => msgs.push(t), sound: noop, secret: noop,
  };
}
const m = MISSIONS[0];
const land = (party = 1, msgs: string[] = []) => new World(LAND_MUMPITZ, m, 0, newProfile("Test"), events(msgs), null, 7, party);
const step = (w: World, s: number) => {
  for (let t = 0; t < s; t += 1 / 30) w.advance(1 / 30, idleInput());
};

describe("open land prototype", () => {
  it("is much larger than a mission and streams its ground", () => {
    const def = LAND_MUMPITZ;
    const px = ((def.rows[0].length + def.rows.length) * 32 + 128) * ((def.rows[0].length + def.rows.length) * 16 + 128);
    expect(def.rows[0].length * def.rows.length).toBeGreaterThan(30000);
    expect(px).toBeGreaterThan(STREAM_PIXELS);
    expect(def.land).toBe(true);
    expect(def.posts?.length).toBeGreaterThanOrEqual(3);
  });

  it("lets far enemies sleep and only wakes those near a hero", () => {
    const w = land();
    const h = w.hero;
    const far = w.actors.filter((a) => a.kind === "enemy" && Math.abs(a.x - h.x) > SLEEP_R + 5);
    expect(far.length).toBeGreaterThan(50);
    const before = far.map((a) => [a.x, a.y]);
    step(w, 3);
    expect(far.map((a) => [a.x, a.y])).toEqual(before);
    expect(far.every((a) => !a.aggro)).toBe(true);
  });

  it("frees a post once no enemy is left inside it and raises its flag", () => {
    const msgs: string[] = [];
    const w = land(1, msgs);
    const p = LAND_MUMPITZ.posts![0];
    for (const a of w.actors) if (a.kind === "enemy" && Math.hypot(a.x - p.x, a.y - p.y) <= p.r + 1) a.dead = true;
    w.hero.x = p.x + 0.5;
    w.hero.y = p.y + 2.5;
    step(w, 1);
    expect(w.solved.has("post0")).toBe(true);
    expect(msgs).toContain(`${p.name.de} befreit!`);
    const flags = w.objects.filter((o) => o.ch === "&" && LAND_MUMPITZ.landmarks![+o.key.slice(1)] === "flag_down" && Math.hypot(o.x - p.x, o.y - p.y) <= p.r);
    expect(flags.length).toBeGreaterThan(0);
    expect(flags.every((o) => o.state === 1)).toBe(true);
  });

  it("brings a co-op hero back who wandered too far from the host", () => {
    const w = land(2);
    const g = w.addPlayer("p1", newProfile("Gast", "jeanne"));
    const host = w.local.actor;
    g.actor.x = host.x + LEASH_R + 20;
    g.actor.y = host.y;
    step(w, LEASH_WAIT + 0.5);
    expect(Math.hypot(g.actor.x - host.x, g.actor.y - host.y)).toBeLessThan(5);
  });

  it("opens the castle gate only when the whole party stands by it", () => {
    const w = land(2);
    w.addPlayer("p1", newProfile("Gast", "jeanne"));
    const ex = w.objects.find((o) => o.ch === "E")!;
    for (const a of w.actors) if (a.kind === "enemy") a.dead = true;
    const host = w.local.actor;
    host.x = ex.x + 0.5;
    host.y = ex.y + 0.5;
    step(w, 0.5);
    expect(w.finished).toBe(false);
    const g = w.slots[1].actor;
    g.x = ex.x + 0.5 + GATE_R - 2;
    g.y = ex.y + 0.5;
    host.x = ex.x + 0.5;
    host.y = ex.y + 0.5;
    step(w, 0.5);
    expect(w.finished).toBe(true);
  });

  it("keeps the map dark until a hero has been there, and remembers it in the save", () => {
    const w = land();
    expect(w.fog.every((v) => v === 0)).toBe(true);
    w.reveal(w.hero.x, w.hero.y);
    expect(w.seen(Math.floor(w.hero.x), Math.floor(w.hero.y))).toBe(true);
    expect(w.seen(Math.floor(w.hero.x) + FOG_R + 4, Math.floor(w.hero.y))).toBe(false);
    const st = w.missionState();
    expect(st.fog).toMatch(/^[A-Za-z0-9+/=]+$/);
    const again = new World(LAND_MUMPITZ, m, 0, newProfile("Test"), events(), st, 7, 1);
    expect(Array.from(again.fog)).toEqual(Array.from(w.fog));
  });
});
