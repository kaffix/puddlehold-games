import { describe, expect, it } from "vitest";
import { MAPS } from "../src/maps";
import { MISSION_BY_ID, MISSIONS, lootTierCap, storyRealm } from "../src/game/content/missions";
import { ITEMS } from "../src/game/content/items";
import { ENEMIES } from "../src/game/content/enemies";
import { FOLLOWERS, FOLLOWER_BY_ID, canHire } from "../src/game/follower";
import { newProfile } from "../src/game/profile";
import { seedOf } from "../src/game/rng";
import { validateProfile } from "../src/save/validate";
import { bytesToProfile, profileToBytes } from "../src/save/saveService";
import { BERUFUNGEN, COMPANIONS, NPCS, NPC_BY_ID, QUESTS, SHRINES } from "../src/story/act1";
import { AREA_RULES } from "../src/story/areas";
import { choicesAt, lintDialogue } from "../src/story/dialogue";
import { entryArea, pegelWires, postEffects, presentNpcs, rememberArea, sharedDecision, storyResume } from "../src/story/flow";
import { apply, check, currentGoal, flag, questLog, storyOf, tidyStory, validStory } from "../src/story/state";
import { ENEMY_CHARS, baseWalkable, bfs, parseMap } from "../src/engine/map";
import { HERO_LOOKS, NEW_HERO_LOOKS, World, idleInput, type WorldEvents } from "../src/engine/world";
import { goalSpot, heading } from "../src/story/where";

const STORY = Object.values(MAPS).filter((m) => m.story);

describe("story content", () => {
  it("has acts I and II with their dungeons, none of them in the mission list", () => {
    expect(STORY.map((m) => m.id).sort()).toEqual(["story.akt1", "story.akt2", "story.burg", "story.rattenkeller", "story.trollhoehle", "story.wolfsbau"]);
    for (const m of STORY) {
      expect(MISSION_BY_ID[m.id]).toBeDefined();
      expect(MISSIONS.some((x) => x.id === m.id)).toBe(false);
    }
  });

  for (const npc of NPCS) {
    it(`${npc.id}: conversation has no dead ends`, () => {
      expect(lintDialogue(npc)).toEqual([]);
    });
  }

  it("every calling hands out real items", () => {
    for (const b of BERUFUNGEN) for (const id of b.items) expect(ITEMS[id], `${b.id}: ${id}`).toBeDefined();
  });

  it("every companion is also a retainer", () => {
    for (const c of COMPANIONS) expect(FOLLOWER_BY_ID[c.id]?.story).toBe(true);
  });

  it("every quest stage stays below or at its done value", () => {
    for (const q of QUESTS) {
      expect(q.stages.length).toBeGreaterThan(0);
      for (const s of q.stages) expect(s.v).toBeLessThanOrEqual(q.done);
    }
  });
});

describe("story maps", () => {
  for (const def of STORY) {
    it(`${def.id}: gates match E cells and lead to areas that lead back`, () => {
      const es: { x: number; y: number }[] = [];
      def.rows.forEach((r, y) => [...r].forEach((c, x) => c === "E" && es.push({ x, y })));
      expect(def.gates?.map(({ x, y }) => ({ x, y }))).toEqual(es);
      for (const g of def.gates ?? []) {
        const there = MAPS[`story.${g.to}`];
        expect(there, g.to).toBeDefined();
        expect(there.gates?.some((b) => `story.${b.to}` === def.id), `${g.to} -> ${def.id}`).toBe(true);
      }
    });

    it(`${def.id}: people stand on reachable ground and exist`, () => {
      const m = parseMap(def);
      const ok = (x: number, y: number) => baseWalkable(m, x, y);
      // People and gates may stand behind a sluice the story opens (Pegel).
      const sluice = new Set(m.objects.filter((o) => o.ch === "S").map((o) => o.y * m.w + o.x));
      const d = bfs(m, m.start, (x, y) => ok(x, y) || sluice.has(y * m.w + x));
      for (const n of def.npcs ?? []) {
        expect(NPC_BY_ID[n.id], n.id).toBeDefined();
        // The tile itself is solid in the world; a neighbour must be reachable to talk.
        const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => ok(n.x + dx, n.y + dy) && d[(n.y + dy) * m.w + n.x + dx] >= 0);
        expect(near, n.id).toBe(true);
      }
      const all = d;
      for (const g of def.gates ?? []) expect(all[g.y * m.w + g.x] >= 0 || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => all[(g.y + dy) * m.w + g.x + dx] >= 0), `gate ${g.to}`).toBe(true);
    });
  }

  it("area rules only name known people, gates and areas", () => {
    for (const [area, r] of Object.entries(AREA_RULES)) {
      const def = MAPS[`story.${area}`];
      expect(def, area).toBeDefined();
      for (const id of Object.keys(r.npcs ?? {})) expect(def.npcs?.some((n) => n.id === id), id).toBe(true);
      for (const to of Object.keys(r.gates ?? {})) expect(def.gates?.some((g) => g.to === to), to).toBe(true);
    }
  });
});

