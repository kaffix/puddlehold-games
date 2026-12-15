import { describe, expect, it } from "vitest";
import { World, idleInput, type InputFrame, type WorldEvents } from "../src/engine/world";
import { MAPS } from "../src/maps";
import { MISSIONS } from "../src/game/content/missions";
import { addXp, equip, learn, newProfile, rollItem } from "../src/game/profile";
import { CAST_LOCK, slotUnlocked, xpForLevel } from "../src/game/progression";
import { mulberry32 } from "../src/game/rng";
import { MOVESETS, movesetOf, rangedKind, weaponKind } from "../src/game/content/movesets";
import { ITEMS } from "../src/game/content/items";
import type { Actor } from "../src/engine/entities";

const noop = () => undefined;

function setup(weapon?: string, ranged?: string) {
  const sounds: string[] = [];
  const ev: WorldEvents = {
    loot: noop, currency: noop, xp: noop, kill: noop, checkpoint: noop, complete: noop, failed: noop,
    heroDied: noop, bossKilled: noop, message: noop, secret: noop,
    sound: (n) => sounds.push(n),
  };
  const p = newProfile("Test", "lancelot", 1);
  for (const def of [weapon, ranged]) {
    if (!def) continue;
    const it = rollItem(p, mulberry32(3), 0, 0, { rarity: "common", def });
    it.enchants = [];
    p.inventory.push(it);
    equip(p, it.uid);
  }
  const m = MISSIONS[0];
  const w = new World(MAPS[m.id], m, 0, p, ev, null, 7, 1);
  // An empty arena: no enemies except the ones a test places.
  w.actors = w.actors.filter((a) => a.kind === "player");
  w.objects = [];
  const h = w.hero;
  h.invulnT = 999;
  return { w, h, sounds };
}

/** Puts a dummy enemy at an offset from the hero (world units), with plenty of health. */
function dummy(w: World, h: Actor, dx: number, dy: number): Actor {
  const e = w.spawnEnemy("landsknecht", h.x + dx, h.y + dy)!;
  e.hp = e.maxHp = 10000;
  e.st.stunT = 99; // keep it still
  return e;
}

function attack(x: number, y: number): InputFrame {
  return { ...idleInput(x, y), attack: true };
}

function run(w: World, frames: number, inp: (i: number) => InputFrame) {
  for (let i = 0; i < frames; i++) w.update(1 / 60, inp(i));
}

describe("weapon movesets", () => {
  it("maps every melee item to a moveset and every ranged item to a firing style", () => {
    for (const d of Object.values(ITEMS)) {
      if (d.slot === "melee") expect(weaponKind(d.id)).not.toBe("fist");
      if (d.slot === "ranged") expect(rangedKind(d.id)).not.toBe("sling");
    }
    expect(weaponKind(undefined)).toBe("fist");
    for (const ms of Object.values(MOVESETS)) expect(ms.strikes.length).toBeGreaterThan(1);
  });

  it("chains the sword combo and ends in a lunging thrust", () => {
    const { w, h } = setup("weapon.sword.short");
    const e = dummy(w, h, 1.6, 0);
    const shapes: string[] = [];
    let last = -1;
    run(w, 200, (i) => {
      const fx = w.local.attackFx;
      if (fx && fx.t === fx.dur && i !== last) {
        shapes.push(fx.shape);
        last = i;
      }
      return attack(e.x, e.y);
    });
    expect(shapes.slice(0, 3)).toEqual(["arc", "arc", "thrust"]);
    expect(e.hp).toBeLessThan(e.maxHp);
  });

  it("lands a hammer slam only after its wind-up, and hits around the impact point", () => {
    const { w, h } = setup("weapon.hammer.war");
    const front = dummy(w, h, 1.5, 0);
    const side = dummy(w, h, 1.5, 1.4); // off to the side, still inside the shock ring
    w.update(1 / 60, attack(h.x + 3, h.y));
    expect(front.hp).toBe(front.maxHp); // still winding up
    run(w, 30, () => idleInput(h.x + 3, h.y));
    expect(front.hp).toBeLessThan(front.maxHp);
    expect(side.hp).toBeLessThan(side.maxHp);
  });

  it("spear thrusts pierce a whole row but miss enemies beside the line", () => {
    const { w, h } = setup("weapon.spear.long");
    const a = dummy(w, h, 1.2, 0);
    const b = dummy(w, h, 2.8, 0);
    const off = dummy(w, h, 1.0, 1.6);
    w.update(1 / 60, attack(h.x + 5, h.y));
    expect(a.hp).toBeLessThan(a.maxHp);
    expect(b.hp).toBeLessThan(b.maxHp);
    expect(off.hp).toBe(off.maxHp);
  });

  it("daggers strike much more often than a hammer", () => {
    const count = (def: string) => {
      const { w, h, sounds } = setup(def);
      dummy(w, h, 1.2, 0);
      run(w, 180, () => attack(h.x + 3, h.y));
      return sounds.filter((s) => s.startsWith("hit_")).length;
    };
    expect(count("weapon.dagger.twin")).toBeGreaterThan(count("weapon.hammer.war") * 2.5);
  });

  it("never freezes the action on a heavy hit", () => {
    const { w, h, sounds } = setup("weapon.hammer.war");
    dummy(w, h, 1.5, 0);
    const t0 = w.time;
    // World time runs at full speed through the whole blow, hit included.
    run(w, 60, (i) => (i === 0 ? attack(h.x + 3, h.y) : idleInput(h.x + 3, h.y)));
    expect(sounds.some((s) => s.startsWith("hit_"))).toBe(true);
    expect(w.time - t0).toBeCloseTo(1, 5);
  });

  it("finisher of the scythe pulls enemies in", () => {
    const { w, h } = setup("weapon.scythe.field");
    const e = dummy(w, h, 2.4, 0);
    e.st.stunT = 0;
    w.local.combo = movesetOf("weapon.scythe.field").strikes.length - 1;
    w.local.comboT = 1;
    const d0 = Math.hypot(e.x - h.x, e.y - h.y);
    w.update(1 / 60, attack(h.x + 3, h.y));
    run(w, 12, () => idleInput(h.x + 3, h.y));
    expect(e.vx).toBeLessThanOrEqual(0);
    expect(Math.hypot(e.x - h.x, e.y - h.y)).toBeLessThan(d0);
  });
});

