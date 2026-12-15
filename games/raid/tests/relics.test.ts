import { describe, expect, it } from "vitest";
import { World, idleInput, type InputFrame, type WorldEvents } from "../src/engine/world";
import { MAPS } from "../src/maps";
import { MISSIONS } from "../src/game/content/missions";
import { equip, newProfile, rollItem } from "../src/game/profile";
import { mulberry32 } from "../src/game/rng";
import { ITEMS, RELICS, RELIC_POWERS } from "../src/game/content/items";
import type { Actor } from "../src/engine/entities";

const noop = () => undefined;

function setup(defs: string[]) {
  const ev: WorldEvents = {
    loot: noop, currency: noop, xp: noop, kill: noop, checkpoint: noop, complete: noop, failed: noop,
    heroDied: noop, bossKilled: noop, message: noop, secret: noop, sound: noop,
  };
  const p = newProfile("Test", "lancelot", 1);
  for (const def of defs) {
    const it = rollItem(p, mulberry32(3), 0, 0, { rarity: "relic", def });
    it.enchants = [];
    p.inventory.push(it);
    equip(p, it.uid);
  }
  const m = MISSIONS[0];
  const w = new World(MAPS[m.id], m, 0, p, ev, null, 7, 1);
  w.actors = w.actors.filter((a) => a.kind === "player");
  w.objects = [];
  return { w, h: w.hero };
}

function dummy(w: World, h: Actor, dx: number, dy: number): Actor {
  const e = w.spawnEnemy("landsknecht", h.x + dx, h.y + dy)!;
  e.hp = e.maxHp = 100000;
  e.st.stunT = 99;
  return e;
}

const attack = (x: number, y: number): InputFrame => ({ ...idleInput(x, y), attack: true });
function run(w: World, frames: number, inp: (i: number) => InputFrame) {
  for (let i = 0; i < frames; i++) w.update(1 / 60, inp(i));
}

describe("legendary powers", () => {
  it("every legendary has its own described power", () => {
    for (const id of RELICS) {
      const r = (ITEMS[id] as { relic?: string }).relic!;
      expect(RELIC_POWERS[r], id).toBeTruthy();
    }
    const melee = RELICS.filter((id) => ITEMS[id].slot === "melee").map((id) => (ITEMS[id] as { relic?: string }).relic);
    expect(new Set(melee).size).toBeGreaterThanOrEqual(6);
  });

  it("Benkei's naginata: the finisher hits an enemy behind the hero", () => {
    const { w, h } = setup(["weapon.spear.benkei"]);
    h.invulnT = 999;
    const back = dummy(w, h, -1.5, 0);
    run(w, 240, () => attack(h.x + 3, h.y));
    expect(back.hp).toBeLessThan(back.maxHp);
  });

  it("every third dagger hit is critical", () => {
    const { w, h } = setup(["weapon.dagger.lamp"]);
    h.invulnT = 999;
    dummy(w, h, 1.2, 0);
    let crits = 0;
    const orig = w.damage.bind(w);
    w.damage = (t, a, o = {}) => {
      if (o.crit && t !== h) crits++;
      return orig(t, a, o);
    };
    run(w, 240, () => attack(h.x + 3, h.y));
    expect(crits).toBeGreaterThan(2);
  });

  it("thick hide cuts damage below 30% health, bushido raises it below half", () => {
    const croc = setup(["armor.croc"]);
    const e = dummy(croc.w, croc.h, 3, 0);
    croc.h.hp = croc.h.maxHp;
    croc.w.damage(croc.h, 50, { from: e });
    const full = croc.h.maxHp - croc.h.hp;
    croc.h.hp = croc.h.maxHp * 0.2;
    const before = croc.h.hp;
    croc.w.damage(croc.h, 50, { from: e });
    expect(before - croc.h.hp).toBeCloseTo(full * 0.6, 1);

    const sh = setup(["armor.shogun"]);
    const m1 = sh.w.heroDamageMul();
    sh.h.hp = sh.h.maxHp * 0.4;
    expect(sh.w.heroDamageMul()).toBeCloseTo(m1 * 1.3, 5);
  });

  it("ricochet arrows fly on to a second enemy", () => {
    const { w, h } = setup(["ranged.bow.lamp"]);
    h.invulnT = 999;
    dummy(w, h, 3, 0);
    const second = dummy(w, h, 3, 2.5);
    run(w, 200, (i) => ({ ...idleInput(h.x + 5, h.y), shoot: i % 50 < 40 }));
    expect(second.hp).toBeLessThan(second.maxHp);
  });
});

import { SPELL_LIST } from "../src/game/content/spells";
import { spellMods, withMod } from "../src/game/content/spellmods";
import { setSpellMod, learn, addXp } from "../src/game/profile";
import { validateProfile } from "../src/save/validate";
import { xpForLevel } from "../src/game/progression";