describe("end of act I", () => {
  it("the castle opens with the first stamp; the Black Knight ends the act at Karl", () => {
    const p = newProfile("Test", "lancelot", 11);
    const gate = AREA_RULES.akt1.gates!.burg.if;
    expect(check(gate, p)).toBe(false);
    apply([{ berufung: "bader" }, { set: "q.main", v: 4 }], p, 1);
    expect(check(gate, p)).toBe(true);
    expect(flag(storyOf(p), "q.ritter")).toBe(1);
    apply(AREA_RULES.burg.boss!, p, 1);
    expect(flag(storyOf(p), "q.ritter")).toBe(2);
    const karl = NPC_BY_ID.karl.dialogue;
    const node = karl.starts.find((x) => !x.if || check(x.if, p))!.node;
    expect(node).toBe("knight_down");
    const items = p.inventory.length;
    apply(karl.nodes[node].effects!, p, 1);
    expect(flag(storyOf(p), "q.ritter")).toBe(3);
    expect(storyOf(p).stamps).toContain("mumpitz");
    expect(p.inventory.length).toBe(items + 1);
  });

  it("side quests move on with the den, the castle and the freed camps", () => {
    const p = newProfile("Test", "lancelot", 12);
    apply([{ set: "q.felle", v: 1 }, { set: "q.harnisch", v: 1 }, { set: "q.jost", v: 1 }, { set: "q.glocke", v: 1 }], p, 1);
    apply(AREA_RULES.wolfsbau.boss!, p, 1);
    apply(AREA_RULES.akt1.posts![1], p, 1);
    apply(AREA_RULES.akt1.posts![2], p, 1);
    apply(AREA_RULES.burg.boss!, p, 1);
    for (const q of ["felle", "harnisch", "jost", "glocke"]) expect(flag(storyOf(p), `q.${q}`), q).toBe(2);
    expect(flag(storyOf(p), "wolves")).toBe(1);
  });

  it("offers the bell and the pelt only once the ford is open (both lie beyond it)", () => {
    const p = newProfile("Test", "lancelot", 13);
    const offers = (npc: string, next: string) => choicesAt(NPC_BY_ID[npc].dialogue.nodes.hi, p).some((c) => c.choice.next === next);
    expect(offers("kaspar", "bell")).toBe(false);
    expect(offers("hoeker", "pelt")).toBe(false);
    apply([{ set: "water", v: 2 }], p, 1);
    expect(offers("kaspar", "bell")).toBe(true);
    expect(offers("hoeker", "pelt")).toBe(true);
  });

  it("every reward item exists", () => {
    for (const n of NPCS) for (const node of Object.values(n.dialogue.nodes)) {
      const fx = [...(node.effects ?? []), ...(node.choices ?? []).flatMap((c) => c.effects ?? [])];
      for (const e of fx) if ("item" in e) expect(ITEMS[e.item], `${n.id}: ${e.item}`).toBeDefined();
    }
  });

  for (const [id, boss] of [["story.wolfsbau", "boss_leitwolf"], ["story.burg", "boss_schwarzritter"], ["story.trollhoehle", "boss_hoehlentroll"]]) {
    it(`${id}: a puzzle gate keeps ${boss} shut until it is solved`, () => {
      const def = MAPS[id];
      expect(def.boss).toBe(boss);
      const m = parseMap(def);
      const b = def.rows.findIndex((r) => r.includes("B"));
      const bx = def.rows[b].indexOf("B");
      const shut = new Set(m.objects.filter((o) => o.ch === "D").map((o) => o.y * m.w + o.x));
      expect(shut.size).toBeGreaterThan(0);
      const closed = bfs(m, m.start, (x, y) => baseWalkable(m, x, y) && !shut.has(y * m.w + x));
      expect(closed[b * m.w + bx]).toBeLessThan(0);
      const open = bfs(m, m.start, (x, y) => baseWalkable(m, x, y) || shut.has(y * m.w + x));
      expect(open[b * m.w + bx]).toBeGreaterThanOrEqual(0);
    });
  }
});

