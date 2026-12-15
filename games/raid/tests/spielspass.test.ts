import { describe, expect, it } from "vitest";
import { World, idleInput, type WorldEvents } from "../src/engine/world";
import { MAPS } from "../src/maps";
import { MISSIONS } from "../src/game/content/missions";
import { newProfile } from "../src/game/profile";
import { CHRONICLE_ENEMIES, TITLES, chronicleBonus, chronicleTier, crestCode, newTitles, parseCrest, recordKill, shownTitles } from "../src/game/chronicle";
import { ENEMY_CHARS, parseMap } from "../src/engine/map";
import { AREA_RULES } from "../src/story/areas";
import { STAMPS } from "../src/story/act1";
import { apply, storyOf } from "../src/story/state";
import { ENEMY_LORE } from "../src/game/content/lore";
import { FESTIVALS, activeFestivals, easter, takeKeepsake } from "../src/game/festivals";
import { passTrial, weekKey, weeklyTrial } from "../src/game/weekly";
import { FOLLOWERS, followerStats } from "../src/game/follower";
import { ITEMS } from "../src/game/content/items";
import { coins, setCoinWorld } from "../src/i18n";

const noop = () => undefined;
const events = (): WorldEvents => ({
  loot: noop, currency: noop, xp: noop, kill: noop, checkpoint: noop, complete: noop, failed: noop,
  heroDied: noop, bossKilled: noop, message: noop, secret: noop, sound: noop,
});

describe("chronicle of foes", () => {
  it("has lore for every foe in the book", () => {
    for (const id of CHRONICLE_ENEMIES) expect(ENEMY_LORE[id], id).toBeTruthy();
  });
  it("turns pages at 25/100/500 and adds damage", () => {
    const p = newProfile("T", "lancelot", 1);
    for (let i = 0; i < 24; i++) recordKill(p, "peasant");
    expect(chronicleTier(p, "peasant")).toBe(0);
    expect(recordKill(p, "peasant")).toBe(1);
    expect(chronicleBonus(p, "peasant")).toBeCloseTo(0.02);
    for (let i = 0; i < 75; i++) recordKill(p, "peasant");
    expect(chronicleTier(p, "peasant")).toBe(2);
  });
  it("names titles once and round-trips the crest", () => {
    const p = newProfile("T", "lancelot", 1);
    for (let i = 0; i < 250; i++) recordKill(p, "rat");
    expect(newTitles(p).map((x) => x.id)).toContain("ratcatcher");
    expect(newTitles(p)).toHaveLength(0);
    expect(new Set(TITLES.map((x) => x.id)).size).toBe(TITLES.length);
    expect(parseCrest(crestCode({ field: 2, charge: "camel" }))).toEqual({ field: 2, charge: "camel" });
    expect(parseCrest("9.dragon")).toBeNull();
  });
});

describe("titles in the story", () => {
  it("can all be earned with what the story has built", () => {
    const story = Object.values(MAPS).filter((m) => m.story);
    const objects = story.flatMap((d) => parseMap(d).objects);
    const kinds = new Set<string>();
    for (const d of story) {
      for (const o of parseMap(d).objects) {
        const id = d.enemies?.[o.ch] ?? ENEMY_CHARS[o.ch];
        if (id) kinds.add(id);
      }
      if (d.boss) kinds.add(d.boss);
    }
    const p = newProfile("T", "lancelot", 30);
    storyOf(p).stamps = Object.keys(STAMPS);
    for (const r of Object.values(AREA_RULES)) apply([...(r.boss ?? []), ...Object.values(r.posts ?? {}).flat()], p, 1);
    // Counted deeds at what the built areas hold (chests and secret passages once each).
    p.stats.chests = objects.filter((o) => o.ch === "C").length;
    p.stats.secrets = objects.filter((o) => o.ch === "$").length;
    for (const id of kinds) for (let i = 0; i < 100; i++) recordKill(p, id);
    for (let i = 0; i < 250; i++) recordKill(p, "rat");
    p.stats.kills = 1000;
    p.routs = 50;
    p.follower = { id: FOLLOWERS[0].id };
    p.feasts = ["martini-2026", "advent-2026", "fastnacht-2027", "johannis-2027", "martini-2027"];
    expect(shownTitles(p).filter((x) => !x.earned(p)).map((x) => x.id)).toEqual([]);
    expect(TITLES.filter((x) => !x.legacy).every((x) => x.earned(p))).toBe(true);
  });

  it("lists titles of the old campaign only once a hero has them", () => {
    const p = newProfile("T", "lancelot", 1);
    expect(shownTitles(p).some((x) => x.legacy)).toBe(false);
    p.maxDifficulty = 1;
    expect(shownTitles(p).map((x) => x.id)).toContain("knight");
  });

  it("counts opened chests and routed troops when they happen", () => {
    const seen: string[] = [];
    const ev = { ...events(), chest: () => seen.push("chest"), rout: () => seen.push("rout") };
    const p = newProfile("T", "lancelot", 1);
    const m = MISSIONS[0];
    const w = new World(MAPS[m.id], m, 0, p, ev, null, 7, 1);
    w.actors = w.actors.filter((a) => a.kind === "player");
    const chest = w.objects.find((o) => o.ch === "C")!;
    w.hero.x = chest.x + 0.5;
    w.hero.y = chest.y + 1.4;
    for (let i = 0; i < 10; i++) w.update(1 / 60, idleInput(w.hero.x, w.hero.y));
    expect(seen).toEqual(["chest"]);
    const h = w.hero;
    const cap = w.spawnEnemy("raubritter", h.x + 3, h.y)!;
    for (const i of [0, 1, 2]) w.spawnEnemy("peasant", h.x + 4, h.y + i * 0.8 - 0.8);
    w.rivalId = cap.id;
    w.extra.onKill(cap);
    expect(seen).toEqual(["chest", "rout"]);
  });
});

