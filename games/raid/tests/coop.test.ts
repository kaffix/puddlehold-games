import { describe, expect, it } from "vitest";
import { World, idleInput, type InputFrame, type WorldEvents } from "../src/engine/world";
import { MAPS } from "../src/maps";
import { MISSIONS } from "../src/game/content/missions";
import { addItem, newProfile, rollItem } from "../src/game/profile";
import { mulberry32 } from "../src/game/rng";
import { maxItemPower } from "../src/game/progression";
import { validateProfile } from "../src/save/validate";
import { GuestView, Mirror, encodeSnapshot, type Snap } from "../src/net/snapshot";
import { coopCredit, heroCard, profileFromCard, receivedItem } from "../src/net/profile";
import { CONTENT_VERSION, cleanStart } from "../src/net/coop";

const noop = () => undefined;
function events(log: unknown[] = []): WorldEvents {
  return {
    loot: (it, pid) => log.push(["loot", pid, it.def]),
    currency: (t, s, pid) => log.push(["cur", pid, t, s]),
    xp: noop, kill: noop, checkpoint: noop, complete: noop, failed: noop,
    heroDied: (l, pid) => log.push(["died", pid, l]),
    bossKilled: noop, message: noop, sound: noop, secret: noop,
  };
}

const m = MISSIONS[0];
const def = MAPS[m.id];

function hostWorld(party = 2, log: unknown[] = []) {
  return new World(def, m, 0, newProfile("Host"), events(log), null, 1234, party);
}

function walk(mx: number, my: number): InputFrame {
  return { ...idleInput(), mx, my };
}

describe("co-op world", () => {
  it("runs one hero per player and moves each by its own input", () => {
    const w = hostWorld();
    const g = w.addPlayer("p1", newProfile("Gast", "jeanne"));
    expect(w.slots).toHaveLength(2);
    expect(w.actors.filter((a) => a.kind === "player")).toHaveLength(2);
    const hx = w.local.actor.x;
    const gx = g.actor.x;
    const gy = g.actor.y;
    for (let i = 0; i < 30; i++) {
      g.input = walk(0, 1);
      w.update(1 / 60, idleInput(w.local.actor.x, w.local.actor.y));
    }
    expect(w.local.actor.x).toBeCloseTo(hx, 3);
    expect(Math.hypot(g.actor.x - gx, g.actor.y - gy)).toBeGreaterThan(0.3);
    // The current hero is the local one again after a step.
    expect(w.cur).toBe(w.local);
    w.removePlayer("p1");
    expect(w.slots).toHaveLength(1);
    expect(w.actors.filter((a) => a.kind === "player")).toHaveLength(1);
  });

  it("makes enemies tougher and gives more lives for a bigger party", () => {
    const solo = new World(def, m, 0, newProfile("A"), events(), null, 99, 1);
    const duo = new World(def, m, 0, newProfile("A"), events(), null, 99, 2);
    const e1 = solo.actors.find((a) => a.kind === "enemy")!;
    const e2 = duo.actors.find((a) => a.kind === "enemy")!;
    expect(e2.maxHp).toBeGreaterThan(e1.maxHp * 1.5);
    expect(duo.lives).toBe(solo.lives + 1);
  });

  it("gives a pickup to the hero standing on it and books it for that player", () => {
    const log: unknown[] = [];
    const w = hostWorld(2, log);
    const g = w.addPlayer("p1", newProfile("Gast"));
    // Move the host far away so only the guest is close.
    w.local.actor.x += 8;
    w.pickups.push({ x: g.actor.x, y: g.actor.y, kind: "taler", amount: 7, t: 1, z: 0, vz: 0 });
    w.update(1 / 60, idleInput());
    expect(log).toContainEqual(["cur", "p1", 7, 0]);
  });

  it("lets a guest's world follow the host's through snapshots", () => {
    const w = hostWorld();
    w.netLog = { fx: [], texts: [] };
    const g = w.addPlayer("p1", newProfile("Gast", "jeanne"));
    const mirrorWorld = new World(def, m, 0, newProfile("Gast", "jeanne"), events(), null, 1234, 2);
    const mirror = new Mirror(mirrorWorld);
    const view = new GuestView();
    let biggest = 0;
    for (let i = 0; i < 120; i++) {
      g.input = walk(1, 0);
      w.update(1 / 60, idleInput());
      if (i % 3 === 0) {
        const fresh = w.netLog!;
        w.netLog = { fx: [], texts: [] };
        const snap = encodeSnapshot(w, g, view, [["xp", 5]], fresh);
        const json = JSON.stringify(snap);
        biggest = Math.max(biggest, json.length);
        mirror.apply(JSON.parse(json) as Snap);
        mirror.tick(1 / 20);
      }
    }
    // Under the PeerJS JSON limit even with the full object list in the first one.
    expect(biggest).toBeLessThan(16000);
    expect(mirrorWorld.local.actor.id).toBe(g.actor.id);
    expect(mirrorWorld.local.actor.x).toBeCloseTo(g.actor.x, 0);
    expect(mirrorWorld.actors.some((a) => a.id === w.local.actor.id)).toBe(true);
    expect(mirror.names.get(w.local.actor.id)).toBe("Host");
    expect(mirrorWorld.objects).toHaveLength(w.objects.length);
  });

  it("mirrors opened objects (chests, broken crates) to the guest", () => {
    const w = hostWorld();
    const g = w.addPlayer("p1", newProfile("Gast"));
    const mw = new World(def, m, 0, newProfile("Gast"), events(), null, 1234, 2);
    const mirror = new Mirror(mw);
    const view = new GuestView();
    // The first snapshots carry every object, a batch at a time.
    for (let i = 0; i < 50; i++) {
      const s = encodeSnapshot(w, g, view, [], { fx: [], texts: [] });
      mirror.apply(JSON.parse(JSON.stringify(s)));
      if (!s.o.length) break;
    }
    const idx = w.objects.findIndex((o) => o.ch === "c" || o.ch === "b");
    expect(idx).toBeGreaterThanOrEqual(0);
    w.breakObject(w.objects[idx].key);
    const snap = encodeSnapshot(w, g, view, [], { fx: [], texts: [] });
    expect(snap.o).toHaveLength(1);
    mirror.apply(JSON.parse(JSON.stringify(snap)));
    expect(mw.objects[idx].state).toBe(9);
  });
});