describe("act II", () => {
  it("opens after the Black Knight and ends with the troll at the abbot", () => {
    const p = newProfile("Test", "lancelot", 21);
    apply([{ berufung: "bader" }, { set: "q.main", v: 4 }], p, 1);
    expect(check(AREA_RULES.akt1.gates!.akt2.if, p)).toBe(false);
    apply([{ set: "q.ritter", v: 3 }], p, 1);
    expect(check(AREA_RULES.akt1.gates!.akt2.if, p)).toBe(true);
    expect(flag(storyOf(p), "q.kloster")).toBe(1);
    expect(check(AREA_RULES.akt2.gates!.trollhoehle.if, p)).toBe(false);
    const abt = NPC_BY_ID.abt.dialogue;
    const start = () => abt.starts.find((x) => !x.if || check(x.if, p))!.node;
    expect(start()).toBe("hello");
    apply(abt.nodes.hello2.effects!, p, 1);
    expect(check(AREA_RULES.akt2.gates!.trollhoehle.if, p)).toBe(true);
    apply(AREA_RULES.trollhoehle.boss!, p, 1);
    expect(flag(storyOf(p), "q.kloster")).toBe(3);
    expect(start()).toBe("reward");
    apply(abt.nodes.reward.effects!, p, 1);
    expect(flag(storyOf(p), "q.kloster")).toBe(4);
    expect(storyOf(p).stamps).toContain("steinmetz");
  });

  it("side quests move on with the freed camps and the troll", () => {
    const p = newProfile("Test", "lancelot", 22);
    apply([{ set: "q.hopfen", v: 1 }, { set: "q.reben", v: 1 }, { set: "q.zahn", v: 1 }], p, 1);
    apply(AREA_RULES.akt2.posts![0], p, 1);
    apply(AREA_RULES.akt2.posts![1], p, 1);
    apply(AREA_RULES.trollhoehle.boss!, p, 1);
    for (const q of ["hopfen", "reben", "zahn"]) expect(flag(storyOf(p), `q.${q}`), q).toBe(2);
  });

  it("points across areas: from the village to the abbot, from the troll cave home", () => {
    const toAbt = goalSpot(MAPS["story.akt1"], "akt1", { npc: "abt" });
    const pass = MAPS["story.akt1"].gates!.find((g) => g.to === "akt2")!;
    expect(toAbt).toEqual({ x: pass.x + 0.5, y: pass.y + 0.5, via: "akt2" });
    const home = goalSpot(MAPS["story.trollhoehle"], "trollhoehle", { npc: "karl" });
    expect(home !== "here" && home?.via).toBe("akt2");
    const cave = goalSpot(MAPS["story.akt1"], "akt1", { area: "trollhoehle" });
    expect(cave !== "here" && cave?.via).toBe("akt2");
    const post = goalSpot(MAPS["story.akt2"], "akt2", { post: 1, area: "akt2" });
    expect(post !== "here" && post && !post.via).toBe(true);
  });

  it("the quarry fence keeps the troll cave shut until the plates carry blocks", () => {
    const def = MAPS["story.akt2"];
    const m = parseMap(def);
    const g = def.gates!.find((x) => x.to === "trollhoehle")!;
    const shut = new Set(m.objects.filter((o) => o.ch === "D").map((o) => o.y * m.w + o.x));
    const closed = bfs(m, m.start, (x, y) => baseWalkable(m, x, y) && !shut.has(y * m.w + x));
    const near = (d: ArrayLike<number>) => [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => d[(g.y + dy) * m.w + g.x + dx] >= 0);
    expect(near(closed)).toBe(false);
    const open = bfs(m, m.start, (x, y) => baseWalkable(m, x, y) || shut.has(y * m.w + x));
    expect(near(open)).toBe(true);
  });
});

