import { describe, expect, it } from "vitest";
import { World, idleInput, type WorldEvents } from "../src/engine/world";
import { MAPS } from "../src/maps";
import { MISSIONS, MISSION_BY_ID } from "../src/game/content/missions";
import { ENEMIES } from "../src/game/content/enemies";
import { newProfile } from "../src/game/profile";
import { stormAt, traceBeams } from "../src/engine/mechanics";

const noop = () => undefined;

function world(id: string, seed = 3) {
  const messages: string[] = [];
  let done: string[] | null = null;
  const ev: WorldEvents = {
    loot: noop, currency: noop, xp: noop, kill: noop, checkpoint: noop, failed: noop,
    heroDied: noop, bossKilled: noop, secret: noop, sound: noop,
    complete: (s) => (done = s.sideGoals),
    message: (t) => messages.push(t),
  };
  const w = new World(MAPS[id], MISSION_BY_ID[id], 0, newProfile("Test"), ev, null, seed, 1);
  return { w, messages, done: () => done };
}

const step = (w: World, secs: number) => {
  for (let i = 0; i < secs * 60; i++) {
    w.hero.invulnT = 1;
    w.update(1 / 60, idleInput(w.hero.x, w.hero.y));
  }
};

describe("new worlds", () => {
  it("every mission has a map and every map builds a world", () => {
    for (const m of MISSIONS) {
      expect(MAPS[m.id], m.id).toBeTruthy();
      const { w } = world(m.id);
      expect(w.objects.length, m.id).toBeGreaterThan(5);
      if (m.boss) expect(ENEMIES[MAPS[m.id].boss ?? ""], m.id).toBeTruthy();
    }
  });

  it("the tomb's mirrors bring the light to the crystal, which opens the burial chamber", () => {
    const { w } = world("mission.tomb");
    const crystal = w.objects.find((o) => o.ch === "Z")!;
    const gate = w.objByKey.get(MAPS["mission.tomb"].wires![0].targets[0])!;
    expect(traceBeams(w)[0].hit).toBeUndefined();
    const mirrors = w.objects.filter((o) => o.ch === "J").sort((a, b) => a.y - b.y || a.x - b.x);
    // Turn the two mirrors on the light's path; the third one is a decoy.
    for (const m of mirrors.filter((o) => o.x === 44)) w.mech.use(m, w.hero);
    expect(traceBeams(w)[0].hit).toBe(crystal);
    step(w, 0.2);
    expect(crystal.state).toBe(1);
    expect(gate.state).toBe(1);
  });

  it("bells must ring in the order of the inscription", () => {
    const { w, messages } = world("mission.torii");
    const wire = MAPS["mission.torii"].wires!.find((x) => x.mode === "seq")!;
    const bells = wire.triggers.map((k) => w.objByKey.get(k)!);
    const gate = w.objByKey.get(wire.targets[0])!;
    w.mech.use(bells[1], w.hero);
    expect(messages).toContain("Falscher Ton – von vorn!");
    expect(bells.every((b) => b.state === 0)).toBe(true);
    for (const b of bells) {
      b.t = 0;
      w.mech.use(b, w.hero);
    }
    expect(gate.state).toBe(1);
  });

  it("holding the market banner through three waves opens the palace road", () => {
    const { w } = world("mission.bazaar");
    const banner = w.objects.find((o) => o.ch === "V")!;
    const gate = w.objByKey.get(MAPS["mission.bazaar"].wires![0].targets[0])!;
    w.hero.x = banner.x + 0.5;
    w.hero.y = banner.y + 1.5;
    let waves = 0;
    for (let t = 0; t < 60 * 60 && banner.state !== 2; t++) {
      w.hero.invulnT = 1;
      w.update(1 / 60, idleInput(w.hero.x, w.hero.y));
      // Fell every wave enemy as soon as it appears.
      for (const a of w.actors) {
        if (a.kind === "enemy" && !a.dead && a.aggro && Math.hypot(a.x - banner.x, a.y - banner.y) < 12) {
          w.damage(a, a.maxHp * 10, { el: "fire" });
          waves++;
        }
      }
    }
    expect(banner.state).toBe(2);
    expect(waves).toBeGreaterThanOrEqual(15);
    expect(gate.state).toBe(1);
  });

  it("the sandstorm blows on a fixed cycle", () => {
    expect(stormAt(10)).toBe(0);
    expect(stormAt(40)).toBe(1);
    expect(stormAt(60)).toBe(0);
  });

  it("mummies get up once unless fire finishes them", () => {
    const { w } = world("mission.tomb");
    const mummies = w.actors.filter((a) => a.def?.id === "mummy");
    const [a, b] = mummies;
    w.damage(a, a.maxHp * 5, { el: "phys" });
    expect(a.dead).toBe(false);
    expect(a.downT).toBeGreaterThan(0);
    step(w, 3);
    expect(a.hp).toBeGreaterThan(0);
    w.damage(a, a.maxHp * 5, { el: "phys" });
    expect(a.dead).toBe(true);
    w.damage(b, b.maxHp * 5, { el: "fire" });
    expect(b.dead).toBe(true);
  });

  it("a samurai's counter stance parries a melee blow and strikes back", () => {
    const { w } = world("mission.duel");
    const foe = w.spawnEnemy("samurai", w.hero.x + 1, w.hero.y)!;
    foe.stanceT = w.time + 1;
    const hp = foe.hp;
    w.hero.invulnT = 0;
    const heroHp = w.hero.hp;
    w.damage(foe, 50, { from: w.hero, melee: true });
    expect(foe.hp).toBe(hp);
    expect(w.hero.hp).toBeLessThan(heroHp);
  });

  it("freeing every prisoner counts as a side goal", () => {
    const { w, done } = world("mission.gardens");
    for (const c of w.objects.filter((o) => o.ch === "X")) w.mech.use(c, w.hero);
    const side: string[] = [];
    w.mech.sideGoals(side);
    expect(side).toContain("freed");
    expect(done()).toBeNull();
  });

  it("the escort mission's exit waits for the caravan", () => {
    const { w, messages } = world("mission.caravan");
    expect(w.mech.escort).toBeTruthy();
    expect(w.mech.exitReady()).toBe(false);
    const ex = w.objects.find((o) => o.ch === "E")!;
    w.mech.escort!.x = ex.x + 0.5;
    w.mech.escort!.y = ex.y + 1.5;
    expect(w.mech.exitReady()).toBe(true);
    expect(messages.length).toBeGreaterThanOrEqual(0);
  });

  it("the caravan rolls to the town well and the merchant sells it water", () => {
    const { w, messages } = world("mission.caravan");
    const wl = w.mech.well!;
    expect(wl).toBeTruthy();
    expect(w.solid[wl.y * w.map.w + wl.x]).toBe(1);
    w.fireWire(MAPS["mission.caravan"].wires!.findIndex((x) => x.targets.includes("D0")), true);
    const cart = w.mech.escort!;
    let turns = 0;
    let last = cart.dir;
    for (let i = 0; i < 300 * 60 && !w.mech.exitReady(); i++) {
      for (const a of w.actors) if (a.kind === "enemy") a.dead = true;
      w.hero.x = cart.x;
      w.hero.y = cart.y;
      w.hero.invulnT = 1;
      w.update(1 / 60, idleInput(w.hero.x, w.hero.y));
      if (cart.dir !== last) turns++;
      last = cart.dir;
    }
    expect(w.mech.exitReady()).toBe(true);
    // The rest of the caravan follows in a line behind the lead cart and cannot be hit.
    const train = w.actors.filter((a) => a.follow !== undefined);
    expect(train.length).toBe(5);
    for (const f of train) {
      expect(Math.hypot(f.x - cart.x, f.y - cart.y)).toBeLessThan(f.follow! + 1);
      expect(w.mech.shield(f, {})).toBe(true);
    }
    // Steering along the road, not zig-zagging from tile to tile.
    expect(turns).toBeLessThan(30);
    step(w, 6);
    expect(messages.some((m) => m.includes("vierzig Fässer"))).toBe(true);
    expect(messages.some((m) => m.includes("drei Dinar"))).toBe(true);
  });

  it("the mine cart rolls along its rails and smashes the sealed gallery", () => {
    const { w } = world("mission.mine");
    const cart = w.objects.find((o) => o.ch === "U")!;
    const seam = w.objects.find((o) => o.ch === "$")!;
    w.hero.x = cart.x - 0.5;
    w.hero.y = cart.y + 0.5;
    w.mech.use(cart, w.hero);
    step(w, 8);
    expect(cart.state).toBe(2);
    expect(seam.state).toBe(9);
  });

  it("the sarcophagus lever starts the timed escape", () => {
    const { w } = world("mission.tomb");
    const idx = MAPS["mission.tomb"].wires!.findIndex((x) => x.targets.includes("ESC"));
    w.fireWire(idx, true);
    expect(w.mech.escapeT).toBe(75);
    step(w, 1);
    expect(w.mech.escapeT).toBeLessThan(75);
  });

  it("random events come from the seed, so co-op guests see the same", () => {
    const a = world("mission.oasis", 11).w;
    const b = world("mission.oasis", 11).w;
    const pick = (w: World) => w.objects.filter((o) => o.key.startsWith("ev.")).map((o) => `${o.ch}@${o.x},${o.y}`);
    expect(pick(a)).toEqual(pick(b));
    let any = 0;
    for (let s = 1; s < 30; s++) any += pick(world("mission.keep", s).w).length;
    expect(any).toBeGreaterThan(10);
  });

  it("a night stalker shrugs off hits in the dark but not next to a hero or a lit lantern", () => {
    const { w } = world("mission.lanterns");
    const h = w.hero;
    for (const o of w.objects) if (o.ch === "Q") o.state = 0;
    const foe = w.spawnEnemy("lanternghost", h.x + 8, h.y)!;
    const hp = foe.hp;
    w.damage(foe, 5, { el: "phys" });
    expect(foe.hp).toBe(hp);
    foe.x = h.x + 2;
    w.damage(foe, 5, { el: "phys" });
    expect(foe.hp).toBeLessThan(hp);
    const lamp = w.objects.find((o) => o.ch === "Q")!;
    lamp.state = 1;
    foe.x = lamp.x + 1.5;
    foe.y = lamp.y + 0.5;
    const hp2 = foe.hp;
    w.damage(foe, 5, { el: "phys" });
    expect(foe.hp).toBeLessThan(hp2);
  });
});