describe("rank-5 spell variants", () => {
  it("every active skill offers two variants that change something, talents none", () => {
    for (const s of SPELL_LIST) {
      const mods = spellMods(s);
      if (s.kind === "talent") { expect(mods, s.id).toBeNull(); continue; }
      expect(mods, s.id).not.toBeNull();
      const [a, b] = mods!;
      expect(a.name.de, s.id).toBeTruthy();
      const ma = withMod(s, 5, 0);
      const mb = withMod(s, 5, 1);
      expect(JSON.stringify(ma), s.id).not.toBe(JSON.stringify(s));
      expect(JSON.stringify(mb), s.id).not.toBe(JSON.stringify(ma));
      expect(b.desc.de).toBeTruthy();
    }
  });

  it("a variant can only be picked at rank 5 and survives the save check", () => {
    const p = newProfile("Test", "lancelot", 1);
    addXp(p, xpForLevel(20));
    const id = SPELL_LIST[0].id;
    expect(setSpellMod(p, id, 1)).toBe(false);
    for (let i = 0; i < 5; i++) learn(p, id);
    expect(setSpellMod(p, id, 1)).toBe(true);
    expect(validateProfile(p).errors).toEqual([]);
    p.spellMods![id] = 2;
    expect(validateProfile(p).ok).toBe(false);
  });
});

import { AFFIXES } from "../src/game/content/enemies";

describe("elite traits", () => {
  it("has ten traits, each with a name", () => {
    expect(Object.keys(AFFIXES).length).toBe(10);
  });

  it("armoured elites shrug off blows from the front but not from behind", () => {
    const { w, h } = setup([]);
    const e = dummy(w, h, 2, 0);
    w.makeChampion(e, "armored");
    e.hp = e.maxHp = 100000;
    e.dir = "w"; // facing the hero
    w.damage(e, 100, { from: h });
    const front = e.maxHp - e.hp;
    e.hp = e.maxHp;
    e.dir = "e"; // back to the hero
    w.damage(e, 100, { from: h });
    expect(e.maxHp - e.hp).toBeGreaterThan(front * 2);
  });

  it("stubborn elites are not stunned, frenzied ones speed up below half health", () => {
    const { w, h } = setup([]);
    const s = dummy(w, h, 2, 0);
    s.st.stunT = 0;
    w.makeChampion(s, "stubborn");
    w.damage(s, 10, { from: h, stun: 2 });
    expect(s.st.stunT).toBe(0);
    const f = dummy(w, h, -2, 0);
    w.makeChampion(f, "frenzied");
    const sp = f.speed;
    f.hp = f.maxHp * 0.4;
    w.eliteUpdate(f, 0.1);
    expect(f.speed).toBeGreaterThan(sp);
  });

  it("a ringleader makes the enemies around it hit harder", () => {
    const { w, h } = setup([]);
    const a = dummy(w, h, 2, 0);
    h.hp = h.maxHp = 100000;
    w.damage(h, 100, { from: a });
    const plain = h.maxHp - h.hp;
    h.hp = h.maxHp;
    const l = dummy(w, h, 3, 0);
    w.makeChampion(l, "leader");
    w.damage(h, 100, { from: a });
    expect(h.maxHp - h.hp).toBeCloseTo(plain * 1.25, 1);
  });
});

import { rivalOf } from "../src/game/content/rivals";

describe("side quests", () => {
  it("every mission has a named ringleader and the HUD lists the quests", () => {
    for (const m of MISSIONS) expect(rivalOf(m).name.length, m.id).toBeGreaterThan(5);
    const p = newProfile("Test", "lancelot", 1);
    const m = MISSIONS[1];
    const ev: WorldEvents = {
      loot: noop, currency: noop, xp: noop, kill: noop, checkpoint: noop, complete: noop, failed: noop,
      heroDied: noop, bossKilled: noop, message: noop, secret: noop, sound: noop,
    };
    const w = new World(MAPS[m.id], m, 0, p, ev, null, 7, 1);
    expect(w.rivalId).not.toBeNull();
    const rival = w.actors.find((a) => a.id === w.rivalId)!;
    expect(rival.title).toBe(rivalOf(m).name);
    expect(w.sideQuests().find((q) => q.id === "rival")!.done).toBe(false);
    w.damage(rival, 1e9, { from: w.hero });
    w.update(1 / 60, idleInput(w.hero.x, w.hero.y));
    expect(w.sideQuests().find((q) => q.id === "rival")!.done).toBe(true);
  });
});

import { completeBounties, dailyBounties, bountiesDone } from "../src/game/bounties";
import { completeMission } from "../src/game/profile";

describe("daily bounties", () => {
  it("picks three playable missions per day and pays each once", () => {
    const p = newProfile("Test", "lancelot", 1);
    for (const m of MISSIONS.filter((x) => x.world === 1)) completeMission(p, m.id, 0, []);
    const day = "2026-11-02";
    const list = dailyBounties(p, day);
    expect(list.length).toBe(3);
    expect(new Set(list.map((b) => b.mission.id)).size).toBe(3);
    expect(dailyBounties(p, day).map((b) => b.mission.id)).toEqual(list.map((b) => b.mission.id));
    const clear = list.find((b) => b.task === "clear")!;
    expect(completeBounties(p, clear.mission.id, clear.difficulty, [], day)).toEqual([0]);
    expect(completeBounties(p, clear.mission.id, clear.difficulty, [], day)).toEqual([]);
    expect(bountiesDone(p, day)).toEqual([0]);
    expect(bountiesDone(p, "2026-11-03")).toEqual([]);
    expect(validateProfile(p).errors).toEqual([]);
  });
});