describe("area memory", () => {
  const noop = () => undefined;
  const ev = new Proxy({}, { get: () => noop }) as unknown as WorldEvents;
  const enter = (area: string, p: ReturnType<typeof newProfile>, fresh = false) => {
    const def = MAPS[`story.${area}`];
    const resume = fresh ? null : storyResume(p, area, def.id, 100, 10);
    return new World(def, MISSION_BY_ID[def.id], 0, p, ev, resume, 5, 1, { npcs: [] });
  };
  const gates = (w: World, i: number) => w.map.def.wires![i].targets.map((k) => w.objByKey.get(k)!);
  const open = (w: World, i: number) => gates(w, i).every((o) => o.state === 1 && !w.solid[o.y * w.map.w + o.x]);

  for (const area of ["wolfsbau", "trollhoehle"]) {
    it(`${area}: a pulled lever keeps its gate open after the party leaves`, () => {
      const p = newProfile("Test", "lancelot", 31);
      const w = enter(area, p, true);
      const lever = w.objects.find((o) => o.ch === "L")!;
      (w as unknown as { pullLever: (o: unknown) => void }).pullLever(lever);
      expect(open(w, 0)).toBe(true);
      rememberArea(p, area, w);
      const again = enter(area, p);
      expect(again.objByKey.get(lever.key)!.state).toBe(1);
      expect(open(again, 0)).toBe(true);
    });
  }

  it("older saves that kept only the lever get their gate back", () => {
    const p = newProfile("Test", "lancelot", 32);
    storyOf(p).areas = { wolfsbau: { solved: ["lever:L0"], looted: [], defeated: [] } };
    expect(open(enter("wolfsbau", p), 0)).toBe(true);
  });

  for (const area of ["akt2", "burg"]) {
    it(`${area}: pressure plates stay solved after the party leaves`, () => {
      const p = newProfile("Test", "lancelot", 33);
      const w = enter(area, p, true);
      const i = w.map.def.wires!.findIndex((x) => x.mode === "all");
      expect(open(w, i)).toBe(false);
      w.fireWire(i, true);
      rememberArea(p, area, w);
      expect(open(enter(area, p), i)).toBe(true);
    });
  }

  it("the water level still follows the story, not the area's memory", () => {
    const p = newProfile("Test", "lancelot", 34);
    storyOf(p).areas = { akt1: { solved: ["wire:0"], looted: [], defeated: [] } };
    expect(storyResume(p, "akt1", "story.akt1", 100, 0).solved).not.toContain("wire:0");
    apply([{ pegel: "akt1", v: 1 }], p, 1);
    expect(storyResume(p, "akt1", "story.akt1", 100, 0).solved.filter((k) => k === "wire:0")).toHaveLength(1);
  });
});

describe("story rules", () => {
  it("walks the main quest from Karl to the stamp", () => {
    const p = newProfile("Test", "lancelot", 1);
    expect(currentGoal(p)?.de).toMatch(/Puddlehold/); // on the road to the village
    apply([{ berufung: "landsknecht" }, { set: "q.main", v: 1 }], p, 1);
    expect(storyOf(p).berufung).toBe("landsknecht");
    expect(p.inventory.length).toBeGreaterThanOrEqual(2);
    const items = p.inventory.length;
    apply([{ berufung: "wilderer" }], p, 1); // only once
    expect(storyOf(p).berufung).toBe("landsknecht");
    expect(p.inventory.length).toBe(items);

    apply([{ set: "q.main", v: 2 }], p, 1);
    expect(check(AREA_RULES.akt1.gates!.rattenkeller.if, p)).toBe(true);
    apply([{ set: "water", v: 2 }, { pegel: "akt1", v: 1 }], p, 1);
    expect(flag(storyOf(p), "q.main")).toBe(2);
    apply(AREA_RULES.rattenkeller.boss, p, 1);
    expect(flag(storyOf(p), "q.main")).toBe(3); // water and rats move it on by themselves
    expect(pegelWires(p, "akt1")).toEqual([0]);
    expect(currentGoal(p)).not.toBeNull();
  });

  it("Karl's guild choice starts the main quest at once", () => {
    const karl = NPC_BY_ID.karl.dialogue;
    const start = (p: ReturnType<typeof newProfile>) => karl.starts.find((x) => !x.if || check(x.if, p))!.node;
    for (const c of karl.nodes.hello2.choices!) {
      const p = newProfile("Test", "lancelot", 35);
      apply(c.effects!, p, 1); // closing the talk right after the choice keeps both
      expect(storyOf(p).berufung).toBeTruthy();
      expect(flag(storyOf(p), "q.main")).toBe(1);
    }
    // Older builds lost the errand when the talk was closed there: Karl hands it out again.
    const stuck = newProfile("Test", "lancelot", 36);
    apply([{ berufung: "bader" }], stuck, 1);
    expect(start(stuck)).toBe("task");
    apply(karl.nodes.task.effects!, stuck, 1);
    expect(flag(storyOf(stuck), "q.main")).toBe(1);
    expect(start(stuck)).toBe("again");
  });

  it("Hildegard leaves the forest once she joins and likes shared water", () => {
    const p = newProfile("Test", "lancelot", 2);
    const ids = ["hildegard"];
    expect(presentNpcs(p, "akt1", ids).map((n) => n.id)).toEqual(["hildegard"]);
    const r = apply([{ recruit: "hildegard" }, { set: "q.hildegard", v: 1 }], p, 1);
    expect(r.recruited).toBe(true);
    expect(p.follower?.id).toBe("hildegard");
    expect(presentNpcs(p, "akt1", ids)).toEqual([]);
    const before = storyOf(p).companion!.loyalty;
    apply([{ set: "water", v: 3 }], p, 1);
    expect(storyOf(p).companion!.loyalty).toBeGreaterThan(before);
    apply([{ set: "wolves" }], p, 1);
    expect(flag(storyOf(p), "q.hildegard")).toBe(2);
  });

  it("clamps reputation and lists quests open first", () => {
    const p = newProfile("Test", "lancelot", 3);
    apply([{ rep: "krone", v: -500 }, { set: "q.main", v: 4 }, { set: "q.hildegard", v: 1 }], p, 1);
    expect(storyOf(p).rep.krone).toBe(-100);
    // main done opens the Black Knight; hildegard is open too.
    expect(questLog(p).map((q) => q.done)).toEqual([false, false, true, true]);
  });

  it("saves and loads a story profile", () => {
    const p = newProfile("Test", "lancelot", 4);
    apply([{ berufung: "bader" }, { recruit: "hildegard" }, { stamp: "mueller" }, { set: "q.main", v: 1 }], p, 1);
    const back = validateProfile(JSON.parse(JSON.stringify(p)));
    expect(back.ok).toBe(true);
  });

  it("refuses broken story state", () => {
    expect(validStory(undefined)).toBe(true);
    const p = newProfile("Test", "lancelot", 5);
    const s = JSON.parse(JSON.stringify(storyOf(p)));
    expect(validStory(s)).toBe(true);
    expect(validStory({ ...s, flags: { "Bad Key": 1 } })).toBe(false);
    expect(validStory({ ...s, rep: { ...s.rep, kirche: 1000 } })).toBe(false);
    expect(validStory({ ...s, stamps: ["nope"] })).toBe(false);
    expect(validStory({ ...s, companion: { id: "nobody", loyalty: 1, tactic: "wild" } })).toBe(false);
  });
});