describe("festivals", () => {
  it("knows Easter", () => {
    expect(easter(2026)).toEqual([4, 5]);
    expect(easter(2027)).toEqual([3, 28]);
  });
  it("runs Martinmas in mid November and gives one keepsake a year", () => {
    expect(activeFestivals(new Date(2026, 10, 10)).map((f) => f.id)).toContain("martini");
    expect(activeFestivals(new Date(2026, 9, 1))).toHaveLength(0);
    const p = newProfile("T", "lancelot", 1);
    const f = FESTIVALS.find((x) => x.id === "martini")!;
    const d = new Date(2026, 10, 10);
    expect(takeKeepsake(p, f, d)).toBe(true);
    expect(takeKeepsake(p, f, d)).toBe(false);
    for (const x of FESTIVALS) expect(ITEMS[x.keepsake], x.keepsake).toBeTruthy();
  });
});

describe("weekly trial", () => {
  it("is the same for everyone in a week and pays once", () => {
    const p = newProfile("T", "lancelot", 1);
    const d = new Date(2026, 10, 5);
    expect(weekKey(d)).toBe("2026-W45");
    const a = weeklyTrial(p, d)!;
    const b = weeklyTrial(newProfile("U", "lancelot", 2), d)!;
    expect(a.hardships).toEqual(b.hardships);
    expect(a.hardships[0]).not.toBe(a.hardships[1]);
    expect(passTrial(p, 300, d)).toBe(true);
    expect(passTrial(p, 200, d)).toBe(false);
    expect(p.weekly?.best).toBe(200);
  });
});

describe("coin names", () => {
  it("say akçe in the Sultanate and mon in the Shogunate", () => {

    setCoinWorld(2);
    expect(coins("12 Taler").toLowerCase()).toBe("12 akçe");
    setCoinWorld(3);
    expect(coins("12 Taler").toLowerCase()).toBe("12 mon");
    setCoinWorld(1);
    expect(coins("12 Taler")).toBe("12 Taler");
  });
});

describe("retainer and morale", () => {
  it("brings the hired retainer into the mission", () => {
    const p = newProfile("T", "lancelot", 1);
    p.follower = { id: FOLLOWERS[0].id };
    const m = MISSIONS[0];
    const w = new World(MAPS[m.id], m, 0, p, events(), null, 7, 1);
    const r = w.actors.filter((a) => a.retainer);
    expect(r).toHaveLength(1);
    expect(r[0].team).toBe(0);
    expect(r[0].maxHp).toBe(followerStats(p)!.hp);
  });
  it("routs the troop when its captain falls", () => {
    const p = newProfile("T", "lancelot", 1);
    const m = MISSIONS[0];
    const w = new World(MAPS[m.id], m, 0, p, events(), null, 7, 1);
    w.actors = w.actors.filter((a) => a.kind === "player");
    const h = w.hero;
    const cap = w.spawnEnemy("raubritter", h.x + 3, h.y)!;
    const men = [0, 1, 2].map((i) => w.spawnEnemy("peasant", h.x + 4, h.y + i * 0.8 - 0.8)!);
    w.rivalId = cap.id;
    w.extra.onKill(cap);
    expect(men.every((a) => a.routed)).toBe(true);
    expect(w.extra.routs).toBe(1);
  });
});

describe("siege engine placement", () => {
  /** Tiles reachable from the start, walking on tile centres. */
  const reach = (w: World) => {
    const m = w.map;
    const seen = new Set<number>();
    const q = [Math.floor(m.start.y) * m.w + Math.floor(m.start.x)];
    seen.add(q[0]);
    while (q.length) {
      const i = q.pop()!;
      const x = i % m.w, y = (i / m.w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, j = ny * m.w + nx;
        if (nx < 0 || ny < 0 || nx >= m.w || ny >= m.h || seen.has(j) || !w.walkable(nx + 0.5, ny + 0.5, 0.3)) continue;
        seen.add(j);
        q.push(j);
      }
    }
    return seen;
  };
  it("never blocks a passage", () => {
    let placed = 0;
    for (const m of MISSIONS.filter((x) => x.act === 2 && MAPS[x.id] && !MAPS[x.id].land)) {
      const w = new World(MAPS[m.id], m, 0, newProfile("T", "lancelot", 1), events(), null, 7, 1);
      const e = w.objects.find((o) => o.ch === "%");
      if (!e) continue;
      placed++;
      const i = e.y * w.map.w + e.x;
      const withIt = reach(w);
      w.solid[i] = 0;
      const without = reach(w);
      without.delete(i);
      expect(withIt.size, m.id).toBe(without.size);
    }
    expect(placed).toBeGreaterThan(0);
  });
});