describe("bow draw", () => {
  const shoot = (x: number, y: number, on: boolean): InputFrame => ({ ...idleInput(x, y), shoot: on });

  it("fires right away on press, no drawing", () => {
    const { w, h } = setup(undefined, "ranged.bow.hunting");
    w.update(1 / 60, shoot(h.x + 5, h.y, true));
    expect(w.projectiles.length).toBe(1);
    expect(w.local.charge).toBe(0);
  });

  it("shoots faster with a faster bow and with attack speed from gear", () => {
    const pace = (bow: string, gloves = false) => {
      const { w } = setup(undefined, bow);
      if (gloves) w.local.stats.ranged.speed *= 1.2;
      w.shoot();
      return w.local.shootCd;
    };
    expect(pace("ranged.bow.composite")).toBeLessThan(pace("ranged.bow.yumi"));
    expect(pace("ranged.bow.hunting", true)).toBeLessThan(pace("ranged.bow.hunting"));
  });

  it("keeps shooting while the bow button is held, as long as there are arrows", () => {
    const { w, h } = setup(undefined, "ranged.bow.hunting");
    w.local.arrows = 5;
    run(w, 600, () => shoot(h.x + 5, h.y, true));
    expect(w.local.arrows).toBe(0);
  });

  it("short bows keep auto-firing while held", () => {
    const { w, h } = setup(undefined, "ranged.bow.short");
    const before = w.local.arrows;
    run(w, 60, () => shoot(h.x + 5, h.y, true));
    // Count shots by arrows used: an arrow may already have hit a wall.
    expect(before - w.local.arrows).toBeGreaterThan(1);
  });
});