describe("story areas in co-op", () => {
  const def = MAPS["story.akt1"];
  const m = MISSION_BY_ID[def.id];
  function world(log: unknown[]) {
    const noop = () => undefined;
    const ev: WorldEvents = {
      loot: noop, currency: noop, xp: noop, kill: noop, checkpoint: noop, complete: noop, failed: noop,
      heroDied: noop, bossKilled: noop, secret: noop, sound: noop,
      message: (t) => log.push(["msg", t]),
      talk: (id, pid) => log.push(["talk", id, pid]),
      gate: (to) => log.push(["gate", to]),
    };
    const npcs = (def.npcs ?? []).map((n) => ({ id: n.id, sprite: NPC_BY_ID[n.id].sprite, name: "x" }));
    return new World(def, m, 0, newProfile("Host"), ev, null, 5, 2, { npcs });
  }

  it("opens a gate only with the whole party on it", () => {
    const log: unknown[] = [];
    const w = world(log);
    const g = w.addPlayer("p1", newProfile("Gast", "jeanne"));
    const gate = def.gates![0];
    w.local.actor.x = gate.x + 0.5;
    w.local.actor.y = gate.y + 0.5;
    for (let i = 0; i < 10; i++) w.update(1 / 60, idleInput(w.local.actor.x, w.local.actor.y));
    expect(log.some((e) => (e as string[])[0] === "gate")).toBe(false);
    g.actor.x = gate.x + 0.5;
    g.actor.y = gate.y + 1;
    for (let i = 0; i < 10; i++) w.update(1 / 60, idleInput(w.local.actor.x, w.local.actor.y));
    expect(log).toContainEqual(["gate", gate.to]);
  });

  it("has every shrine on its map and carries the party there", () => {
    for (const sh of SHRINES) expect(MAPS[`story.${sh.area}`].npcs?.some((n) => n.id === sh.id), sh.id).toBe(true);
    const w = world([]);
    const g = w.addPlayer("p1", newProfile("Gast", "jeanne"));
    const to = w.story.shrine("kreuz_raub")!;
    expect(w.story.travel("kreuz_raub")).toBe(true);
    for (const a of [w.local.actor, g.actor]) expect(Math.hypot(a.x - to.x, a.y - to.y)).toBeLessThan(4);
    // Alone: only the named hero moves.
    w.story.travel("kreuz_dorf", new Set([w.local.pid]));
    const home = w.story.shrine("kreuz_dorf")!;
    expect(Math.hypot(w.local.actor.x - home.x, w.local.actor.y - home.y)).toBeLessThan(4);
    expect(Math.hypot(g.actor.x - to.x, g.actor.y - to.y)).toBeLessThan(4);
  });

  it("sends one hero home to the village and back to a companion", () => {
    const w = world([]);
    const g = w.addPlayer("p1", newProfile("Gast", "jeanne"));
    w.story.travel("kreuz_raub");
    expect(w.story.inVillage(g)).toBe(false);
    expect(w.story.friendAway("p1")).toBe(null);
    expect(w.story.goHome("p1")).toBe(true);
    expect(w.story.inVillage(g)).toBe(true);
    expect(w.story.inVillage(w.local)).toBe(false);
    expect(w.story.friendAway("p1")).toBe(w.local);
    expect(w.story.joinFriend("p1")).toBe(true);
    expect(Math.hypot(g.actor.x - w.local.actor.x, g.actor.y - w.local.actor.y)).toBeLessThan(3);
  });

  it("knows the wolves' den cave under the mouse and walks into it on a click", () => {
    const w = world([]);
    const i = MAPS["story.akt1"].landmarks!.findIndex((k) => k.split("@")[0] === "cave");
    const o = w.objects.find((x) => x.ch === "&" && x.key === `&${i}`) ?? w.objects.filter((x) => x.ch === "&")[i];
    expect(o).toBeTruthy();
    const cave = w.story.caveAt(o!.x + 0.5, o!.y + 0.5);
    const gate = MAPS["story.akt1"].gates!.find((g) => g.to === "wolfsbau")!;
    expect(cave?.gate).toEqual({ x: expect.closeTo(gate.x + 0.5, 0), y: expect.closeTo(gate.y + 0.5, 0) });
    expect(w.story.caveAt(o!.x + 20, o!.y + 20)).toBe(null);
  });

  it("walks to a person who is clicked and talks", () => {
    const log: unknown[] = [];
    const w = world(log);
    const karl = w.story.npcs.find((n) => n.npc === "karl")!;
    w.local.actor.x = karl.x + 4;
    w.local.actor.y = karl.y;
    expect(w.story.npcAt(karl.x, karl.y - 0.3)?.id).toBe("karl");
    const aim = { ...idleInput(karl.x, karl.y), aimX: karl.x, aimY: karl.y - 0.3 };
    w.update(1 / 60, { ...aim, click: true });
    for (let i = 0; i < 300 && !log.length; i++) w.update(1 / 60, aim);
    expect(log).toContainEqual(["talk", "karl", w.local.pid]);
  });

  it("opens the merchant, smith and chest from a talk", () => {
    const p = newProfile("Test", "lancelot", 7);
    expect(apply([{ open: "shop" }], p, 1).open).toBe("shop");
    for (const id of ["hoeker", "schmied"]) expect(MAPS["story.akt1"].npcs?.some((n) => n.id === id), id).toBe(true);
  });

  it("tells who is talking", () => {
    const log: unknown[] = [];
    const w = world(log);
    const g = w.addPlayer("p1", newProfile("Gast", "jeanne"));
    const karl = w.story.npcs.find((n) => n.npc === "karl")!;
    g.actor.x = karl.x + 1;
    g.actor.y = karl.y;
    w.withSlot(g, () => w.story.talk());
    expect(log).toContainEqual(["talk", "karl", "p1"]);
    w.story.leave(new Set(["karl"]));
    expect(w.story.npcs.some((n) => n.npc === "karl")).toBe(false);
  });
});