describe("co-op profiles", () => {
  it("builds a fighting hero from a guest's card and drops anything made up", () => {
    const p = newProfile("Gast", "robin");
    const card = heroCard(p);
    const fake = {
      ...card,
      look: "<script>",
      level: 999,
      skills: { "not.a.spell": 5 },
      loadout: ["not.a.spell", null, null],
      gear: [{ uid: "x", def: "weapon.sword.vogt", rarity: "common", power: 9999, enchants: [] }, null, null],
    };
    const host = profileFromCard(fake);
    expect(host.look).toBe("lancelot");
    expect(host.level).toBe(60);
    expect(host.skills).toEqual({});
    expect(host.loadout).toEqual([null, null, null, null, null]);
    // A relic must be of relic rarity: the forged sword is dropped.
    expect(host.equipped.melee).toBeNull();
    const ok = profileFromCard(card);
    expect(ok.look).toBe("robin");
    expect(ok.equipped.melee).not.toBeNull();
  });

  it("keeps a guest's save valid after loot from a harder host", () => {
    const guest = newProfile("Gast");
    const hostProfile = newProfile("Host");
    const rng = mulberry32(7);
    for (let i = 0; i < 20; i++) {
      const it = rollItem(hostProfile, rng, 9, 3, { rarity: "epic" });
      expect(it.power).toBeGreaterThan(maxItemPower(guest.maxDifficulty));
      const got = receivedItem(guest, JSON.parse(JSON.stringify(it)))!;
      expect(got.power).toBeLessThanOrEqual(maxItemPower(guest.maxDifficulty));
      addItem(guest, got);
    }
    expect(validateProfile(guest)).toEqual({ ok: true, errors: [] });
  });

  it("counts a co-op win only for missions the guest has unlocked", () => {
    const p = newProfile("Gast");
    expect(coopCredit(p, MISSIONS[0].id, 2)).toEqual({ ok: true, difficulty: 0 });
    expect(coopCredit(p, MISSIONS[5].id, 0).ok).toBe(false);
  });

  it("checks a mission start from the host", () => {
    expect(cleanStart({ t: "start", m: "nope" })).toBeNull();
    const s = cleanStart({ t: "start", m: m.id, d: 9, seed: 5, party: 77, resume: null })!;
    expect(s).toMatchObject({ m: m.id, d: 3, seed: 5, party: 4, resume: null });
    expect(CONTENT_VERSION).toMatch(/^[0-9a-z]+$/);
  });
});