describe("fight pacing", () => {
  /** Seconds to fell one enemy with a common weapon of the first mission, swinging non-stop. */
  function ttk(enemy: string, weapon = "weapon.sword.short"): number {
    const { w, h } = setup(weapon);
    const e = w.spawnEnemy(enemy, h.x + 1.3, h.y)!;
    let t = 0;
    while (!e.dead && t < 60) {
      w.update(1 / 60, { ...attack(e.x, e.y) });
      t += 1 / 60;
      e.x = h.x + 1.3;
      e.y = h.y;
      e.vx = e.vy = 0;
      e.st.stunT = Math.max(e.st.stunT, 0.01); // stands still, still blocks
      e.windup = 0;
    }
    return t;
  }

  it("fells foot soldiers in a few hits and elites in a few seconds", () => {
    expect(ttk("peasant")).toBeLessThan(1.5);
    expect(ttk("landsknecht")).toBeLessThan(3);
    expect(ttk("raubritter")).toBeLessThan(6);
    expect(ttk("troll")).toBeLessThan(10);
  });

  it("breaks a shield guard's guard with a finisher", () => {
    const { w, h } = setup("weapon.sword.short");
    const g = w.spawnEnemy("guard", h.x + 1.3, h.y)!;
    g.dir = "w"; // facing the hero: blocks
    g.hp = g.maxHp = 10000;
    let broke = false;
    run(w, 240, () => {
      g.x = h.x + 1.3;
      g.y = h.y;
      g.vx = g.vy = 0;
      g.windup = 0;
      if ((g.guardT ?? 0) > w.time) broke = true;
      return attack(g.x, g.y);
    });
    expect(broke).toBe(true);
  });

  it("kills give back spell cooldown and a streak builds a rush", () => {
    const { w, h } = setup("weapon.hammer.war");
    w.local.cooldowns = [10, 10, 10, 10, 10];
    for (let i = 0; i < 5; i++) {
      const e = w.spawnEnemy("peasant", h.x + 1.4, h.y)!;
      e.hp = 1;
      e.shield = 0;
      e.st.stunT = 99;
      // Slow motion after a fight stretches the frames a kill takes.
      for (let f = 0; f < 400 && !e.dead; f++) {
        e.x = h.x + 1.4;
        e.y = h.y;
        w.update(1 / 60, attack(h.x + 3, h.y));
      }
      expect(e.dead).toBe(true);
    }
    expect(w.local.cooldowns[0]).toBeLessThan(9);
    expect(w.local.buffs.some((b) => b.id === "rush")).toBe(true);
  });

  it("enchanted elites are tougher, glow and drop loot", () => {
    const { w, h } = setup("weapon.sword.short");
    const plain = w.spawnEnemy("landsknecht", h.x + 3, h.y)!;
    const champ = w.spawnEnemy("landsknecht", h.x + 3, h.y + 2)!;
    plain.champion = champ.champion = undefined;
    plain.aura = champ.aura = undefined;
    plain.maxHp = plain.hp = champ.maxHp = champ.hp = 100;
    w.makeChampion(champ, "brutal");
    expect(champ.maxHp).toBeGreaterThan(plain.maxHp * 2);
    expect(champ.aura).toBeTruthy();
    const loot = w.pickups.length;
    w.damage(champ, 1e6, { from: h });
    expect(w.pickups.filter((p) => p.kind === "item").length).toBeGreaterThan(0);
    expect(w.pickups.length).toBeGreaterThan(loot);
  });

  it("every level adds damage", () => {
    const { w } = setup("weapon.sword.short");
    const base = w.heroDamageMul();
    w.local.profile.level = 11;
    expect(w.heroDamageMul()).toBeCloseTo(base * 1.3, 5);
  });
});

describe("five spell slots", () => {
  const LO = ["spell.warrior.whirl", "spell.mage.fireball", "spell.mage.chain_lightning", "spell.warrior.bash", "spell.hunter.pierce_shot"];

  function hero(level: number) {
    const { w, h } = setup("weapon.sword.short");
    const p = w.profile;
    addXp(p, xpForLevel(level) - p.xp);
    for (let i = 0; i < 5; i++) {
      learn(p, LO[i]);
      p.loadout[i] = LO[i];
    }
    return { w, h };
  }

  it("casts one spell at a time, with a short lock between casts", () => {
    const { w, h } = hero(20);
    w.update(1 / 60, { ...idleInput(h.x, h.y), spell: [true, true, true, true, true] });
    expect(w.local.cooldowns.filter((c) => c > 0).length).toBe(1);
    run(w, Math.ceil(CAST_LOCK * 60) + 1, () => ({ ...idleInput(h.x, h.y), spell: [false, true, false, false, false] }));
    expect(w.local.cooldowns.filter((c) => c > 0).length).toBe(2);
  });

  it("keeps slots 4 and 5 shut until their level", () => {
    const { w, h } = hero(5);
    w.update(1 / 60, { ...idleInput(h.x, h.y), spell: [false, false, false, true, false] });
    expect(w.local.cooldowns[3]).toBe(0);
    expect(slotUnlocked(6, 3)).toBe(true);
    expect(slotUnlocked(11, 4)).toBe(false);
    expect(slotUnlocked(12, 4)).toBe(true);
  });
});

describe("weapon metal", () => {
  it("a swing carries the weapon's rarity, so the blade is drawn in its metal", () => {
    const { w, h } = setup("weapon.sword.short");
    w.stats.meleeLook.rarity = "relic";
    run(w, 3, () => attack(h.x + 1, h.y));
    expect(w.local.swing?.rarity).toBe("relic");
  });
});

describe("life leech", () => {
  it("gear leech heals on melee blows only, from the life actually taken", () => {
    const { w, h } = setup();
    const e = dummy(w, h, 1, 0);
    w.cur.stats.meleeEnch["ench.leech"] = 5; // 10 %
    h.maxHp = 1000;
    h.hp = 100;
    w.damage(e, 100, { from: h, melee: true });
    expect(h.hp).toBeCloseTo(110);
    w.damage(e, 100, { from: h });
    expect(h.hp).toBeCloseTo(110);
    e.hp = 20;
    w.damage(e, 100, { from: h, melee: true });
    expect(h.hp).toBeCloseTo(112);
  });

  it("a Bloodthirst ring counts for melee blows", () => {
    const { w, h } = setup();
    const e = dummy(w, h, 1, 0);
    w.cur.stats.armorEnch["ench.leech"] = 5;
    h.maxHp = 1000;
    h.hp = 100;
    w.damage(e, 100, { from: h, melee: true });
    expect(h.hp).toBeCloseTo(110);
  });
});