describe("where the story goes on", () => {
  const known = (a: string) => !!MISSION_BY_ID[`story.${a}`];
  it("starts in the village and goes on where the hero left off", () => {
    const p = newProfile("Test", "lancelot", 6);
    expect(entryArea(p, known)).toBe("akt1");
    storyOf(p).area = "rattenkeller";
    expect(entryArea(p, known)).toBe("rattenkeller");
    storyOf(p).area = "wilderwald"; // an area of an older build
    expect(entryArea(p, known)).toBe("akt1");
  });

  it("starts the hero inside the village", () => {
    const def = MAPS["story.akt1"];
    const v = def.regions!.find((r) => r.name.de === "Puddlehold")!;
    const m = parseMap(def);
    expect(m.start.x >= v.x0 && m.start.x < v.x1 && m.start.y >= v.y0 && m.start.y < v.y1).toBe(true);
    expect(def.rows.length * def.rows[0].length).toBeGreaterThan(40000);
  });
});

describe("quest tracker", () => {
  it("finds every quest goal from every area of act I", () => {
    for (const q of QUESTS) for (const st of q.stages) for (const g of st.goals ?? []) {
      for (const def of STORY) expect(goalSpot(def, def.id.slice(6), g.at), `${q.id}/${st.v} ${def.id}`).not.toBe(null);
    }
    expect(goalSpot(MAPS["story.rattenkeller"], "rattenkeller", { area: "rattenkeller" })).toBe("here");
  });

  it("names directions as on the map and points the arrow as on screen", () => {
    // Map north is up on the Tab map and in the quest texts; on the isometric screen it lies up and to the right.
    expect(heading({ x: 0, y: 0 }, { x: 0, y: -10 })).toMatchObject({ arrow: "↗", dir: { de: "Norden" } });
    expect(heading({ x: 0, y: 0 }, { x: -10, y: 0 })).toMatchObject({ arrow: "↖", dir: { de: "Westen" } });
    expect(heading({ x: 0, y: 0 }, { x: -10, y: -10 })).toMatchObject({ arrow: "↑", dir: { de: "Nordwesten" } });
    expect(heading({ x: 0, y: 0 }, { x: 10, y: 10 })).toMatchObject({ arrow: "↓", dir: { de: "Südosten" } });
    expect(heading({ x: 0, y: 0 }, { x: 3, y: 4 }).steps).toBe(5);
  });

  it("ticks steps off and shows follow-up steps only once due", () => {
    const p = newProfile("Test", "lancelot", 7);
    apply([{ set: "q.main", v: 2 }], p, 1);
    const ids = () => questLog(p).find((q) => q.id === "main")!.goals.map((g) => `${"npc" in g.at ? g.at.npc : "x"}:${g.ok}`);
    expect(ids()).toEqual(["zinsgrimm:false", "x:false"]);
    apply([{ set: "vogt", v: 2 }], p, 1);
    expect(ids()).toEqual(["zinsgrimm:true", "krautkopf:false", "x:false"]);
  });
});

describe("open land and co-op", () => {
  const noop = () => undefined;
  const def = MAPS["story.akt1"];
  function world(log: unknown[] = [], resume: ReturnType<typeof storyResume> | null = null, p = newProfile("Host")) {
    const ev = new Proxy({}, { get: (_, k) => (k === "message" ? (t: string) => log.push(["msg", t]) : noop) }) as unknown as WorldEvents;
    return new World(def, MISSION_BY_ID[def.id], 0, p, ev, resume, seedOf(def.id), 2, { npcs: [] });
  }
  const run = (w: World, s: number) => {
    for (let i = 0; i < s * 60; i++) w.update(1 / 60, idleInput(w.local.actor.x, w.local.actor.y));
  };

  it("lands travellers in peace: no foe within 14 tiles of a catapult, outside the camps", () => {
    for (const d of STORY) {
      const m = parseMap(d);
      for (const k of (d.npcs ?? []).filter((n) => n.id.startsWith("kreuz_"))) {
        const near = m.objects.filter((o) => ENEMY_CHARS[o.ch] && o.ch !== "k" && o.ch !== "R" && Math.hypot(o.x - k.x, o.y - k.y) <= 14
          && !(d.posts ?? []).some((c) => Math.hypot(o.x - c.x, o.y - c.y) <= c.r));
        expect(near, k.id).toEqual([]);
      }
    }
  });

  it("a freed camp stays empty when the party comes back", () => {
    const p = newProfile("Test", "lancelot", 34);
    const [, tithe, robbers] = def.posts!;
    const foes = (w: World, c: { x: number; y: number; r: number }) =>
      w.actors.filter((a) => a.kind === "enemy" && Math.hypot(a.x - c.x - 0.5, a.y - c.y - 0.5) <= c.r).length;
    expect(foes(world(), tithe)).toBeGreaterThan(0);
    storyOf(p).areas = { akt1: { solved: ["post1"], looted: [], defeated: [] } };
    const w = world([], storyResume(p, "akt1", def.id, 100, 10), p);
    expect(foes(w, tithe)).toBe(0);
    expect(foes(w, robbers)).toBeGreaterThan(0);
  });

  it("looks the same on every visit: trees, rocks and chance events keep their place", () => {
    const p = newProfile("Test", "lancelot", 35);
    const look = (w: World) => w.objects.map((o) => `${o.key}@${o.x},${o.y}:${o.variant}`).join(" ");
    const first = world([], null, p);
    rememberArea(p, "akt1", first);
    expect(look(world([], storyResume(p, "akt1", def.id, 100, 10), p))).toBe(look(first));
  });

  it("takes the banner touched last as the place to get up, in any order", () => {
    const log: unknown[] = [];
    const w = world(log);
    const banner = (n: number) => w.objects.find((o) => o.ch === String(n))!;
    const touch = (n: number) => {
      const o = banner(n);
      w.local.actor.x = o.x + 0.5;
      w.local.actor.y = o.y + 1.2;
      w.update(1 / 60, idleInput(w.local.actor.x, w.local.actor.y));
    };
    touch(4);
    expect(w.checkpoint).toBe(4);
    touch(2);
    expect(w.checkpoint).toBe(2);
    expect([banner(2).state, banner(4).state, banner(1).state]).toEqual([1, 1, 0]);
    touch(4);
    expect(w.checkpoint).toBe(4);
    expect(log).toContainEqual(["msg", "Banner: Hier stehst du wieder auf"]);
  });

  it("does not pull a hero out of the village, nor after a host who went home alone", () => {
    const w = world();
    const g = w.addPlayer("p1", newProfile("Gast", "jeanne"));
    const safe = () => [w.local.actor, g.actor].forEach((a) => (a.invulnT = 999));
    w.story.travel("kreuz_wolf");
    expect(w.story.goHome("p1")).toBe(true);
    safe();
    run(w, 7);
    expect(w.story.inVillage(g)).toBe(true);
    expect(w.story.joinFriend("p1")).toBe(true);
    expect(w.story.goHome(w.local.pid)).toBe(true);
    safe();
    run(w, 7);
    expect(w.story.inVillage(g)).toBe(false);
  });

  it("gives a guest who was there the freed camp and the host's water decision, once", () => {
    const p = newProfile("Gast", "jeanne", 36);
    expect(postEffects(p, "akt1", 1)).toEqual([{ set: "zehnt" }]);
    apply([{ set: "zehnt" }], p, 1);
    expect(postEffects(p, "akt1", 1)).toBe(null);
    const plea = NPC_BY_ID.krautkopf.dialogue.nodes.plea;
    const i = plea.choices!.findIndex((c) => c.effects?.some((e) => "set" in e && e.set === "water" && e.v === 3));
    const e = sharedDecision(p, "krautkopf", "plea", i)!;
    expect(e.some((x) => "xp" in x)).toBe(false);
    apply(e, p, 1);
    expect([flag(storyOf(p), "water"), flag(storyOf(p), "pegel.akt1")]).toEqual([3, 1]);
    // A hero who decided it already keeps that; answers that do not exist change nothing.
    expect(sharedDecision(p, "krautkopf", "plea", 0)).toBe(null);
    expect(sharedDecision(newProfile("X"), "krautkopf", "plea", 99)).toBe(null);
    expect(sharedDecision(newProfile("X"), "__proto__", "constructor", 0)).toBe(null);
    expect(sharedDecision(newProfile("X"), "krautkopf", "hello", 0)).toBe(null);
  });

  it("gives every story boss a relic of its own", () => {
    const relics = STORY.map((d) => d.boss).filter((b): b is string => !!b).map((b) => ENEMIES[b]?.boss?.relic);
    expect(relics.length).toBe(4);
    for (const r of relics) expect(ITEMS[r!], r).toBeDefined();
    expect(new Set(relics).size).toBe(relics.length);
  });

  it("keeps the cellar's barrels, hay and braziers out of other props' way on screen", () => {
    const props = parseMap(MAPS["story.rattenkeller"]).objects.filter((o) => /^[CcbhfxuvnLE&1-9]$/.test(o.ch));
    const close = props.flatMap((a, i) => props.slice(i + 1)
      .filter((b) => "bxh".includes(a.ch) || "bxh".includes(b.ch))
      .filter((b) => Math.abs(a.x - a.y - (b.x - b.y)) <= 1 && Math.abs(a.x + a.y - (b.x + b.y)) <= 4)
      .map((b) => `${a.ch}@${a.x},${a.y} ${b.ch}@${b.x},${b.y}`));
    expect(close).toEqual([]);
  });

  it("offers new heroes no look of a story person, but keeps old heroes' looks valid", () => {
    expect(NEW_HERO_LOOKS).not.toContain("karl");
    expect(NEW_HERO_LOOKS).not.toContain("hildegard");
    expect(HERO_LOOKS).toEqual(expect.arrayContaining(["karl", "hildegard", ...NEW_HERO_LOOKS]));
  });
});

describe("story progress", () => {
  it("opens retainers and the loot limit by the realm the story has reached", () => {
    const p = newProfile("Kunz", "jeanne", 20);
    expect(storyRealm(p.story)).toBe(0);
    storyOf(p);
    expect(storyRealm(p.story)).toBe(1);
    for (const f of FOLLOWERS.filter((x) => !x.story)) expect(canHire(p, f), f.id).toBe(f.world === 1);
    expect(lootTierCap(p.missions, p.story)).toBe(19);
    for (const junk of [null, "x", { area: 5, areas: 7 }, { areas: { __proto__: {} } }]) expect(lootTierCap({}, junk)).toBe(19);
  });
});

describe("story saves", () => {
  it("still load when a calling, companion or stamp was renamed or taken out", async () => {
    const p = newProfile("Kunz", "jeanne", 40);
    const s = storyOf(p);
    s.berufung = "gibtsnicht";
    s.companion = { id: "niemand", loyalty: 10, tactic: "careful" };
    s.stamps = ["mueller", "gibtsnicht"];
    expect(validStory(structuredClone(s))).toBe(false);
    const { profile } = await bytesToProfile(await profileToBytes(p));
    expect(profile.story?.berufung).toBeUndefined();
    expect(profile.story?.companion).toBeUndefined();
    expect(profile.story?.stamps).toEqual(["mueller"]);
    const raw = { ...structuredClone(s), stamps: "kaputt" };
    tidyStory(raw);
    expect(validStory(raw)).toBe(false);
  });
});
